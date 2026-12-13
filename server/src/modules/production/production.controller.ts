import { Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../../middleware/auth';
import { store } from '../../services/store';
import { factoryForBin, factoryForRelaxation, productionScope } from './productionScope';

const text = z.string().trim().min(1).max(150);
const pieceCount = z.coerce.number().int().min(0).max(10000000);
const relaxationSchema = z.object({
  factoryId: text.optional(),
  rollNumber: text,
  fabricLot: text,
  fabricType: text,
  color: text.default('White'),
  weightGsm: z.coerce.number().finite().positive().max(3000).default(180),
  rollLengthMeters: z.coerce.number().finite().positive().max(100000).default(100),
  warehouseBin: text,
  durationHours: z.coerce.number().finite().positive().max(240).default(24),
  notes: z.string().trim().max(1000).optional()
});
const cutSchema = z.object({
  cutNumber: text,
  poId: text.optional(),
  poNumber: text,
  styleNumber: text.optional(),
  cuttingTableId: text.optional(),
  markerLengthMeters: z.coerce.number().finite().positive().default(8),
  pliesCount: pieceCount.positive().default(80),
  markerEfficiencyPercent: z.coerce.number().finite().min(0).max(100).default(88.5),
  colorSizeBreakdown: z.array(z.object({
    color: text, size: text, plannedPcs: pieceCount.positive(), actualCutPcs: pieceCount.optional()
  })).min(1).max(100)
});
const sewingSchema = z.object({
  lineId: text,
  poNumber: text,
  styleNumber: text.optional(),
  hourSlot: text,
  targetQty: pieceCount.positive(),
  actualQty: pieceCount,
  rejectedQty: pieceCount.default(0),
  operatorCount: pieceCount,
  helperCount: pieceCount.default(0),
  smv: z.coerce.number().finite().positive()
});
const finishingSchema = z.object({
  stage: z.enum(['threadTrimmedPcs', 'steamIronedPcs', 'metalDetectedPcs', 'polybaggedPcs']),
  quantity: pieceCount.positive()
});
const cartonSchema = z.object({
  cartonNumber: text,
  poNumber: text,
  buyerPo: text.optional(),
  styleNumber: text.optional(),
  color: text,
  sizeRatio: z.record(text, pieceCount),
  grossWeightKg: z.coerce.number().finite().positive(),
  netWeightKg: z.coerce.number().finite().positive(),
  cartonDimensionsCm: text.regex(/^\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?$/i),
  barcode: text.optional()
});

function fail(res: Response, status: number, message: string) {
  return res.status(status).json({ success: false, error: { message } });
}

function list<T>(res: Response, data: T[]) {
  return res.json({ success: true, data, count: data.length });
}

export class ProductionController {
  public static getSetup(req: AuthenticatedRequest, res: Response) {
    const scope = productionScope(req);
    return res.json({
      success: true,
      data: {
        orders: [...scope.ordersByNumber.values()].filter(order => !['DRAFT', 'SUBMITTED', 'CANCELLED', 'COMPLETED', 'SHIPPED'].includes(order.status))
          .map(({ id, poNumber, factoryId, styleNumber, styleName, colorSizeBreakdown }) =>
            ({ id, poNumber, factoryId, styleNumber, styleName, colorSizeBreakdown })),
        cuttingTables: scope.lines.filter(item => item.type === 'CUTTING' && item.line.isActive)
          .map(({ factoryId, line }) => ({ factoryId, id: line.id, name: line.lineNumber })),
        bins: scope.factories.flatMap(factory => factory.warehouses.flatMap(warehouse =>
          warehouse.binLocations.map(bin => ({ factoryId: factory.id, code: bin.binCode, name: warehouse.name }))))
      }
    });
  }

  public static getFabricRelaxations(req: AuthenticatedRequest, res: Response) {
    const scope = productionScope(req);
    return list(res, store.getAllFabricRelaxations().filter(record =>
      scope.factoriesById.has(factoryForRelaxation(record) ?? '')));
  }

  public static startFabricRelaxation(req: AuthenticatedRequest, res: Response) {
    const parsed = relaxationSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'Enter a roll, fabric lot, fabric type and valid relaxation settings.');
    const factoryId = parsed.data.factoryId ?? factoryForBin(parsed.data.warehouseBin);
    const factory = productionScope(req).factoriesById.get(factoryId ?? '');
    if (!factory?.warehouses.some(warehouse => warehouse.binLocations.some(bin => bin.binCode === parsed.data.warehouseBin))) {
      return fail(res, 404, 'Select a warehouse bin in your assigned factory.');
    }
    const data = store.startFabricRelaxation({
      ...parsed.data, factoryId: factory.id, startTime: new Date().toISOString(), inspectedBy: req.user!.fullName
    });
    return res.status(201).json({ success: true, data });
  }

  public static completeFabricRelaxation(req: AuthenticatedRequest, res: Response) {
    const record = store.getAllFabricRelaxations().find(item => item.id === req.params.id);
    if (!record || !productionScope(req).factoriesById.has(factoryForRelaxation(record) ?? '')) {
      return fail(res, 404, 'Relaxation record not found.');
    }
    return res.json({ success: true, data: store.completeFabricRelaxation(record.id) });
  }

  public static getCutOrders(req: AuthenticatedRequest, res: Response) {
    return list(res, store.getAllCutOrders().filter(productionScope(req).matchesCut));
  }

  public static getCutOrderById(req: AuthenticatedRequest, res: Response) {
    const data = store.getCutOrderById(req.params.id);
    if (!data || !productionScope(req).matchesCut(data)) return fail(res, 404, 'Cut order not found.');
    return res.json({ success: true, data });
  }

  public static createCutOrder(req: AuthenticatedRequest, res: Response) {
    const parsed = cutSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'Enter the cut number, buyer PO, marker settings and valid color and size quantities.');
    const scope = productionScope(req);
    const input = parsed.data;
    const po = scope.ordersByNumber.get(input.poNumber);
    if (!po) return fail(res, 404, 'Buyer order not found.');
    const table = input.cuttingTableId ? scope.linesById.get(input.cuttingTableId) :
      scope.lines.find(item => item.type === 'CUTTING' && item.factoryId === po.factoryId && item.line.isActive);
    if (table?.factoryId !== po.factoryId || table.type !== 'CUTTING' || !table.line.isActive) {
      return fail(res, 404, 'Choose an active cutting table in the buyer order’s factory.');
    }
    if ((input.poId && input.poId !== po.id) || (input.styleNumber && input.styleNumber !== po.styleNumber)) {
      return fail(res, 400, 'The order and style references must match the buyer PO.');
    }
    if (store.getAllCutOrders().some(order => order.cutNumber === input.cutNumber)) {
      return fail(res, 409, 'This cut number already exists.');
    }
    const colorSizeBreakdown = input.colorSizeBreakdown.map(row => ({ ...row, actualCutPcs: row.actualCutPcs ?? row.plannedPcs }));
    const data = store.createCutOrder({
      ...input, poId: po.id, buyerName: po.buyerName, styleId: po.styleId, styleNumber: po.styleNumber,
      styleName: po.styleName, cuttingTableId: table.line.id, cuttingTableName: table.line.lineNumber,
      totalPlannedPcs: colorSizeBreakdown.reduce((sum, row) => sum + row.plannedPcs, 0),
      totalCutPcs: colorSizeBreakdown.reduce((sum, row) => sum + row.actualCutPcs, 0),
      status: 'PLANNED', colorSizeBreakdown, cuttingSupervisor: req.user!.fullName
    });
    return res.status(201).json({ success: true, data });
  }

  public static generateBundles(req: AuthenticatedRequest, res: Response) {
    const data = store.getCutOrderById(req.params.id);
    if (!data || !productionScope(req).matchesCut(data)) return fail(res, 404, 'Cut order not found.');
    const size = pieceCount.positive().default(250).safeParse(req.body?.bundleSize);
    if (!size.success || data.colorSizeBreakdown.reduce((sum, row) => sum + Math.ceil(row.actualCutPcs / (size.data || 1)), 0) > 5000) {
      return fail(res, 400, 'Enter a bundle size that creates up to 5,000 bundles per cut order.');
    }
    const status = data.bundles.length ? 200 : 201;
    const bundles = store.generateBundlesForCutOrder(data.id, size.data);
    return res.status(status).json({ success: true, data: bundles, count: bundles.length });
  }

  public static getBundles(req: AuthenticatedRequest, res: Response) {
    const visible = new Set(store.getAllCutOrders().filter(productionScope(req).matchesCut)
      .map(cut => JSON.stringify([cut.cutNumber, cut.poNumber])));
    return list(res, store.getAllBundles().filter(bundle => visible.has(JSON.stringify([bundle.cutNumber, bundle.poNumber]))));
  }

  public static getSewingHourly(req: AuthenticatedRequest, res: Response) {
    const lineId = typeof req.query.lineId === 'string' ? req.query.lineId : undefined;
    return list(res, store.getAllSewingOutputs(lineId).filter(productionScope(req).matchesSewing));
  }

  public static recordSewingHourly(req: AuthenticatedRequest, res: Response) {
    const parsed = sewingSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'Enter a buyer PO, sewing line, hour, and valid output figures.');
    const input = parsed.data;
    const scope = productionScope(req);
    const po = scope.ordersByNumber.get(input.poNumber);
    const line = scope.linesById.get(input.lineId);
    if (!po || line?.factoryId !== po.factoryId || line.type !== 'SEWING' || !line.line.isActive) {
      return fail(res, 404, 'Choose a buyer PO and active sewing line in the same factory.');
    }
    if ((input.styleNumber && input.styleNumber !== po.styleNumber) || input.rejectedQty > input.actualQty) {
      return fail(res, 400, 'Check the buyer order’s style and rejected quantity.');
    }
    const data = store.recordSewingHourlyOutput({
      ...input, date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka' }).format(new Date()),
      lineNumber: line.line.lineNumber, styleNumber: po.styleNumber, recordedBy: req.user!.fullName,
      efficiencyPercent: Number((100 * input.actualQty / input.targetQty).toFixed(1))
    });
    return res.status(201).json({ success: true, data });
  }

  public static getSewingLinesSummary(req: AuthenticatedRequest, res: Response) {
    const scope = productionScope(req);
    const lines = scope.lines.filter(item => item.type === 'SEWING' && item.line.isActive).map(item => item.line);
    return list(res, store.getSewingLinesSummary(lines, store.getAllSewingOutputs().filter(scope.matchesSewing)));
  }

  public static getFinishingBatches(req: AuthenticatedRequest, res: Response) {
    const scope = productionScope(req);
    return list(res, store.getAllFinishingBatches().filter(batch => scope.ordersByNumber.has(batch.poNumber)));
  }

  public static updateFinishingStage(req: AuthenticatedRequest, res: Response) {
    const batch = store.getAllFinishingBatches().find(record => record.id === req.params.id);
    if (!batch || !productionScope(req).ordersByNumber.has(batch.poNumber)) return fail(res, 404, 'Finishing batch not found.');
    const parsed = finishingSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'Select a valid finishing stage and enter the piece count.');
    return res.json({ success: true, data: store.updateFinishingStage(batch.id, parsed.data.stage, parsed.data.quantity) });
  }

  public static getCartonRecords(req: AuthenticatedRequest, res: Response) {
    const scope = productionScope(req);
    return list(res, store.getAllCartonRecords().filter(carton => scope.ordersByNumber.has(carton.poNumber)));
  }

  public static createCartonRecord(req: AuthenticatedRequest, res: Response) {
    const parsed = cartonSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'Enter a carton number, buyer PO, assortment, weights and carton dimensions.');
    const input = parsed.data;
    const po = productionScope(req).ordersByNumber.get(input.poNumber);
    if (!po) return fail(res, 404, 'Buyer order not found.');
    const totalPcsPerCarton = Object.values(input.sizeRatio).reduce((sum, quantity) => sum + quantity, 0);
    const dimensions = input.cartonDimensionsCm.toLowerCase().split(/[x×]/).map(Number);
    if ((input.styleNumber && input.styleNumber !== po.styleNumber) || !totalPcsPerCarton ||
        input.netWeightKg > input.grossWeightKg || dimensions.some(value => value <= 0 || !Number.isFinite(value))) {
      return fail(res, 400, 'Check the style, carton quantities, weights and dimensions.');
    }
    const [length, width, height] = dimensions;
    const data = store.createCartonRecord({
      ...input, buyerPo: input.buyerPo ?? po.poNumber, styleNumber: po.styleNumber,
      totalPcsPerCarton, barcode: input.barcode ?? `BC-${input.cartonNumber}`,
      cbm: length * width * height / 1000000, status: 'READY_FOR_SHIPMENT', packedBy: req.user!.fullName
    });
    return res.status(201).json({ success: true, data });
  }
}

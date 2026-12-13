import { Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { AuthenticatedRequest, canAccessFactory } from '../../middleware/auth';
import { store } from '../../services/store';
import { BOMItem, BuyerPurchaseOrder, POStatus } from '../../types/merchandising';

// Validators
export const createBuyerSchema = z.object({
  name: z.string().min(2, 'Buyer name is required'),
  code: z.string().min(2, 'Buyer code is required'),
  country: z.string().min(2, 'Country is required'),
  currency: z.enum(['USD', 'EUR', 'GBP', 'BDT']).default('USD'),
  paymentTerms: z.string().default('LC at sight'),
  shippingTerms: z.enum(['FOB', 'CIF', 'CFR', 'DDP']).default('FOB'),
  portOfDischarge: z.string().default('Port of Hamburg'),
  contacts: z.array(z.object({
    name: z.string(),
    email: z.string().email(),
    phone: z.string(),
    designation: z.string()
  })).default([])
});

export const createStyleSchema = z.object({
  buyerId: z.string(),
  styleNumber: z.string().min(2, 'Style number is required'),
  styleName: z.string().min(2, 'Style description is required'),
  season: z.string().default('Summer 2026'),
  productCategory: z.string().default('Knitwear'),
  garmentType: z.string().default('Polo Shirt'),
  brand: z.string().default('Basic Brand'),
  availableColors: z.array(z.string()).min(1),
  availableSizes: z.array(z.string()).min(1)
});

export const createPOSchema = z.object({
  poNumber: z.string().trim().min(2, 'PO number is required').max(100),
  buyerId: z.string(),
  styleId: z.string(),
  factoryId: z.string().optional(),
  unitPriceUsd: z.number().positive(),
  exFactoryDeliveryDate: z.string().date(),
  materials: z.array(z.object({
    sku: z.string().trim().min(1),
    itemType: z.enum(['FABRIC', 'TRIM', 'ACCESSORY', 'PACKAGING']),
    itemName: z.string().trim().min(1),
    specification: z.string().trim().default(''),
    unit: z.string().trim().min(1),
    consumptionPerPiece: z.number().positive(),
    wastagePercent: z.number().min(0).max(100).default(0)
  })).max(200).default([]),
  colorSizeBreakdown: z.array(z.object({
    color: z.string(),
    size: z.string(),
    quantity: z.number().int().positive()
  })).min(1)
});

export const createCostingSchema = z.object({
  styleId: z.string(),
  currency: z.enum(['USD', 'EUR', 'BDT']).default('USD'),
  items: z.array(z.object({
    category: z.enum(['FABRIC', 'TRIMS', 'ACCESSORIES', 'CM', 'WASHING', 'OVERHEAD', 'PROFIT']),
    description: z.string(),
    unit: z.string(),
    consumptionPerPc: z.number(),
    unitPriceUsd: z.number(),
    totalCostUsd: z.number()
  })).min(1),
  offeredPriceUsd: z.number().positive()
});

type OrderDraft = Omit<BuyerPurchaseOrder, 'id' | 'createdAt' | 'updatedAt'>;
type OrderPreparation = { order: OrderDraft } | { status: number; error: { code?: string; message: string } };

function prepareOrder(input: z.output<typeof createPOSchema>, user: AuthenticatedRequest['user']): OrderPreparation {
  const { poNumber, buyerId, styleId, factoryId, unitPriceUsd, exFactoryDeliveryDate, colorSizeBreakdown, materials } = input;
  const buyer = store.getBuyerById(buyerId);
  const style = store.getStyleById(styleId);

  if (!buyer || !style) {
    return { status: 404, error: { code: 'RELATION_NOT_FOUND', message: 'Buyer or style not found.' } };
  }

  const totalQty = colorSizeBreakdown.reduce((acc, it) => acc + it.quantity, 0);
  const totalValue = totalQty * unitPriceUsd;

  const resolvedFactory = factoryId ? store.getFactoryById(factoryId)
    : store.getFactories().find(factory => canAccessFactory(user, factory.id));
  if (!resolvedFactory || !canAccessFactory(user, resolvedFactory.id)) {
    return { status: 404, error: { code: 'FACTORY_NOT_FOUND', message: 'Choose an assigned factory.' } };
  }
  if (style.buyerId !== buyerId || store.getAllPurchaseOrders().some(order => orderKey(order.poNumber) === orderKey(poNumber))) {
    return { status: 409, error: { code: 'ORDER_CONFLICT', message: 'The PO number must be unique and its style must belong to the buyer.' } };
  }

  const warehouseIds = new Set(resolvedFactory.warehouses.map(warehouse => warehouse.id));
  const stock = store.getStockInventory().filter(item => warehouseIds.has(item.warehouseId));
  const materialKeys = new Set(materials.map(material => JSON.stringify([material.sku, material.unit])));
  if (materialKeys.size !== materials.length) {
    return { status: 400, error: { message: 'Combine BOM lines with the same SKU and unit.' } };
  }
  const bom: BOMItem[] = materials.map(material => {
    const total = totalQty * material.consumptionPerPiece * (1 + material.wastagePercent / 100);
    const totalRequiredQty = Math.ceil(total * 1000) / 1000;
    const availableStockQty = stock.filter(item => item.sku === material.sku && item.unit === material.unit)
      .reduce((sum, item) => sum + item.availableQty, 0);
    const shortageQty = Math.max(0, Number((totalRequiredQty - availableStockQty).toFixed(3)));
    return {
      ...material, id: randomUUID(), totalRequiredQty, availableStockQty, allocatedStockQty: 0, shortageQty,
      procurementStatus: shortageQty === 0 ? 'IN_STOCK' : availableStockQty > 0 ? 'PARTIAL' : 'SHORTAGE'
    };
  });
  const approvedCosting = store.getAllCostingSheets().find(sheet => sheet.styleId === styleId && sheet.status === 'APPROVED');

  return { order: {
    poNumber,
    buyerId,
    buyerName: buyer.name,
    styleId,
    styleNumber: style.styleNumber,
    styleName: style.styleName,
    factoryId: resolvedFactory.id,
    factoryName: resolvedFactory.name,
    orderQuantity: totalQty,
    unitPriceUsd,
    totalOrderValueUsd: totalValue,
    orderDate: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka' }).format(new Date()),
    exFactoryDeliveryDate,
    status: 'APPROVED',
    colorSizeBreakdown,
    costingId: approvedCosting?.id,
    bom
  } };
}

function createAuditedOrder(order: OrderDraft, user: AuthenticatedRequest['user']): BuyerPurchaseOrder {
  const newPO = store.createPurchaseOrder(order);
  store.addAuditLog({
    id: randomUUID(),
    userId: user?.id || null,
    userEmail: user?.email,
    userName: user?.fullName,
    action: 'CREATE',
    entityName: 'PurchaseOrder',
    entityId: newPO.id,
    factoryId: newPO.factoryId,
    newValues: { poNumber: newPO.poNumber, orderQuantity: newPO.orderQuantity, value: newPO.totalOrderValueUsd },
    timestamp: new Date().toISOString()
  });

  return newPO;
}

const importRowSchema = z.object({
  row: z.number().int().min(2).max(10000),
  poNumber: createPOSchema.shape.poNumber,
  buyerCode: z.string().trim().min(1).max(80),
  styleNumber: z.string().trim().min(1).max(100),
  exFactoryDeliveryDate: createPOSchema.shape.exFactoryDeliveryDate,
  unitPriceUsd: z.number().finite().positive().max(1000000),
  color: z.string().trim().min(1).max(100),
  size: z.string().trim().min(1).max(50),
  quantity: z.number().int().positive().max(100000000)
});

const importSchema = z.object({
  factoryId: z.string().min(1).max(100),
  mode: z.enum(['preview', 'save']),
  rows: z.array(z.unknown()).min(1).max(200)
});

type ImportRow = z.output<typeof importRowSchema>;

function orderKey(value: string) {
  return value.trim().toLowerCase();
}

export class MerchandisingController {
  // 1. Buyers
  public static async getBuyers(req: Request, res: Response) {
    const buyers = store.getAllBuyers();
    return res.status(200).json({ success: true, data: buyers });
  }

  public static async getBuyerById(req: Request, res: Response) {
    const { id } = req.params;
    const buyer = store.getBuyerById(id);
    if (!buyer) {
      return res.status(404).json({ success: false, error: { code: 'BUYER_NOT_FOUND', message: `Buyer [${id}] not found` } });
    }
    return res.status(200).json({ success: true, data: buyer });
  }

  public static async createBuyer(req: AuthenticatedRequest, res: Response) {
    const validation = createBuyerSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', details: validation.error.format() } });
    }

    const newBuyer = store.createBuyer({
      ...validation.data,
      contacts: validation.data.contacts.map((c, i) => ({ ...c, id: `cnt-${Date.now()}-${i}` })),
      status: 'ACTIVE'
    });

    store.addAuditLog({
      id: `audit-${Date.now()}`,
      userId: req.user?.id || null,
      userEmail: req.user?.email,
      userName: req.user?.fullName,
      action: 'CREATE',
      entityName: 'Buyer',
      entityId: newBuyer.id,
      newValues: { buyerName: newBuyer.name, country: newBuyer.country },
      timestamp: new Date().toISOString()
    });

    return res.status(201).json({ success: true, data: newBuyer });
  }

  // 2. Styles & Tech Packs
  public static async getStyles(req: Request, res: Response) {
    const styles = store.getAllStyles();
    return res.status(200).json({ success: true, data: styles });
  }

  public static async getStyleById(req: Request, res: Response) {
    const { id } = req.params;
    const style = store.getStyleById(id);
    if (!style) {
      return res.status(404).json({ success: false, error: { code: 'STYLE_NOT_FOUND', message: `Style [${id}] not found` } });
    }
    return res.status(200).json({ success: true, data: style });
  }

  public static async createStyle(req: AuthenticatedRequest, res: Response) {
    const validation = createStyleSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', details: validation.error.format() } });
    }

    const buyer = store.getBuyerById(validation.data.buyerId);
    if (!buyer) {
      return res.status(404).json({ success: false, error: { code: 'BUYER_NOT_FOUND', message: 'Assigned buyer not found' } });
    }

    const defaultTechPack = {
      version: 'v1.0',
      revisionDate: new Date().toISOString(),
      createdBy: req.user?.fullName || 'Merchandiser',
      isApproved: false,
      fabricSpecs: {
        composition: '100% Combed Cotton',
        construction: 'Single Jersey',
        weightGsm: 180,
        yarnCount: '26/1 Ne',
        finishingWash: 'Bio-wash Softener'
      },
      stitchSpecs: '12-14 SPI, Twin needle bottom hem',
      washingInstructions: 'Machine wash warm 40C, do not bleach',
      artworkNotes: 'Main neck label + side seam wash care label',
      measurements: [
        { pointOfMeasure: '1/2 Chest width (armhole)', code: 'CHEST', tolerancePlusCm: 1.0, toleranceMinusCm: 1.0, specsBySize: { S: 50, M: 53, L: 56, XL: 59 } },
        { pointOfMeasure: 'Total body length from HPS', code: 'LENGTH', tolerancePlusCm: 1.5, toleranceMinusCm: 1.5, specsBySize: { S: 70, M: 72, L: 74, XL: 76 } }
      ]
    };

    const newStyle = store.createStyle({
      ...validation.data,
      buyerName: buyer.name,
      activeTechPackVersion: 'v1.0',
      techPackVersions: [defaultTechPack]
    });

    store.addAuditLog({
      id: `audit-${Date.now()}`,
      userId: req.user?.id || null,
      userEmail: req.user?.email,
      userName: req.user?.fullName,
      action: 'CREATE',
      entityName: 'GarmentStyle',
      entityId: newStyle.id,
      newValues: { styleNumber: newStyle.styleNumber, buyerName: buyer.name },
      timestamp: new Date().toISOString()
    });

    return res.status(201).json({ success: true, data: newStyle });
  }

  // 3. Costing & Margin Control
  public static async getCostingSheets(req: Request, res: Response) {
    const sheets = store.getAllCostingSheets();
    return res.status(200).json({ success: true, data: sheets });
  }

  public static async createCostingSheet(req: AuthenticatedRequest, res: Response) {
    const validation = createCostingSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', details: validation.error.format() } });
    }

    const { styleId, currency, items, offeredPriceUsd } = validation.data;
    const style = store.getStyleById(styleId);
    if (!style) {
      return res.status(404).json({ success: false, error: { code: 'STYLE_NOT_FOUND', message: 'Style not found' } });
    }

    let materialCost = 0;
    let prodCost = 0;
    let overhead = 0;

    items.forEach(it => {
      if (['FABRIC', 'TRIMS', 'ACCESSORIES'].includes(it.category)) {
        materialCost += it.totalCostUsd;
      } else if (['CM', 'WASHING'].includes(it.category)) {
        prodCost += it.totalCostUsd;
      } else {
        overhead += it.totalCostUsd;
      }
    });

    const totalCost = materialCost + prodCost + overhead;
    const profitMargin = offeredPriceUsd - totalCost;
    const profitMarginPercent = Number(((profitMargin / offeredPriceUsd) * 100).toFixed(2));

    const newSheet = store.createCostingSheet({
      styleId,
      styleNumber: style.styleNumber,
      version: 1,
      currency,
      items,
      materialCostUsd: Number(materialCost.toFixed(3)),
      productionCostUsd: Number(prodCost.toFixed(3)),
      overheadCostUsd: Number(overhead.toFixed(3)),
      totalCostUsd: Number(totalCost.toFixed(3)),
      offeredPriceUsd,
      profitMarginUsd: Number(profitMargin.toFixed(3)),
      profitMarginPercent,
      status: 'DRAFT'
    });

    store.addAuditLog({
      id: `audit-${Date.now()}`,
      userId: req.user?.id || null,
      userEmail: req.user?.email,
      userName: req.user?.fullName,
      action: 'CREATE',
      entityName: 'CostingSheet',
      entityId: newSheet.id,
      newValues: { styleNumber: style.styleNumber, offeredPrice: offeredPriceUsd, margin: profitMarginPercent },
      timestamp: new Date().toISOString()
    });

    return res.status(201).json({ success: true, data: newSheet });
  }

  public static async approveCostingSheet(req: AuthenticatedRequest, res: Response) {
    const { id } = req.params;
    const approved = store.approveCostingSheet(id, req.user?.fullName || 'Management');
    if (!approved) {
      return res.status(404).json({ success: false, error: { code: 'COSTING_NOT_FOUND', message: 'Costing sheet not found' } });
    }

    store.addAuditLog({
      id: `audit-${Date.now()}`,
      userId: req.user?.id || null,
      userEmail: req.user?.email,
      userName: req.user?.fullName,
      action: 'APPROVAL',
      entityName: 'CostingSheet',
      entityId: id,
      newValues: { status: 'APPROVED', approvedBy: approved.approvedBy },
      timestamp: new Date().toISOString()
    });

    return res.status(200).json({ success: true, message: 'Costing approved successfully', data: approved });
  }

  // 4. Buyer Purchase Orders & BOM / MRP
  public static async getPurchaseOrders(req: AuthenticatedRequest, res: Response) {
    const orders = store.getAllPurchaseOrders().filter(order => canAccessFactory(req.user, order.factoryId));
    return res.status(200).json({ success: true, data: orders });
  }

  public static async getPurchaseOrderById(req: AuthenticatedRequest, res: Response) {
    const { id } = req.params;
    const po = store.getPurchaseOrderById(id);
    if (!po || !canAccessFactory(req.user, po.factoryId)) {
      return res.status(404).json({ success: false, error: { code: 'PO_NOT_FOUND', message: `PO [${id}] not found` } });
    }
    return res.status(200).json({ success: true, data: po });
  }

  public static async createPurchaseOrder(req: AuthenticatedRequest, res: Response) {
    const validation = createPOSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', details: validation.error.format() } });
    }

    const result = prepareOrder(validation.data, req.user);
    if ('error' in result) return res.status(result.status).json({ success: false, error: result.error });

    const newPO = createAuditedOrder(result.order, req.user);
    return res.status(201).json({ success: true, data: newPO });
  }

  public static importPurchaseOrders(req: AuthenticatedRequest, res: Response) {
    const validation = importSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, error: { message: 'Select a factory and include 1 to 200 data rows.' } });
    }

    const { factoryId, mode, rows } = validation.data;
    if (!store.getFactoryById(factoryId) || !canAccessFactory(req.user, factoryId)) {
      return res.status(404).json({ success: false, error: { message: 'Choose an assigned factory.' } });
    }

    const errors: { row: number; field?: string; message: string }[] = [];
    const grouped = new Map<string, ImportRow[]>();
    for (const [index, raw] of rows.entries()) {
      const result = importRowSchema.safeParse(raw);
      if (!result.success) {
        const sourceRow = z.object({ row: importRowSchema.shape.row }).safeParse(raw);
        for (const issue of result.error.issues) {
          errors.push({ row: sourceRow.success ? sourceRow.data.row : index + 2, field: String(issue.path[0] ?? ''), message: issue.message });
        }
        continue;
      }
      const line = result.data;
      const key = orderKey(line.poNumber);
      const group = grouped.get(key) ?? [];
      group.push(line);
      grouped.set(key, group);
    }

    const existing = new Set(store.getAllPurchaseOrders().map(order => orderKey(order.poNumber)));
    const buyers = store.getAllBuyers();
    const styles = store.getAllStyles();
    const drafts: OrderDraft[] = [];
    for (const [key, group] of grouped) {
      const first = group[0];
      if (existing.has(key)) {
        errors.push({ row: first.row, field: 'poNumber', message: 'This PO number already exists.' });
        continue;
      }

      const matchingBuyers = buyers.filter(buyer => orderKey(buyer.code) === orderKey(first.buyerCode));
      const buyer = matchingBuyers.length === 1 ? matchingBuyers[0] : undefined;
      const matchingStyles = styles.filter(style => style.buyerId === buyer?.id && orderKey(style.styleNumber) === orderKey(first.styleNumber));
      const style = matchingStyles.length === 1 ? matchingStyles[0] : undefined;
      if (!buyer || !style) {
        errors.push({ row: first.row, field: 'styleNumber', message: 'Enter a unique style number and its buyer code from the ERP.' });
        continue;
      }

      const errorCount = errors.length;
      const variants = new Set<string>();
      const colorSizeBreakdown: OrderDraft['colorSizeBreakdown'] = [];
      for (const line of group) {
        if (orderKey(line.buyerCode) !== orderKey(first.buyerCode) || orderKey(line.styleNumber) !== orderKey(first.styleNumber) ||
            line.unitPriceUsd !== first.unitPriceUsd || line.exFactoryDeliveryDate !== first.exFactoryDeliveryDate) {
          errors.push({ row: line.row, message: 'Buyer, style, unit price and ex-factory date must match for each PO.' });
          continue;
        }
        const color = style.availableColors.find(value => orderKey(value) === orderKey(line.color));
        const size = style.availableSizes.find(value => orderKey(value) === orderKey(line.size));
        if (!color || !size) {
          errors.push({ row: line.row, field: color ? 'size' : 'color', message: 'Use a color and size configured for this style.' });
          continue;
        }
        const variant = JSON.stringify([color, size]);
        if (variants.has(variant)) {
          errors.push({ row: line.row, message: 'Combine duplicate color and size quantities into one row.' });
          continue;
        }
        variants.add(variant);
        colorSizeBreakdown.push({ color, size, quantity: line.quantity });
      }
      if (errors.length !== errorCount) continue;

      const result = prepareOrder({
        poNumber: first.poNumber, buyerId: buyer.id, styleId: style.id, factoryId,
        unitPriceUsd: first.unitPriceUsd, exFactoryDeliveryDate: first.exFactoryDeliveryDate,
        materials: [], colorSizeBreakdown
      }, req.user);
      if ('error' in result) errors.push({ row: first.row, message: result.error.message });
      else drafts.push({ ...result.order, status: 'DRAFT' });
    }

    errors.sort((first, second) => first.row - second.row);
    if (mode === 'preview' || errors.length) {
      return res.status(mode === 'preview' ? 200 : 422).json({
        success: mode === 'preview',
        data: { orders: errors.length ? [] : drafts, errors }
      });
    }

    const orders = drafts.map(order => createAuditedOrder(order, req.user));
    return res.status(201).json({ success: true, data: { orders, errors: [] } });
  }

  public static async updatePOStatus(req: AuthenticatedRequest, res: Response) {
    const { id } = req.params;
    const order = store.getPurchaseOrderById(id);
    if (!order || !canAccessFactory(req.user, order.factoryId)) {
      return res.status(404).json({ success: false, error: { code: 'PO_NOT_FOUND', message: 'PO not found' } });
    }
    const { status } = req.body;

    const validStatuses: POStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'IN_PRODUCTION', 'PACKED', 'SHIPPED', 'COMPLETED', 'CANCELLED'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, error: { code: 'INVALID_STATUS', message: `Status [${status}] is invalid.` } });
    }

    if (status === 'SHIPPED' || status === 'COMPLETED' || ['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(order.status)) {
      return res.status(409).json({ success: false, error: {
        code: 'STATUS_CONTROLLED', message: 'This order status is controlled by dispatch or order closure.'
      } });
    }
    const updated = store.updatePOStatus(id, status);
    if (!updated) {
      return res.status(404).json({ success: false, error: { code: 'PO_NOT_FOUND', message: 'PO not found' } });
    }

    store.addAuditLog({
      id: `audit-${Date.now()}`,
      userId: req.user?.id || null,
      userEmail: req.user?.email,
      userName: req.user?.fullName,
      action: 'UPDATE',
      entityName: 'PurchaseOrder',
      entityId: id,
      newValues: { newStatus: status },
      timestamp: new Date().toISOString()
    });

    return res.status(200).json({ success: true, data: updated });
  }

  public static saveOrderAction(req: AuthenticatedRequest, res: Response) {
    const order = store.getPurchaseOrderById(req.params.id);
    if (!order || !canAccessFactory(req.user, order.factoryId)) {
      return res.status(404).json({ success: false, error: { message: 'PO not found' } });
    }
    const schema = z.object({
      id: z.string().uuid().optional(),
      title: z.string().trim().min(1).max(100),
      owner: z.string().trim().min(1).max(100),
      dueDate: z.string().date(),
      completed: z.boolean().default(false)
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: { message: 'Enter an action, owner and valid due date.' } });
    }

    const { id, title, owner, dueDate, completed } = parsed.data;
    const previous = order.actions?.find(action => action.id === id);
    if (id && !previous) {
      return res.status(404).json({ success: false, error: { message: 'Order action not found.' } });
    }
    const now = new Date().toISOString();
    const action = { id: previous?.id ?? randomUUID(), title, owner, dueDate,
      completedAt: completed ? previous?.completedAt ?? now : undefined };
    order.actions = [...(order.actions ?? []).filter(record => record.id !== action.id), action];
    order.updatedAt = now;
    store.addAuditLog({
      id: randomUUID(), userId: req.user?.id ?? null, userEmail: req.user?.email, userName: req.user?.fullName,
      action: previous ? 'UPDATE' : 'CREATE', entityName: 'OrderAction', entityId: action.id, factoryId: order.factoryId,
      oldValues: previous, newValues: action, timestamp: now
    });
    return res.status(previous ? 200 : 201).json({ success: true, data: order });
  }
}

import { Response } from 'express';
import { AuthenticatedRequest } from '../../middleware/auth';
import { z } from 'zod';
import { store } from '../../services/store';
import { productionScope } from '../production/productionScope';

// Validation Schemas
const Fabric4PointSchema = z.object({
  factoryId: z.string().trim().min(1).optional(),
  rollNumber: z.string().min(1, 'Roll number is required'),
  fabricLot: z.string().min(1, 'Fabric lot is required'),
  fabricType: z.string().min(1, 'Fabric type is required'),
  inspectedLengthYards: z.number().positive('Inspected length must be > 0'),
  fabricWidthInches: z.number().positive('Fabric width must be > 0'),
  defectsSize1Count: z.number().min(0),
  defectsSize2Count: z.number().min(0),
  defectsSize3Count: z.number().min(0),
  defectsSize4Count: z.number().min(0),
  comments: z.string().optional()
});

const SewingDefectSchema = z.object({
  inspectionType: z.enum(['INLINE', 'ENDLINE']),
  lineId: z.string().min(1),
  styleNumber: z.string().min(1).optional(),
  poNumber: z.string().min(1),
  defectCode: z.string().min(1),
  defectName: z.string().min(1),
  severity: z.enum(['CRITICAL', 'MAJOR', 'MINOR']),
  zone: z.enum(['COLLAR', 'ARMHOLE', 'PLACKET', 'HEM', 'SIDE_SEAM', 'CUFF']),
  operatorStation: z.string().optional(),
  inspectedGarments: z.number().positive(),
  defectQty: z.number().min(1)
});

const ReworkStatusSchema = z.object({
  status: z.enum(['PENDING_REWORK', 'IN_REPAIR', 'RE_INSPECTED_PASS', 'SCRAPPED_B_GRADE']),
  repairedQty: z.number().min(0).optional(),
  scrappedQty: z.number().min(0).optional()
});

const CapaSchema = z.object({
  title: z.string().min(3),
  issueDescription: z.string().min(5),
  lineId: z.string().min(1),
  defectType: z.string().min(1),
  why1: z.string().min(1),
  why2: z.string().min(1),
  why3: z.string().min(1),
  why4: z.string().min(1),
  why5RootCause: z.string().min(1),
  category: z.enum(['MACHINE', 'METHOD_TRAINING', 'MATERIAL', 'MANPOWER']),
  correctiveAction: z.string().min(1),
  preventiveAction: z.string().min(1),
  assignedTo: z.string().min(1),
  targetClosureDate: z.string().min(1)
});

const AqlCalculationSchema = z.object({
  poNumber: z.string().min(1),
  buyerPo: z.string().min(1),
  styleNumber: z.string().min(1).optional(),
  totalLotSize: z.number().int().positive(),
  lotReference: z.string().trim().min(1).max(100).optional(),
  samplingPlan: z.object({
    reference: z.string().trim().min(1).max(120),
    code: z.string().trim().min(1).max(8),
    sampleSize: z.number().int().positive(),
    majorAc: z.number().int().nonnegative(),
    minorAc: z.number().int().nonnegative()
  }).optional(),
  generalInspectionLevel: z.enum(['LEVEL_I', 'LEVEL_II', 'LEVEL_III']).default('LEVEL_II'),
  criticalDefectsFound: z.number().min(0),
  majorDefectsFound: z.number().min(0),
  minorDefectsFound: z.number().min(0)
});

function notFound(res: Response, message: string) {
  return res.status(404).json({ success: false, error: { message } });
}

export const getSetup = (req: AuthenticatedRequest, res: Response) => {
  const scope = productionScope(req);
  return res.json({
    success: true,
    data: {
      orders: [...scope.ordersByNumber.values()]
        .filter(order => !['DRAFT', 'SUBMITTED', 'CANCELLED', 'COMPLETED'].includes(order.status))
        .map(({ id, poNumber, styleNumber, buyerName }) => ({ id, poNumber, styleNumber, buyerName })),
      lines: scope.lines.filter(item => item.type === 'SEWING' && item.line.isActive)
        .map(({ line }) => ({ id: line.id, name: line.lineNumber }))
    }
  });
};

function visibleRework(req: AuthenticatedRequest) {
  const scope = productionScope(req);
  const defects = new Map(store.getAllSewingDefects().filter(scope.matchesSewing).map(defect => [defect.id, defect]));
  return store.getAllReworkOrders().filter(record => {
    const defect = defects.get(record.defectId);
    return defect?.lineId === record.lineId && defect.poNumber === record.poNumber;
  });
}

// 1. Fabric 4-Point System
export const getFabricInspections = (req: AuthenticatedRequest, res: Response) => {
  try {
    const scope = productionScope(req);
    const list = store.getAllFabricInspections().filter(record => scope.factoriesById.has(store.getFabricInspectionFactory(record) ?? ''));
    res.status(200).json({ success: true, count: list.length, data: list });
  } catch (err: any) {
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

export const createFabricInspection = (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = Fabric4PointSchema.parse(req.body);
    const factoryId = store.getFabricInspectionFactory(parsed);
    if (!factoryId || !productionScope(req).factoriesById.has(factoryId)) {
      return notFound(res, 'Choose an assigned factory for this fabric inspection.');
    }
    const record = store.createFabricInspection({
      ...parsed,
      factoryId, inspectorName: req.user!.fullName
    });

    res.status(201).json({
      success: true,
      message: `Fabric 4-point inspection recorded. Score: ${record.pointsPer100SqYards} pts/100 sq yds [${record.penaltyGrade}].`,
      data: record
    });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ success: false, error: { message: err.errors.map(e => e.message).join(', ') } });
    }
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

// 2. Inline & End-line Sewing Defects
export const getSewingDefects = (req: AuthenticatedRequest, res: Response) => {
  try {
    const list = store.getAllSewingDefects().filter(productionScope(req).matchesSewing);
    res.status(200).json({ success: true, count: list.length, data: list });
  } catch (err: any) {
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

export const createSewingDefect = (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = SewingDefectSchema.parse(req.body);
    const scope = productionScope(req);
    const line = scope.linesById.get(parsed.lineId);
    const order = scope.ordersByNumber.get(parsed.poNumber);
    if (!scope.matchesSewing(parsed) || !line?.line.isActive || !order) {
      return notFound(res, 'Choose a buyer PO and active sewing line in the same assigned factory.');
    }
    if (parsed.styleNumber && parsed.styleNumber !== order.styleNumber) {
      return res.status(400).json({ success: false, error: { message: 'The style must match the buyer order.' } });
    }
    const record = store.createSewingDefect({
      ...parsed, lineNumber: line.line.lineNumber, styleNumber: order.styleNumber, inspectorName: req.user!.fullName
    });

    res.status(201).json({
      success: true,
      message: `Defect logged with DHU ${record.dhuPercent}%. Status: ${record.status}`,
      data: record
    });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ success: false, error: { message: err.errors.map(e => e.message).join(', ') } });
    }
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

// 3. Rework Orders
export const getReworkOrders = (req: AuthenticatedRequest, res: Response) => {
  try {
    const list = visibleRework(req);
    res.status(200).json({ success: true, count: list.length, data: list });
  } catch (err: any) {
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

export const updateReworkStatus = (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!visibleRework(req).some(record => record.id === id)) return notFound(res, 'Rework order not found.');
    const parsed = ReworkStatusSchema.parse(req.body);
    const updated = store.updateReworkStatus(id, parsed.status, parsed.repairedQty, parsed.scrappedQty);

    if (!updated) {
      return res.status(404).json({ success: false, error: { message: 'Rework order not found' } });
    }

    res.status(200).json({
      success: true,
      message: `Rework order ${updated.reworkNumber} transitioned to ${updated.status}`,
      data: updated
    });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ success: false, error: { message: err.errors.map(e => e.message).join(', ') } });
    }
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

// 4. CAPA 5-Whys Root Cause
export const getCapaRecords = (req: AuthenticatedRequest, res: Response) => {
  try {
    const scope = productionScope(req);
    const list = store.getAllCapaRecords().filter(record => scope.linesById.get(record.lineId)?.type === 'SEWING');
    res.status(200).json({ success: true, count: list.length, data: list });
  } catch (err: any) {
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

export const createCapaRecord = (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = CapaSchema.parse(req.body);
    const line = productionScope(req).linesById.get(parsed.lineId);
    if (line?.type !== 'SEWING' || !line.line.isActive) return notFound(res, 'Choose an active sewing line in your assigned factory.');
    const record = store.createCapaRecord({ ...parsed, lineNumber: line.line.lineNumber });
    res.status(201).json({
      success: true,
      message: `CAPA Root-Cause Investigation created (${record.capaNumber})`,
      data: record
    });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ success: false, error: { message: err.errors.map(e => e.message).join(', ') } });
    }
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

export const verifyCapa = (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const current = store.getAllCapaRecords().find(record => record.id === id);
    if (!current || productionScope(req).linesById.get(current.lineId)?.type !== 'SEWING') {
      return notFound(res, 'CAPA record not found.');
    }
    const qaManagerName = req.user!.fullName;
    const signature = (req.body.signature as string) || 'FA-QA-DIR-SIGN';
    const record = store.verifyCapa(id, qaManagerName, signature);

    if (!record) {
      return res.status(404).json({ success: false, error: { message: 'CAPA record not found' } });
    }

    res.status(200).json({
      success: true,
      message: `CAPA ${record.capaNumber} approved and verified by QA Manager`,
      data: record
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

// 5. ISO 2859-1 / AQL 2.5 Sampling Inspections
export const getAqlInspections = (req: AuthenticatedRequest, res: Response) => {
  try {
    const scope = productionScope(req);
    const list = store.getAllAqlInspections().filter(record => scope.ordersByNumber.has(record.poNumber));
    res.status(200).json({ success: true, count: list.length, data: list });
  } catch (err: any) {
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

export const calculateAndCreateAqlSampling = (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = AqlCalculationSchema.parse(req.body);
    const order = productionScope(req).ordersByNumber.get(parsed.poNumber);
    if (!order) return notFound(res, 'Buyer order not found.');
    if ((parsed.styleNumber && order.styleNumber !== parsed.styleNumber) || parsed.totalLotSize > order.orderQuantity) {
      return res.status(400).json({ success: false, error: { message: 'Choose a matching buyer order, style and lot quantity.' } });
    }
    const plan = parsed.samplingPlan;
    if ((process.env.NODE_ENV === 'production' || parsed.lotReference || plan) && (!parsed.lotReference || !plan)) {
      return res.status(400).json({ success: false, error: { message: 'Enter a lot reference and the approved buyer sampling plan.' } });
    }
    if (plan && (plan.sampleSize > parsed.totalLotSize || plan.majorAc >= plan.sampleSize || plan.minorAc >= plan.sampleSize)) {
      return res.status(400).json({ success: false, error: { message: 'Sample size and acceptance counts must fit the inspected lot.' } });
    }
    if (!plan && parsed.generalInspectionLevel !== 'LEVEL_II') {
      return res.status(400).json({ success: false, error: { message: 'Enter an approved sampling plan for this inspection level.' } });
    }
    const qaManagerSignoff = req.user?.fullName ?? '';

    const inspection = store.calculateAndCreateAqlSampling({
      ...parsed,
      buyerName: order.buyerName, styleNumber: order.styleNumber,
      qaManagerSignoff
    });

    res.status(201).json({
      success: true,
      message: `Final inspection recorded: [${inspection.overallResult}]. Sample Size: ${inspection.sampleSize} pcs.`,
      data: inspection
    });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ success: false, error: { message: err.errors.map(e => e.message).join(', ') } });
    }
    res.status(500).json({ success: false, error: { message: err.message } });
  }
};

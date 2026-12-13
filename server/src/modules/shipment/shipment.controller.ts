import { Response } from 'express';
import { AuthenticatedRequest, canAccessFactory } from '../../middleware/auth';
import { z } from 'zod';
import { store } from '../../services/store';

// ==========================================
// Zod Validation Schemas for Phase 6
// ==========================================
function accessibleOrderIds(req: AuthenticatedRequest): Set<string> {
  return new Set(store.getAllPurchaseOrders()
    .filter(order => canAccessFactory(req.user, order.factoryId)).map(order => order.id));
}

const CreateShipmentSchema = z.object({
  poId: z.string().min(1, 'PO ID is required'),
  poNumber: z.string().min(1, 'PO Number is required'),
  lotReference: z.string().trim().min(1).max(100).optional(),
  buyerId: z.string().min(1, 'Buyer ID is required'),
  buyerName: z.string().min(1, 'Buyer Name is required'),
  styleNumber: z.string().min(1, 'Style Number is required'),
  orderQuantity: z.number().positive('Order Quantity must be positive'),
  shippedQuantity: z.number().int().positive('Shipped Quantity must be positive'),
  vesselOrFlight: z.string().min(1, 'Vessel/Flight information is required'),
  etd: z.string().min(1, 'Estimated Departure (ETD) is required'),
  eta: z.string().min(1, 'Estimated Arrival (ETA) is required')
});

const CreateCommercialInvoiceSchema = z.object({
  shipmentId: z.string().min(1).optional(),
  poId: z.string().min(1, 'PO ID is required'),
  poNumber: z.string().min(1, 'PO Number is required'),
  buyerId: z.string().min(1, 'Buyer ID is required'),
  buyerName: z.string().min(1, 'Buyer Name is required'),
  styleNumber: z.string().min(1, 'Style Number is required'),
  lcNumber: z.string().min(1, 'Letter of Credit (LC) Number is required'),
  issuingBank: z.string().min(1, 'Issuing Bank is required'),
  incoterms: z.enum(['FOB', 'CIF', 'CFR', 'DDP', 'EXW']),
  portOfLoading: z.string().min(1, 'Port of Loading is required'),
  portOfDischarge: z.string().min(1, 'Port of Discharge is required'),
  currency: z.enum(['USD', 'EUR', 'GBP', 'BDT']),
  invoicedQuantity: z.number().positive('Invoiced Quantity must be positive'),
  unitPrice: z.number().positive('Unit Price must be positive'),
  paymentTerms: z.string().min(1, 'Payment Terms is required'),
  commercialOfficerSignoff: z.string().min(1, 'Commercial Officer Signoff is required')
});

const CreatePackingListSchema = z.object({
  shipmentId: z.string().min(1).optional(),
  poId: z.string().min(1, 'PO ID is required'),
  poNumber: z.string().min(1, 'PO Number is required'),
  invoiceNumber: z.string().min(1, 'Invoice Number is required'),
  containerType: z.enum(['20FT_FCL', '40FT_FCL', '40FT_HQ', 'LCL']),
  containerNumber: z.string().min(1, 'Container Number is required'),
  sealNumber: z.string().min(1, 'Container Seal Number is required'),
  cartonBreakdown: z.array(z.object({
    cartonRange: z.string(),
    sizeRatio: z.string(),
    pcsPerCarton: z.number().positive(),
    totalCartons: z.number().positive(),
    totalPcs: z.number().positive(),
    grossWeightKg: z.number().positive(),
    netWeightKg: z.number().positive(),
    dimensionsCm: z.string().trim().regex(/^\d+(?:\.\d+)?\s*x\s*\d+(?:\.\d+)?\s*x\s*\d+(?:\.\d+)?$/i,
      'Enter dimensions as length x width x height in centimetres')
  })).min(1, 'At least one carton breakdown item is required')
});

const CreateGatePassSchema = z.object({
  shipmentId: z.string().min(1, 'Shipment ID is required'),
  poNumber: z.string().min(1, 'PO Number is required'),
  invoiceNumber: z.string().min(1, 'Invoice Number is required'),
  vehicleNumber: z.string().min(1, 'Vehicle / Truck Number is required'),
  driverName: z.string().min(1, 'Driver Name is required'),
  driverPhone: z.string().min(1, 'Driver Phone is required'),
  containerSealNumber: z.string().min(1, 'Container Seal Number is required'),
  destination: z.string().min(1, 'Destination is required'),
  dispatchTime: z.string().optional(),
  securityOfficer: z.string().min(1, 'Security Officer is required')
});

// ==========================================
// 1. Shipment Master Controllers
// ==========================================
export const getShipments = (req: AuthenticatedRequest, res: Response) => {
  const allowed = accessibleOrderIds(req);
  const shipments = store.getAllShipments().filter(shipment => allowed.has(shipment.poId));
  return res.json({ success: true, data: shipments });
};

export const getShipmentById = (req: AuthenticatedRequest, res: Response) => {
  const shipment = store.getShipmentById(req.params.id);
  if (!shipment || !accessibleOrderIds(req).has(shipment.poId)) {
    return res.status(404).json({ success: false, error: { message: 'Shipment record not found' } });
  }
  return res.json({ success: true, data: shipment });
};

export const verifyAqlQualityGate = (req: AuthenticatedRequest, res: Response) => {
  const poNumber = typeof req.query.poNumber === 'string' ? req.query.poNumber.trim() : '';
  if (!poNumber) {
    return res.status(400).json({ success: false, error: { message: 'poNumber query parameter is required' } });
  }
  const order = store.getAllPurchaseOrders().find(record => record.poNumber === poNumber);
  if (order && !canAccessFactory(req.user, order.factoryId)) {
    return res.status(404).json({ success: false, error: { message: 'Order not found.' } });
  }
  const lotReference = typeof req.query.lotReference === 'string' ? req.query.lotReference.trim() || undefined : undefined;
  const check = store.verifyAqlPassForPo(poNumber, lotReference);
  return res.json({ success: true, data: check });
};

export const createShipment = (req: AuthenticatedRequest, res: Response) => {
  const parsed = CreateShipmentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.errors[0].message }
    });
  }

  const po = store.getPurchaseOrderById(parsed.data.poId);
  if ((po && !canAccessFactory(req.user, po.factoryId)) ||
      (process.env.NODE_ENV === 'production' && (!po || !parsed.data.lotReference))) {
    return res.status(400).json({ success: false, error: { message: 'Select an assigned buyer order and an inspected lot.' } });
  }
  const result = store.createShipment(parsed.data);
  if (result.error) {
    return res.status(400).json({
      success: false,
      error: { code: 'QUALITY_GATE_VIOLATION', message: result.error }
    });
  }

  return res.status(201).json({
    success: true,
    data: result.shipment
  });
};

export const updateShipmentStatus = (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const status = z.enum(['PLANNED', 'DOCS_PREPARED', 'GATE_OUT', 'IN_TRANSIT', 'PORT_DELIVERED', 'CUSTOMS_CLEARED', 'COMPLETED', 'CANCELLED']).safeParse(req.body?.status);
  if (!status.success) {
    return res.status(400).json({ success: false, error: { message: 'Select a valid shipment status.' } });
  }
  const shipment = store.getShipmentById(id);
  if (!shipment || !accessibleOrderIds(req).has(shipment.poId)) {
    return res.status(404).json({ success: false, error: { message: 'Shipment record not found' } });
  }
  const result = store.updateShipmentStatus(id, status.data);
  if (result.error) return res.status(409).json({ success: false, error: { message: result.error } });
  if (!result.shipment) {
    return res.status(404).json({ success: false, error: { message: 'Shipment record not found' } });
  }
  return res.json({ success: true, data: result.shipment });
};

// ==========================================
// 2. Commercial Invoice Controllers
// ==========================================
export const getCommercialInvoices = (req: AuthenticatedRequest, res: Response) => {
  const allowed = accessibleOrderIds(req);
  const invoices = store.getAllCommercialInvoices().filter(invoice => allowed.has(invoice.poId));
  return res.json({ success: true, data: invoices });
};

export const createCommercialInvoice = (req: AuthenticatedRequest, res: Response) => {
  const parsed = CreateCommercialInvoiceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.errors[0].message }
    });
  }

  if (!accessibleOrderIds(req).has(parsed.data.poId)) {
    return res.status(404).json({ success: false, error: { message: 'Order not found.' } });
  }
  const result = store.createCommercialInvoice({ ...parsed.data, commercialOfficerSignoff: req.user?.fullName ?? '' });
  if (result.error) {
    return res.status(400).json({
      success: false,
      error: { code: 'QUALITY_GATE_VIOLATION', message: result.error }
    });
  }

  return res.status(201).json({
    success: true,
    data: result.invoice
  });
};

// ==========================================
// 3. Export Packing List Controllers
// ==========================================
export const getPackingLists = (req: AuthenticatedRequest, res: Response) => {
  const allowed = accessibleOrderIds(req);
  const lists = store.getAllPackingLists().filter(list => allowed.has(list.poId));
  return res.json({ success: true, data: lists });
};

export const createPackingList = (req: AuthenticatedRequest, res: Response) => {
  const parsed = CreatePackingListSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.errors[0].message }
    });
  }

  if (!accessibleOrderIds(req).has(parsed.data.poId)) {
    return res.status(404).json({ success: false, error: { message: 'Order not found.' } });
  }
  const result = store.createPackingList(parsed.data);
  if (result.error) {
    return res.status(400).json({
      success: false,
      error: { code: 'QUALITY_GATE_VIOLATION', message: result.error }
    });
  }

  return res.status(201).json({
    success: true,
    data: result.packingList
  });
};

// ==========================================
// 4. Security Gate Pass Controllers
// ==========================================
export const getGatePasses = (req: AuthenticatedRequest, res: Response) => {
  const passes = store.getAllGatePasses();
  return res.json({ success: true, data: passes });
};

export const createGatePass = (req: AuthenticatedRequest, res: Response) => {
  const parsed = CreateGatePassSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.errors[0].message }
    });
  }

  const result = store.createSecurityGatePass({
    ...parsed.data,
    dispatchTime: parsed.data.dispatchTime || new Date().toISOString()
  });
  if (result.error) {
    return res.status(400).json({
      success: false,
      error: { code: 'QUALITY_GATE_VIOLATION', message: result.error }
    });
  }

  return res.status(201).json({
    success: true,
    data: result.gatePass
  });
};

export const updateGatePassStatus = (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { status } = req.body;
  if (!['DISPATCHED_GATE_OUT', 'DELIVERED'].includes(status)) {
    return res.status(400).json({
      success: false,
      error: { message: "Status must be either 'DISPATCHED_GATE_OUT' or 'DELIVERED'" }
    });
  }

  const gatePass = store.getAllGatePasses().find(record => record.id === id);
  const shipment = gatePass && store.getShipmentById(gatePass.shipmentId);
  if (!shipment || !accessibleOrderIds(req).has(shipment.poId)) {
    return res.status(404).json({ success: false, error: { message: 'Gate pass not found.' } });
  }
  const result = store.updateGatePassStatus(id, status);
  if (result.error) return res.status(409).json({ success: false, error: { message: result.error } });
  if (!result.gatePass) {
    return res.status(404).json({ success: false, error: { message: 'Gate pass record not found' } });
  }

  return res.json({ success: true, data: result.gatePass });
};

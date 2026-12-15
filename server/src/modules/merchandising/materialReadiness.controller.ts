import { randomUUID } from 'node:crypto';
import { Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, canAccessFactory } from '../../middleware/auth';
import { store } from '../../services/store';
import { BOMItem, BuyerPurchaseOrder } from '../../types/merchandising';
import { MaterialMovementLink, StockItem } from '../../types/supplyChain';

const identifier = z.string().trim().min(1).max(100);
const quantity = z.number().positive().max(1e9).refine(value => Number(value.toFixed(3)) === value);
const newMaterialSchema = z.object({
  sku: identifier,
  itemType: z.enum(['FABRIC', 'TRIM', 'ACCESSORY', 'PACKAGING']),
  itemName: z.string().trim().min(1).max(150),
  specification: z.string().trim().max(250).default(''),
  unit: z.string().trim().min(1).max(20),
  totalRequiredQty: quantity
});
const linkSkuSchema = z.object({ sku: identifier });
const reserveSchema = z.object({ materialId: identifier, stockId: identifier, quantity });
const issueSchema = z.object({ lineId: identifier, quantity });
const returnSchema = z.object({ quantity });
const requestIdSchema = z.string().uuid();

const qty = (value: number) => Number(value.toPrecision(15));
const closed = (order: BuyerPurchaseOrder) => ['PACKED', 'SHIPPED', 'COMPLETED', 'CANCELLED'].includes(order.status);
const issueOpen = (order: BuyerPurchaseOrder) => ['APPROVED', 'IN_PRODUCTION'].includes(order.status);
const sameMaterial = (a: { sku?: string; unit: string }, b: { sku?: string; unit: string }) =>
  Boolean(a.sku) && a.sku === b.sku && a.unit === b.unit;
const fail = (res: Response, status: number, code: string, message: string) =>
  res.status(status).json({ success: false, error: { code, message } });

function scopedOrder(req: AuthenticatedRequest, res: Response) {
  const order = store.getPurchaseOrderById(req.params.id);
  if (order && canAccessFactory(req.user, order.factoryId)) return order;
  fail(res, 404, 'PO_NOT_FOUND', 'Purchase order not found.');
}

function warehouseIds(order: BuyerPurchaseOrder) {
  return new Set(store.getFactoryById(order.factoryId)?.warehouses.map(warehouse => warehouse.id));
}

function issueLines(order: BuyerPurchaseOrder) {
  const factory = store.getFactoryById(order.factoryId);
  if (!factory?.isActive) return [];
  return factory.buildings.flatMap(building => building.floors.flatMap(floor => floor.departments))
    .filter(department => department.type === 'CUTTING' || department.type === 'SEWING')
    .flatMap(department => department.lines.filter(line => line.isActive)
      .map(line => ({ id: line.id, name: line.lineNumber, department: department.type })));
}

function orderReservations(orderId: string) {
  const movements = store.getMaterialMovements(orderId);
  const issuesByReservation = new Map<string, typeof movements>();
  const returnsByIssue = new Map<string, typeof movements>();
  for (const movement of movements) {
    const index = movement.issueId ? returnsByIssue : issuesByReservation;
    const key = movement.issueId ?? movement.reservationId;
    const group = index.get(key);
    if (group) group.push(movement);
    else index.set(key, [movement]);
  }
  return store.getMaterialReservations(orderId).map(reservation => {
    const issues = (issuesByReservation.get(reservation.id) ?? []).map(issue => {
      const returns = (returnsByIssue.get(issue.id) ?? []).map(entry => ({
        id: entry.id, transactionNumber: entry.transactionNumber, quantity: entry.quantity,
        performedBy: entry.performedBy, timestamp: entry.timestamp
      }));
      const returnedQty = qty(returns.reduce((sum, entry) => sum + entry.quantity, 0));
      return {
        id: issue.id, transactionNumber: issue.transactionNumber, lineId: issue.lineId, lineName: issue.targetLine ?? '',
        quantity: issue.quantity, returnedQty, returnableQty: qty(issue.quantity - returnedQty),
        performedBy: issue.performedBy, timestamp: issue.timestamp, returns
      };
    });
    const grossIssuedQty = qty(issues.reduce((sum, issue) => sum + issue.quantity, 0));
    return {
      record: reservation, issues, grossIssuedQty,
      issuedQty: qty(issues.reduce((sum, issue) => sum + issue.returnableQty, 0)),
      remainingReservedQty: reservation.releasedAt ? 0 : qty(reservation.quantity - grossIssuedQty)
    };
  });
}

function readiness(order: BuyerPurchaseOrder) {
  const warehouses = warehouseIds(order);
  const stocks = store.getStockInventory().filter(stock => warehouses.has(stock.warehouseId));
  const reservations = orderReservations(order.id);
  const prNumbers = new Set(store.getAllPurchaseRequisitions()
    .filter(pr => pr.poNumber?.trim().toUpperCase() === order.poNumber.trim().toUpperCase()).map(pr => pr.prNumber));
  const supplierOrders = store.getAllSupplierPOs().filter(spo => prNumbers.has(spo.prNumber));
  const supplierOrderNumbers = new Set(supplierOrders.map(spo => spo.spoNumber));
  const pendingReceipts = store.getAllGRNs().filter(receipt => warehouses.has(receipt.warehouseId) &&
    supplierOrderNumbers.has(receipt.spoNumber) && receipt.qcInspectionStatus === 'PENDING_QC');

  return {
    closed: closed(order),
    issueOpen: issueOpen(order),
    issueLines: issueLines(order),
    materials: order.bom.map(material => {
      const matchedStock = stocks.filter(stock => sameMaterial(material, stock));
      const history = reservations.filter(reservation => reservation.record.materialId === material.id);
      const reservedQty = qty(history.reduce((sum, reservation) => sum + reservation.remainingReservedQty, 0));
      const issuedQty = qty(history.reduce((sum, reservation) => sum + reservation.issuedQty, 0));
      const returnedQty = qty(history.reduce((sum, reservation) => sum + reservation.grossIssuedQty - reservation.issuedQty, 0));
      const availableQty = qty(matchedStock.reduce((sum, stock) => sum + stock.availableQty, 0));
      const pendingFor = (spoNumber?: string) => pendingReceipts
        .filter(receipt => spoNumber === undefined || receipt.spoNumber === spoNumber)
        .flatMap(receipt => receipt.items)
        .filter(item => sameMaterial(material, item))
        .reduce((sum, item) => sum + item.receivedQty, 0);
      const supplierDue = supplierOrders.filter(spo => spo.status === 'ISSUED' || spo.status === 'PARTIALLY_DELIVERED')
        .map(spo => ({
          spoNumber: spo.spoNumber, supplierName: spo.supplierName, expectedDeliveryDate: spo.expectedDeliveryDate,
          quantity: Math.max(0, qty(spo.items.filter(item => sameMaterial(material, item))
            .reduce((sum, item) => sum + item.orderedQty - item.deliveredQty, 0) - pendingFor(spo.spoNumber)))
        }))
        .filter(spo => spo.quantity > 0)
        .sort((a, b) => a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate));
      const remainingQty = Math.max(0, qty(material.totalRequiredQty - reservedQty - issuedQty));
      return {
        id: material.id, sku: material.sku, itemName: material.itemName, specification: material.specification,
        unit: material.unit, requiredQty: material.totalRequiredQty, reservedQty, issuedQty, returnedQty, availableQty, remainingQty,
        qcHoldQty: qty(pendingFor() + matchedStock.reduce((sum, stock) => sum + stock.quarantineQty, 0)),
        shortageQty: material.sku ? Math.max(0, qty(remainingQty - availableQty)) : null,
        supplierDue,
        lots: matchedStock.filter(stock => stock.availableQty > 0).map(stock => ({
          id: stock.id, warehouseName: stock.warehouseName, lotNumber: stock.lotNumber, binCode: stock.binCode,
          shadeBand: stock.shadeBand, availableQty: stock.availableQty
        })),
        reservations: history.map(({ record, issues, grossIssuedQty, issuedQty, remainingReservedQty }) => ({
          ...record, issues, issuedQty, remainingReservedQty,
          releasedQty: record.releasedAt ? record.releasedQty ?? qty(record.quantity - grossIssuedQty) : 0
        }))
      };
    })
  };
}

function audit(req: AuthenticatedRequest, order: BuyerPurchaseOrder, entityName: string, entityId: string,
  action: 'CREATE' | 'UPDATE', values: Record<string, unknown>) {
  store.addAuditLog({
    id: randomUUID(), userId: req.user?.id ?? null, userEmail: req.user?.email, userName: req.user?.fullName,
    action, entityName, entityId, factoryId: order.factoryId, newValues: { orderId: order.id, ...values },
    timestamp: new Date().toISOString()
  });
}

function recordMovement(req: AuthenticatedRequest, order: BuyerPurchaseOrder, stock: StockItem, link: MaterialMovementLink,
  amount: number, lineName: string) {
  const id = randomUUID();
  const returning = Boolean(link.issueId);
  const transaction = {
    id: `stx-${id}`, transactionNumber: `STX-${id}`,
    type: returning ? 'RETURN_FROM_LINE' as const : 'ISSUE_TO_LINE' as const,
    sku: stock.sku, itemName: stock.itemName, warehouseId: stock.warehouseId, materialMovement: link,
    ...(returning ? { sourceLine: lineName, toWarehouse: stock.warehouseName }
      : { fromWarehouse: stock.warehouseName, targetLine: lineName }),
    quantity: amount, unit: stock.unit, referenceDoc: order.poNumber, performedBy: req.user?.fullName ?? '',
    reason: returning ? 'Unused material returned from production' : 'Reserved material issued to production',
    timestamp: new Date().toISOString()
  };
  store.recordMaterialMovement(stock, transaction);
  audit(req, order, 'MaterialMovement', transaction.id, 'CREATE', {
    ...link, type: transaction.type, sku: stock.sku, unit: stock.unit, quantity: amount
  });
}

export const MaterialReadinessController = {
  get(req: AuthenticatedRequest, res: Response) {
    const order = scopedOrder(req, res);
    if (order) return res.json({ success: true, data: readiness(order) });
  },

  addMaterial(req: AuthenticatedRequest, res: Response) {
    const order = scopedOrder(req, res);
    if (!order) return;
    if (closed(order)) return fail(res, 409, 'ORDER_CLOSED', 'Material changes are closed for this order.');
    const parsed = newMaterialSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'INVALID_MATERIAL', 'Enter a SKU, material name, unit and valid required quantity.');
    const input = parsed.data;
    if (order.bom.some(item => sameMaterial(item, input))) {
      return fail(res, 409, 'DUPLICATE_MATERIAL', 'This SKU and unit are already on the order.');
    }
    if (order.bom.length >= 200) return fail(res, 409, 'BOM_LIMIT', 'This order already has 200 material lines.');
    const warehouses = warehouseIds(order);
    const availableStockQty = qty(store.getStockInventory()
      .filter(stock => warehouses.has(stock.warehouseId) && sameMaterial(input, stock))
      .reduce((sum, stock) => sum + stock.availableQty, 0));
    const shortageQty = Math.max(0, qty(input.totalRequiredQty - availableStockQty));
    const material: BOMItem = {
      ...input, id: randomUUID(), consumptionPerPiece: input.totalRequiredQty / order.orderQuantity, wastagePercent: 0,
      availableStockQty, allocatedStockQty: 0, shortageQty,
      procurementStatus: shortageQty === 0 ? 'IN_STOCK' : availableStockQty > 0 ? 'PARTIAL' : 'SHORTAGE'
    };
    order.bom.push(material);
    order.updatedAt = new Date().toISOString();
    audit(req, order, 'OrderMaterial', material.id, 'CREATE', input);
    return res.status(201).json({ success: true, data: readiness(order) });
  },

  linkSku(req: AuthenticatedRequest, res: Response) {
    const order = scopedOrder(req, res);
    if (!order) return;
    if (closed(order)) return fail(res, 409, 'ORDER_CLOSED', 'Material changes are closed for this order.');
    const material = order.bom.find(item => item.id === req.params.materialId);
    if (!material) return fail(res, 404, 'MATERIAL_NOT_FOUND', 'Order material not found.');
    const parsed = linkSkuSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'INVALID_MATERIAL', 'Enter the inventory SKU.');
    const { sku } = parsed.data;
    if (sku === material.sku) return res.json({ success: true, data: readiness(order) });
    if (material.sku || order.bom.some(item => sameMaterial(item, { sku, unit: material.unit }))) {
      return fail(res, 409, 'DUPLICATE_MATERIAL', 'The material or SKU and unit are already linked.');
    }
    material.sku = sku;
    order.updatedAt = new Date().toISOString();
    audit(req, order, 'OrderMaterial', material.id, 'UPDATE', { sku });
    return res.json({ success: true, data: readiness(order) });
  },

  reserve(req: AuthenticatedRequest, res: Response) {
    const order = scopedOrder(req, res);
    if (!order) return;
    const parsed = reserveSchema.safeParse(req.body);
    const id = z.string().uuid().safeParse(req.params.reservationId);
    if (!parsed.success || !id.success) {
      return fail(res, 400, 'INVALID_RESERVATION', 'Select a lot and enter a positive quantity with up to three decimal places.');
    }
    const input = parsed.data;
    const history = store.getMaterialReservations(order.id);
    const existing = history.find(reservation => reservation.id === id.data);
    if (existing) {
      if (existing.materialId !== input.materialId || existing.stockId !== input.stockId || existing.quantity !== input.quantity) {
        return fail(res, 409, 'RESERVATION_CONFLICT', 'This reservation reference is already in use.');
      }
      return res.json({ success: true, data: readiness(order) });
    }
    if (closed(order)) return fail(res, 409, 'ORDER_CLOSED', 'Reservations are closed for this order.');
    const material = order.bom.find(item => item.id === input.materialId);
    const warehouses = warehouseIds(order);
    const stock = store.getStockInventory().find(item => item.id === input.stockId && warehouses.has(item.warehouseId));
    if (!material || !stock || !sameMaterial(material, stock)) {
      return fail(res, 404, 'LOT_NOT_FOUND', 'Choose a lot that matches the material SKU and unit at this factory.');
    }
    const committed = orderReservations(order.id).filter(item => item.record.materialId === material.id)
      .reduce((sum, item) => sum + item.remainingReservedQty + item.issuedQty, 0);
    if (input.quantity > qty(material.totalRequiredQty - committed) || input.quantity > stock.availableQty) {
      return fail(res, 409, 'STOCK_CHANGED', 'Quantity exceeds the current lot balance or remaining order requirement.');
    }
    const reservation = {
      ...input, id: id.data, orderId: order.id, lotNumber: stock.lotNumber, binCode: stock.binCode,
      warehouseName: stock.warehouseName, shadeBand: stock.shadeBand, reservedAt: new Date().toISOString(),
      reservedBy: req.user?.fullName ?? ''
    };
    store.reserveMaterial(stock, reservation);
    audit(req, order, 'MaterialReservation', reservation.id, 'CREATE', { ...reservation, sku: stock.sku, unit: stock.unit });
    return res.status(201).json({ success: true, data: readiness(order) });
  },

  release(req: AuthenticatedRequest, res: Response) {
    const order = scopedOrder(req, res);
    if (!order) return;
    const balance = orderReservations(order.id).find(item => item.record.id === req.params.reservationId);
    if (!balance) return fail(res, 404, 'RESERVATION_NOT_FOUND', 'Reservation not found on this order.');
    const { record: reservation, remainingReservedQty } = balance;
    if (reservation.releasedAt) return res.json({ success: true, data: readiness(order) });
    const warehouses = warehouseIds(order);
    const stock = store.getStockInventory().find(item => item.id === reservation.stockId && warehouses.has(item.warehouseId));
    if (!stock || remainingReservedQty <= 0 || stock.reservedQty < remainingReservedQty) {
      return fail(res, 409, 'STOCK_CHANGED', 'The reservation balance could not be reconciled with the lot.');
    }
    store.releaseMaterial(stock, reservation, remainingReservedQty, req.user?.fullName ?? '', new Date().toISOString());
    audit(req, order, 'MaterialReservation', reservation.id, 'UPDATE',
      { releasedAt: reservation.releasedAt, releasedBy: reservation.releasedBy, releasedQty: remainingReservedQty });
    return res.json({ success: true, data: readiness(order) });
  },

  issue(req: AuthenticatedRequest, res: Response) {
    const order = scopedOrder(req, res);
    if (!order) return;
    const input = issueSchema.safeParse(req.body);
    const { reservationId } = req.params;
    const requestId = requestIdSchema.safeParse(req.params.requestId);
    if (!requestId.success || !input.success) {
      return fail(res, 400, 'INVALID_ISSUE', 'Choose a production line and enter a positive quantity with up to three decimal places.');
    }
    const { lineId, quantity } = input.data;
    const previous = store.getMaterialMovements(order.id).find(item => item.requestId === requestId.data);
    if (previous) {
      if (previous.type !== 'ISSUE_TO_LINE' || previous.reservationId !== reservationId ||
          previous.lineId !== lineId || previous.quantity !== quantity) {
        return fail(res, 409, 'MOVEMENT_CONFLICT', 'This material movement reference is already in use.');
      }
      return res.json({ success: true, data: readiness(order) });
    }
    if (!issueOpen(order)) return fail(res, 409, 'ORDER_CLOSED', 'Issue stock while this order is approved or in production.');
    const balance = orderReservations(order.id).find(item => item.record.id === reservationId);
    if (!balance) return fail(res, 404, 'RESERVATION_NOT_FOUND', 'Reservation not found on this order.');
    const line = issueLines(order).find(item => item.id === lineId);
    if (!line) return fail(res, 404, 'LINE_NOT_FOUND', 'Choose an active cutting or sewing line at this factory.');
    const warehouses = warehouseIds(order);
    const stock = store.getStockInventory().find(item => item.id === balance.record.stockId && warehouses.has(item.warehouseId));
    if (!stock || quantity > balance.remainingReservedQty || quantity > stock.reservedQty || quantity > stock.totalQty) {
      return fail(res, 409, 'STOCK_CHANGED', 'Quantity exceeds the remaining reservation or current lot balance.');
    }
    recordMovement(req, order, stock, {
      requestId: requestId.data, orderId: order.id, reservationId, stockId: stock.id, lotNumber: stock.lotNumber,
      binCode: stock.binCode, lineId
    }, quantity, line.name);
    return res.status(201).json({ success: true, data: readiness(order) });
  },

  receiveReturn(req: AuthenticatedRequest, res: Response) {
    const order = scopedOrder(req, res);
    if (!order) return;
    const input = returnSchema.safeParse(req.body);
    const { reservationId, issueId } = req.params;
    const requestId = requestIdSchema.safeParse(req.params.requestId);
    if (!requestId.success || !input.success) {
      return fail(res, 400, 'INVALID_RETURN', 'Enter a positive return quantity with up to three decimal places.');
    }
    const { quantity } = input.data;
    const previous = store.getMaterialMovements(order.id).find(item => item.requestId === requestId.data);
    if (previous) {
      if (previous.type !== 'RETURN_FROM_LINE' || previous.reservationId !== reservationId ||
          previous.issueId !== issueId || previous.quantity !== quantity) {
        return fail(res, 409, 'MOVEMENT_CONFLICT', 'This material movement reference is already in use.');
      }
      return res.json({ success: true, data: readiness(order) });
    }
    const balance = orderReservations(order.id).find(item => item.record.id === reservationId);
    const issue = balance?.issues.find(item => item.id === issueId);
    if (!balance || !issue) return fail(res, 404, 'ISSUE_NOT_FOUND', 'Production issue not found on this reservation.');
    const warehouses = warehouseIds(order);
    const stock = store.getStockInventory().find(item => item.id === balance.record.stockId && warehouses.has(item.warehouseId));
    if (!stock || quantity > issue.returnableQty) {
      return fail(res, 409, 'STOCK_CHANGED', 'Quantity exceeds the remaining amount that can be returned from this issue.');
    }
    recordMovement(req, order, stock, {
      requestId: requestId.data, orderId: order.id, reservationId, stockId: stock.id, lotNumber: stock.lotNumber,
      binCode: stock.binCode, lineId: issue.lineId, issueId
    }, quantity, issue.lineName);
    return res.status(201).json({ success: true, data: readiness(order) });
  }
};

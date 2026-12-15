import { Router } from 'express';
import { SYSTEM_PERMISSIONS } from '../config/constants';
import { authenticateToken, requirePermission } from '../middleware/auth';
import { AuditController } from '../modules/audit/audit.controller';
import { AuthController } from '../modules/auth/auth.controller';
import { OrganizationController } from '../modules/organization/org.controller';

const router = Router();

// ==========================================
// 1. Auth & User Access Routes (/auth)
// ==========================================
router.post('/auth/login', AuthController.login);
router.post('/auth/refresh-token', AuthController.refreshToken);

router.use(authenticateToken);
router.post('/auth/register', requirePermission(SYSTEM_PERMISSIONS.MANAGE_USERS), AuthController.register);
router.get('/auth/roles', AuthController.getRoles);

// Protected Auth Routes
router.get('/auth/me', AuthController.getMe);
router.get(
  '/auth/users',
  requirePermission(SYSTEM_PERMISSIONS.VIEW_USERS),
  AuthController.getUsers
);
router.put(
  '/auth/users/:id/role',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_USERS),
  AuthController.updateUserRole
);

// ==========================================
// 2. Organization Hierarchy Routes (/organization)
// ==========================================
router.get('/organization/hierarchy', OrganizationController.getHierarchy);
router.get('/organization/factories', OrganizationController.getFactories);
router.get('/organization/factories/:id', OrganizationController.getFactoryById);
router.get('/organization/warehouses', OrganizationController.getWarehouses);

// Protected Organization Mutation Routes
router.post(
  '/organization/factories',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_ORGANIZATION),
  OrganizationController.createFactory
);
router.post(
  '/organization/lines',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_ORGANIZATION),
  OrganizationController.createProductionLine
);

// ==========================================
// 3. System Audit Log Routes (/audit)
// ==========================================
router.get(
  '/audit/logs',
  requirePermission(SYSTEM_PERMISSIONS.VIEW_AUDIT_LOGS),
  AuditController.getLogs
);

// ==========================================
// 4. Phase 2: Merchandising & Commercial Routes
// ==========================================
import { MerchandisingController } from '../modules/merchandising/merchandising.controller';
import { MaterialReadinessController } from '../modules/merchandising/materialReadiness.controller';

// Buyers
router.get('/buyers', MerchandisingController.getBuyers);
router.get('/buyers/:id', MerchandisingController.getBuyerById);
router.post(
  '/buyers',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_BUYERS),
  MerchandisingController.createBuyer
);

// Styles & Tech Packs
router.get('/styles', MerchandisingController.getStyles);
router.get('/styles/:id', MerchandisingController.getStyleById);
router.post(
  '/styles',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_STYLES),
  MerchandisingController.createStyle
);

// Costing Sheets & Margin Control
router.get('/costing', requirePermission(SYSTEM_PERMISSIONS.VIEW_COSTING), MerchandisingController.getCostingSheets);
router.post(
  '/costing',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_COSTING),
  MerchandisingController.createCostingSheet
);
router.put(
  '/costing/:id/approve',
  requirePermission(SYSTEM_PERMISSIONS.APPROVE_COSTING),
  MerchandisingController.approveCostingSheet
);

// Buyer Purchase Orders & BOM / MRP
router.get('/orders/po', MerchandisingController.getPurchaseOrders);
router.get('/orders/po/:id', MerchandisingController.getPurchaseOrderById);
router.get('/orders/po/:id/material-readiness', MaterialReadinessController.get);
router.post('/orders/po/:id/materials', requirePermission(SYSTEM_PERMISSIONS.MANAGE_ORDERS), MaterialReadinessController.addMaterial);
router.put('/orders/po/:id/materials/:materialId/sku', requirePermission(SYSTEM_PERMISSIONS.MANAGE_ORDERS), MaterialReadinessController.linkSku);
router.put('/orders/po/:id/material-reservations/:reservationId', requirePermission(SYSTEM_PERMISSIONS.MANAGE_INVENTORY), MaterialReadinessController.reserve);
router.put('/orders/po/:id/material-reservations/:reservationId/release', requirePermission(SYSTEM_PERMISSIONS.MANAGE_INVENTORY), MaterialReadinessController.release);
router.put('/orders/po/:id/material-reservations/:reservationId/issues/:requestId',
  requirePermission(SYSTEM_PERMISSIONS.ISSUE_STOCK), MaterialReadinessController.issue);
router.put('/orders/po/:id/material-reservations/:reservationId/issues/:issueId/returns/:requestId',
  requirePermission(SYSTEM_PERMISSIONS.ISSUE_STOCK), MaterialReadinessController.receiveReturn);
router.post(
  '/orders/po',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_ORDERS),
  MerchandisingController.createPurchaseOrder
);
router.post('/orders/po/import', requirePermission(SYSTEM_PERMISSIONS.MANAGE_ORDERS), MerchandisingController.importPurchaseOrders);
router.put('/orders/po/:id/actions', requirePermission(SYSTEM_PERMISSIONS.MANAGE_ORDERS), MerchandisingController.saveOrderAction);
router.put(
  '/orders/po/:id/status',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_ORDERS),
  MerchandisingController.updatePOStatus
);

// ==========================================
// 5. Phase 3: Supply Chain, Procurement & Inventory Routes
// ==========================================
import { SupplyChainController } from '../modules/supplychain/supplychain.controller';

// Suppliers
router.get('/suppliers', SupplyChainController.getSuppliers);
router.get('/suppliers/:id', SupplyChainController.getSupplierById);
router.post(
  '/suppliers',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_SUPPLIERS),
  SupplyChainController.createSupplier
);

// Purchase Requisitions
router.get('/requisitions', SupplyChainController.getRequisitions);
router.post(
  '/requisitions',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_REQUISITIONS),
  SupplyChainController.createRequisition
);
router.put(
  '/requisitions/:id/approve',
  requirePermission(SYSTEM_PERMISSIONS.APPROVE_REQUISITIONS),
  SupplyChainController.approveRequisition
);

// Supplier Purchase Orders
router.get('/procurement/orders', SupplyChainController.getSupplierPOs);
router.post(
  '/procurement/orders',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_REQUISITIONS),
  SupplyChainController.createSupplierPO
);

// Goods Received Notes (GRN)
router.get('/grn', SupplyChainController.getGRNs);
router.post(
  '/grn',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_INVENTORY),
  SupplyChainController.createGRN
);

// Inventory Stock & Issuance (Strict Negative Check)
router.get('/inventory/stock', SupplyChainController.getStockInventory);
router.get('/inventory/transactions', SupplyChainController.getStockTransactions);
router.post(
  '/inventory/transactions/issue',
  requirePermission(SYSTEM_PERMISSIONS.ISSUE_STOCK),
  SupplyChainController.issueStock
);

// ==========================================
// 6. Phase 4: Production Management Routes
// ==========================================
import { ProductionController } from '../modules/production/production.controller';

router.get('/production/setup', ProductionController.getSetup);

// Fabric Relaxation (24h Countdown)
router.get('/production/relaxation', ProductionController.getFabricRelaxations);
router.post(
  '/production/relaxation',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_CUTTING),
  ProductionController.startFabricRelaxation
);
router.put(
  '/production/relaxation/:id/complete',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_CUTTING),
  ProductionController.completeFabricRelaxation
);

// Cut Orders & Bundles
router.get('/production/cut-orders', ProductionController.getCutOrders);
router.get('/production/cut-orders/:id', ProductionController.getCutOrderById);
router.post(
  '/production/cut-orders',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_CUTTING),
  ProductionController.createCutOrder
);
router.post(
  '/production/cut-orders/:id/bundles',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_CUTTING),
  ProductionController.generateBundles
);
router.get('/production/bundles', ProductionController.getBundles);

// Sewing Floor Output & Lines Summary
router.get('/production/sewing/hourly', ProductionController.getSewingHourly);
router.post(
  '/production/sewing/hourly',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_SEWING),
  ProductionController.recordSewingHourly
);
router.get('/production/sewing/lines-summary', ProductionController.getSewingLinesSummary);

// Finishing & Packing
router.get('/production/finishing', ProductionController.getFinishingBatches);
router.put(
  '/production/finishing/:id/stage',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_FINISHING),
  ProductionController.updateFinishingStage
);
router.get('/production/packing', ProductionController.getCartonRecords);
router.post(
  '/production/packing',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_PACKING),
  ProductionController.createCartonRecord
);

// ==========================================
// 7. Phase 5: Core QA/QC Suite, Defect Severity & AQL 2.5
// ==========================================
import * as QaController from '../modules/qa/qa.controller';

// Fabric 4-Point System
router.get('/qa/setup', QaController.getSetup);
router.get('/qa/fabric-4point', QaController.getFabricInspections);
router.post(
  '/qa/fabric-4point',
  requirePermission(SYSTEM_PERMISSIONS.CONDUCT_INSPECTION),
  QaController.createFabricInspection
);

// Inline & End-line Sewing Defects
router.get('/qa/inspections', QaController.getSewingDefects);
router.post(
  '/qa/inspections',
  requirePermission(SYSTEM_PERMISSIONS.CONDUCT_INSPECTION),
  QaController.createSewingDefect
);

// Rework Orders
router.get('/qa/rework-orders', QaController.getReworkOrders);
router.put(
  '/qa/rework-orders/:id/status',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_REWORK),
  QaController.updateReworkStatus
);

// CAPA 5-Whys Root Cause
router.get('/qa/capa', QaController.getCapaRecords);
router.post(
  '/qa/capa',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_CAPA),
  QaController.createCapaRecord
);
router.put(
  '/qa/capa/:id/verify',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_CAPA),
  QaController.verifyCapa
);

// ISO 2859-1 / AQL 2.5 Sampling Inspections
router.get('/qa/aql', QaController.getAqlInspections);
router.post(
  '/qa/aql/calculate',
  requirePermission(SYSTEM_PERMISSIONS.APPROVE_AQL),
  QaController.calculateAndCreateAqlSampling
);

// ==========================================
// 8. Phase 6: Shipment, Export Invoices & Logistics
// ==========================================
import * as ShipmentController from '../modules/shipment/shipment.controller';

// Shipment registry & Quality Gate check
router.get('/shipments', ShipmentController.getShipments);
router.get('/shipments/verify-gate', ShipmentController.verifyAqlQualityGate);
router.get('/shipments/:id', ShipmentController.getShipmentById);
router.post(
  '/shipments',
  requirePermission(SYSTEM_PERMISSIONS.APPROVE_SHIPMENT),
  ShipmentController.createShipment
);
router.put(
  '/shipments/:id/status',
  requirePermission(SYSTEM_PERMISSIONS.APPROVE_SHIPMENT),
  ShipmentController.updateShipmentStatus
);

// Commercial Invoices
router.get('/shipments/docs/invoices', ShipmentController.getCommercialInvoices);
router.post(
  '/shipments/docs/invoices',
  requirePermission(SYSTEM_PERMISSIONS.APPROVE_SHIPMENT),
  ShipmentController.createCommercialInvoice
);

// Export Packing Lists
router.get('/shipments/docs/packing-lists', ShipmentController.getPackingLists);
router.post(
  '/shipments/docs/packing-lists',
  requirePermission(SYSTEM_PERMISSIONS.APPROVE_SHIPMENT),
  ShipmentController.createPackingList
);

// Security Gate Passes
router.get('/shipments/gate-passes', ShipmentController.getGatePasses);
router.post(
  '/shipments/gate-passes',
  requirePermission(SYSTEM_PERMISSIONS.APPROVE_SHIPMENT),
  ShipmentController.createGatePass
);
router.put(
  '/shipments/gate-passes/:id/status',
  requirePermission(SYSTEM_PERMISSIONS.APPROVE_SHIPMENT),
  ShipmentController.updateGatePassStatus
);

// ==========================================
// 9. Phase 7: Factory Operations (HR, Maintenance, Finance, Compliance)
// ==========================================
import * as OpsController from '../modules/operations/operations.controller';

// HR & Biometric Payroll
router.get('/operations/hr/employees', requirePermission(SYSTEM_PERMISSIONS.MANAGE_HR), OpsController.getEmployees);
router.post(
  '/operations/hr/employees',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_HR),
  OpsController.createEmployee
);
router.get('/operations/hr/attendance', requirePermission(SYSTEM_PERMISSIONS.MANAGE_HR), OpsController.getAttendance);
router.post(
  '/operations/hr/attendance',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_HR),
  OpsController.recordAttendance
);
router.get('/operations/hr/payroll', requirePermission(SYSTEM_PERMISSIONS.MANAGE_HR), OpsController.getPayroll);
router.post(
  '/operations/hr/payroll/calculate',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_HR),
  OpsController.calculateMonthlyPayroll
);

// Machinery & Preventive Maintenance
router.get('/operations/maintenance/machines', OpsController.getMachines);
router.post(
  '/operations/maintenance/machines',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_MAINTENANCE),
  OpsController.createMachine
);
router.get('/operations/maintenance/tickets', OpsController.getMaintenanceTickets);
router.post(
  '/operations/maintenance/tickets',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_MAINTENANCE),
  OpsController.createMaintenanceTicket
);
router.put(
  '/operations/maintenance/tickets/:id/resolve',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_MAINTENANCE),
  OpsController.resolveMaintenanceTicket
);

// Operational Finance & Cost Centers
router.get('/operations/finance/cost-centers', requirePermission(SYSTEM_PERMISSIONS.VIEW_FINANCE), OpsController.getCostCenters);
router.get('/operations/finance/transactions', requirePermission(SYSTEM_PERMISSIONS.VIEW_FINANCE), OpsController.getFinancialTransactions);
router.post(
  '/operations/finance/transactions',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_FINANCE),
  OpsController.createFinancialTransaction
);
router.get('/operations/finance/order-margin/:poNumber', requirePermission(SYSTEM_PERMISSIONS.VIEW_FINANCE), OpsController.getOrderProfitability);

// Compliance Audits
router.get('/operations/compliance/audits', OpsController.getComplianceAudits);
router.post(
  '/operations/compliance/audits',
  requirePermission(SYSTEM_PERMISSIONS.MANAGE_ORGANIZATION),
  OpsController.createComplianceAudit
);

// ==========================================
// 10. Phase 8: System Intelligence & Executive BI Routes (/analytics)
// ==========================================
import * as AnalyticsController from '../modules/analytics/analytics.controller';

// Order 360 Traceability
router.get('/analytics/order-traceability/:poNumber', AnalyticsController.getOrderTraceability);

// Executive BI & OEE Summary
router.get('/analytics/executive-summary', requirePermission(SYSTEM_PERMISSIONS.VIEW_EXECUTIVE_DASHBOARD), AnalyticsController.getExecutiveSummary);

// Real-Time System Alerts
router.get('/analytics/alerts', AnalyticsController.getAlerts);
router.post('/analytics/alerts/acknowledge', AnalyticsController.acknowledgeAlert);
router.post('/analytics/alerts/simulate', AnalyticsController.simulateAlert);

// Pareto & Comparative Benchmarks
router.get('/analytics/defects-pareto', AnalyticsController.getDefectsPareto);
router.get('/analytics/factory-comparison', requirePermission(SYSTEM_PERMISSIONS.VIEW_EXECUTIVE_DASHBOARD), AnalyticsController.getFactoryComparison);

export default router;



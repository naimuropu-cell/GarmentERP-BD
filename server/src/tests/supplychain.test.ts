process.env.NODE_ENV = 'test';
import http from 'http';
import { randomUUID } from 'node:crypto';
import app from '../index';

const PORT = 5057;
let server: http.Server;

function makeRequest(
  method: string,
  path: string,
  body?: any,
  token?: string
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : '';
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: PORT,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      },
      res => {
        let data = '';
        res.on('data', chunk => (data += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 500, body: JSON.parse(data) });
          } catch {
            resolve({ status: res.statusCode || 500, body: data });
          }
        });
      }
    );

    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runPhase3Tests() {
  console.log('\n🧪 Starting GarmentERP BD Phase 3 (Supply Chain, Procurement, GRN & Negative Stock Engine) Tests...\n');
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`  ✅ PASS: ${testName}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${testName}`);
      failed++;
    }
  }

  try {
    // 1. Authenticate as Super Admin
    const loginRes = await makeRequest('POST', '/api/v1/auth/login', {
      email: 'admin@garmenterp.com',
      password: 'Admin123!'
    });
    assert(loginRes.status === 200 && !!loginRes.body.data.accessToken, 'Super Admin Authentication & JWT Generation');
    const adminToken = loginRes.body.data.accessToken;

    // 2. Fetch Suppliers Directory
    const supListRes = await makeRequest('GET', '/api/v1/suppliers', null, adminToken);
    assert(
      supListRes.status === 200 && Array.isArray(supListRes.body.data) && supListRes.body.data.length >= 4,
      'List Bangladesh Raw Material Suppliers (Paramount, YKK, Coats, Dekko)'
    );

    // 3. Register New Certified Vendor
    const newSupRes = await makeRequest('POST', '/api/v1/suppliers', {
      name: 'Ha-Meem Denim Mills Ltd.',
      code: 'HAMEEM-BD',
      category: 'FABRIC',
      country: 'Bangladesh',
      city: 'Ashulia, Dhaka',
      leadTimeDays: 12,
      qualityRating: 4.80,
      onTimeDeliveryRate: 97.0,
      paymentTerms: 'LC 90 Days',
      contactPerson: 'Md. Delwar Hossain',
      email: 'denim-sales@hameemgroup.com',
      materialsSupplied: ['12.5oz Indigo Ring Denim', 'Stretch Twill 280 GSM']
    }, adminToken);
    assert(
      newSupRes.status === 201 && newSupRes.body.data.code === 'HAMEEM-BD',
      'Register New Certified Fabric Supplier (Ha-Meem Denim)'
    );

    // 4. Fetch Purchase Requisitions (Linked to Shortages)
    const prListRes = await makeRequest('GET', '/api/v1/requisitions', null, adminToken);
    assert(
      prListRes.status === 200 && prListRes.body.data.length >= 1,
      'Retrieve Purchase Requisitions triggered from PO Material Shortage'
    );

    // 5. Create New Requisition
    const newPrRes = await makeRequest('POST', '/api/v1/requisitions', {
      prNumber: `PR-TEST-${Date.now()}`,
      poNumber: 'PO-2026-002',
      buyerName: 'Target Brands Inc.',
      department: 'Merchandising & Sourcing',
      urgency: 'HIGH',
      items: [
        {
          sku: 'FAB-FLEECE-320',
          itemName: '80/20 Cotton/Poly 320 GSM Brushed Fleece',
          unit: 'KG',
          requiredQty: 7688,
          estimatedUnitPriceUsd: 5.20,
          estimatedTotalUsd: 39977.60,
          neededByDate: '2026-10-15'
        }
      ]
    }, adminToken);
    assert(
      newPrRes.status === 201 && newPrRes.body.data.status === 'PENDING_APPROVAL',
      'Draft Purchase Requisition for Fleece Shortage (7,688 KG)'
    );
    const createdPrId = newPrRes.body.data.id;

    // 6. Approve Purchase Requisition
    const approvePrRes = await makeRequest('PUT', `/api/v1/requisitions/${createdPrId}/approve`, {}, adminToken);
    assert(
      approvePrRes.status === 200 && approvePrRes.body.data.status === 'APPROVED',
      'Management Approval Gate for Purchase Requisition'
    );

    // 7. Generate Supplier Purchase Order (SPO)
    const newSpoRes = await makeRequest('POST', '/api/v1/procurement/orders', {
      spoNumber: `SPO-TEST-${Date.now()}`,
      prNumber: newPrRes.body.data.prNumber,
      supplierId: newSupRes.body.data.id,
      supplierName: 'Ha-Meem Denim Mills Ltd.',
      currency: 'USD',
      items: [
        {
          sku: 'FAB-FLEECE-320',
          itemName: '80/20 Cotton/Poly 320 GSM Brushed Fleece',
          unit: 'KG',
          orderedQty: 7688,
          unitPrice: 5.20
        }
      ]
    }, adminToken);
    assert(
      newSpoRes.status === 201 && newSpoRes.body.data.totalAmount > 0,
      'Dispatch Supplier Purchase Order (SPO) to Vendor'
    );

    const readinessPath = '/api/v1/orders/po/po-2026-002/material-readiness';
    const receipt = {
      spoNumber: newSpoRes.body.data.spoNumber,
      warehouseId: 'wh-savar-fabric',
      items: [{ sku: 'FAB-FLEECE-320', itemName: 'Brushed Fleece', unit: 'KG', orderedQty: 7688,
        receivedQty: 500, acceptedQty: 0, rejectedQty: 0, lotNumber: 'LOT-QC-HOLD', binCode: 'R-B2-04' }]
    };
    const pending = await makeRequest('POST', '/api/v1/grn', {
      ...receipt, grnNumber: 'GRN-QC-HOLD', qcInspectionStatus: 'PENDING_QC'
    }, adminToken);
    const beforeQC = (await makeRequest('GET', readinessPath, null, adminToken)).body.data.materials[0];
    const thisSupplierDue = beforeQC.supplierDue.find((due: any) => due.spoNumber === receipt.spoNumber);
    assert(pending.status === 201 && beforeQC.qcHoldQty === 500 && beforeQC.availableQty === 0 &&
      thisSupplierDue.quantity === 7188 && beforeQC.lots.length === 0,
      'Show linked inbound QC holds separately from supplier quantities still due and free stock');

    // 8. Record Goods Received Note (GRN) Inbound
    const grnRes = await makeRequest('POST', '/api/v1/grn', {
      grnNumber: `GRN-TEST-${Date.now()}`,
      spoNumber: newSpoRes.body.data.spoNumber,
      supplierName: 'Ha-Meem Denim Mills Ltd.',
      warehouseId: 'wh-savar-fabric',
      warehouseName: 'Central Bonded Fabric Warehouse',
      vehicleNumber: 'DHAKA-METRO-TA-18-4455',
      challanNumber: 'HM-CH-8831',
      driverName: 'Mohammad Rafiq',
      qcInspectionStatus: 'PASSED',
      items: [
        {
          sku: 'FAB-FLEECE-320',
          itemName: '80/20 Cotton/Poly 320 GSM Brushed Fleece',
          orderedQty: 7688,
          receivedQty: 7688,
          acceptedQty: 7688,
          rejectedQty: 0,
          unit: 'KG',
          lotNumber: 'LOT-HM-2026-F1',
          shadeBand: 'Band A (Delta-E < 0.4)',
          binCode: 'R-B2-04'
        }
      ]
    }, adminToken);
    assert(
      grnRes.status === 201 && grnRes.body.data.qcInspectionStatus === 'PASSED',
      'Record Inbound Gate Entry & QC Passed GRN'
    );

    // 9. Multi-Warehouse Stock Query (Verify Automatic Stock Addition)
    const stockRes = await makeRequest('GET', '/api/v1/inventory/stock', null, adminToken);
    const fleeceStock = stockRes.body.data.find((s: any) => s.sku === 'FAB-FLEECE-320');
    assert(
      stockRes.status === 200 && fleeceStock && fleeceStock.availableQty >= 7688,
      'Verify Stock Auto-Increment and Multi-Warehouse Bin Placement'
    );

    // 10. Issue Stock to Production Line
    const issueRes = await makeRequest('POST', '/api/v1/inventory/transactions/issue', {
      sku: 'FAB-FLEECE-320',
      quantity: 500,
      targetLine: 'Cut Table 01 (Gerber Spreader)',
      referenceDoc: 'LINE-ISSUE-SLIP-01',
      reason: 'Issue fabric rolls for Hoodie cut lay #1'
    }, adminToken);
    assert(
      issueRes.status === 200 && issueRes.body.data.updatedStock.availableQty === (fleeceStock.availableQty - 500),
      'Issue Stock to Production Line and Safely Deduct Inventory'
    );

    // 11. CRITICAL TEST: Attempt Negative Stock Issuance (Must be Rejected)
    const negativeAttemptRes = await makeRequest('POST', '/api/v1/inventory/transactions/issue', {
      sku: 'FAB-FLEECE-320',
      quantity: 9999999, // Way more than available stock
      targetLine: 'Sewing Line 01',
      referenceDoc: 'INVALID-SLIP',
      reason: 'Attempt unauthorized over-issuance'
    }, adminToken);
    assert(
      negativeAttemptRes.status === 400 &&
      negativeAttemptRes.body.error?.code === 'STOCK_ISSUANCE_REJECTED' &&
      negativeAttemptRes.body.error?.message.includes('Negative stock issuance is strictly rejected'),
      'Strict Negative Inventory Protection Engine: Block Over-Issuance with 400 Bad Request'
    );

    // 12. Stock Transactions Ledger Audit
    const txListRes = await makeRequest('GET', '/api/v1/inventory/transactions', null, adminToken);
    assert(
      txListRes.status === 200 && txListRes.body.data.length >= 2,
      'Audit Tamper-Evident Multi-Warehouse Stock Transaction Ledger'
    );

    const storeLogin = await makeRequest('POST', '/api/v1/auth/login', {
      email: 'store@garmenterp.com', password: 'Store123!'
    });
    const merchLogin = await makeRequest('POST', '/api/v1/auth/login', {
      email: 'merchandiser@garmenterp.com', password: 'Merch123!'
    });
    const storeToken = storeLogin.body.data.accessToken;
    const merchToken = merchLogin.body.data.accessToken;
    const source = '/api/v1/orders/po/po-2026-002';
    const orderInput = {
      buyerId: 'buy-target-03', styleId: 'stl-hoodie-02', unitPriceUsd: 14.5, exFactoryDeliveryDate: '2027-02-01',
      colorSizeBreakdown: [{ color: 'Grey', size: 'M', quantity: 1000 }]
    };
    const newOrder = await makeRequest('POST', '/api/v1/orders/po', {
      ...orderInput, poNumber: 'PO-RESERVATION-COMPETITOR', factoryId: 'fac-dhaka-01'
    }, merchToken);
    const competitor = `/api/v1/orders/po/${newOrder.body.data.id}`;
    const material = { itemName: 'Brushed Fleece', sku: 'FAB-FLEECE-320', itemType: 'FABRIC', unit: 'KG', totalRequiredQty: 6000 };
    const added = await makeRequest('POST', competitor + '/materials', material, merchToken);
    const competitorMaterial = added.body.data.materials[0];
    const duplicate = await makeRequest('POST', competitor + '/materials', material, merchToken);
    assert(added.status === 201 && competitorMaterial.requiredQty === 6000 && duplicate.status === 409,
      'Merchandiser adds a BOM requirement to an existing order and duplicate SKU/unit is rejected');

    const outsideOrder = await makeRequest('POST', '/api/v1/orders/po', {
      ...orderInput, poNumber: 'PO-RESERVATION-OTHER-FACTORY', factoryId: 'fac-gazipur-02'
    }, adminToken);
    const outside = `/api/v1/orders/po/${outsideOrder.body.data.id}`;
    const outsideBOM = await makeRequest('POST', outside + '/materials', material, adminToken);
    const options = { materialId: 'bom-h1', stockId: fleeceStock.id, quantity: 6000 };
    const outsideRead = await makeRequest('GET', outside + '/material-readiness', null, storeToken);
    const outsideWrite = await makeRequest('PUT', outside + '/material-reservations/' + randomUUID(),
      { ...options, materialId: outsideBOM.body.data.materials[0].id }, adminToken);
    const merchReserve = await makeRequest('PUT', source + '/material-reservations/' + randomUUID(), options, merchToken);
    assert(outsideRead.status === 404 && outsideWrite.status === 404 && merchReserve.status === 403,
      'Factory and inventory permissions protect readiness and lot reservations');

    const paths = [source, competitor];
    const reservationPaths = paths.map(path => path + '/material-reservations/' + randomUUID());
    const requests = [options, { ...options, materialId: competitorMaterial.id }];
    const attempts = await Promise.all(reservationPaths.map((path, index) => makeRequest('PUT', path, requests[index], storeToken)));
    const winner = attempts.findIndex(response => response.status === 201);
    const loser = 1 - winner;
    assert(winner >= 0 && attempts[loser]?.status === 409, 'Concurrent orders cannot both reserve the same lot balance');
    const retry = await makeRequest('PUT', reservationPaths[winner], requests[winner], storeToken);
    const afterReserve = (await makeRequest('GET', paths[loser] + '/material-readiness', null, merchToken)).body.data.materials[0];
    const stockAfter = (await makeRequest('GET', '/api/v1/inventory/stock', null, storeToken)).body.data
      .find((stock: any) => stock.id === fleeceStock.id);
    const blockedIssue = await makeRequest('POST', '/api/v1/inventory/transactions/issue', {
      sku: material.sku, stockId: fleeceStock.id, quantity: 1189, targetLine: 'Cut Table 01'
    }, storeToken);
    assert(retry.status === 200 && stockAfter.availableQty === 1188 && stockAfter.reservedQty === 6000 &&
      stockAfter.totalQty === 7188 && afterReserve.shortageQty === afterReserve.requiredQty - 1188 && blockedIssue.status === 400,
      'Reservation retries are idempotent and competing orders see the live shortage while ordinary issue protects the hold');

    const release = await makeRequest('PUT', reservationPaths[winner] + '/release', null, storeToken);
    const releaseRetry = await makeRequest('PUT', reservationPaths[winner] + '/release', null, storeToken);
    const reserveAfterRelease = await makeRequest('PUT', reservationPaths[loser], requests[loser], storeToken);
    assert(release.status === 200 && release.body.data.materials[0].reservations[0].releasedBy &&
      releaseRetry.body.data.materials[0].availableQty === 7188 && reserveAfterRelease.status === 201,
      'Release records its actor, restores stock once and lets the competing PO reserve it');

    const issuePath = reservationPaths[loser] + '/issues/' + randomUUID();
    const issueInput = { lineId: 'line-cut-1', quantity: 600.125 };
    const wrongLine = await makeRequest('PUT', issuePath, { ...issueInput, lineId: 'line-gazi-01' }, adminToken);
    const unauthorizedIssue = await makeRequest('PUT', issuePath, issueInput, merchToken);
    const overIssue = await makeRequest('PUT', issuePath, { ...issueInput, quantity: 6000.001 }, storeToken);
    assert(wrongLine.status === 404 && unauthorizedIssue.status === 403 && overIssue.status === 409,
      'Reserved issues require a same-factory production line, the inventory issue permission and sufficient reserved stock');

    const committedIssue = await makeRequest('PUT', issuePath, issueInput, storeToken);
    const issueRetry = await makeRequest('PUT', issuePath, issueInput, storeToken);
    const issueConflict = await makeRequest('PUT', issuePath, { ...issueInput, quantity: 600 }, storeToken);
    const afterIssue = committedIssue.body.data.materials[0];
    const issued = afterIssue.reservations[0].issues[0];
    const issueBalance = (await makeRequest('GET', '/api/v1/inventory/stock', null, storeToken)).body.data
      .find((stock: any) => stock.id === fleeceStock.id);
    assert(committedIssue.status === 201 && issueRetry.status === 200 && issueConflict.status === 409 &&
      afterIssue.issuedQty === 600.125 && afterIssue.reservedQty === 5399.875 && afterIssue.availableQty === 1188 &&
      afterIssue.remainingQty === afterIssue.requiredQty - 6000 && issued.lineName.includes('Cut Table 01') &&
      issueBalance.totalQty === 6587.875 && issueBalance.reservedQty === 5399.875,
      'Partial issue spends the reservation, preserves shortage coverage and records one same-factory line movement');

    const returnBase = reservationPaths[loser] + '/issues/' + issued.id + '/returns/';
    const returnPath = returnBase + randomUUID();
    const wrongIssueReturn = await makeRequest('PUT', reservationPaths[winner] + '/issues/' + issued.id + '/returns/' + randomUUID(),
      { quantity: 1 }, storeToken);
    const firstReturn = await makeRequest('PUT', returnPath, { quantity: 50.125 }, storeToken);
    const returnRetry = await makeRequest('PUT', returnPath, { quantity: 50.125 }, storeToken);
    const returnTooMuch = await makeRequest('PUT', returnBase + randomUUID(), { quantity: 550.001 }, storeToken);
    const afterReturn = firstReturn.body.data.materials[0];
    assert(wrongIssueReturn.status === 404 && firstReturn.status === 201 && returnRetry.status === 200 && returnTooMuch.status === 409 &&
      afterReturn.returnedQty === 50.125 && afterReturn.issuedQty === 550 && afterReturn.reservedQty === 5399.875 &&
      afterReturn.availableQty === 1238.125 && afterReturn.remainingQty === afterReturn.requiredQty - 5949.875,
      'Linked returns restore the original lot as free stock exactly once and reopen the PO requirement');

    const competingReturns = await Promise.all([randomUUID(), randomUUID()]
      .map(id => makeRequest('PUT', returnBase + id, { quantity: 500 }, storeToken)));
    assert(competingReturns.filter(result => result.status === 201).length === 1 &&
      competingReturns.filter(result => result.status === 409).length === 1, 'Concurrent returns cannot exceed the issued quantity');

    const finalRelease = await makeRequest('PUT', reservationPaths[loser] + '/release', null, storeToken);
    const finalMaterial = finalRelease.body.data.materials[0];
    const finalStock = (await makeRequest('GET', '/api/v1/inventory/stock', null, storeToken)).body.data
      .find((stock: any) => stock.id === fleeceStock.id);
    const movements = (await makeRequest('GET', '/api/v1/inventory/transactions', null, storeToken)).body.data
      .filter((tx: any) => tx.materialMovement?.reservationId === finalMaterial.reservations[0].id);
    assert(finalRelease.status === 200 && finalMaterial.issuedQty === 50 && finalMaterial.reservedQty === 0 &&
      finalMaterial.reservations[0].releasedQty === 5399.875 && finalStock.totalQty === 7138 && finalStock.availableQty === 7138 &&
      movements.length === 3 && movements.filter((tx: any) => tx.type === 'RETURN_FROM_LINE')
        .every((tx: any) => tx.materialMovement?.issueId === issued.id && tx.materialMovement?.stockId === fleeceStock.id),
      'Release after production restores only unissued stock and the ledger links returns to their original issue and lot');

  } catch (error) {
    console.error('Test execution error:', error);
    failed++;
  } finally {
    console.log(`\n========================================`);
    console.log(`Phase 3 Test Results: ${passed} Passed, ${failed} Failed`);
    console.log(`========================================\n`);

    server.close(() => {
      process.exit(failed > 0 ? 1 : 0);
    });
  }
}

server = app.listen(PORT, () => {
  runPhase3Tests();
});

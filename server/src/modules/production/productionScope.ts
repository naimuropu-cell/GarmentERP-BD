import { AuthenticatedRequest, canAccessFactory } from '../../middleware/auth';
import { store } from '../../services/store';
import { CutOrder, FabricRelaxationRecord, SewingHourlyOutput } from '../../types/production';

export function factoryForBin(binCode: string): string | undefined {
  const matches = store.getFactories().filter(factory => factory.warehouses
    .some(warehouse => warehouse.binLocations.some(bin => bin.binCode === binCode)));
  return matches.length === 1 ? matches[0].id : undefined;
}

export function factoryForRelaxation(record: FabricRelaxationRecord): string | undefined {
  return record.factoryId ?? factoryForBin(record.warehouseBin);
}

export function productionScope(req: AuthenticatedRequest) {
  const selected = req.query.factoryId;
  const factories = store.getFactories().filter(factory =>
    canAccessFactory(req.user, factory.id) && (selected === undefined || selected === factory.id));
  const factoriesById = new Map(factories.map(factory => [factory.id, factory]));
  const orders = store.getAllPurchaseOrders().filter(order => factoriesById.has(order.factoryId));
  const ordersByNumber = new Map(orders.map(order => [order.poNumber, order]));
  const lines = factories.flatMap(factory => factory.buildings.flatMap(building =>
    building.floors.flatMap(floor => floor.departments.flatMap(department =>
      department.lines.map(line => ({ factoryId: factory.id, type: department.type, line }))))));
  const linesById = new Map(lines.map(item => [item.line.id, item]));

  const matchesCut = (cut: CutOrder) => {
    const order = ordersByNumber.get(cut.poNumber);
    const table = linesById.get(cut.cuttingTableId);
    return Boolean(order && order.id === cut.poId && order.factoryId === table?.factoryId && table.type === 'CUTTING');
  };

  const matchesSewing = (log: Pick<SewingHourlyOutput, 'lineId' | 'poNumber'>) => {
    const order = ordersByNumber.get(log.poNumber);
    const line = linesById.get(log.lineId);
    return Boolean(order && order.factoryId === line?.factoryId && line.type === 'SEWING');
  };

  return { factories, factoriesById, ordersByNumber, lines, linesById, matchesCut, matchesSewing };
}

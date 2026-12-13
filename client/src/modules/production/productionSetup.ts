import { BuyerPurchaseOrder } from '../../types/merchandising';

export type FloorOrder = Pick<BuyerPurchaseOrder, 'id' | 'poNumber' | 'factoryId' | 'styleNumber' | 'styleName' | 'colorSizeBreakdown'>;

export interface ProductionSetup {
  orders: FloorOrder[];
  cuttingTables: { id: string; name: string }[];
  bins: { code: string; name: string }[];
}

export const emptySetup: ProductionSetup = { orders: [], cuttingTables: [], bins: [] };

export function productionPath(factoryId: string, endpoint: string) {
  return `/api/v1/production/${endpoint}?factoryId=${encodeURIComponent(factoryId)}`;
}

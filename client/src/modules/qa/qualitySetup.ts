export interface QualitySetup {
  orders: { id: string; poNumber: string; styleNumber: string; buyerName: string }[];
  lines: { id: string; name: string }[];
}

export const emptyQualitySetup: QualitySetup = { orders: [], lines: [] };

export function qualityPath(factoryId: string, endpoint: string) {
  return `/api/v1/qa/${endpoint}?factoryId=${encodeURIComponent(factoryId)}`;
}

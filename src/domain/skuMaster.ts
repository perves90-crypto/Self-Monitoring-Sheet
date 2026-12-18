export type CentralSkuRecord = {
  id: string; code: string; name: string; category: string; subcategory?: string;
  productCode?: string; unit: string; piecesPerCarton?: number; packSize?: string;
  barcode?: string; customFields?: Record<string, string>; opening: number; stock: number;
  reorder: number; price: number; dpRate?: number; tpRate?: number; active: boolean;
};
export const SKU_MASTER_STORAGE_KEY = 'sms-sku-stock-v1';
export const SKU_MASTER_FIELDS_KEY = 'sms-sku-master-fields-v1';

/** Read the same SKU catalogue maintained by SKU & Stock. */
export function getCentralSkuMaster(): CentralSkuRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(SKU_MASTER_STORAGE_KEY) || '{}');
    return Array.isArray(parsed.skus) ? parsed.skus : [];
  } catch { return []; }
}
export function getCentralSkuByCode(code: string): CentralSkuRecord | undefined {
  const normalized = code.trim().toUpperCase();
  return getCentralSkuMaster().find((sku) => sku.code.toUpperCase() === normalized);
}
export function getCentralSkuMasterFields(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(SKU_MASTER_FIELDS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

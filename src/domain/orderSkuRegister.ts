export type RegisterSku = { code: string; category?: string; subcategory?: string };
export type PreviousOrderLine = { skuCode: string; cartons: number };

/** Category-grouped, deterministic register with a stable visible serial (1..N). */
export function buildOrderSkuRegister<T extends RegisterSku>(master: readonly T[]) {
  return master
    .filter((sku) => Boolean(sku.code))
    .slice()
    .sort((a, b) =>
      (a.category || '').localeCompare(b.category || '') ||
      (a.subcategory || '').localeCompare(b.subcategory || '') ||
      a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' }),
    )
    .map((sku, index) => ({ sku, serial: index + 1 }));
}

/** IMS is limited to the distinct SKUs actually present in the linked previous-day Order. */
export function buildImsSkuRegister<T extends RegisterSku>(
  order: readonly PreviousOrderLine[],
  master: readonly T[],
) {
  const byCode = new Map(master.map((sku) => [sku.code.trim().toUpperCase(), sku]));
  const seen = new Set<string>();
  return order.flatMap((line) => {
    const key = line.skuCode.trim().toUpperCase();
    const sku = byCode.get(key);
    if (!sku || seen.has(key)) return [];
    seen.add(key);
    return [sku];
  });
}

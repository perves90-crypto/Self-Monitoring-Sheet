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
  const requested = new Set(order.map((line) => line.skuCode.trim().toUpperCase()));
  return buildOrderSkuRegister(master.filter((sku) => requested.has(sku.code.trim().toUpperCase())))
    .map(({ sku }) => sku);
}

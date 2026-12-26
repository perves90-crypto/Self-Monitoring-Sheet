export type OfflineSalesLine = {
  sku_id: string;
  order_qty: number;
  order_value: number;
  ims_qty: number;
  ims_value: number;
};

const numericValue = (value: unknown) => Number(value || 0);

/** Compare the full committed payload before treating an existing report as an idempotent offline sync. */
export const offlineLinesMatch = (existing: unknown, queued: OfflineSalesLine[]): boolean => {
  if (!Array.isArray(existing) || existing.length !== queued.length) return false;
  const normalize = (rows: OfflineSalesLine[]) => rows.map(line => ({
    sku_id: String(line.sku_id),
    order_qty: numericValue(line.order_qty),
    order_value: numericValue(line.order_value),
    ims_qty: numericValue(line.ims_qty),
    ims_value: numericValue(line.ims_value),
  })).sort((a, b) => a.sku_id.localeCompare(b.sku_id));
  const left = normalize(existing as OfflineSalesLine[]);
  const right = normalize(queued);
  return left.every((line, index) => line.sku_id === right[index].sku_id
    && Math.abs(line.order_qty - right[index].order_qty) < 1e-8
    && Math.abs(line.order_value - right[index].order_value) < 1e-6
    && Math.abs(line.ims_qty - right[index].ims_qty) < 1e-8
    && Math.abs(line.ims_value - right[index].ims_value) < 1e-6);
};

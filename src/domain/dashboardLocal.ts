import type { CentralSkuRecord } from './skuMaster';

export interface LocalOrderImsLine { skuCode: string; cartons: number }
export interface LocalOrderImsEntry {
  id: string; date: string; employeeId: string; employeeName: string;
  order: LocalOrderImsLine[]; ims: LocalOrderImsLine[];
  status: string; createdAt: string; updatedAt: string;
}
export interface DashboardLocalSnapshot {
  orderCartons: number;
  imsCartons: number;
  orderValue: number;
  imsValue: number;
  nonExecutionCartons: number;
  nonExecutionRate: number;
  dailySales: { date: string; cartons: number; value: number }[];
  topSku: { code: string; name: string; cartons: number }[];
  bottomSku: { code: string; name: string; cartons: number }[];
  recordCount: number;
}

export const ORDER_IMS_STORAGE_KEY = 'sms-order-ims-entries-v1';

function safeLines(lines: LocalOrderImsLine[] | undefined): LocalOrderImsLine[] {
  if (!Array.isArray(lines)) return [];
  return lines.filter(line => line && typeof line.skuCode === 'string')
    .map(line => ({ skuCode: line.skuCode, cartons: Number.isFinite(Number(line.cartons)) ? Math.max(0, Number(line.cartons)) : 0 }));
}

/** Read the local preview entries and aggregate only approved entries when requested. */
export function buildLocalDashboardSnapshot(
  entries: LocalOrderImsEntry[],
  skuMaster: CentralSkuRecord[],
  month: string,
  includePending = false,
): DashboardLocalSnapshot {
  const monthPrefix = month + '-';
  const relevant = entries.filter(entry =>
    typeof entry.date === 'string' && entry.date.startsWith(monthPrefix) &&
    (includePending || entry.status === 'Approved' || entry.status === 'Approved by RSM' || entry.status === 'Approved by ASM')
  );
  const daily = new Map<string, number>();
  const skuTotals = new Map<string, number>();
  let orderCartons = 0;
  let imsCartons = 0;
  let orderValue = 0;
  let imsValue = 0;
  const priceByCode = new Map(skuMaster.map(sku => [sku.code, Number(sku.price ?? sku.dpRate ?? 0) || 0]));
  const dailyValues = new Map<string, number>();
  for (const entry of relevant) {
    for (const line of safeLines(entry.order)) { orderCartons += line.cartons; orderValue += line.cartons * (priceByCode.get(line.skuCode) ?? 0); }
    for (const line of safeLines(entry.ims)) {
      imsCartons += line.cartons;
      const lineValue = line.cartons * (priceByCode.get(line.skuCode) ?? 0);
      imsValue += lineValue;
      dailyValues.set(entry.date, (dailyValues.get(entry.date) ?? 0) + lineValue);
      skuTotals.set(line.skuCode, (skuTotals.get(line.skuCode) ?? 0) + line.cartons);
      daily.set(entry.date, (daily.get(entry.date) ?? 0) + line.cartons);
    }
  }
  const names = new Map(skuMaster.map(sku => [sku.code, sku.name]));
  const ranked = [...skuTotals.entries()].map(([code, cartons]) => ({
    code, name: names.get(code) ?? code, cartons,
  })).sort((a, b) => b.cartons - a.cartons || a.name.localeCompare(b.name));
  const nonExecutionCartons = Math.max(0, orderCartons - imsCartons);
  return {
    orderCartons, imsCartons, orderValue, imsValue, nonExecutionCartons,
    nonExecutionRate: orderCartons ? nonExecutionCartons / orderCartons * 100 : 0,
    dailySales: [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, cartons]) => ({ date, cartons, value: dailyValues.get(date) ?? 0 })),
    topSku: ranked.slice(0, 10),
    bottomSku: [...ranked].reverse().slice(0, 10),
    recordCount: relevant.length,
  };
}

export function readLocalOrderImsEntries(): LocalOrderImsEntry[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(ORDER_IMS_STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed as LocalOrderImsEntry[] : [];
  } catch { return []; }
}

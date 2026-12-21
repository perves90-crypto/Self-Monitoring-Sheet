import type { CentralSkuRecord } from './skuMaster';

export interface LocalOrderImsLine { skuCode: string; cartons: number; pieces?: number; value?: number }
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
  orderPieces: number;
  imsPieces: number;
  nonExecutionPieces: number;
  nonExecutionCartons: number;
  nonExecutionRate: number;
  dailySales: { date: string; cartons: number; pieces: number; value: number }[];
  topSku: { code: string; name: string; cartons: number; pieces: number; value: number }[];
  bottomSku: { code: string; name: string; cartons: number; pieces: number; value: number }[];
  recordCount: number;
}

export const ORDER_IMS_STORAGE_KEY = 'sms-order-ims-entries-v1';

function safeLines(lines: LocalOrderImsLine[] | undefined): LocalOrderImsLine[] {
  if (!Array.isArray(lines)) return [];
  return lines.filter(line => line && typeof line.skuCode === 'string')
    .map(line => ({ skuCode: line.skuCode, cartons: Number.isFinite(Number(line.cartons)) ? Math.max(0, Number(line.cartons)) : 0, pieces: Number.isFinite(Number(line.pieces)) ? Math.max(0, Number(line.pieces)) : 0, value: Number.isFinite(Number(line.value)) ? Math.max(0, Number(line.value)) : undefined }));
}

/** Aggregate only approved local entries for the selected calendar month. */
export function buildLocalDashboardSnapshot(
  entries: LocalOrderImsEntry[],
  skuMaster: CentralSkuRecord[],
  month: string,
  includePending = false,
): DashboardLocalSnapshot {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('month must be YYYY-MM');
  const monthPrefix = month + '-';
  const relevant = entries.filter(entry =>
    typeof entry.date === 'string' && entry.date.startsWith(monthPrefix) &&
    (includePending || ['Approved', 'Approved by RSM', 'Approved by ASM'].includes(entry.status))
  );
  const daily = new Map<string, number>();
  const dailyValues = new Map<string, number>();
  const dailyPieces = new Map<string, number>();
  const skuTotals = new Map<string, number>();
  const skuPieceTotals = new Map<string, number>();
  const skuValueTotals = new Map<string, number>();
  let orderCartons = 0;
  let imsCartons = 0;
  let orderValue = 0;
  let imsValue = 0;
  let orderPieces = 0;
  let imsPieces = 0;
  const pieceByCode = new Map(skuMaster.map(sku => [sku.code, Number(sku.piecesPerCarton) || 0]));
  // Order and IMS valuation follow the same TP-first rate priority as the entry screen.
  const priceByCode = new Map(skuMaster.map(sku => [
    sku.code,
    Number(sku.tpRate ?? sku.price ?? sku.dpRate ?? 0) || 0,
  ]));
  for (const entry of relevant) {
    for (const line of safeLines(entry.order)) {
      const ppc = pieceByCode.get(line.skuCode) ?? 0;
      const pieces = line.cartons * ppc + (line.pieces ?? 0);
      const cartonEquivalent = ppc > 0 ? pieces / ppc : line.cartons;
      orderCartons += cartonEquivalent;
      orderPieces += pieces;
      orderValue += line.value ?? cartonEquivalent * (priceByCode.get(line.skuCode) ?? 0);
    }
    for (const line of safeLines(entry.ims)) {
      const ppc = pieceByCode.get(line.skuCode) ?? 0;
      const pieces = line.cartons * ppc + (line.pieces ?? 0);
      const cartonEquivalent = ppc > 0 ? pieces / ppc : line.cartons;
      imsCartons += cartonEquivalent;
      imsPieces += pieces;
      const lineValue = line.value ?? cartonEquivalent * (priceByCode.get(line.skuCode) ?? 0);
      imsValue += lineValue;
      dailyValues.set(entry.date, (dailyValues.get(entry.date) ?? 0) + lineValue);
      dailyPieces.set(entry.date, (dailyPieces.get(entry.date) ?? 0) + pieces);
      daily.set(entry.date, (daily.get(entry.date) ?? 0) + cartonEquivalent);
      skuTotals.set(line.skuCode, (skuTotals.get(line.skuCode) ?? 0) + cartonEquivalent);
      skuPieceTotals.set(line.skuCode, (skuPieceTotals.get(line.skuCode) ?? 0) + pieces);
      skuValueTotals.set(line.skuCode, (skuValueTotals.get(line.skuCode) ?? 0) + lineValue);
    }
  }
  const activeSkus = skuMaster.filter(sku => sku.active);
  const seen = new Set<string>();
  const ranked = activeSkus.filter(sku => {
    if (seen.has(sku.code)) return false;
    seen.add(sku.code);
    return true;
  }).map(sku => ({
    code: sku.code,
    name: sku.name,
    cartons: skuTotals.get(sku.code) ?? 0,
    pieces: skuPieceTotals.get(sku.code) ?? 0,
    value: (skuTotals.get(sku.code) ?? 0) * (priceByCode.get(sku.code) ?? 0),
  })).sort((a, b) => b.cartons - a.cartons || a.name.localeCompare(b.name));
  const nonExecutionCartons = Math.max(0, orderCartons - imsCartons);
  return {
    orderCartons, imsCartons, orderValue, imsValue, orderPieces, imsPieces, nonExecutionPieces: Math.max(0, orderPieces - imsPieces), nonExecutionCartons,
    nonExecutionRate: orderCartons ? nonExecutionCartons / orderCartons * 100 : 0,
    dailySales: [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, cartons]) => ({
      date, cartons, pieces: dailyPieces.get(date) ?? 0, value: dailyValues.get(date) ?? 0,
    })),
    topSku: ranked.slice(0, 10),
    bottomSku: [...ranked].sort((a, b) => a.cartons - b.cartons || a.name.localeCompare(b.name)).slice(0, 10),
    recordCount: relevant.length,
  };
}

export function readLocalOrderImsEntries(): LocalOrderImsEntry[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(ORDER_IMS_STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed as LocalOrderImsEntry[] : [];
  } catch { return []; }
}

import { calculateSalesPerformance, type CalendarDay } from './calculations';

export interface SkuTarget {
  skuCode: string;
  skuName: string;
  targetCartons: number;
}

export interface SkuSales {
  skuCode: string;
  salesCartons: number;
}

export interface DashboardKpiInput {
  targetAmount: number;
  salesAmount: number;
  totalWorkingDays: number;
  elapsedWorkingDays: number;
  remainingWorkingDays: number;
}

export interface DashboardKpis {
  target: number;
  sales: number;
  balance: number;
  achievementRate: number;
  adt: number;
  ads: number;
  rdt: number | null;
  landing: number;
}

export interface SkuRank {
  skuCode: string;
  skuName: string;
  targetCartons: number;
  salesCartons: number;
  achievementRate: number;
}

const nonNegative = (value: number, label: string) => {
  if (!Number.isFinite(value) || value < 0) throw new Error(label + ' must be a finite non-negative number');
  return value;
};

/**
 * Monetary dashboard definitions:
 * ADT = target / total working days
 * ADS = achieved sales / elapsed working days
 * RDT = ceil(balance / remaining working days)
 * Landing = sales + (ADS * remaining working days)
 * Values are in the same currency unit as targetAmount and salesAmount.
 */
export function calculateDashboardKpis(input: DashboardKpiInput): DashboardKpis {
  const target = nonNegative(input.targetAmount, 'targetAmount');
  const sales = nonNegative(input.salesAmount, 'salesAmount');
  const totalDays = nonNegative(input.totalWorkingDays, 'totalWorkingDays');
  const elapsedDays = nonNegative(input.elapsedWorkingDays, 'elapsedWorkingDays');
  const remainingDays = nonNegative(input.remainingWorkingDays, 'remainingWorkingDays');
  if (elapsedDays + remainingDays !== totalDays) {
    throw new Error('elapsedWorkingDays + remainingWorkingDays must equal totalWorkingDays');
  }
  const balance = Math.max(target - sales, 0);
  const adt = totalDays === 0 ? 0 : target / totalDays;
  const ads = elapsedDays === 0 ? 0 : sales / elapsedDays;
  const rdt = remainingDays === 0 ? null : Math.ceil(balance / remainingDays);
  const landing = sales + ads * remainingDays;
  return {
    target,
    sales,
    balance,
    achievementRate: target === 0 ? 0 : sales / target,
    adt,
    ads,
    rdt,
    landing,
  };
}

/** Rank each active SKU once; zero-sales SKUs remain eligible for Bottom 10. */
export function rankSkuPerformance(
  activeSkus: SkuTarget[],
  salesBySku: SkuSales[],
): { top: SkuRank[]; bottom: SkuRank[] } {
  const salesMap = new Map<string, number>();
  for (const row of salesBySku) {
    salesMap.set(row.skuCode, (salesMap.get(row.skuCode) ?? 0) + nonNegative(row.salesCartons, 'salesCartons'));
  }
  const seen = new Set<string>();
  const rows = activeSkus.map(sku => {
    if (seen.has(sku.skuCode)) throw new Error('Duplicate active SKU: ' + sku.skuCode);
    seen.add(sku.skuCode);
    const target = nonNegative(sku.targetCartons, 'targetCartons');
    const sales = salesMap.get(sku.skuCode) ?? 0;
    return {
      skuCode: sku.skuCode,
      skuName: sku.skuName,
      targetCartons: target,
      salesCartons: sales,
      achievementRate: target === 0 ? 0 : sales / target,
    };
  });
  const top = [...rows].sort((a, b) => b.salesCartons - a.salesCartons || a.skuName.localeCompare(b.skuName)).slice(0, 10);
  const bottom = [...rows].sort((a, b) => a.salesCartons - b.salesCartons || a.skuName.localeCompare(b.skuName)).slice(0, 10);
  return { top, bottom };
}

const isIsoCalendarDate = (value: string): boolean => {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

/** Produces one amount per calendar date; only explicit Off Days are excluded. */
export function aggregateDailySalesAmounts(
  entries: { date: string; amount: number }[],
  calendar: CalendarDay[],
  visibleStartDate: string,
  visibleEndDate: string,
): { date: string; amount: number }[] {
  if (!isIsoCalendarDate(visibleStartDate) || !isIsoCalendarDate(visibleEndDate)) {
    throw new Error('Invalid visible date range');
  }
  const start = new Date(visibleStartDate + 'T00:00:00.000Z');
  const end = new Date(visibleEndDate + 'T00:00:00.000Z');
  if (start > end) throw new Error('Invalid visible date range');

  const statusByDate = new Map<string, CalendarDay['status']>();
  for (const day of calendar) {
    if (!isIsoCalendarDate(day.date)) throw new Error('Invalid calendar date: ' + day.date);
    if (day.status !== 'working' && day.status !== 'off') {
      throw new Error('Invalid calendar status: ' + day.status);
    }
    if (statusByDate.has(day.date)) throw new Error('Duplicate calendar date: ' + day.date);
    statusByDate.set(day.date, day.status);
  }

  const amountByDate = new Map<string, number>();
  for (const entry of entries) {
    if (!isIsoCalendarDate(entry.date)) throw new Error('Invalid sales entry date: ' + entry.date);
    nonNegative(entry.amount, 'daily sales amount');
    amountByDate.set(entry.date, (amountByDate.get(entry.date) ?? 0) + entry.amount);
  }
  const output: { date: string; amount: number }[] = [];
  for (let cursor = new Date(start); cursor <= end; cursor = new Date(cursor.getTime() + 86_400_000)) {
    const date = cursor.toISOString().slice(0, 10);
    const status = statusByDate.get(date);
    if (status === undefined) throw new Error('Calendar status is missing for ' + date);
    if (status === 'working') output.push({ date, amount: amountByDate.get(date) ?? 0 });
  }
  return output;
}

export { calculateSalesPerformance };

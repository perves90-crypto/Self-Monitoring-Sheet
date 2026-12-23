export type CentralWorkCalendarRow = { work_date: string; day_status: string };

/** Missing calendar rows are working days. Only an explicitly saved weekly off/holiday is off. */
export function buildWorkCalendarMap(
  rows: readonly CentralWorkCalendarRow[],
  startDate: string,
  endDate: string,
): Record<string, 'working' | 'off'> {
  const calendar: Record<string, 'working' | 'off'> = {};
  for (let cursor = new Date(startDate + 'T12:00:00Z'); cursor <= new Date(endDate + 'T12:00:00Z'); cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    calendar[cursor.toISOString().slice(0, 10)] = 'working';
  }
  for (const row of rows) {
    if (!(row.work_date in calendar)) continue;
    if (row.day_status === 'weekly_off' || row.day_status === 'holiday') calendar[row.work_date] = 'off';
    else if (row.day_status === 'working_day') calendar[row.work_date] = 'working';
  }
  return calendar;
}

export type MonitoringStatus = 'RED' | 'ORANGE' | 'GREEN';
export type MonitoringSku = { code: string; name: string; category?: string; subcategory?: string; piecesPerCarton?: number; tpRate?: number; price?: number; dpRate?: number; active?: boolean };
export type MonitoringTarget = { soId?: string; skuCode: string; targetCartons: number; month?: string };
export type MonitoringEntry = { date: string; employeeId: string; status: string; ims?: { skuCode: string; cartons?: number; pieces?: number }[] };
export type MonitoringCounts = { RED: number; ORANGE: number; GREEN: number; TOTAL: number };
export type MonitoringGroup = { name: string; status: MonitoringStatus; totalSku: number; targetCartons: number; achievedCartons: number };
export type SelfMonitoringSkuItem = { code: string; name: string; category: string; subcategory: string; status: MonitoringStatus; achievementStatus: 'RED' | 'GREEN'; targetCartons: number; achievedCartons: number; targetTillImsCartons: number | null; achievementPct: number | null; landingPct: number | null };
export type SelfMonitoringStatusSnapshot = { sku: MonitoringCounts; achievementSku: { RED: number; GREEN: number; TOTAL: number }; category: MonitoringCounts; subcategory: MonitoringCounts; categoryGroups: MonitoringGroup[]; subcategoryGroups: MonitoringGroup[]; skuItems: SelfMonitoringSkuItem[]; timePassPct: number | null };
const emptyCounts = (): MonitoringCounts => ({ RED: 0, ORANGE: 0, GREEN: 0, TOTAL: 0 });
const landingStatusFor = (landing: number | null): MonitoringStatus =>
  landing === null ? 'RED' : landing < 80 ? 'RED' : landing < 100 ? 'ORANGE' : 'GREEN';
const achievementStatusFor = (achievement: number | null, timePass: number | null): 'RED' | 'GREEN' =>
  achievement === null || timePass === null || achievement < timePass ? 'RED' : 'GREEN';
export function buildSelfMonitoringStatusSnapshot(input: {
  skus: MonitoringSku[];
  targets: MonitoringTarget[];
  entries: MonitoringEntry[];
  calendar: Record<string, 'working' | 'off' | ''>;
  startDate: string;
  endDate: string;
  reportDate?: string;
}): SelfMonitoringStatusSnapshot {
  const endDate = input.reportDate && input.reportDate < input.endDate ? input.reportDate : input.endDate;
  const workingDates: string[] = [];
  let totalWorkingDays = 0;
  let complete = true;
  for (let date = input.startDate; date <= input.endDate; ) {
    const state = input.calendar[date];
    if (state === 'working') {
      totalWorkingDays++;
      if (date <= endDate) workingDates.push(date);
    } else if (state !== 'off') complete = false;
    const cursor = new Date(date + 'T12:00:00');
    cursor.setDate(cursor.getDate() + 1);
    date = cursor.toLocaleDateString('en-CA');
  }
  const timePassRawPct = complete && totalWorkingDays > 0 ? workingDates.length / totalWorkingDays * 100 : null;
  const timePassPct = timePassRawPct === null ? null : Number(timePassRawPct.toFixed(1));
  const targetBySku = new Map<string, number>();
  for (const target of input.targets) targetBySku.set(target.skuCode, (targetBySku.get(target.skuCode) || 0) + Math.max(0, Number(target.targetCartons) || 0));
  const salesBySku = new Map<string, number>();
  const allowed = new Set(['Approved', 'Approved by RSM', 'Approved by ASM', 'approved']);
  for (const entry of input.entries) {
    if (entry.date < input.startDate || entry.date > endDate || !allowed.has(entry.status)) continue;
    for (const line of Array.isArray(entry.ims) ? entry.ims : []) {
      const sku = input.skus.find(item => item.code === line.skuCode);
      const cartons = Math.max(0, Number(line.cartons) || 0) + Math.max(0, Number(line.pieces) || 0) / Math.max(1, Number(sku?.piecesPerCarton) || 1);
      salesBySku.set(line.skuCode, (salesBySku.get(line.skuCode) || 0) + cartons);
    }
  }
  const skuRows = input.skus.filter(sku => sku.active !== false).map(sku => {
    const target = targetBySku.get(sku.code) || 0;
    const achieved = salesBySku.get(sku.code) || 0;
    const targetTillIms = target > 0 && complete && totalWorkingDays > 0 ? target * workingDates.length / totalWorkingDays : null;
    const achievementPct = target > 0 ? Number((achieved / target * 100).toFixed(1)) : null;
    const landingPct = target > 0 && complete && workingDates.length > 0 && totalWorkingDays > 0
      ? Number(((achieved / workingDates.length * totalWorkingDays) / target * 100).toFixed(1)) : null;
    const landingRawPct = target > 0 && complete && workingDates.length > 0 && totalWorkingDays > 0 ? (achieved / workingDates.length * totalWorkingDays) / target * 100 : null;
    const achievementRawPct = target > 0 ? achieved / target * 100 : null;
    return { sku, target, achieved, targetTillIms, achievementPct, landingPct, status: landingStatusFor(landingRawPct), achievementStatus: achievementStatusFor(achievementRawPct, timePassRawPct) };
  });
  const countRows = (statuses: MonitoringStatus[]): MonitoringCounts => {
    const counts = emptyCounts();
    for (const status of statuses) counts[status]++;
    counts.TOTAL = statuses.length;
    return counts;
  };
  const group = (field: 'category' | 'subcategory'): MonitoringGroup[] => {
    const map = new Map<string, { target: number; achieved: number; totalSku: number }>();
    for (const row of skuRows) {
      const name = (row.sku[field] || '').trim() || 'Uncategorized';
      const current = map.get(name) || { target: 0, achieved: 0, totalSku: 0 };
      current.target += row.target;
      current.achieved += row.achieved;
      current.totalSku++;
      map.set(name, current);
    }
    return [...map.entries()].map(([name, values]) => ({
      name, totalSku: values.totalSku, targetCartons: values.target, achievedCartons: values.achieved,
      status: landingStatusFor(values.target > 0 && complete && workingDates.length > 0 && totalWorkingDays > 0 ? (values.achieved / workingDates.length * totalWorkingDays) / values.target * 100 : null),
    })).sort((a, b) => a.name.localeCompare(b.name));
  };
  const categoryGroups = group('category');
  const subcategoryGroups = group('subcategory');
  return {
    sku: countRows(skuRows.map(row => row.status)),
    achievementSku: { RED: skuRows.filter(row => row.achievementStatus === 'RED').length, GREEN: skuRows.filter(row => row.achievementStatus === 'GREEN').length, TOTAL: skuRows.length },
    category: countRows(categoryGroups.map(row => row.status)),
    subcategory: countRows(subcategoryGroups.map(row => row.status)),
    categoryGroups, subcategoryGroups,
    skuItems: skuRows.map(row => ({ code: row.sku.code, name: row.sku.name, category: (row.sku.category || '').trim() || 'Uncategorized', subcategory: (row.sku.subcategory || '').trim() || 'Uncategorized', status: row.status, achievementStatus: row.achievementStatus, targetCartons: row.target, achievedCartons: row.achieved, targetTillImsCartons: row.targetTillIms, achievementPct: row.achievementPct, landingPct: row.landingPct })).sort((a, b) => a.name.localeCompare(b.name)),
    timePassPct,
  };
}

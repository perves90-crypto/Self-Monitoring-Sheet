import type { LocalOrderImsEntry } from './dashboardLocal';
import { getReportingCycle, type CalendarStatus } from './calculations';
import { getCentralSkuMaster } from './skuMaster';

export interface MonthlyTargetRow {
  id: string;
  month: string;
  soId: string;
  soName: string;
  skuCode: string;
  skuName: string;
  targetCartons: number;
}

export interface MonthlyTargetPerformance {
  targetCartons: number;
  achievedCartons: number;
  balanceCartons: number;
  achievementRate: number;
  totalWorkingDays: number;
  elapsedWorkingDays: number;
  remainingWorkingDays: number;
  adt: number | null;
  ads: number | null;
  rdt: number | null;
  calendarComplete: boolean;
  byTarget: Array<MonthlyTargetRow & {
    achievedCartons: number;
    balanceCartons: number;
    achievementRate: number;
    rdt: number | null;
  }>;
}

export const MONTHLY_TARGET_STORAGE_KEY = 'sms-monthly-targets-v1';
export const WORK_CALENDAR_STORAGE_KEY = 'sms-work-calendar-v1';

export interface TargetKpiInput {
  target: number;
  achieved: number;
  totalWorkingDays: number;
  elapsedWorkingDays: number;
  remainingWorkingDays: number;
}

export interface TargetKpis {
  adt: number | null;
  ads: number | null;
  rdt: number | null;
}

/** Calculate the dashboard KPIs from the currently filtered totals and calendar counts. */
export function calculateTargetKpis(input: TargetKpiInput): TargetKpis {
  const values = [input.target, input.achieved, input.totalWorkingDays, input.elapsedWorkingDays, input.remainingWorkingDays];
  if (values.some(value => !Number.isFinite(value) || value < 0)) {
    throw new Error('Target KPI inputs must be finite non-negative numbers');
  }
  const balance = Math.max(input.target - input.achieved, 0);
  return {
    adt: input.totalWorkingDays > 0 ? input.target / input.totalWorkingDays : null,
    ads: input.elapsedWorkingDays > 0 ? input.achieved / input.elapsedWorkingDays : null,
    rdt: input.remainingWorkingDays > 0 ? Math.ceil(balance / input.remainingWorkingDays) : null,
  };
}

export function readMonthlyTargets(): MonthlyTargetRow[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(MONTHLY_TARGET_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is MonthlyTargetRow =>
      row && typeof row.id === 'string' && /^\d{4}-\d{2}$/.test(row.month) &&
      typeof row.soId === 'string' && typeof row.skuCode === 'string' &&
      Number.isFinite(Number(row.targetCartons)) && Number(row.targetCartons) >= 0
    ).map(row => ({ ...row, targetCartons: Number(row.targetCartons) }));
  } catch { return []; }
}

export function readWorkCalendarStatuses(): Record<string, CalendarStatus | ''> {
  try {
    const parsed = JSON.parse(localStorage.getItem(WORK_CALENDAR_STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function isoDate(year: number, month: number, day: number): string {
  return year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
}

export function buildMonthlyTargetPerformance(
  targets: MonthlyTargetRow[],
  entries: LocalOrderImsEntry[],
  calendar: Record<string, CalendarStatus | ''>,
  month: string,
  reportDate: string,
): MonthlyTargetPerformance {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('month must be YYYY-MM');
  const [year, monthNumber] = month.split('-').map(Number);
  const { startDate: cycleStart, endDate: cycleEnd } = getReportingCycle(month);
  if (reportDate < cycleStart || reportDate > cycleEnd) throw new Error('reportDate must be within the reporting cycle');

  const monthTargets = targets.filter(row => row.month === month);
  const achievedBySoSku = new Map<string, number>();
  const piecesPerCarton = new Map(getCentralSkuMaster().map(sku => [sku.code, Number(sku.piecesPerCarton) || 0]));
  for (const entry of entries) {
    if (entry.date < cycleStart || entry.date > reportDate) continue;
    if (!['Approved', 'Approved by RSM', 'Approved by ASM'].includes(entry.status)) continue;
    for (const line of Array.isArray(entry.ims) ? entry.ims : []) {
      const key = entry.employeeId.trim() + '|' + line.skuCode;
      const ppc = piecesPerCarton.get(line.skuCode) || 0;
      const cartons = Math.max(0, Number(line.cartons) || 0);
      const pieces = Math.max(0, Number((line as typeof line & { pieces?: number }).pieces) || 0);
      const quantity = ppc > 0 ? cartons + pieces / ppc : cartons;
      achievedBySoSku.set(key, (achievedBySoSku.get(key) ?? 0) + quantity);
    }
  }

  const byTarget = monthTargets.map(row => {
    const achievedCartons = achievedBySoSku.get(row.soId.trim() + '|' + row.skuCode) ?? 0;
    const balanceCartons = Math.max(row.targetCartons - achievedCartons, 0);
    return {
      ...row,
      achievedCartons,
      balanceCartons,
      achievementRate: row.targetCartons ? achievedCartons / row.targetCartons : 0,
      rdt: null as number | null,
    };
  });

  let totalWorkingDays = 0;
  let elapsedWorkingDays = 0;
  let remainingWorkingDays = 0;
  // Central Work Calendar policy: dates not explicitly marked Weekly Off/Holiday are Working Days.
  for (let cursor = new Date(cycleStart + 'T00:00:00.000Z'); cursor <= new Date(cycleEnd + 'T00:00:00.000Z'); cursor = new Date(cursor.getTime() + 86_400_000)) {
    const date = cursor.toISOString().slice(0, 10);
    const status = calendar[date] || 'working';
    if (status === 'working') {
      totalWorkingDays += 1;
      if (date <= reportDate) elapsedWorkingDays += 1;
      else remainingWorkingDays += 1;
    }
  }
  const calendarComplete = true;

  const targetCartons = byTarget.reduce((sum, row) => sum + row.targetCartons, 0);
  const achievedCartons = byTarget.reduce((sum, row) => sum + row.achievedCartons, 0);
  const balanceCartons = Math.max(targetCartons - achievedCartons, 0);
  const adt = calendarComplete && totalWorkingDays > 0 ? targetCartons / totalWorkingDays : null;
  const ads = calendarComplete && elapsedWorkingDays > 0 ? achievedCartons / elapsedWorkingDays : null;
  const rdt = calendarComplete && remainingWorkingDays > 0 ? Math.ceil(balanceCartons / remainingWorkingDays) : null;

  for (const row of byTarget) {
    row.rdt = calendarComplete && remainingWorkingDays > 0
      ? Math.ceil(row.balanceCartons / remainingWorkingDays)
      : null;
  }

  return {
    targetCartons, achievedCartons, balanceCartons,
    achievementRate: targetCartons ? achievedCartons / targetCartons : 0,
    totalWorkingDays, elapsedWorkingDays, remainingWorkingDays,
    adt, ads, rdt, calendarComplete, byTarget,
  };
}

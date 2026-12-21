export type CalendarStatus = 'working' | 'off';

export interface CalendarDay {
  date: string; // ISO YYYY-MM-DD
  status: CalendarStatus;
}

export interface SalesPerformanceInput {
  targetCartons: number;
  cumulativeSalesCartons: number;
  remainingWorkingDays: number;
}

export interface SalesPerformance {
  targetCartons: number;
  cumulativeSalesCartons: number;
  achievementRate: number;
  balanceCartons: number;
  rdtCartonsPerDay: number | null;
}

const finiteNonNegative = (value: number, field: string): number => {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${field} must be a finite non-negative number`);
  }
  return value;
};

export function calculateSalesPerformance(input: SalesPerformanceInput): SalesPerformance {
  const target = finiteNonNegative(input.targetCartons, 'targetCartons');
  const sales = finiteNonNegative(input.cumulativeSalesCartons, 'cumulativeSalesCartons');
  const remainingDays = finiteNonNegative(input.remainingWorkingDays, 'remainingWorkingDays');
  const balance = Math.max(target - sales, 0);

  return {
    targetCartons: target,
    cumulativeSalesCartons: sales,
    achievementRate: target === 0 ? 0 : sales / target,
    balanceCartons: balance,
    rdtCartonsPerDay: remainingDays === 0 ? null : Math.ceil(balance / remainingDays),
  };
}

function parseIsoDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Invalid ISO date: ${value}`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error(`Invalid calendar date: ${value}`);
  }
  return date;
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Reporting cycle: previous month's 25th through selected month's final date, inclusive. */
export function getReportingCycle(selectedMonth: string): { startDate: string; endDate: string } {
  if (!/^\d{4}-\d{2}$/.test(selectedMonth)) throw new Error('selectedMonth must be YYYY-MM');
  const [year, month] = selectedMonth.split('-').map(Number);
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  if (monthStart.toISOString().slice(0, 7) !== selectedMonth) throw new Error('Invalid selected month');
  const previousMonth = new Date(Date.UTC(year, month - 2, 1));
  const endDate = new Date(Date.UTC(year, month, 0));
  return {
    startDate: `${previousMonth.toISOString().slice(0, 7)}-25`,
    endDate: iso(endDate),
  };
}


/** Find the first and last explicitly marked Working Day in an inclusive reporting cycle. */
export function getWorkingDateBounds(
  startDate: string,
  endDate: string,
  calendar: Record<string, CalendarStatus | ''>,
): { startDate: string; endDate: string; hasWorkingDays: boolean } {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (start > end) throw new Error('startDate must not be after endDate');
  let firstWorking: string | null = null;
  let lastWorking: string | null = null;
  for (let cursor = start; cursor <= end; cursor = new Date(cursor.getTime() + 86_400_000)) {
    const date = iso(cursor);
    if (calendar[date] === 'working') {
      if (firstWorking === null) firstWorking = date;
      lastWorking = date;
    }
  }
  return firstWorking && lastWorking
    ? { startDate: firstWorking, endDate: lastWorking, hasWorkingDays: true }
    : { startDate, endDate, hasWorkingDays: false };
}

/** Count only explicitly marked working dates in an inclusive date range. Missing days are not silently treated as Off Days. */
export function countWorkingDays(
  calendar: CalendarDay[],
  startDate: string,
  endDate: string,
): number {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (start > end) throw new Error('startDate must not be after endDate');

  const byDate = new Map<string, CalendarStatus>();
  for (const day of calendar) {
    parseIsoDate(day.date);
    if (byDate.has(day.date)) throw new Error(`Duplicate calendar date: ${day.date}`);
    if (day.status !== 'working' && day.status !== 'off') throw new Error(`Invalid calendar status: ${day.status}`);
    byDate.set(day.date, day.status);
  }

  let count = 0;
  for (let cursor = start; cursor <= end; cursor = new Date(cursor.getTime() + 86_400_000)) {
    const date = iso(cursor);
    const status = byDate.get(date);
    if (status === undefined) throw new Error(`Calendar status is missing for ${date}`);
    if (status === 'working') count += 1;
  }
  return count;
}

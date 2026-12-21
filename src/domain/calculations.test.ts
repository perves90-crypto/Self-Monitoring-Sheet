import { describe, expect, it } from 'vitest';
import {
  calculateSalesPerformance,
  countWorkingDays,
  getReportingCycle,
  getWorkingDateBounds,
  type CalendarDay,
} from './calculations';

describe('reporting cycle', () => {
  it('uses previous month 25th through selected month end', () => {
    expect(getReportingCycle('2026-12')).toEqual({
      startDate: '2026-11-25',
      endDate: '2026-12-31',
    });
    expect(getReportingCycle('2027-01')).toEqual({
      startDate: '2026-12-25',
      endDate: '2027-01-31',
    });
  });

  it('handles leap-year February and rejects invalid months', () => {
    expect(getReportingCycle('2028-02').endDate).toBe('2028-02-29');
    expect(() => getReportingCycle('2026-13')).toThrow('Invalid selected month');
    expect(() => getReportingCycle('Dec-2026')).toThrow('YYYY-MM');
  });
});

describe('sales performance calculations', () => {
  it('calculates balance, achievement and rounded-up RDT', () => {
    expect(calculateSalesPerformance({
      targetCartons: 1000,
      cumulativeSalesCartons: 425,
      remainingWorkingDays: 9,
    })).toEqual({
      targetCartons: 1000,
      cumulativeSalesCartons: 425,
      achievementRate: 0.425,
      balanceCartons: 575,
      rdtCartonsPerDay: 64,
    });
  });

  it('does not show negative balance when sales exceed target', () => {
    const result = calculateSalesPerformance({
      targetCartons: 100,
      cumulativeSalesCartons: 125,
      remainingWorkingDays: 5,
    });
    expect(result.balanceCartons).toBe(0);
    expect(result.rdtCartonsPerDay).toBe(0);
    expect(result.achievementRate).toBe(1.25);
  });

  it('returns zero achievement for zero target and null RDT with no remaining days', () => {
    expect(calculateSalesPerformance({
      targetCartons: 0,
      cumulativeSalesCartons: 0,
      remainingWorkingDays: 0,
    })).toEqual({
      targetCartons: 0,
      cumulativeSalesCartons: 0,
      achievementRate: 0,
      balanceCartons: 0,
      rdtCartonsPerDay: null,
    });
  });

  it('rejects negative and non-finite values', () => {
    expect(() => calculateSalesPerformance({
      targetCartons: -1,
      cumulativeSalesCartons: 0,
      remainingWorkingDays: 1,
    })).toThrow('targetCartons');
    expect(() => calculateSalesPerformance({
      targetCartons: 1,
      cumulativeSalesCartons: Number.NaN,
      remainingWorkingDays: 1,
    })).toThrow('cumulativeSalesCartons');
  });
});

describe('working-day analysis bounds', () => {
  it('starts and ends the analysis on the first and last Working Days, retaining middle Off Days', () => {
    const statuses: Record<string, 'working' | 'off' | ''> = {
      '2026-11-25': 'off', '2026-11-26': 'off', '2026-11-27': 'off', '2026-11-28': 'off',
      '2026-11-29': 'working', '2026-11-30': 'off', '2026-12-01': 'working',
      '2026-12-30': 'working', '2026-12-31': 'off',
    };
    expect(getWorkingDateBounds('2026-11-25', '2026-12-31', statuses)).toEqual({
      startDate: '2026-11-29', endDate: '2026-12-30', hasWorkingDays: true,
    });
  });

  it('returns the full cycle without inventing a Working Day when all dates are Off', () => {
    const statuses = { '2026-11-25': 'off' as const, '2026-11-26': 'off' as const };
    expect(getWorkingDateBounds('2026-11-25', '2026-11-26', statuses)).toEqual({
      startDate: '2026-11-25', endDate: '2026-11-26', hasWorkingDays: false,
    });
  });
});

describe('explicit work calendar', () => {
  const calendar: CalendarDay[] = [
    { date: '2026-12-01', status: 'working' },
    { date: '2026-12-02', status: 'off' },
    { date: '2026-12-03', status: 'working' },
    { date: '2026-12-04', status: 'working' },
  ];

  it('counts only explicitly marked working days, regardless of sales', () => {
    expect(countWorkingDays(calendar, '2026-12-01', '2026-12-04')).toBe(3);
  });

  it('rejects missing or duplicate dates instead of assuming Off Day', () => {
    expect(() => countWorkingDays(calendar, '2026-12-01', '2026-12-05'))
      .toThrow('Calendar status is missing for 2026-12-05');
    expect(() => countWorkingDays(
      [...calendar, { date: '2026-12-01', status: 'off' }],
      '2026-12-01',
      '2026-12-04',
    )).toThrow('Duplicate calendar date');
  });

  it('rejects reversed ranges and invalid dates', () => {
    expect(() => countWorkingDays(calendar, '2026-12-04', '2026-12-01'))
      .toThrow('startDate must not be after endDate');
    expect(() => countWorkingDays(calendar, '2026-02-30', '2026-03-01'))
      .toThrow('Invalid calendar date');
  });
});


describe('reporting-cycle calendar boundaries', () => {
  it('counts Working Days from the inclusive 25th cycle start and excludes marked Off Days', () => {
    const start = new Date('2026-11-25T00:00:00.000Z');
    const calendar: CalendarDay[] = Array.from({ length: 37 }, (_, index) => {
      const date = new Date(start.getTime() + index * 86_400_000).toISOString().slice(0, 10);
      return { date, status: date === '2026-11-28' || date === '2026-12-20' ? 'off' : 'working' };
    });
    expect(getReportingCycle('2026-12')).toEqual({
      startDate: '2026-11-25',
      endDate: '2026-12-31',
    });
    expect(countWorkingDays(calendar, '2026-11-25', '2026-12-31')).toBe(35);
  });
});

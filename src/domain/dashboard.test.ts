import { describe, expect, it } from 'vitest';
import {
  aggregateDailySalesAmounts,
  calculateDashboardKpis,
  rankSkuPerformance,
} from './dashboard';

describe('dashboard KPI formulas', () => {
  it('calculates all eight monthly KPI values from working-day inputs', () => {
    expect(calculateDashboardKpis({
      targetAmount: 9300000,
      salesAmount: 4250000,
      totalWorkingDays: 27,
      elapsedWorkingDays: 18,
      remainingWorkingDays: 9,
    })).toEqual({
      target: 9300000,
      sales: 4250000,
      balance: 5050000,
      achievementRate: 4250000 / 9300000,
      adt: 9300000 / 27,
      ads: 4250000 / 18,
      rdt: 561112,
      landing: 6375000,
    });
  });

  it('handles zero target and no elapsed or remaining working days', () => {
    expect(calculateDashboardKpis({
      targetAmount: 0,
      salesAmount: 0,
      totalWorkingDays: 0,
      elapsedWorkingDays: 0,
      remainingWorkingDays: 0,
    })).toEqual({
      target: 0, sales: 0, balance: 0, achievementRate: 0,
      adt: 0, ads: 0, rdt: null, landing: 0,
    });
  });

  it('rejects inconsistent working-day counts', () => {
    expect(() => calculateDashboardKpis({
      targetAmount: 100, salesAmount: 20,
      totalWorkingDays: 10, elapsedWorkingDays: 4, remainingWorkingDays: 5,
    })).toThrow('must equal');
  });
});

describe('SKU rankings', () => {
  const skus = Array.from({ length: 12 }, (_, i) => ({
    skuCode: 'SKU' + i, skuName: 'SKU Name ' + i, targetCartons: 100,
  }));

  it('returns top and bottom ten, aggregates repeated sales rows, and includes zero sales', () => {
    const ranked = rankSkuPerformance(skus, [
      { skuCode: 'SKU0', salesCartons: 10 },
      { skuCode: 'SKU0', salesCartons: 5 },
      { skuCode: 'SKU1', salesCartons: 50 },
      { skuCode: 'SKU2', salesCartons: 30 },
    ]);
    expect(ranked.top).toHaveLength(10);
    expect(ranked.top[0].salesCartons).toBe(50);
    expect(ranked.bottom[0].salesCartons).toBe(0);
    expect(ranked.bottom.every(row => row.skuCode.startsWith('SKU'))).toBe(true);
  });

  it('does not double-list duplicate active SKU master rows', () => {
    expect(() => rankSkuPerformance([
      { skuCode: 'A', skuName: 'A', targetCartons: 10 },
      { skuCode: 'A', skuName: 'A duplicate', targetCartons: 10 },
    ], [])).toThrow('Duplicate active SKU');
  });
});

describe('daily sales chart aggregation', () => {
  it('rejects invalid and duplicate calendar dates and invalid statuses', () => {
    const valid = [{ date: '2026-12-01', status: 'working' as const }];
    expect(() => aggregateDailySalesAmounts([], [{ date: '2026-02-30', status: 'working' }], '2026-12-01', '2026-12-01'))
      .toThrow('Invalid calendar date');
    expect(() => aggregateDailySalesAmounts([], [...valid, ...valid], '2026-12-01', '2026-12-01'))
      .toThrow('Duplicate calendar date');
    expect(() => aggregateDailySalesAmounts([], [{ date: '2026-12-01', status: 'holiday' as any }], '2026-12-01', '2026-12-01'))
      .toThrow('Invalid calendar status');
  });

  it('rejects invalid sales-entry dates and invalid visible date ranges', () => {
    const calendar = [{ date: '2026-12-01', status: 'working' as const }];
    expect(() => aggregateDailySalesAmounts([{ date: '2026-02-30', amount: 5 }], calendar, '2026-12-01', '2026-12-01'))
      .toThrow('Invalid sales entry date');
    expect(() => aggregateDailySalesAmounts([], calendar, '2026-02-30', '2026-12-01'))
      .toThrow('Invalid visible date range');
    expect(() => aggregateDailySalesAmounts([], calendar, '2026-12-02', '2026-12-01'))
      .toThrow('Invalid visible date range');
  });

  it('returns one amount per working day, includes zero sales and omits explicit off days', () => {
    expect(aggregateDailySalesAmounts(
      [{ date: '2026-12-01', amount: 100 }, { date: '2026-12-03', amount: 50 }],
      [
        { date: '2026-12-01', status: 'working' },
        { date: '2026-12-02', status: 'off' },
        { date: '2026-12-03', status: 'working' },
        { date: '2026-12-04', status: 'working' },
      ],
      '2026-12-01',
      '2026-12-04',
    )).toEqual([
      { date: '2026-12-01', amount: 100 },
      { date: '2026-12-03', amount: 50 },
      { date: '2026-12-04', amount: 0 },
    ]);
  });
});

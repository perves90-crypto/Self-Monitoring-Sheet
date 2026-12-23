import { describe, expect, it } from 'vitest';
import { buildSelfMonitoringStatusSnapshot, buildWorkCalendarMap } from './selfMonitoringStatus';

describe('dual achievement and landing status rules', () => {
  it('compares achievement with exact time pass and applies exact landing thresholds', () => {
    const dates = Array.from({ length: 10 }, (_, index) => `2026-01-${String(index + 1).padStart(2, '0')}`);
    const calendar = Object.fromEntries(dates.map(date => [date, 'working' as const]));
    const amounts = [63.992, 64, 79.992, 80, 80.04];
    const skus = amounts.map((_, index) => ({
      code: `SKU-${index + 1}`,
      name: `SKU ${index + 1}`,
      piecesPerCarton: 1,
      active: true,
    }));
    const snapshot = buildSelfMonitoringStatusSnapshot({
      skus,
      targets: skus.map(sku => ({ skuCode: sku.code, targetCartons: 100, month: '2026-01' })),
      entries: [{
        date: dates[0],
        employeeId: 'SO-1',
        status: 'Approved',
        ims: skus.map((sku, index) => ({ skuCode: sku.code, cartons: amounts[index] })),
      }],
      calendar,
      startDate: dates[0],
      endDate: dates[9],
      reportDate: dates[7],
    });

    expect(snapshot.timePassPct).toBe(80);
    expect(snapshot.skuItems.map(item => item.status)).toEqual(['RED', 'ORANGE', 'ORANGE', 'GREEN', 'GREEN']);
    expect(snapshot.skuItems.map(item => item.achievementStatus)).toEqual(['RED', 'RED', 'RED', 'GREEN', 'GREEN']);
    expect(snapshot.sku.RED).toBe(1);
    expect(snapshot.sku.ORANGE).toBe(2);
    expect(snapshot.sku.GREEN).toBe(2);
    expect(snapshot.achievementSku.RED).toBe(3);
    expect(snapshot.achievementSku.GREEN).toBe(2);
  });
  it('treats unmarked calendar dates as working and counts the one projected green SKU', () => {
    const calendar = buildWorkCalendarMap(
      [{ work_date: '2026-01-05', day_status: 'weekly_off' }],
      '2026-01-01',
      '2026-01-10',
    );
    const snapshot = buildSelfMonitoringStatusSnapshot({
      skus: [{ code: '803', name: 'Energy Biscuit-150gm', piecesPerCarton: 1, active: true }],
      targets: [{ skuCode: '803', targetCartons: 30, month: '2026-01' }],
      entries: [{ date: '2026-01-08', employeeId: '5206', status: 'Approved', ims: [{ skuCode: '803', cartons: 28 }] }],
      calendar,
      startDate: '2026-01-01',
      endDate: '2026-01-10',
      reportDate: '2026-01-08',
    });

    expect(calendar['2026-01-05']).toBe('off');
    expect(calendar['2026-01-06']).toBe('working');
    expect(snapshot.timePassPct).not.toBeNull();
    expect(snapshot.sku.GREEN).toBe(1);
    expect(snapshot.skuItems[0].status).toBe('GREEN');
  });

});

import { describe, expect, it } from 'vitest';
import { buildMonthlyTargetPerformance, calculateTargetKpis, type MonthlyTargetRow } from './monthlyTargets';
import type { LocalOrderImsEntry } from './dashboardLocal';
import type { CalendarStatus } from './calculations';

const target = (soId:string, skuCode:string, targetCartons:number):MonthlyTargetRow => ({
  id: soId+'-'+skuCode, month:'2026-12', soId, soName:soId, skuCode, skuName:skuCode, targetCartons,
});
const entry = (status:string, date:string, employeeId:string, ims:{skuCode:string;cartons:number}[]):LocalOrderImsEntry => ({
  id:status+date+employeeId, date, employeeId, employeeName:employeeId, order:[], ims, status, createdAt:date, updatedAt:date,
});
const fullCalendar = ():Record<string,CalendarStatus> => Object.fromEntries(Array.from({length:31},(_,i)=>[
  '2026-12-'+String(i+1).padStart(2,'0'), i===19?'off':'working',
])) as Record<string,CalendarStatus>;

describe('monthly target dashboard calculations',()=>{
  it('aggregates approved IMS by SO and SKU and excludes pending entries',()=>{
    const result=buildMonthlyTargetPerformance(
      [target('SO1','A',100),target('SO1','B',50),target('SO2','A',200)],
      [
        entry('Approved','2026-12-01','SO1',[{skuCode:'A',cartons:25},{skuCode:'B',cartons:10}]),
        entry('Pending ASM Approval','2026-12-02','SO1',[{skuCode:'A',cartons:50}]),
        entry('Approved','2026-12-03','SO2',[{skuCode:'A',cartons:80}]),
      ],
      fullCalendar(),'2026-12','2026-12-18',
    );
    expect(result.targetCartons).toBe(350);
    expect(result.achievedCartons).toBe(115);
    expect(result.balanceCartons).toBe(235);
    expect(result.byTarget.find(x=>x.soId==='SO1'&&x.skuCode==='A')?.achievedCartons).toBe(25);
    expect(result.calendarComplete).toBe(true);
    expect(result.totalWorkingDays).toBe(36);
    expect(result.elapsedWorkingDays).toBe(24);
    expect(result.remainingWorkingDays).toBe(12);
    expect(result.adt).toBeCloseTo(350/36);
    expect(result.ads).toBeCloseTo(115/24);
    expect(result.rdt).toBe(20);
  });

  it('treats unlisted calendar dates as working days',()=>{
    const calendar=fullCalendar();
    delete calendar['2026-12-31'];
    const result=buildMonthlyTargetPerformance([target('SO1','A',100)],[],calendar,'2026-12','2026-12-18');
    expect(result.calendarComplete).toBe(true);
    expect(result.totalWorkingDays).toBe(36);
    expect(result.elapsedWorkingDays).toBe(24);
    expect(result.remainingWorkingDays).toBe(12);
    expect(result.adt).toBeCloseTo(100/36);
    expect(result.ads).toBe(0);
    expect(result.rdt).toBe(9);
  });

  it('counts only approved IMS through the selected report date',()=>{
    const result=buildMonthlyTargetPerformance(
      [target('SO1','A',100)],
      [
        entry('Approved','2026-12-10','SO1',[{skuCode:'A',cartons:20}]),
        entry('Approved','2026-12-20','SO1',[{skuCode:'A',cartons:30}]),
      ],
      fullCalendar(),'2026-12','2026-12-18',
    );
    expect(result.achievedCartons).toBe(20);
  });
});


describe('monthly target boundary cases', () => {
  it('does not transfer historical IMS to a different SO after an SO reassignment', () => {
    const result = buildMonthlyTargetPerformance(
      [target('SO2', 'A', 100)],
      [entry('Approved', '2026-12-10', 'SO1', [{ skuCode: 'A', cartons: 75 }])],
      fullCalendar(),
      '2026-12',
      '2026-12-18',
    );
    expect(result.byTarget[0].soId).toBe('SO2');
    expect(result.byTarget[0].achievedCartons).toBe(0);
    expect(result.achievedCartons).toBe(0);
    expect(result.balanceCartons).toBe(100);
  });

  it('returns null RDT when no Working Days remain and handles a zero target safely', () => {
    const result = buildMonthlyTargetPerformance(
      [target('SO1', 'A', 100), target('SO1', 'B', 0)],
      [entry('Approved', '2026-12-31', 'SO1', [{ skuCode: 'A', cartons: 40 }, { skuCode: 'B', cartons: 10 }])],
      fullCalendar(),
      '2026-12',
      '2026-12-31',
    );
    expect(result.remainingWorkingDays).toBe(0);
    expect(result.rdt).toBeNull();
    expect(result.byTarget.find(row => row.skuCode === 'B')?.achievementRate).toBe(0);
    expect(result.byTarget.find(row => row.skuCode === 'B')?.rdt).toBeNull();
    expect(result.balanceCartons).toBe(50);
  });
});


describe('filtered Target Achievement KPI calculations', () => {
  it('uses the filtered totals and rounds RDT up to whole display units', () => {
    expect(calculateTargetKpis({
      target: 350,
      achieved: 115,
      totalWorkingDays: 30,
      elapsedWorkingDays: 18,
      remainingWorkingDays: 12,
    })).toEqual({ adt: 350 / 30, ads: 115 / 18, rdt: 20 });
  });

  it('returns blank KPI values when their day denominator is zero', () => {
    expect(calculateTargetKpis({
      target: 100,
      achieved: 40,
      totalWorkingDays: 0,
      elapsedWorkingDays: 0,
      remainingWorkingDays: 0,
    })).toEqual({ adt: null, ads: null, rdt: null });
  });

  it('does not produce a negative RDT when achievement exceeds target', () => {
    expect(calculateTargetKpis({
      target: 100,
      achieved: 125,
      totalWorkingDays: 20,
      elapsedWorkingDays: 10,
      remainingWorkingDays: 10,
    }).rdt).toBe(0);
  });

  it('rejects invalid KPI inputs', () => {
    expect(() => calculateTargetKpis({
      target: -1,
      achieved: 0,
      totalWorkingDays: 1,
      elapsedWorkingDays: 1,
      remainingWorkingDays: 1,
    })).toThrow('finite non-negative numbers');
  });
});

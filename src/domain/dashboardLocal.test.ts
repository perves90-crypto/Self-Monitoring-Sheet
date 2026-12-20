import { describe, expect, it } from 'vitest';
import { buildLocalDashboardSnapshot, type LocalOrderImsEntry } from './dashboardLocal';
import type { CentralSkuRecord } from './skuMaster';

const sku = (code:string, tpRate:number, active=true):CentralSkuRecord => ({
  id:code, code, name:'SKU '+code, category:'TEST', unit:'Carton',
  opening:0, stock:0, reorder:0, price:50, dpRate:60, tpRate, active,
});
const entry = (status:string, date:string, order:{skuCode:string;cartons:number}[], ims:{skuCode:string;cartons:number}[]):LocalOrderImsEntry => ({
  id:status+date, date, employeeId:'SO1', employeeName:'SO One', order, ims,
  status, createdAt:date, updatedAt:date,
});

describe('local dashboard data connection',()=>{
  it('uses approved records only and values Order/IMS at TP rate first',()=>{
    const result=buildLocalDashboardSnapshot([
      entry('Approved','2026-12-01',[{skuCode:'A',cartons:10}],[{skuCode:'A',cartons:8}]),
      entry('Pending ASM Approval','2026-12-02',[{skuCode:'A',cartons:100}],[{skuCode:'A',cartons:100}]),
      entry('Draft','2026-12-03',[{skuCode:'B',cartons:50}],[{skuCode:'B',cartons:50}]),
    ],[sku('A',100),sku('B',200)],'2026-12');
    expect(result.orderCartons).toBe(10);
    expect(result.imsCartons).toBe(8);
    expect(result.orderValue).toBe(1000);
    expect(result.imsValue).toBe(800);
    expect(result.recordCount).toBe(1);
    expect(result.dailySales).toEqual([{date:'2026-12-01',cartons:8,pieces:0,value:800}]);
  });

  it('ranks all active SKUs so zero-sales SKUs appear in Bottom 10',()=>{
    const master=Array.from({length:12},(_,i)=>sku('S'+i,100,i!==11));
    const result=buildLocalDashboardSnapshot([
      entry('Approved','2026-12-01',[{skuCode:'S0',cartons:5}],[{skuCode:'S0',cartons:5}]),
    ],master,'2026-12');
    expect(result.topSku[0]).toMatchObject({code:'S0',cartons:5});
    expect(result.bottomSku).toHaveLength(10);
    expect(result.bottomSku.every(row=>row.cartons===0)).toBe(true);
    expect(result.topSku.some(row=>row.code==='S11')).toBe(false);
  });

  it('does not include records from another month',()=>{
    const result=buildLocalDashboardSnapshot([
      entry('Approved','2026-11-30',[{skuCode:'A',cartons:10}],[{skuCode:'A',cartons:10}]),
    ],[sku('A',100)],'2026-12');
    expect(result.recordCount).toBe(0);
    expect(result.imsValue).toBe(0);
  });
});

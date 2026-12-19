import { describe, expect, it } from 'vitest';
import { reconcileDBStock } from './dbStockReconciliation';

describe('reconcileDBStock',()=>{
 const stocks=[{dbCode:'DB-01',skuCode:'SKU-1',openingQty:100,liftingQty:40,transferInQty:5,transferOutQty:10,salesOutQty:0,salesOutValue:0,salesOutUnvaluedQty:0,quantity:135,updatedAt:'',source:''}];
 it('deducts only approved IMS quantities from the matching DB and SKU',()=>{
  const result=reconcileDBStock(stocks,[
   {employeeId:'SO1',dbCode:'DB-01',status:'Approved',ims:[{skuCode:'SKU-1',cartons:25,rate:120,value:3000}]},
   {employeeId:'SO1',dbCode:'DB-01',status:'Pending RSM Approval',ims:[{skuCode:'SKU-1',cartons:10}]},
   {employeeId:'SO2',dbCode:'DB-02',status:'Approved',ims:[{skuCode:'SKU-1',cartons:50}]}
  ]);
  expect(result[0].salesOutQty).toBe(25);
  expect(result[0].quantity).toBe(110);
  expect(result[0].salesOutValue).toBe(3000);
  expect(result[0].salesOutUnvaluedQty).toBe(0);
 });
 it('sums approved IMS rows and preserves negative balances as discrepancies',()=>{
  const result=reconcileDBStock(stocks,[
   {employeeId:'SO1',dbCode:'DB-01',status:'Approved',ims:[{skuCode:'SKU-1',cartons:80},{skuCode:'SKU-1',cartons:70}]}
  ]);
  expect(result[0].salesOutQty).toBe(150);
  expect(result[0].quantity).toBe(-15);
 });
 it('recovers legacy IMS value only from a saved linked order rate snapshot',()=>{
  const result=reconcileDBStock(stocks,[{employeeId:'SO1',dbCode:'DB-01',status:'Approved',ims:[{skuCode:'SKU-1',cartons:8}],imsOrderSnapshot:[{skuCode:'SKU-1',cartons:10,rate:115,value:1150}]}]);
  expect(result[0].salesOutQty).toBe(8);
  expect(result[0].salesOutValue).toBe(920);
  expect(result[0].salesOutUnvaluedQty).toBe(0);
 });
 it('marks legacy approved IMS quantities without a saved rate as unvalued',()=>{
  const result=reconcileDBStock(stocks,[{employeeId:'SO1',dbCode:'DB-01',status:'Approved',ims:[{skuCode:'SKU-1',cartons:8}]}]);
  expect(result[0].salesOutQty).toBe(8);
  expect(result[0].salesOutUnvaluedQty).toBe(8);
  expect(result[0].salesOutValue).toBe(0);
 });
 it('creates a negative reconciliation row when approved IMS has no stock row',()=>{
  const result=reconcileDBStock([], [{employeeId:'SO9',dbCode:'DB-99',status:'Approved',ims:[{skuCode:'SKU-X',cartons:12,rate:50,value:600}]}]);
  expect(result).toHaveLength(1);
  expect(result[0].dbCode).toBe('DB-99');
  expect(result[0].skuCode).toBe('SKU-X');
  expect(result[0].quantity).toBe(-12);
  expect(result[0].salesOutValue).toBe(600);
  expect(result[0].reconciliationStatus).toBe('NEGATIVE BALANCE');
 });
 it('does not deduct Order-only or draft records',()=>{
  const result=reconcileDBStock(stocks,[
   {employeeId:'SO1',dbCode:'DB-01',status:'Draft',ims:[{skuCode:'SKU-1',cartons:50}]}
  ]);
  expect(result[0].salesOutQty).toBe(0);
  expect(result[0].quantity).toBe(135);
  expect(result[0].salesOutValue).toBe(0);
 });
});

import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, CalendarDays, Plus, Save, Send, Trash2, RefreshCw } from 'lucide-react';
import { getCentralSkuMaster, type CentralSkuRecord } from './domain/skuMaster';

type Line = { skuCode:string; cartons:number };
type Entry = { id:string; date:string; employeeId:string; employeeName:string; order:Line[]; ims:Line[]; status:'Draft'|'Pending ASM Approval'; createdAt:string; updatedAt:string };
const STORAGE_KEY='sms-order-ims-entries-v1';
const today=()=>new Date().toLocaleDateString('en-CA');
const readEntries=():Entry[]=>{try{const v=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]');return Array.isArray(v)?v:[]}catch{return []}};
const fmt=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});
const emptyLine=():Line=>({skuCode:'',cartons:0});
export default function DailySalesReport(){
 const [master,setMaster]=useState<CentralSkuRecord[]>(()=>getCentralSkuMaster().filter(s=>s.active));
 const [entries,setEntries]=useState<Entry[]>(readEntries);
 const [date,setDate]=useState(today());
 const [employeeId,setEmployeeId]=useState('');
 const [employeeName,setEmployeeName]=useState('');
 const [order,setOrder]=useState<Line[]>([emptyLine()]);
 const [ims,setIms]=useState<Line[]>([emptyLine()]);
 const [activeTab,setActiveTab]=useState<'Entry'|'History'>('Entry');
 const [notice,setNotice]=useState('');
 useEffect(()=>{const refresh=()=>setMaster(getCentralSkuMaster().filter(s=>s.active));window.addEventListener('storage',refresh);window.addEventListener('focus',refresh);return()=>{window.removeEventListener('storage',refresh);window.removeEventListener('focus',refresh)}},[]);
 const skuByCode=useMemo(()=>new Map(master.map(s=>[s.code,s])),[master]);
 const calc=(lines:Line[])=>lines.reduce((a,l)=>{const sku=skuByCode.get(l.skuCode);const qty=Math.max(0,Number(l.cartons)||0);return {cartons:a.cartons+qty,value:a.value+qty*(Number(sku?.price??sku?.dpRate??0)||0)}},{cartons:0,value:0});
 const orderTotal=calc(order);const imsTotal=calc(ims);const nonExecution=Math.max(0,orderTotal.cartons-imsTotal.cartons);const nonExecutionPct=orderTotal.cartons?nonExecution/orderTotal.cartons*100:0;
 const updateLine=(kind:'order'|'ims',index:number,patch:Partial<Line>)=>{const setter=kind==='order'?setOrder:setIms;setter(current=>current.map((line,i)=>i===index?{...line,...patch}:line))};
 const addLine=(kind:'order'|'ims')=>(kind==='order'?setOrder:setIms)(current=>[...current,emptyLine()]);
 const removeLine=(kind:'order'|'ims',index:number)=>(kind==='order'?setOrder:setIms)(current=>current.length>1?current.filter((_,i)=>i!==index):[emptyLine()]);
 const persist=(status:Entry['status'])=>{
  if(!date){setNotice('Select the reporting date.');return}
  if(!employeeId.trim()||!employeeName.trim()){setNotice('Enter Employee ID and Employee Name.');return}
  if(!order.some(x=>x.skuCode&&x.cartons>0)&&!ims.some(x=>x.skuCode&&x.cartons>0)){setNotice('Enter at least one SKU quantity in Order or IMS.');return}
  const clean=(lines:Line[])=>lines.filter(x=>x.skuCode&&Number(x.cartons)>0);
  const now=new Date().toISOString();const entry:Entry={id:crypto.randomUUID(),date,employeeId:employeeId.trim(),employeeName:employeeName.trim(),order:clean(order),ims:clean(ims),status,createdAt:now,updatedAt:now};
  const next=[entry,...entries];setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice(status==='Draft'?'Draft saved on this device.':'Submitted for ASM approval.');setOrder([emptyLine()]);setIms([emptyLine()]);
 };
 const skuRows=(kind:'order'|'ims',lines:Line[])=><div className="oe-lines"><div className="oe-line oe-line-head"><span>SKU CODE / PRODUCT</span><span>RATE</span><span>CARTON</span><span>VALUE</span><span/></div>{lines.map((line,index)=>{const sku=skuByCode.get(line.skuCode);const rate=Number(sku?.price??sku?.dpRate??0)||0;return <div className="oe-line" key={kind+'-'+index}><select aria-label="Select SKU" value={line.skuCode} onChange={e=>updateLine(kind,index,{skuCode:e.target.value})}><option value="">Select SKU</option>{master.map(s=><option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}</select><strong className="oe-rate">{fmt(rate)}</strong><input aria-label="Carton quantity" type="number" min="0" step="0.01" value={line.cartons||''} onChange={e=>updateLine(kind,index,{cartons:Math.max(0,Number(e.target.value)||0)})} placeholder="0"/><strong className="oe-value">{fmt(rate*(Number(line.cartons)||0))}</strong><button className="oe-icon-btn" aria-label="Remove SKU row" onClick={()=>removeLine(kind,index)}><Trash2 size={13}/></button></div>})}<button className="oe-add-line" onClick={()=>addLine(kind)}><Plus size={12}/> Add SKU</button></div>;
 return <main className="secondary-page oe-page">
  <section className="oe-titlebar"><div><div className="oe-title"><ClipboardList size={16}/><h2>Daily Sales Report · Order & IMS Entry</h2></div><p>SKU-wise Order and IMS carton entry with automatic value calculation</p></div><div className="oe-tabs"><button className={activeTab==='Entry'?'active':''} onClick={()=>setActiveTab('Entry')}>New Entry</button><button className={activeTab==='History'?'active':''} onClick={()=>setActiveTab('History')}>Entry History ({entries.length})</button></div></section>
  {activeTab==='Entry'?<>
   <section className="oe-meta"><label><span><CalendarDays size={11}/> Reporting Date</span><input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><label>Employee ID<input value={employeeId} onChange={e=>setEmployeeId(e.target.value)} placeholder="Enter Employee ID"/></label><label>Employee Name<input value={employeeName} onChange={e=>setEmployeeName(e.target.value)} placeholder="Enter Employee Name"/></label><div className="oe-master-count"><b>{master.length}</b><span>Active SKUs in Master</span></div></section>
   <section className="oe-entry-grid"><article className="oe-card"><header><div><h3>ORDER ENTRY</h3><span>Planned order by SKU</span></div><b>{fmt(orderTotal.cartons)} Ctn</b></header>{skuRows('order',order)}<footer><span>ORDER TOTAL</span><strong>{fmt(orderTotal.cartons)} Ctn · BDT {fmt(orderTotal.value)}</strong></footer></article>
   <article className="oe-card ims"><header><div><h3>IMS ENTRY</h3><span>Executed quantity by SKU</span></div><b>{fmt(imsTotal.cartons)} Ctn</b></header>{skuRows('ims',ims)}<footer><span>IMS TOTAL</span><strong>{fmt(imsTotal.cartons)} Ctn · BDT {fmt(imsTotal.value)}</strong></footer></article></section>
   <section className="oe-bounce"><div><span>NON-EXECUTION (BOUNCE)</span><strong>{fmt(nonExecution)} Ctn</strong></div><div><span>NON-EXECUTION %</span><strong>{nonExecutionPct.toFixed(2)}%</strong></div><small>Order Carton − IMS Carton. This comparison does not change the original Order or IMS values.</small></section>
   {notice&&<p className="oe-notice" role="status">{notice}</p>}<div className="oe-actions"><button className="oe-save" onClick={()=>persist('Draft')}><Save size={13}/> Save Draft</button><button className="oe-submit" onClick={()=>persist('Pending ASM Approval')}><Send size={13}/> Submit for Approval</button></div>
  </>:<section className="oe-history"><header><h3>Submitted Entries & Drafts</h3><button onClick={()=>{setEntries(readEntries());setNotice('History refreshed.')}}><RefreshCw size={12}/> Refresh</button></header>{entries.length===0?<p>No entries saved on this device.</p>:<div className="oe-history-scroll"><table><thead><tr><th>Date</th><th>Employee</th><th>Order Ctn</th><th>IMS Ctn</th><th>Non-Execution</th><th>Status</th></tr></thead><tbody>{entries.map(e=>{const sum=(lines:Line[])=>lines.reduce((n,l)=>n+l.cartons,0);const o=sum(e.order),i=sum(e.ims);return <tr key={e.id}><td>{e.date}</td><td>{e.employeeName}<small>{e.employeeId}</small></td><td>{fmt(o)}</td><td>{fmt(i)}</td><td>{fmt(Math.max(0,o-i))} ({o?((Math.max(0,o-i)/o)*100).toFixed(1):'0.0'}%)</td><td><span className="oe-status">{e.status}</span></td></tr>})}</tbody></table></div>}<p className="oe-local-note">History is currently stored on this device. Shared approvals and cross-user synchronization will be connected in the final database/security phase.</p></section>}
   <p className="oe-disclaimer">SKU list and rates are read from the Central SKU Master on this device. Entries shown here are local preview records, not live approved company data.</p>
 </main>;
}

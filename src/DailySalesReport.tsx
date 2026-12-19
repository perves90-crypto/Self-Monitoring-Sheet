import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, CalendarDays, Plus, Save, Send, Trash2, RefreshCw } from 'lucide-react';
import { getCentralSkuMaster, type CentralSkuRecord } from './domain/skuMaster';

type Line = { skuCode:string; cartons:number };
type Entry = { id:string; date:string; employeeId:string; employeeName:string; order:Line[]; ims:Line[]; status:'Draft'|'Pending ASM Approval'|'Pending RSM Approval'|'Approved'|'Returned to SO'; createdAt:string; updatedAt:string };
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
 const [activeTab,setActiveTab]=useState<'Entry'|'History'|'Approval Inbox'>('Entry');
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
 const [openCategory,setOpenCategory]=useState<Record<string,boolean>>({});
 const [openSubcategory,setOpenSubcategory]=useState<Record<string,boolean>>({});
 const [skuSearch,setSkuSearch]=useState('');
 const skuRows=(kind:'order'|'ims',lines:Line[])=>{
  const categories=[...new Set(master.map(s=>s.category||'Uncategorized'))].sort((a,b)=>a.localeCompare(b));
  const choose=(index:number,code:string)=>{updateLine(kind,index,{skuCode:code});setSkuSearch('');};
  const normalized=(v:string)=>v.trim().toLowerCase();
  const filtered=skuSearch.trim()?master.filter(s=>[s.code,s.name,s.category,s.subcategory||''].some(v=>normalized(v).includes(normalized(skuSearch)))):master;
  const visibleCategories=[...new Set(filtered.map(s=>s.category||'Uncategorized'))].sort((a,b)=>a.localeCompare(b));
  return <div className="oe-lines">
   <div className="oe-line oe-line-head"><span>SKU CODE / PRODUCT</span><span>RATE</span><span>CARTON</span><span>VALUE</span><span/></div>
   {lines.map((line,index)=>{const sku=skuByCode.get(line.skuCode);const rate=Number(sku?.price??sku?.dpRate??0)||0;const selected=Boolean(line.skuCode);return <div className="oe-line oe-line-picker" key={kind+'-'+index}>
    <div className="oe-sku-picker">
     <button type="button" className="oe-sku-current" onClick={()=>{setOpenCategory(p=>({...p,['__picker_'+kind+'_'+index]:!p['__picker_'+kind+'_'+index]}));setSkuSearch('')}}>
      <span>{selected?sku?.code+' · '+sku?.name:'Select Category / Subcategory / SKU'}</span><span>{openCategory['__picker_'+kind+'_'+index]?'▴':'▾'}</span>
     </button>
     {openCategory['__picker_'+kind+'_'+index]&&<div className="oe-sku-browser">
      <input className="oe-sku-search" value={skuSearch} onChange={e=>setSkuSearch(e.target.value)} placeholder="Search SKU, category or subcategory..." aria-label="Search SKU master"/>
      {visibleCategories.map(category=>{const catKey=kind+'_'+index+'_'+category;const catSkus=filtered.filter(s=>(s.category||'Uncategorized')===category);const subcategories=[...new Set(catSkus.map(s=>s.subcategory?.trim()||'Other'))].sort((a,b)=>a.localeCompare(b));const catOpen=Boolean(openCategory[catKey])||Boolean(skuSearch.trim());return <div className="oe-sku-category" key={category}>
       <button type="button" className="oe-sku-category-btn" onClick={()=>setOpenCategory(p=>({...p,[catKey]:!p[catKey]}))}><span>{catOpen?'▾':'▸'} {category}</span><small>{catSkus.length} SKUs</small></button>
       {catOpen&&subcategories.map(sub=>{const subKey=catKey+'_'+sub;const subSkus=catSkus.filter(s=>(s.subcategory?.trim()||'Other')===sub);const subOpen=Boolean(openSubcategory[subKey])||Boolean(skuSearch.trim());return <div className="oe-sku-subcategory" key={sub}>
        <button type="button" className="oe-sku-subcategory-btn" onClick={()=>setOpenSubcategory(p=>({...p,[subKey]:!p[subKey]}))}><span>{subOpen?'▾':'▸'} {sub}</span><small>{subSkus.length}</small></button>
        {subOpen&&subSkus.map(s=><button type="button" className={'oe-sku-option'+(line.skuCode===s.code?' selected':'')} key={s.code} onClick={()=>choose(index,s.code)}><span>{s.code} · {s.name}</span><small>DP {fmt(Number(s.dpRate??s.price??0))} · TP {fmt(Number(s.tpRate??0))}</small></button>)}
       </div>})}
      </div>})}
      {visibleCategories.length===0&&<p className="oe-sku-empty">No matching SKU found.</p>}
     </div>}
    </div>
    <strong className="oe-rate">{fmt(rate)}</strong><input aria-label="Carton quantity" type="number" min="0" step="0.01" value={line.cartons||''} onChange={e=>updateLine(kind,index,{cartons:Math.max(0,Number(e.target.value)||0)})} placeholder="0"/><strong className="oe-value">{fmt(rate*(Number(line.cartons)||0))}</strong><button className="oe-icon-btn" aria-label="Remove SKU row" onClick={()=>removeLine(kind,index)}><Trash2 size={13}/></button>
   </div>})}
   <button className="oe-add-line" onClick={()=>addLine(kind)}><Plus size={12}/> Add SKU</button>
  </div>;
 };

 return <main className="secondary-page oe-page">
  <section className="oe-titlebar"><div><div className="oe-title"><ClipboardList size={16}/><h2>Daily Sales Report · Order & IMS Entry</h2></div><p>SKU-wise Order and IMS carton entry with automatic value calculation</p></div><div className="oe-tabs"><button className={activeTab==='Entry'?'active':''} onClick={()=>setActiveTab('Entry')}>New Entry</button><button className={activeTab==='History'?'active':''} onClick={()=>setActiveTab('History')}>Entry History ({entries.length})</button><button className={activeTab==='Approval Inbox'?'active':''} onClick={()=>setActiveTab('Approval Inbox')}>Approval Inbox ({entries.filter(e=>e.status==='Pending ASM Approval'||e.status==='Pending RSM Approval').length})</button></div></section>
  {activeTab==='Entry'?<>
   <section className="oe-meta"><label><span><CalendarDays size={11}/> Reporting Date</span><input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><label>Employee ID<input value={employeeId} onChange={e=>setEmployeeId(e.target.value)} placeholder="Enter Employee ID"/></label><label>Employee Name<input value={employeeName} onChange={e=>setEmployeeName(e.target.value)} placeholder="Enter Employee Name"/></label><div className="oe-master-count"><b>{master.length}</b><span>Active SKUs in Master</span></div></section>
   <section className="oe-entry-grid"><article className="oe-card"><header><div><h3>ORDER ENTRY</h3><span>Planned order by SKU</span></div><b>{fmt(orderTotal.cartons)} Ctn</b></header>{skuRows('order',order)}<footer><span>ORDER TOTAL</span><strong>{fmt(orderTotal.cartons)} Ctn · BDT {fmt(orderTotal.value)}</strong></footer></article>
   <article className="oe-card ims"><header><div><h3>IMS ENTRY</h3><span>Executed quantity by SKU</span></div><b>{fmt(imsTotal.cartons)} Ctn</b></header>{skuRows('ims',ims)}<footer><span>IMS TOTAL</span><strong>{fmt(imsTotal.cartons)} Ctn · BDT {fmt(imsTotal.value)}</strong></footer></article></section>
   <section className="oe-bounce"><div><span>NON-EXECUTION (BOUNCE)</span><strong>{fmt(nonExecution)} Ctn</strong></div><div><span>NON-EXECUTION %</span><strong>{nonExecutionPct.toFixed(2)}%</strong></div><small>Order Carton − IMS Carton. This comparison does not change the original Order or IMS values.</small></section>
   {notice&&<p className="oe-notice" role="status">{notice}</p>}<div className="oe-actions"><button className="oe-save" onClick={()=>persist('Draft')}><Save size={13}/> Save Draft</button><button className="oe-submit" onClick={()=>persist('Pending ASM Approval')}><Send size={13}/> Submit for Approval</button></div>
  </>:activeTab==='History'?<section className="oe-history"><header><h3>Submitted Entries & Drafts</h3><button onClick={()=>{setEntries(readEntries());setNotice('History refreshed.')}}><RefreshCw size={12}/> Refresh</button></header>{entries.length===0?<p>No entries saved on this device.</p>:<div className="oe-history-scroll"><table><thead><tr><th>Date</th><th>Employee</th><th>Order Ctn</th><th>IMS Ctn</th><th>Non-Execution</th><th>Status</th><th>Action</th></tr></thead><tbody>{entries.map(e=>{const sum=(lines:Line[])=>lines.reduce((n,l)=>n+l.cartons,0);const o=sum(e.order),i=sum(e.ims);return <tr key={e.id}><td>{e.date}</td><td>{e.employeeName}<small>{e.employeeId}</small></td><td>{fmt(o)}</td><td>{fmt(i)}</td><td>{fmt(Math.max(0,o-i))} ({o?((Math.max(0,o-i)/o)*100).toFixed(1):'0.0'}%)</td><td><span className="oe-status">{e.status}</span></td><td>{e.status==='Draft'?<button onClick={()=>{const next=entries.filter(x=>x.id!==e.id);setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice('Draft deleted.')}}>Delete Draft</button>:<span>—</span>}</td></tr>})}</tbody></table></div>}<p className="oe-local-note">History is currently stored on this device. Shared approvals and cross-user synchronization will be connected in the final database/security phase.</p></section>:<section className="oe-history"><header><h3>Approval Inbox</h3><span className="oe-status">Local workflow preview</span></header><p className="oe-local-note">Approval actions are simulated on this device for workflow review. Real reviewer identity, permissions and server-side approval locks will be implemented in the final authentication and database phase.</p>{entries.filter(e=>e.status==='Pending ASM Approval'||e.status==='Pending RSM Approval').length===0?<p>No entries are waiting for approval.</p>:<div className="oe-history-scroll"><table><thead><tr><th>Date</th><th>Employee</th><th>Order Ctn</th><th>IMS Ctn</th><th>Current Stage</th><th>Action</th></tr></thead><tbody>{entries.filter(e=>e.status==='Pending ASM Approval'||e.status==='Pending RSM Approval').map(e=>{const sum=(lines:Line[])=>lines.reduce((n,l)=>n+l.cartons,0);const stage=e.status==='Pending ASM Approval'?'ASM Review':'RSM Review';const advance=()=>{const next=entries.map(x=>x.id!==e.id?x:{...x,status:(e.status==='Pending ASM Approval'?'Pending RSM Approval':'Approved') as Entry['status'],updatedAt:new Date().toISOString()});setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice(e.status==='Pending ASM Approval'?'ASM stage completed. Sent to RSM.':'Entry approved at RSM stage.')};const returnToSO=()=>{const next=entries.map(x=>x.id===e.id?{...x,status:'Returned to SO' as Entry['status'],updatedAt:new Date().toISOString()}:x);setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice('Entry returned to SO.')};return <tr key={e.id}><td>{e.date}</td><td>{e.employeeName}<small>{e.employeeId}</small></td><td>{fmt(sum(e.order))}</td><td>{fmt(sum(e.ims))}</td><td><span className="oe-status">{stage}</span></td><td><button onClick={advance}>{e.status==='Pending ASM Approval'?'Approve & Forward':'Final Approve'}</button> <button onClick={returnToSO}>Return</button></td></tr>})}</tbody></table></div>}</section>}
   <p className="oe-disclaimer">SKU list and rates are read from the Central SKU Master on this device. Entries shown here are local preview records, not live approved company data.</p>
 <style>{`
/* Hierarchical Category > Subcategory > SKU picker */
.oe-line-picker{align-items:start!important}
.oe-sku-picker{position:relative;min-width:0;width:100%;z-index:2}
.oe-sku-current{width:100%;min-height:30px;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;padding:5px 8px;border:1px solid #cbd5e1;border-radius:5px;background:#fff;color:#1e293b;font-size:8px;cursor:pointer}
.oe-sku-current span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.oe-sku-browser{position:absolute;top:calc(100% + 3px);left:0;width:min(330px,80vw);max-height:300px;overflow:auto;background:#fff;border:1px solid #cbd5e1;border-radius:6px;box-shadow:0 8px 24px #0f172a22;padding:6px;z-index:30}
.oe-sku-search{width:100%;box-sizing:border-box;padding:6px 7px;margin-bottom:5px;border:1px solid #cbd5e1;border-radius:4px;font-size:8px}
.oe-sku-category{border:1px solid #e2e8f0;border-radius:4px;margin:3px 0;overflow:hidden}
.oe-sku-category-btn,.oe-sku-subcategory-btn{width:100%;display:flex;justify-content:space-between;align-items:center;text-align:left;border:0;cursor:pointer;font-size:8px;padding:6px 7px}
.oe-sku-category-btn{background:#eff6ff;color:#1e40af;font-weight:700}
.oe-sku-category-btn small,.oe-sku-subcategory-btn small,.oe-sku-option small{font-size:7px;color:#64748b}
.oe-sku-subcategory{margin-left:9px;border-left:2px solid #dbeafe}
.oe-sku-subcategory-btn{background:#f8fafc;color:#334155;font-weight:600}
.oe-sku-option{width:calc(100% - 8px);margin:2px 4px;padding:5px 6px;display:flex;justify-content:space-between;align-items:center;gap:6px;text-align:left;border:0;border-radius:3px;background:#fff;color:#334155;font-size:8px;cursor:pointer}
.oe-sku-option:hover,.oe-sku-option.selected{background:#dcfce7;color:#166534}
.oe-sku-option span{min-width:0;overflow-wrap:anywhere}
.oe-sku-empty{padding:8px;color:#64748b;font-size:8px}
`}</style>
 </main>;
}

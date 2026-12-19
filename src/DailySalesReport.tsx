import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, CalendarDays, Plus, Save, Send, Trash2, RefreshCw } from 'lucide-react';
import { getCentralSkuMaster, type CentralSkuRecord } from './domain/skuMaster';

type Line = { skuCode:string; cartons:number };
type Entry = { id:string; date:string; employeeId:string; employeeName:string; order:Line[]; ims:Line[]; imsSourceEntryId?:string; imsOrderSnapshot?:Line[]; status:'Draft'|'Pending ASM Approval'|'Pending RSM Approval'|'Approved'|'Returned to SO'; createdAt:string; updatedAt:string };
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
 const [ims,setIms]=useState<Line[]>([]);
 const [activeTab,setActiveTab]=useState<'Entry'|'History'|'Approval Inbox'>('Entry');
 const [notice,setNotice]=useState('');
 useEffect(()=>{const refresh=()=>setMaster(getCentralSkuMaster().filter(s=>s.active));window.addEventListener('storage',refresh);window.addEventListener('focus',refresh);return()=>{window.removeEventListener('storage',refresh);window.removeEventListener('focus',refresh)}},[]);
 const skuByCode=useMemo(()=>new Map(master.map(s=>[s.code,s])),[master]);
 const previousDate=useMemo(()=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()-1);return d.toLocaleDateString('en-CA')},[date]);
 const imsSource=useMemo(()=>entries.filter(e=>e.employeeId===employeeId.trim()&&e.date===previousDate&&e.order.length>0).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0],[entries,employeeId,previousDate]);
 const existingToday=useMemo(()=>entries.find(e=>e.employeeId===employeeId.trim()&&e.date===date),[entries,employeeId,date]);
 useEffect(()=>{if(!imsSource){setIms([]);return;}const saved=existingToday?.ims||[];setIms(imsSource.order.map(line=>({skuCode:line.skuCode,cartons:saved.find(x=>x.skuCode===line.skuCode)?.cartons||0})))},[imsSource?.id,existingToday?.id]);
 const calc=(lines:Line[])=>lines.reduce((a,l)=>{const sku=skuByCode.get(l.skuCode);const qty=Math.max(0,Number(l.cartons)||0);return {cartons:a.cartons+qty,value:a.value+qty*(Number(sku?.tpRate??sku?.price??sku?.dpRate??0)||0)}},{cartons:0,value:0});
 const orderTotal=calc(order);const imsTotal=calc(ims);const nonExecution=Math.max(0,orderTotal.cartons-imsTotal.cartons);const nonExecutionPct=orderTotal.cartons?nonExecution/orderTotal.cartons*100:0;
 const updateLine=(kind:'order'|'ims',index:number,patch:Partial<Line>)=>{const setter=kind==='order'?setOrder:setIms;setter(current=>current.map((line,i)=>i===index?{...line,...patch}:line))};
 const addLine=(kind:'order'|'ims')=>(kind==='order'?setOrder:setIms)(current=>[...current,emptyLine()]);
 const removeLine=(kind:'order'|'ims',index:number)=>(kind==='order'?setOrder:setIms)(current=>current.length>1?current.filter((_,i)=>i!==index):[emptyLine()]);
 const persist=(status:Entry['status'])=>{
  if(!date){setNotice('Select the reporting date.');return}
  if(!employeeId.trim()||!employeeName.trim()){setNotice('Enter Employee ID and Employee Name.');return}
  if(!order.some(x=>x.skuCode&&x.cartons>0)&&!ims.some(x=>x.skuCode&&x.cartons>0)){setNotice('Enter at least one SKU quantity in Order or IMS.');return}
  const clean=(lines:Line[])=>lines.filter(x=>x.skuCode&&Number(x.cartons)>0);
  const now=new Date().toISOString();const entry:Entry={id:existingToday?.id||crypto.randomUUID(),date,employeeId:employeeId.trim(),employeeName:employeeName.trim(),order:clean(order),ims:clean(ims),imsSourceEntryId:imsSource?.id,imsOrderSnapshot:imsSource?.order.map(x=>({...x})),status,createdAt:existingToday?.createdAt||now,updatedAt:now};
  const next=[entry,...entries];setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice(status==='Draft'?'Draft saved on this device.':'Submitted for ASM approval.');setOrder([emptyLine()]);
 };
 const [openPicker,setOpenPicker]=useState<Record<string,boolean>>({});
 const [skuSearch,setSkuSearch]=useState('');
 const skuRows=(kind:'order'|'ims',lines:Line[])=>{
  const choose=(index:number,code:string)=>{updateLine(kind,index,{skuCode:code});setSkuSearch('');setOpenPicker(p=>({...p,['__picker_'+kind+'_'+index]:false}));};
  const normalized=(v:string)=>v.trim().toLowerCase();
  const filtered=(skuSearch.trim()?master.filter(s=>[s.code,s.name,s.category,s.subcategory||''].some(v=>normalized(v).includes(normalized(skuSearch)))):master)
   .slice().sort((a,b)=>(a.category||'').localeCompare(b.category||'')||(a.subcategory||'').localeCompare(b.subcategory||'')||a.code.localeCompare(b.code));
  return <div className="oe-lines">
   <div className="oe-line oe-line-head"><span>SKU CODE / PRODUCT</span><span>RATE</span><span>CARTON</span><span>VALUE</span><span/></div>
   {lines.map((line,index)=>{const sku=skuByCode.get(line.skuCode);const rate=Number(sku?.tpRate??sku?.price??sku?.dpRate??0)||0;const selected=Boolean(line.skuCode);const pickerKey='__picker_'+kind+'_'+index;return <div className="oe-line oe-line-picker" key={kind+'-'+index}>
    <div className="oe-sku-picker">
     <button type="button" className="oe-sku-current" onClick={()=>{setOpenPicker(p=>({...p,[pickerKey]:!p[pickerKey]}));setSkuSearch('')}}>
      <span>{selected?sku?.code+' · '+sku?.name:'Select SKU from List'}</span><span>{openPicker[pickerKey]?'▴':'▾'}</span>
     </button>
     {openPicker[pickerKey]&&<div className="oe-sku-browser oe-sku-flat-list">
      <input className="oe-sku-search" value={skuSearch} onChange={e=>setSkuSearch(e.target.value)} placeholder="Search SKU, category or subcategory..." aria-label="Search SKU master"/>
      <div className="oe-sku-list-heading"><span>SL</span><span>SKU CODE</span><span>SKU NAME</span><span>SUBCATEGORY</span><span>TP RATE</span></div>
      {(()=>{let lastCategory='';return filtered.map(s=>{const category=s.category||'Uncategorized';const serial=master.findIndex(x=>x.code===s.code)+1;const showCategory=category!==lastCategory;lastCategory=category;return <div key={s.code}>
       {showCategory&&<div className="oe-sku-category-heading">{category}</div>}
       <button type="button" className={'oe-sku-option oe-sku-flat-option'+(line.skuCode===s.code?' selected':'')} onClick={()=>choose(index,s.code)}>
        <span className="oe-sku-serial">{serial}</span><span className="oe-sku-code">{s.code}</span><span className="oe-sku-name">{s.name}</span><span className="oe-sku-group">{s.subcategory||'—'}</span><small>{fmt(Number(s.dpRate??s.price??0))}</small>
       </button>
      </div>})})()}
      {filtered.length===0&&<p className="oe-sku-empty">No matching SKU found.</p>}
      <div className="oe-sku-list-footer">{filtered.length} SKUs listed</div>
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
   <article className="oe-card ims"><header><div><h3>IMS ENTRY</h3><span>Previous day's ordered SKUs · Order quantity locked</span></div><b>{fmt(imsTotal.cartons)} Ctn</b></header>
    {imsSource?<div className="oe-lines">
     <div className="oe-line oe-line-head oe-ims-line"><span>SKU / PRODUCT</span><span>ORDER (LOCKED)</span><span>IMS CARTON</span><span>IMS VALUE</span></div>
     {ims.map((line,index)=>{const sku=skuByCode.get(line.skuCode);const rate=Number(sku?.tpRate??sku?.price??sku?.dpRate??0)||0;const ordered=imsSource.order.find(x=>x.skuCode===line.skuCode)?.cartons||0;return <div className="oe-line oe-ims-line" key={line.skuCode}><div className="oe-ims-sku"><b>{sku?.code}</b> · {sku?.name}<small>{sku?.category} / {sku?.subcategory}</small></div><strong className="oe-rate">{fmt(ordered)} Ctn</strong><input aria-label="IMS carton quantity" type="number" min="0" step="0.01" value={line.cartons||''} onChange={e=>setIms(current=>current.map((x,i)=>i===index?{...x,cartons:Math.max(0,Number(e.target.value)||0)}:x))} placeholder="0"/><strong className="oe-value">{fmt(rate*(Number(line.cartons)||0))}</strong></div>})}
     <div className="oe-ims-source-note">Linked to Order Entry: {imsSource.date} · {imsSource.employeeName}</div>
    </div>:<p className="oe-sku-empty">No previous-day Order Entry found for this Employee ID and Reporting Date. IMS rows will appear automatically when the previous day's order is available.</p>}
    <footer><span>IMS TOTAL</span><strong>{fmt(imsTotal.cartons)} Ctn · BDT {fmt(imsTotal.value)}</strong></footer></article></section>
   <section className="oe-bounce"><div><span>NON-EXECUTION (BOUNCE)</span><strong>{fmt(nonExecution)} Ctn</strong></div><div><span>NON-EXECUTION %</span><strong>{nonExecutionPct.toFixed(2)}%</strong></div><small>Order Carton − IMS Carton. This comparison does not change the original Order or IMS values.</small></section>
   {notice&&<p className="oe-notice" role="status">{notice}</p>}<div className="oe-actions"><button className="oe-save" onClick={()=>persist('Draft')}><Save size={13}/> Save Draft</button><button className="oe-submit" onClick={()=>persist('Pending ASM Approval')}><Send size={13}/> Submit for Approval</button></div>
  </>:activeTab==='History'?<section className="oe-history"><header><h3>Submitted Entries & Drafts</h3><button onClick={()=>{setEntries(readEntries());setNotice('History refreshed.')}}><RefreshCw size={12}/> Refresh</button></header>{entries.length===0?<p>No entries saved on this device.</p>:<div className="oe-history-scroll"><table><thead><tr><th>Date</th><th>Employee</th><th>Order Ctn</th><th>IMS Ctn</th><th>Non-Execution</th><th>Status</th><th>Action</th></tr></thead><tbody>{entries.map(e=>{const sum=(lines:Line[])=>lines.reduce((n,l)=>n+l.cartons,0);const o=sum(e.order),i=sum(e.ims);return <tr key={e.id}><td>{e.date}</td><td>{e.employeeName}<small>{e.employeeId}</small></td><td>{fmt(o)}</td><td>{fmt(i)}</td><td>{fmt(Math.max(0,o-i))} ({o?((Math.max(0,o-i)/o)*100).toFixed(1):'0.0'}%)</td><td><span className="oe-status">{e.status}</span></td><td>{e.status==='Draft'?<button onClick={()=>{const next=entries.filter(x=>x.id!==e.id);setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice('Draft deleted.')}}>Delete Draft</button>:<span>—</span>}</td></tr>})}</tbody></table></div>}<p className="oe-local-note">History is currently stored on this device. Shared approvals and cross-user synchronization will be connected in the final database/security phase.</p></section>:<section className="oe-history"><header><h3>Approval Inbox</h3><span className="oe-status">Local workflow preview</span></header><p className="oe-local-note">Approval actions are simulated on this device for workflow review. Real reviewer identity, permissions and server-side approval locks will be implemented in the final authentication and database phase.</p>{entries.filter(e=>e.status==='Pending ASM Approval'||e.status==='Pending RSM Approval').length===0?<p>No entries are waiting for approval.</p>:<div className="oe-history-scroll"><table><thead><tr><th>Date</th><th>Employee</th><th>Order Ctn</th><th>IMS Ctn</th><th>Current Stage</th><th>Action</th></tr></thead><tbody>{entries.filter(e=>e.status==='Pending ASM Approval'||e.status==='Pending RSM Approval').map(e=>{const sum=(lines:Line[])=>lines.reduce((n,l)=>n+l.cartons,0);const stage=e.status==='Pending ASM Approval'?'ASM Review':'RSM Review';const advance=()=>{const next=entries.map(x=>x.id!==e.id?x:{...x,status:(e.status==='Pending ASM Approval'?'Pending RSM Approval':'Approved') as Entry['status'],updatedAt:new Date().toISOString()});setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice(e.status==='Pending ASM Approval'?'ASM stage completed. Sent to RSM.':'Entry approved at RSM stage.')};const returnToSO=()=>{const next=entries.map(x=>x.id===e.id?{...x,status:'Returned to SO' as Entry['status'],updatedAt:new Date().toISOString()}:x);setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice('Entry returned to SO.')};return <tr key={e.id}><td>{e.date}</td><td>{e.employeeName}<small>{e.employeeId}</small></td><td>{fmt(sum(e.order))}</td><td>{fmt(sum(e.ims))}</td><td><span className="oe-status">{stage}</span></td><td><button onClick={advance}>{e.status==='Pending ASM Approval'?'Approve & Forward':'Final Approve'}</button> <button onClick={returnToSO}>Return</button></td></tr>})}</tbody></table></div>}</section>}
   <p className="oe-disclaimer">SKU list and rates are read from the Central SKU Master on this device. Entries shown here are local preview records, not live approved company data.</p>
 <style>{`
/* Flat serial SKU list */
.oe-line-picker{align-items:start!important}
.oe-sku-picker{position:relative;min-width:0;width:100%;z-index:2}
.oe-sku-current{width:100%;min-height:30px;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;padding:5px 8px;border:1px solid #cbd5e1;border-radius:5px;background:#fff;color:#1e293b;font-size:8px;cursor:pointer}
.oe-sku-current span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.oe-sku-browser{position:absolute;top:calc(100% + 3px);left:0;width:min(620px,92vw);max-height:none;overflow:visible;background:#fff;border:1px solid #cbd5e1;border-radius:6px;box-shadow:0 8px 24px #0f172a22;padding:6px;z-index:30}
.oe-sku-search{width:100%;box-sizing:border-box;padding:6px 7px;margin-bottom:5px;border:1px solid #cbd5e1;border-radius:4px;font-size:8px}
.oe-sku-list-heading,.oe-sku-flat-option{display:grid;grid-template-columns:28px 65px minmax(120px,1.4fr) minmax(95px,1fr) 55px;gap:6px;align-items:center}
.oe-sku-list-heading{padding:5px 6px;background:#eff6ff;color:#1e40af;font-size:7px;font-weight:700}.oe-sku-category-heading{padding:5px 6px;background:#eaf1fb;color:#173b70;font-size:8px;font-weight:800;border-top:1px solid #cbd5e1}.oe-sku-code{font-weight:700;font-size:7px;color:#334155}.oe-ims-line{grid-template-columns:minmax(120px,1.5fr) 75px 75px 65px!important}.oe-ims-sku{font-size:8px;min-width:0;overflow-wrap:anywhere}.oe-ims-sku small{display:block;color:#64748b;font-size:7px}.oe-ims-source-note{padding:5px;color:#64748b;font-size:7px}
.oe-sku-option.oe-sku-flat-option{width:100%;box-sizing:border-box;margin:0;padding:5px 6px;border:0;border-bottom:1px solid #edf2f7;border-radius:0;display:grid;text-align:left;font-size:8px}
.oe-sku-serial,.oe-sku-flat-option small{font-size:7px;color:#64748b}
.oe-sku-name{min-width:0;overflow-wrap:anywhere}
.oe-sku-group{font-size:7px;color:#64748b;overflow-wrap:anywhere}
.oe-sku-flat-option:hover,.oe-sku-flat-option.selected{background:#dcfce7;color:#166534}
.oe-sku-list-footer{padding:5px 6px;text-align:right;color:#64748b;font-size:7px}
.oe-sku-empty{padding:8px;color:#64748b;font-size:8px}
@media(max-width:520px){.oe-sku-browser{width:92vw;left:0}.oe-sku-list-heading,.oe-sku-flat-option{grid-template-columns:20px 48px minmax(85px,1.2fr) minmax(65px,.9fr) 42px;gap:4px}.oe-sku-group{font-size:6px}.oe-ims-line{grid-template-columns:minmax(95px,1.3fr) 58px 65px 48px!important}}
`}</style>
 </main>;
}

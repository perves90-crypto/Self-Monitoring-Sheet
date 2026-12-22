import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, CalendarDays, Save, Send, RefreshCw } from 'lucide-react';
import { getCentralSkuMaster, type CentralSkuRecord } from './domain/skuMaster';
import { buildImsSkuRegister, buildOrderSkuRegister } from './domain/orderSkuRegister';
import { useDisplayUnit, unitLabel } from './domain/displayUnit';
import { getPreviousReportingDate, getReportingDate } from './domain/reportingDate';

type Line = { skuCode:string; cartons:number; pieces?:number; rate?:number; value?:number };
type Entry = { id:string; date:string; employeeId:string; employeeName:string; dbCode?:string; order:Line[]; ims:Line[]; imsSourceEntryId?:string; imsOrderSnapshot?:Line[]; status:'Draft'|'Pending ASM Approval'|'Pending RSM Approval'|'Approved'|'Returned to SO'; createdAt:string; updatedAt:string };
const STORAGE_KEY='sms-order-ims-entries-v1';
const readEntries=():Entry[]=>{try{const v=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]');return Array.isArray(v)?v:[]}catch{return []}};
const fmt=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});
const emptyLine=():Line=>({skuCode:'',cartons:0,pieces:0});
export default function DailySalesReport(){
 const [displayUnit] = useDisplayUnit();
 const displayLabel = unitLabel(displayUnit);
 const [master,setMaster]=useState<CentralSkuRecord[]>(()=>getCentralSkuMaster().filter(s=>s.active));
 const [entries,setEntries]=useState<Entry[]>(readEntries);
 const [date,setDate]=useState(()=>getReportingDate());
 const [employeeId,setEmployeeId]=useState('');
 const [employeeName,setEmployeeName]=useState('');
 const [dbCode,setDbCode]=useState('');
 const [order,setOrder]=useState<Line[]>([emptyLine()]);
 const [ims,setIms]=useState<Line[]>([]);
 const [activeTab,setActiveTab]=useState<'Entry'|'History'|'Approval Inbox'>('Entry');
 const [notice,setNotice]=useState('');
 useEffect(()=>{const refresh=()=>setMaster(getCentralSkuMaster().filter(s=>s.active));window.addEventListener('storage',refresh);window.addEventListener('focus',refresh);return()=>{window.removeEventListener('storage',refresh);window.removeEventListener('focus',refresh)}},[]);
 useEffect(()=>{const syncReportingDate=()=>setDate(current=>{const next=getReportingDate();return current===next?current:next;});const timer=window.setInterval(syncReportingDate,10000);window.addEventListener('focus',syncReportingDate);return()=>{window.clearInterval(timer);window.removeEventListener('focus',syncReportingDate)}},[]);
 useEffect(()=>{setOrder([emptyLine()]);setNotice('');},[date]);
 const skuByCode=useMemo(()=>new Map(master.map(s=>[s.code,s])),[master]);
 const previousDate=useMemo(()=>getPreviousReportingDate(date),[date]);
 const imsDeadline=useMemo(()=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)+' 09:00 AM'},[date]);
 const imsSource=useMemo(()=>entries.filter(e=>e.employeeId===employeeId.trim()&&e.date===previousDate&&e.order.length>0).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0],[entries,employeeId,previousDate]);
 const existingToday=useMemo(()=>entries.find(e=>e.employeeId===employeeId.trim()&&e.date===date),[entries,employeeId,date]);
 useEffect(()=>{if(existingToday?.dbCode)setDbCode(existingToday.dbCode)},[existingToday?.id]);
 useEffect(()=>{if(!imsSource){setIms([]);return;}const saved=existingToday?.ims||[];setIms(buildImsSkuRegister(imsSource.order, master).map(sku=>({skuCode:sku.code,cartons:saved.find(x=>x.skuCode===sku.code)?.cartons||0,pieces:saved.find(x=>x.skuCode===sku.code)?.pieces||0})))},[date,imsSource?.id,existingToday?.id]);
 const lineValue=(skuCode:string,quantity:number)=>{
  const sku=skuByCode.get(skuCode);const regular=Number(sku?.tpRate??sku?.price??sku?.dpRate??0)||0;
  if(quantity<=0||!dbCode.trim())return quantity*regular;
  const read=<T,>(key:string,fallback:T):T=>{try{const v=JSON.parse(localStorage.getItem(key)||'null');return v===null?fallback:v as T}catch{return fallback}};
  const offers=read<any[]>('sms-trade-offers-v1',[]),activations=read<any[]>('sms-trade-activations-v1',[]),liftings=read<any[]>('sms-db-lifting-entries-v1',[]);
  const offer=offers.find(o=>o.skuCode===skuCode&&o.active&&o.startDate<=date&&(!o.endDate||o.endDate>=date)&&(!o.scopeSoId||o.scopeSoId===employeeId.trim()));
  if(!offer||!activations.some(a=>a.offerId===offer.id&&a.soId===employeeId.trim()&&a.dbCode===dbCode.trim().toUpperCase()&&a.active))return quantity*regular;
  const lifted=liftings.filter(l=>l.offerId===offer.id&&l.dbCode===dbCode.trim().toUpperCase()&&l.skuCode===skuCode).reduce((n,l)=>n+Number(l.quantity||0),0);
  const validEntries=entries.filter(e=>e.employeeId===employeeId.trim()&&e.dbCode?.toUpperCase()===dbCode.trim().toUpperCase()&&e.status!=='Draft'&&e.status!=='Returned to SO');
  const linkedOrderIds=new Set(validEntries.filter(e=>e.imsSourceEntryId).map(e=>e.imsSourceEntryId));
  const used=validEntries.reduce((n,e)=>{
   if(e.id===existingToday?.id)return n;
   const ownOrder=e.order.filter(x=>x.skuCode===skuCode).reduce((s,x)=>s+Number(x.cartons||0),0);
   const ownIms=e.ims.filter(x=>x.skuCode===skuCode).reduce((s,x)=>s+Number(x.cartons||0),0);
   if(e.imsSourceEntryId)return n;
   if(linkedOrderIds.has(e.id)){
    const linked=validEntries.find(x=>x.imsSourceEntryId===e.id);
    const linkedIms=linked?.ims.filter(x=>x.skuCode===skuCode).reduce((s,x)=>s+Number(x.cartons||0),0)||0;
    return n+Math.max(ownOrder,linkedIms);
   }
   return n+Math.max(ownOrder,ownIms);
  },0);
  const remaining=Math.max(0,lifted-used),promoQty=Math.min(quantity,remaining);
  const buy=Number(offer.buyQty),free=Number(offer.freeQty);if(buy<=0||free<=0)return quantity*regular;
  const freeQty=Math.floor(promoQty/(buy+free))*free;
  return (promoQty-freeQty)*regular+(quantity-promoQty)*regular;
 };
 const lineCartonQty=(line:Line)=>{const ppc=Number(skuByCode.get(line.skuCode)?.piecesPerCarton)||1;return Math.max(0,Number(line.cartons)||0)+Math.max(0,Number(line.pieces)||0)/ppc;};
 const calc=(lines:Line[])=>lines.reduce((a,l)=>{const qty=lineCartonQty(l);const ppc=Number(skuByCode.get(l.skuCode)?.piecesPerCarton)||0;return {cartons:a.cartons+qty,pieces:a.pieces+qty*ppc,value:a.value+lineValue(l.skuCode,qty)}},{cartons:0,pieces:0,value:0});
 const displayTotal=(total:{cartons:number;pieces:number;value:number})=>displayUnit==='Value'?total.value:displayUnit==='Piece'?total.pieces:total.cartons;
 const displayLines=(lines:Line[])=>{const total=calc(lines);return displayTotal(total)};
 const orderTotal=calc(order);const imsTotal=calc(ims);const nonExecution=Math.max(0,orderTotal.cartons-imsTotal.cartons);const nonExecutionPct=orderTotal.cartons?nonExecution/orderTotal.cartons*100:0;
 const persist=(status:Entry['status'])=>{
  const activeReportingDate=getReportingDate();
  if(activeReportingDate!==date){setDate(activeReportingDate);setNotice('The reporting date has automatically changed at 9:00 AM Bangladesh time. Review the new date before submitting.');return;}
  if(!date){setNotice('Select the reporting date.');return}
  if(!employeeId.trim()||!employeeName.trim()){setNotice('Enter Employee ID and Employee Name.');return}
  if(!dbCode.trim()){setNotice('Enter the assigned Distributor Point DB Code.');return}
  if(!order.some(x=>x.skuCode&&lineCartonQty(x)>0)&&!ims.some(x=>x.skuCode&&lineCartonQty(x)>0)){setNotice('Enter at least one SKU quantity in Order or IMS.');return}
  const clean=(lines:Line[])=>lines.filter(x=>x.skuCode&&lineCartonQty(x)>0).map(x=>{const cartons=Number(x.cartons)||0;const pieces=Number(x.pieces)||0;const qty=lineCartonQty(x);const value=lineValue(x.skuCode,qty);return {...x,cartons,pieces,rate:qty?value/qty:0,value};});
  const now=new Date().toISOString();const entry:Entry={id:existingToday?.id||crypto.randomUUID(),date,employeeId:employeeId.trim(),employeeName:employeeName.trim(),dbCode:dbCode.trim().toUpperCase(),order:clean(order),ims:clean(ims),imsSourceEntryId:imsSource?.id,imsOrderSnapshot:imsSource?.order.map(x=>({...x})),status,createdAt:existingToday?.createdAt||now,updatedAt:now};
  const next=[entry,...entries];setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));
  if(status!=='Draft'){
   const readLocal=<T,>(key:string,fallback:T):T=>{try{const value=JSON.parse(localStorage.getItem(key)||'null');return value===null?fallback:value as T}catch{return fallback}};
   const offers=readLocal<any[]>('sms-trade-offers-v1',[]),activations=readLocal<any[]>('sms-trade-activations-v1',[]),liftings=readLocal<any[]>('sms-db-lifting-entries-v1',[]);
   const valid=next.filter(e=>e.employeeId===entry.employeeId&&e.dbCode?.toUpperCase()===entry.dbCode&&e.status!=='Draft'&&e.status!=='Returned to SO');
   const linkedIds=new Set(valid.filter(e=>e.imsSourceEntryId).map(e=>e.imsSourceEntryId));
   let changed=false;
   const updated=activations.map(a=>{
    if(!a.active||a.soId!==entry.employeeId||a.dbCode!==entry.dbCode)return a;
    const offer=offers.find(o=>o.id===a.offerId);if(!offer)return a;
    const lifted=liftings.filter(l=>l.offerId===offer.id&&l.dbCode===entry.dbCode&&l.skuCode===offer.skuCode).reduce((n,l)=>n+Number(l.quantity||0),0);
    const used=valid.reduce((n,e)=>{
     if(e.imsSourceEntryId)return n;
     const orderQty=e.order.filter(x=>x.skuCode===offer.skuCode).reduce((s,x)=>s+Number(x.cartons||0),0);
     const ownIms=e.ims.filter(x=>x.skuCode===offer.skuCode).reduce((s,x)=>s+Number(x.cartons||0),0);
     const linked=valid.find(x=>x.imsSourceEntryId===e.id);
     const linkedIms=linked?.ims.filter(x=>x.skuCode===offer.skuCode).reduce((s,x)=>s+Number(x.cartons||0),0)||0;
     return n+Math.max(orderQty,ownIms,linkedIds.has(e.id)?linkedIms:0);
    },0);
    if(lifted>0&&used>=lifted){changed=true;return {...a,active:false,deactivatedAt:new Date().toISOString()};}
    return a;
   });
   if(changed)localStorage.setItem('sms-trade-activations-v1',JSON.stringify(updated));
  }
  setNotice(status==='Draft'?'Draft saved on this device.':'Submitted for ASM approval.');setOrder([emptyLine()]);
 };
 const skuRows=(kind:'order'|'ims',lines:Line[])=>{
  const orderedSkus=kind==='order'
   ? buildOrderSkuRegister(master).map(row=>row.sku)
   : buildImsSkuRegister(lines, master);
  let lastCategory='';
  let lastSubcategory='';
  return <div className="oe-lines oe-full-sku-list">
   <div className="oe-line oe-line-head oe-full-sku-row"><span>SL</span><span>SKU CODE</span><span>SKU NAME</span><span>SUBCATEGORY</span><span>TP RATE</span><span>CARTON</span><span>PIECE</span><span>VALUE</span></div>
   {orderedSkus.map((sku,index)=>{
    const line=lines.find(x=>x.skuCode===sku.code);
    const qty=line?lineCartonQty(line):0;
    const rate=qty?lineValue(sku.code,qty)/qty:Number(sku.tpRate??sku.price??sku.dpRate??0)||0;
    const serial=index+1;
    const showCategory=kind==='order'&&sku.category!==lastCategory;
    const showSubcategory=kind==='order'&&(sku.category!==lastCategory||sku.subcategory!==lastSubcategory);
    if(kind==='order'){lastCategory=sku.category||'';lastSubcategory=sku.subcategory||'';}
    const setQty=(field:'cartons'|'pieces',value:number)=>{
     const update=(current:Line[])=>current.some(x=>x.skuCode===sku.code)?current.map(x=>x.skuCode===sku.code?{...x,[field]:value}:x):[...current,{skuCode:sku.code,cartons:0,pieces:0,[field]:value}];
     if(kind==='order')setOrder(update);else setIms(update);
    };
    return <div key={kind+'-'+sku.code}>
     {showCategory&&<div className="oe-sku-category-heading">{sku.category||'Uncategorized'}</div>}
     {showSubcategory&&<div className="oe-sku-subcategory-heading">{sku.subcategory||'Uncategorized'}</div>}
     <div className="oe-line oe-full-sku-row">
      <span className="oe-sku-serial">{serial}.</span><b className="oe-full-sku-code">{sku.code}</b><span className="oe-full-sku-product">{sku.name}</span><small className="oe-full-sku-subcategory">{sku.subcategory||'—'}</small>
      <strong className="oe-rate">{fmt(rate)}</strong>
      <input aria-label={kind==='order'?'Order carton quantity':'IMS carton quantity'} type="number" min="0" step="0.01" value={Number(line?.cartons)||''} onChange={e=>setQty('cartons',Math.max(0,Number(e.target.value)||0))} placeholder="0"/>
      <input aria-label={kind==='order'?'Order piece quantity':'IMS piece quantity'} type="number" min="0" step="1" max={Math.max(0,(Number(sku.piecesPerCarton)||1)-1)} value={Number(line?.pieces)||''} onChange={e=>setQty('pieces',Math.max(0,Math.floor(Number(e.target.value)||0)))} placeholder="0"/>
      <strong className="oe-value">{fmt(lineValue(sku.code,qty))}</strong>
     </div>
    </div>;
   })}
   <div className="oe-sku-list-footer">{orderedSkus.length} SKUs listed</div>
  </div>;
 };

 return <main className="secondary-page oe-page">
  <section className="oe-titlebar"><div><div className="oe-title"><ClipboardList size={16}/><h2>Daily Sales Report · Order & IMS Entry</h2></div><p>SKU-wise Order and IMS carton + piece entry with automatic value calculation</p></div><div className="oe-tabs"><button className={activeTab==='Entry'?'active':''} onClick={()=>setActiveTab('Entry')}>New Entry</button><button className={activeTab==='History'?'active':''} onClick={()=>setActiveTab('History')}>Entry History ({entries.length})</button><button className={activeTab==='Approval Inbox'?'active':''} onClick={()=>setActiveTab('Approval Inbox')}>Approval Inbox ({entries.filter(e=>e.status==='Pending ASM Approval'||e.status==='Pending RSM Approval').length})</button></div></section>
  {activeTab==='Entry'?<>
   <section className="oe-meta"><label><span><CalendarDays size={11}/> Reporting Date · Auto 9:00 AM</span><input type="date" value={date} readOnly aria-label="Automatic reporting date"/></label><label>Employee ID<input value={employeeId} onChange={e=>setEmployeeId(e.target.value)} placeholder="Enter Employee ID"/></label><label>Employee Name<input value={employeeName} onChange={e=>setEmployeeName(e.target.value)} placeholder="Enter Employee Name"/></label><label>Distributor Point DB Code<input value={dbCode} onChange={e=>setDbCode(e.target.value.toUpperCase())} placeholder="Assigned DB Code"/></label><div className="oe-master-count"><b>{master.length}</b><span>Active SKUs in Master</span></div></section>
   <section className="oe-entry-grid"><article className="oe-card"><header><div><h3>ORDER ENTRY</h3><span>Order report date: {date}</span></div><b>{fmt(displayTotal(orderTotal))} {displayLabel}</b></header>{skuRows('order',order)}<footer><span>ORDER TOTAL</span><strong>{fmt(displayTotal(orderTotal))} {displayLabel} · BDT {fmt(orderTotal.value)}</strong></footer></article>
   <article className="oe-card ims"><header><div><h3>IMS ENTRY</h3><span>Against {previousDate} Order · available until {imsDeadline} Bangladesh time</span></div><b>{fmt(displayTotal(imsTotal))} {displayLabel}</b></header>
    {imsSource?<div className="oe-lines">
     <div className="oe-line oe-line-head oe-ims-line"><span>SKU CODE</span><span>SKU NAME</span><span>ORDER (LOCKED)</span><span>IMS CARTON</span><span>IMS PIECE</span><span>IMS VALUE</span></div>
     {ims.map((line,index)=>{const sku=skuByCode.get(line.skuCode);const orderedLine=imsSource.order.find(x=>x.skuCode===line.skuCode);const ordered=orderedLine?lineCartonQty(orderedLine):0;return <div className="oe-line oe-ims-line" key={line.skuCode}><b className="oe-ims-code">{sku?.code}</b><div className="oe-ims-sku">{sku?.name}<small>{sku?.category} / {sku?.subcategory}</small></div><strong className="oe-rate">{fmt(ordered)} Ctn</strong><input aria-label="IMS carton quantity" type="number" min="0" step="0.01" value={line.cartons||''} onChange={e=>setIms(current=>current.map((x,i)=>i===index?{...x,cartons:Math.max(0,Number(e.target.value)||0)}:x))} placeholder="0"/><input aria-label="IMS piece quantity" type="number" min="0" step="1" max={Math.max(0,(Number(sku?.piecesPerCarton)||1)-1)} value={line.pieces||''} onChange={e=>setIms(current=>current.map((x,i)=>i===index?{...x,pieces:Math.max(0,Math.floor(Number(e.target.value)||0))}:x))} placeholder="0"/><strong className="oe-value">{fmt(lineValue(line.skuCode,lineCartonQty(line)))}</strong></div>})}
     <div className="oe-ims-source-note">Linked to Order Entry: {imsSource.date} · {imsSource.employeeName}</div>
    </div>:<p className="oe-sku-empty">No previous-day Order Entry found for this Employee ID and Reporting Date. IMS rows will appear automatically when the previous day's order is available.</p>}
    <footer><span>IMS TOTAL</span><strong>{fmt(displayTotal(imsTotal))} {displayLabel} · BDT {fmt(imsTotal.value)}</strong></footer></article></section>
   <section className="oe-bounce"><div><span>NON-EXECUTION (BOUNCE)</span><strong>{fmt(displayUnit==='Value'?Math.max(0,orderTotal.value-imsTotal.value):displayUnit==='Piece'?Math.max(0,orderTotal.pieces-imsTotal.pieces):nonExecution)} {displayLabel}</strong></div><div><span>NON-EXECUTION %</span><strong>{nonExecutionPct.toFixed(2)}%</strong></div><small>Order − IMS in the selected display unit. Original carton and piece inputs remain unchanged.</small></section>
   {notice&&<p className="oe-notice" role="status">{notice}</p>}<div className="oe-actions"><button className="oe-save" onClick={()=>persist('Draft')}><Save size={13}/> Save Draft</button><button className="oe-submit" onClick={()=>persist('Pending ASM Approval')}><Send size={13}/> Submit for Approval</button></div>
  </>:activeTab==='History'?<section className="oe-history"><header><h3>Submitted Entries & Drafts</h3><button onClick={()=>{setEntries(readEntries());setNotice('History refreshed.')}}><RefreshCw size={12}/> Refresh</button></header>{entries.length===0?<p>No entries saved on this device.</p>:<div className="oe-history-scroll"><table><thead><tr><th>Date</th><th>Employee</th><th>Order {displayLabel}</th><th>IMS {displayLabel}</th><th>Non-Execution</th><th>Status</th><th>Action</th></tr></thead><tbody>{entries.map(e=>{const o=displayLines(e.order),i=displayLines(e.ims);return <tr key={e.id}><td>{e.date}</td><td>{e.employeeName}<small>{e.employeeId}</small></td><td>{fmt(o)}</td><td>{fmt(i)}</td><td>{fmt(Math.max(0,o-i))} ({o?((Math.max(0,o-i)/o)*100).toFixed(1):'0.0'}%)</td><td><span className="oe-status">{e.status}</span></td><td>{e.status==='Draft'?<button onClick={()=>{const next=entries.filter(x=>x.id!==e.id);setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice('Draft deleted.')}}>Delete Draft</button>:<span>—</span>}</td></tr>})}</tbody></table></div>}<p className="oe-local-note">History is currently stored on this device. Shared approvals and cross-user synchronization will be connected in the final database/security phase.</p></section>:<section className="oe-history"><header><h3>Approval Inbox</h3><span className="oe-status">Local workflow preview</span></header><p className="oe-local-note">Approval actions are simulated on this device for workflow review. Real reviewer identity, permissions and server-side approval locks will be implemented in the final authentication and database phase.</p>{entries.filter(e=>e.status==='Pending ASM Approval'||e.status==='Pending RSM Approval').length===0?<p>No entries are waiting for approval.</p>:<div className="oe-history-scroll"><table><thead><tr><th>Date</th><th>Employee</th><th>Order {displayLabel}</th><th>IMS {displayLabel}</th><th>Current Stage</th><th>Action</th></tr></thead><tbody>{entries.filter(e=>e.status==='Pending ASM Approval'||e.status==='Pending RSM Approval').map(e=>{const sum=(lines:Line[])=>displayLines(lines);const stage=e.status==='Pending ASM Approval'?'ASM Review':'RSM Review';const advance=()=>{const next=entries.map(x=>x.id!==e.id?x:{...x,status:(e.status==='Pending ASM Approval'?'Pending RSM Approval':'Approved') as Entry['status'],updatedAt:new Date().toISOString()});setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice(e.status==='Pending ASM Approval'?'ASM stage completed. Sent to RSM.':'Entry approved at RSM stage.')};const returnToSO=()=>{const next=entries.map(x=>x.id===e.id?{...x,status:'Returned to SO' as Entry['status'],updatedAt:new Date().toISOString()}:x);setEntries(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setNotice('Entry returned to SO.')};return <tr key={e.id}><td>{e.date}</td><td>{e.employeeName}<small>{e.employeeId}</small></td><td>{fmt(sum(e.order))}</td><td>{fmt(sum(e.ims))}</td><td><span className="oe-status">{stage}</span></td><td><button onClick={advance}>{e.status==='Pending ASM Approval'?'Approve & Forward':'Final Approve'}</button> <button onClick={returnToSO}>Return</button></td></tr>})}</tbody></table></div>}</section>}
   <p className="oe-disclaimer">SKU list and rates are read from the Central SKU Master on this device. Entries shown here are local preview records, not live approved company data.</p>
 <style>{`
/* Flat serial SKU list */
.oe-line-picker{align-items:start!important}
 .oe-full-sku-list{max-height:min(65vh,560px);overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y pan-x;scrollbar-width:thin;}
.oe-card.ims .oe-lines{max-height:min(48vh,390px);overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y pan-x;scrollbar-width:thin;}
.oe-full-sku-row{grid-template-columns:24px 58px minmax(110px,1.5fr) minmax(75px,1fr) 58px 62px 54px 68px!important}
.oe-ims-line{grid-template-columns:58px minmax(90px,1.4fr) 68px 60px 52px 65px!important}
@media(max-width:520px){.oe-full-sku-row{grid-template-columns:18px 43px minmax(78px,1.2fr) minmax(60px,.9fr) 43px 48px 42px 52px!important}.oe-ims-line{grid-template-columns:48px minmax(72px,1.2fr) 54px 48px 42px 52px!important}}
.oe-sku-picker{position:relative;min-width:0;width:100%;z-index:2}
.oe-sku-current{width:100%;min-height:30px;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;padding:5px 8px;border:1px solid #cbd5e1;border-radius:5px;background:#fff;color:#1e293b;font-size:8px;cursor:pointer}
.oe-sku-current span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.oe-sku-browser{position:absolute;top:calc(100% + 3px);left:0;width:min(620px,92vw);max-height:none;overflow:visible;background:#fff;border:1px solid #cbd5e1;border-radius:6px;box-shadow:0 8px 24px #0f172a22;padding:6px;z-index:30}
.oe-sku-search{width:100%;box-sizing:border-box;padding:6px 7px;margin-bottom:5px;border:1px solid #cbd5e1;border-radius:4px;font-size:8px}
.oe-sku-list-heading,.oe-sku-flat-option{display:grid;grid-template-columns:28px 65px minmax(120px,1.4fr) minmax(95px,1fr) 55px;gap:6px;align-items:center}
.oe-sku-list-heading{padding:5px 6px;background:#eff6ff;color:#1e40af;font-size:7px;font-weight:700} .oe-sku-category-heading{padding:5px 6px;background:#eaf1fb;color:#173b70;font-size:8px;font-weight:800;border-top:1px solid #cbd5e1}
.oe-sku-subcategory-heading{padding:4px 8px;background:#f4f7fb;color:#52677f;font-size:7px;font-weight:750;border-top:1px solid #e5ebf2}.oe-sku-code{font-weight:700;font-size:7px;color:#334155}.oe-ims-line{grid-template-columns:72px minmax(110px,1.5fr) 75px 75px 65px!important}.oe-ims-sku{font-size:8px;min-width:0;overflow-wrap:anywhere}.oe-ims-sku small{display:block;color:#64748b;font-size:7px}.oe-ims-source-note{padding:5px;color:#64748b;font-size:7px}
.oe-sku-option.oe-sku-flat-option{width:100%;box-sizing:border-box;margin:0;padding:5px 6px;border:0;border-bottom:1px solid #edf2f7;border-radius:0;display:grid;text-align:left;font-size:8px}
.oe-sku-serial,.oe-sku-flat-option small{font-size:7px;color:#64748b}
.oe-sku-name{min-width:0;overflow-wrap:anywhere}
.oe-sku-group{font-size:7px;color:#64748b;overflow-wrap:anywhere}
.oe-sku-flat-option:hover,.oe-sku-flat-option.selected{background:#dcfce7;color:#166534}
.oe-sku-list-footer{padding:5px 6px;text-align:right;color:#64748b;font-size:7px}
.oe-sku-empty{padding:8px;color:#64748b;font-size:8px}
@media(max-width:520px){.oe-sku-browser{width:92vw;left:0}.oe-sku-list-heading,.oe-sku-flat-option{grid-template-columns:20px 48px minmax(85px,1.2fr) minmax(65px,.9fr) 42px;gap:4px}.oe-sku-group{font-size:6px}.oe-ims-line{grid-template-columns:58px minmax(85px,1.3fr) 58px 65px 48px!important}}
`}</style>
 </main>;
}

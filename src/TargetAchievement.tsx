import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Pencil, Plus, Save, Search, Target, Trash2, X } from 'lucide-react';
import { getCentralSkuMaster } from './domain/skuMaster';
import { buildMonthlyTargetPerformance, MONTHLY_TARGET_STORAGE_KEY, readMonthlyTargets, readWorkCalendarStatuses, type MonthlyTargetRow } from './domain/monthlyTargets';
import { readLocalOrderImsEntries } from './domain/dashboardLocal';

type Draft = { soId:string; soName:string; skuCode:string; targetCartons:string };
const emptyDraft:Draft={soId:'',soName:'',skuCode:'',targetCartons:''};
const money=(value:number)=>value.toLocaleString('en-US',{maximumFractionDigits:2});
const percent=(value:number)=>(value*100).toFixed(1)+'%';
const currentMonth=()=>new Date().toLocaleDateString('en-CA').slice(0,7);
const currentDate=()=>new Date().toLocaleDateString('en-CA');

export default function TargetAchievement(){
  const [month,setMonth]=useState(currentMonth);
  const [reportDate,setReportDate]=useState(currentDate);
  const [targets,setTargets]=useState<MonthlyTargetRow[]>(()=>readMonthlyTargets());
  const [entries,setEntries]=useState(()=>readLocalOrderImsEntries());
  const [calendar,setCalendar]=useState(()=>readWorkCalendarStatuses());
  const [skus,setSkus]=useState(()=>getCentralSkuMaster().filter(s=>s.active));
  const [draft,setDraft]=useState<Draft>(emptyDraft);
  const [editingId,setEditingId]=useState('');
  const [formOpen,setFormOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [skuSearch,setSkuSearch]=useState('');
  const [notice,setNotice]=useState('');
  const [downloadOpen,setDownloadOpen]=useState(false);
  const [exportOpen,setExportOpen]=useState(false);

  const monthStart=month+'-01';
  const monthEnd=month+'-'+String(new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),0).getDate()).padStart(2,'0');
  const safeReportDate=reportDate<monthStart?monthStart:reportDate>monthEnd?monthEnd:reportDate;

  const refresh=()=>{
    setTargets(readMonthlyTargets());
    setEntries(readLocalOrderImsEntries());
    setCalendar(readWorkCalendarStatuses());
    setSkus(getCentralSkuMaster().filter(s=>s.active));
  };
  useEffect(()=>{
    const onRefresh=()=>refresh();
    window.addEventListener('focus',onRefresh);
    window.addEventListener('storage',onRefresh);
    window.addEventListener('sms-work-calendar-updated',onRefresh);
    return ()=>{window.removeEventListener('focus',onRefresh);window.removeEventListener('storage',onRefresh);window.removeEventListener('sms-work-calendar-updated',onRefresh)};
  },[]);

  const performance=useMemo(()=>buildMonthlyTargetPerformance(targets,entries,calendar,month,safeReportDate),[targets,entries,calendar,month,safeReportDate]);
  const rows=performance.byTarget.filter(row=>[row.soId,row.soName,row.skuCode,row.skuName].join(' ').toLowerCase().includes(query.toLowerCase()));
  const openNew=()=>{setDraft(emptyDraft);setEditingId('');setFormOpen(true);setNotice('')};
  const openEdit=(row:MonthlyTargetRow)=>{setDraft({soId:row.soId,soName:row.soName,skuCode:row.skuCode,targetCartons:String(row.targetCartons)});setEditingId(row.id);setFormOpen(true);setNotice('')};
  const save=()=>{
    const targetValue=Number(draft.targetCartons);
    if(!draft.soId.trim()||!draft.soName.trim()||!draft.skuCode||draft.targetCartons.trim()===''||!Number.isFinite(targetValue)||targetValue<0){setNotice('Complete SO ID, SO Name, SKU and a valid Target Carton quantity.');return;}
    const sku=skus.find(s=>s.code===draft.skuCode);
    if(!sku){setNotice('Select an active SKU from the Central SKU Master.');return;}
    const existing=targets.find(row=>row.month===month&&row.soId.trim()===draft.soId.trim()&&row.skuCode===draft.skuCode);
    const id=editingId||existing?.id||crypto.randomUUID();
    const nextRow:MonthlyTargetRow={id,month,soId:draft.soId.trim(),soName:draft.soName.trim(),skuCode:sku.code,skuName:sku.name,targetCartons:targetValue};
    const next=editingId?targets.map(row=>row.id===editingId?nextRow:row):existing?targets.map(row=>row.id===existing.id?nextRow:row):[...targets,nextRow];
    localStorage.setItem(MONTHLY_TARGET_STORAGE_KEY,JSON.stringify(next));
    setTargets(next);
    window.dispatchEvent(new Event('sms-monthly-targets-updated'));
    setDraft(emptyDraft);setEditingId('');setFormOpen(false);setNotice('Target saved successfully on this device.');
  };
  const remove=(id:string)=>{
    if(!window.confirm('Delete this SO + SKU monthly target?'))return;
    const next=targets.filter(row=>row.id!==id);
    localStorage.setItem(MONTHLY_TARGET_STORAGE_KEY,JSON.stringify(next));
    setTargets(next);window.dispatchEvent(new Event('sms-monthly-targets-updated'));
    setNotice('Target deleted.');
  };
  const exportCsv=()=>{
    const csvRows=[['Month','SO ID','SO Name','SKU Code','SKU Name','Target Cartons','Till Now Cartons','Achievement %','Balance Cartons','RDT Cartons/Day'],...rows.map(row=>[month,row.soId,row.soName,row.skuCode,row.skuName,row.targetCartons,row.achievedCartons,(row.achievementRate*100).toFixed(2),row.balanceCartons,row.rdt??''])];
    const csv=csvRows.map(line=>line.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='monthly-target-'+month+'.csv';link.click();URL.revokeObjectURL(url);
    setDownloadOpen(false);setExportOpen(false);
  };
  const fmtRate=(value:number|null)=>value===null?'—':money(value);

  return <main className="secondary-page target-page mt-page">
    <section className="mt-toolbar">
      <div><div className="mt-eyebrow"><Target size={13}/> MONTHLY CONTROL</div><h2>Target &amp; Achievement</h2><p>One monthly target row per Sales Officer and SKU · Cartons only</p></div>
      <div className="mt-toolbar-actions">
        <label>Month <input type="month" value={month} onChange={e=>{const next=e.target.value;setMonth(next);const start=next+'-01';const end=next+'-'+String(new Date(Number(next.slice(0,4)),Number(next.slice(5,7)),0).getDate()).padStart(2,'0');setReportDate(currentDate()<start?start:currentDate()>end?end:currentDate())}}/></label>
        <label>Report Date <input type="date" min={monthStart} max={monthEnd} value={safeReportDate} onChange={e=>setReportDate(e.target.value)}/></label>
        <div className="mt-menu-wrap"><button className="mt-tool-btn" onClick={()=>{setDownloadOpen(v=>!v);setExportOpen(false)}}><Download size={12}/> Download</button>{downloadOpen&&<div className="mt-menu"><button onClick={exportCsv}><FileSpreadsheet size={12}/> Excel File (CSV)</button><button onClick={()=>{window.print();setDownloadOpen(false)}}><FileText size={12}/> PDF File</button></div>}</div>
        <div className="mt-menu-wrap"><button className="mt-tool-btn outline" onClick={()=>{setExportOpen(v=>!v);setDownloadOpen(false)}}>Export ▾</button>{exportOpen&&<div className="mt-menu"><button onClick={exportCsv}><FileSpreadsheet size={12}/> Download Excel File (CSV)</button></div>}</div>
        <button className="mt-add-btn" onClick={openNew}><Plus size={12}/> Add Target</button>
      </div>
    </section>

    <section className="mt-kpis">
      <article><span>MONTHLY TARGET</span><strong>{money(performance.targetCartons)} Ctn</strong></article>
      <article><span>TILL NOW SALES</span><strong>{money(performance.achievedCartons)} Ctn</strong></article>
      <article><span>BALANCE</span><strong>{money(performance.balanceCartons)} Ctn</strong></article>
      <article><span>ACHIEVEMENT</span><strong>{percent(performance.achievementRate)}</strong></article>
      <article><span>ADT</span><strong>{fmtRate(performance.adt)} Ctn</strong></article>
      <article><span>ADS</span><strong>{fmtRate(performance.ads)} Ctn</strong></article>
      <article><span>RDT</span><strong>{fmtRate(performance.rdt)} Ctn/Day</strong></article>
    </section>

    {formOpen&&<section className="mt-form-panel">
      <header><strong>{editingId?'Edit Monthly Target':'Add Monthly Target'}</strong><button onClick={()=>{setFormOpen(false);setEditingId('')}} aria-label="Close"><X size={13}/></button></header>
      <div className="mt-form-grid">
        <label>SO ID<input value={draft.soId} onChange={e=>setDraft({...draft,soId:e.target.value})} placeholder="Enter Employee ID"/></label>
        <label>SO Name<input value={draft.soName} onChange={e=>setDraft({...draft,soName:e.target.value})} placeholder="Enter Sales Officer Name"/></label>
        <div className="mt-sku-picker"><label htmlFor="mt-sku-search">SKU</label><div className="mt-sku-selected">{draft.skuCode?(()=>{const selected=skus.find(s=>s.code===draft.skuCode);return selected?<><b>{selected.code}</b><span>{selected.name}</span></>:<span>Select SKU</span>})():<span>Select SKU from the list</span>}</div><input id="mt-sku-search" className="mt-sku-search" value={skuSearch} onChange={e=>setSkuSearch(e.target.value)} placeholder="Search SKU Code / Name / Category"/><div className="mt-sku-list">{(()=>{const ordered=skus.slice().sort((a,b)=>(a.category||'').localeCompare(b.category||'')||(a.subcategory||'').localeCompare(b.subcategory||'')||a.code.localeCompare(b.code));const filtered=ordered.map((sku,index)=>({sku,serial:index+1})).filter(({sku})=>[sku.code,sku.name,sku.category,sku.subcategory||''].join(' ').toLowerCase().includes(skuSearch.trim().toLowerCase()));let last='';return filtered.map(({sku,serial})=><div key={sku.code}>{sku.category!==last&&(()=>{last=sku.category||'';return <div className="mt-sku-category">{last||'Uncategorized'}</div>})()}<button type="button" className={'mt-sku-option '+(draft.skuCode===sku.code?'selected':'')} onClick={()=>setDraft(current=>({...current,skuCode:sku.code}))}><span className="mt-sku-serial">{serial}.</span><b>{sku.code}</b><span>{sku.name}</span><small>{sku.subcategory||'—'}</small></button></div>)})()}</div><small className="mt-sku-count">{skus.length} Active SKUs · Same catalogue as Order Entry</small></div>
        <label>Target Cartons<input type="number" min="0" step="0.01" value={draft.targetCartons} onChange={e=>setDraft({...draft,targetCartons:e.target.value})} placeholder="0"/></label>
      </div>
      <footer><span>Month: {month} · Duplicate SO + SKU rows are updated, not duplicated.</span><button onClick={save}><Save size={12}/> Save Target</button></footer>
    </section>}

    <section className="mt-table-panel">
      <header><div><strong>SO + SKU Monthly Target Register</strong><small>{rows.length} target rows · Approved IMS through {safeReportDate}</small></div><label className="mt-search"><Search size={12}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search SO / SKU"/></label></header>
      <div className="mt-table-wrap"><table className="mt-table"><thead><tr><th>SO ID</th><th>SO Name</th><th>SKU Code</th><th>SKU Name</th><th>Target Ctn</th><th>Till Now Ctn</th><th>Ach %</th><th>Balance Ctn</th><th>RDT / Day</th><th>Action</th></tr></thead>
        <tbody>{rows.map(row=><tr key={row.id}><td><b>{row.soId}</b></td><td>{row.soName}</td><td>{row.skuCode}</td><td>{row.skuName}</td><td>{money(row.targetCartons)}</td><td>{money(row.achievedCartons)}</td><td>{percent(row.achievementRate)}</td><td>{money(row.balanceCartons)}</td><td>{row.rdt===null?'—':money(row.rdt)}</td><td><div className="mt-row-actions"><button title="Edit" onClick={()=>openEdit(row)}><Pencil size={12}/></button><button title="Delete" onClick={()=>remove(row.id)}><Trash2 size={12}/></button></div></td></tr>)}</tbody>
      </table>{rows.length===0&&<div className="mt-empty">No monthly targets found. Add the SO + SKU target rows to activate Target &amp; Achievement reporting.</div>}</div>
    </section>
    {notice&&<p className={'mt-notice '+(notice.includes('Complete')||notice.includes('Select an active')?'error':'')}>{notice}</p>}
    <p className="mt-note">Achievement is calculated from approved IMS carton quantities for the matching SO ID + SKU Code, from the first day of the selected month through Report Date. ADT, ADS and RDT are shown only after every calendar date in the selected month is marked Working Day or Off Day. Data is currently saved on this device; shared access and role-based editing will be connected in the final database/security phase.</p>
  </main>;
}

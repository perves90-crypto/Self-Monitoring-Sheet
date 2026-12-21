import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Pencil, Plus, Save, Search, Target, Trash2, X } from 'lucide-react';
import { getCentralSkuMaster } from './domain/skuMaster';
import { buildMonthlyTargetPerformance, calculateTargetKpis, MONTHLY_TARGET_STORAGE_KEY, readMonthlyTargets, readWorkCalendarStatuses, type MonthlyTargetRow } from './domain/monthlyTargets';
import { readLocalOrderImsEntries } from './domain/dashboardLocal';
import { getReportingCycle } from './domain/calculations';
import { useDisplayUnit, convertCartons, unitLabel } from './domain/displayUnit';
import ExportScopeFilters from './ExportScopeFilters';
import { emptyExportScope, exportSingleSheetXlsx, filterExportRows, type ExportScopeSelection } from './domain/exportScope';

const money=(value:number)=>value.toLocaleString('en-US',{maximumFractionDigits:2});
const percent=(value:number)=>(value*100).toFixed(1)+'%';
const currentMonth=()=>new Date().toLocaleDateString('en-CA').slice(0,7);
const currentDate=()=>new Date().toLocaleDateString('en-CA');

export default function TargetAchievement(){
  const [displayUnit] = useDisplayUnit();
  const displayLabel = unitLabel(displayUnit);
  const [month,setMonth]=useState(currentMonth);
  const [reportDate,setReportDate]=useState(currentDate);
  const [targets,setTargets]=useState<MonthlyTargetRow[]>(()=>readMonthlyTargets());
  const [entries,setEntries]=useState(()=>readLocalOrderImsEntries());
  const [calendar,setCalendar]=useState(()=>readWorkCalendarStatuses());
  const [skus,setSkus]=useState(()=>getCentralSkuMaster().filter(s=>s.active));
  const [dbPoint,setDbPoint]=useState('');
  const [soId,setSoId]=useState('');
  const [soName,setSoName]=useState('');
  const [quantities,setQuantities]=useState<Record<string,string>>({});
  const [editingId,setEditingId]=useState('');
  const [formOpen,setFormOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [notice,setNotice]=useState('');
  const [downloadOpen,setDownloadOpen]=useState(false);
  const [exportOpen,setExportOpen]=useState(false);
  const [scope,setScope]=useState<ExportScopeSelection>(emptyExportScope); const [reportReady,setReportReady]=useState(false); const [reportLoading,setReportLoading]=useState(false); const showReport=()=>{setReportLoading(true);setReportReady(false);window.setTimeout(()=>{setReportReady(true);setReportLoading(false)},250)};
  const [teamDirectory,setTeamDirectory]=useState<any[]>(()=>{try{return JSON.parse(localStorage.getItem('sms-team-directory-v1')||'[]')}catch{return []}});

  const {startDate:cycleStart,endDate:cycleEnd}=getReportingCycle(month);
  const safeReportDate=reportDate<cycleStart?cycleStart:reportDate>cycleEnd?cycleEnd:reportDate;
  const orderedSkus=useMemo(()=>skus.slice().sort((a,b)=>(a.category||'').localeCompare(b.category||'')||(a.subcategory||'').localeCompare(b.subcategory||'')||a.code.localeCompare(b.code)),[skus]);

  const refresh=()=>{
    setTargets(readMonthlyTargets());setEntries(readLocalOrderImsEntries());setCalendar(readWorkCalendarStatuses());setSkus(getCentralSkuMaster().filter(s=>s.active));try{setTeamDirectory(JSON.parse(localStorage.getItem('sms-team-directory-v1')||'[]'))}catch{setTeamDirectory([])}
  };
  useEffect(()=>{
    const onRefresh=()=>refresh();
    window.addEventListener('focus',onRefresh);window.addEventListener('storage',onRefresh);window.addEventListener('sms-work-calendar-updated',onRefresh);
    return ()=>{window.removeEventListener('focus',onRefresh);window.removeEventListener('storage',onRefresh);window.removeEventListener('sms-work-calendar-updated',onRefresh)};
  },[]);

  const performance=useMemo(()=>buildMonthlyTargetPerformance(targets,entries,calendar,month,safeReportDate),[targets,entries,calendar,month,safeReportDate]);
  const displayQuantity=(cartons:number,skuCode:string)=>convertCartons(cartons,skus.find(s=>s.code===skuCode),displayUnit);
  const scopedRows=useMemo(()=>filterExportRows(performance.byTarget.map(row=>{const extra=row as MonthlyTargetRow & {dbPointName?:string};const member=teamDirectory.find(m=>String(m.employeeId)===String(row.soId));const sku=skus.find(item=>item.code===row.skuCode);return {...row,region:member?.region||'Not assigned',area:member?.area||'Not assigned',employeeId:row.soId,category:sku?.category||'',subcategory:sku?.subcategory||'',dbPointName:extra.dbPointName||''}}).filter(row=>[row.soId,row.soName,row.skuCode,row.skuName,row.dbPointName].join(' ').toLowerCase().includes(query.toLowerCase())),scope),[performance.byTarget,teamDirectory,query,scope]);
  const rows=scopedRows;
  const displayTotal=(field:'targetCartons'|'achievedCartons'|'balanceCartons')=>rows.reduce((sum,row)=>sum+displayQuantity(Number(row[field])||0,row.skuCode),0);
  const kpis=calculateTargetKpis({target:displayTotal('targetCartons'),achieved:displayTotal('achievedCartons'),totalWorkingDays:performance.totalWorkingDays,elapsedWorkingDays:performance.elapsedWorkingDays,remainingWorkingDays:performance.remainingWorkingDays});
  const openNew=()=>{setDbPoint('');setSoId('');setSoName('');setQuantities({});setEditingId('');setFormOpen(true);setNotice('')};
  const openEdit=(row:MonthlyTargetRow)=>{
    const extra=row as MonthlyTargetRow & {dbPointName?:string};
    setDbPoint(extra.dbPointName||'');setSoId(row.soId.startsWith('DBPOINT:')?'':row.soId);setSoName(row.soName.startsWith('DB Point:')?'':row.soName);
    setQuantities({[row.skuCode]:String(row.targetCartons)});setEditingId(row.id);setFormOpen(true);setNotice('');
  };
  const save=()=>{
    const point=dbPoint.trim();
    if(!point){setNotice('Enter the mandatory DB Point name or code.');return;}
    if(Boolean(soId.trim())!==Boolean(soName.trim())){setNotice('Enter both SO ID and SO Name, or leave both blank for a DB Point Target.');return;}
    const filled=orderedSkus.filter(s=>quantities[s.code]!==undefined&&quantities[s.code].trim()!=='');
    if(!filled.length){setNotice('Enter Target Cartons beside at least one SKU before submitting.');return;}
    if(filled.some(s=>!Number.isFinite(Number(quantities[s.code]))||Number(quantities[s.code])<0)){setNotice('Target Cartons must be valid non-negative numbers.');return;}
    const ownerId=soId.trim()||('DBPOINT:'+point.toUpperCase());
    const ownerName=soName.trim()||('DB Point: '+point);
    const next=[...targets];
    for(const sku of filled){
      const existing=next.find(row=>row.month===month&&row.soId.trim()===ownerId&&row.skuCode===sku.code);
      const isEditing=editingId&&sku.code===Object.keys(quantities).find(code=>quantities[code]!==undefined);
      const id=isEditing?editingId:(existing?.id||crypto.randomUUID());
      const nextRow={id,month,soId:ownerId,soName:ownerName,skuCode:sku.code,skuName:sku.name,targetCartons:Number(quantities[sku.code]),dbPointName:point} as MonthlyTargetRow;
      const index=next.findIndex(row=>row.id===id);
      if(index>=0)next[index]=nextRow;else next.push(nextRow);
    }
    localStorage.setItem(MONTHLY_TARGET_STORAGE_KEY,JSON.stringify(next));
    setTargets(next);window.dispatchEvent(new Event('sms-monthly-targets-updated'));
    setQuantities({});setEditingId('');setFormOpen(false);setNotice(filled.length+' SKU target(s) saved successfully on this device.');
  };
  const remove=(id:string)=>{
    if(!window.confirm('Delete this monthly target?'))return;
    const next=targets.filter(row=>row.id!==id);localStorage.setItem(MONTHLY_TARGET_STORAGE_KEY,JSON.stringify(next));
    setTargets(next);window.dispatchEvent(new Event('sms-monthly-targets-updated'));setNotice('Target deleted.');
  };
  const exportCsv=()=>{
    const headers=['Region','Area','Month','DB Point','Owner Type','SO ID','SO Name','SKU Code','SKU Name','Target '+displayLabel,'Till Now '+displayLabel,'Achievement %','Balance '+displayLabel,'RDT '+displayLabel+'/Day'];
    const data=rows.map(row=>[row.region||'',row.area||'',month,row.dbPointName||'',row.soId.startsWith('DBPOINT:')?'DB Point Target':'SO Target',row.soId,row.soName,row.skuCode,row.skuName,displayQuantity(row.targetCartons,row.skuCode),displayQuantity(row.achievedCartons,row.skuCode),(row.achievementRate*100).toFixed(2),displayQuantity(row.balanceCartons,row.skuCode),row.rdt===null?'':displayQuantity(row.rdt,row.skuCode)]);
    exportSingleSheetXlsx('monthly-target-'+month+'.xlsx','Target Achievement',headers,data,{'Month':month,'Report Date':safeReportDate,'Regions':scope.regions.join(', '),'Areas':scope.areas.join(', '),'SO / Employee IDs':scope.employees.join(', '),'Categories':scope.categories.join(', '),'Sub Categories':scope.subcategories.join(', '),'SKUs':scope.skus.join(', '),'Display Unit':displayUnit});
    setDownloadOpen(false);setExportOpen(false);
  };

  return <main className="secondary-page target-page mt-page">
    <section className="mt-toolbar">
      <div><div className="mt-eyebrow"><Target size={13}/> MONTHLY CONTROL</div><h2>Target &amp; Achievement</h2><p>Enter monthly carton targets directly beside the SKU register.</p></div>
      <div className="mt-toolbar-actions">
        <label>Month <input type="month" value={month} onChange={e=>{const next=e.target.value;setMonth(next);setReportReady(false);const {startDate:start,endDate:end}=getReportingCycle(next);setReportDate(currentDate()<start?start:currentDate()>end?end:currentDate())}}/></label>
        <label>Report Date <input type="date" min={cycleStart} max={cycleEnd} value={safeReportDate} onChange={e=>{setReportDate(e.target.value);setReportReady(false)}}/></label>
        <div className="mt-menu-wrap"><button className="mt-tool-btn" onClick={()=>{setDownloadOpen(v=>!v);setExportOpen(false)}}><Download size={12}/> Download</button>{downloadOpen&&<div className="mt-menu"><button onClick={exportCsv}><FileSpreadsheet size={12}/> Excel File (CSV)</button><button onClick={()=>{window.print();setDownloadOpen(false)}}><FileText size={12}/> PDF File</button></div>}</div>
        <div className="mt-menu-wrap"><button className="mt-tool-btn outline" onClick={()=>{setExportOpen(v=>!v);setDownloadOpen(false)}}>Export ▾</button>{exportOpen&&<div className="mt-menu"><button onClick={exportCsv}><FileSpreadsheet size={12}/> Download Excel File (CSV)</button></div>}</div>
        <button className="mt-add-btn" onClick={openNew}><Plus size={12}/> Add Target</button>
      </div>
    </section>
    <ExportScopeFilters rows={performance.byTarget.map(row=>{const member=teamDirectory.find(m=>String(m.employeeId)===String(row.soId));return {...row,region:member?.region||'Not assigned',area:member?.area||'Not assigned',employeeId:row.soId,category:skus.find(s=>s.code===row.skuCode)?.category||'',subcategory:skus.find(s=>s.code===row.skuCode)?.subcategory||''}}) as any[]} value={scope} onChange={next=>{setScope(next);setReportReady(false)}} onShow={showReport} loading={reportLoading} />
    {reportReady && <section className="mt-kpis">
      <article><span>MONTHLY TARGET</span><strong>{money(displayTotal('targetCartons'))} {displayLabel}</strong></article><article><span>TILL NOW SALES</span><strong>{money(displayTotal('achievedCartons'))} {displayLabel}</strong></article><article><span>BALANCE</span><strong>{money(displayTotal('balanceCartons'))} {displayLabel}</strong></article><article><span>ACHIEVEMENT</span><strong>{percent(displayTotal('targetCartons')?displayTotal('achievedCartons')/displayTotal('targetCartons'):0)}</strong></article><article><span>ADT</span><strong>{kpis.adt===null?'—':money(kpis.adt)+' '+displayLabel}</strong></article><article><span>ADS</span><strong>{kpis.ads===null?'—':money(kpis.ads)+' '+displayLabel}</strong></article><article><span>RDT</span><strong>{kpis.rdt===null?'—':money(kpis.rdt)+' '+displayLabel+'/Day'}</strong></article>
    </section>}
    {formOpen&&<section className="mt-form-panel">
      <header><strong>{editingId?'Edit SKU Target':'Add Monthly Targets'}</strong><button onClick={()=>{setFormOpen(false);setEditingId('')}} aria-label="Close"><X size={13}/></button></header>
      <div className="mt-owner-fields">
        <label>DB Point <b>*</b><input value={dbPoint} onChange={e=>setDbPoint(e.target.value)} placeholder="Enter mandatory DB Point name / code"/></label>
        <label>SO ID <small>Optional for DB Point Target</small><input value={soId} onChange={e=>setSoId(e.target.value)} placeholder="Enter SO ID if assigned"/></label>
        <label>SO Name <small>Optional for DB Point Target</small><input value={soName} onChange={e=>setSoName(e.target.value)} placeholder="Enter SO Name if assigned"/></label>
      </div>
      <div className="mt-sku-register-heading"><strong>SKU Target Register</strong><span>Enter Target Cartons in the small box beside each SKU. Blank rows are ignored.</span></div>
      <div className="mt-target-sku-list">{orderedSkus.map((sku,index)=><div className="mt-target-sku-row" key={sku.code}><span className="mt-target-serial">{index+1}</span><b className="mt-target-code">{sku.code}</b><span className="mt-target-name">{sku.name}</span><small className="mt-target-subcategory">{sku.subcategory||'—'}</small><input aria-label={'Target Cartons for '+sku.name} type="number" min="0" step="0.01" inputMode="decimal" value={quantities[sku.code]??''} onChange={e=>setQuantities(current=>({...current,[sku.code]:e.target.value}))} placeholder="Target"/><small className="mt-target-value">৳{money((Number(quantities[sku.code])||0)*Number(sku.tpRate??sku.price??sku.dpRate??0))}</small></div>)}</div>
      <footer><span>{orderedSkus.length} active SKUs · Month: {month} · {Object.values(quantities).filter(v=>v.trim()!=='').length} target quantities entered<br/><b>Grand Total: {money(orderedSkus.reduce((sum,sku)=>sum+(Number(quantities[sku.code])||0),0))} Cartons · ৳{money(orderedSkus.reduce((sum,sku)=>sum+(Number(quantities[sku.code])||0)*Number(sku.tpRate??sku.price??sku.dpRate??0),0))}</b></span><button onClick={save}><Save size={12}/> Submit Targets</button></footer>
    </section>}
    {reportReady && <section className="mt-table-panel">
      <header><div><strong>Monthly Target Register</strong><small>{rows.length} target rows · Approved IMS through {safeReportDate}</small></div><label className="mt-search"><Search size={12}/><input value={query} onChange={e=>{setQuery(e.target.value);setReportReady(false)}} placeholder="Search DB Point / SO / SKU"/></label></header>
      <div className="mt-table-wrap"><table className="mt-table"><thead><tr><th>Region</th><th>Area</th><th>DB Point</th><th>Owner Type</th><th>SO ID</th><th>SO Name</th><th>SKU Code</th><th>SKU Name</th><th>Target {displayLabel}</th><th>Till Now {displayLabel}</th><th>Ach %</th><th>Balance {displayLabel}</th><th>RDT / Day</th><th>Action</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.region||'—'}</td><td>{row.area||'—'}</td><td>{row.dbPointName||'—'}</td><td>{row.soId.startsWith('DBPOINT:')?'DB Point Target':'SO Target'}</td><td><b>{row.soId.startsWith('DBPOINT:')?'—':row.soId}</b></td><td>{row.soName.startsWith('DB Point:')?'—':row.soName}</td><td>{row.skuCode}</td><td>{row.skuName}</td><td>{money(displayQuantity(row.targetCartons,row.skuCode))}</td><td>{money(displayQuantity(row.achievedCartons,row.skuCode))}</td><td>{percent(row.achievementRate)}</td><td>{money(displayQuantity(row.balanceCartons,row.skuCode))}</td><td>{row.rdt===null?'—':money(displayQuantity(row.rdt,row.skuCode))}</td><td><div className="mt-row-actions"><button title="Edit" onClick={()=>openEdit(row)}><Pencil size={12}/></button><button title="Delete" onClick={()=>remove(row.id)}><Trash2 size={12}/></button></div></td></tr>)}</tbody></table>{rows.length===0&&<div className="mt-empty">No monthly targets found. Add targets using the SKU register above.</div>}</div>
    </section>}
    {!reportReady && <div className="mt-empty" style={{padding:"8px",fontSize:8,textAlign:"center"}}>{reportLoading ? "LOADING..." : "Select filters and click SHOW REPORT."}</div>}
    {notice&&<p className={'mt-notice '+(notice.includes('Enter')||notice.includes('Target Cartons')?'error':'')}>{notice}</p>}
    <p className="mt-note">SO targets are matched to approved IMS by SO ID + SKU. DB Point-only targets are stored separately; DB Point-level achievement requires DB Point IDs on Order/IMS entries and will be connected with the hierarchy/database phase. Data is currently saved on this device.</p>
  </main>;
}

import { exportFileName } from './domain/exportFileName';
import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useDisplayUnit, unitLabel } from './domain/displayUnit';
import { getCentralSkuMaster } from './domain/skuMaster';
import ExportScopeFilters from './ExportScopeFilters';
import ReportExportActions from './ReportExportActions';
import { emptyExportScope, exportSingleSheetXlsx, filterExportRows, type ExportScopeSelection } from './domain/exportScope';
import { supabase } from './lib/supabase';
import { BarChart3, CalendarDays, Search, RefreshCw } from 'lucide-react';

type Line = { skuCode:string; cartons:number; pieces?:number; value?:number };
type Entry = { id:string; date:string; employeeId:string; employeeName:string; order:Line[]; ims:Line[]; imsSourceEntryId?:string; imsOrderSnapshot?:Line[]; status:string; createdAt?:string };
type DetailRow = { id:string; date:string; zone:string; division:string; region:string; area:string; employee:string; employeeName:string; designation:string; employeeId:string; sku:string; skuCode:string; category:string; subcategory:string; order:number; ims:number; orderValue:number; imsValue:number; orderPieces:number; imsPieces:number };
type ReportType = 'Order & IMS'|'Non-Execution'|'SKU Performance'|'Employee Performance';
const STORAGE_KEY='sms-order-ims-entries-v1';
const TEAM_KEY='sms-team-directory-v3';
const readEntries=():Entry[]=>{try{const v=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]');return Array.isArray(v)?v:[]}catch{return []}};

export default function Reports(){
 const [displayUnit] = useDisplayUnit();
 const displayLabel = unitLabel(displayUnit);
  const [entries,setEntries]=useState<Entry[]>(readEntries);
 const [centralRecords,setCentralRecords]=useState(Boolean(supabase));
 const [loadError,setLoadError]=useState('');
 const [skuMaster,setSkuMaster]=useState(()=>getCentralSkuMaster());
 const rowQty = (row:DetailRow,field:'order'|'ims') => displayUnit==='Value' ? (field==='order'?row.orderValue:row.imsValue) : displayUnit==='Piece' ? (field==='order'?row.orderPieces:row.imsPieces) : row[field];
 const [from,setFrom]=useState(()=>new Date().toLocaleDateString('en-CA').slice(0,8)+'01');
 const [to,setTo]=useState(()=>new Date().toLocaleDateString('en-CA'));
 const [scope,setScope]=useState<ExportScopeSelection>(emptyExportScope); const [reportReady,setReportReady]=useState(false); const [reportLoading,setReportLoading]=useState(false); const showReport=()=>{setReportLoading(true);setReportReady(false);window.setTimeout(()=>{setReportReady(true);setReportLoading(false)},250)};
 const [teamDirectory,setTeamDirectory]=useState<any[]>(()=>{try{return JSON.parse(localStorage.getItem(TEAM_KEY)||'[]')}catch{return []}});
 const [reportType,setReportType]=useState<ReportType>('Order & IMS'); const [query,setQuery]=useState('');
 const refresh=async()=>{
  setSkuMaster(getCentralSkuMaster());
  if(supabase){
   setCentralRecords(true);setLoadError('');
   const [reportsResult,unitsResult,skuResult,teamResult]=await Promise.all([
    supabase.from('sales_entry_reports').select('id,so_unit_id,report_date,status,approved_at,entered_at,sales_entry_lines(sku_id,order_qty,order_value,ims_qty,ims_value)').neq('status','deleted').gte('report_date',from).lte('report_date',to).order('report_date',{ascending:false}),
    supabase.from('org_units').select('id,code,name').eq('unit_type','so').eq('is_active',true),
    supabase.from('sku_items').select('id,sku_code'),
    supabase.from('team_directory').select('employee_id,full_name,designation,zone,division,region,area,account_status').order('employee_id')
   ]);
   const failed=reportsResult.error||unitsResult.error||skuResult.error||teamResult.error;
   if(failed){setEntries([]);setTeamDirectory([]);setLoadError(failed.message||'Central Order & IMS records could not be loaded.');return;}
   const unitById=new Map((unitsResult.data||[]).map((u:any)=>[u.id,u]));
   const skuById=new Map((skuResult.data||[]).map((x:any)=>[x.id,String(x.sku_code||'')]));
   const directory=(teamResult.data||[]).map((m:any)=>({employeeId:String(m.employee_id||''),employeeName:String(m.full_name||''),name:String(m.full_name||''),designation:String(m.designation||''),zone:String(m.zone||'').trim().toUpperCase(),division:String(m.division||'').trim().toUpperCase(),region:String(m.region||'').trim().toUpperCase(),area:String(m.area||'').trim().toUpperCase(),status:String(m.account_status||'Active')}));
   setTeamDirectory(directory);
   const toLines=(lines:any[],field:'order_qty'|'ims_qty'):Line[]=>(lines||[]).flatMap(line=>{
    const skuCode=skuById.get(line.sku_id);if(!skuCode)return[];
    const qty=Math.max(0,Number(line[field])||0);if(!qty)return[];
    const ppc=Math.max(0,Number(getCentralSkuMaster().find(x=>x.code===skuCode)?.piecesPerCarton)||0);
    const cartons=ppc>0?Math.floor(qty+1e-9):qty;
    const pieces=ppc>0?Math.max(0,Math.round((qty-cartons)*ppc)):0;
    return [{skuCode,cartons,pieces,value:Number(line[field==='order_qty'?'order_value':'ims_value'])||0}];
   });
   const centralEntries:Entry[]=(reportsResult.data||[]).flatMap((report:any)=>{
    const unit:any=unitById.get(report.so_unit_id);if(!unit)return[];
    const member=directory.find((m:any)=>String(m.employeeId)===String(unit.code||''));
    return [{id:String(report.id),date:String(report.report_date),employeeId:String(member?.employeeId||unit.code||unit.id),employeeName:String(member?.employeeName||unit.name||unit.code||'Sales Officer'),order:toLines(report.sales_entry_lines||[],'order_qty'),ims:toLines(report.sales_entry_lines||[],'ims_qty'),imsSourceEntryId:String(report.id),status:String(report.status||'Saved'),createdAt:report.approved_at||report.entered_at||report.report_date}];
   });
   setEntries(centralEntries);return;
  }
  setCentralRecords(false);setLoadError('');setEntries(readEntries());
  try{setTeamDirectory(JSON.parse(localStorage.getItem(TEAM_KEY)||'[]'))}catch{setTeamDirectory([])}
 };
 useEffect(()=>{void refresh();const onRefresh=()=>{void refresh()};window.addEventListener('storage',onRefresh);window.addEventListener('focus',onRefresh);return()=>{window.removeEventListener('storage',onRefresh);window.removeEventListener('focus',onRefresh)}},[from,to]);
 const skuNames=useMemo(()=>new Map(skuMaster.map(s=>[s.code,{name:s.name,category:s.category,subcategory:s.subcategory||''}])),[skuMaster]);
 const allRows=useMemo<DetailRow[]>(()=>entries.filter(e=>e.status!=='Draft'&&e.status!=='Cancelled'&&(e.order||[]).length>0).flatMap(e=>{
  const nextDayIms=entries.find(x=>x.imsSourceEntryId===e.id&&x.status!=='Draft'&&x.status!=='Cancelled');
  const orderValueMap=new Map((e.order||[]).filter(l=>l.value!==undefined).map(l=>[l.skuCode,Number(l.value)||0]));
  const imsValueMap=new Map((nextDayIms?.ims||[]).filter(l=>l.value!==undefined).map(l=>[l.skuCode,Number(l.value)||0]));
  const orderMap=new Map((e.order||[]).map(l=>{const ppc=Number(skuMaster.find(s=>s.code===l.skuCode)?.piecesPerCarton)||0;return [l.skuCode,ppc>0?((Number(l.cartons)||0)*ppc+(Number(l.pieces)||0))/ppc:(Number(l.cartons)||0)] as const;}));
  const imsMap=new Map((nextDayIms?.ims||[]).map(l=>{const ppc=Number(skuMaster.find(s=>s.code===l.skuCode)?.piecesPerCarton)||0;return [l.skuCode,ppc>0?((Number(l.cartons)||0)*ppc+(Number(l.pieces)||0))/ppc:(Number(l.cartons)||0)] as const;}));
  const codes=[...new Set([...orderMap.keys(),...imsMap.keys()])];
  return codes.map(code=>{const sku=skuMaster.find(s=>s.code===code);const rate=Number(sku?.tpRate??sku?.price??sku?.dpRate??0)||0;const orderQty=orderMap.get(code)||0;const imsQty=imsMap.get(code)||0;const member=teamDirectory.find(m=>String(m.employeeId)===String(e.employeeId));return {id:e.id,date:e.date,zone:member?.zone||'',division:member?.division||'',region:member?.region||'Not assigned',area:member?.area||'Not assigned',employee:member?.employeeName||e.employeeName||'Unknown',employeeName:member?.employeeName||e.employeeName||'Unknown',designation:member?.designation||'SO',employeeId:e.employeeId||'',sku:skuNames.get(code)?.name||code,skuCode:code,category:skuNames.get(code)?.category||'',subcategory:skuNames.get(code)?.subcategory||'',order:orderQty,ims:imsQty,orderValue:orderValueMap.has(code)?(orderValueMap.get(code)||0):orderQty*rate,imsValue:imsValueMap.has(code)?(imsValueMap.get(code)||0):imsQty*rate,orderPieces:orderQty*(Number(sku?.piecesPerCarton)||0),imsPieces:imsQty*(Number(sku?.piecesPerCarton)||0)}});
 }),[entries,skuNames,skuMaster,teamDirectory]);
 // Central report visibility is governed by Supabase RLS; local team IDs only constrain offline records.
 const authorizedEmployeeIds=useMemo(()=>new Set(teamDirectory.map((member:any)=>String(member.employeeId||'').trim()).filter(Boolean)),[teamDirectory]);
 const dateSearchRows=useMemo(()=>allRows.filter(r=>(!supabase||centralRecords||authorizedEmployeeIds.has(String(r.employeeId||'').trim()))&&r.date>=from&&r.date<=to&&[r.employee,r.employeeId,r.sku,r.skuCode,r.area,r.region].join(' ').toLowerCase().includes(query.toLowerCase())),[allRows,from,to,query,authorizedEmployeeIds]);
 const rows=useMemo(()=>filterExportRows(dateSearchRows,scope),[dateSearchRows,scope]);
 const totals=useMemo(()=>rows.reduce((a,r)=>({order:a.order+r.order,ims:a.ims+r.ims,orderValue:a.orderValue+r.orderValue,imsValue:a.imsValue+r.imsValue}),{order:0,ims:0,orderValue:0,imsValue:0}),[rows]);
 const bounceValue=totals.orderValue-totals.imsValue;const displayedOrder=rows.reduce((n,r)=>n+rowQty(r,'order'),0);const displayedIms=rows.reduce((n,r)=>n+rowQty(r,'ims'),0);const bouncePct=displayedOrder?(displayedOrder-displayedIms)/displayedOrder*100:0;
 const reportRows=useMemo(()=>{
  if(reportType==='SKU Performance'){
   const map=new Map<string,DetailRow>();rows.forEach(r=>{const k=[r.region,r.area,r.skuCode].join('|');const x=map.get(k)||{...r,employee:'All Employees',employeeId:'',order:0,ims:0,orderValue:0,imsValue:0,orderPieces:0,imsPieces:0};x.order+=r.order;x.ims+=r.ims;x.orderValue+=r.orderValue;x.imsValue+=r.imsValue;x.orderPieces+=r.orderPieces;x.imsPieces+=r.imsPieces;map.set(k,x)});return [...map.values()].sort((a,b)=>b.ims-a.ims);
  }
  if(reportType==='Employee Performance'){
   const map=new Map<string,DetailRow>();rows.forEach(r=>{const k=r.employeeId||r.employee;const x=map.get(k)||{...r,sku:'All SKUs',skuCode:'',order:0,ims:0,orderValue:0,imsValue:0,orderPieces:0,imsPieces:0};x.order+=r.order;x.ims+=r.ims;x.orderValue+=r.orderValue;x.imsValue+=r.imsValue;x.orderPieces+=r.orderPieces;x.imsPieces+=r.imsPieces;map.set(k,x)});return [...map.values()].sort((a,b)=>b.ims-a.ims);
  }
  if(reportType==='Non-Execution')return rows.filter(r=>r.order-r.ims!==0).sort((a,b)=>(b.order-b.ims)-(a.order-a.ims));
  return rows;
 },[rows,reportType]);
 const money=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});
 const exportCsv=()=>{
  const headers=reportType==='SKU Performance'?['Region','Area','SKU Code','SKU Name','Category','Subcategory','Order '+displayLabel,'Order Value','IMS '+displayLabel,'IMS Value','Non-Execution '+displayLabel,'Non-Execution Value','Non-Execution %']:reportType==='Employee Performance'?['Region','Area','Employee Name','Employee ID','Designation','Order '+displayLabel,'Order Value','IMS '+displayLabel,'IMS Value','Non-Execution '+displayLabel,'Non-Execution Value','Non-Execution %']:['Date','Region','Area','Employee Name','Employee ID','Designation','SKU Code','SKU Name','Category','Subcategory','Order '+displayLabel,'Order Value','IMS '+displayLabel,'IMS Value','Non-Execution '+displayLabel,'Non-Execution Value','Non-Execution %'];
  const data=reportRows.map(r=>{const neValue=r.orderValue-r.imsValue;const displayedOrder=rowQty(r,'order'),displayedIms=rowQty(r,'ims');const pct=displayedOrder?(((displayedOrder-displayedIms)/displayedOrder)*100).toFixed(2)+'%':'0%';return reportType==='SKU Performance'?[r.region,r.area,r.skuCode,r.sku,r.category,r.subcategory,rowQty(r,'order'),r.orderValue,rowQty(r,'ims'),r.imsValue,rowQty(r,'order')-rowQty(r,'ims'),neValue,pct]:reportType==='Employee Performance'?[r.region,r.area,r.employee,r.employeeId,r.designation,rowQty(r,'order'),r.orderValue,rowQty(r,'ims'),r.imsValue,rowQty(r,'order')-rowQty(r,'ims'),neValue,pct]:[r.date,r.region,r.area,r.employee,r.employeeId,r.designation,r.skuCode,r.sku,r.category,r.subcategory,rowQty(r,'order'),r.orderValue,rowQty(r,'ims'),r.imsValue,rowQty(r,'order')-rowQty(r,'ims'),neValue,pct]});
  exportSingleSheetXlsx('self-monitoring-'+reportType.toLowerCase().replaceAll(' ','-')+'.xlsx','Report',headers,data,{ 'Report Type':reportType,'From Date':from,'To Date':to,'Regions':scope.regions.join(', '),'Areas':scope.areas.join(', '),'Zones':scope.zones.join(', '),'Divisions':scope.divisions.join(', '),'Employee IDs':scope.employees.join(', '),'Categories':scope.categories.join(', '),'Sub Categories':scope.subcategories.join(', '),'SKUs':scope.skus.join(', '),'Display Unit':displayUnit});
 };
 const downloadWorkbook=()=>{
  const workbook=XLSX.utils.book_new();
  const units:[string,string,(row:DetailRow,field:'order'|'ims')=>number][]=[
   ['Carton','Ctn',(row,field)=>row[field]],
   ['Pcs','Pcs',(row,field)=>field==='order'?row.orderPieces:row.imsPieces],
   ['Value','BDT',(row,field)=>field==='order'?row.orderValue:row.imsValue],
  ];
  for(const [sheetName,label,getQty] of units){
   const headers=reportType==='SKU Performance'?['Region','Area','SKU Code','SKU Name','Category','Subcategory','Order '+label,'Order Value','IMS '+label,'IMS Value','Non-Execution '+label,'Non-Execution Value','Non-Execution %']:reportType==='Employee Performance'?['Region','Area','Employee Name','Employee ID','Designation','Order '+label,'Order Value','IMS '+label,'IMS Value','Non-Execution '+label,'Non-Execution Value','Non-Execution %']:['Date','Region','Area','Employee Name','Employee ID','Designation','SKU Code','SKU Name','Category','Subcategory','Order '+label,'Order Value','IMS '+label,'IMS Value','Non-Execution '+label,'Non-Execution Value','Non-Execution %'];
   const data=reportRows.map(r=>{const order=getQty(r,'order'),ims=getQty(r,'ims'),ne=Math.max(0,order-ims),neValue=Math.max(0,r.orderValue-r.imsValue),pct=order?(ne/order*100).toFixed(2)+'%':'0%';return reportType==='SKU Performance'?[r.region,r.area,r.skuCode,r.sku,r.category,r.subcategory,order,r.orderValue,ims,r.imsValue,ne,neValue,pct]:reportType==='Employee Performance'?[r.region,r.area,r.employee,r.employeeId,r.designation,order,r.orderValue,ims,r.imsValue,ne,neValue,pct]:[r.date,r.region,r.area,r.employee,r.employeeId,r.designation,r.skuCode,r.sku,r.category,r.subcategory,order,r.orderValue,ims,r.imsValue,ne,neValue,pct];});
   const ws=XLSX.utils.aoa_to_sheet([['REPORT FILTERS','SELECTED VALUE'],['Report Type',reportType],['From Date',from],['To Date',to],['Display Unit',label],['Regions',scope.regions.join(', ')],['Areas',scope.areas.join(', ')],['Zones',scope.zones.join(', ')],['Divisions',scope.divisions.join(', ')],['Employee IDs',scope.employees.join(', ')],['Categories',scope.categories.join(', ')],['Sub Categories',scope.subcategories.join(', ')],['SKUs',scope.skus.join(', ')],[],headers,...data]);
   XLSX.utils.book_append_sheet(workbook,ws,sheetName);
  }
  XLSX.writeFile(workbook, exportFileName('self-monitoring-' + reportType.toLowerCase().replaceAll(' ','-') + '-complete.xlsx', 'Reports'));
 };
 const empty=allRows.length===0;
 return <main className="secondary-page reports-page">
  <section className="reports-titlebar"><div><div className="reports-title"><BarChart3 size={16}/><h2>Reports</h2></div><p>Review, filter and export saved Order & IMS records</p></div><div className="reports-actions"><button className="reports-refresh" onClick={refresh} title="Refresh records"><RefreshCw size={12}/></button></div></section>
  <ExportScopeFilters rows={dateSearchRows} optionRows={teamDirectory} value={scope} onChange={next=>{setScope(next);setReportReady(false)}} onShow={showReport} loading={reportLoading} summaryText={reportType + ' · ' + from + ' to ' + to}>
   <section className="reports-filters">
    <label>Report Type<select value={reportType} onChange={e=>{setReportType(e.target.value as ReportType);setReportReady(false)}}><option>Order & IMS</option><option>Non-Execution</option><option>SKU Performance</option><option>Employee Performance</option></select></label>
    <label><span><CalendarDays size={11}/> From Date</span><input type="date" value={from} onChange={e=>{setFrom(e.target.value);setReportReady(false)}}/></label>
    <label><span><CalendarDays size={11}/> To Date</span><input type="date" value={to} onChange={e=>{setTo(e.target.value);setReportReady(false)}}/></label>
    <label className="reports-search"><span><Search size={11}/> Search</span><input value={query} onChange={e=>{setQuery(e.target.value);setReportReady(false)}} placeholder="Employee Name, Employee ID or SKU"/></label>
   </section>
  </ExportScopeFilters>
  {reportReady ? <><section className="reports-kpis">
   <article><span>ORDER {displayLabel.toUpperCase()}</span><strong>{money(rows.reduce((n,r)=>n+rowQty(r,'order'),0))}</strong><small>Order Value: BDT {money(totals.orderValue)}</small></article>
   <article><span>DELIVERY {displayLabel.toUpperCase()} (IMS)</span><strong>{money(rows.reduce((n,r)=>n+rowQty(r,'ims'),0))}</strong><small>Delivery Value: BDT {money(totals.imsValue)}</small></article>
   <article className="bounce"><span>NON-EXECUTION {displayLabel.toUpperCase()}</span><strong>{money(rows.reduce((n,r)=>n+Math.max(0,rowQty(r,'order')-rowQty(r,'ims')),0))}</strong><small>Non-Execution Value: BDT {money(bounceValue)}</small></article>
   <article className="bounce"><span>NON-EXECUTION %</span><strong>{bouncePct.toFixed(1)}%</strong></article>
  </section>
  <section className="reports-table-panel"><div className="reports-table-heading"><div><h3>{reportType} Report</h3><span>{reportRows.length} records · Filtered results</span></div><div style={{display:'flex',alignItems:'center',gap:8}}><span className="reports-live">{centralRecords?'CENTRAL RECORDS':'LOCAL DEMO RECORDS'}</span><ReportExportActions onExcel={exportCsv} onDownloadExcel={downloadWorkbook} onPdf={()=>window.print()}/></div></div>
   <div className="reports-table-scroll"><table className="reports-table"><thead><tr>{reportType==='SKU Performance'?<><th>SKU Code</th><th>SKU Name</th><th>Category</th><th>Subcategory</th></>:reportType==='Employee Performance'?<><th>Employee Name (Designation)</th><th>Employee ID</th></>:<><th>Date</th><th>Region</th><th>Area</th><th>Employee Name (Designation)</th><th>Employee ID</th><th>SKU Code</th><th>SKU Name</th><th>Category</th><th>Subcategory</th></>}<th>Order {displayLabel}</th><th>Order Value</th><th>Delivery {displayLabel}</th><th>Delivery Value</th><th>Non-Execution {displayLabel}</th><th>Non-Execution Value</th><th>NE %</th></tr></thead><tbody>{reportRows.map((r,i)=>{const neValue=r.orderValue-r.imsValue;return <tr key={r.id+'-'+r.skuCode+'-'+i}>{reportType==='SKU Performance'?<><td>{r.skuCode}</td><td>{r.sku}</td><td>{r.category}</td><td>{r.subcategory}</td></>:reportType==='Employee Performance'?<><td><b>{r.employee}{r.designation?' ('+r.designation+')':''}</b></td><td>{r.employeeId}</td></>:<><td>{r.date}</td><td>{r.region}</td><td>{r.area}</td><td><b>{r.employee}{r.designation?' ('+r.designation+')':''}</b></td><td>{r.employeeId}</td><td>{r.skuCode}</td><td>{r.sku}</td><td>{r.category}</td><td>{r.subcategory}</td></>}<td className="numeric">{money(rowQty(r,'order'))}</td><td className="numeric">BDT {money(r.orderValue)}</td><td className="numeric">{money(rowQty(r,'ims'))}</td><td className="numeric">BDT {money(r.imsValue)}</td><td className="numeric ne-value">{money(Math.max(0,rowQty(r,'order')-rowQty(r,'ims')))}</td><td className="numeric ne-value">BDT {money(neValue)}</td><td className="numeric">{rowQty(r,'order')?((rowQty(r,'order')-rowQty(r,'ims'))/rowQty(r,'order')*100).toFixed(1):'0.0'}%</td></tr>})}</tbody></table>{reportRows.length===0&&<div className="reports-empty">{loadError?loadError:empty?(centralRecords?'No approved central Order & IMS records are available for this date range or within your access scope.':'No saved Demo/Offline Order & IMS records are available on this device.'):'No records found for the selected filters.'}</div>}</div>
   <footer className="reports-table-footer"><span>Showing {reportRows.length} of {rows.length} filtered records</span><span>Order − IMS = Non-Execution (Bounce)</span></footer>
  </section>
  </> : <div className="reports-empty reports-show-placeholder">{reportLoading ? "LOADING..." : "Select filters and click SHOW REPORT."}</div>}
  <p className="reports-disclaimer">{centralRecords?'Reports use saved central non-deleted Order & IMS records from the database. Records are limited by your server-side access permissions; Region and Area are resolved from the central team directory.':'Demo/Offline reports use locally saved non-draft Order & IMS records on this device.'}</p>
 </main>
}

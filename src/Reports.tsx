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
type Entry = { id:string; date:string; employeeId:string; employeeName:string; dbPointName:string; dbPointCode:string; order:Line[]; ims:Line[]; imsSourceEntryId?:string; imsOrderSnapshot?:Line[]; status:string; createdAt?:string };
type DetailRow = { id:string; date:string; zone:string; division:string; region:string; area:string; dbPoint:string; dbPointCode:string; employee:string; employeeName:string; designation:string; employeeId:string; sku:string; skuCode:string; category:string; subcategory:string; order:number; ims:number; orderValue:number; imsValue:number; orderPieces:number; imsPieces:number };
type ReportType = 'Order & IMS'|'Non-Execution'|'SKU Performance'|'Employee Performance';
type ReportView = 'Order Report (SO SKU WISE)'|'Daily IMS Report (SO SKU WISE)'|'Area-wise Order Report (SKU WISE)'|'Area-wise IMS Report (SKU WISE)'|'Distributor-wise Order Report (SKU WISE)'|'Monthly Report (AREA TOTAL SKU WISE Order VS IMS)'|'Monthly Report (REGION TOTAL SKU WISE)'|'Custom Report';
type CustomGroupBy = 'Area'|'Region'|'SO'|'Distributor'|'SKU'|'Category'|'Subcategory'|'Date';

export default function Reports(){
 const [displayUnit] = useDisplayUnit();
 const displayLabel = unitLabel(displayUnit);
  const [entries,setEntries]=useState<Entry[]>([]);
 const [centralRecords,setCentralRecords]=useState(Boolean(supabase));
 const [loadError,setLoadError]=useState('');
 const [skuMaster,setSkuMaster]=useState(()=>getCentralSkuMaster());
 const [centralSkuMetadata,setCentralSkuMetadata]=useState<any[]>([]);
 const rowQty = (row:DetailRow,field:'order'|'ims') => displayUnit==='Value' ? (field==='order'?row.orderValue:row.imsValue) : displayUnit==='Piece' ? (field==='order'?row.orderPieces:row.imsPieces) : row[field];
 const [from,setFrom]=useState('');
 const [to,setTo]=useState('');
 const [dateError,setDateError]=useState('');
 const [scope,setScope]=useState<ExportScopeSelection>(emptyExportScope); const [reportReady,setReportReady]=useState(false); const [reportLoading,setReportLoading]=useState(false); const showReport=()=>{if(!from||!to){setDateError('Select both From Date and To Date from the calendar.');return;}if(from>to){setDateError('To Date must be the same as or later than From Date.');return;}setDateError('');setReportLoading(true);setReportReady(false);window.setTimeout(()=>{setReportReady(true);setReportLoading(false)},250)};
 const [teamDirectory,setTeamDirectory]=useState<any[]>([]);
 const reportViews:ReportView[]=['Order Report (SO SKU WISE)','Daily IMS Report (SO SKU WISE)','Area-wise Order Report (SKU WISE)','Area-wise IMS Report (SKU WISE)','Distributor-wise Order Report (SKU WISE)','Monthly Report (AREA TOTAL SKU WISE Order VS IMS)','Monthly Report (REGION TOTAL SKU WISE)','Custom Report'];
 const [reportView,setReportView]=useState<ReportView>(()=>{try{const saved=localStorage.getItem('sms-active-submenu-name')||'';return reportViews.includes(saved as ReportView)?saved as ReportView:reportViews[0]}catch{return reportViews[0]}});
 const [customGroupBy,setCustomGroupBy]=useState<CustomGroupBy>('SKU');
 useEffect(()=>{const sync=(event:Event)=>{const detail=(event as CustomEvent<string>).detail||'';if(reportViews.includes(detail as ReportView)){setReportView(detail as ReportView);setReportReady(false)}};window.addEventListener('sms-active-submenu-updated',sync);return()=>window.removeEventListener('sms-active-submenu-updated',sync)},[]);
 const [reportType]=useState<ReportType>('Order & IMS'); const [query,setQuery]=useState('');
 const refresh=async()=>{
  setSkuMaster(getCentralSkuMaster());
  if(!from||!to||from>to){setEntries([]);setTeamDirectory([]);setCentralSkuMetadata([]);setLoadError('');return;}
  if(!supabase){setCentralRecords(false);setEntries([]);setTeamDirectory([]);setLoadError('Central database connection is unavailable. Local records are not used for Reports.');return;}
  setCentralRecords(true);setLoadError('');
  const [reportsResult,unitsResult,skuResult,teamResult]=await Promise.all([
   supabase.from('sales_entry_reports').select('id,so_unit_id,db_point_unit_id,report_date,status,approved_at,entered_at,sales_entry_lines(sku_id,order_qty,order_value,ims_qty,ims_value)').eq('status','approved').gte('report_date',from).lte('report_date',to).order('report_date',{ascending:false}),
   supabase.from('org_units').select('id,code,name,unit_type').eq('is_active',true),
   supabase.from('sku_items').select('id,sku_code,sku_name,category,sub_category'),
   supabase.from('team_directory').select('employee_id,full_name,designation,zone,division,region,area,db_point,account_status').order('employee_id')
  ]);
  const failed=reportsResult.error||unitsResult.error||skuResult.error||teamResult.error;
  if(failed){setEntries([]);setTeamDirectory([]);setLoadError(failed.message||'Central approved Order & IMS records could not be loaded.');return;}
  const unitById=new Map((unitsResult.data||[]).map((u:any)=>[u.id,u]));
  const skuById=new Map((skuResult.data||[]).map((x:any)=>[x.id,String(x.sku_code||'')]));
  const directory=(teamResult.data||[]).map((m:any)=>({employeeId:String(m.employee_id||''),employeeName:String(m.full_name||''),name:String(m.full_name||''),designation:String(m.designation||''),zone:String(m.zone||'').trim().toUpperCase(),division:String(m.division||'').trim().toUpperCase(),region:String(m.region||'').trim().toUpperCase(),area:String(m.area||'').trim().toUpperCase(),dbPoint:String(m.db_point||'').trim().toUpperCase(),status:String(m.account_status||'Active')}));
  setTeamDirectory(directory);
  setCentralSkuMetadata(skuResult.data||[]);
  const toLines=(lines:any[],field:'order_qty'|'ims_qty'):Line[] => (lines||[]).flatMap(line=>{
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
   const db:any=unitById.get(report.db_point_unit_id);
   return [{id:String(report.id),date:String(report.report_date),employeeId:String(member?.employeeId||unit.code||unit.id),employeeName:String(member?.employeeName||unit.name||unit.code||'Sales Officer'),dbPointName:String(db?.name||member?.dbPoint||'Not assigned'),dbPointCode:String(db?.code||''),order:toLines(report.sales_entry_lines||[],'order_qty'),ims:toLines(report.sales_entry_lines||[],'ims_qty'),imsSourceEntryId:String(report.id),status:String(report.status||'approved'),createdAt:report.approved_at||report.entered_at||report.report_date}];
  });
  setEntries(centralEntries);
 };
 useEffect(()=>{void refresh();const onRefresh=()=>{void refresh()};window.addEventListener('storage',onRefresh);window.addEventListener('focus',onRefresh);return()=>{window.removeEventListener('storage',onRefresh);window.removeEventListener('focus',onRefresh)}},[from,to]);
 const skuNames=useMemo(()=>new Map(centralSkuMetadata.map(s=>[String(s.sku_code||''),{name:String(s.sku_name||s.sku_code||''),category:String(s.category||''),subcategory:String(s.sub_category||'')} ])),[centralSkuMetadata]);
 const allRows=useMemo<DetailRow[]>(()=>entries.filter(e=>e.status==='approved'&&((e.order||[]).length>0||(e.ims||[]).length>0)).flatMap(e=>{
  const nextDayIms=entries.find(x=>x.imsSourceEntryId===e.id&&x.status!=='Draft'&&x.status!=='Cancelled');
  const orderValueMap=new Map((e.order||[]).filter(l=>l.value!==undefined).map(l=>[l.skuCode,Number(l.value)||0]));
  const imsValueMap=new Map((nextDayIms?.ims||[]).filter(l=>l.value!==undefined).map(l=>[l.skuCode,Number(l.value)||0]));
  const orderMap=new Map((e.order||[]).map(l=>{const ppc=Number(skuMaster.find(s=>s.code===l.skuCode)?.piecesPerCarton)||0;return [l.skuCode,ppc>0?((Number(l.cartons)||0)*ppc+(Number(l.pieces)||0))/ppc:(Number(l.cartons)||0)] as const;}));
  const imsMap=new Map((nextDayIms?.ims||[]).map(l=>{const ppc=Number(skuMaster.find(s=>s.code===l.skuCode)?.piecesPerCarton)||0;return [l.skuCode,ppc>0?((Number(l.cartons)||0)*ppc+(Number(l.pieces)||0))/ppc:(Number(l.cartons)||0)] as const;}));
  const codes=[...new Set([...orderMap.keys(),...imsMap.keys()])];
  return codes.map(code=>{const sku=skuMaster.find(s=>s.code===code);const rate=Number(sku?.tpRate??sku?.price??sku?.dpRate??0)||0;const orderQty=orderMap.get(code)||0;const imsQty=imsMap.get(code)||0;const member=teamDirectory.find(m=>String(m.employeeId)===String(e.employeeId));return {id:e.id,date:e.date,zone:member?.zone||'',division:member?.division||'',region:member?.region||'Not assigned',area:member?.area||'Not assigned',dbPoint:e.dbPointName||member?.dbPoint||'Not assigned',dbPointCode:e.dbPointCode||'',employee:member?.employeeName||e.employeeName||'Unknown',employeeName:member?.employeeName||e.employeeName||'Unknown',designation:member?.designation||'SO',employeeId:e.employeeId||'',sku:skuNames.get(code)?.name||code,skuCode:code,category:skuNames.get(code)?.category||'',subcategory:skuNames.get(code)?.subcategory||'',order:orderQty,ims:imsQty,orderValue:orderValueMap.has(code)?(orderValueMap.get(code)||0):orderQty*rate,imsValue:imsValueMap.has(code)?(imsValueMap.get(code)||0):imsQty*rate,orderPieces:orderQty*(Number(sku?.piecesPerCarton)||0),imsPieces:imsQty*(Number(sku?.piecesPerCarton)||0)}});
 }),[entries,skuNames,skuMaster,teamDirectory]);
 const dateSearchRows=useMemo(()=>allRows.filter(r=>r.date>=from&&r.date<=to&&[r.employee,r.employeeId,r.sku,r.skuCode,r.area,r.region,r.dbPoint].join(' ').toLowerCase().includes(query.toLowerCase())),[allRows,from,to,query]);
 const rows=useMemo(()=>filterExportRows(dateSearchRows,scope),[dateSearchRows,scope]);
 const totals=useMemo(()=>rows.reduce((a,r)=>({order:a.order+r.order,ims:a.ims+r.ims,orderValue:a.orderValue+r.orderValue,imsValue:a.imsValue+r.imsValue}),{order:0,ims:0,orderValue:0,imsValue:0}),[rows]);
 const bounceValue=totals.orderValue-totals.imsValue;const displayedOrder=rows.reduce((n,r)=>n+rowQty(r,'order'),0);const displayedIms=rows.reduce((n,r)=>n+rowQty(r,'ims'),0);const bouncePct=displayedOrder?(displayedOrder-displayedIms)/displayedOrder*100:0;
 const reportRows=useMemo(()=>{
  const aggregate=(keyOf:(r:DetailRow)=>string,makeLabel:(r:DetailRow)=>Partial<DetailRow>)=>{
   const map=new Map<string,DetailRow>();
   rows.forEach(r=>{const key=keyOf(r);const current=map.get(key)||{...r,...makeLabel(r),order:0,ims:0,orderValue:0,imsValue:0,orderPieces:0,imsPieces:0};current.order+=r.order;current.ims+=r.ims;current.orderValue+=r.orderValue;current.imsValue+=r.imsValue;current.orderPieces+=r.orderPieces;current.imsPieces+=r.imsPieces;map.set(key,current)});
   return [...map.values()];
  };
  if(reportView==='Area-wise Order Report (SKU WISE)'||reportView==='Area-wise IMS Report (SKU WISE)')return aggregate(r=>[r.region,r.area,r.skuCode].join('|'),()=>({date:'Selected Period',dbPoint:'All DB Points',employee:'All SOs',employeeName:'All SOs',designation:'',employeeId:''}));
  if(reportView==='Distributor-wise Order Report (SKU WISE)')return aggregate(r=>[r.dbPointCode||r.dbPoint,r.skuCode].join('|'),r=>({date:'Selected Period',area:r.area,employee:r.dbPoint,employeeName:r.dbPoint,designation:'DB Point',employeeId:r.dbPointCode}));
  if(reportView==='Monthly Report (AREA TOTAL SKU WISE Order VS IMS)')return aggregate(r=>[r.date.slice(0,7),r.region,r.area,r.skuCode].join('|'),r=>({date:r.date.slice(0,7),dbPoint:'All DB Points',employee:'Area Total',employeeName:'Area Total',designation:'',employeeId:''}));
  if(reportView==='Monthly Report (REGION TOTAL SKU WISE)')return aggregate(r=>[r.date.slice(0,7),r.region,r.skuCode].join('|'),r=>({date:r.date.slice(0,7),area:'All Areas',dbPoint:'All DB Points',employee:'Region Total',employeeName:'Region Total',designation:'',employeeId:''}));
  if(reportView==='Custom Report'){
   const field=(r:DetailRow)=>customGroupBy==='Area'?r.area:customGroupBy==='Region'?r.region:customGroupBy==='SO'?r.employee+'|'+r.employeeId:customGroupBy==='Distributor'?r.dbPoint:customGroupBy==='SKU'?r.skuCode:customGroupBy==='Category'?r.category:customGroupBy==='Subcategory'?r.subcategory:r.date;
   return aggregate(r=>field(r),r=>({date:customGroupBy==='Date'?r.date:'All Dates',area:customGroupBy==='Area'?r.area:'',dbPoint:customGroupBy==='Distributor'?r.dbPoint:'',employee:customGroupBy==='SO'?r.employee:'All Records',employeeName:customGroupBy==='SO'?r.employee:'All Records',employeeId:customGroupBy==='SO'?r.employeeId:'',sku:customGroupBy==='SKU'?r.sku:'All SKUs',skuCode:customGroupBy==='SKU'?r.skuCode:'',category:customGroupBy==='Category'?r.category:'',subcategory:customGroupBy==='Subcategory'?r.subcategory:''}));
  }
  return rows;
 },[rows,reportView,customGroupBy]);
 const reportTitle=reportView;
 const orderOnly=reportView==='Order Report (SO SKU WISE)'||reportView==='Area-wise Order Report (SKU WISE)'||reportView==='Distributor-wise Order Report (SKU WISE)';
 const imsOnly=reportView==='Daily IMS Report (SO SKU WISE)'||reportView==='Area-wise IMS Report (SKU WISE)';
 const money=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});
 const exportCsv=()=>{
  const headers=reportType==='SKU Performance'?['Region','Area','SKU Code','SKU Name','Category','Subcategory','Order '+displayLabel,'Order Value','IMS '+displayLabel,'IMS Value','Non-Execution '+displayLabel,'Non-Execution Value','Non-Execution %']:reportType==='Employee Performance'?['Region','Area','Employee Name','Employee ID','Designation','Order '+displayLabel,'Order Value','IMS '+displayLabel,'IMS Value','Non-Execution '+displayLabel,'Non-Execution Value','Non-Execution %']:['Date','Region','Area','Distributor / DB Point','Employee Name','Employee ID','Designation','SKU Code','SKU Name','Category','Subcategory','Order '+displayLabel,'Order Value','IMS '+displayLabel,'IMS Value','Non-Execution '+displayLabel,'Non-Execution Value','Non-Execution %'];
  const data=reportRows.map(r=>{const neValue=r.orderValue-r.imsValue;const displayedOrder=rowQty(r,'order'),displayedIms=rowQty(r,'ims');const pct=displayedOrder?(((displayedOrder-displayedIms)/displayedOrder)*100).toFixed(2)+'%':'0%';return reportType==='SKU Performance'?[r.region,r.area,r.skuCode,r.sku,r.category,r.subcategory,rowQty(r,'order'),r.orderValue,rowQty(r,'ims'),r.imsValue,rowQty(r,'order')-rowQty(r,'ims'),neValue,pct]:reportType==='Employee Performance'?[r.region,r.area,r.employee,r.employeeId,r.designation,rowQty(r,'order'),r.orderValue,rowQty(r,'ims'),r.imsValue,rowQty(r,'order')-rowQty(r,'ims'),neValue,pct]:[r.date,r.region,r.area,r.dbPoint,r.employee,r.employeeId,r.designation,r.skuCode,r.sku,r.category,r.subcategory,rowQty(r,'order'),r.orderValue,rowQty(r,'ims'),r.imsValue,rowQty(r,'order')-rowQty(r,'ims'),neValue,pct]});
  exportSingleSheetXlsx('self-monitoring-'+reportView.toLowerCase().replaceAll(' ','-').replaceAll('(','').replaceAll(')','')+'.xlsx','Report',headers,data,{ 'Report Type':reportView,'From Date':from,'To Date':to,'Regions':scope.regions.join(', '),'Areas':scope.areas.join(', '),'Zones':scope.zones.join(', '),'Divisions':scope.divisions.join(', '),'Employee IDs':scope.employees.join(', '),'Categories':scope.categories.join(', '),'Sub Categories':scope.subcategories.join(', '),'SKUs':scope.skus.join(', '),'Display Unit':displayUnit});
 };
 const downloadWorkbook=()=>{
  const workbook=XLSX.utils.book_new();
  const units:[string,string,(row:DetailRow,field:'order'|'ims')=>number][]=[
   ['Carton','Ctn',(row,field)=>row[field]],
   ['Pcs','Pcs',(row,field)=>field==='order'?row.orderPieces:row.imsPieces],
   ['Value','BDT',(row,field)=>field==='order'?row.orderValue:row.imsValue],
  ];
  for(const [sheetName,label,getQty] of units){
   const headers=reportType==='SKU Performance'?['Region','Area','SKU Code','SKU Name','Category','Subcategory','Order '+label,'Order Value','IMS '+label,'IMS Value','Non-Execution '+label,'Non-Execution Value','Non-Execution %']:reportType==='Employee Performance'?['Region','Area','Employee Name','Employee ID','Designation','Order '+label,'Order Value','IMS '+label,'IMS Value','Non-Execution '+label,'Non-Execution Value','Non-Execution %']:['Date','Region','Area','Distributor / DB Point','Employee Name','Employee ID','Designation','SKU Code','SKU Name','Category','Subcategory','Order '+label,'Order Value','IMS '+label,'IMS Value','Non-Execution '+label,'Non-Execution Value','Non-Execution %'];
   const data=reportRows.map(r=>{const order=getQty(r,'order'),ims=getQty(r,'ims'),ne=Math.max(0,order-ims),neValue=Math.max(0,r.orderValue-r.imsValue),pct=order?(ne/order*100).toFixed(2)+'%':'0%';return reportType==='SKU Performance'?[r.region,r.area,r.skuCode,r.sku,r.category,r.subcategory,order,r.orderValue,ims,r.imsValue,ne,neValue,pct]:reportType==='Employee Performance'?[r.region,r.area,r.employee,r.employeeId,r.designation,order,r.orderValue,ims,r.imsValue,ne,neValue,pct]:[r.date,r.region,r.area,r.dbPoint,r.employee,r.employeeId,r.designation,r.skuCode,r.sku,r.category,r.subcategory,order,r.orderValue,ims,r.imsValue,ne,neValue,pct];});
   const ws=XLSX.utils.aoa_to_sheet([['REPORT FILTERS','SELECTED VALUE'],['Report Type',reportView],['From Date',from],['To Date',to],['Display Unit',label],['Regions',scope.regions.join(', ')],['Areas',scope.areas.join(', ')],['Zones',scope.zones.join(', ')],['Divisions',scope.divisions.join(', ')],['Employee IDs',scope.employees.join(', ')],['Categories',scope.categories.join(', ')],['Sub Categories',scope.subcategories.join(', ')],['SKUs',scope.skus.join(', ')],[],headers,...data]);
   XLSX.utils.book_append_sheet(workbook,ws,sheetName);
  }
  XLSX.writeFile(workbook, exportFileName('self-monitoring-' + reportView.toLowerCase().replaceAll(' ','-').replaceAll('(','').replaceAll(')','') + '-complete.xlsx', 'Reports'));
 };
 const empty=allRows.length===0;
 return <main className="secondary-page reports-page">
  <section className="reports-titlebar"><div><div className="reports-title"><BarChart3 size={16}/><h2>Reports</h2></div><p>Review, filter and export saved Order & IMS records</p></div><div className="reports-actions"><button className="reports-refresh" onClick={refresh} title="Refresh records"><RefreshCw size={12}/></button></div></section>
  <ExportScopeFilters rows={dateSearchRows} optionRows={teamDirectory} value={scope} onChange={next=>{setScope(next);setReportReady(false)}} onShow={showReport} loading={reportLoading} summaryText={reportView + ' · ' + from + ' to ' + to}>
   <section className="reports-filters">
    {reportView==='Custom Report'&&<label>Group Results By<select value={customGroupBy} onChange={e=>{setCustomGroupBy(e.target.value as CustomGroupBy);setReportReady(false)}}>{['Area','Region','SO','Distributor','SKU','Category','Subcategory','Date'].map(value=><option key={value}>{value}</option>)}</select></label>}
    <label className="date-range-field"><span><CalendarDays size={11}/> From Date</span><input type="date" value={from} max={to||undefined} aria-label="Select From Date" onChange={e=>{setFrom(e.target.value);setDateError('');setReportReady(false)}}/></label>
    <label className="date-range-field"><span><CalendarDays size={11}/> To Date</span><input type="date" value={to} min={from||undefined} aria-label="Select To Date" onChange={e=>{setTo(e.target.value);setDateError('');setReportReady(false)}}/></label>
    <label className="reports-search"><span><Search size={11}/> Search</span><input value={query} onChange={e=>{setQuery(e.target.value);setReportReady(false)}} placeholder="SO, Area, Distributor, SKU or Code"/></label>
   </section>
   {dateError&&<p className="reports-date-error" role="alert">{dateError}</p>}
  </ExportScopeFilters>
  {reportReady ? <><section className="reports-kpis">
   <article><span>ORDER {displayLabel.toUpperCase()}</span><strong>{money(rows.reduce((n,r)=>n+rowQty(r,'order'),0))}</strong><small>Order Value: BDT {money(totals.orderValue)}</small></article>
   <article><span>DELIVERY {displayLabel.toUpperCase()} (IMS)</span><strong>{money(rows.reduce((n,r)=>n+rowQty(r,'ims'),0))}</strong><small>Delivery Value: BDT {money(totals.imsValue)}</small></article>
   <article className="bounce"><span>NON-EXECUTION {displayLabel.toUpperCase()}</span><strong>{money(rows.reduce((n,r)=>n+Math.max(0,rowQty(r,'order')-rowQty(r,'ims')),0))}</strong><small>Non-Execution Value: BDT {money(bounceValue)}</small></article>
   <article className="bounce"><span>NON-EXECUTION %</span><strong>{bouncePct.toFixed(1)}%</strong></article>
  </section>
  <section className="reports-table-panel"><div className="reports-table-heading"><div><h3>{reportTitle}</h3><span>{reportRows.length} records · Filtered results</span></div><div style={{display:'flex',alignItems:'center',gap:8}}><span className="reports-live">{centralRecords?'CENTRAL APPROVED RECORDS':'CENTRAL DATABASE UNAVAILABLE'}</span><ReportExportActions onExcel={exportCsv} onDownloadExcel={downloadWorkbook} onPdf={()=>window.print()}/></div></div>
   <div className="reports-table-scroll"><table className="reports-table"><thead><tr>{reportType==='SKU Performance'?<><th>SKU Code</th><th>SKU Name</th><th>Category</th><th>Subcategory</th></>:reportType==='Employee Performance'?<><th>Employee Name (Designation)</th><th>Employee ID</th></>:<><th>{reportView.startsWith('Monthly Report')?'Month':'Date'}</th><th>Region</th><th>Area</th><th>Distributor / DB Point</th><th>SO Name</th><th>SO ID</th><th>SKU Code</th><th>SKU Name</th><th>Category</th><th>Subcategory</th></>}{!imsOnly&&<><th>Order {displayLabel}</th><th>Order Value</th></>}{!orderOnly&&<><th>IMS {displayLabel}</th><th>IMS Value</th></>}{!imsOnly&&!orderOnly&&<><th>Non-Execution {displayLabel}</th><th>Non-Execution Value</th><th>NE %</th></>}</tr></thead><tbody>{reportRows.map((r,i)=>{const neValue=r.orderValue-r.imsValue;return <tr key={r.id+'-'+r.skuCode+'-'+i}>{reportType==='SKU Performance'?<><td>{r.skuCode}</td><td>{r.sku}</td><td>{r.category}</td><td>{r.subcategory}</td></>:reportType==='Employee Performance'?<><td><b>{r.employee}{r.designation?' ('+r.designation+')':''}</b></td><td>{r.employeeId}</td></>:<><td>{r.date}</td><td>{r.region}</td><td>{r.area}</td><td>{r.dbPoint||'—'}</td><td><b>{r.employee}{r.designation?' ('+r.designation+')':''}</b></td><td>{r.employeeId}</td><td>{r.skuCode}</td><td>{r.sku}</td><td>{r.category}</td><td>{r.subcategory}</td></>}{!imsOnly&&<><td className="numeric">{money(rowQty(r,'order'))}</td><td className="numeric">BDT {money(r.orderValue)}</td></>}{!orderOnly&&<><td className="numeric">{money(rowQty(r,'ims'))}</td><td className="numeric">BDT {money(r.imsValue)}</td></>}{!imsOnly&&!orderOnly&&<><td className="numeric ne-value">{money(Math.max(0,rowQty(r,'order')-rowQty(r,'ims')))}</td><td className="numeric ne-value">BDT {money(neValue)}</td><td className="numeric">{rowQty(r,'order')?((rowQty(r,'order')-rowQty(r,'ims'))/rowQty(r,'order')*100).toFixed(1):'0.0'}%</td></>}</tr>})}</tbody></table>{reportRows.length===0&&<div className="reports-empty">{loadError?loadError:empty?(centralRecords?'No approved central Order & IMS records are available for this date range or within your access scope.':'No saved Demo/Offline Order & IMS records are available on this device.'):'No records found for the selected filters.'}</div>}</div>
   <footer className="reports-table-footer"><span>Showing {reportRows.length} of {rows.length} filtered records</span><span>Order − IMS = Non-Execution (Bounce)</span></footer>
  </section>
  </> : <div className="reports-empty reports-show-placeholder">{reportLoading ? "LOADING..." : "Select filters and click SHOW REPORT."}</div>}
  <p className="reports-disclaimer">{centralRecords?'Reports use centrally approved Order & IMS records only. Pending, returned, rolled-back and cancelled entries are excluded. Records are limited by your server-side access permissions; Region, Area and DB Point are resolved from central organization records.':'Local data is disabled. Connect to Central Database to view Reports.'}</p>
 </main>
}

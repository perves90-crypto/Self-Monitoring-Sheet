import { useMemo, useState } from 'react';
import { BarChart3, CalendarDays, Download, FileDown, FileSpreadsheet, FileText, Search, ChevronDown } from 'lucide-react';

type Row = { date:string; region:string; area:string; employee:string; employeeId:string; sku:string; order:number; ims:number };
const demoRows:Row[] = [
 {date:'2026-12-01',region:'Jashore',area:'Jashore Sadar',employee:'Atikul Alam Rahat',employeeId:'5206',sku:'Noodles 30gm',order:42,ims:38},
 {date:'2026-12-01',region:'Jashore',area:'Jashore Sadar',employee:'Atikul Alam Rahat',employeeId:'5206',sku:'Chanachur 150gm',order:30,ims:28},
 {date:'2026-12-02',region:'Jashore',area:'Gangni',employee:'Shagor Ahmed',employeeId:'5207',sku:'Noodles 30gm',order:35,ims:32},
 {date:'2026-12-02',region:'Jashore',area:'Gangni',employee:'Shagor Ahmed',employeeId:'5207',sku:'Biscuit 200gm',order:24,ims:20},
 {date:'2026-12-03',region:'Jhenaidah',area:'Jhenaidah Sadar',employee:'Chonchol Islam',employeeId:'5208',sku:'Noodles 30gm',order:40,ims:35},
 {date:'2026-12-04',region:'Kushtia',area:'Kushtia Sadar',employee:'Rahim Uddin',employeeId:'4102',sku:'Cake 100gm',order:18,ims:16},
 {date:'2026-12-05',region:'Narail',area:'Narail Sadar',employee:'Atikul Alam Rahat',employeeId:'5206',sku:'Chips 20gm',order:26,ims:21},
 {date:'2026-12-06',region:'Jashore',area:'Jashore Sadar',employee:'Atikul Alam Rahat',employeeId:'5206',sku:'Noodles 30gm',order:48,ims:45},
 {date:'2026-12-07',region:'Jhenaidah',area:'Kaliganj',employee:'Shagor Ahmed',employeeId:'5207',sku:'Chanachur 150gm',order:32,ims:29},
 {date:'2026-12-08',region:'Kushtia',area:'Kushtia Sadar',employee:'Rahim Uddin',employeeId:'4102',sku:'Biscuit 200gm',order:21,ims:18}
];
type Menu = 'download'|'export'|null;
export default function Reports(){
 const [from,setFrom]=useState('2026-12-01'); const [to,setTo]=useState('2026-12-31');
 const [region,setRegion]=useState('All Regions'); const [area,setArea]=useState('All Areas');
 const [reportType,setReportType]=useState('Order & IMS'); const [query,setQuery]=useState('');
 const [menu,setMenu]=useState<Menu>(null);
 const rows=useMemo(()=>demoRows.filter(r=>r.date>=from&&r.date<=to&&(region==='All Regions'||r.region===region)&&(area==='All Areas'||r.area===area)&&[r.employee,r.employeeId,r.sku,r.area].join(' ').toLowerCase().includes(query.toLowerCase())),[from,to,region,area,query]);
 const totals=useMemo(()=>rows.reduce((a,r)=>({order:a.order+r.order,ims:a.ims+r.ims}),{order:0,ims:0}),[rows]);
 const bounce=totals.order-totals.ims; const bouncePct=totals.order?bounce/totals.order*100:0;
 const money=(n:number)=>n.toLocaleString('en-US');
 const exportCsv=()=>{const data=[['Date','Region','Area','Employee','Employee ID','SKU','Order Carton','IMS Carton','Non-Execution Carton','Non-Execution %'],...rows.map(r=>[r.date,r.region,r.area,r.employee,r.employeeId,r.sku,r.order,r.ims,r.order-r.ims,r.order?((r.order-r.ims)/r.order*100).toFixed(2)+'%':'0%'])];const csv=data.map(line=>line.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='self-monitoring-report.csv';a.click();URL.revokeObjectURL(url);setMenu(null)};
 const pdf=()=>{setMenu(null);window.print()};
 const reportRows=reportType==='Non-Execution'?rows:rows;
 return <main className="secondary-page reports-page">
  <section className="reports-titlebar"><div><div className="reports-title"><BarChart3 size={16}/><h2>Reports</h2></div><p>Review, filter and export sales execution reports</p></div><div className="reports-actions">
   <div className="reports-action-wrap"><button className="reports-download" onClick={()=>setMenu(menu==='download'?null:'download')}><Download size={12}/> Download <ChevronDown size={11}/></button>{menu==='download'&&<div className="reports-menu"><button onClick={exportCsv}><FileSpreadsheet size={12}/> Excel File (.csv)</button><button onClick={pdf}><FileText size={12}/> PDF File</button></div>}</div>
   <div className="reports-action-wrap"><button className="reports-export" onClick={()=>setMenu(menu==='export'?null:'export')}><FileDown size={12}/> Export <ChevronDown size={11}/></button>{menu==='export'&&<div className="reports-menu"><button onClick={exportCsv}><FileSpreadsheet size={12}/> Download Excel File (.csv)</button></div>}</div>
  </div></section>
  <section className="reports-filters">
   <label>Report Type<select value={reportType} onChange={e=>setReportType(e.target.value)}><option>Order & IMS</option><option>Non-Execution</option><option>SKU Performance</option><option>Employee Performance</option></select></label>
   <label><span><CalendarDays size={11}/> From Date</span><input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
   <label><span><CalendarDays size={11}/> To Date</span><input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
   <label>Region<select value={region} onChange={e=>{setRegion(e.target.value);setArea('All Areas')}}><option>All Regions</option>{['Jashore','Jhenaidah','Kushtia','Narail'].map(x=><option key={x}>{x}</option>)}</select></label>
   <label>Area<select value={area} onChange={e=>setArea(e.target.value)}><option>All Areas</option>{[...new Set(demoRows.filter(r=>region==='All Regions'||r.region===region).map(r=>r.area))].map(x=><option key={x}>{x}</option>)}</select></label>
   <label className="reports-search"><span><Search size={11}/> Search</span><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Employee, ID or SKU"/></label>
  </section>
  <section className="reports-kpis">
   <article><span>ORDER CARTON</span><strong>{money(totals.order)}</strong></article>
   <article><span>IMS CARTON</span><strong>{money(totals.ims)}</strong></article>
   <article className="bounce"><span>NON-EXECUTION</span><strong>{money(bounce)}</strong></article>
   <article className="bounce"><span>NON-EXECUTION %</span><strong>{bouncePct.toFixed(1)}%</strong></article>
  </section>
  <section className="reports-table-panel"><div className="reports-table-heading"><div><h3>{reportType} Report</h3><span>{rows.length} records · Filtered results</span></div><span className="reports-sample">SAMPLE DATA</span></div>
   <div className="reports-table-scroll"><table className="reports-table"><thead><tr><th>Date</th><th>Employee / ID</th><th>Region / Area</th><th>SKU</th><th>Order</th><th>IMS</th><th>Non-Execution</th><th>NE %</th></tr></thead><tbody>{reportRows.map((r,i)=>{const ne=r.order-r.ims;return <tr key={i}><td>{r.date}</td><td><b>{r.employee}</b><small>{r.employeeId}</small></td><td>{r.region}<small>{r.area}</small></td><td>{r.sku}</td><td className="numeric">{money(r.order)}</td><td className="numeric">{money(r.ims)}</td><td className="numeric ne-value">{money(ne)}</td><td className="numeric">{r.order?(ne/r.order*100).toFixed(1):'0.0'}%</td></tr>})}</tbody></table>{rows.length===0&&<div className="reports-empty">No records found for the selected filters.</div>}</div>
   <footer className="reports-table-footer"><span>Showing {rows.length} of {demoRows.length} sample records</span><span>Order − IMS = Non-Execution (Bounce)</span></footer>
  </section>
  <p className="reports-disclaimer">Illustrative sample data only. Live reports will use approved records and the user's authorized reporting scope.</p>
 </main>
}

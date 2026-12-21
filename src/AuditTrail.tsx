import { useMemo, useState } from 'react';
import { FileSearch, Filter, LockKeyhole, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import ExportScopeFilters from './ExportScopeFilters';
import ReportExportActions from './ReportExportActions';
import { emptyExportScope, exportSingleSheetXlsx, filterExportRows, type ExportScopeSelection } from './domain/exportScope';

type AuditEvent = {
  id: string; time: string; user: string; role: string; action: string;
  module: string; scope: string; record: string; before: string; after: string;
  detail: string; status: 'Locked' | 'System'; deviceId?: string; imei?: string; phoneModel?: string;
};

const demoEvents: AuditEvent[] = [
  { id:'AUD-000125', time:'2026-12-18 17:42:16', user:'Atikul Alam Rahat', role:'SO · 5206', action:'Edit', module:'Order Entry', scope:'Jashore · Jashore Sadar', record:'ORD-20261218-5206', before:'150 Carton', after:'135 Carton', detail:'Noodles 30gm · Quantity changed by -15 Carton', status:'Locked' },
  { id:'AUD-000124', time:'2026-12-18 16:58:02', user:'Rahim Uddin', role:'ASM · 4102', action:'Approve', module:'Order Entry', scope:'Jashore · Jashore Sadar', record:'ORD-20261218-5206', before:'Pending ASM', after:'Approved by ASM', detail:'Order approval action', status:'Locked' },
  { id:'AUD-000123', time:'2026-12-18 16:31:45', user:'Atikul Alam Rahat', role:'SO · 5206', action:'Submit', module:'Order Entry', scope:'Jashore · Jashore Sadar', record:'ORD-20261218-5206', before:'Draft', after:'Pending ASM', detail:'Order submitted · 12 SKU lines · 150 Carton', status:'Locked' },
  { id:'AUD-000122', time:'2026-12-18 15:12:08', user:'Karim Hasan', role:'RSM · 3101', action:'Export', module:'Reports', scope:'Jashore Region', record:'EXP-20261218-004', before:'—', after:'Excel File', detail:'Date range: 01–18 Dec 2026 · Region: Jashore', status:'Locked' },
  { id:'AUD-000121', time:'2026-12-18 14:03:51', user:'Nusrat Jahan', role:'Zone Manager · 2101', action:'Update', module:'Target & Achievement', scope:'Khulna Zone', record:'TGT-2026-12-5206', before:'1,200 Carton', after:'1,250 Carton', detail:'Monthly target increased by 50 Carton', status:'Locked' },
  { id:'AUD-000120', time:'2026-12-18 12:45:20', user:'System', role:'System', action:'Login', module:'Authentication', scope:'Account: 5206', record:'SESSION-8F31', before:'Signed out', after:'Signed in', detail:'Successful account login', status:'System' },
  { id:'AUD-000119', time:'2026-12-18 11:22:09', user:'Rahim Uddin', role:'ASM · 4102', action:'Rollback', module:'Order Entry', scope:'Jashore · Jashore Sadar', record:'ORD-20261217-5206', before:'120 Carton', after:'130 Carton', detail:'Correction restored previous approved quantity · linked audit AUD-000116', status:'Locked' },
  { id:'AUD-000118', time:'2026-12-18 10:15:33', user:'Atikul Alam Rahat', role:'SO · 5206', action:'Password Change', module:'Account Security', scope:'Account: 5206', record:'SEC-5206-018', before:'Password value hidden', after:'Password value hidden', detail:'Password change event recorded; credentials are never stored in audit logs', status:'Locked' },
  { id:'AUD-000117', time:'2026-12-18 09:02:11', user:'Atikul Alam Rahat', role:'SO · 5206', action:'Device Registered', module:'Device Management', scope:'Account: 5206 · Jashore Region', record:'DEV-5206-001', before:'No device linked', after:'Device linked · Pending approval', detail:'Android device registration submitted · Android ID: demo-aid-7F3A · IMEI: Not available to ordinary app · Samsung SM-A057F', status:'Locked', deviceId:'demo-aid-7F3A', imei:'Unavailable (Android permission restricted)', phoneModel:'Samsung SM-A057F' }
];

const actions = ['All Actions','Login','Submit','Approve','Edit','Delete','Update','Export','Download','Password Change','Rollback','Device Registered','Device Approved','Device Rejected','Device Unlinked'];
const modules = ['All Modules','Authentication','Order Entry','Reports','Target & Achievement','Account Security','SKU & Stock','Settings','Device Management'];

export default function AuditTrail() {
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('All Actions');
  const [module, setModule] = useState('All Modules');
  const [selected, setSelected] = useState<AuditEvent | null>(demoEvents[0]);
  const [scope,setScope]=useState<ExportScopeSelection>(emptyExportScope);
  const [reportReady,setReportReady]=useState(false);
  const scopeRows=useMemo(()=>demoEvents.map(row=>{const parts=row.scope.split(' · ');const region=parts[0]?.endsWith(' Region')?parts[0].replace(/ Region$/,''):parts.length>1?parts[0]:'';const area=parts.length>1?parts[1]:'';const employeeId=row.role.split('·').pop()?.trim()||'';return {...row,region,area,employeeId}}),[]);
  const rows = useMemo(() => filterExportRows(scopeRows.filter(row=>
    (action === 'All Actions' || row.action === action) &&
    (module === 'All Modules' || row.module === module) &&
    [row.id,row.user,row.role,row.record,row.scope,row.detail].join(' ').toLowerCase().includes(search.toLowerCase())
  ), scope), [scopeRows,search,action,module,scope]);

  const exportExcel = () => {
    const headers = ['Audit ID','Date & Time','User','Role','Region','Area','Action','Module','Scope','Record','Previous Value','New Value','Change Details','Device ID','IMEI','Phone Model','Status'];
    const values = rows.map(r => [r.id,r.time,r.user,r.role,r.region,r.area,r.action,r.module,r.scope,r.record,r.before,r.after,r.detail,r.deviceId ?? '',r.imei ?? '',r.phoneModel ?? '',r.status]);
    exportSingleSheetXlsx('audit-history.xlsx','Audit History',headers,values,{'Regions':scope.regions.join(', '),'Areas':scope.areas.join(', '),'SO / Employee IDs':scope.employees.join(', '),'Actions':action,'Modules':module});
  };

  return <main className="audit-page">
    <div className="audit-title-row"><div><div className="audit-eyebrow"><ShieldCheck size={13}/> SYSTEM GOVERNANCE</div><h2>Audit Trail</h2><p>Immutable activity history across the entire platform</p></div></div>
    <div className="audit-security"><LockKeyhole size={16}/><div><strong>Protected Audit Records</strong><span>Records are read-only. No user can edit or delete an audit event. Corrections must be recorded as a new linked event.</span></div><span className="audit-lock-pill">LOCKED</span></div>
    <div className="audit-stats">
      <article><span>Total Events</span><strong>1,284</strong><small>All recorded activities</small></article>
      <article><span>Data Changes</span><strong>346</strong><small>Edit, update and delete events</small></article>
      <article><span>Exports</span><strong>87</strong><small>Excel and PDF exports</small></article>
      <article><span>Security Events</span><strong>129</strong><small>Login and password events</small></article>
    </div>
    <ExportScopeFilters rows={scopeRows as any[]} value={scope} onChange={next=>{setScope(next);setReportReady(false)}} onShow={()=>setReportReady(true)} summaryText={action + ' · ' + module}>
    <section className="audit-filters">
      <div className="audit-filter-heading"><Filter size={14}/> <strong>Find Audit Records</strong><span>Admin access only</span></div>
      <div className="audit-filter-controls">
        <label className="audit-filter-field">Search <span className="audit-search"><FileSearch size={14}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search user, ID, record or details"/></span></label>
        <label className="audit-filter-field">Action <select value={action} onChange={e=>setAction(e.target.value)}>{actions.map(v=><option key={v}>{v}</option>)}</select></label>
        <label className="audit-filter-field">Module <select value={module} onChange={e=>setModule(e.target.value)}>{modules.map(v=><option key={v}>{v}</option>)}</select></label>
        <button className="audit-clear" onClick={()=>{setSearch('');setAction('All Actions');setModule('All Modules')}}><SlidersHorizontal size={13}/> Reset</button>
      </div>
    </section>
    </ExportScopeFilters>
    {reportReady && <section className="audit-table-card">
      <div className="audit-table-top"><div><strong>Activity Records</strong><span>{rows.length} records shown · Sample preview data</span></div><div style={{display:'flex',alignItems:'center',gap:8}}><span className="audit-readonly"><LockKeyhole size={11}/> READ ONLY</span><ReportExportActions onExcel={exportExcel} onPdf={()=>window.print()}/></div></div>
      <div className="audit-table-wrap"><table className="audit-table"><thead><tr><th>Audit ID / Time</th><th>User</th><th>Action</th><th>Module</th><th>Record / Scope</th><th>Change Summary</th><th>Status</th></tr></thead><tbody>
      {rows.map(row=><tr key={row.id} className={selected?.id===row.id?'is-selected':''} onClick={()=>setSelected(row)}><td><strong>{row.id}</strong><small>{row.time}</small></td><td><strong>{row.user}</strong><small>{row.role}</small></td><td><span className={'audit-action action-'+row.action.toLowerCase().replace(/[^a-z]+/g,'-')}>{row.action}</span></td><td>{row.module}</td><td><strong>{row.record}</strong><small>{row.scope}</small></td><td>{row.detail}</td><td><span className="audit-status"><LockKeyhole size={10}/>{row.status}</span></td></tr>)}
      {rows.length===0&&<tr><td colSpan={7} className="audit-empty">No audit records match the selected filters.</td></tr>}
      </tbody></table></div>
    </section>}
    {!reportReady && <div className="audit-empty">Select filters and click SHOW REPORT.</div>}
    {reportReady && selected&&<section className="audit-detail"><div className="audit-detail-heading"><div><strong>Selected Event Details</strong><span>{selected.id} · Full change history</span></div><button onClick={()=>setSelected(null)}>Close</button></div><div className="audit-detail-grid"><div><small>Performed By</small><strong>{selected.user}</strong><span>{selected.role}</span></div><div><small>Action & Module</small><strong>{selected.action}</strong><span>{selected.module}</span></div><div><small>Previous Value</small><strong>{selected.before}</strong></div><div><small>New Value</small><strong>{selected.after}</strong></div><div className="audit-detail-wide"><small>Change Description</small><strong>{selected.detail}</strong></div><div className="audit-detail-wide"><small>Record & Scope</small><strong>{selected.record} · {selected.scope}</strong></div></div><div className="audit-detail-grid"><div><small>Device ID</small><strong>{selected.deviceId ?? "Not applicable"}</strong></div><div><small>IMEI</small><strong>{selected.imei ?? "Not available / not applicable"}</strong></div><div><small>Phone Model</small><strong>{selected.phoneModel ?? "Not recorded"}</strong></div></div><div className="audit-detail-foot"><LockKeyhole size={12}/> This event is displayed as read-only. Any correction must create a separate, traceable event.</div></section>}
    <p className="audit-demo-note">DEMO ONLY · Counts and events are illustrative. Live, tamper-resistant server logging and admin-only access will be implemented with the final security and database phase.</p>
  </main>;
}

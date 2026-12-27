import { useCallback,useEffect,useState } from 'react';
import { supabase } from './lib/supabase';
import './ims-management.css';

type Device={employee_name_snapshot?:string;employee_code_snapshot?:string;role_snapshot?:string;manufacturer?:string;device_model?:string;status?:string};
type Incident={id:string;device_id:string;incident_type:string;severity:string;status:string;description:string;opened_at:string;review_note?:string;device?:Device};
type Request={id:string;device_id:string;request_reason:string;status:string;created_at:string;review_reason?:string;device?:Device};
const when=(v:string)=>new Date(v).toLocaleString('en-GB',{timeZone:'Asia/Dhaka'});
const deviceLabel=(d?:Device)=>d?[d.employee_name_snapshot||'—',d.employee_code_snapshot||d.role_snapshot||'—',[d.manufacturer,d.device_model].filter(Boolean).join(' ')].join(' · '):'—';

export default function IMSDeviceSecurityReview(){
 const [incidents,setIncidents]=useState<Incident[]>([]);
 const [requests,setRequests]=useState<Request[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('');
 const load=useCallback(async()=>{
  if(!supabase){setError('Secure database connection is not configured.');setLoading(false);return;}
  setLoading(true);setError('');
  const {data,error:e}=await supabase.functions.invoke('ims-device-management',{body:{operation:'list_security_workflow'}});
  if(e||data?.error)setError(data?.error||e?.message||'Security workflow could not be loaded.');
  else{setIncidents((data.incidents||[]) as Incident[]);setRequests((data.reactivationRequests||[]) as Request[]);}
  setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);
 const review=async(kind:'incident'|'request',id:string,decision:string)=>{
  const reason=window.prompt(kind==='incident'?'Enter security review reason:':'Enter reactivation decision reason:')||'';
  if(reason.trim().length<3)return;
  setBusy(id);setError('');setMessage('');
  const operation=kind==='incident'?'review_security_incident':'review_reactivation_request';
  const payload=kind==='incident'?{operation,incidentId:id,decision,reason:reason.trim()}:{operation,requestId:id,decision,reason:reason.trim()};
  const {data,error:e}=await supabase!.functions.invoke('ims-device-management',{body:payload});
  if(e||data?.error)setError(data?.error||e?.message||'Review action failed.');
  else{setMessage(kind==='incident'?'Security incident review saved.':'Reactivation request decision saved.');await load();}
  setBusy('');
 };
 return <section className="ims-management-page">
  <header className="ims-page-heading"><div><span className="ims-eyebrow">IMS UNIFIED INTELLIGENT MANAGEMENT SYSTEM</span><h2>Device Security Review</h2><p>Review scoped security incidents and pending device reactivation requests.</p></div><div className="ims-toolbar ims-no-print"><button type="button" onClick={()=>void load()} disabled={loading}>↻ Refresh</button></div></header>
  {message&&<p className="ims-success" role="status">{message}</p>}{error&&<p className="ims-inline-warning" role="alert">{error}</p>}
  {loading?<div className="ims-empty">Loading security records…</div>:<>
   <section className="ims-list-panel"><div className="ims-list-heading"><div><h3>Security Incidents</h3><span>{incidents.length} incident record(s) in your authorized scope.</span></div></div>
    <div className="ims-table-scroll"><table className="ims-table"><thead><tr><th>Device / Employee</th><th>Incident</th><th>Severity</th><th>Status</th><th>Opened</th><th>Review</th></tr></thead><tbody>
     {incidents.map(item=><tr key={item.id}><td>{deviceLabel(item.device)}</td><td><b>{item.incident_type}</b><small>{item.description}</small></td><td>{item.severity.toUpperCase()}</td><td>{item.status.toUpperCase()}</td><td>{when(item.opened_at)}</td><td>{item.status==='resolved'?item.review_note||'Resolved':<div className="ims-row-actions"><button type="button" disabled={busy===item.id} onClick={()=>void review('incident',item.id,'resolve')}>Resolve Review</button><button type="button" disabled={busy===item.id} onClick={()=>void review('incident',item.id,'keep_open')}>Keep Open</button></div>}</td></tr>)}
    </tbody></table>{!incidents.length&&<div className="ims-empty">No security incidents in your authorized scope.</div>}</div>
   </section>
   <section className="ims-list-panel"><div className="ims-list-heading"><div><h3>Device Reactivation Requests</h3><span>{requests.filter(x=>x.status==='pending').length} pending request(s).</span></div></div>
    <div className="ims-table-scroll"><table className="ims-table"><thead><tr><th>Device / Employee</th><th>Request Reason</th><th>Status</th><th>Requested</th><th>Decision</th></tr></thead><tbody>
     {requests.map(item=><tr key={item.id}><td>{deviceLabel(item.device)}</td><td>{item.request_reason}</td><td>{item.status.toUpperCase()}</td><td>{when(item.created_at)}</td><td>{item.status==='pending'?<div className="ims-row-actions"><button type="button" disabled={busy===item.id} onClick={()=>void review('request',item.id,'approve')}>Approve & Reactivate</button><button type="button" className="ims-danger-action" disabled={busy===item.id} onClick={()=>void review('request',item.id,'reject')}>Reject</button></div>:item.review_reason||'—'}</td></tr>)}
    </tbody></table>{!requests.length&&<div className="ims-empty">No reactivation requests in your authorized scope.</div>}</div>
   </section>
  </>}
  <p className="ims-observation">Approval and device reactivation are committed atomically. An unresolved or unreviewed security incident blocks reactivation. Every decision is audited by the backend.</p>
 </section>;
}

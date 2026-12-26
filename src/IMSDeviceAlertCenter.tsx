import { useCallback,useEffect,useState } from 'react';
import { supabase } from './lib/supabase';
import './ims-management.css';
type AlertRow={
 id:string;device_id:string;alert_type:string;severity:string;title:string;description:string;
 status:string;opened_at:string;acknowledged_at:string|null;resolved_at:string|null;
 next_escalation_at:string|null;last_escalated_level:number;assigned_to:string|null;assigned_at:string|null;
 assignedUser?:{display_name?:string;employee_code?:string}|null;
 device?:{employee_name_snapshot?:string;employee_code_snapshot?:string;role_snapshot?:string;device_model?:string;manufacturer?:string}|null;
};
const when=(value?:string|null)=>value?new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Dhaka'}):'—';
export default function IMSDeviceAlertCenter(){
 const [alerts,setAlerts]=useState<AlertRow[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('');
 const load=useCallback(async()=>{
  if(!supabase){setError('Secure database connection is not configured.');setLoading(false);return;}
  setLoading(true);setError('');
  const {data,error:e}=await supabase.functions.invoke('ims-device-alert-escalation',{body:{operation:'list_alerts'}});
  if(e||data?.error)setError(data?.error||e?.message||'Could not load device alerts.');
  else setAlerts((data.alerts||[]) as AlertRow[]);
  setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);
 const act=async(alert:AlertRow,operation:'acknowledge_alert'|'start_work'|'resolve_alert')=>{
  if(!supabase)return;
  let reason='';
  if(operation==='resolve_alert'||operation==='start_work'){
   reason=window.prompt(operation==='start_work'?'Enter a brief work-start note:':'Enter the recovery verification note (required):')||'';
   if(reason.trim().length<3)return;
  }
  setBusy(alert.id);setError('');setMessage('');
  const {data,error:e}=await supabase.functions.invoke('ims-device-alert-escalation',{body:{
   operation,alertId:alert.id,reason,
   ...(operation==='resolve_alert'?{recoveryVerified:true,evidence:{operatorNote:reason.trim()}}:{})
  }});
  if(e||data?.error)setError(data?.error||e?.message||'Alert action failed.');
  else{setMessage(operation==='acknowledge_alert'?'Alert acknowledged.':operation==='start_work'?'Alert moved to In Progress.':'Alert resolved after backend recovery verification.');await load();}
  setBusy('');
 };
 return <section className="ims-management-page">
  <header className="ims-page-heading"><div><span className="ims-eyebrow">IMS UNIFIED INTELLIGENT MANAGEMENT SYSTEM</span><h2>Device Alert Center</h2><p>Review device incidents, acknowledge ownership and resolve only after verified recovery.</p></div>
   <div className="ims-toolbar ims-no-print"><button type="button" onClick={()=>void load()} disabled={loading}>↻ Refresh</button></div>
  </header>
  {message&&<p className="ims-success" role="status">{message}</p>}{error&&<p className="ims-inline-warning" role="alert">{error}</p>}
  <section className="ims-list-panel">
   <div className="ims-list-heading"><div><h3>Device Alerts</h3><span>{alerts.length} alert record(s) in your authorized scope.</span></div></div>
   {loading?<div className="ims-empty">Loading device alerts…</div>:<div className="ims-table-scroll">
    <table className="ims-table"><thead><tr><th>Alert</th><th>Employee / Device</th><th>Severity</th><th>Status</th><th>Assigned To</th><th>Opened</th><th>Next Escalation</th><th className="ims-no-print">Actions</th></tr></thead>
     <tbody>{alerts.map(alert=><tr key={alert.id}>
      <td><b>{alert.title}</b><small>{alert.description||alert.alert_type}</small></td>
      <td>{alert.device?.employee_name_snapshot||'—'}<small>{alert.device?.employee_code_snapshot||alert.device?.role_snapshot||'—'} · {[alert.device?.manufacturer,alert.device?.device_model].filter(Boolean).join(' ')}</small></td>
      <td><span className={'ims-state ims-state-'+alert.severity}>{alert.severity.toUpperCase()}</span></td>
      <td><span className={'ims-state ims-state-'+alert.status}>{alert.status.replace('_',' ').toUpperCase()}</span></td>
      <td>{alert.assignedUser?.display_name||'Unassigned'}<small>{alert.assignedUser?.employee_code||''}{alert.assigned_at?' · '+when(alert.assigned_at):''}</small></td>
      <td>{when(alert.opened_at)}</td><td>{alert.status==='resolved'?'—':when(alert.next_escalation_at)}</td>
      <td className="ims-no-print"><div className="ims-row-actions">
       {alert.status==='new'&&<button type="button" disabled={busy===alert.id} onClick={()=>void act(alert,'acknowledge_alert')}>{busy===alert.id?'Working…':'Acknowledge'}</button>}
       {alert.status==='acknowledged'&&<button type="button" disabled={busy===alert.id} onClick={()=>void act(alert,'start_work')}>{busy===alert.id?'Working…':'Start Work'}</button>}
       {alert.status==='in_progress'&&<button type="button" disabled={busy===alert.id} onClick={()=>void act(alert,'resolve_alert')}>{busy===alert.id?'Working…':'Verify & Resolve'}</button>}
      </div></td>
     </tr>)}</tbody>
    </table>
    {!alerts.length&&<div className="ims-empty">No device alerts are currently visible in your authorized scope.</div>}
   </div>}
  </section>
  <p className="ims-observation">A resolution note alone does not close an alert. The backend requires a recent healthy device telemetry record before accepting resolution.</p>
 </section>;
}

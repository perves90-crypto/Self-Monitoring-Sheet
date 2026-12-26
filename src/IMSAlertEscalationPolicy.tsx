import { useCallback,useEffect,useState } from 'react';
import { supabase } from './lib/supabase';
import './ims-management.css';
export default function IMSAlertEscalationPolicy(){
 const [rsm,setRsm]=useState(30),[admin,setAdmin]=useState(60),[repeat,setRepeat]=useState<number | ''>('');
 const [offlineAfter,setOfflineAfter]=useState(30),[healthCheck,setHealthCheck]=useState<number | ''>('');
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const load=useCallback(async()=>{
  if(!supabase){setError('Secure database connection is not configured.');setLoading(false);return;}
  setLoading(true);setError('');
  const {data,error:e}=await supabase.functions.invoke('ims-device-alert-escalation',{body:{operation:'get_escalation_settings'}});
  if(e||data?.error){setError(data?.error||e?.message||'Could not load escalation policy.');setLoading(false);return;}
  setRsm(data.rsmAfterMinutes??30);setAdmin(data.adminAfterMinutes??60);setRepeat(data.repeatAdminEveryMinutes??'');
  setOfflineAfter(data.offlineAfterMinutes??30);setHealthCheck(data.healthCheckIntervalMinutes??'');setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);
 const save=async()=>{
  if(!supabase){setError('Secure database connection is not configured.');return;}
  setSaving(true);setError('');setMessage('');
  const {data,error:e}=await supabase.functions.invoke('ims-device-alert-escalation',{body:{operation:'update_escalation_settings',rsmAfterMinutes:rsm,adminAfterMinutes:admin,repeatAdminEveryMinutes:repeat,offlineAfterMinutes:offlineAfter,healthCheckIntervalMinutes:healthCheck===''?null:healthCheck}});
  if(e||data?.error)setError(data?.error||e?.message||'Could not save escalation policy.');
  else setMessage('IMS alert escalation policy saved.');
  setSaving(false);
 };
 const process=async()=>{
  if(!supabase){setError('Secure database connection is not configured.');return;}
  setSaving(true);setError('');setMessage('');
  const {data,error:e}=await supabase.functions.invoke('ims-device-alert-escalation',{body:{operation:'process_due_escalations'}});
  if(e||data?.error)setError(data?.error||e?.message||'Escalation processor failed.');
  else setMessage((data.processed||0)+' due escalation(s) queued.');
  setSaving(false);
 };
 return <section className="ims-management-page">
  <header className="ims-page-heading"><div><span className="ims-eyebrow">IMS UNIFIED INTELLIGENT MANAGEMENT SYSTEM</span><h2>Alert Escalation Policy</h2><p>Unresolved device alerts automatically move to higher management according to these timings.</p></div></header>
  {loading?<div className="ims-empty">Loading escalation policy…</div>:<section className="ims-detail-card">
   <h3>Escalation Schedule</h3>
   <dl><div><dt>Immediately</dt><dd>Sales Officer + responsible ASM</dd></div><div><dt>After {rsm} minutes</dt><dd>Responsible RSM</dd></div><div><dt>After {admin} minutes from alert opening</dt><dd>Admin</dd></div><div><dt>Still unresolved</dt><dd>Repeat Admin escalation</dd></div></dl>
   <div className="ims-policy-controls">
    <label>RSM Escalation (minutes)<input type="number" min="1" max="1440" value={rsm} onChange={e=>setRsm(Number(e.target.value))}/></label>
    <label>Admin Escalation (minutes from alert opening)<input type="number" min={rsm+1} max="2880" value={admin} onChange={e=>setAdmin(Number(e.target.value))}/></label>
    <label>Repeat Admin Escalation (minutes)<input type="number" min="5" max="1440" value={repeat} onChange={e=>setRepeat(e.target.value===''?'':Number(e.target.value))}/></label>
    <label>Offline Threshold (minutes)<input type="number" min="5" max="1440" value={offlineAfter} onChange={e=>setOfflineAfter(Number(e.target.value))}/></label>
    <label>Background Health Check Interval<select value={healthCheck} onChange={e=>setHealthCheck(e.target.value===''?'':Number(e.target.value))}><option value="">Use existing device polling schedule</option>{[5,10,15,20,30,60,120].map(v=><option key={v} value={v}>{v} minutes</option>)}</select></label>
   </div>
   <p className="ims-policy-notes">RSM escalation: {rsm} minutes. Admin escalation: {admin} minutes from alert opening. Repeat escalation is disabled until Admin configures an interval (5–1440 minutes). Silent devices trigger an alert after {offlineAfter} minutes. A separate background health-check interval is optional; when unset, devices retain their existing role-based polling schedule. Resolved alerts are excluded from future escalation.</p>
   <div className="ims-toolbar ims-no-print"><button type="button" disabled={saving||admin<=rsm||repeat===''||repeat<5||repeat>1440||offlineAfter<5||offlineAfter>1440||(healthCheck!==''&&(healthCheck<1||healthCheck>1440))} onClick={()=>void save()}>{saving?'Working…':'Save Escalation Policy'}</button><button type="button" disabled={saving} onClick={()=>void process()}>Process Due Escalations</button></div>
   {message&&<p className="ims-success" role="status">{message}</p>}{error&&<p className="ims-inline-warning" role="alert">{error}</p>}
  </section>}
 </section>;
}

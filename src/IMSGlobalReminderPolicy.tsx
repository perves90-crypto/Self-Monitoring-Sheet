import { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import './ims-management.css';

export default function IMSGlobalReminderPolicy() {
  const [interval,setInterval]=useState(10);
  const [enabled,setEnabled]=useState(true);
  const [override,setOverride]=useState(false);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [updatedAt,setUpdatedAt]=useState('');

  const load=useCallback(async()=>{
    if(!supabase){setError('Secure database connection is not configured.');setLoading(false);return;}
    setLoading(true);setError('');setMessage('');
    const {data,error:invokeError}=await supabase.functions.invoke('ims-device-management',{body:{operation:'get_global_reminder_policy'}});
    if(invokeError||data?.error){setError(data?.error||invokeError?.message||'Global policy could not be loaded.');setLoading(false);return;}
    setInterval(data?.intervalMinutes||10);
    setEnabled(data?.isEnabled??true);
    setOverride(data?.globalOverrideEnabled??false);
    setUpdatedAt(data?.updatedAt||'');
    setLoading(false);
  },[]);

  useEffect(()=>{void load();},[load]);

  const save=async()=>{
    if(!supabase)return;
    setSaving(true);setError('');setMessage('');
    try{
      const {data,error:invokeError}=await supabase.functions.invoke('ims-device-management',{
        body:{operation:'set_global_reminder_policy',intervalMinutes:interval,isEnabled:enabled,globalOverrideEnabled:override}
      });
      if(invokeError)throw invokeError;
      if(data?.error)throw new Error(data.error);
      setUpdatedAt(data?.updatedAt||new Date().toISOString());
      setMessage('Global IMS reminder policy saved successfully.');
    }catch(err){setError(err instanceof Error?err.message:'Global policy could not be saved.');}
    finally{setSaving(false);}
  };

  return <section className="ims-management-page">
    <header className="ims-page-heading"><div><span className="ims-eyebrow">IMS UNIFIED INTELLIGENT MANAGEMENT SYSTEM</span><h2>Global Reminder Policy</h2><p>Admin controls the global default and can temporarily override every Regional Schedule.</p></div>
      <div className="ims-toolbar ims-no-print"><button type="button" onClick={()=>void load()} disabled={loading}>↻ Refresh</button></div>
    </header>
    {loading?<div className="ims-empty">Loading global reminder policy…</div>:<section className="ims-detail-card">
      <h3>Global Schedule Settings</h3>
      <dl><div><dt>Default Interval</dt><dd>10 minutes</dd></div><div><dt>Reminder Window</dt><dd>8:00 PM – 9:00 AM (Asia/Dhaka)</dd></div><div><dt>Last Updated</dt><dd>{updatedAt?new Date(updatedAt).toLocaleString('en-GB',{timeZone:'Asia/Dhaka'}):'System Default'}</dd></div></dl>
      <div className="ims-policy-controls">
        <label>Global Reminder Interval<select value={interval} onChange={event=>setInterval(Number(event.target.value))}>{[5,10,15,20,30,60].map(value=><option key={value} value={value}>{value} minutes</option>)}</select></label>
        <label className="ims-policy-toggle"><input type="checkbox" checked={enabled} onChange={event=>setEnabled(event.target.checked)}/> Enable Global SO IMS Reminders</label>
        <label className="ims-policy-toggle"><input type="checkbox" checked={override} onChange={event=>setOverride(event.target.checked)}/> Enable Global Override (temporarily supersedes all Regional Overrides)</label>
      </div>
      <ul className="ims-policy-notes">
        <li>When Global Override is off, each Region uses its latest saved Regional Override; Regions without one use this Global Default.</li>
        <li>When Global Override is on, this interval and enabled state apply to every Region.</li>
        <li>Turning Global Override off restores the saved Regional settings without deleting them.</li>
        <li>Every successful change is recorded in the append-only device audit history.</li>
      </ul>
      <div className="ims-toolbar ims-no-print"><button type="button" onClick={()=>void save()} disabled={saving}>{saving?'Saving…':'Save Global Policy'}</button></div>
      {message&&<p className="ims-success" role="status">{message}</p>}
      {error&&<p className="ims-inline-warning" role="alert">{error}</p>}
    </section>}
  </section>;
}

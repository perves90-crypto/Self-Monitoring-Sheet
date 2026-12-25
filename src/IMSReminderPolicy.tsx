import { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import './ims-management.css';

export default function IMSReminderPolicy() {
  const [regionId,setRegionId]=useState('');
  const [regionName,setRegionName]=useState('');
  const [interval,setInterval]=useState(10);
  const [enabled,setEnabled]=useState(true);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [updatedAt,setUpdatedAt]=useState('');

  const load=useCallback(async()=>{
    if(!supabase){setError('Secure database connection is not configured.');setLoading(false);return;}
    setLoading(true);setError('');
    const {data:auth}=await supabase.auth.getUser();
    if(!auth.user){setError('Please sign in.');setLoading(false);return;}
    const {data:assignments,error:assignmentError}=await supabase.from('user_scope_assignments')
      .select('role,org_unit_id,is_primary').eq('user_id',auth.user.id).eq('is_active',true);
    if(assignmentError){setError(assignmentError.message);setLoading(false);return;}
    const list=(assignments||[]) as {role:string;org_unit_id:string|null;is_primary:boolean}[];
    const rsm=list.filter(item=>['rsm','region_manager'].includes(item.role)&&item.org_unit_id);
    const primary=rsm.filter(item=>item.is_primary);
    const assignment=primary.length===1?primary[0]:rsm.length===1?rsm[0]:null;
    if(!assignment?.org_unit_id){setError('A single active RSM Region assignment is required to manage reminder intervals.');setLoading(false);return;}
    setRegionId(assignment.org_unit_id);
    const [{data:unit,error:unitError},{data:policy,error:policyError}]=await Promise.all([
      supabase.from('org_units').select('name,unit_type').eq('id',assignment.org_unit_id).maybeSingle(),
      supabase.from('ims_reminder_policies').select('reminder_interval_minutes,is_enabled,updated_at').eq('region_unit_id',assignment.org_unit_id).maybeSingle()
    ]);
    if(unitError||!unit||unit.unit_type!=='region'){setError(unitError?.message||'Your assignment is not an active Region.');setLoading(false);return;}
    setRegionName(unit.name);
    if(policyError){setError(policyError.message);setLoading(false);return;}
    setInterval(policy?.reminder_interval_minutes||10);
    setEnabled(policy?.is_enabled??true);
    setUpdatedAt(policy?.updated_at||'');
    setLoading(false);
  },[]);

  useEffect(()=>{void load();},[load]);
  const save=async()=>{
    if(!supabase||!regionId)return;
    setSaving(true);setError('');setMessage('');
    try{
      const nativeRaw=window.ImsNative?.getDeviceInfo();
      const installationId=nativeRaw?JSON.parse(nativeRaw).installationId:'';
      if(!installationId)throw new Error('Use the approved native Android phone to change IMS reminder policy.');
      const {data,error:invokeError}=await supabase.functions.invoke('ims-device-management',{
        body:{operation:'set_reminder_policy',regionUnitId:regionId,intervalMinutes:interval,isEnabled:enabled},
        headers:{'x-ims-installation-id':installationId}
      });
      if(invokeError)throw invokeError;
      if(data?.error)throw new Error(data.error);
      setUpdatedAt(data?.updatedAt||new Date().toISOString());
      setMessage('Regional IMS reminder policy saved successfully.');
    }catch(err){setError(err instanceof Error?err.message:'Policy could not be saved.');}
    finally{setSaving(false);}
  };

  return <section className="ims-management-page">
    <header className="ims-page-heading"><div><span className="ims-eyebrow">IMS UNIFIED INTELLIGENT MANAGEMENT SYSTEM</span><h2>IMS Reminder Policy</h2><p>Configure the SO reminder interval for your assigned Region.</p></div>
      <div className="ims-toolbar ims-no-print"><button type="button" onClick={()=>void load()} disabled={loading}>↻ Refresh</button></div>
    </header>
    {loading?<div className="ims-empty">Loading regional reminder policy…</div>:<section className="ims-detail-card">
      <h3>Regional Reminder Settings</h3>
      <dl><div><dt>Assigned Region</dt><dd>{regionName||'—'}</dd></div><div><dt>Reminder Window</dt><dd>8:00 PM – 8:00 AM (Asia/Dhaka)</dd></div><div><dt>Work Calendar</dt><dd>Existing System Work Calendar</dd></div><div><dt>Last Updated</dt><dd>{updatedAt?new Date(updatedAt).toLocaleString('en-GB',{timeZone:'Asia/Dhaka'}):'Default Policy · 10 minutes'}</dd></div></dl>
      <div className="ims-policy-controls">
        <label>Reminder Interval<select value={interval} onChange={event=>setInterval(Number(event.target.value))}>{[5,10,15,20,30,60].map(value=><option key={value} value={value}>{value} minutes</option>)}</select></label>
        <label className="ims-policy-toggle"><input type="checkbox" checked={enabled} onChange={event=>setEnabled(event.target.checked)}/> Enable SO IMS Reminders</label>
      </div>
      <ul className="ims-policy-notes">
        <li>Reminders are limited to operational working days in the System Work Calendar.</li>
        <li>Reminders stop after the backend confirms successful IMS submission or at 8:00 AM.</li>
        <li>Pending approval is not treated as a missing IMS submission.</li>
        <li>The Android background scheduler and voice delivery are not activated by saving this policy alone.</li>
      </ul>
      <div className="ims-toolbar ims-no-print"><button type="button" onClick={()=>void save()} disabled={saving||!regionId}>{saving?'Saving…':'Save Reminder Policy'}</button></div>
      {message&&<p className="ims-success" role="status">{message}</p>}
      {error&&<p className="ims-inline-warning" role="alert">{error}</p>}
    </section>}
  </section>;
}

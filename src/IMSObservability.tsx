import { useCallback, useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from './lib/supabase';
import './ims-management.css';

type Device = { id:string; employee_name_snapshot:string; employee_code_snapshot:string; role_snapshot:string };
type VoiceRow = { id:string; device_id:string; owner_user_id:string; delivery_channel:string; result:string; reason:string; attempted_at:string };
type AuditRow = { id:string; device_id:string|null; actor_role:string; action:string; reason:string; created_at:string };
const dateTime=(value:string)=>new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Dhaka'});
const dhakaDate=(value:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
export default function IMSObservability({view}:{view:'voice'|'audit'}) {
  const [devices,setDevices]=useState<Device[]>([]);
  const [voiceRows,setVoiceRows]=useState<VoiceRow[]>([]);
  const [auditRows,setAuditRows]=useState<AuditRow[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const requestIdRef=useRef(0);
  const load=useCallback(async()=>{
    const requestId=++requestIdRef.current;
    if(!supabase){setError('Secure database connection is not configured.');setLoading(false);return;}
    setLoading(true);setError('');
    setDevices([]);setVoiceRows([]);setAuditRows([]);
    const pageSize=1000;
    const loadedDevices:Device[]=[];
    let deviceError='';
    for(let offset=0;;offset+=pageSize){
      const {data,error:pageError}=await supabase.from('ims_device_registry')
        .select('id,employee_name_snapshot,employee_code_snapshot,role_snapshot')
        .order('id',{ascending:true}).range(offset,offset+pageSize-1);
      if(pageError){deviceError=pageError.message;break;}
      const page=(data||[]) as Device[];loadedDevices.push(...page);
      if(page.length<pageSize)break;
    }
    const loadedVoice:VoiceRow[]=[];
    const loadedAudit:AuditRow[]=[];
    let eventError='';
    for(let offset=0;;offset+=pageSize){
      const query=view==='voice'
        ? supabase.from('ims_alert_delivery_events').select('id,device_id,owner_user_id,delivery_channel,result,reason,attempted_at').order('attempted_at',{ascending:false}).order('id',{ascending:true}).range(offset,offset+pageSize-1)
        : supabase.from('ims_device_audit_events').select('id,device_id,actor_role,action,reason,created_at').order('created_at',{ascending:false}).order('id',{ascending:true}).range(offset,offset+pageSize-1);
      const {data,error:pageError}=await query;
      if(pageError){eventError=pageError.message;break;}
      if(view==='voice'){
        const page=(data||[]) as VoiceRow[];loadedVoice.push(...page);
        if(page.length<pageSize)break;
      }else{
        const page=(data||[]) as AuditRow[];loadedAudit.push(...page);
        if(page.length<pageSize)break;
      }
    }
    if(requestId!==requestIdRef.current)return;
    setDevices(loadedDevices);
    if(view==='voice')setVoiceRows(loadedVoice);else setAuditRows(loadedAudit);
    const warnings=[deviceError?'Device directory could not be loaded completely: '+deviceError:'',eventError?'Event history could not be loaded completely: '+eventError:''].filter(Boolean);
    if(warnings.length)setError(warnings.join(' '));
    setLoading(false);
  },[view]);
  useEffect(()=>{void load();return()=>{requestIdRef.current+=1;};},[load]);
  const deviceMap=new Map(devices.map(device=>[device.id,device]));
  const exportRows=view==='voice'
    ? voiceRows.map(row=>({Employee:deviceMap.get(row.device_id)?.employee_name_snapshot||row.owner_user_id,Code:deviceMap.get(row.device_id)?.employee_code_snapshot||'',Role:deviceMap.get(row.device_id)?.role_snapshot||'',Channel:row.delivery_channel,Result:row.result,Reason:row.reason,'Attempted At':dateTime(row.attempted_at)}))
    : auditRows.map(row=>({Employee:row.device_id?deviceMap.get(row.device_id)?.employee_name_snapshot||'—':'System',Role:row.actor_role,Action:row.action,Reason:row.reason,'Date / Time':dateTime(row.created_at)}));
  const exportExcel=()=>{
    const wb=XLSX.utils.book_new();const ws=XLSX.utils.json_to_sheet(exportRows);
    XLSX.utils.book_append_sheet(wb,ws,view==='voice'?'Voice Alert':'Audit History');
    XLSX.writeFile(wb,'IMS_'+(view==='voice'?'Voice_Alert':'Audit_History')+'_'+dhakaDate(new Date().toISOString())+'.xlsx');
  };
  return <section className="ims-management-page">
    <header className="ims-page-heading"><div><span className="ims-eyebrow">IMS UNIFIED INTELLIGENT MANAGEMENT SYSTEM</span><h2>{view==='voice'?'Voice Alert Delivery History':'Device Audit History'}</h2><p>{view==='voice'?'Read-only record of local notification and Text-to-Speech delivery attempts.':'Append-only record of device registration, approval, health and management changes.'}</p></div>
      <div className="ims-toolbar ims-no-print"><button type="button" onClick={()=>void load()} disabled={loading}>↻ Refresh</button><button type="button" onClick={exportExcel} disabled={loading||Boolean(error)||!exportRows.length}>Excel Download</button><button type="button" onClick={()=>window.print()} disabled={loading||Boolean(error)||!exportRows.length}>PDF / Print</button></div>
    </header>
    {error&&<p className="ims-inline-warning" role="alert">{error}</p>}
    <section className="ims-list-panel">
      <div className="ims-list-heading"><div><h3>{view==='voice'?'Alert Delivery Events':'Audit Events'}</h3><span>{exportRows.length} authorized record(s).</span></div></div>
      {loading?<div className="ims-empty">Loading records…</div>:<div className="ims-table-scroll ims-print-area">
        <div className="ims-print-title"><strong>IMS Unified Intelligent Management System — {view==='voice'?'Voice Alert History':'Audit History'}</strong><span>Generated {dateTime(new Date().toISOString())}</span></div>
        {view==='voice'?<table className="ims-table"><thead><tr><th>Employee</th><th>Code</th><th>Role</th><th>Channel</th><th>Result</th><th>Reason</th><th>Attempted At</th></tr></thead><tbody>{voiceRows.map(row=>{const device=deviceMap.get(row.device_id);return <tr key={row.id}><td>{device?.employee_name_snapshot||row.owner_user_id}</td><td>{device?.employee_code_snapshot||'—'}</td><td>{device?.role_snapshot||'—'}</td><td>{row.delivery_channel}</td><td>{row.result}</td><td>{row.reason||'—'}</td><td>{dateTime(row.attempted_at)}</td></tr>;})}</tbody></table>
        :<table className="ims-table"><thead><tr><th>Employee / Device</th><th>Actor Role</th><th>Action</th><th>Reason</th><th>Date / Time</th></tr></thead><tbody>{auditRows.map(row=>{const device=row.device_id?deviceMap.get(row.device_id):undefined;return <tr key={row.id}><td>{device?.employee_name_snapshot||'System'}<small>{device?.employee_code_snapshot||row.device_id||''}</small></td><td>{row.actor_role||'—'}</td><td>{row.action}</td><td>{row.reason||'—'}</td><td>{dateTime(row.created_at)}</td></tr>;})}</tbody></table>}
        {!exportRows.length&&<div className="ims-empty">No records are currently available in your authorized scope.</div>}
        <footer className="ims-print-footer">Confidential · Records are limited by backend row-level security.</footer>
      </div>}
    </section>
  </section>;
}

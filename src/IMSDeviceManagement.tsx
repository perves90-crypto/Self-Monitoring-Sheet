import { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import './ims-management.css';

type DeviceRow = {
  id: string; owner_user_id: string; installation_id: string; installation_type:string; role_snapshot: string;
  employee_code_snapshot: string; employee_name_snapshot: string; device_model: string;
  manufacturer: string; status: string; device_designation: string; health_state: string;
  registration_requested_at: string; last_seen_at: string | null;
};
const pendingStatuses = ['pending_asm_review','pending_rsm_decision','pending_division_manager','pending_admin_exception'];
const labels: Record<string,string> = {
  pending_asm_review:'Pending ASM Review',pending_rsm_decision:'Pending RSM Decision',
  pending_division_manager:'Pending Division Manager',pending_admin_exception:'Admin Exception',
  approved_active:'Approved & Active',rejected:'Rejected',revoked:'Revoked',inactive:'Inactive'
};
const dateTime = (value?: string | null) => value ? new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Dhaka'}) : '—';

export default function IMSDeviceManagement({ view = 'management' }: { view?: 'management' | 'approvals' }) {
  const [rows,setRows] = useState<DeviceRow[]>([]);
  const [actorId,setActorId] = useState('');
  const [actorRole,setActorRole] = useState('');
  const [canManageGlobal,setCanManageGlobal] = useState(false);
  const [canOverrideGlobal,setCanOverrideGlobal] = useState(false);
  const [loading,setLoading] = useState(true);
  const [busyId,setBusyId] = useState('');
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase) { setError('Secure database connection is not configured.'); setLoading(false); return; }
    setLoading(true); setError('');
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError('Please sign in.'); setLoading(false); return; }
    setActorId(auth.user.id);
    const { data: assignments } = await supabase.from('user_scope_assignments')
      .select('role,is_primary').eq('user_id',auth.user.id).eq('is_active',true);
    const active = (assignments || []) as {role:string;is_primary:boolean}[];
    const primary = active.filter(item => item.is_primary);
    setActorRole(primary.length === 1 ? (primary[0].role==='region_manager'?'rsm':primary[0].role==='sales_officer'?'so':primary[0].role) : active.length === 1 ? (active[0].role==='region_manager'?'rsm':active[0].role==='sales_officer'?'so':active[0].role) : '');
    const { data: capabilityData } = await supabase.functions.invoke('ims-device-management',{body:{operation:'list_capabilities'}});
    const grants = Array.isArray(capabilityData?.capabilities) ? capabilityData.capabilities as {capability_key:string;scope_unit_id:string|null}[] : [];
    setCanManageGlobal(grants.some(grant=>grant.capability_key==='ims_device_manage_all' && grant.scope_unit_id===null));
    setCanOverrideGlobal(grants.some(grant=>grant.capability_key==='ims_device_admin_override' && grant.scope_unit_id===null));
    const { data, error: listError } = await supabase.from('ims_device_registry')
      .select('id,owner_user_id,installation_id,installation_type,role_snapshot,employee_code_snapshot,employee_name_snapshot,device_model,manufacturer,status,device_designation,health_state,registration_requested_at,last_seen_at')
      .order('registration_requested_at',{ascending:false});
    if (listError) setError(listError.message);
    else setRows((data || []) as DeviceRow[]);
    setLoading(false);
  },[]);

  useEffect(()=>{void load();},[load]);

  const list = view === 'approvals' ? rows.filter(row => pendingStatuses.includes(row.status)) : rows;

  const perform = async (row: DeviceRow, operation: string, decision?: string, designation?: string) => {
    if (!supabase) return;
    if(operation==='report_security_incident'){
      const incidentType=window.prompt('Incident type (e.g. lost device, suspected compromise, unauthorized access):')||'';
      if(incidentType.trim().length<3)return;
      const description=window.prompt('Describe the security incident (at least 5 characters):')||'';
      if(description.trim().length<5)return;
      const severityInput=window.prompt('Severity: low, medium, high, or critical','medium')||'';
      const severity=['low','medium','high','critical'].includes(severityInput.trim().toLowerCase())?severityInput.trim().toLowerCase():'medium';
      setBusyId(row.id);setError('');setMessage('');
      try{
        const {data,error:invokeError}=await supabase.functions.invoke('ims-device-management',{body:{
          operation,deviceId:row.id,incidentType:incidentType.trim(),description:description.trim(),severity
        }});
        if(invokeError)throw invokeError;
        if(data?.error)throw new Error(data.error);
        setMessage('Security incident reported and recorded.');
        await load();
      }catch(err){setError(err instanceof Error?err.message:'Security incident could not be reported.');}
      finally{setBusyId('');}
      return;
    }
    let reason = '';
    if (operation === 'enable_background') { reason = ''; }
    else if (operation !== 'set_designation' || !designation) {
      const entered = window.prompt('Enter the reason for this action (required):');
      if (entered === null) return;
      reason = entered.trim();
      if (reason.length < 3) { window.alert('Please enter a reason of at least 3 characters.'); return; }
    } else reason = 'Device designation updated by owner or authorized manager.';
    setBusyId(row.id); setError(''); setMessage('');
    try {
      if(operation==='enable_background'){
        if(!window.ImsNative)throw new Error('Install the native Android app to enable background voice alerts.');
        const deviceInfo=JSON.parse(window.ImsNative.getDeviceInfo());
        if(deviceInfo.notificationPermission!==true){
          window.ImsNative.openNotificationSettings();
          setMessage('Turn on notifications for Self Monitoring System, return here, then tap Enable Background Voice Alerts again.');
          return;
        }
        if(deviceInfo.backgroundRestricted===true){
          window.ImsNative.openBatteryOptimizationSettings();
          setMessage('Allow Self Monitoring System to run without battery optimization restrictions, return here, then tap Enable Background Voice Alerts again.');
          return;
        }
        if(deviceInfo.exactAlarmAllowed!==true){
          window.ImsNative.requestExactAlarmPermission();
          setMessage('Allow exact alarms in Android Settings, return here, then tap Enable Background Voice Alerts again.');
          return;
        }
        if(deviceInfo.ttsAvailable!==true){window.ImsNative.openTtsSettings();setMessage('Enable or install an Android Text-to-Speech engine, return here, then tap Enable Background Voice Alerts again.');return;}
        if(deviceInfo.networkConnected!==true||deviceInfo.internetReachable!==true)throw new Error('Connect this phone to the internet before enabling background voice alerts.');
        const {data:credentialData,error:credentialError}=await supabase.functions.invoke('ims-device-management',{
          body:{operation:'issue_alert_credential',deviceId:row.id}
        });
        if(credentialError)throw credentialError;
        if(credentialData?.error)throw new Error(credentialData.error);
        if(!credentialData?.credential)throw new Error('The secure device credential was not returned.');
        const stored=JSON.parse(window.ImsNative.storeAlertCredential(JSON.stringify({
          credential:credentialData.credential,
          expiresAt:credentialData.expiresAt,
          supabaseUrl:import.meta.env.VITE_SUPABASE_URL,
          anonKey:import.meta.env.VITE_SUPABASE_ANON_KEY
        })));
        if(!stored?.stored)throw new Error('Android Keystore could not store the alert credential.');
        const scheduled=JSON.parse(window.ImsNative.schedulePoll(JSON.stringify({intervalMinutes:1})));
        if(!scheduled?.scheduled)throw new Error('Android could not schedule background polling.');
        const refreshedInfo=JSON.parse(window.ImsNative.getDeviceInfo());
        const {error:telemetryError}=await supabase.functions.invoke('ims-device-management',{body:{
          operation:'submit_telemetry',deviceId:row.id,
          batteryPercent:typeof refreshedInfo.batteryPercent==='number'?refreshedInfo.batteryPercent:undefined,
          isCharging:refreshedInfo.isCharging,networkType:refreshedInfo.networkType,
          networkConnected:refreshedInfo.networkConnected,internetReachable:refreshedInfo.internetReachable,
          notificationPermission:refreshedInfo.notificationPermission,exactAlarmAllowed:refreshedInfo.exactAlarmAllowed,
          backgroundRestricted:refreshedInfo.backgroundRestricted,ttsAvailable:refreshedInfo.ttsAvailable,
          reminderServiceAvailable:refreshedInfo.reminderServiceAvailable,
          osVersion:refreshedInfo.osVersion,appVersion:refreshedInfo.appVersion
        }});
        if(telemetryError)throw telemetryError;
        setMessage('Background voice alerts enabled. Device health telemetry has been refreshed.');
        return;
      }
      const { data, error: invokeError } = await supabase.functions.invoke('ims-device-management',{
        body:{operation,deviceId:row.id,decision,designation,reason}
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setMessage('Action completed. Current status: ' + (labels[data?.status] || data?.status || data?.designation || 'Updated'));
      await load();
    } catch(err) {
      setError(err instanceof Error ? err.message : 'Device action failed.');
    } finally { setBusyId(''); }
  };

  const actionsFor = (row: DeviceRow) => {
    const actions: {label:string;operation:string;decision?:string;designation?:string;kind?:string}[] = [];
    if (row.status === 'pending_asm_review' && actorRole === 'asm' && row.role_snapshot === 'so') {
      actions.push({label:'Recommend Approve',operation:'asm_recommend',decision:'approve'});
      actions.push({label:'Recommend Reject',operation:'asm_recommend',decision:'reject',kind:'danger'});
    }
    if (row.status === 'pending_rsm_decision' && actorRole === 'rsm' && ['so','asm'].includes(row.role_snapshot)) {
      actions.push({label:'Final Approve',operation:'rsm_decide',decision:'approve'});
      actions.push({label:'Final Reject',operation:'rsm_decide',decision:'reject',kind:'danger'});
    }
    if (row.status === 'pending_division_manager' && actorRole === 'division_manager' && row.role_snapshot === 'rsm') {
      actions.push({label:'Approve RSM Device',operation:'division_manager_decide',decision:'approve'});
      actions.push({label:'Reject RSM Device',operation:'division_manager_decide',decision:'reject',kind:'danger'});
    }
    if (row.status === 'pending_admin_exception' && canOverrideGlobal) {
      actions.push({label:'Admin Override Approve',operation:'admin_exception_decide',decision:'approve'});
      actions.push({label:'Admin Override Reject',operation:'admin_exception_decide',decision:'reject',kind:'danger'});
    }
    let currentInstallationId='';
    try{currentInstallationId=JSON.parse(window.ImsNative?.getDeviceInfo()||'{}').installationId||'';}catch{}
    if (row.owner_user_id === actorId && row.status === 'approved_active' && row.installation_id===currentInstallationId && window.ImsNative) actions.push({label:'Enable Background Voice Alerts',operation:'enable_background'});
    if (row.owner_user_id === actorId && ['revoked','inactive'].includes(row.status)) {
      actions.push({label:'Request Reactivation',operation:'request_reactivation'});
    }
    if (['admin','system_admin','national_admin','rsm','region_manager','asm'].includes(actorRole) && ['revoked','inactive'].includes(row.status)) {
      actions.push({label:'Reactivate Device',operation:'reactivate_device'});
    }
    if (row.owner_user_id === actorId || canManageGlobal || ['rsm','region_manager','asm'].includes(actorRole)) {
      actions.push({label:'Report Security Incident',operation:'report_security_incident',kind:'danger'});
    }
    if (row.owner_user_id === actorId || canManageGlobal) {
      if (row.status !== 'revoked') actions.push({label:'Revoke',operation:'revoke_device',kind:'danger'});
      if (row.status === 'approved_active') actions.push({label:row.device_designation === 'primary' ? 'Mark Secondary' : 'Mark Primary',operation:'set_designation',designation:row.device_designation === 'primary' ? 'secondary' : 'primary'});
    }
    return actions;
  };

  return <section className="ims-management-page">
    <header className="ims-page-heading"><div><span className="ims-eyebrow">IMS UNIFIED INTELLIGENT MANAGEMENT SYSTEM</span><h2>{view === 'approvals' ? 'Approval Monitor' : 'Device Management'}</h2><p>{view === 'approvals' ? 'Registration requests waiting for the assigned reviewer or final approver.' : 'Manage devices within your authorized organizational scope.'}</p></div>
      <div className="ims-toolbar ims-no-print"><button type="button" onClick={()=>void load()} disabled={loading}>↻ Refresh</button></div>
    </header>
    {message && <p className="ims-success" role="status">{message}</p>}
    {error && <p className="ims-inline-warning" role="alert">{error}</p>}
    <section className="ims-list-panel">
      <div className="ims-list-heading"><div><h3>{view === 'approvals' ? 'Pending Registration Queue' : 'Device Records'}</h3><span>{list.length} record(s) visible under your current access scope.</span></div></div>
      {loading ? <div className="ims-empty">Loading device records…</div> : <div className="ims-table-scroll">
        <table className="ims-table"><thead><tr><th>Employee</th><th>Role</th><th>Device / Platform</th><th>Status</th><th>Designation</th><th>Requested</th><th>Last Seen</th><th className="ims-no-print">Authorized Actions</th></tr></thead>
          <tbody>{list.map(row => <tr key={row.id}>
            <td><b>{row.employee_name_snapshot || '—'}</b><small>{row.employee_code_snapshot || '—'}</small></td>
            <td>{row.role_snapshot.toUpperCase()}</td><td>{[row.manufacturer,row.device_model].filter(Boolean).join(' ') || '—'}</td>
            <td><span className={'ims-state ims-state-'+row.status}>{labels[row.status] || row.status}</span></td>
            <td>{row.device_designation}</td><td>{dateTime(row.registration_requested_at)}</td><td>{dateTime(row.last_seen_at)}</td>
            <td className="ims-no-print"><div className="ims-row-actions">{actionsFor(row).map(action=><button key={action.label} type="button" className={action.kind==='danger'?'ims-danger-action':''} disabled={busyId===row.id} onClick={()=>void perform(row,action.operation,action.decision,action.designation)}>{busyId===row.id?'Working…':action.label}</button>)}{!actionsFor(row).length&&<span>—</span>}</div></td>
          </tr>)}</tbody>
        </table>
        {!list.length && <div className="ims-empty">{view === 'approvals' ? 'No pending device approvals are currently visible.' : 'No device records are available in this scope.'}</div>}
      </div>}
    </section>
    <p className="ims-observation">Every decision is validated by the secure backend. A button being visible does not grant permission; unauthorized actions are rejected server-side.</p>
  </section>;
}

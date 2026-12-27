import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import './ims-management.css';

type NativeInfo = {
  installationId:string; manufacturer?:string; deviceModel?:string; osVersion?:string; appVersion?:string;
  batteryPercent?:number|null; isCharging?:boolean; networkType?:string; networkConnected?:boolean;
  internetReachable?:boolean; notificationPermission?:boolean; exactAlarmAllowed?:boolean;
  backgroundRestricted?:boolean; ttsAvailable?:boolean; reminderServiceAvailable?:boolean; voiceLanguage?:'english'|'bangla'|'both'; voiceGender?:'system'|'male'|'female'; lastVoiceTestAt?:string;
};
type OwnDevice = {
  id: string;
  installation_id: string;
  installation_type: string;
  manufacturer: string;
  device_model: string;
  os_version: string;
  app_version: string;
  status: string;
  device_designation: string;
  registration_requested_at: string;
  reviewed_at: string | null;
  activated_at: string | null;
  revoked_at: string | null;
};
const statusLabel: Record<string,string> = {
  pending_asm_review:'Pending ASM Review',
  pending_rsm_decision:'Pending RSM Decision',
  pending_division_manager:'Pending Division Manager',
  pending_admin_exception:'Admin Exception Queue',
  approved_active:'Approved & Active',
  rejected:'Rejected',
  revoked:'Revoked',
  inactive:'Inactive'
};
function installationId() {
  const key = 'sms-ims-installation-id-v1';
  try {
    const saved = window.localStorage.getItem(key);
    if (saved && /^[0-9a-f-]{36}$/i.test(saved)) return saved;
    const generated = crypto.randomUUID();
    window.localStorage.setItem(key, generated);
    return generated;
  } catch {
    return crypto.randomUUID();
  }
}
const dateTime = (value?: string | null) => value ? new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Dhaka'}) : '—';

export default function IMSDeviceRegistration() {
  const [installation, setInstallation] = useState('');
  const [nativeInfo,setNativeInfo] = useState<NativeInfo|null>(null);
  const [requiresNative,setRequiresNative] = useState(false);
  const telemetrySent=useRef('');
  const [devices, setDevices] = useState<OwnDevice[]>([]);
  const [designation,setDesignation] = useState<'primary'|'secondary'>('secondary');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [voiceLanguage,setVoiceLanguage]=useState<'english'|'bangla'|'both'>('both');
  const [voiceGender,setVoiceGender]=useState<'system'|'male'|'female'>('system');

  const load = useCallback(async () => {
    try {
      const raw=window.ImsNative?.getDeviceInfo();
      if(raw){const refreshed=JSON.parse(raw) as NativeInfo;if(refreshed.installationId){setNativeInfo(refreshed);setInstallation(refreshed.installationId);setVoiceLanguage(refreshed.voiceLanguage||'both');setVoiceGender(refreshed.voiceGender||'system');}}
    } catch { /* Keep the last known device diagnostics visible if native refresh fails. */ }
    if (!supabase) { setError('Secure database connection is not configured.'); setLoading(false); return; }
    setLoading(true);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) { setError('Please sign in to register this device.'); setLoading(false); return; }
    const {data:assignments}=await supabase.from('user_scope_assignments').select('role').eq('user_id',userData.user.id).eq('is_active',true);
    setRequiresNative((assignments||[]).some(item=>['so','sales_officer','asm','rsm','region_manager'].includes(item.role)));
    const { data, error: listError } = await supabase.from('ims_device_registry')
      .select('id,installation_id,installation_type,manufacturer,device_model,os_version,app_version,status,device_designation,registration_requested_at,reviewed_at,activated_at,revoked_at')
      .eq('owner_user_id', userData.user.id).order('registration_requested_at',{ascending:false});
    if (listError) setError(listError.message);
    else { const loaded=(data || []) as OwnDevice[]; setDevices(loaded); setDesignation(loaded.some(device=>device.status==='approved_active'&&device.device_designation==='primary')?'secondary':'primary'); setError(''); }
    setLoading(false);
  }, []);

  useEffect(() => {
    let info:NativeInfo|null=null;
    try {
      const raw=window.ImsNative?.getDeviceInfo();
      if(raw){const parsed=JSON.parse(raw) as NativeInfo;if(parsed.installationId)info=parsed;}
    } catch { info=null; }
    setNativeInfo(info);
    setInstallation(info?.installationId||installationId());
    setVoiceLanguage(info?.voiceLanguage||'both');
    setVoiceGender(info?.voiceGender||'system');
    void load();
  }, [load]);

  useEffect(()=>{
    if(!supabase||!nativeInfo)return;
    const device=devices.find(item=>item.installation_id===nativeInfo.installationId&&item.status==='approved_active');
    if(!device||telemetrySent.current===device.id)return;
    telemetrySent.current=device.id;
    void supabase.functions.invoke('ims-device-management',{body:{
      operation:'submit_telemetry',deviceId:device.id,
      batteryPercent:typeof nativeInfo.batteryPercent==='number'?nativeInfo.batteryPercent:undefined,
      isCharging:nativeInfo.isCharging,networkType:nativeInfo.networkType,
      networkConnected:nativeInfo.networkConnected,internetReachable:nativeInfo.internetReachable,
      notificationPermission:nativeInfo.notificationPermission,exactAlarmAllowed:nativeInfo.exactAlarmAllowed,
      backgroundRestricted:nativeInfo.backgroundRestricted,ttsAvailable:nativeInfo.ttsAvailable,
      reminderServiceAvailable:nativeInfo.reminderServiceAvailable,
      osVersion:nativeInfo.osVersion,appVersion:nativeInfo.appVersion
    }});
  },[devices,nativeInfo]);

  const runVoiceTest=()=>{
    if(!window.ImsNative?.testVoiceAlert){setError('Voice testing is available only in the Android app.');return;}
    try{
      const result=JSON.parse(window.ImsNative.testVoiceAlert()||'{}');
      if(result.started!==true)throw new Error('Android could not start the voice test.');
      setMessage('IMS voice test started. Check the notification and listen for the selected language. Refresh this page after the test finishes.');
      setError('');
    }catch(e){setError(e instanceof Error?e.message:'IMS voice test could not start.');}
  };

  const saveVoicePreferences=()=>{
    if(!window.ImsNative?.setVoicePreferences){setError('Voice preferences can only be saved in the Android app.');return;}
    try{
      const result=JSON.parse(window.ImsNative.setVoicePreferences(JSON.stringify({language:voiceLanguage,gender:voiceGender}))||'{}');
      if(result.saved!==true)throw new Error('Android could not save the voice preferences.');
      setMessage('IMS voice preferences saved on this device. Actual voice availability depends on the installed Android TTS engine and language packs.');
      setError('');
      const raw=window.ImsNative.getDeviceInfo();
      if(raw)setNativeInfo(JSON.parse(raw) as NativeInfo);
    }catch(e){setError(e instanceof Error?e.message:'Voice preferences could not be saved.');}
  };

  const currentDevice=devices.find(device=>device.installation_id===installation);
  const setupSteps=[
    {name:'Device Registration',detail:'Registration must be approved before background monitoring.',status:currentDevice?.status==='approved_active'?'Ready':currentDevice?'Needs Attention':'Not Started'},
    {name:'Notification Permission',detail:'Android notifications must be allowed.',status:nativeInfo?.notificationPermission===true?'Ready':nativeInfo?.notificationPermission===false?'Needs Attention':'Not Available'},
    {name:'Exact Alarm Permission',detail:'Exact alarms are required for schedule-aligned checks.',status:nativeInfo?.exactAlarmAllowed===true?'Ready':nativeInfo?.exactAlarmAllowed===false?'Needs Attention':'Not Available'},
    {name:'Battery / Background',detail:'Allow the app to run without battery optimization restrictions.',status:nativeInfo?.backgroundRestricted===false?'Ready':nativeInfo?.backgroundRestricted===true?'Needs Attention':'Not Available'},
    {name:'Voice / Text-to-Speech',detail:'An Android TTS engine and language data must be available.',status:nativeInfo?.ttsAvailable===true?'Ready':nativeInfo?.ttsAvailable===false?'Needs Attention':'Not Available'},
    {name:'Internet / Sync',detail:'Internet access is needed to synchronize with the central IMS service.',status:nativeInfo?.internetReachable===true?'Ready':nativeInfo?.internetReachable===false?'Needs Attention':'Not Available'},
    {name:'Background Reminder Service',detail:'Secure device credentials and background polling must be enabled.',status:nativeInfo?.reminderServiceAvailable===true?'Ready':nativeInfo?.reminderServiceAvailable===false?'Needs Attention':'Not Available'},
    {name:'Test Reminder',detail:'Run a local test to verify the selected Android TTS language and voice.',status:nativeInfo?.lastVoiceTestAt?'Ready':'Needs Attention'}
  ];
  const register = async () => {
    if (!supabase || !installation) return;
    setSubmitting(true); setError(''); setMessage('');
    try {
      let data: any;
      if (nativeInfo) {
        const sessionResult = await supabase.auth.getSession();
        const accessToken = sessionResult.data.session?.access_token;
        if (sessionResult.error || !accessToken) throw new Error('Your secure sign-in session has expired. Please sign in again.');
        const native = window.ImsNative as typeof window.ImsNative & { registerDevice?: (json: string) => string };
        if (typeof native?.registerDevice !== 'function') throw new Error('Secure native device registration is unavailable. Please update the Android app.');
        const raw = native.registerDevice(JSON.stringify({
          supabaseUrl: import.meta.env.VITE_SUPABASE_URL,
          anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          accessToken,
          manufacturer: nativeInfo.manufacturer || 'Android',
          deviceModel: nativeInfo.deviceModel || 'Android device',
          osVersion: nativeInfo.osVersion || '',
          appVersion: nativeInfo.appVersion || '',
          designation
        }));
        data = JSON.parse(raw || '{}');
      } else {
        const result = await supabase.functions.invoke('ims-device-management', {
          body: {
            operation: 'request_registration',
            installationId: installation,
            installationType: 'web_browser',
            manufacturer: 'Browser',
            deviceModel: 'Web App Installation',
            osVersion: navigator.userAgent.slice(0, 120),
            appVersion: 'Web',
            designation
          }
        });
        if (result.error) throw result.error;
        data = result.data;
      }
      if (data?.error) throw new Error(data.error);
      setMessage(data?.alreadyRegistered ? 'This installation already has a registration record.' : 'Device registration request submitted successfully.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Device registration could not be submitted.');
    } finally { setSubmitting(false); }
  };

  return <section className="ims-management-page">
    <header className="ims-page-heading"><div><span className="ims-eyebrow">IMS UNIFIED INTELLIGENT MANAGEMENT SYSTEM</span><h2>Device Registration</h2><p>Register each app installation separately and track its approval status.</p></div>
      <div className="ims-toolbar ims-no-print"><button type="button" onClick={() => void load()} disabled={loading}>↻ Refresh</button></div>
    </header>
    <section className="ims-detail-card">
      <h3>Register This Installation</h3>
      <p className="ims-observation">{nativeInfo?'Native Android installation detected. A random installation ID and available device diagnostics are collected.':requiresNative?'SO, ASM and RSM accounts must register from the native Android app. Browser registration is not accepted.':'This web browser installation has limited metadata.'}</p>
      <dl>
        <div><dt>Installation ID</dt><dd>{installation || 'Preparing…'}</dd></div>
        <div><dt>Registration Method</dt><dd>{nativeInfo?'Native Android installation':'Web browser installation'}</dd></div>
        <div><dt>Device Metadata</dt><dd>{nativeInfo?'Manufacturer, model, OS, battery, network and alert permissions where available':'Limited browser metadata only'}</dd></div>
      </dl>
      <div className="ims-policy-controls ims-no-print"><label>Device Designation<select value={designation} onChange={event=>setDesignation(event.target.value as 'primary'|'secondary')}><option value="primary">Primary Device</option><option value="secondary">Secondary Device</option></select></label></div>
      <div className="ims-toolbar ims-no-print" style={{marginTop:10}}>
        <button type="button" onClick={() => void register()} disabled={submitting || !installation || (requiresNative && !nativeInfo)}>{submitting ? 'Submitting…' : 'Register This Device'}</button>
      </div>
      {message && <p className="ims-success" role="status">{message}</p>}
      {error && <p className="ims-inline-warning" role="alert">{error}</p>}
    </section>
    <section className="ims-list-panel">
      <div className="ims-list-heading"><div><h3>Device Setup Checklist</h3><span>Complete the required Android permissions and background checks before enabling voice reminders.</span></div></div>
      <div className="ims-policy-controls">
        <label>Voice Language<select value={voiceLanguage} onChange={e=>setVoiceLanguage(e.target.value as 'english'|'bangla'|'both')}><option value="bangla">Bangla</option><option value="english">English</option><option value="both">Bangla + English</option></select></label>
        <label>Voice Type<select value={voiceGender} onChange={e=>setVoiceGender(e.target.value as 'system'|'male'|'female')}><option value="system">System Default</option><option value="male">Male (if installed)</option><option value="female">Female (if installed)</option></select></label>
        <button type="button" onClick={saveVoicePreferences} disabled={!window.ImsNative}>Save Voice Preferences</button>
        <button type="button" onClick={runVoiceTest} disabled={!window.ImsNative}>Test Voice Alert</button>
      </div>
      <p className="ims-policy-notes">Male / female selection is a preference request. Android uses the matching voice only when the installed TTS engine exposes it; otherwise it falls back to the engine default.</p>
      <div className="ims-table-scroll"><table className="ims-table"><thead><tr><th>Setup Step</th><th>Requirement</th><th>Status</th></tr></thead><tbody>
        {setupSteps.map(step=><tr key={step.name}><td><b>{step.name}</b></td><td>{step.detail}</td><td><span className={'ims-state ims-state-'+step.status.toLowerCase().replace(/ /g,'-')}>{step.status}</span></td></tr>)}
      </tbody></table></div>
    </section>
    <section className="ims-list-panel">
      <div className="ims-list-heading"><div><h3>My Registered Devices</h3><span>Only device records belonging to the signed-in user are displayed.</span></div></div>
      {loading ? <div className="ims-empty">Loading your device registrations…</div> : <div className="ims-table-scroll">
        <table className="ims-table"><thead><tr><th>Device</th><th>Installation ID</th><th>Platform</th><th>Designation</th><th>Status</th><th>Requested</th><th>Reviewed</th><th>Activated</th></tr></thead>
          <tbody>{devices.map(device => <tr key={device.id}><td>{[device.manufacturer,device.device_model].filter(Boolean).join(' ') || 'Unknown'}</td><td>{device.installation_id}</td><td>{device.installation_type}</td><td>{device.device_designation}</td><td><span className={'ims-state ims-state-'+device.status}>{statusLabel[device.status] || device.status}</span></td><td>{dateTime(device.registration_requested_at)}</td><td>{dateTime(device.reviewed_at)}</td><td>{dateTime(device.activated_at)}</td></tr>)}</tbody>
        </table>
        {!devices.length && <div className="ims-empty">No device registration records found for this account.</div>}
      </div>}
    </section>
  </section>;
}

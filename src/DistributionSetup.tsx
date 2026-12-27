import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Plus, RefreshCw, ShieldCheck, Users, KeyRound, Hash } from 'lucide-react';
import { supabase } from './lib/supabase';
import ManualSupplyChainMasterSetup from './ManualSupplyChainMasterSetup';

type OrgUnit = { id: string; parent_id: string | null; unit_type: string; name: string; code: string };
type Depot = { id: string; location_code: string; location_name: string };
type Distributor = { id: string; db_id: string; db_name: string; db_code: string; login_id: string; db_type: string; db_mobile_number: string; assigned_depot_location_id: string; is_active: boolean; created_at: string };
type CodeStatus = { configured: boolean; next_code: string | null };
const DB_TYPES = ['General Distributor','Commission Distributor','Wholesale Distributor','Export','Corporate','Chain Shop','Institutional Distributor','Sub-Distributor','E-commerce Distributor','Project & Tender Distributor','Exclusive Distributor','Regional Distributor'];
const blank = { division_unit_id:'',region_unit_id:'',area_unit_id:'',db_point_area_unit_id:'',assigned_depot_location_id:'',db_id:'',db_name:'',db_type:'',db_address:'',db_mobile_number:'' };

export default function DistributionSetup() {
  const [units,setUnits]=useState<OrgUnit[]>([]);
  const [depots,setDepots]=useState<Depot[]>([]);
  const [rows,setRows]=useState<Distributor[]>([]);
  const [form,setForm]=useState(blank);
  const [showForm,setShowForm]=useState(false);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [codeStatus,setCodeStatus]=useState<CodeStatus>({configured:false,next_code:null});
  const [showConfig,setShowConfig]=useState(false);
  const [startingCode,setStartingCode]=useState('');
  const [commonPassword,setCommonPassword]=useState('');
  const [configSaving,setConfigSaving]=useState(false);

  const divisions=useMemo(()=>units.filter(x=>x.unit_type==='division'),[units]);
  const regions=useMemo(()=>units.filter(x=>x.unit_type==='region'&&x.parent_id===form.division_unit_id),[units,form.division_unit_id]);
  const areas=useMemo(()=>units.filter(x=>x.unit_type==='asm_area'&&x.parent_id===form.region_unit_id),[units,form.region_unit_id]);
  const dbPoints=useMemo(()=>units.filter(x=>x.unit_type==='db_point'&&x.parent_id===form.area_unit_id),[units,form.area_unit_id]);

  const load=async()=>{
    if(!supabase){setError('Supabase is not configured.');setLoading(false);return;}
    setLoading(true);setError('');
    const [u,d,r]=await Promise.all([
      supabase.from('org_units').select('id,parent_id,unit_type,name,code').eq('is_active',true).order('name'),
      supabase.from('supply_chain_locations').select('id,location_code,location_name').eq('location_type','depot').eq('is_active',true).order('location_name'),
      supabase.from('supply_chain_distributors').select('id,db_id,db_name,db_code,login_id,db_type,db_mobile_number,assigned_depot_location_id,is_active,created_at').order('created_at',{ascending:false}).limit(500)
    ]);
    if(u.error||d.error||r.error){setError([u.error?.message,d.error?.message,r.error?.message].filter(Boolean).join(' · '));}
    else {setUnits((u.data||[]) as OrgUnit[]);setDepots((d.data||[]) as Depot[]);setRows((r.data||[]) as Distributor[]);}
    try {
      const {data,error:statusError}=await supabase.functions.invoke('distribution-setup',{body:{mode:'status'}});
      if(!statusError&&data?.success)setCodeStatus({configured:Boolean(data.configured),next_code:data.next_code||null});
    } catch { /* Status remains unavailable until the Edge Function is deployed. */ }
    setLoading(false);
  };
  useEffect(()=>{void load();},[]);

  const update=(key:keyof typeof blank,value:string)=>{
    setForm(current=>({...current,[key]:value,
      ...(key==='division_unit_id'?{region_unit_id:'',area_unit_id:'',db_point_area_unit_id:''}:{}),
      ...(key==='region_unit_id'?{area_unit_id:'',db_point_area_unit_id:''}:{}),
      ...(key==='area_unit_id'?{db_point_area_unit_id:''}:{})
    }));
  };
  const submit=async(event:FormEvent)=>{
    event.preventDefault();setError('');setSuccess('');
    if(!supabase)return;
    setSaving(true);
    try{
      const {data,error:invokeError}=await supabase.functions.invoke('distribution-setup',{body:{mode:'create',...form}});
      if(invokeError)throw invokeError;
      if(data?.error)throw new Error(data.error);
      setSuccess('Distributor master data and login account created. Login ID: '+data.login_id);
      setForm(blank);setShowForm(false);await load();
    }catch(e){setError(e instanceof Error?e.message:'Could not save Distributor setup.');}
    finally{setSaving(false);}
  };
  const saveConfig=async(event:FormEvent)=>{
    event.preventDefault();setError('');setSuccess('');
    if(!supabase)return;
    if(!/^\d{6,30}$/.test(startingCode)){setError('Starting Number must contain at least 6 digits (maximum 30).');return;}
    if(commonPassword.length<10||commonPassword.length>128){setError('Common Password must contain 10–128 characters.');return;}
    setConfigSaving(true);
    try{
      const {data,error:invokeError}=await supabase.functions.invoke('distribution-setup',{body:{mode:'configure',starting_code:startingCode,common_password:commonPassword}});
      if(invokeError)throw invokeError;
      if(data?.error)throw new Error(data.error);
      setCodeStatus({configured:true,next_code:data.next_code||startingCode});
      setCommonPassword('');setShowConfig(false);
      setSuccess('DB Code sequence and Common Distributor Password have been securely configured.');
    }catch(e){setError(e instanceof Error?e.message:'Could not save Distributor configuration.');}
    finally{setConfigSaving(false);}
  };

  return <main className="secondary-page distribution-setup-page">\n    <ManualSupplyChainMasterSetup />
    <section className="supply-chain-heading"><div><span className="supply-chain-eyebrow">ADMINISTRATION · DISTRIBUTOR MASTER</span><h2>Distribution Setup</h2><p>Assign each Distributor to its organization hierarchy and permanent Central Depot, then create its secure Login ID.</p></div><button type="button" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Refresh</button></section>
    <section className="supply-chain-summary"><article><span>TOTAL DISTRIBUTORS</span><strong>{rows.length}</strong></article><article><span>ACTIVE ACCOUNTS</span><strong>{rows.filter(x=>x.is_active).length}</strong></article><article><span>ASSIGNED DEPOTS</span><strong>{new Set(rows.map(x=>x.assigned_depot_location_id)).size}</strong></article><article><span>NEXT DB CODE</span><strong>{codeStatus.next_code||'NOT SET'}</strong></article></section>
    <section className="supply-chain-register">
      <div className="supply-chain-register-head"><div><h3>Distributor Directory</h3><p>DB Code is generated automatically and is also the Distributor Login ID.</p></div><div className="distribution-action-group"><button type="button" className="distribution-config-button" onClick={()=>{setError('');setSuccess('');setShowConfig(true);}}><KeyRound size={15}/> Code & Password Settings</button><button type="button" onClick={()=>{setError('');setSuccess('');setShowForm(true);}} disabled={!codeStatus.configured}><Plus size={15}/> Add Distributor</button></div></div>
      {!codeStatus.configured&&<div className="supply-chain-error"><AlertCircle size={16}/>Configure the starting DB Code and Common Password before adding a Distributor.</div>}
      {success&&<div className="supply-chain-notice"><CheckCircle2 size={17}/><strong>{success}</strong></div>}
      {error&&<div className="supply-chain-error"><AlertCircle size={16}/>{error}</div>}
      {loading?<div className="supply-chain-empty">Loading Distributor directory…</div>:rows.length===0?<div className="supply-chain-empty"><Users size={24}/><strong>No Distributor records yet</strong><span>Configure DB Code and Common Password, then use Add Distributor.</span></div>:
      <div className="supply-chain-table-wrap"><table className="supply-chain-table"><thead><tr><th>DB ID</th><th>DB NAME</th><th>DB TYPE</th><th>DB CODE / LOGIN ID</th><th>MOBILE</th><th>STATUS</th><th>CREATED</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.db_id}</td><td><strong>{row.db_name}</strong></td><td>{row.db_type}</td><td>{row.db_code}</td><td>{row.db_mobile_number}</td><td><span className={'supply-chain-status '+(row.is_active?'status-delivery_pending':'status-cancelled')}>{row.is_active?'Active':'Inactive'}</span></td><td>{new Date(row.created_at).toLocaleDateString('en-GB')}</td></tr>)}</tbody></table></div>}
    </section>
    {showConfig&&<div className="distribution-dialog-backdrop" role="presentation"><form className="distribution-dialog" role="dialog" aria-modal="true" onSubmit={saveConfig}>
      <header><div><span className="supply-chain-eyebrow">SYSTEM CONFIGURATION</span><h3>DB Code & Common Password</h3><p>Set the first numeric DB Code and one shared initial password for new Distributor accounts.</p></div><button type="button" aria-label="Close" onClick={()=>setShowConfig(false)} disabled={configSaving}>×</button></header>
      <div className="distribution-form-grid">
        <label><span><Hash size={14}/> Starting DB Code</span><input required inputMode="numeric" pattern="[0-9]{6,30}" minLength={6} maxLength={30} value={startingCode} onChange={e=>setStartingCode(e.target.value)} placeholder="Example: 520001"/><small>Minimum 6 digits. The first new Distributor receives this exact number; each next account increments by 1.</small></label>
        <label><span><KeyRound size={14}/> Common Initial Password</span><input required type="password" minLength={10} maxLength={128} autoComplete="new-password" value={commonPassword} onChange={e=>setCommonPassword(e.target.value)} placeholder="Set common password"/><small>Applied to new Distributor accounts across all sectors. Password is encrypted before storage and never displayed again.</small></label>
      </div>
      <div className="distribution-dialog-note"><ShieldCheck size={16}/><span>Changing the Starting DB Code resets the next code. Choose a number that does not overlap existing Employee IDs or Distributor codes. Existing accounts and passwords are not changed.</span></div>
      <footer><button type="button" className="secondary-action" onClick={()=>setShowConfig(false)} disabled={configSaving}>Cancel</button><button type="submit" disabled={configSaving}>{configSaving?'Saving Secure Settings…':'Save Configuration'}</button></footer>
    </form></div>}
    {showForm&&<div className="distribution-dialog-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setShowForm(false);}}>
      <form className="distribution-dialog" role="dialog" aria-modal="true" onSubmit={submit}>
        <header><div><span className="supply-chain-eyebrow">NEW DISTRIBUTOR</span><h3>Distribution Setup Form</h3><p>Select the organization mapping and enter Distributor master details.</p></div><button type="button" aria-label="Close" onClick={()=>setShowForm(false)} disabled={saving}>×</button></header>
        <div className="distribution-form-grid">
          <label>Division<select required value={form.division_unit_id} onChange={e=>update('division_unit_id',e.target.value)}><option value="">Select Division</option>{divisions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Region<select required value={form.region_unit_id} onChange={e=>update('region_unit_id',e.target.value)} disabled={!form.division_unit_id}><option value="">Select Region</option>{regions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Area<select required value={form.area_unit_id} onChange={e=>update('area_unit_id',e.target.value)} disabled={!form.region_unit_id}><option value="">Select Area</option>{areas.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>DB Point Area<select required value={form.db_point_area_unit_id} onChange={e=>update('db_point_area_unit_id',e.target.value)} disabled={!form.area_unit_id}><option value="">Select DB Point Area</option>{dbPoints.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Assigned Central Depot<select required value={form.assigned_depot_location_id} onChange={e=>update('assigned_depot_location_id',e.target.value)}><option value="">Select Central Depot</option>{depots.map(x=><option key={x.id} value={x.id}>{x.location_name} ({x.location_code})</option>)}</select></label>
          <label>DB Type<select required value={form.db_type} onChange={e=>update('db_type',e.target.value)}><option value="">Select DB Type</option>{DB_TYPES.map(type=><option key={type} value={type}>{type}</option>)}</select></label>
          <label>DB ID<input required value={form.db_id} onChange={e=>update('db_id',e.target.value)} maxLength={40}/></label>
          <label>DB Name<input required value={form.db_name} onChange={e=>update('db_name',e.target.value)} maxLength={120}/></label>
          <label>DB Address<input required value={form.db_address} onChange={e=>update('db_address',e.target.value)} maxLength={300}/></label>
          <label>DB Mobile Number<input required type="tel" value={form.db_mobile_number} onChange={e=>update('db_mobile_number',e.target.value)} maxLength={20}/></label>
        </div>
        <div className="distribution-dialog-note"><ShieldCheck size={16}/><span>DB Code and Login ID are generated together by the database. The configured Common Password is applied automatically. Duplicate DB IDs and codes are blocked.</span></div>
        <footer><button type="button" className="secondary-action" onClick={()=>setShowForm(false)} disabled={saving}>Cancel</button><button type="submit" disabled={saving}>{saving?'Creating Account…':'Submit & Create Login'}</button></footer>
      </form>
    </div>}
  </main>;
}

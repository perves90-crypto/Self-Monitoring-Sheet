import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Plus, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { supabase } from './lib/supabase';

type OrgUnit = { id: string; parent_id: string | null; unit_type: string; name: string; code: string };
type Depot = { id: string; location_code: string; location_name: string };
type Distributor = { id: string; db_id: string; db_name: string; db_code: string; login_id: string; db_mobile_number: string; assigned_depot_location_id: string; is_active: boolean; created_at: string };

const blank = { division_unit_id:'',region_unit_id:'',area_unit_id:'',db_point_area_unit_id:'',assigned_depot_location_id:'',db_id:'',db_name:'',db_code:'',db_address:'',db_mobile_number:'',login_id:'',initial_password:'' };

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

  const divisions=useMemo(()=>units.filter(x=>x.unit_type==='zone'),[units]);
  const regions=useMemo(()=>units.filter(x=>x.unit_type==='region'&&x.parent_id===form.division_unit_id),[units,form.division_unit_id]);
  const areas=useMemo(()=>units.filter(x=>x.unit_type==='asm_area'&&x.parent_id===form.region_unit_id),[units,form.region_unit_id]);
  const dbPoints=useMemo(()=>units.filter(x=>x.unit_type==='db_point'&&x.parent_id===form.area_unit_id),[units,form.area_unit_id]);

  const load=async()=>{
    if(!supabase){setError('Supabase is not configured.');setLoading(false);return;}
    setLoading(true);setError('');
    const [u,d,r]=await Promise.all([
      supabase.from('org_units').select('id,parent_id,unit_type,name,code').eq('is_active',true).order('name'),
      supabase.from('supply_chain_locations').select('id,location_code,location_name').eq('location_type','depot').eq('is_active',true).order('location_name'),
      supabase.from('supply_chain_distributors').select('id,db_id,db_name,db_code,login_id,db_mobile_number,assigned_depot_location_id,is_active,created_at').order('created_at',{ascending:false}).limit(500)
    ]);
    if(u.error||d.error||r.error){setError([u.error?.message,d.error?.message,r.error?.message].filter(Boolean).join(' · '));}
    else {setUnits((u.data||[]) as OrgUnit[]);setDepots((d.data||[]) as Depot[]);setRows((r.data||[]) as Distributor[]);}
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
      const {data,error:invokeError}=await supabase.functions.invoke('distribution-setup',{body:form});
      if(invokeError)throw invokeError;
      if(data?.error)throw new Error(data.error);
      setSuccess('Distributor master data and login account created successfully.');
      setForm(blank);setShowForm(false);await load();
    }catch(e){setError(e instanceof Error?e.message:'Could not save Distributor setup.');}
    finally{setSaving(false);}
  };

  return <main className="secondary-page distribution-setup-page">
    <section className="supply-chain-heading"><div><span className="supply-chain-eyebrow">ADMINISTRATION · DISTRIBUTOR MASTER</span><h2>Distribution Setup</h2><p>Assign each Distributor to its organization hierarchy and permanent Central Depot, then create its secure Login ID.</p></div><button type="button" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Refresh</button></section>
    <section className="supply-chain-summary"><article><span>TOTAL DISTRIBUTORS</span><strong>{rows.length}</strong></article><article><span>ACTIVE ACCOUNTS</span><strong>{rows.filter(x=>x.is_active).length}</strong></article><article><span>ASSIGNED DEPOTS</span><strong>{new Set(rows.map(x=>x.assigned_depot_location_id)).size}</strong></article><article><span>SETUP ACCESS</span><strong>ADMIN</strong></article></section>
    <section className="supply-chain-register">
      <div className="supply-chain-register-head"><div><h3>Distributor Directory</h3><p>Duplicate DB IDs, DB Codes and Login IDs are blocked centrally.</p></div><button type="button" onClick={()=>{setError('');setSuccess('');setShowForm(true);}}><Plus size={15}/> Add Distributor</button></div>
      {success&&<div className="supply-chain-notice"><CheckCircle2 size={17}/><strong>{success}</strong></div>}
      {error&&<div className="supply-chain-error"><AlertCircle size={16}/>{error}</div>}
      {loading?<div className="supply-chain-empty">Loading Distributor directory…</div>:rows.length===0?<div className="supply-chain-empty"><Users size={24}/><strong>No Distributor records yet</strong><span>Use Add Distributor to create the first centrally managed Distributor account.</span></div>:
      <div className="supply-chain-table-wrap"><table className="supply-chain-table"><thead><tr><th>DB ID</th><th>DB NAME</th><th>DB CODE</th><th>LOGIN ID</th><th>MOBILE</th><th>STATUS</th><th>CREATED</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.db_id}</td><td><strong>{row.db_name}</strong></td><td>{row.db_code}</td><td>{row.login_id}</td><td>{row.db_mobile_number}</td><td><span className={'supply-chain-status '+(row.is_active?'status-delivery_pending':'status-cancelled')}>{row.is_active?'Active':'Inactive'}</span></td><td>{new Date(row.created_at).toLocaleDateString('en-GB')}</td></tr>)}</tbody></table></div>}
    </section>
    {showForm&&<div className="distribution-dialog-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setShowForm(false);}}>
      <form className="distribution-dialog" role="dialog" aria-modal="true" onSubmit={submit}>
        <header><div><span className="supply-chain-eyebrow">NEW DISTRIBUTOR</span><h3>Distribution Setup Form</h3><p>All fields are required. Select each level from the dropdown list.</p></div><button type="button" aria-label="Close" onClick={()=>setShowForm(false)} disabled={saving}>×</button></header>
        <div className="distribution-form-grid">
          <label>Division<select required value={form.division_unit_id} onChange={e=>update('division_unit_id',e.target.value)}><option value="">Select Division</option>{divisions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Region<select required value={form.region_unit_id} onChange={e=>update('region_unit_id',e.target.value)} disabled={!form.division_unit_id}><option value="">Select Region</option>{regions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Area<select required value={form.area_unit_id} onChange={e=>update('area_unit_id',e.target.value)} disabled={!form.region_unit_id}><option value="">Select Area</option>{areas.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>DB Point Area<select required value={form.db_point_area_unit_id} onChange={e=>update('db_point_area_unit_id',e.target.value)} disabled={!form.area_unit_id}><option value="">Select DB Point Area</option>{dbPoints.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Assigned Central Depot<select required value={form.assigned_depot_location_id} onChange={e=>update('assigned_depot_location_id',e.target.value)}><option value="">Select Central Depot</option>{depots.map(x=><option key={x.id} value={x.id}>{x.location_name} ({x.location_code})</option>)}</select></label>
          <label>DB ID<input required value={form.db_id} onChange={e=>update('db_id',e.target.value)} maxLength={40}/></label>
          <label>DB Name<input required value={form.db_name} onChange={e=>update('db_name',e.target.value)} maxLength={120}/></label>
          <label>DB Code<input required value={form.db_code} onChange={e=>update('db_code',e.target.value)} maxLength={40}/></label>
          <label>DB Address<input required value={form.db_address} onChange={e=>update('db_address',e.target.value)} maxLength={300}/></label>
          <label>DB Mobile Number<input required type="tel" value={form.db_mobile_number} onChange={e=>update('db_mobile_number',e.target.value)} maxLength={20}/></label>
          <label>Login ID<input required value={form.login_id} onChange={e=>update('login_id',e.target.value)} minLength={3} maxLength={32} pattern="[A-Za-z0-9_-]+" autoComplete="off"/></label>
          <label>Initial Password<input required type="password" value={form.initial_password} onChange={e=>update('initial_password',e.target.value)} minLength={10} maxLength={128} autoComplete="new-password"/><small>Use at least 10 characters. Share it with the Distributor securely.</small></label>
        </div>
        <div className="distribution-dialog-note"><ShieldCheck size={16}/><span>Account creation uses the existing Employee ID login service. Passwords are never stored in the Distributor master table. Duplicate IDs and codes are blocked by database constraints.</span></div>
        <footer><button type="button" className="secondary-action" onClick={()=>setShowForm(false)} disabled={saving}>Cancel</button><button type="submit" disabled={saving}>{saving?'Creating Account…':'Submit & Create Login'}</button></footer>
      </form>
    </div>}
  </main>;
}

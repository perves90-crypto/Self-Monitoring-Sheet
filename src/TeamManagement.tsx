import { useEffect, useMemo, useRef, useState } from 'react';
import { Users, Search, Plus, Pencil, Eye, UserX, UserCheck, X, Download, Upload } from 'lucide-react';
import * as XLSX from 'xlsx';
import ExportScopeFilters from './ExportScopeFilters';
import { emptyExportScope, exportSingleSheetXlsx, filterExportRows, type ExportScopeSelection } from './domain/exportScope';

type Member = {
  id: string; name: string; employeeId: string; role: string; accessScope: string;
  zone: string; division: string; region: string; area: string; dbPoint: string;
  status: 'Active'|'Inactive'; loginId: string; mobile: string; email: string;
  joiningDate: string; reportingParentType: string; reportingParentName: string; remarks: string;
};
const STORAGE_KEY='sms-team-directory-v2';
const initialMembers: Member[] = [
 {id:'1',name:'Atikul Alam Rahat',employeeId:'5206',role:'SO',accessScope:'Own Data',zone:'WEST',division:'Khulna',region:'Jashore',area:'Jashore Sadar',dbPoint:'Jashore Main',status:'Active',loginId:'',mobile:'',email:'',joiningDate:'',reportingParentType:'Area',reportingParentName:'',remarks:''},
 {id:'2',name:'Shagor Ahmed',employeeId:'5207',role:'SO',accessScope:'Own Data',zone:'WEST',division:'Khulna',region:'Jashore',area:'Gangni',dbPoint:'Gangni DB',status:'Active',loginId:'',mobile:'',email:'',joiningDate:'',reportingParentType:'Area',reportingParentName:'',remarks:''},
 {id:'3',name:'Chonchol Islam',employeeId:'5208',role:'SO',accessScope:'Own Data',zone:'WEST',division:'Khulna',region:'Jashore',area:'Meherpur',dbPoint:'Meherpur DB',status:'Inactive',loginId:'',mobile:'',email:'',joiningDate:'',reportingParentType:'Area',reportingParentName:'',remarks:''},
 {id:'4',name:'Rahim Uddin',employeeId:'4102',role:'ASM',accessScope:'Assigned Area',zone:'WEST',division:'Khulna',region:'Jashore',area:'Jashore Sadar',dbPoint:'',status:'Active',loginId:'',mobile:'',email:'',joiningDate:'',reportingParentType:'Region',reportingParentName:'',remarks:''},
 {id:'5',name:'Karim Hasan',employeeId:'3101',role:'RSM',accessScope:'Assigned Region',zone:'WEST',division:'Khulna',region:'Jashore',area:'',dbPoint:'',status:'Active',loginId:'',mobile:'',email:'',joiningDate:'',reportingParentType:'Division',reportingParentName:'',remarks:''}
];
const empty: Member = {id:'',name:'',employeeId:'',role:'SO',accessScope:'Own Data',zone:'',division:'',region:'',area:'',dbPoint:'',status:'Active',loginId:'',mobile:'',email:'',joiningDate:'',reportingParentType:'',reportingParentName:'',remarks:''};
function readMembers():Member[]{try{const raw=localStorage.getItem(STORAGE_KEY);if(!raw)return initialMembers;const parsed=JSON.parse(raw);return Array.isArray(parsed)?parsed:initialMembers}catch{return initialMembers}}
const cleanText=(v:unknown)=>String(v??'').trim();
const unique=(values:string[])=>[...new Set(values.map(cleanText).filter(v=>v&&v!=='—'))].sort((a,b)=>a.localeCompare(b));
function cell(row:Record<string,unknown>,...names:string[]){const key=Object.keys(row).find(k=>names.some(n=>k.trim().toLowerCase()===n.toLowerCase()));return key?cleanText(row[key]):''}
function fromWorkbookRow(row:Record<string,unknown>,index:number):Member{
 const employeeId=cell(row,'Employee ID','Employee Code');
 return {id:employeeId||'import-'+index,name:cell(row,'Full Name','Name'),employeeId,role:cell(row,'Designation','Role')||'SO',accessScope:cell(row,'Access Scope'),zone:cell(row,'Zone'),division:cell(row,'Division'),region:cell(row,'Region'),area:cell(row,'Area'),dbPoint:cell(row,'DB Point'),status:/inactive|disabled/i.test(cell(row,'Account Status','Status'))?'Inactive':'Active',loginId:cell(row,'Login ID'),mobile:cell(row,'Mobile Number','Mobile'),email:cell(row,'Email (Optional)','Email'),joiningDate:cell(row,'Joining Date'),reportingParentType:cell(row,'Reporting Parent Type'),reportingParentName:cell(row,'Reporting Parent Name'),remarks:cell(row,'Remarks')};
}
export default function TeamManagement(){
 const [members,setMembers]=useState<Member[]>(readMembers);
 const [query,setQuery]=useState(''); const [role,setRole]=useState('All Designations'); const [region,setRegion]=useState('All Regions'); const [status,setStatus]=useState('All Status');
 const [scope,setScope]=useState<ExportScopeSelection>(emptyExportScope);
 const [modal,setModal]=useState<'add'|'edit'|'view'|null>(null); const [draft,setDraft]=useState<Member>(empty); const [notice,setNotice]=useState('');
 const fileRef=useRef<HTMLInputElement>(null);
 useEffect(()=>{try{localStorage.setItem(STORAGE_KEY,JSON.stringify(members))}catch{setNotice('Unable to save the directory. Browser storage may be full.')}},[members]);
 const baseFiltered=useMemo(()=>members.filter(m=>(role==='All Designations'||m.role===role)&&(region==='All Regions'||m.region===region)&&(status==='All Status'||m.status===status)&&[m.name,m.employeeId,m.area,m.dbPoint,m.mobile].join(' ').toLowerCase().includes(query.toLowerCase())),[members,role,region,status,query]);
 const filtered=useMemo(()=>filterExportRows(baseFiltered,scope),[baseFiltered,scope]);
 const active=members.filter(m=>m.status==='Active').length;
 const zones=unique(members.map(m=>m.zone));
 const divisions=unique(members.filter(m=>!draft.zone||m.zone===draft.zone).map(m=>m.division));
 const regions=unique(members.filter(m=>(!draft.zone||m.zone===draft.zone)&&(!draft.division||m.division===draft.division)).map(m=>m.region));
 const areas=unique(members.filter(m=>(!draft.region||m.region===draft.region)&&(!draft.division||m.division===draft.division)).map(m=>m.area));
 const dbPoints=unique(members.filter(m=>(!draft.region||m.region===draft.region)&&(!draft.area||m.area===draft.area)).map(m=>m.dbPoint));
 const designations=unique([...members.map(m=>m.role),'SO','ASM','ASI','RSM','RSI','Sales Manager','DSM','AGM','NSM','GM','DGM','Head of Sales','MIS','Admin','IT']);
 const open=(kind:'add'|'edit'|'view',member?:Member)=>{setNotice('');setDraft(member?{...member}:{...empty,id:crypto.randomUUID()});setModal(kind)};
 const save=()=>{const clean={...draft,name:draft.name.trim(),employeeId:draft.employeeId.trim()};if(!clean.name||!clean.employeeId){setNotice('Full Name and Employee ID are required.');return}if(members.some(m=>m.employeeId.toLowerCase()===clean.employeeId.toLowerCase()&&m.id!==clean.id)){setNotice('This Employee ID is already assigned to another team member.');return}if(clean.role.toUpperCase()==='SO'&&(!clean.region||!clean.area)){setNotice('For a Sales Officer, Region and Area are required.');return}setMembers(prev=>modal==='edit'?prev.map(m=>m.id===clean.id?clean:m):[clean,...prev]);setModal(null)};
 const toggle=(m:Member)=>setMembers(prev=>prev.map(x=>x.id===m.id?{...x,status:x.status==='Active'?'Inactive':'Active'}:x));
 const importWorkbook=async(file?:File)=>{if(!file)return;setNotice('');try{const bytes=await file.arrayBuffer();const book=XLSX.read(bytes,{type:'array',cellDates:true});const sheet=book.Sheets['All Users']||book.Sheets[book.SheetNames[0]];if(!sheet)throw new Error('No worksheet found.');const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:''});const imported=rows.map(fromWorkbookRow).filter(m=>m.employeeId&&m.name);if(!imported.length)throw new Error('No valid employee rows found. Check the Employee ID and Full Name columns.');const ids=new Set<string>();for(const m of imported){if(ids.has(m.employeeId))throw new Error('Duplicate Employee ID found: '+m.employeeId);ids.add(m.employeeId)}setMembers(imported);setNotice('Imported '+imported.length+' employee records from '+file.name+'. Saved in this browser preview only.');}catch(e){setNotice(e instanceof Error?e.message:'Unable to import this workbook.')}finally{if(fileRef.current)fileRef.current.value=''}};
 const exportCsv=()=>exportSingleSheetXlsx('team-management.xlsx','Team Directory',['Employee ID','Name','Designation','Zone','Division','Region','Area','DB Point','Access Scope','Status'],filtered.map(m=>[m.employeeId,m.name,m.role,m.zone,m.division,m.region,m.area,m.dbPoint,m.accessScope,m.status]),{'Regions':scope.regions.join(', '),'Areas':scope.areas.join(', '),'SO / Employee IDs':scope.employees.join(', ')});
 const setLocation=(field:keyof Member,value:string)=>{if(field==='zone')setDraft({...draft,zone:value,division:'',region:'',area:'',dbPoint:''});else if(field==='division')setDraft({...draft,division:value,region:'',area:'',dbPoint:''});else if(field==='region'){const parent=members.find(m=>m.region===value);setDraft({...draft,region:value,zone:parent?.zone||draft.zone,division:parent?.division||draft.division,area:'',dbPoint:''})}else if(field==='area')setDraft({...draft,area:value,dbPoint:''});else setDraft({...draft,dbPoint:value})};
 return <main className="secondary-page team-page">
  <section className="team-head"><div><h2>Team Management</h2><p>Manage employee directory and organizational assignments</p></div><div className="team-row-actions"><input ref={fileRef} type="file" accept=".xlsx,.xls" hidden onChange={e=>void importWorkbook(e.target.files?.[0])}/><button className="team-export" onClick={()=>fileRef.current?.click()}><Upload size={12}/> Import Excel</button><button className="team-primary" onClick={()=>open('add')}><Plus size={13}/> Add Member</button></div></section>
  <section className="team-stats"><article><Users/><span>Total Members</span><strong>{members.length}</strong></article><article><UserCheck/><span>Active Members</span><strong>{active}</strong></article><article><UserX/><span>Inactive Members</span><strong>{members.length-active}</strong></article><article><Users/><span>Filtered Results</span><strong>{filtered.length}</strong></article></section>
  <section className="team-panel"><div className="team-filters"><label className="team-search"><Search size={13}/><input placeholder="Search name, ID, area or DB point" value={query} onChange={e=>setQuery(e.target.value)}/></label><select value={role} onChange={e=>setRole(e.target.value)}><option>All Designations</option>{unique(members.map(m=>m.role)).map(x=><option key={x}>{x}</option>)}</select><select value={region} onChange={e=>setRegion(e.target.value)}><option>All Regions</option>{unique(members.map(m=>m.region)).map(x=><option key={x}>{x}</option>)}</select><select value={status} onChange={e=>setStatus(e.target.value)}><option>All Status</option><option>Active</option><option>Inactive</option></select><button className="team-export" onClick={exportCsv}><Download size={12}/> Export</button></div>
   <ExportScopeFilters rows={baseFiltered as any[]} value={scope} onChange={setScope}/>
   <div className="team-table-wrap"><table className="team-table"><thead><tr><th>Employee</th><th>Designation</th><th>Zone / Division</th><th>Region / Area</th><th>DB Point</th><th>Status</th><th>Actions</th></tr></thead><tbody>{filtered.map(m=><tr key={m.id}><td><b>{m.name}</b><small>ID: {m.employeeId}</small></td><td>{m.role}</td><td>{m.zone} / {m.division}</td><td>{m.region} / {m.area}</td><td>{m.dbPoint||'—'}</td><td><span className={'team-status '+m.status.toLowerCase()}>{m.status}</span></td><td><div className="team-row-actions"><button title="View" onClick={()=>open('view',m)}><Eye size={13}/></button><button title="Edit assignment" onClick={()=>open('edit',m)}><Pencil size={13}/></button><button title={m.status==='Active'?'Deactivate':'Activate'} onClick={()=>toggle(m)}>{m.status==='Active'?<UserX size={13}/>:<UserCheck size={13}/>}</button></div></td></tr>)}</tbody></table>{filtered.length===0&&<div className="team-empty">No team members match the selected filters.</div>}</div>
   <div className="team-foot">Showing {filtered.length} of {members.length} members · Browser preview storage · Secure shared database sync is a separate backend step</div>
  </section>
  {modal&&<div className="team-modal-backdrop" role="presentation" onClick={()=>setModal(null)}><section className="team-modal" role="dialog" aria-modal="true" aria-label="Team member details" onClick={e=>e.stopPropagation()}><header><h3>{modal==='add'?'Add Team Member':modal==='edit'?'Edit Team Member':'Team Member Details'}</h3><button onClick={()=>setModal(null)}><X size={15}/></button></header>
   <div className="team-form-grid">
    <label>Full Name<input disabled={modal==='view'} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    <label>Employee ID<input disabled={modal==='view'} value={draft.employeeId} onChange={e=>setDraft({...draft,employeeId:e.target.value})}/></label>
    <label>Designation<select disabled={modal==='view'} value={draft.role} onChange={e=>setDraft({...draft,role:e.target.value})}>{designations.map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Account Status<select disabled={modal==='view'} value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value as Member['status']})}><option>Active</option><option>Inactive</option></select></label>
    <label>Zone<select disabled={modal==='view'} value={draft.zone} onChange={e=>setLocation('zone',e.target.value)}><option value="">Select Zone</option>{zones.map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Division<select disabled={modal==='view'} value={draft.division} onChange={e=>setLocation('division',e.target.value)}><option value="">Select Division</option>{divisions.map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Region<select disabled={modal==='view'} value={draft.region} onChange={e=>setLocation('region',e.target.value)}><option value="">Select Region</option>{regions.map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Area<select disabled={modal==='view'} value={draft.area} onChange={e=>setLocation('area',e.target.value)}><option value="">Select Area</option>{areas.map(x=><option key={x}>{x}</option>)}</select></label>
    <label>DB Point<select disabled={modal==='view'} value={draft.dbPoint} onChange={e=>setLocation('dbPoint',e.target.value)}><option value="">Select DB Point</option>{dbPoints.map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Access Scope<input disabled={modal==='view'} value={draft.accessScope} onChange={e=>setDraft({...draft,accessScope:e.target.value})}/></label>
    <label>Login ID<input disabled={modal==='view'} value={draft.loginId} onChange={e=>setDraft({...draft,loginId:e.target.value})}/></label>
    <label>Mobile Number<input disabled={modal==='view'} value={draft.mobile} onChange={e=>setDraft({...draft,mobile:e.target.value})}/></label>
   </div>
   {notice&&<p className="team-foot" role="alert">{notice}</p>}<footer>{modal==='view'?<button onClick={()=>setModal(null)}>Close</button>:<><button className="team-cancel" onClick={()=>setModal(null)}>Cancel</button><button className="team-primary" onClick={save}>Save Member</button></>}</footer>
  </section></div>}
 </main>;
}

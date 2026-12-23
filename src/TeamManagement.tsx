import { useEffect, useMemo, useRef, useState } from 'react';
import { Users, Search, Plus, Pencil, Eye, UserX, UserCheck, X, Download, Upload, RefreshCw, ShieldCheck, ChevronDown, ChevronUp } from 'lucide-react';
import * as XLSX from 'xlsx';
import ExportScopeFilters from './ExportScopeFilters';
import { emptyExportScope, exportSingleSheetXlsx, filterExportRows, type ExportScopeSelection } from './domain/exportScope';
import { supabase } from './lib/supabase';

type Member = {
  id: string; name: string; employeeId: string; role: string; accessScope: string;
  zone: string; division: string; region: string; area: string; dbPoint: string;
  status: 'Active'|'Inactive'; loginId: string; mobile: string; email: string;
  joiningDate: string; serviceDuration: string; reportingParentType: string; reportingParentName: string; remarks: string;
};
type DbMember = Record<string, unknown>;
type PreflightRow = { employee_id:string; full_name:string; designation:string; account_status:string; auth_status:string; profile_status:string; assignment_status:string; tenant_status:string; validation_status:string; validation_notes:string };
type PreflightResult = { summary:Record<string,number>; rows:PreflightRow[] };
type V5ImportAudit = { allUsers:number; dbPoints:number; rules:number; existing:number; newRows:number; provisional:number; warnings:string[]; errors:string[] };
type V5DbPoint = { name:string; area_reference:string; status:string };
const STORAGE_KEY='sms-team-directory-v3';
const empty: Member = {id:'',name:'',employeeId:'',role:'SO',accessScope:'',zone:'',division:'',region:'',area:'',dbPoint:'',status:'Active',loginId:'',mobile:'',email:'',joiningDate:'',serviceDuration:'',reportingParentType:'',reportingParentName:'',remarks:''};
const cleanText=(v:unknown):string=>{
  if(v===null||v===undefined)return '';
  if(v instanceof Date&&!Number.isNaN(v.getTime()))return v.toISOString().slice(0,10);
  if(typeof v==='number'&&Number.isFinite(v))return Number.isInteger(v)?String(v):String(v);
  return String(v).trim();
};
const orgName=(value:unknown)=>cleanText(value).toLocaleUpperCase('en-US');
const unique=(values:string[])=>[...new Map(values.map(v=>orgName(v)).filter(v=>v&&v!=='—').map(v=>[v,v])).keys()].sort((a,b)=>a.localeCompare(b));
function cell(row:Record<string,unknown>,...names:string[]){
  const wanted=names.map(n=>n.trim().toLowerCase().replace(/[^a-z0-9]/g,''));
  const key=Object.keys(row).find(k=>wanted.includes(k.trim().toLowerCase().replace(/[^a-z0-9]/g,'')));
  return key?cleanText(row[key]):'';
}
function fromWorkbookRow(row:Record<string,unknown>,index:number):Member{
  const employeeId=cell(row,'Employee ID','Employee Code','Employee No');
  return {
    ...empty,id:employeeId||'import-'+index,employeeId,name:cell(row,'Full Name','Name'),
    role:cell(row,'Designation','Role'),accessScope:cell(row,'Access Scope'),
    zone:cell(row,'Zone'),division:cell(row,'Division'),region:cell(row,'Region'),
    area:cell(row,'Area'),dbPoint:cell(row,'DB Point'),loginId:cell(row,'Login ID'),
    mobile:cell(row,'Mobile Number','Mobile'),email:cell(row,'Email (Optional)','Email'),
    joiningDate:cell(row,'Joining Date'),serviceDuration:cell(row,'Service Duration (Y-M-D)','Service Duration'),
    reportingParentType:cell(row,'Reporting Parent Type'),reportingParentName:cell(row,'Reporting Parent Name'),
    status:/inactive|disabled/i.test(cell(row,'Account Status','Status'))?'Inactive':'Active',
    remarks:cell(row,'Remarks')
  };
}
function fromDatabase(row:DbMember):Member{
  return {
    ...empty,id:cleanText(row.id),employeeId:cleanText(row.employee_id),name:cleanText(row.full_name),
    role:cleanText(row.designation),accessScope:cleanText(row.access_scope),zone:cleanText(row.zone),
    division:cleanText(row.division),region:cleanText(row.region),area:cleanText(row.area),
    dbPoint:cleanText(row.db_point),status:cleanText(row.account_status)==='Inactive'?'Inactive':'Active',
    loginId:cleanText(row.login_id),mobile:cleanText(row.mobile),email:cleanText(row.email),
    joiningDate:cleanText(row.joining_date),serviceDuration:cleanText(row.service_duration),
    reportingParentType:cleanText(row.reporting_parent_type),reportingParentName:cleanText(row.reporting_parent_name),
    remarks:cleanText(row.remarks)
  };
}
function toDatabase(member:Member){
  return {
    employee_id:member.employeeId.trim(),full_name:member.name.trim()||member.employeeId.trim(),
    designation:member.role,access_scope:member.accessScope,joining_date:member.joiningDate||null,
    service_duration:member.serviceDuration,login_id:member.loginId,mobile:member.mobile,email:member.email,
    zone:orgName(member.zone),division:orgName(member.division),region:orgName(member.region),area:orgName(member.area),db_point:member.dbPoint.trim(),
    reporting_parent_type:member.reportingParentType,reporting_parent_name:member.reportingParentName,
    account_status:member.status,remarks:member.remarks
  };
}
function readLocalMembers():Member[]{
  try{const raw=localStorage.getItem(STORAGE_KEY);const parsed=raw?JSON.parse(raw):[];return Array.isArray(parsed)?parsed:[]}catch{return []}
}

const AI_TEAM_SUCCESS_MESSAGES = ["Congratulations on a perfect check! You Are an Intelligent Person!","Excellent work today! You Are an Intelligent Person!","Wonderful achievement! You Are an Intelligent Person!","Outstanding result! You Are an Intelligent Person!","Great job! You Are an Intelligent Person!","Brilliant work! You Are an Intelligent Person!","Well done! You Are an Intelligent Person!","Fantastic management! You Are an Intelligent Person!","Success! You Are an Intelligent Person!","Superb work! You Are an Intelligent Person!","Your attention to detail paid off! You Are an Intelligent Person!","All systems are checked and ready! You Are an Intelligent Person!","Amazing leadership! You Are an Intelligent Person!","Your team setup is in great shape! You Are an Intelligent Person!","Every required record is verified! You Are an Intelligent Person!","Your accuracy shines today! You Are an Intelligent Person!","An excellent result! You Are an Intelligent Person!","Your team is ready for the next step! You Are an Intelligent Person!","Perfectly checked! You Are an Intelligent Person!","Great attention to detail! You Are an Intelligent Person!","Your directory is complete and verified! You Are an Intelligent Person!","A proud moment! You Are an Intelligent Person!","Your smart work shows! You Are an Intelligent Person!","All required information is present! You Are an Intelligent Person!","Your account readiness is confirmed! You Are an Intelligent Person!","Wonderful leadership! You Are an Intelligent Person!","Every active employee passed the required checks! You Are an Intelligent Person!","Your preparation is excellent! You Are an Intelligent Person!","Clean records and verified accounts! You Are an Intelligent Person!","Your team management is on track! You Are an Intelligent Person!","An outstanding verification result! You Are an Intelligent Person!","Your consistency delivered success! You Are an Intelligent Person!","Everything required is in place! You Are an Intelligent Person!","Your team is properly configured! You Are an Intelligent Person!","Congratulations on completing every check! You Are an Intelligent Person!","Your leadership and accuracy stand out! You Are an Intelligent Person!","All active team records are ready! You Are an Intelligent Person!","Your verification is complete! You Are an Intelligent Person!","Your careful review achieved a clean result! You Are an Intelligent Person!","Every required account link is verified! You Are an Intelligent Person!","Your work sets a great example! You Are an Intelligent Person!","All checks passed without outstanding issues! You Are an Intelligent Person!","Your team records are complete, accurate, and ready! You Are an Intelligent Person!","A great result for great management! You Are an Intelligent Person!","Your smart decisions brought everything together! You Are an Intelligent Person!","Verification is complete! You Are an Intelligent Person!","Your team is ready and your checks are clear! You Are an Intelligent Person!","Congratulations on this successful team audit! You Are an Intelligent Person!","You have completed every required validation! You Are an Intelligent Person!","Your team is fully verified and ready! You Are an Intelligent Person!"];

export default function TeamManagement({canManage=false}:{canManage?:boolean}){
 const localPreview=!supabase;
 const [members,setMembers]=useState<Member[]>(readLocalMembers);
 const [loading,setLoading]=useState(!localPreview);
 const [busy,setBusy]=useState(false);
 const [query,setQuery]=useState(''); const [role,setRole]=useState('All Designations'); const [region,setRegion]=useState('All Regions'); const [areaFilter,setAreaFilter]=useState('All Areas'); const [dbPointFilter,setDbPointFilter]=useState('All DB Points'); const [status,setStatus]=useState('All Status');
 const [scope,setScope]=useState<ExportScopeSelection>(emptyExportScope);
 const [modal,setModal]=useState<'add'|'edit'|'view'|null>(null); const [draft,setDraft]=useState<Member>(empty); const [notice,setNoticeState]=useState('');
 const [celebration,setCelebration]=useState<'welcome'|'success'|null>(null);
 const [successMessage,setSuccessMessage]=useState('Congratulations! You Are an Intelligent Person!');
 const [diagnosticsChecked,setDiagnosticsChecked]=useState(false);
 const [diagnosticTab,setDiagnosticTab]=useState<'account'|'missing'|'corrections'>('account');
 const [preflightReportOpen,setPreflightReportOpen]=useState(false);
 const celebrationTimer=useRef<number|null>(null);
 const celebrate=(kind:'welcome'|'success',message?:string)=>{if(kind==='success'&&message)setSuccessMessage(message);setCelebration(kind);if(celebrationTimer.current!==null)window.clearTimeout(celebrationTimer.current);celebrationTimer.current=window.setTimeout(()=>setCelebration(null),5000)};
 const setNotice=(message:string)=>{setNoticeState(message)};
 useEffect(()=>{celebrate('welcome');return()=>{if(celebrationTimer.current!==null)window.clearTimeout(celebrationTimer.current)}},[]);
 const [importPreview,setImportPreview]=useState<Member[]|null>(null); const [importMode,setImportMode]=useState<'full'|'dbpoint'>('full'); const [,setSkippedRows]=useState(0); const [importAudit,setImportAudit]=useState<V5ImportAudit|null>(null); const [v5DbPointMaster,setV5DbPointMaster]=useState<V5DbPoint[]>([]);
 const [preflight,setPreflight]=useState<PreflightResult|null>(null);
 const [bulkProgress,setBulkProgress]=useState<{done:number;total:number}|null>(null);
 const [profileCreationEnabled,setProfileCreationEnabled]=useState(false);
 const [teamActionsExpanded,setTeamActionsExpanded]=useState(false);
 const fileRef=useRef<HTMLInputElement>(null);
 const [selectedImportFile,setSelectedImportFile]=useState('');
 const accountIsReady=(employeeId:string)=>{
   const row=preflight?.rows.find(item=>item.employee_id.trim().toLowerCase()===employeeId.trim().toLowerCase());
   const authReady=/^(active|exists|present|ready|ok|complete|completed|linked|assigned|existing auth account)$/i.test(String(row?.auth_status||'').trim());
   const profileReady=/^(active|active profile|exists|present|ready|ok|complete|completed|linked|assigned)$/i.test(String(row?.profile_status||'').trim());
   const assignmentReady=/^(assigned|not applicable|active|ready|complete|completed)$/i.test(String(row?.assignment_status||'').trim());
   const tenantReady=/^active concern membership$/i.test(String(row?.tenant_status||'').trim());
   return !!row&&authReady&&profileReady&&assignmentReady&&tenantReady;
 };
 const accountStatusLabel=(m:Member)=>{
   if(m.status!=='Active')return 'Disabled';
   const row=preflight?.rows.find(item=>item.employee_id.trim().toLowerCase()===m.employeeId.trim().toLowerCase());
   if(!row)return 'Check Required';
   return accountIsReady(m.employeeId)?'Login Active':'Not Activated';
 };

 const runAccountPreflight=async(openReport=false):Promise<PreflightResult|null>=>{
   if(!supabase){setNotice('Account Preflight requires the connected Supabase database.');return null}
   setBusy(true);setNotice('');
   try{
     const {data,error}=await supabase.functions.invoke('team-account-preflight',{body:{}});
     if(error){
       const context=(error as {context?:Response}).context;
       if(context&&typeof context.json==='function'){
         try{const body=await context.json() as {error?:string};if(body?.error)throw new Error(body.error)}catch(parseError){if(parseError instanceof Error&&parseError.message!=='Unexpected end of JSON input')throw parseError}
       }
       throw new Error(error.message);
     }
     if(data?.error)throw new Error(String(data.error));
     if(!data||!Array.isArray(data.rows)||!data.summary)throw new Error('Account Preflight received an invalid response. Please refresh and try again. If the issue continues, check the deployed Supabase Edge Function version.');
     const result=data as PreflightResult;
     setPreflight(result);
     setDiagnosticsChecked(true);
     setPreflightReportOpen(openReport);
     setNotice('Account Preflight completed successfully.');
     return result;
   }catch(e){setNotice(e instanceof Error?e.message:'Unable to run Account Preflight.');return null}
   finally{setBusy(false)}
 };
 const createEmployeeAccount=async(member:Member)=>{
   if(!supabase)return;
   if(!window.confirm('Create account for '+member.employeeId+'?'))return;
   setBusy(true);setNotice('');
   try{
     const {data,error}=await supabase.functions.invoke('team-create-account',{body:{employee_id:member.employeeId}});
     if(error){
       let detail='';
       const context=(error as {context?:Response}).context;
       if(context&&typeof context.clone==='function'){
         try{
           const raw=await context.clone().text();
           if(raw){
             try{
               const parsed=JSON.parse(raw) as {error?:string;message?:string;details?:string};
               detail=parsed.error||parsed.message||parsed.details||raw;
             }catch{detail=raw}
           }
         }catch{/* Keep the SDK error when the response body is unavailable. */}
       }
       const status=context?.status? ' (HTTP '+context.status+')':'';
       throw new Error((detail||error.message||'Account creation failed')+status);
     }
     if(data?.error)throw new Error(String(data.error));
     setNotice(data?.message||'Account created.');
     await runAccountPreflight();
   }catch(e){
     setNotice(e instanceof Error?e.message:'Unable to create account.');
   }finally{setBusy(false)}
 };
 const runBulkAccountSetup=async(sourcePreflight:PreflightResult|null=preflight,automatic=false)=>{
   if(!supabase||!sourcePreflight)return;
   const operational=/^(SO|SALES OFFICER|ASI|ASM|RSI|RSM|SM|SALES MANAGER|DSM|DIVISIONAL SALES MANAGER|AGM|NSM)$/i;
   const candidates=sourcePreflight.rows.filter(row=>
     String(row.account_status||'').toLowerCase()==='active'&&row.validation_status==='Directory Ready'&&
     /^no profile$/i.test(row.profile_status.trim())&&
     operational.test(row.designation.trim())
   );
   if(!candidates.length){setNotice(automatic?'Import completed. No missing profile met all directory and role-mapping checks; incomplete or elevated roles remain pending review.':'No eligible missing profiles found. Existing profiles, incomplete records and elevated system roles were skipped.');return}
   if(!automatic&&!window.confirm('Create missing profiles for '+candidates.length+' Directory Ready operational employees? Existing profiles will be skipped. A matching existing Auth account will be reused. Incomplete records and elevated Admin / MIS / IT / national roles will be skipped.'))return;
   setBusy(true);setBulkProgress({done:0,total:candidates.length});setNotice((automatic?'Import complete. Automatically creating ':'Missing profile creation started… ')+candidates.length+' employee accounts…');
   let created=0;const failures:string[]=[];
   try{
     for(let i=0;i<candidates.length;i++){
       const row=candidates[i];
       try{
         const {data,error}=await supabase.functions.invoke('team-create-account',{body:{employee_id:row.employee_id}});
         if(error){
           let detail=error.message;
           const context=(error as {context?:Response}).context;
           if(context&&typeof context.clone==='function'){
             try{const raw=await context.clone().text();if(raw){const parsed=JSON.parse(raw) as {error?:string;message?:string};detail=parsed.error||parsed.message||raw}}catch{/* retain SDK message */}
           }
           throw new Error(detail);
         }
         if(data?.error)throw new Error(String(data.error));
         created++;
       }catch(e){failures.push(row.employee_id+' '+row.full_name+': '+(e instanceof Error?e.message:'Account creation failed'))}
       setBulkProgress({done:i+1,total:candidates.length});       setNotice('Creating accounts… '+(i+1)+' / '+candidates.length+' checked.');
     }
     await runAccountPreflight();
     setNotice('Profile creation finished. Completed: '+created+'. Failed: '+failures.length+'. Existing profiles, incomplete records and elevated roles were skipped.'+(failures.length?' Details: '+failures.slice(0,8).join(' | '):''));
   }finally{setBulkProgress(null);setBusy(false)}
 };
 const startMissingProfileCreation=async()=>{
   if(!supabase){setNotice('Profile creation requires the connected Supabase database.');return}
   const latest=await runAccountPreflight();
   if(!latest)return;
   const operational=/^(SO|SALES OFFICER|ASI|ASM|RSI|RSM|SM|SALES MANAGER|DSM|DIVISIONAL SALES MANAGER|AGM|NSM)$/i;
   const eligible=latest.rows.filter(row=>String(row.account_status||'').toLowerCase()==='active'&&row.validation_status==='Directory Ready'&&/^no profile$/i.test(row.profile_status.trim())&&operational.test(row.designation.trim()));
   if(!eligible.length){setNotice('No eligible missing profiles found. Existing profiles, inactive employees, incomplete directory records and elevated roles were left unchanged.');return}
   setProfileCreationEnabled(true);
   try{await runBulkAccountSetup(latest,false)}finally{setProfileCreationEnabled(false)}
 };
 const refresh=async()=>{
   if(!supabase){setMembers(readLocalMembers());return}
   setLoading(true);
   const {data,error}=await supabase.from('team_directory').select('*').order('employee_id',{ascending:true});
   if(error){setNotice('Unable to load the Central Team Directory. Apply migration 0005 and sign in with an Admin account. '+error.message);setLoading(false);return}
   setMembers((data||[]).map(fromDatabase));setLoading(false);
 };
 useEffect(()=>{if(!canManage){setLoading(false);return}void refresh()},[canManage]);
 useEffect(()=>{if(localPreview){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(members))}catch{setNotice('Browser storage is full; local preview could not be saved.')}}},[members,localPreview]);

 const baseFiltered=useMemo(()=>members.filter(m=>(role==='All Designations'||m.role===role)&&(region==='All Regions'||m.region===region)&&(areaFilter==='All Areas'||m.area===areaFilter)&&(dbPointFilter==='All DB Points'||m.dbPoint===dbPointFilter)&&(status==='All Status'||m.status===status)&&[m.name,m.employeeId,m.area,m.dbPoint,m.mobile,m.email,m.role,m.region,m.zone,m.division,m.loginId].join(' ').toLowerCase().includes(query.trim().toLowerCase())),[members,role,region,areaFilter,dbPointFilter,status,query]);
 const filtered=useMemo(()=>filterExportRows(baseFiltered,scope),[baseFiltered,scope]);
 const active=members.filter(m=>m.status==='Active').length;
 const pendingDbPoint=members.filter(m=>m.status==='Active'&&m.role.trim().toUpperCase()==='SO'&&!m.dbPoint.trim()).length;
 const zones=unique(members.map(m=>m.zone));
 const regions=unique(members.map(m=>m.region)),areas=unique(members.map(m=>m.area)),dbPoints=unique(members.map(m=>m.dbPoint));
 const designations=unique([...members.map(m=>m.role),'SO','ASM','ASI','RSM','RSI','Sales Manager','DSM','AGM','NSM','GM','DGM','Head of Sales','MIS','Admin','IT']);
 const profileDiagnostics=useMemo(()=>{
   if(!preflight)return [];
   const byId=new Map(members.map(member=>[member.employeeId.trim().toLowerCase(),member]));
   return preflight.rows.map(row=>{
     if(String(row.account_status||'').toLowerCase()!=='active')return null;
     const member=byId.get(row.employee_id.trim().toLowerCase());
     const issues:{title:string;detail:string;field?:string}[]=[];
     const notes=(row.validation_notes||'').split(',').map(value=>value.trim()).filter(Boolean);
     const fieldGuidance:Record<string,{field:string;detail:string}>={
       'employee id':{field:'Employee ID',detail:'HR master অনুযায়ী সঠিক Employee ID লিখুন; অন্য কর্মীর ID ব্যবহার করবেন না।'},
       'full name':{field:'Full Name',detail:'HR record অনুযায়ী কর্মীর পূর্ণ নাম লিখুন।'},
       'designation role mapping':{field:'Designation',detail:'অনুমোদিত সঠিক পদবি নির্বাচন করুন (যেমন SO, ASM, ASI, RSI, RSM)। ভুল বা অচেনা পদবি অনুমান করে দেবেন না।'},
       'zone':{field:'Zone',detail:'কর্মীর অনুমোদিত Zone নির্বাচন করুন; তারপর Division, Region ও Area ধারাবাহিকভাবে নির্বাচন করুন।'},
       'division':{field:'Division',detail:'নির্বাচিত Zone-এর অধীন সঠিক Division নির্বাচন করুন।'},
       'region':{field:'Region',detail:'নির্বাচিত Zone ও Division-এর অধীন সঠিক Region নির্বাচন করুন।'},
       'area':{field:'Area',detail:'নির্বাচিত Region-এর অধীন সঠিক Area নির্বাচন করুন।'},
       'db point':{field:'DB Point',detail:'SO হলে সঠিক Area-র DB Point নির্বাচন করুন। DB Point পরে বরাদ্দের জন্য ফাঁকা থাকলে আগে DB Point Master/assignment যাচাই করুন।'}
     };
     for(const note of notes){const guidance=fieldGuidance[note.toLowerCase()];issues.push({title:guidance?.field||note,detail:guidance?.detail||'এই validation issue সমাধান করে পুনরায় Account Preflight চালান.',field:guidance?.field});}
     if(row.account_status?.toLowerCase()==='inactive')issues.push({title:'Account Status',detail:'কর্মী Active হওয়ার অনুমোদন থাকলে Edit Team Member থেকে Account Status = Active করুন; অনুমতি ছাড়া Active করবেন না.',field:'Account Status'});
     if(/^no profile$/i.test(row.profile_status||''))issues.push({title:'Profile missing',detail:'Directory তথ্য যাচাই সম্পূর্ণ হলে Missing Profile Creation সুইচ ব্যবহার করা যাবে। এই কর্মীর প্রোফাইল এখনো তৈরি হয়নি.'});
     if(/^inactive profile$/i.test(row.profile_status||''))issues.push({title:'Profile inactive',detail:'আগের প্রোফাইলটি কেন inactive হয়েছে তা যাচাই করুন। ডুপ্লিকেট প্রোফাইল তৈরি না করে বিদ্যমান প্রোফাইল পুনরায় সক্রিয় করার অনুমোদিত প্রক্রিয়া ব্যবহার করুন.'});
     if(/^no auth account$/i.test(row.auth_status||''))issues.push({title:'Login/Auth account missing',detail:'Employee ID, Login ID, Mobile ও Email (যদি থাকে) HR তথ্যের সঙ্গে মিলিয়ে নিন। তারপর অনুমোদিত Create Login Account / Profile Creation প্রক্রিয়া চালান.'});
     if(/^missing assignment$/i.test(row.assignment_status||''))issues.push({title:'System role/scope assignment missing',detail:'Designation, Access Scope এবং Reporting Parent Type/Name যাচাই করুন। এরপর Admin provisioning দিয়ে role ও scope assignment তৈরি/মেরামত করতে হবে.'});
     if(/^missing concern membership$/i.test(row.tenant_status||''))issues.push({title:'Concern membership missing',detail:'এই কর্মীর সঠিক Concern membership নেই। Concern Admin-এর অনুমোদিত membership provisioning প্রয়োজন; শুধু Directory edit করলেই এটি ঠিক হবে.'});
     if(/^pending db point$/i.test(row.assignment_status||'')&&!issues.some(issue=>issue.title==='DB Point'))issues.push({title:'DB Point pending',detail:'SO-এর জন্য সঠিক Area-র DB Point বরাদ্দ করুন। এটি একটি পৃথক operational assignment; একা থাকলে Login/Auth account readiness failure নয়.'});
     if(row.validation_status==='Needs Review'&&!issues.length)issues.push({title:'Directory validation failed',detail:row.validation_notes||'Directory fields যাচাই করুন এবং Account Preflight আবার চালান.'});
     const hasProblem=issues.length>0||row.validation_status!=='Directory Ready'||!/^active profile$/i.test(row.profile_status||'')||!/^existing auth account$/i.test(row.auth_status||'')||!/^assigned$/i.test(row.assignment_status||'')||!/^active concern membership$/i.test(row.tenant_status||'');
     return hasProblem?{row,member,issues}:null;
   }).filter((item):item is NonNullable<typeof item>=>!!item);
 },[preflight,members]);
 const runIntelligentDiagnostics=async()=>{
   setPreflight(null);setDiagnosticsChecked(false);setPreflightReportOpen(false);setNotice('');
   const result=await runAccountPreflight(false);
   if(!result)return;
   const activeRows=result.rows.filter(row=>String(row.account_status||'').toLowerCase()==='active');
   const isDbPointOnlyPending=(row:PreflightRow)=>row.assignment_status==='Pending DB Point'&&row.validation_status==='Pending DB Point'&&(!row.validation_notes||row.validation_notes.split(',').every(note=>note.trim().toLowerCase()==='db point'));
   const isReady=(row:PreflightRow)=>((row.validation_status==='Directory Ready'||isDbPointOnlyPending(row))&&/^existing auth account$/i.test(row.auth_status||'')&&/^active profile$/i.test(row.profile_status||'')&&( /^assigned$/i.test(row.assignment_status||'')||isDbPointOnlyPending(row))&&/^active concern membership$/i.test(row.tenant_status||''));
   const allChecksPassed=activeRows.length>0&&activeRows.every(isReady);
   if(allChecksPassed){const message=AI_TEAM_SUCCESS_MESSAGES[Math.floor(Math.random()*AI_TEAM_SUCCESS_MESSAGES.length)];setNotice('All required checks passed for '+activeRows.length+' active employees.');celebrate('success',message);}
   else{const issueCount=activeRows.filter(row=>!isReady(row)).length;setDiagnosticTab('missing');setNotice('Diagnostics completed. '+issueCount+' active employee record(s) need attention. No celebration is shown until all required checks pass.');}
 };
 const open=(kind:'add'|'edit'|'view',member?:Member)=>{setNotice('');setDraft(member?{...member}:{...empty,id:crypto.randomUUID()});setModal(kind)};
 const persist=async(rows:Member[])=>{
   if(supabase){
     const {data,error}=await supabase.rpc('admin_upsert_team_directory',{p_rows:rows.map(toDatabase)});
     if(error)throw new Error(error.message);
     await refresh();
     return Number(data??rows.length);
   }
   setMembers(prev=>{
     const map=new Map(prev.map(m=>[m.employeeId.toLowerCase(),m]));
     rows.forEach(m=>map.set(m.employeeId.toLowerCase(),m));
     return [...map.values()];
   });
   return rows.length;
 };
 const save=async()=>{
   const clean={...draft,name:draft.name.trim(),employeeId:draft.employeeId.trim(),zone:orgName(draft.zone),division:orgName(draft.division),region:orgName(draft.region),area:orgName(draft.area)};
   if(!clean.employeeId){setNotice('Employee ID is required.');return}
   if(!clean.name)clean.name=clean.employeeId;
   if(members.some(m=>m.employeeId.toLowerCase()===clean.employeeId.toLowerCase()&&m.id!==clean.id)){setNotice('This Employee ID is already assigned to another team member.');return}
   if(clean.role.toUpperCase()==='SO'&&(!clean.region||!clean.area)){setNotice('For a Sales Officer, Region and Area are required. DB Point can be assigned later.');return}
   setBusy(true);
   try{await persist([clean]);setModal(null);setNotice('Team member saved successfully.')}
   catch(e){setNotice(e instanceof Error?e.message:'Unable to save the team member.')}
   finally{setBusy(false)}
 };
 const toggle=async(m:Member)=>{
   const updated={...m,status:m.status==='Active'?'Inactive':'Active' as Member['status']};
   setBusy(true);setNotice('');
   try{
     if(m.status==='Active'&&supabase){
       const {data,error}=await supabase.functions.invoke('team-create-account',{body:{employee_id:m.employeeId,action:'deactivate'}});
       if(error)throw new Error(error.message);
       if(data?.error)throw new Error(String(data.error));
     }
     await persist([updated]);
     await runAccountPreflight();
   }catch(e){setNotice(e instanceof Error?e.message:'Unable to update account status.')}
   finally{setBusy(false)}
 };
 const importWorkbook=async(file?:File)=>{
   if(!file){setNotice('No file was selected. Please choose the Excel workbook again.');return}
   setSelectedImportFile(file.name);
   setNotice('Reading selected Excel file: '+file.name+'…');
   setImportPreview(null);setImportAudit(null);setV5DbPointMaster([]);
   try{
     if(!/\.(xlsx|xls)$/i.test(file.name))throw new Error('Please select an Excel .xlsx or .xls file.');
     if(file.size===0)throw new Error('The selected file is empty. Please choose the completed V5 workbook.');
     const buffer=await file.arrayBuffer();
     if(!buffer.byteLength)throw new Error('The selected file could not be read by this browser. Try downloading it to your device first, then select it from Downloads.');
     const book=XLSX.read(buffer,{type:'array',cellDates:true});
     const findSheet=(wanted:string)=>book.SheetNames.find(name=>name.trim().toLowerCase()===wanted.toLowerCase());
     const allUsersName=findSheet('All Users');
     const rulesName=findSheet('Hirearchy Rules')||findSheet('Hierarchy Rules');
     const masterName=findSheet('DB Point Master');
     if(!allUsersName){
       const mappingSheet=book.SheetNames.map(name=>{
         const candidate=book.Sheets[name];
         const grid=XLSX.utils.sheet_to_json<unknown[]>(candidate,{header:1,defval:''});
         const headerRow=grid.slice(0,15).findIndex(row=>{
           const headers=row.map(value=>cleanText(value).toLowerCase().replace(/[^a-z0-9]/g,''));
           return headers.includes('dbpoint')&&headers.some(key=>['soid','employeeid','employeecode','employeeno'].includes(key));
         });
         return headerRow>=0?{sheet:candidate,headerRow}:null;
       }).find(Boolean);
       if(mappingSheet){
         const mapRows=XLSX.utils.sheet_to_json<Record<string,unknown>>(mappingSheet.sheet,{defval:'',range:mappingSheet.headerRow});
         const mapped:Member[]=[];const seen=new Set<string>();
         for(const row of mapRows){
           const employeeId=cell(row,'SO ID','Employee ID','Employee Code','Employee No');const dbPoint=cell(row,'DB Point');
           if(!employeeId&&!dbPoint)continue;
           if(!employeeId||!dbPoint)throw new Error('DB Point mapping rows must contain both SO ID and DB Point. No changes were made.');
           const key=employeeId.trim().toLowerCase();if(seen.has(key))throw new Error('Duplicate SO ID found: '+employeeId);seen.add(key);
           const existing=members.find(m=>m.employeeId.trim().toLowerCase()===key);
           if(!existing)throw new Error('SO ID '+employeeId+' was not found in the existing Team Directory. No changes were made.');
           if(!/^(SO|SALES OFFICER)$/i.test(existing.role.trim()))throw new Error('Employee '+employeeId+' is not designated as SO. No changes were made.');
           mapped.push({...existing,dbPoint});
         }
         if(!mapped.length)throw new Error('No SO ID and DB Point mapping rows were found.');
         setImportMode('dbpoint');setSkippedRows(0);setV5DbPointMaster([]);setImportPreview(mapped);
         setNotice('Legacy SO DB Point-only preview ready: '+mapped.length+' existing SO records.');return;
       }
       throw new Error('V5 workbook must contain All Users, Hirearchy Rules (or Hierarchy Rules), and DB Point Master. A legacy SO ID + DB Point mapping sheet is also supported.');
     }
     const allGrid=XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[allUsersName],{header:1,defval:''});
     const headerIndex=allGrid.slice(0,25).findIndex(row=>{
       const h=row.map(v=>cleanText(v).toLowerCase().replace(/[^a-z0-9]/g,''));
       return h.includes('employeeid')&&h.includes('designation')&&h.some(x=>['fullname','name'].includes(x));
     });
     if(headerIndex<0)throw new Error('All Users worksheet: could not locate Employee ID, Full Name and Designation headers.');
     const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(book.Sheets[allUsersName],{defval:'',range:headerIndex});
     const imported=rows.map(fromWorkbookRow).filter(m=>m.employeeId||m.name||m.role);
     const rulesGrid=rulesName?XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[rulesName],{header:1,defval:''}):[];
     const ruleText=rulesGrid.flat().map(cleanText).filter(Boolean).join(' ').toLowerCase().replace(/\s+/g,' ');
     const requiredRules=['so assignment','area parent','region parent','so reporting parent','asm / asi reporting parent','rsm / rsi reporting parent','division / zone leadership','access scope','employee id / login id'];
     const missingRules=requiredRules.filter(rule=>!ruleText.includes(rule));
     const masterGrid=masterName?XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[masterName],{header:1,defval:''}):[];
     const normalizeWorkbookHeader=(value:unknown)=>cleanText(value).normalize('NFKC').replace(/[\u200B-\u200D\uFEFF\u00A0]/g,' ').toLowerCase().replace(/[^a-z0-9]/g,'');
     // Scan the complete worksheet: imported workbooks may contain title or blank rows above the header.
     const masterHeader=masterGrid.findIndex(row=>{
       const h=row.map(normalizeWorkbookHeader);
       return h.includes('dbpointname')&&h.some(value=>value==='areareference'||value==='areareferenceunchanged');
     });
     if(masterName&&masterHeader<0){
       const masterSheet=book.Sheets[masterName];
       const cellPreview=(address:string)=>cleanText(masterSheet?.[address]?.v)||'(blank)';
       const rowPreview=masterGrid.slice(0,5).map((row,index)=>'Row '+(index+1)+': '+row.slice(0,6).map((value,col)=>String.fromCharCode(65+col)+'='+JSON.stringify(cleanText(value))).join(' | ')).join(' || ');
       throw new Error('DB Point Master worksheet: required DB Point Name and Area Reference headers were not found. Diagnostic: sheet="'+masterName+'"; A1='+JSON.stringify(cellPreview('A1'))+'; B1='+JSON.stringify(cellPreview('B1'))+'; C1='+JSON.stringify(cellPreview('C1'))+'. First rows read by the importer: '+(rowPreview||'(no readable rows)')+'. Please share this diagnostic with support; no data was imported.');
     }
     const masterRows=masterName?XLSX.utils.sheet_to_json<Record<string,unknown>>(book.Sheets[masterName],{defval:'',range:masterHeader}):[];
     const master=new Map<string,{name:string;area:string;status:string}>();
     const errors:string[]=[];const warnings:string[]=[];
     if(!rulesName)warnings.push('Hierarchy Rules sheet was not provided; role and reporting-parent rules will be checked using the built-in validation only.');
     else if(missingRules.length)warnings.push('Hierarchy Rules sheet is incomplete; missing labels: '+missingRules.join(', ')+'. Built-in validation will still apply.');
     for(const row of masterRows){
       const name=cell(row,'DB Point Name');const area=cell(row,'Area Reference','Area Reference (unchanged)');const status=cell(row,'Status');
       if(!name&&!area)continue;
       if(!name||!area){errors.push('DB Point Master has a row with a blank DB Point Name or Area Reference.');continue}
       const key=orgName(name);
       if(master.has(key)){errors.push('Duplicate DB Point Master name: '+name+'.');continue}
       master.set(key,{name,area:orgName(area),status});
       if(/provisional/i.test(status))warnings.push('Provisional DB Point name (editable, not independently verified): '+name+' / '+area);
     }
     if(!imported.length)errors.push('All Users contains no employee records.');
     const seen=new Set<string>();
     for(const m of imported){
       if(!m.employeeId){errors.push('A populated All Users row is missing Employee ID.');continue}
       const id=m.employeeId.trim().toLowerCase();
       if(seen.has(id))errors.push('Duplicate Employee ID: '+m.employeeId+'.');
       seen.add(id);
       if(!m.role.trim())errors.push('Employee '+m.employeeId+' has no Designation.');
       const job=m.role.trim().toUpperCase();
       if(job==='SO'||job==='SALES OFFICER'){
         if(!m.area.trim())errors.push('SO '+m.employeeId+' ('+m.name+') is missing Area.');
         if(!m.dbPoint.trim())errors.push('SO '+m.employeeId+' ('+m.name+') is missing DB Point.');
         if(m.dbPoint.trim()&&masterName){
           const entry=master.get(orgName(m.dbPoint));
           if(!entry)errors.push('SO '+m.employeeId+' uses DB Point "'+m.dbPoint+'" which is absent from DB Point Master.');
           else if(m.area.trim()&&entry.area!==orgName(m.area))errors.push('SO '+m.employeeId+' Area "'+m.area+'" does not match DB Point Master Area Reference "'+entry.area+'" for '+m.dbPoint+'.');
         }
       }else if(m.dbPoint.trim()){
         errors.push('Non-SO employee '+m.employeeId+' ('+m.role+') has a DB Point. The workbook rule allows DB Point assignments only for SO rows.');
       }
       const parentType=m.reportingParentType.trim().toUpperCase();
       const parentName=orgName(m.reportingParentName);
       const expected=job==='SO'||job==='SALES OFFICER'?'AREA':
         ['ASM','ASI'].includes(job)?'REGION':
         ['RSM','RSI'].includes(job)?'ZONE':'';
       const expectedName=expected==='AREA'?orgName(m.area):expected==='REGION'?orgName(m.region):expected==='ZONE'?orgName(m.zone):'';
       if(expected){
         if(parentType&&parentType!==expected)errors.push(m.employeeId+' reporting parent type must be '+expected+' for '+m.role+'.');
         if(parentName&&expectedName&&parentName!==expectedName)errors.push(m.employeeId+' reporting parent name "'+m.reportingParentName+'" does not match assigned '+expected.toLowerCase()+' "'+expectedName+'".');
         if(!parentType||!parentName)warnings.push(m.employeeId+' ('+m.role+') has a blank Reporting Parent; administrative confirmation is still required.');
       }
     }
     if(masterName&&!master.size)errors.push('DB Point Master contains no usable DB Point records.');
     if(!masterName)warnings.push('DB Point Master sheet was not provided. DB Point values in All Users will be retained, but master provisioning and DB Point-to-Area cross-checks are skipped. You can import DB Point Master separately later.');
     const referencedDbPoints=new Set(imported.filter(m=>/^(SO|SALES OFFICER)$/i.test(m.role.trim())).map(m=>orgName(m.dbPoint)).filter(Boolean));
     for(const [masterName] of master){if(!referencedDbPoints.has(masterName))warnings.push('DB Point Master entry "'+masterName+'" is not assigned to any SO in All Users; it will still be provisioned from DB Point Master, but has no employee assignment in this workbook.');}
     const existing=imported.filter(m=>members.some(old=>old.employeeId.trim().toLowerCase()===m.employeeId.trim().toLowerCase())).length;
     const audit:V5ImportAudit={allUsers:imported.length,dbPoints:master.size,rules:requiredRules.length,existing,newRows:imported.length-existing,provisional:warnings.filter(w=>w.startsWith('Provisional DB Point')).length,warnings:[...new Set(warnings)],errors:[...new Set(errors)]};
     setV5DbPointMaster([...master.values()].map(value=>({name:value.name,area_reference:value.area,status:value.status})));
     setImportMode('full');setSkippedRows(0);setImportPreview(imported);setImportAudit(audit);
     setNotice(errors.length?'V5 workbook preview created with '+errors.length+' validation error(s). Import is blocked until corrected.':'V5 workbook preview ready: '+imported.length+' employees and '+master.size+' DB Point Master entries checked. Review warnings before confirming.');
   }catch(e){setNotice(e instanceof Error?e.message:'Unable to read this V5 workbook.')}
   finally{if(fileRef.current)fileRef.current.value=''} };
 const confirmImport=async()=>{
   if(!importPreview)return;setBusy(true);
   try{
     if(importMode==='dbpoint'){
       const payload=importPreview.map(m=>({employee_id:m.employeeId,db_point:m.dbPoint}));
       if(supabase){
         const {data,error}=await supabase.rpc('admin_update_so_db_points',{p_rows:payload});
         if(error)throw new Error(error.message);
         await refresh();
         setNotice('DB Point-only import complete: '+Number(data??payload.length)+' existing SO records updated. No other employee fields were changed.');
       }else{
         setMembers(prev=>prev.map(m=>{const update=importPreview.find(x=>x.employeeId.toLowerCase()===m.employeeId.toLowerCase());return update?{...m,dbPoint:update.dbPoint}:m}));
         setNotice('Local preview updated: '+payload.length+' SO DB Point values.');
       }
     }else{
       if(!supabase)throw new Error('V5 multi-sheet import requires the connected central database; local-only import is disabled.');
       const {data,error}=await supabase.rpc('admin_import_team_directory_v5',{
         p_rows:importPreview.map(toDatabase),
         p_db_points:v5DbPointMaster
       });
       if(error)throw new Error(error.message);
       await refresh();
       setNotice('V5 directory import complete: '+Number(data??importPreview.length)+' employee rows and '+v5DbPointMaster.length+' DB Point Master entries saved. Eligible employee account provisioning will start automatically after validation.');
     }
     setImportPreview(null);
     if(supabase){
       const latestPreflight=await runAccountPreflight();
       if(latestPreflight)await runBulkAccountSetup(latestPreflight,true);
     }
   }catch(e){setNotice(e instanceof Error?e.message:'Import failed.')}
   finally{setBusy(false)}
 };
 const exportCompletionTemplate=()=>{
   const headers=['Employee ID','Full Name','Designation','Access Scope','Joining Date','Service Duration (Y-M-D)','Login ID','Mobile Number','Email (Optional)','Zone','Division','Region','Area','DB Point','Reporting Parent Type','Reporting Parent Name','Account Status','Remarks'];
   const allUsers=members.map(m=>({
     'Employee ID':m.employeeId,'Full Name':m.name,'Designation':m.role,'Access Scope':m.accessScope,
     'Joining Date':m.joiningDate,'Service Duration (Y-M-D)':m.serviceDuration,'Login ID':m.loginId,
     'Mobile Number':m.mobile,'Email (Optional)':m.email,'Zone':m.zone,'Division':m.division,
     'Region':m.region,'Area':m.area,'DB Point':m.dbPoint,'Reporting Parent Type':m.reportingParentType,
     'Reporting Parent Name':m.reportingParentName,'Account Status':m.status,'Remarks':m.remarks
   }));
   const workbook=XLSX.utils.book_new();
   const usersSheet=XLSX.utils.json_to_sheet(allUsers,{header:headers});
   usersSheet['!cols']=[{wch:16},{wch:28},{wch:24},{wch:22},{wch:15},{wch:22},{wch:18},{wch:18},{wch:28},{wch:16},{wch:18},{wch:20},{wch:22},{wch:28},{wch:22},{wch:28},{wch:16},{wch:36}];
   usersSheet['!autofilter']={ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:Math.max(allUsers.length,1),c:headers.length-1}})};
   usersSheet['!freeze']={xSplit:2,ySplit:1};
   XLSX.utils.book_append_sheet(workbook,usersSheet,'All Users');
   const rules=[
     ['Rule Area','Required Rule / Guidance'],
     ['SO Assignment','Every SO must have Employee ID, Designation, Region, Area and DB Point.'],
     ['Area Parent','SO reporting parent type must be AREA; reporting parent name must match the assigned Area.'],
     ['Region Parent','ASM / ASI reporting parent type must be REGION.'],
     ['SO Reporting Parent','SO reports to its assigned Area.'],
     ['ASM / ASI Reporting Parent','ASM / ASI reports to its assigned Region.'],
     ['RSM / RSI Reporting Parent','RSM / RSI reporting parent type must be ZONE.'],
     ['Division / Zone Leadership','Keep the existing Zone and Division assignments accurate.'],
     ['Access Scope','Enter the employee access scope; do not use it as a substitute for Reporting Parent.'],
     ['Employee ID / Login ID','Employee ID is the unique employee key. Preserve existing Login ID; do not generate a new one.'],
     ['Completion Guidance','Fill only verified missing or incorrect values. Do not guess organizational assignments.'],
     ['Import Guidance','Keep the worksheet names and header names unchanged. Save as .xlsx before importing.']
   ];
   const rulesSheet=XLSX.utils.aoa_to_sheet(rules);rulesSheet['!cols']=[{wch:34},{wch:105}];rulesSheet['!freeze']={xSplit:0,ySplit:1};
   XLSX.utils.book_append_sheet(workbook,rulesSheet,'Hierarchy Rules');
   const dbRows=[...new Map(members.filter(m=>m.dbPoint.trim()).map(m=>[orgName(m.dbPoint),{'DB Point Name':m.dbPoint,'Area Reference':m.area,'Status':'Active'}])).values()];
   const dbHeaders=['DB Point Name','Area Reference','Status'];
   const dbSheet=XLSX.utils.json_to_sheet(dbRows,{header:dbHeaders});
   if(!dbRows.length)XLSX.utils.sheet_add_aoa(dbSheet,[dbHeaders],{origin:'A1'});
   dbSheet['!cols']=[{wch:36},{wch:28},{wch:22}];dbSheet['!autofilter']={ref:'A1:C'+Math.max(dbRows.length+1,2)};dbSheet['!freeze']={xSplit:0,ySplit:1};
   const blankRow=dbRows.length+2;XLSX.utils.sheet_add_aoa(dbSheet,[['','','']],{origin:'A'+blankRow});
   XLSX.utils.book_append_sheet(workbook,dbSheet,'DB Point Master');
   XLSX.writeFile(workbook,'team-directory-completion-template.xlsx');
   setNotice('Completion template exported with '+members.length+' employee rows and '+dbRows.length+' currently assigned DB Point names. Complete verified blanks, add any missing DB Point Master rows, keep sheet names and headers unchanged, then re-import.');
 };
 const exportCsv=()=>exportSingleSheetXlsx('team-management.xlsx','Team Directory',['Employee ID','Employee Name','Designation','Zone','Division','Region','Area','DB Point','Access Scope','Status'],filtered.map(m=>[m.employeeId,m.name,m.role,m.zone,m.division,m.region,m.area,m.dbPoint,m.accessScope,m.status]),{'Zones':scope.zones.join(', '),'Divisions':scope.divisions.join(', '),'Regions':scope.regions.join(', '),'Areas':scope.areas.join(', '),'Employee IDs':scope.employees.join(', ')});
 const filteredDivisions=unique(members.filter(m=>!draft.zone||m.zone===draft.zone).map(m=>m.division));
 const filteredRegions=unique(members.filter(m=>(!draft.zone||m.zone===draft.zone)&&(!draft.division||m.division===draft.division)).map(m=>m.region));
 const filteredAreas=unique(members.filter(m=>(!draft.zone||m.zone===draft.zone)&&(!draft.division||m.division===draft.division)&&(!draft.region||m.region===draft.region)).map(m=>m.area));
 const filteredDbPoints=unique(members.filter(m=>(!draft.region||m.region===draft.region)&&(!draft.area||m.area===draft.area)).map(m=>m.dbPoint));
 const accessScopes=unique(members.map(m=>m.accessScope));
 const parentTypes=unique([...members.map(m=>m.reportingParentType),'AREA','REGION','ZONE','DIVISION']);
 const parentNames=unique(members.filter(m=>!draft.reportingParentType||m.reportingParentType===draft.reportingParentType).map(m=>m.reportingParentName));
 const setLocation=(field:'zone'|'division'|'region'|'area'|'dbPoint',value:string)=>{
   const normalized=field==='dbPoint'?value:orgName(value);
   if(field==='zone')setDraft({...draft,zone:normalized,division:'',region:'',area:'',dbPoint:''});
   else if(field==='division')setDraft({...draft,division:normalized,region:'',area:'',dbPoint:''});
   else if(field==='region')setDraft({...draft,region:normalized,area:'',dbPoint:''});
   else if(field==='area')setDraft({...draft,area:normalized,dbPoint:''});
   else setDraft({...draft,dbPoint:normalized});
 };
 const locationField=(label:string,field:'zone'|'division'|'region'|'area'|'dbPoint',values:string[])=><label>{label}<input list={'team-'+field+'-options'} autoComplete="off" placeholder="Type to search or select" disabled={modal==='view'} value={field==='dbPoint'?draft.dbPoint:field==='zone'?draft.zone:field==='division'?draft.division:field==='region'?draft.region:draft.area} onChange={e=>setLocation(field,e.target.value)} /><datalist id={'team-'+field+'-options'}>{values.map(v=><option key={v} value={v}/>)}</datalist></label>;

 if(!canManage)return <main className="secondary-page"><section className="team-panel"><h2>Team Management</h2><p>Admin access is required to view or modify the central employee directory.</p></section></main>;
 return <main className="secondary-page team-page" data-copy-allowed>
  {celebration&&<div className={'sms-team-celebration '+(celebration==='success'?'is-success':'is-welcome')} role="status" aria-live="polite"><div className="sms-team-fireworks" aria-hidden="true"><i/><i/><i/><i/><i/><i/></div><div className="sms-team-bouquet" aria-hidden="true">💐🌹🌷🌸🌺</div><strong>{celebration==='success'?'Congratulations!':'Welcome Back!'}</strong><span>{celebration==='success'?successMessage:'We are happy to see you again.'}</span></div>}
  <section className="team-stats"><article><Users/><span>Total Members</span><strong>{members.length}</strong></article><article><UserCheck/><span>Active Members</span><strong>{active}</strong></article><article><UserX/><span>Inactive Members</span><strong>{members.length-active}</strong></article><article><Users/><span>Filtered Results</span><strong>{filtered.length}</strong></article><article><Users/><span>Pending DB Point</span><strong>{pendingDbPoint}</strong></article></section>
  <section className="team-head"><div className="team-head-copy"><div className="team-title-row"><h2>Team Management</h2><button type="button" className="team-actions-toggle" aria-expanded={teamActionsExpanded} aria-controls="team-management-action-boxes" onClick={()=>setTeamActionsExpanded(value=>!value)} title={teamActionsExpanded?"Collapse Team Management actions":"Expand Team Management actions"}>{teamActionsExpanded?<ChevronUp size={16}/>:<ChevronDown size={16}/>}<span>{teamActionsExpanded?"Collapse":"Expand"}</span></button></div><p>Manage employee directory and organizational assignments</p></div>{teamActionsExpanded&&<div id="team-management-action-boxes" className="team-row-actions team-action-cards"><button className="team-action-card export-template-action" style={{background:'#1d4ed8',borderColor:'#1d4ed8',color:'#fff',fontWeight:800,boxShadow:'0 2px 5px #1d4ed833'}} disabled={busy||loading||!members.length} onClick={exportCompletionTemplate}><Download size={14}/> Export Completion Template</button><label className="team-action-card import-action" style={{display:'flex',alignItems:'center',gap:8,cursor:busy?'not-allowed':'pointer',opacity:busy?0.6:1,background:'#0f766e',borderColor:'#0f766e',color:'#fff',fontWeight:800,boxShadow:'0 2px 5px #0f766e33'}}><Upload size={14}/> Import Excel <input ref={fileRef} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" disabled={busy} aria-label="Choose Excel workbook to import" style={{display:'block',maxWidth:170,fontSize:11,color:'#fff'}} onChange={e=>{const file=e.currentTarget.files?.[0];if(file)void importWorkbook(file);else setNotice('No file was selected. Please try again.')}}/></label><button className="team-action-card preflight-action" disabled={busy} onClick={()=>void runAccountPreflight(true)}><ShieldCheck size={14}/> Account Preflight</button>{preflight&&<button className="team-action-card bulk-action" disabled={busy||!!bulkProgress} onClick={()=>void runBulkAccountSetup()}><ShieldCheck size={14}/> {bulkProgress?'Creating '+bulkProgress.done+'/'+bulkProgress.total:'Bulk Account Setup'}</button>}<button className="team-action-card refresh-action" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={14}/> Refresh</button><button className="team-action-card add-action" onClick={()=>open('add')}><Plus size={15}/> Add Member</button><div style={{display:'flex',alignItems:'center',gap:7,padding:'5px 8px',border:'1px solid '+(profileCreationEnabled?'#15803d':'#b91c1c'),borderRadius:8,background:profileCreationEnabled?'#dcfce7':'#fee2e2',color:profileCreationEnabled?'#166534':'#991b1b',minHeight:34}}><span style={{fontSize:9,fontWeight:800,whiteSpace:'nowrap'}}>Missing: {preflight?preflight.rows.filter(row=>/^no profile$/i.test(row.profile_status.trim())).length:'—'}</span><button type="button" role="switch" aria-checked={profileCreationEnabled} disabled={busy||loading||!canManage} onClick={()=>{if(!profileCreationEnabled)void startMissingProfileCreation();else setProfileCreationEnabled(false)}} style={{display:'inline-flex',alignItems:'center',gap:6,minHeight:28,padding:'4px 8px',border:'1px solid '+(profileCreationEnabled?'#15803d':'#b91c1c'),borderRadius:18,background:profileCreationEnabled?'#15803d':'#b91c1c',color:'#fff',fontSize:8,fontWeight:850,cursor:busy||loading?'not-allowed':'pointer',whiteSpace:'nowrap'}}><span style={{width:24,height:13,borderRadius:20,background:'#ffffff66',padding:2,display:'flex',justifyContent:profileCreationEnabled?'flex-end':'flex-start'}}><span style={{width:9,height:9,borderRadius:'50%',background:'#fff'}}/></span>{profileCreationEnabled?'CREATING…':'START PROFILE CREATION'}</button></div></div>}</section>
  <section className="team-ai-diagnostics" style={{marginTop:10,padding:'12px 14px',border:'1px solid #cbd5e1',borderLeft:'4px solid #0f766e',borderRadius:10,background:'#f8fffe',color:'#163b3a',display:'grid',gap:10}}>
   <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}><div><strong style={{fontSize:12}}>AI Intelligent Team Management</strong><div style={{fontSize:9,color:'#52716e',marginTop:3}}>Account opening diagnostics · Missing information · Recommended corrections</div></div>
    <button type="button" role="switch" aria-checked={diagnosticsChecked} disabled={busy} onClick={()=>{if(diagnosticsChecked){setDiagnosticsChecked(false);setPreflight(null);setPreflightReportOpen(false);setNotice('');}else void runIntelligentDiagnostics();}} style={{display:'inline-flex',alignItems:'center',gap:7,minHeight:27,padding:'3px 8px',border:'1px solid '+(diagnosticsChecked?'#15803d':'#64748b'),borderRadius:18,background:diagnosticsChecked?'#15803d':'#475569',color:'#fff',fontSize:8,fontWeight:850,cursor:busy?'not-allowed':'pointer',whiteSpace:'nowrap'}}><span style={{width:23,height:12,borderRadius:20,background:'#ffffff66',padding:2,display:'flex',justifyContent:diagnosticsChecked?'flex-end':'flex-start'}}><span style={{width:8,height:8,borderRadius:'50%',background:'#fff'}}/></span>{busy?'CHECKING…':diagnosticsChecked?'CHECKED':'NOT CHECKED'}</button>
   </div>
   <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:6}}>
    <button type="button" aria-pressed={diagnosticTab==='account'} onClick={()=>setDiagnosticTab('account')} style={{padding:'8px 5px',border:'1px solid '+(diagnosticTab==='account'?'#0f766e':'#cbd5e1'),borderRadius:7,background:diagnosticTab==='account'?'#dff7f1':'#fff',color:'#164e45',fontSize:9,fontWeight:800,cursor:'pointer',lineHeight:1.35}}>Account Opening Diagnostics</button>
    <button type="button" aria-pressed={diagnosticTab==='missing'} onClick={()=>setDiagnosticTab('missing')} style={{padding:'8px 5px',border:'1px solid '+(diagnosticTab==='missing'?'#0f766e':'#cbd5e1'),borderRadius:7,background:diagnosticTab==='missing'?'#dff7f1':'#fff',color:'#164e45',fontSize:9,fontWeight:800,cursor:'pointer',lineHeight:1.35}}>Missing Information</button>
    <button type="button" aria-pressed={diagnosticTab==='corrections'} onClick={()=>setDiagnosticTab('corrections')} style={{padding:'8px 5px',border:'1px solid '+(diagnosticTab==='corrections'?'#0f766e':'#cbd5e1'),borderRadius:7,background:diagnosticTab==='corrections'?'#dff7f1':'#fff',color:'#164e45',fontSize:9,fontWeight:800,cursor:'pointer',lineHeight:1.35}}>Recommended Corrections</button>
   </div>
   {!diagnosticsChecked?<div style={{fontSize:10,lineHeight:1.55,padding:'8px 9px',border:'1px dashed #94a3b8',borderRadius:7,background:'#fff'}}>Switch to <b>CHECKED</b> to run Account Preflight and validate active employee directory details, Auth accounts, profiles, role/scope assignments, and Concern memberships. This check is read-only; it will not create or change accounts.</div>:!preflight?<div role="alert" style={{fontSize:10,color:'#991b1b'}}>The diagnostics could not be completed. Please try CHECKED again after resolving the displayed error.</div>:diagnosticTab==='account'?<div style={{display:'grid',gap:8}}>
    <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:6}}>{[['Active Employees',preflight.summary.active_members??0],['Records with Gaps',profileDiagnostics.length],['Existing Auth Accounts',preflight.summary.existing_auth_accounts??0],['Missing Auth Accounts',preflight.summary.missing_auth_accounts??0],['Missing Profiles',preflight.rows.filter(row=>String(row.account_status||'').toLowerCase()==='active'&&/^no profile$/i.test(row.profile_status||'')).length],['Missing Concern Membership',preflight.summary.missing_concern_memberships??0]].map(([label,value])=><div key={String(label)} style={{padding:8,border:'1px solid #dbeafe',borderRadius:7,background:'#fff'}}><small>{label}</small><strong style={{display:'block',fontSize:17,color:label==='Records with Gaps'&&Number(value)>0?'#b91c1c':'inherit'}}>{value}</strong></div>)}</div>
    <div style={{fontSize:9,fontWeight:800}}>Employee-by-employee account status</div><div style={{maxHeight:260,overflow:'auto',background:'#fff',border:'1px solid #dbeafe',borderRadius:7}}><table className="team-table"><thead><tr><th>Employee</th><th>Auth</th><th>Profile</th><th>Assignment</th><th>Concern</th><th>Validation</th></tr></thead><tbody>{preflight.rows.filter(row=>String(row.account_status||'').toLowerCase()==='active').map(row=><tr key={row.employee_id}><td>{row.full_name}<small>{row.employee_id} · {row.designation}</small></td><td>{row.auth_status}</td><td>{row.profile_status}</td><td>{row.assignment_status}</td><td>{row.tenant_status}</td><td>{row.validation_status}</td></tr>)}</tbody></table></div>
   </div>:diagnosticTab==='missing'?<div style={{display:'grid',gap:8}}><strong style={{fontSize:10}}>Missing Information — {profileDiagnostics.length} employee record(s)</strong>{profileDiagnostics.length===0?<div style={{fontSize:10,color:'#166534',padding:9,background:'#fff',borderRadius:7}}>No missing information or account issues were detected for active employees.</div>:profileDiagnostics.map(({row,issues})=><article key={row.employee_id} style={{padding:'9px 10px',border:'1px solid #f3c7a5',borderRadius:8,background:'#fff',display:'grid',gap:6}}><div><strong style={{fontSize:10}}>{row.full_name||'Name missing'} · {row.designation||'Designation missing'}</strong><div style={{fontSize:9,color:'#617777'}}>Employee ID: {row.employee_id}</div></div>{issues.map((issue,index)=><div key={index} style={{fontSize:9,lineHeight:1.5}}><b style={{color:'#9a3412'}}>{issue.title}:</b> {issue.detail}</div>)}<div style={{fontSize:8,color:'#718582'}}>Auth: {row.auth_status} · Profile: {row.profile_status} · Assignment: {row.assignment_status} · Concern: {row.tenant_status} · Directory: {row.validation_status}</div></article>)}</div>:<div style={{display:'grid',gap:8}}><strong style={{fontSize:10}}>Recommended Corrections</strong>{profileDiagnostics.length===0?<div style={{fontSize:10,color:'#166534',padding:9,background:'#fff',borderRadius:7}}>No corrections are currently required.</div>:profileDiagnostics.map(({row,member,issues})=><article key={row.employee_id} style={{padding:'9px 10px',border:'1px solid #cbd5e1',borderRadius:8,background:'#fff',display:'grid',gap:7}}><div><strong style={{fontSize:10}}>{row.full_name||'Name missing'} · {row.designation||'Designation missing'}</strong><div style={{fontSize:9,color:'#617777'}}>Employee ID: {row.employee_id}</div></div>{issues.map((issue,index)=><div key={index} style={{fontSize:9,lineHeight:1.5}}><b style={{color:'#0f766e'}}>{issue.title} — Action:</b> {issue.detail}</div>)}{member&&<button type="button" onClick={()=>open('edit',member)} style={{justifySelf:'start',border:'1px solid #0f766e',borderRadius:6,background:'#e6fffb',color:'#0f766e',padding:'6px 9px',fontSize:9,fontWeight:800,cursor:'pointer'}}>EDIT DIRECTORY RECORD</button>}<div style={{fontSize:8,color:'#718582'}}>System account, role assignment, or Concern membership problems may require authorized Admin provisioning; directory editing alone will not automatically repair them.</div></article>)}</div>}
   <small style={{fontSize:8,lineHeight:1.45,color:'#607875'}}>Diagnostics use verified Account Preflight rules and are read-only. The recommendation engine does not invent HR values or automatically modify employee records.</small>
  </section>
  {(selectedImportFile||notice)&&<section className="team-panel" role="status" aria-live="polite" style={{marginTop:8,padding:12,border:'1px solid #64748b',borderRadius:8,background:'#fff',color:'#17212b',overflowWrap:'anywhere'}}><strong>{selectedImportFile?'Selected file: '+selectedImportFile:'Team Management status'}</strong>{notice&&<p style={{margin:'6px 0 0',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{notice}</p>}</section>}
  <section className="team-panel">
   <ExportScopeFilters rows={baseFiltered.map(m=>({...m,employeeName:m.name,designation:m.role})) as any[]} optionRows={members.map(m=>({...m,employeeId:m.employeeId,employeeName:m.name,designation:m.role})) as any[]} value={scope} onChange={setScope} className="team-advanced-filters" collapsible defaultCollapsed>
    <div className="team-filters">
     <label className="team-search"><Search size={13}/><input placeholder="Search Employee Name, Employee ID, mobile, email, area or DB point" value={query} onChange={e=>setQuery(e.target.value)}/></label>
     <select aria-label="Designation filter" value={role} onChange={e=>setRole(e.target.value)}><option>All Designations</option>{designations.map(x=><option key={x}>{x}</option>)}</select>
     <select aria-label="Region filter" value={region} onChange={e=>setRegion(e.target.value)}><option>All Regions</option>{regions.map(x=><option key={x}>{x}</option>)}</select>
     <select aria-label="Area filter" value={areaFilter} onChange={e=>setAreaFilter(e.target.value)}><option>All Areas</option>{areas.map(x=><option key={x}>{x}</option>)}</select>
     <select aria-label="DB Point filter" value={dbPointFilter} onChange={e=>setDbPointFilter(e.target.value)}><option>All DB Points</option>{dbPoints.map(x=><option key={x}>{x}</option>)}</select>
     <select aria-label="Status filter" value={status} onChange={e=>setStatus(e.target.value)}><option>All Status</option><option>Active</option><option>Inactive</option></select>
     <button className="team-export" onClick={exportCsv}><Download size={12}/> Export</button>
     <button className="team-filter-reset" onClick={()=>{setQuery('');setRole('All Designations');setRegion('All Regions');setAreaFilter('All Areas');setDbPointFilter('All DB Points');setStatus('All Status');setScope(emptyExportScope)}}>Reset Filters</button>
    </div>
   </ExportScopeFilters>
   <div className="team-directory-scroll"><table className="team-table"><thead><tr><th>Employee Name (Designation)</th><th>Zone / Division</th><th>Region / Area</th><th>DB Point</th><th>Employee Status</th><th>Login Account</th><th>Actions</th></tr></thead><tbody>{filtered.map(m=><tr key={m.id||m.employeeId}><td><b>{m.name||m.employeeId} ({m.role||'—'})</b><small>Employee ID: {m.employeeId}</small></td><td>{m.zone||'—'} / {m.division||'—'}</td><td>{m.region||'—'} / {m.area||'—'}</td><td>{m.dbPoint|| (m.status==='Active'&&m.role.trim().toUpperCase()==='SO'?<span className="team-status pending">Pending Assignment</span>:'—')}</td><td><span className={'team-status '+m.status.toLowerCase()}>{m.status}</span></td><td><span className={'team-status '+(accountIsReady(m.employeeId)?'active':'pending')} title={accountStatusLabel(m)}>{accountStatusLabel(m)}</span></td><td><div className="team-row-actions"><button title="View" onClick={()=>open('view',m)}><Eye size={13}/></button><button title="Edit assignment" onClick={()=>open('edit',m)}><Pencil size={13}/></button>{m.status==='Active'&&<button className="team-export team-account-action" disabled={busy||accountIsReady(m.employeeId)} title={accountIsReady(m.employeeId)?"Login account successfully created":"Create a login account for this employee"} onClick={()=>void createEmployeeAccount(m)} style={{background:accountIsReady(m.employeeId)?"#15803d":"#b91c1c",borderColor:accountIsReady(m.employeeId)?"#15803d":"#b91c1c",color:"#fff",cursor:accountIsReady(m.employeeId)?"default":"pointer"}}><ShieldCheck size={13}/><span>{accountIsReady(m.employeeId)?"Account Success":"Create Login Account"}</span></button>}<button disabled={busy} title={m.status==='Active'?'Deactivate':'Activate'} onClick={()=>void toggle(m)}>{m.status==='Active'?<UserX size={13}/>:<UserCheck size={13}/>}</button></div></td></tr>)}</tbody></table>{loading&&<div className="team-empty">Loading central employee directory…</div>}{!loading&&filtered.length===0&&<div className="team-empty">No team members match the selected filters.</div>}</div>
   <div className="team-foot">Showing {filtered.length} of {members.length} members · {localPreview?'Local development preview':'Supabase Central Database'}</div>
  </section>
  {bulkProgress&&<p className="team-foot" role="status">Bulk account setup: {bulkProgress.done} of {bulkProgress.total} processed. Keep this page open until it finishes.</p>}
  {selectedImportFile&&<p className="team-foot" role="status">Selected file: {selectedImportFile}</p>}
  {notice&&<p className="team-foot" role="status" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{notice}</p>}
  {preflight&&preflightReportOpen&&<div className="team-modal-backdrop" role="presentation" onClick={()=>setPreflightReportOpen(false)}><section className="team-modal" role="dialog" aria-modal="true" aria-label="Account Preflight Results" onClick={e=>e.stopPropagation()} style={{width:'min(1100px,96vw)',maxWidth:'1100px'}}><header><h3>Account Preflight — Read Only</h3><button onClick={()=>setPreflightReportOpen(false)}><X size={15}/></button></header><p>This report checks existing Auth accounts, directory completeness, Concern membership and designation mapping. It does not create, change or delete any account.</p><div className="team-stats"><article><span>Directory Members</span><strong>{preflight.summary.directory_members??0}</strong></article><article><span>Existing Auth</span><strong>{preflight.summary.existing_auth_accounts??0}</strong></article><article><span>Missing Auth</span><strong>{preflight.summary.missing_auth_accounts??0}</strong></article><article><span>Pending DB Point</span><strong>{preflight.summary.pending_db_point??0}</strong></article><article><span>Needs Review</span><strong>{preflight.summary.needs_review??0}</strong></article><article><span>Directory Ready</span><strong>{preflight.summary.directory_ready??0}</strong></article><article><span>Missing Concern Membership</span><strong>{preflight.summary.missing_concern_memberships??0}</strong></article><article><span>Needs Role Mapping</span><strong>{preflight.summary.needs_role_mapping??0}</strong></article></div><div className="team-table-wrap" style={{maxHeight:'55vh',overflow:'auto'}}><table className="team-table"><thead><tr><th>Employee ID</th><th>Full Name</th><th>Designation</th><th>Auth Account</th><th>Profile</th><th>Concern Membership</th><th>Validation</th><th>Notes</th></tr></thead><tbody>{preflight.rows.map(row=><tr key={row.employee_id}><td>{row.employee_id}</td><td>{row.full_name}</td><td>{row.designation}</td><td>{row.auth_status}</td><td>{row.profile_status}</td><td>{row.tenant_status}</td><td>{row.validation_status}</td><td>{row.validation_notes||row.assignment_status}</td></tr>)}</tbody></table></div><footer><button className="team-primary" onClick={()=>setPreflightReportOpen(false)}>Close Report</button></footer></section></div>}
  {importPreview&&<div className="team-modal-backdrop" role="presentation" onClick={()=>!busy&&setImportPreview(null)}><section className="team-modal" role="dialog" aria-modal="true" aria-label="V5 Excel import preview" onClick={e=>e.stopPropagation()} style={{width:'min(1000px,96vw)',maxWidth:'1000px'}}><header><h3>{importMode==='dbpoint'?'Review SO DB Point-Only Import':'V5 Multi-Sheet Import Preview'}</h3><button onClick={()=>setImportPreview(null)}><X size={15}/></button></header><div className="team-stats"><article><span>Employee Rows</span><strong>{importPreview.length}</strong></article><article><span>Existing IDs</span><strong>{importAudit?.existing??0}</strong></article><article><span>New IDs</span><strong>{importAudit?.newRows??0}</strong></article><article><span>DB Point Master</span><strong>{importAudit?.dbPoints??0}</strong></article><article><span>Provisional Names</span><strong>{importAudit?.provisional??0}</strong></article></div><p>Worksheets read: All Users, Hierarchy Rules and DB Point Master. Existing Employee IDs will be updated from All Users; new IDs will be added. Only source workbook values are imported; after confirmation, the system automatically validates the directory and creates accounts for eligible operational employees. Incomplete mappings and elevated or unmapped roles remain pending review; no rows are deleted.</p>{importAudit?.errors.length? <div role="alert" style={{color:'#b91c1c',maxHeight:180,overflow:'auto'}}><b>Import blocked — validation errors ({importAudit.errors.length})</b><ul>{importAudit.errors.map((item,i)=><li key={i}>{item}</li>)}</ul></div>:<p role="status" style={{color:'#15803d'}}>No blocking validation errors found.</p>}{!!importAudit?.warnings.length&&<div style={{maxHeight:180,overflow:'auto'}}><b>Warnings / administrative review ({importAudit.warnings.length})</b><ul>{importAudit.warnings.map((item,i)=><li key={i}>{item}</li>)}</ul></div>}<footer><button className="team-cancel" disabled={busy} onClick={()=>setImportPreview(null)}>Cancel</button><button className="team-primary" disabled={busy||!!importAudit?.errors.length} onClick={()=>void confirmImport()}>{busy?'Importing…':importMode==='dbpoint'?'Update SO DB Points':'Confirm V5 Import'}</button></footer></section></div>}
  {modal&&<div className="team-modal-backdrop" role="presentation" onClick={()=>setModal(null)}><section className="team-modal" role="dialog" aria-modal="true" aria-label="Team member details" onClick={e=>e.stopPropagation()}><header><h3>{modal==='add'?'Add Team Member':modal==='edit'?'Edit Team Member':'Team Member Details'}</h3><button onClick={()=>setModal(null)}><X size={15}/></button></header>
   <div className="team-form-grid">
    <label>Full Name<input disabled={modal==='view'} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    <label>Employee ID<input disabled={modal==='view'} value={draft.employeeId} onChange={e=>setDraft({...draft,employeeId:e.target.value})}/></label>
    <label>Designation<input list="team-designation-options" autoComplete="off" placeholder="Type to search or select" disabled={modal==='view'} value={draft.role} onChange={e=>setDraft({...draft,role:e.target.value})}/><datalist id="team-designation-options">{designations.map(x=><option key={x} value={x}/>)}</datalist></label>
    <label>Account Status<input list="team-status-options" autoComplete="off" disabled={modal==='view'} value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value as Member['status']})}/><datalist id="team-status-options"><option value="Active"/><option value="Inactive"/></datalist></label>
    {locationField('Zone','zone',zones)}{locationField('Division','division',filteredDivisions)}{locationField('Region','region',filteredRegions)}{locationField('Area','area',filteredAreas)}{locationField('DB Point (Optional — can be assigned later)','dbPoint',filteredDbPoints)}
    <label>Access Scope<input list="team-access-scope-options" autoComplete="off" placeholder="Type to search or select" disabled={modal==='view'} value={draft.accessScope} onChange={e=>setDraft({...draft,accessScope:e.target.value})}/><datalist id="team-access-scope-options">{accessScopes.map(x=><option key={x} value={x}/>)}</datalist></label>
    <label>Login ID<input disabled={modal==='view'} value={draft.loginId} onChange={e=>setDraft({...draft,loginId:e.target.value})}/></label>
    <label>Mobile Number<input disabled={modal==='view'} value={draft.mobile} onChange={e=>setDraft({...draft,mobile:e.target.value})}/></label>
    <label>Email<input disabled={modal==='view'} value={draft.email} onChange={e=>setDraft({...draft,email:e.target.value})}/></label>
    <label>Joining Date<input type="date" disabled={modal==='view'} value={draft.joiningDate} onChange={e=>setDraft({...draft,joiningDate:e.target.value})}/></label>
    <label>Reporting Parent Type<input list="team-parent-type-options" autoComplete="off" placeholder="Type to search or select" disabled={modal==='view'} value={draft.reportingParentType} onChange={e=>setDraft({...draft,reportingParentType:e.target.value,reportingParentName:''})}/><datalist id="team-parent-type-options">{parentTypes.map(x=><option key={x} value={x}/>)}</datalist></label>
    <label>Reporting Parent Name<input list="team-parent-name-options" autoComplete="off" placeholder="Type to search or select" disabled={modal==='view'} value={draft.reportingParentName} onChange={e=>setDraft({...draft,reportingParentName:e.target.value})}/><datalist id="team-parent-name-options">{parentNames.map(x=><option key={x} value={x}/>)}</datalist></label>
    <label>Remarks<input disabled={modal==='view'} value={draft.remarks} onChange={e=>setDraft({...draft,remarks:e.target.value})}/></label>
   </div>
   <footer>{modal==='view'?<button onClick={()=>setModal(null)}>Close</button>:<><button className="team-cancel" onClick={()=>setModal(null)}>Cancel</button><button className="team-primary" disabled={busy} onClick={()=>void save()}>{busy?'Saving…':'Save Member'}</button></>}</footer>
  </section></div>}
 </main>;
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardList, RefreshCw, RotateCcw, Save, Send, Trash2 } from 'lucide-react';
import { supabase } from './lib/supabase';
import { getCentralSkuMaster, sortCentralSkusByCompanyMasterOrder } from './domain/skuMaster';
import { getPreviousReportingDate, getReportingDate } from './domain/reportingDate';
import { offlineLinesMatch } from './domain/imsOfflineSubmission';
import { useDisplayUnit, unitLabel } from './domain/displayUnit';
import ExportScopeFilters from './ExportScopeFilters';
import ReportExportActions from './ReportExportActions';
import { emptyExportScope, exportSingleSheetXlsx, filterExportRows, type ExportScopeSelection } from './domain/exportScope';

type Role = 'so' | 'asm' | 'rsm' | 'division_manager' | 'admin' | 'other';
type ActionPermissions = Partial<Record<'create' | 'edit' | 'delete' | 'approve' | 'return' | 'export' | 'download', boolean>>;
type OrgUnit = { id: string; code: string; name: string; unit_type: string };
type Sku = { id: string; sku_code: string; sku_name: string; category: string | null; sub_category: string | null; is_active: boolean };
type Line = { id?: string; sku_id: string; order_qty: number; order_value: number; ims_qty: number; ims_value: number };
type Report = {
  id: string; so_unit_id: string; report_date: string; status: 'pending_approval' | 'approved' | 'pending_correction' | 'deleted';
  entered_by: string; entered_at: string; entry_reason: string; approved_at: string | null;
  rollback_reason: string | null; sales_entry_lines: Line[];
};
type Quantity = { orderCartons: number; orderPieces: number; imsCartons: number; imsPieces: number };
type OfflineSubmission = { id:string; ownerUserId:string; soUnitId:string; reportDate:string; lines:Line[]; entryReason:string; createdAt:string };
const OFFLINE_SUBMISSION_KEY='sms-ims-offline-submissions-v1';
const readNativeOfflineSubmissions=():{available:boolean;submissions:OfflineSubmission[]}=>{
  if(!window.ImsNative?.getOfflineSubmissions)return {available:false,submissions:[]};
  try{
    const native=window.ImsNative.getOfflineSubmissions();
    const parsed=JSON.parse(native||'{}');
    if(parsed.error||!Array.isArray(parsed.submissions))return {available:false,submissions:[]};
    return {available:true,submissions:parsed.submissions as OfflineSubmission[]};
  }catch{return {available:false,submissions:[]};}
};
const readOfflineSubmissions=():OfflineSubmission[]=>{
  const native=readNativeOfflineSubmissions();
  if(window.ImsNative?.getOfflineSubmissions)return native.available?native.submissions:[];
  try{const value=JSON.parse(localStorage.getItem(OFFLINE_SUBMISSION_KEY)||'[]');return Array.isArray(value)?value:[];}catch{return [];}
};
const number = (value: unknown) => Number(value || 0);
const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });
const emptyQuantity = (): Quantity => ({ orderCartons: 0, orderPieces: 0, imsCartons: 0, imsPieces: 0 });

export default function CentralDailySalesReport({ permissions = {} }: { permissions?: ActionPermissions }) {
  const canExport = permissions.export === true || permissions.download === true;
  const canCreate = permissions.create === true;
  const canEdit = permissions.edit === true;
  const canDelete = permissions.delete === true;
  const canApprove = permissions.approve === true;
  const [displayUnit] = useDisplayUnit();
  const displayLabel = unitLabel(displayUnit);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actorRole, setActorRole] = useState<Role>('other');
  const [actorUserId,setActorUserId]=useState('');
  const [offlineSubmissions,setOfflineSubmissions]=useState<OfflineSubmission[]>(()=>readOfflineSubmissions());
  const syncingOfflineRef=useRef(false);
  const [actorName, setActorName] = useState('');
  const [actorEmployeeCode, setActorEmployeeCode] = useState('');
  const [soUnits, setSoUnits] = useState<OrgUnit[]>([]);
  const [skus, setSkus] = useState<Sku[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [teamDirectory, setTeamDirectory] = useState<any[]>([]);
  const [scope, setScope] = useState<ExportScopeSelection>(emptyExportScope);
  const [isAdmin, setIsAdmin] = useState(false);
  const [date, setDate] = useState(() => getReportingDate());
  const [soUnitId, setSoUnitId] = useState('');
  const [soSearch, setSoSearch] = useState('');
  const [quantities, setQuantities] = useState<Record<string, Quantity>>({});
  const [entryReason, setEntryReason] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editingReportId, setEditingReportId] = useState('');
  const [editOriginTab, setEditOriginTab] = useState<'Entry' | 'History' | 'Approval Inbox'>('History');
  const [tab, setTab] = useState<'Entry' | 'History' | 'Approval Inbox'>('Entry');
  const [actionReason, setActionReason] = useState('');
  const [actionReport, setActionReport] = useState('');

  const skuMaster = useMemo(() => new Map(getCentralSkuMaster().map(s => [s.code, s])), []);
  const orderedSkus = useMemo(() => sortCentralSkusByCompanyMasterOrder(skus), [skus]);
  const previousDate = useMemo(() => getPreviousReportingDate(date), [date]);
  const editingReport = useMemo(() => reports.find(r => r.id === editingReportId), [reports, editingReportId]);
  const soById = useMemo(() => new Map(soUnits.map(s => [s.id, s])), [soUnits]);
  const previousReport = useMemo(() => reports.find(r => r.so_unit_id === soUnitId && r.report_date === previousDate && r.status !== 'deleted' && r.sales_entry_lines.some(line => number(line.order_qty) > 0)), [reports, soUnitId, previousDate]);
  const currentDateReport = useMemo(() => reports.find(r => r.so_unit_id === soUnitId && r.report_date === date && r.status !== 'deleted'), [reports, soUnitId, date]);
  const currentDateOfflineQueued=offlineSubmissions.some(item=>item.soUnitId===soUnitId&&item.reportDate===date);
  const visibleOfflineSubmissions=offlineSubmissions.filter(item=>item.ownerUserId===actorUserId);
  const hasOtherAccountOfflineSubmissions=offlineSubmissions.some(item=>item.ownerUserId!==actorUserId);
  const previousSkuIds = useMemo(() => new Set((previousReport?.sales_entry_lines || []).filter(l => number(l.order_qty) > 0).map(l => l.sku_id)), [previousReport]);
  // IMS shows only SKUs with a positive Order quantity: the report being corrected, or the previous-day order for a new entry.
  const imsSkuIds = useMemo(() => new Set(editingReport ? editingReport.sales_entry_lines.filter(line => number(line.order_qty) > 0).map(line => line.sku_id) : [...previousSkuIds]), [previousSkuIds, editingReport]);
  const imsSkus = useMemo(() => orderedSkus.filter(sku => imsSkuIds.has(sku.id)), [orderedSkus, imsSkuIds]);
  const orderTotal = useMemo(() => skus.reduce((sum, sku) => sum + number(quantities[sku.id]?.orderCartons) + number(quantities[sku.id]?.orderPieces) / Math.max(1, number(skuMaster.get(sku.sku_code)?.piecesPerCarton)), 0), [skus, quantities, skuMaster]);
  const imsTotal = useMemo(() => imsSkus.reduce((sum, sku) => sum + number(quantities[sku.id]?.imsCartons) + number(quantities[sku.id]?.imsPieces) / Math.max(1, number(skuMaster.get(sku.sku_code)?.piecesPerCarton)), 0), [imsSkus, quantities, skuMaster]);
  const previousOrderTotal = useMemo(() => (previousReport?.sales_entry_lines || []).reduce((sum, line) => sum + number(line.order_qty), 0), [previousReport]);
  const nonExecutionQty = Math.max(0, previousOrderTotal - imsTotal);
  const nonExecutionRate = previousOrderTotal ? nonExecutionQty / previousOrderTotal * 100 : 0;
  const valueFor = useCallback((sku: Sku, qty: number) => qty * number(skuMaster.get(sku.sku_code)?.tpRate ?? skuMaster.get(sku.sku_code)?.price), [skuMaster]);

  const load = useCallback(async () => {
    const client = supabase;
    if (!client) { setError('Supabase is not configured.'); setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError || !userData.user) throw new Error('Please sign in again to access Sales Entry.');
      const userId = userData.user.id;
      setActorUserId(userId);
      setOfflineSubmissions(readOfflineSubmissions());
      const [{ data: profile, error: profileError }, { data: assignment, error: assignmentError }, { data: units, error: unitsError }, { data: skuRows, error: skuError }, { data: adminValue, error: adminError }, { data: directoryRows, error: directoryError }] = await Promise.all([
        client.from('user_profiles').select('display_name,employee_code,is_active').eq('user_id', userId).maybeSingle(),
        client.from('user_scope_assignments').select('role,org_unit_id').eq('user_id', userId).eq('is_active', true).eq('is_primary', true).maybeSingle(),
        client.from('org_units').select('id,code,name,unit_type').eq('unit_type', 'so').eq('is_active', true).order('name'),
        client.from('sku_items').select('id,sku_code,sku_name,category,sub_category,is_active').eq('is_active', true).order('sku_code'),
        client.rpc('sales_entry_is_admin'),
        client.from('team_directory').select('employee_id,full_name,designation,zone,division,region,area').order('employee_id')
      ]);
      if (profileError) throw profileError;
      if (assignmentError) throw assignmentError;
      if (unitsError) throw unitsError;
      if (skuError) throw skuError;
      if (adminError) throw adminError;
      if (!directoryError) setTeamDirectory((directoryRows || []).map((row:any) => ({ employeeId:String(row.employee_id || ''), employeeName:String(row.full_name || ''), name:String(row.full_name || ''), designation:String(row.designation || ''), zone:String(row.zone || '').trim().toUpperCase(), division:String(row.division || '').trim().toUpperCase(), region:String(row.region || '').trim().toUpperCase(), area:String(row.area || '').trim().toUpperCase() })));
      else setTeamDirectory([]);
      if (!profile?.is_active || !assignment) throw new Error('Active employee profile and primary role assignment are required.');
      const role = String(assignment.role || 'other');
      const normalizedRole: Role = adminValue === true || role === 'admin' ? 'admin' : role === 'so' ? 'so' : role === 'asm' ? 'asm' : role === 'rsm' || role === 'region_manager' ? 'rsm' : role === 'division_manager' ? 'division_manager' : 'other';
      setActorRole(normalizedRole); setActorName(profile.display_name || ''); setActorEmployeeCode(profile.employee_code || '');
      setIsAdmin(adminValue === true);
      const allUnits = (units || []) as OrgUnit[];
      let allowedUnits = allUnits;
      if (normalizedRole === 'so') allowedUnits = allUnits.filter(u => u.id === assignment.org_unit_id);
      else if (normalizedRole === 'asm' || normalizedRole === 'rsm') {
        const checks = await Promise.all(allUnits.map(async unit => {
          const { data, error: scopeError } = await client.rpc('sales_entry_can_act_for_so', { p_so_unit_id: unit.id });
          if (scopeError) throw scopeError;
          return data === true ? unit : null;
        }));
        allowedUnits = checks.filter((u): u is OrgUnit => !!u);
      }
      setSoUnits(allowedUnits);
      setSoUnitId(current => allowedUnits.some(u => u.id === current) ? current : normalizedRole === 'so' ? (allowedUnits[0]?.id || '') : '');
      setSkus((skuRows || []) as Sku[]);
      const { data: reportRows, error: reportError } = await client.from('sales_entry_reports').select('id,so_unit_id,report_date,status,entered_by,entered_at,entry_reason,approved_at,rollback_reason,sales_entry_lines(id,sku_id,order_qty,order_value,ims_qty,ims_value)').order('report_date', { ascending: false });
      if (reportError) throw reportError;
      setReports((reportRows || []) as unknown as Report[]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load central Sales Entry data.'); }
    finally { setLoading(false); }
  }, []);

  const queueOfflineSubmission=useCallback((submission:Omit<OfflineSubmission,'id'|'createdAt'>)=>{
    if(!submission.ownerUserId)throw new Error('The signed-in employee identity is unavailable; the offline entry was not saved.');
    const current=readOfflineSubmissions();
    let legacyConflict=false;
    if(window.ImsNative?.getOfflineSubmissions){
      try{
        const legacy=JSON.parse(localStorage.getItem(OFFLINE_SUBMISSION_KEY)||'[]');
        legacyConflict=Array.isArray(legacy)&&legacy.some((item:OfflineSubmission)=>item.soUnitId===submission.soUnitId&&item.reportDate===submission.reportDate);
      }catch{legacyConflict=true;}
    }
    if(legacyConflict||current.some(item=>item.soUnitId===submission.soUnitId&&item.reportDate===submission.reportDate)){
      throw new Error('An offline submission is already queued for this SO and reporting date. Synchronize or recover the existing entry before creating another.');
    }
    const entry:OfflineSubmission={...submission,id:crypto.randomUUID(),createdAt:new Date().toISOString()};
    if(window.ImsNative?.markImsSubmittedOffline){
      let result:{persisted?:boolean}={};
      try{result=JSON.parse(window.ImsNative.markImsSubmittedOffline(JSON.stringify({
        reportDate:entry.reportDate,soUnitId:entry.soUnitId,idempotencyKey:entry.id,submission:entry
      }))||'{}');}catch{}
      if(result.persisted!==true)throw new Error('Android Keystore could not safely persist the offline IMS data and reminder stop flag. Submission remains unsaved.');
      const verified=readOfflineSubmissions().some(item=>item.id===entry.id
        &&item.ownerUserId===entry.ownerUserId&&item.soUnitId===entry.soUnitId
        &&item.reportDate===entry.reportDate&&item.entryReason===entry.entryReason
        &&offlineLinesMatch(item.lines,entry.lines));
      if(!verified){
        let rolledBack=false;
        try{
          const rollback=JSON.parse(window.ImsNative.rollbackImsSubmittedOffline(JSON.stringify({
            reportDate:entry.reportDate,soUnitId:entry.soUnitId,idempotencyKey:entry.id
          }))||'{}');
          rolledBack=rollback.cleared===true;
        }catch{}
        throw new Error(rolledBack
          ?'Encrypted Android offline queue verification failed. The unverified entry was safely rolled back and reminders remain active.'
          :'Encrypted Android offline queue verification failed. The entry was preserved because safe rollback could not be confirmed; reminder status needs recovery.');
      }
    }else{
      const next=[...current,entry];
      try{
        localStorage.setItem(OFFLINE_SUBMISSION_KEY,JSON.stringify(next));
        if(!readOfflineSubmissions().some(item=>item.id===entry.id))throw new Error('Local offline queue could not be verified.');
      }catch(error){throw new Error(error instanceof Error?error.message:'Local storage is unavailable; the IMS submission was not queued.');}
    }
    setOfflineSubmissions(readOfflineSubmissions());
    return entry;
  },[]);

  const syncOfflineSubmissions=useCallback(async()=>{
    if(!supabase||!actorUserId||syncingOfflineRef.current)return;
    syncingOfflineRef.current=true;
    try{
    // Import legacy browser-queued entries into the encrypted Android queue before syncing.
    // Remove each legacy copy only after the native queue confirms the exact id and payload.
    if(window.ImsNative?.getOfflineSubmissions&&window.ImsNative?.markImsSubmittedOffline){
      const nativeBefore=readNativeOfflineSubmissions();
      if(!nativeBefore.available){setError('Android offline queue could not be verified. Existing queued submissions were left untouched.');return;}
      let legacy:OfflineSubmission[]=[];
      let migrationBlocked=false;
      try{
        const raw=localStorage.getItem(OFFLINE_SUBMISSION_KEY);
        const stored=JSON.parse(raw||'[]');
        if(Array.isArray(stored))legacy=stored as OfflineSubmission[];
        else if(raw!==null)migrationBlocked=true;
      }catch{
        // Keep malformed legacy data untouched; never silently treat it as an empty queue.
        migrationBlocked=true;
      }
      for(const item of legacy){
        if(!item||!item.id||!item.ownerUserId||!item.soUnitId||!item.reportDate||!Array.isArray(item.lines)){migrationBlocked=true;continue;}
        let persisted=false;
        try{
          const result=JSON.parse(window.ImsNative.markImsSubmittedOffline(JSON.stringify({
            reportDate:item.reportDate,soUnitId:item.soUnitId,idempotencyKey:item.id,submission:item
          }))||'{}');
          persisted=result.persisted===true;
        }catch{}
        if(!persisted){migrationBlocked=true;continue;}
        const nativeAfter=readNativeOfflineSubmissions();
        const verified=nativeAfter.available&&nativeAfter.submissions.some(saved=>
          saved.id===item.id&&saved.ownerUserId===item.ownerUserId&&saved.soUnitId===item.soUnitId
          &&saved.reportDate===item.reportDate&&saved.entryReason===item.entryReason
          &&offlineLinesMatch(saved.lines,item.lines));
        if(verified){
          const remainingLegacy=legacy.filter(saved=>saved.id!==item.id);
          try{
            localStorage.setItem(OFFLINE_SUBMISSION_KEY,JSON.stringify(remainingLegacy));
            legacy=remainingLegacy;
          }catch{
            migrationBlocked=true;
            setError('An offline entry was secured in Android, but its legacy browser copy could not be cleared. It will be checked safely again.');
          }
        }else migrationBlocked=true;
      }
      if(migrationBlocked)setError('Some older offline IMS entries could not yet be verified or read. Their browser copies remain untouched and will not be discarded.');
    }
    if(!navigator.onLine){setOfflineSubmissions(readOfflineSubmissions());return;}
    const queue=readOfflineSubmissions();
    if(!queue.length)return;
    const remaining:OfflineSubmission[]=[];
    let synced=0;
    for(const item of queue){
      if(actorUserId&&item.ownerUserId!==actorUserId){remaining.push(item);continue;}
      const {error:submitError}=await supabase.rpc('sales_entry_submit',{
        p_so_unit_id:item.soUnitId,p_report_date:item.reportDate,p_lines:item.lines,p_entry_reason:item.entryReason
      });
      let committed=!submitError;
      if(submitError){
        const {data:existing,error:checkError}=await supabase.from('sales_entry_reports')
          .select('id,entered_by,status,entry_reason,sales_entry_lines(sku_id,order_qty,order_value,ims_qty,ims_value)')
          .eq('so_unit_id',item.soUnitId).eq('report_date',item.reportDate).maybeSingle();
        committed=!checkError&&Boolean(existing&&existing.entered_by===item.ownerUserId
          &&(existing.entry_reason||'')===item.entryReason&&['pending_approval','pending_correction','approved'].includes(existing.status)
          &&offlineLinesMatch(existing.sales_entry_lines,item.lines));
      }
      if(!committed){remaining.push(item);setError(submitError?.message||'An offline IMS submission is waiting for a valid synchronization window.');continue;}
      if(window.ImsNative?.confirmImsSubmissionSynced){
        let result:{cleared?:boolean}={};
        try{result=JSON.parse(window.ImsNative.confirmImsSubmissionSynced(JSON.stringify({reportDate:item.reportDate,soUnitId:item.soUnitId,idempotencyKey:item.id}))||'{}');}catch{}
        if(result.cleared!==true){remaining.push(item);setError('The report synced, but Android could not clear its local reminder flag yet.');continue;}
      }
      synced+=1;
    }
    if(!window.ImsNative?.getOfflineSubmissions){
      localStorage.setItem(OFFLINE_SUBMISSION_KEY,JSON.stringify(remaining));
      setOfflineSubmissions(remaining);
    }else setOfflineSubmissions(readOfflineSubmissions());
    if(synced){setNotice(synced+' offline IMS submission(s) synchronized successfully.');await load();}
    }finally{syncingOfflineRef.current=false;}
  },[actorUserId,load]);

  useEffect(() => { void load(); }, [load]);
  useEffect(()=>{
    const onOnline=()=>{void syncOfflineSubmissions();};
    window.addEventListener('online',onOnline);
    window.addEventListener('focus',onOnline);
    const retryTimer=window.setInterval(onOnline,60000);
    if(!loading)void syncOfflineSubmissions();
    return()=>{window.clearInterval(retryTimer);window.removeEventListener('online',onOnline);window.removeEventListener('focus',onOnline);};
  },[loading,syncOfflineSubmissions]);

  // Follow the live 09:00 Asia/Dhaka reporting-day boundary. Freeze the date while correcting a returned report.
  useEffect(() => {
    const syncReportingDate = () => {
      if (editingReportId) return;
      const nextDate = getReportingDate();
      setDate(current => {
        if (current !== nextDate) {
          setQuantities({});
          setNotice('Reporting date automatically changed at 09:00 AM Bangladesh time.');
        }
        return nextDate;
      });
    };
    const timer = window.setInterval(syncReportingDate, 10000);
    window.addEventListener('focus', syncReportingDate);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', syncReportingDate); };
  }, [editingReportId]);

  const setQty = (skuId: string, field: keyof Quantity, value: number) => {
    setQuantities(current => ({ ...current, [skuId]: { ...(current[skuId] || emptyQuantity()), [field]: Math.max(0, value) } }));
  };

  const startEdit = (report: Report) => {
    setEditOriginTab(tab);
    setEditingReportId(report.id); setDate(report.report_date); setSoUnitId(report.so_unit_id);
    const next: Record<string, Quantity> = {};
    report.sales_entry_lines.forEach(line => {
      const sku = skus.find(s => s.id === line.sku_id);
      const ppc = Math.max(1, number(sku && skuMaster.get(sku.sku_code)?.piecesPerCarton));
      const orderQty = number(line.order_qty), imsQty = number(line.ims_qty);
      next[line.sku_id] = { orderCartons: Math.floor(orderQty), orderPieces: Math.round((orderQty % 1) * ppc), imsCartons: Math.floor(imsQty), imsPieces: Math.round((imsQty % 1) * ppc) };
    });
    setQuantities(next); setEditReason(''); setTab('Entry'); setNotice('');
  };

  const cancelEdit = () => { const returnTab = editOriginTab === 'Approval Inbox' ? 'Approval Inbox' : 'History'; setEditingReportId(''); setQuantities({}); setEditReason(''); setEntryReason(''); setDate(getReportingDate()); setTab(returnTab); setEditOriginTab('History'); };

  const submit = async () => {
    if (!supabase || !soUnitId) { setError('Select the Sales Officer.'); return; }
    const payload = skus.map(sku => {
      const q = quantities[sku.id] || emptyQuantity();
      const ppc = Math.max(1, number(skuMaster.get(sku.sku_code)?.piecesPerCarton));
      const orderQty = q.orderCartons + q.orderPieces / ppc;
      const imsQty = q.imsCartons + q.imsPieces / ppc;
      return { sku_id: sku.id, order_qty: orderQty, order_value: valueFor(sku, orderQty), ims_qty: imsQty, ims_value: valueFor(sku, imsQty) };
    }).filter(line => line.order_qty > 0 || line.ims_qty > 0);
    if (!payload.length) { setError('Enter at least one Order or IMS quantity.'); return; }
    if (actorRole !== 'so' && !entryReason.trim() && !editingReportId) { setError('Delegated entry reason is required.'); return; }
    if (editingReportId && !editReason.trim()) { setError('Edit reason is required.'); return; }
    if(currentDateOfflineQueued){setError('An offline IMS submission is already queued for this SO and reporting date.');return;}
    setSaving(true); setError(''); setNotice('');
    if(!editingReportId&&actorRole==='so'&&!navigator.onLine){
      try{
        queueOfflineSubmission({ownerUserId:actorUserId,soUnitId,reportDate:date,lines:payload,entryReason:entryReason.trim()});
        setNotice('IMS submission is safely stored on this device. Its local reminder is stopped for this reporting date; automatic synchronization will start when internet returns.');
        cancelEdit();
      }catch(queueError){setError(queueError instanceof Error?queueError.message:'Offline IMS submission could not be stored.');}
      setSaving(false);
      return;
    }
    if(!editingReportId&&actorRole!=='so'&&!navigator.onLine){
      setError('Delegated entries cannot be queued offline. Reconnect to submit securely.');
      setSaving(false);
      return;
    }
    try {
      if (editingReportId) {
        const { error: rpcError } = await supabase.rpc('sales_entry_edit', { p_report_id: editingReportId, p_lines: payload, p_reason: editReason.trim() });
        if (rpcError) throw rpcError;
        setNotice('Report updated and audit history recorded.');
      } else {
        const { error: rpcError } = await supabase.rpc('sales_entry_submit', { p_so_unit_id: soUnitId, p_report_date: date, p_lines: payload, p_entry_reason: entryReason.trim() });
        if (rpcError) throw rpcError;
        setNotice('Report submitted to the shared Approval Inbox.');
      }
      cancelEdit(); await load();
    } catch (e) {
      const failure = e as { message?: string; details?: string; hint?: string; code?: string };
      const parts = [failure?.message, failure?.details, failure?.hint].filter((part): part is string => Boolean(part && part.trim()));
      const diagnostic = parts.join(' — ');
      if(!editingReportId&&actorRole==='so'&&(!navigator.onLine||/network|fetch|timeout|connection/i.test(diagnostic))){
        try{
          queueOfflineSubmission({ownerUserId:actorUserId,soUnitId,reportDate:date,lines:payload,entryReason:entryReason.trim()});
          setNotice('Connection was interrupted. IMS submission is safely queued on this device; local reminders are stopped for this reporting date until synchronization completes.');
          setError('');
          cancelEdit();
          return;
        }catch(queueError){
          setError(queueError instanceof Error?queueError.message:'Network failed and local IMS queue storage was unavailable. Reminders remain active.');
        }
      }else{
        setError(diagnostic || (failure?.code ? `Database error (${failure.code}).` : 'Could not save the Sales Entry. Please retry and contact Admin if the issue continues.'));
      }
      console.error('Sales Entry save failed:', e);
    }
    finally { setSaving(false); }
  };

  const runReportAction = async (report: Report, action: 'approve' | 'delete' | 'rollback') => {
    if (!supabase) return;
    if (action !== 'approve' && !actionReason.trim()) { setError(action === 'rollback' ? 'Rollback reason is required.' : 'Delete reason is required.'); return; }
    setSaving(true); setError(''); setNotice('');
    try {
      const rpc = action === 'approve' ? 'sales_entry_approve' : action === 'delete' ? 'sales_entry_delete' : 'sales_entry_admin_rollback';
      const args = action === 'approve' ? { p_report_id: report.id, p_note: '' } : { p_report_id: report.id, p_reason: actionReason.trim() };
      const { error: rpcError } = await supabase.rpc(rpc, args);
      if (rpcError) throw rpcError;
      setActionReport(''); setActionReason('');
      setNotice(action === 'approve' ? 'Report approved. It is now included in approved reports.' : action === 'delete' ? 'Pending report soft-deleted and audited.' : 'Report rolled back to Pending Correction and removed from approved reports.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'The requested workflow action failed.'); }
    finally { setSaving(false); }
  };

  const statusLabel = (status: Report['status']) => status === 'pending_approval' ? 'Pending Approval' : status === 'pending_correction' ? 'Pending Correction' : status === 'approved' ? 'Approved' : 'Deleted';
  const scopedReports = useMemo(() => filterExportRows(reports.map(report => {
    const so = soById.get(report.so_unit_id);
    const member = teamDirectory.find((row:any) => String(row.employeeId) === String(so?.code || ''));
    return { ...report, employeeId:so?.code || '', employeeName:so?.name || '', designation:member?.designation||'SO', zone:member?.zone || '', division:member?.division || '', region:member?.region || '', area:member?.area || '' };
  }), scope), [reports, soById, teamDirectory, scope]);
  const visibleReports = scopedReports as Report[];
  const pending = visibleReports.filter(r => r.status === 'pending_approval' || r.status === 'pending_correction');
  const history = visibleReports.filter(r => r.status !== 'deleted');
  const selectedSo = soById.get(soUnitId);
  const exportVisibleReport = () => {
    const rows = tab === 'Approval Inbox' ? pending : history;
    const headers = ['Report Date', 'Employee Name', 'Employee ID', 'Designation', 'Order Quantity', 'Order Value (BDT)', 'IMS Quantity', 'IMS Value (BDT)', 'Status'];
    const data = rows.map(report => {
      const so = soById.get(report.so_unit_id);
      return [
        report.report_date,
        so?.name || so?.code || report.so_unit_id,
        so?.code || '',
        teamDirectory.find((member:any)=>String(member.employeeId)===String(so?.code||''))?.designation || 'SO',
        report.sales_entry_lines.reduce((sum, line) => sum + number(line.order_qty), 0),
        report.sales_entry_lines.reduce((sum, line) => sum + number(line.order_value), 0),
        report.sales_entry_lines.reduce((sum, line) => sum + number(line.ims_qty), 0),
        report.sales_entry_lines.reduce((sum, line) => sum + number(line.ims_value), 0),
        statusLabel(report.status),
      ];
    });
    exportSingleSheetXlsx(
      tab === 'Approval Inbox' ? 'central-sales-approval-inbox.xlsx' : 'central-sales-entry-history.xlsx',
      tab === 'Approval Inbox' ? 'Approval Inbox' : 'Entry History',
      headers,
      data,
      {
        'Report View': tab,
        'Regions': scope.regions.join(', '),
        'Areas': scope.areas.join(', '),
        'Zones': scope.zones.join(', '),
        'Divisions': scope.divisions.join(', '),
        'Employee IDs': scope.employees.join(', '),
        'Categories': scope.categories.join(', '),
        'Sub Categories': scope.subcategories.join(', '),
        'SKUs': scope.skus.join(', '),
      },
    );
  };
  const filteredSoUnits = useMemo(() => {
    const q = soSearch.trim().toLocaleLowerCase();
    const rows = soUnits.map(so => { const member=teamDirectory.find((row:any)=>String(row.employeeId)===String(so.code)); return {...so,employeeId:so.code,employeeName:so.name,designation:member?.designation||'SO',zone:member?.zone||'',division:member?.division||'',region:member?.region||'',area:member?.area||''}; });
    return filterExportRows(rows, scope).filter(so => !q || `${so.employeeName} ${so.employeeId}`.toLocaleLowerCase().includes(q));
  }, [soUnits, teamDirectory, scope, soSearch]);

  if (loading) return <section className="oe-history"><p>Loading central Sales Entry…</p></section>;
  if (error && !actorName) return <section className="oe-history"><h3>Central Sales Entry unavailable</h3><p role="alert">{error}</p><button onClick={() => void load()}>Retry</button></section>;

  return <main className="secondary-page oe-page central-sales-entry">
    <section className="oe-titlebar"><div><div className="oe-title"><ClipboardList size={16}/><h2>{editingReportId ? 'Edit Order & IMS for Approval' : 'Order & IMS Entry SKU Wise'}</h2></div><p>Central Supabase workflow · {actorName} {actorEmployeeCode ? '· ' + actorEmployeeCode : ''}</p></div>
      <div className="oe-tabs"><button className={tab === 'Entry' ? 'active' : ''} onClick={() => setTab('Entry')}>{editingReportId ? 'Edit Entry' : 'New Entry'}</button><button className={tab === 'History' ? 'active' : ''} onClick={() => setTab('History')}>Entry History ({history.length})</button><button className={tab === 'Approval Inbox' ? 'active' : ''} onClick={() => setTab('Approval Inbox')}>Approval Inbox ({pending.length})</button></div>
    </section>
    {error && <p className="oe-notice" role="alert">{error}</p>}
    {editingReportId && editOriginTab !== 'Approval Inbox' && <section className="oe-correction-banner"><strong>EDIT / ROLLBACK CORRECTION MODE</strong><span>Report date: {editingReport?.report_date || date} · Status: {editingReport ? statusLabel(editingReport.status) : 'Pending Correction'}</span><small>You are editing the returned report. Save Corrections updates this existing report; it will not create a new entry.</small></section>}
    {notice && <p className="oe-notice" role="status">{notice}</p>}
    {visibleOfflineSubmissions.length>0&&<section className="oe-correction-banner">
      <strong>{visibleOfflineSubmissions.length} OFFLINE IMS SUBMISSION(S) WAITING TO SYNC</strong>
      <span>{visibleOfflineSubmissions.map(item=>item.reportDate+' · '+(soById.get(item.soUnitId)?.name||'Assigned Sales Officer')).join(' | ')}</span>
      <small>These entries belong to your signed-in account and are stored on this device. Local reminders are stopped only for their queued reporting dates. They will synchronize automatically when internet returns.</small>
      <button type="button" disabled={!navigator.onLine||saving} onClick={()=>void syncOfflineSubmissions()}>Sync Pending Entries</button>
    </section>}
    {hasOtherAccountOfflineSubmissions&&<section className="oe-correction-banner">
      <strong>OFFLINE SUBMISSIONS FROM ANOTHER ACCOUNT ARE PROTECTED</strong>
      <small>They are hidden from this account and will not synchronize under the current sign-in. Sign in with the original account to resume synchronization.</small>
    </section>}
    <ExportScopeFilters rows={scopedReports as any[]} optionRows={teamDirectory} value={scope} onChange={setScope} />
    {tab === 'Entry' ? <>
      <section className="oe-meta">
        <label>Reporting Date · Auto 9:00 AM<input type="date" value={date} disabled readOnly aria-label="Reporting Date (automatically set at 9 AM Bangladesh time)"/></label>
        {actorRole === 'so' ? <><label>Employee Name (Designation)<input value={selectedSo ? selectedSo.name + ' (' + (teamDirectory.find((member:any)=>String(member.employeeId)===String(selectedSo.code))?.designation||'SO') + ')' : actorName + ' (' + actorRole.toUpperCase() + ')'} readOnly/></label><label>Employee ID<input value={selectedSo?.code || actorEmployeeCode} readOnly/></label></> :
          <>
          <label>Search Employee Name / Employee ID<input type="search" value={soSearch} disabled={!!editingReportId} onChange={e => setSoSearch(e.target.value)} placeholder="Search Employee Name or Employee ID" /></label><label>Employee Name (Designation)<select value={soUnitId} disabled={!!editingReportId} onChange={e => { setSoUnitId(e.target.value); setQuantities({}); }}><option value="">Select Employee</option>{filteredSoUnits.map(so => <option key={so.id} value={so.id}>{so.name} ({so.designation}) — {so.code}</option>)}</select></label>
        </>}

        <div className="oe-master-count"><b>{skus.length}</b><span>Active Central SKUs</span></div>
      </section>
      {actorRole !== 'so' && !editingReportId && <section className="oe-meta"><label>Delegated Entry Reason<input value={entryReason} onChange={e => setEntryReason(e.target.value)} placeholder="Required when entering for an Employee"/></label></section>}
      {editingReportId && <section className="oe-meta"><label>Edit Reason<input value={editReason} onChange={e => setEditReason(e.target.value)} placeholder="Required audit reason"/></label><button onClick={cancelEdit}>Cancel Edit</button></section>}
      {!soUnitId ? <section className="oe-history"><p>Select an Employee to begin.</p></section> : currentDateOfflineQueued && !editingReportId ? <section className="oe-history"><p>This IMS entry is already queued on this device and is waiting for automatic synchronization. A duplicate entry is blocked.</p></section> : currentDateReport && !editingReportId ? <section className="oe-history"><p>A report already exists for this Employee and date ({statusLabel(currentDateReport.status)}). Duplicate submissions are blocked.</p></section> : skus.length === 0 ? <section className="oe-history"><p>No active SKU records were found in the central SKU master. Sync SKU records to Supabase before submitting.</p></section> : <>
        <section className="oe-entry-grid"><article className="oe-card"><header><div><h3>ORDER ENTRY</h3><span>{editingReportId ? 'Correct existing order · ' + date : 'Order report date: ' + date}</span></div><b>{money(orderTotal)} Ctn</b></header>
          <div className="oe-lines"><div className="oe-line oe-line-head"><span>SKU</span><span>SKU NAME</span><span>TP RATE</span><span>CARTON</span><span>PIECE</span><span>VALUE</span></div>
          {orderedSkus.map((sku,index) => { const q = quantities[sku.id] || emptyQuantity(); const ppc = Math.max(1, number(skuMaster.get(sku.sku_code)?.piecesPerCarton)); const qty = q.orderCartons + q.orderPieces / ppc; const priorSku = orderedSkus[index - 1]; const showCategory = !priorSku || priorSku.category !== sku.category; const showSubcategory = showCategory || priorSku?.sub_category !== sku.sub_category; return <div className="oe-sku-group-block" key={sku.id}>{showCategory && <div className="oe-sku-category-heading">{sku.category || 'Uncategorized'}</div>}{showSubcategory && <div className="oe-sku-subcategory-heading">{sku.sub_category || 'Uncategorized'}</div>}<div className="oe-line"><b>{sku.sku_code}</b><span>{sku.sku_name}</span><strong>{money(number(skuMaster.get(sku.sku_code)?.tpRate ?? skuMaster.get(sku.sku_code)?.price))}</strong><input aria-label={'Order carton ' + sku.sku_code} type="number" min="0" step="0.01" value={q.orderCartons || ''} onChange={e => setQty(sku.id, 'orderCartons', number(e.target.value))}/><input aria-label={'Order piece ' + sku.sku_code} type="number" min="0" step="1" max={ppc - 1} value={q.orderPieces || ''} onChange={e => setQty(sku.id, 'orderPieces', Math.min(ppc - 1, number(e.target.value)))}/><strong>{money(valueFor(sku, qty))}</strong></div></div>; })}
          </div><footer><span>ORDER TOTAL</span><strong>{money(orderTotal)} Ctn · BDT {money(skus.reduce((n,s) => {const q=quantities[s.id]||emptyQuantity();return n+valueFor(s,q.orderCartons+q.orderPieces/Math.max(1,number(skuMaster.get(s.sku_code)?.piecesPerCarton)));},0))}</strong></footer>
        </article>
        <article className="oe-card ims"><header><div><h3>IMS ENTRY</h3><span>Against {previousDate} Order · {editingReportId ? 'Correction of saved IMS' : 'Previous-day IMS'}</span></div><b>{money(imsTotal)} Ctn</b></header>
          {imsSkus.length === 0 ? <p className="oe-sku-empty">IMS is unavailable because no {previousDate} Order Report with ordered SKU quantities was found for this SO. Check the previous-day report in Entry History. IMS becomes available when that report exists.</p> : <>{!previousReport && editingReportId && <p className="oe-sku-empty">No previous-day Order Report was found. The saved IMS rows from this returned report are loaded below so you can correct the existing values.</p>}<div className="oe-lines oe-ims-register"><div className="oe-line oe-line-head"><span>SKU</span><span>SKU NAME</span><span>ORDER CARTON</span><span>ORDER PIECE</span><span>IMS CARTON</span><span>IMS PIECE</span><span>IMS VALUE</span></div>
          {imsSkus.map((sku,index) => {const q=quantities[sku.id]||emptyQuantity();const ppc=Math.max(1,number(skuMaster.get(sku.sku_code)?.piecesPerCarton));const qty=q.imsCartons+q.imsPieces/ppc;const source=(editingReport?.sales_entry_lines || previousReport?.sales_entry_lines || []).find(l=>l.sku_id===sku.id);const orderQty=number(source?.order_qty);const orderCartons=Math.floor(orderQty);const orderPieces=Math.round((orderQty-orderCartons)*ppc);const priorSku = imsSkus[index - 1]; const showCategory = !priorSku || priorSku.category !== sku.category; const showSubcategory = showCategory || priorSku?.sub_category !== sku.sub_category; return <div className="oe-sku-group-block" key={'ims-'+sku.id}>{showCategory && <div className="oe-sku-category-heading">{sku.category || 'Uncategorized'}</div>}{showSubcategory && <div className="oe-sku-subcategory-heading">{sku.sub_category || 'Uncategorized'}</div>}<div className="oe-line"><b>{sku.sku_code}</b><span>{sku.sku_name}</span><output className="oe-locked-qty" aria-label={'Locked order carton '+sku.sku_code}>{orderCartons||0}</output><output className="oe-locked-qty" aria-label={'Locked order piece '+sku.sku_code}>{orderPieces||0}</output><input aria-label={'IMS carton '+sku.sku_code} type="number" min="0" step="0.01" value={q.imsCartons||''} onChange={e=>setQty(sku.id,'imsCartons',number(e.target.value))}/><input aria-label={'IMS piece '+sku.sku_code} type="number" min="0" step="1" max={ppc-1} value={q.imsPieces||''} onChange={e=>setQty(sku.id,'imsPieces',Math.min(ppc-1,number(e.target.value)))}/><strong>{money(valueFor(sku,qty))}</strong></div></div>;})}</div></>}
          <footer><span>PREVIOUS ORDER TOTAL / IMS TOTAL</span><strong>{money(previousOrderTotal)} / {money(imsTotal)} Ctn</strong></footer>
        </article></section>
        <section className="oe-bounce"><div><span>PREVIOUS ORDER NON-EXECUTION</span><strong>{money(nonExecutionQty)} Ctn</strong></div><div><span>NON-EXECUTION %</span><strong>{nonExecutionRate.toFixed(2)}%</strong></div></section>
        <div className="oe-actions"><button className="oe-submit" disabled={saving || (editingReportId ? !canEdit : !canCreate) || (!!currentDateReport && !editingReportId) || currentDateOfflineQueued} onClick={() => void submit()}>{editingReportId ? <Save size={13}/> : <Send size={13}/>} {saving ? 'Saving…' : editingReportId ? 'Save Corrections' : 'Submit for Approval'}</button></div>
      </>}
    </> : tab === 'History' ? <section className="oe-history"><header><h3>Central Entry History</h3><div style={{display:"flex",alignItems:"center",gap:8}}>{canExport && <ReportExportActions onExcel={exportVisibleReport} onPdf={() => window.print()}/>}<button onClick={() => void load()}><RefreshCw size={12}/> Refresh</button></div></header>
      <div className="oe-history-scroll"><table><thead><tr><th>Date</th><th>Employee Name (Designation)</th><th>Employee ID</th><th>Order {displayLabel}</th><th>IMS {displayLabel}</th><th>Status</th><th>Action</th></tr></thead><tbody>{history.map(r=>{const so=soById.get(r.so_unit_id);const o=r.sales_entry_lines.reduce((n,l)=>n+number(l.order_qty),0);const i=r.sales_entry_lines.reduce((n,l)=>n+number(l.ims_qty),0);return <tr key={r.id}><td>{r.report_date}</td><td>{so?.name||so?.code||r.so_unit_id} ({teamDirectory.find((member:any)=>String(member.employeeId)===String(so?.code||''))?.designation||'SO'})</td><td>{so?.code||''}</td><td>{money(o)}</td><td>{money(i)}</td><td><span className="oe-status">{statusLabel(r.status)}</span></td><td>{canEdit&&(r.status==='pending_approval'||r.status==='pending_correction')?<button onClick={()=>startEdit(r)}>Edit</button>:<span>—</span>}</td></tr>;})}</tbody></table></div>
    </section> : <section className="oe-history"><header><h3>Shared Approval Inbox</h3><div style={{display:"flex",alignItems:"center",gap:8}}>{canExport && <ReportExportActions onExcel={exportVisibleReport} onPdf={() => window.print()}/>}<button onClick={() => void load()}><RefreshCw size={12}/> Refresh</button></div></header>
      {pending.length===0?<p>No reports are waiting for approval.</p>:<div className="oe-history-scroll"><table><thead><tr><th>Date</th><th>Employee Name (Designation)</th><th>Employee ID</th><th>Order Qty</th><th>IMS Qty</th><th>Status</th><th>Actions</th></tr></thead><tbody>{pending.map(r=>{const so=soById.get(r.so_unit_id);const o=r.sales_entry_lines.reduce((n,l)=>n+number(l.order_qty),0);const i=r.sales_entry_lines.reduce((n,l)=>n+number(l.ims_qty),0);return <tr key={r.id}><td>{r.report_date}</td><td>{so?.name||so?.code||r.so_unit_id} ({teamDirectory.find((member:any)=>String(member.employeeId)===String(so?.code||''))?.designation||'SO'})</td><td>{so?.code||''}</td><td>{money(o)}</td><td>{money(i)}</td><td><span className="oe-status">{statusLabel(r.status)}</span></td><td>
        {canApprove&&<button disabled={saving} onClick={()=>void runReportAction(r,'approve')}><Check size={12}/> Approve</button>} {canEdit&&<button onClick={()=>startEdit(r)}>Edit</button>} {canDelete&&<button onClick={()=>{setActionReport(r.id);setActionReason('');}}><Trash2 size={12}/></button>}
      </td></tr>;})}</tbody></table></div>}
      {actionReport && <div className="oe-meta"><label>Delete Reason<input value={actionReason} onChange={e=>setActionReason(e.target.value)} placeholder="Required audit reason"/></label><button disabled={saving} onClick={()=>{const r=reports.find(x=>x.id===actionReport);if(r)void runReportAction(r,'delete');}}>Confirm Delete</button><button onClick={()=>setActionReport('')}>Cancel</button></div>}
      {isAdmin && <><h3>Admin Rollback · Approved Reports</h3><div className="oe-history-scroll"><table><thead><tr><th>Date</th><th>Employee Name (Designation)</th><th>Employee ID</th><th>Status</th><th>Action</th></tr></thead><tbody>{visibleReports.filter(r=>r.status==='approved').map(r=><tr key={r.id}><td>{r.report_date}</td><td>{soById.get(r.so_unit_id)?.name||r.so_unit_id} ({teamDirectory.find((member:any)=>String(member.employeeId)===String(soById.get(r.so_unit_id)?.code||''))?.designation||'SO'})</td><td>{soById.get(r.so_unit_id)?.code||''}</td><td>Approved</td><td><button onClick={()=>{setActionReport(r.id);setActionReason('');}}><RotateCcw size={12}/> Rollback</button></td></tr>)}</tbody></table></div>
      {actionReport && visibleReports.some(r=>r.id===actionReport&&r.status==='approved') && <div className="oe-meta"><label>Rollback Reason<input value={actionReason} onChange={e=>setActionReason(e.target.value)} placeholder="Required rollback reason"/></label><button disabled={saving} onClick={()=>{const r=reports.find(x=>x.id===actionReport);if(r)void runReportAction(r,'rollback');}}>Confirm Rollback</button><button onClick={()=>setActionReport('')}>Cancel</button></div>}</>}
    </section>}
    <p className="oe-disclaimer">Live records and workflow actions are stored in Central Supabase. Date windows, hierarchy permissions, single approval and audit history are enforced by database functions.</p>

    <style>{`
      .oe-correction-banner{display:flex;flex-direction:column;gap:4px;margin:8px 0;padding:10px 12px;border:1px solid #d97706;border-left:4px solid #d97706;border-radius:6px;background:#fff8e8;color:#7c2d12;font-size:11px}
      .oe-correction-banner small{font-size:9px;color:#92400e}
      .oe-sku-group-block{display:block;min-width:0}
      .oe-sku-category-heading{padding:6px 8px;background:#eaf1fb;color:#173b70;font-size:9px;font-weight:800;border-top:1px solid #cbd5e1;position:sticky;top:0;z-index:1}
      .oe-sku-subcategory-heading{padding:4px 10px;background:#f4f7fb;color:#52677f;font-size:8px;font-weight:750;border-top:1px solid #e5ebf2}
      .central-sales-entry .oe-lines{max-height:65vh;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;scrollbar-width:thin}
    `}</style>
  </main>;
}

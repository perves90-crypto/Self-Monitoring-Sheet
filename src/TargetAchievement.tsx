import { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Save, Search, Target, Trash2, X } from 'lucide-react';
import { getCentralSkuMaster } from './domain/skuMaster';
import { calculateTargetKpis } from './domain/monthlyTargets';
import { getReportingCycle } from './domain/calculations';
import { useDisplayUnit, convertCartons, unitLabel } from './domain/displayUnit';
import ExportScopeFilters from './ExportScopeFilters';
import ReportExportActions from './ReportExportActions';
import { emptyExportScope, exportSingleSheetXlsx, filterExportRows, type ExportScopeSelection } from './domain/exportScope';
import { supabase } from './lib/supabase';

type SkuOption = {
  id: string; code: string; name: string; category: string; subcategory: string;
  active: boolean; piecesPerCarton: number; tpRate?: number; price?: number; dpRate?: number;
};
type OwnerOption = { id: string; unit_type: 'db_point' | 'so'; parent_id: string | null; code: string; name: string };
type AreaOption = { id: string; code: string; name: string };
type TargetReportRow = {
  id: string; month: string; soId: string; soName: string; soDesignation: string; soUnitId: string | null;
  dbPointUnitId: string; dbPointName: string; skuId: string; skuCode: string; skuName: string;
  targetCartons: number; achievedCartons: number; balanceCartons: number; achievementRate: number;
  rdt: number | null; zone: string; division: string; region: string; area: string; employeeId: string; category: string; subcategory: string;
};
type Props = { canView?: boolean; permissions?: Record<string, boolean> };

const money=(value:number)=>value.toLocaleString('en-US',{maximumFractionDigits:2});
const percent=(value:number)=>(value*100).toFixed(1)+'%';
const currentMonth=()=>new Date().toLocaleDateString('en-CA').slice(0,7);
const currentDate=()=>new Date().toLocaleDateString('en-CA');

export default function TargetAchievement({canView=true,permissions={}}:Props){
  const [displayUnit] = useDisplayUnit();
  const displayLabel = unitLabel(displayUnit);
  const canCreate = Boolean(permissions.create);
  const canEdit = Boolean(permissions.edit);
  const canDelete = Boolean(permissions.delete);
  const canExport = Boolean(permissions.export);
  const canDownload = Boolean(permissions.download);
  const [activeView,setActiveView]=useState(()=>{
    try {
      const saved=window.localStorage.getItem('sms-active-submenu-name')||'';
      return ['Monthly Target','Target vs Achievement','Daily Required Achievement','Monthly Landing','Area-wise Achievement','SO-wise Achievement'].includes(saved)?saved:'Monthly Target';
    } catch { return 'Monthly Target'; }
  });
  useEffect(()=>{
    const syncView=(event:Event)=>{
      const detail=(event as CustomEvent<string>).detail;
      const saved=detail||(()=>{try{return window.localStorage.getItem('sms-active-submenu-name')||'';}catch{return '';}})();
      if(['Monthly Target','Target vs Achievement','Daily Required Achievement','Monthly Landing','Area-wise Achievement','SO-wise Achievement'].includes(saved))setActiveView(saved);
    };
    window.addEventListener('sms-active-submenu-updated',syncView);
    return ()=>window.removeEventListener('sms-active-submenu-updated',syncView);
  },[]);
  const [month,setMonth]=useState(currentMonth);
  const [reportDate,setReportDate]=useState(currentDate);
  const [targets,setTargets]=useState<TargetReportRow[]>([]);
  const [skus,setSkus]=useState<SkuOption[]>([]);
  const [owners,setOwners]=useState<OwnerOption[]>([]);
  const [areas,setAreas]=useState<AreaOption[]>([]);
  const [addDbPointOpen,setAddDbPointOpen]=useState(false);
  const [newDbPointName,setNewDbPointName]=useState('');
  const [newDbPointArea,setNewDbPointArea]=useState('');
  const [creatingDbPoint,setCreatingDbPoint]=useState(false);
  const [teamDirectory,setTeamDirectory]=useState<any[]>([]);
  const [calendar,setCalendar]=useState<Record<string,'working'|'off'>>({});
  const [dbPoint,setDbPoint]=useState('');
  const [soId,setSoId]=useState('');
  const [quantities,setQuantities]=useState<Record<string,string>>({});
  const [editingId,setEditingId]=useState('');
  const [formOpen,setFormOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [notice,setNotice]=useState('');
  const [scope,setScope]=useState<ExportScopeSelection>(emptyExportScope);
  const [reportReady,setReportReady]=useState(false);
  const [reportLoading,setReportLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const {startDate:cycleStart,endDate:cycleEnd}=getReportingCycle(month);
  const safeReportDate=reportDate<cycleStart?cycleStart:reportDate>cycleEnd?cycleEnd:reportDate;

  useEffect(()=>{
    if(!supabase) return;
    let alive=true;
    const loadBase=async()=>{
      const [ownerResult,areaResult,skuResult,teamResult]=await Promise.all([
        supabase!.rpc('target_achievement_owner_options'),
        supabase!.rpc('target_achievement_area_options'),
        supabase!.from('sku_items').select('id,sku_code,sku_name,category,sub_category,is_active').eq('is_active',true).order('sku_code'),
        supabase!.from('team_directory').select('employee_id,full_name,designation,zone,division,region,area,account_status').order('employee_id')
      ]);
      if(!alive)return;
      if(ownerResult.error)setNotice('Could not load assigned DB Point / SO options: '+ownerResult.error.message);
      else setOwners((ownerResult.data||[]) as OwnerOption[]);
      if(areaResult.error)setNotice('Could not load Area options: '+areaResult.error.message);
      else setAreas((areaResult.data||[]) as AreaOption[]);
      if(teamResult.error)setNotice('Could not load authorized Central Team Directory filters: '+teamResult.error.message);
      else setTeamDirectory((teamResult.data||[]).map((m:any)=>({employeeId:String(m.employee_id||''),employeeName:String(m.full_name||''),name:String(m.full_name||''),designation:String(m.designation||''),zone:String(m.zone||'').trim().toUpperCase(),division:String(m.division||'').trim().toUpperCase(),region:String(m.region||'').trim().toUpperCase(),area:String(m.area||'').trim().toUpperCase(),status:String(m.account_status||'Active')})));
      if(skuResult.error)setNotice('Could not load Central SKU Master: '+skuResult.error.message);
      else {
        const local=getCentralSkuMaster();
        setSkus((skuResult.data||[]).map((item:any)=>{
          const extra=local.find(s=>s.code===item.sku_code);
          return {id:item.id,code:item.sku_code,name:item.sku_name,category:item.category||extra?.category||'',subcategory:item.sub_category||extra?.subcategory||'',active:item.is_active,piecesPerCarton:Number(extra?.piecesPerCarton)||0,tpRate:extra?.tpRate,price:extra?.price,dpRate:extra?.dpRate};
        }));
      }
    };
    void loadBase();
    return ()=>{alive=false};
  },[]);

  const orderedSkus=useMemo(()=>skus.slice().sort((a,b)=>(a.category||'').localeCompare(b.category||'')||(a.subcategory||'').localeCompare(b.subcategory||'')||a.code.localeCompare(b.code)),[skus]);
  const dbPointOptions=useMemo(()=>owners.filter(o=>o.unit_type==='db_point'),[owners]);
  const soOptions=useMemo(()=>owners.filter(o=>o.unit_type==='so'&&String(o.parent_id||'').toLowerCase()===String(dbPoint||'').toLowerCase()),[owners,dbPoint]);
  const refreshOwners=async()=>{
    if(!supabase)return [] as OwnerOption[];
    const result=await supabase.rpc('target_achievement_owner_options');
    if(result.error)throw result.error;
    const next=(result.data||[]) as OwnerOption[];
    setOwners(next);
    return next;
  };
  const createDbPoint=async()=>{
    if(!supabase)return;
    if(!newDbPointArea){setNotice('Select the Area for this new DB Point.');return;}
    if(!newDbPointName.trim()){setNotice('Enter the DB Point Area name.');return;}
    setCreatingDbPoint(true);setNotice('');
    const result=await supabase.rpc('target_achievement_create_db_point',{p_parent_area_unit_id:newDbPointArea,p_name:newDbPointName.trim()});
    setCreatingDbPoint(false);
    if(result.error){setNotice(result.error.message);return;}
    const created=Array.isArray(result.data)?result.data[0]:result.data;
    if(!created?.id){setNotice('DB Point was created but its master record could not be read. Refresh and check the DB Point list.');return;}
    try{
      const next=await refreshOwners();
      setDbPoint(created.id);setSoId('');setNewDbPointName('');setNewDbPointArea('');setAddDbPointOpen(false);
      setNotice(next.some(o=>o.unit_type==='so'&&o.parent_id===created.id)?'DB Point added to the Master. Select its assigned SO.':'DB Point added to the Master. No SO is currently assigned to this DB Point; assign an SO in Team Master before submitting its target.');
    }catch(error:any){setNotice('DB Point was saved, but the list could not refresh: '+(error?.message||'Unknown error'));}
  };

  const showReport=async()=>{
    if(!supabase){setNotice('Supabase connection is not configured. Central Target & Achievement is unavailable.');return;}
    setReportLoading(true);setReportReady(false);setNotice('');
    const [reportResult,calendarResult]=await Promise.all([
      supabase.rpc('target_achievement_report',{p_target_month:month+'-01',p_report_date:safeReportDate}),
      supabase.from('sales_work_calendar').select('work_date,day_status').gte('work_date',cycleStart).lte('work_date',cycleEnd)
    ]);
    if(reportResult.error){setNotice(reportResult.error.message);setReportLoading(false);return;}
    if(calendarResult.error){setNotice('Could not load central Work Calendar: '+calendarResult.error.message);setReportLoading(false);return;}
    const calendarMap:Record<string,'working'|'off'>={};
    (calendarResult.data||[]).forEach((day:any)=>{calendarMap[day.work_date]=day.day_status==='working_day'?'working':'off'});
    setCalendar(calendarMap);
    const totalDays=Array.from({length:Math.round((Date.parse(cycleEnd+'T00:00:00Z')-Date.parse(cycleStart+'T00:00:00Z'))/86400000)+1},(_,i)=>new Date(Date.parse(cycleStart+'T00:00:00Z')+i*86400000).toISOString().slice(0,10));
    const workingDays=totalDays.filter(d=>(calendarMap[d]||'working')==='working');
    const remainingDays=workingDays.filter(d=>d>safeReportDate).length;
    const mapped=(reportResult.data||[]).map((r:any):TargetReportRow=>{
      const target=Number(r.target_qty)||0;const achieved=Number(r.achieved_qty)||0;
      const member=teamDirectory.find((m:any)=>String(m.employeeId)===String(r.so_employee_id||''));
      return {id:r.target_id,month,soId:r.so_employee_id||('DBPOINT:'+r.db_point_unit_id),soName:member?.employeeName||r.so_name||('DB Point: '+r.db_point_name),soDesignation:member?.designation||'',soUnitId:r.so_unit_id,dbPointUnitId:r.db_point_unit_id,dbPointName:r.db_point_name||'',skuId:r.sku_id,skuCode:r.sku_code,skuName:r.sku_name,targetCartons:target,achievedCartons:achieved,balanceCartons:Math.max(target-achieved,0),achievementRate:target?achieved/target:0,rdt:remainingDays?Math.ceil(Math.max(target-achieved,0)/remainingDays):null,zone:member?.zone||'',division:member?.division||'',region:member?.region||r.region_name||'Not assigned',area:member?.area||r.area_name||'Not assigned',employeeId:r.so_employee_id||r.db_point_unit_id,category:skus.find(s=>s.code===r.sku_code)?.category||'',subcategory:skus.find(s=>s.code===r.sku_code)?.subcategory||''};
    });
    setTargets(mapped);setReportReady(true);setReportLoading(false);
  };

  const filteredRows=useMemo(()=>filterExportRows(targets.filter(row=>[row.soId,row.soName,row.skuCode,row.skuName,row.dbPointName].join(' ').toLowerCase().includes(query.toLowerCase())),scope),[targets,query,scope]);
  const rows=filteredRows as TargetReportRow[];
  const displayQuantity=(cartons:number,skuCode:string)=>convertCartons(cartons,skus.find(s=>s.code===skuCode),displayUnit);
  const displayTotal=(field:'targetCartons'|'achievedCartons'|'balanceCartons')=>rows.reduce((sum,row)=>sum+displayQuantity(Number(row[field])||0,row.skuCode),0);
  const dayDates=useMemo(()=>{
    const dates:string[]=[];
    for(let d=new Date(cycleStart+'T00:00:00.000Z');d<=new Date(cycleEnd+'T00:00:00.000Z');d=new Date(d.getTime()+86400000))dates.push(d.toISOString().slice(0,10));
    return dates;
  },[cycleStart,cycleEnd]);
  const totalWorkingDays=dayDates.filter(d=>(calendar[d]||'working')==='working').length;
  const elapsedWorkingDays=dayDates.filter(d=>d<=safeReportDate&&(calendar[d]||'working')==='working').length;
  const remainingWorkingDays=dayDates.filter(d=>d>safeReportDate&&(calendar[d]||'working')==='working').length;
  const kpis=calculateTargetKpis({target:displayTotal('targetCartons'),achieved:displayTotal('achievedCartons'),totalWorkingDays,elapsedWorkingDays,remainingWorkingDays});
  const skuAchievementRows=useMemo(()=>{
    const grouped=new Map<string,{skuCode:string;skuName:string;category:string;subcategory:string;target:number;achieved:number;balance:number}>();
    rows.forEach(row=>{
      const key=row.skuId||row.skuCode;
      const item=grouped.get(key)||{skuCode:row.skuCode,skuName:row.skuName,category:row.category,subcategory:row.subcategory,target:0,achieved:0,balance:0};
      item.target+=displayQuantity(row.targetCartons,row.skuCode);
      item.achieved+=displayQuantity(row.achievedCartons,row.skuCode);
      item.balance+=displayQuantity(row.balanceCartons,row.skuCode);
      grouped.set(key,item);
    });
    return [...grouped.values()].sort((a,b)=>a.skuCode.localeCompare(b.skuCode,undefined,{numeric:true}));
  },[rows,displayUnit,skus]);
  const areaAchievementRows=useMemo(()=>{
    const grouped=new Map<string,{region:string;area:string;target:number;achieved:number;balance:number}>();
    rows.forEach(row=>{
      const key=row.region+'|'+row.area;
      const item=grouped.get(key)||{region:row.region,area:row.area,target:0,achieved:0,balance:0};
      item.target+=displayQuantity(row.targetCartons,row.skuCode);
      item.achieved+=displayQuantity(row.achievedCartons,row.skuCode);
      item.balance+=displayQuantity(row.balanceCartons,row.skuCode);
      grouped.set(key,item);
    });
    return [...grouped.values()].sort((a,b)=>(a.region+' '+a.area).localeCompare(b.region+' '+b.area));
  },[rows,displayUnit,skus]);
  const soAchievementRows=useMemo(()=>{
    const grouped=new Map<string,{employeeId:string;employeeName:string;area:string;target:number;achieved:number;balance:number}>();
    rows.forEach(row=>{
      const key=row.soUnitId||('DBPOINT:'+row.dbPointUnitId);
      const item=grouped.get(key)||{employeeId:row.soUnitId?row.employeeId:'—',employeeName:row.soUnitId?row.soName:'DB Point: '+row.dbPointName,area:row.area,target:0,achieved:0,balance:0};
      item.target+=displayQuantity(row.targetCartons,row.skuCode);
      item.achieved+=displayQuantity(row.achievedCartons,row.skuCode);
      item.balance+=displayQuantity(row.balanceCartons,row.skuCode);
      grouped.set(key,item);
    });
    return [...grouped.values()].sort((a,b)=>(a.employeeName+' '+a.employeeId).localeCompare(b.employeeName+' '+b.employeeId));
  },[rows,displayUnit,skus]);
  const landingRows=useMemo(()=>skuAchievementRows.map(row=>{
    const projected=elapsedWorkingDays>0?row.achieved/elapsedWorkingDays*totalWorkingDays:null;
    return {...row,projected,landingPct:projected!==null&&row.target>0?projected/row.target*100:null};
  }),[skuAchievementRows,elapsedWorkingDays,totalWorkingDays]);
  const requiredRows=useMemo(()=>skuAchievementRows.map(row=>({...row,requiredPerDay:remainingWorkingDays>0?row.balance/remainingWorkingDays:null})),[skuAchievementRows,remainingWorkingDays]);


  const openNew=()=>{setDbPoint('');setSoId('');setQuantities({});setEditingId('');setAddDbPointOpen(false);setNewDbPointName('');setNewDbPointArea('');setFormOpen(true);setNotice('')};
  const openEdit=(row:TargetReportRow)=>{
    if(!row.soUnitId){setNotice('This older target has no SO owner. Re-submit it with a mandatory SO selection.');return;}
    setDbPoint(row.dbPointUnitId);setSoId(row.soUnitId);setQuantities({[row.skuCode]:String(row.targetCartons)});setEditingId(row.id);setFormOpen(true);setNotice('');
  };
  const save=async()=>{
    if(!supabase){setNotice('Supabase connection is not configured.');return;}
    if(!dbPoint){setNotice('Select the mandatory DB Point Area.');return;}
    if(!soId){setNotice('Employee Name (SO) is mandatory. Select an SO assigned to this DB Point.');return;}
    const filled=orderedSkus.filter(s=>quantities[s.code]!==undefined&&quantities[s.code].trim()!=='');
    if(!filled.length){setNotice('Enter Target Cartons beside at least one SKU before submitting.');return;}
    if(filled.some(s=>!Number.isFinite(Number(quantities[s.code]))||Number(quantities[s.code])<0)){setNotice('Target Cartons must be valid non-negative numbers.');return;}
    const reason=window.prompt('Enter the reason for this target submission / update:');
    if(reason===null)return;
    setSaving(true);
    const result=await supabase.rpc('target_achievement_save',{
      p_target_month:month+'-01',p_db_point_unit_id:dbPoint,p_so_unit_id:soId,
      p_lines:filled.map(s=>({sku_id:s.id,target_qty:Number(quantities[s.code])})),p_reason:reason.trim()
    });
    setSaving(false);
    if(result.error){setNotice(result.error.message);return;}
    const savedMessage=String(result.data||filled.length)+' SKU target(s) saved centrally.';
    setQuantities({});setEditingId('');setFormOpen(false);await showReport();setNotice(savedMessage);
  };
  const remove=async(id:string)=>{
    if(!supabase)return;
    const reason=window.prompt('Enter the reason for deleting this target:');
    if(reason===null)return;
    const result=await supabase.rpc('target_achievement_delete',{p_target_id:id,p_reason:reason.trim()});
    if(result.error){setNotice(result.error.message);return;}
    await showReport();setNotice('Target deleted centrally.');
  };
  const exportCsv=()=>{
    const headers=['Region','Area','Month','DB Point','Owner Type','Employee ID','Employee Name','Designation','SKU Code','SKU Name','Target '+displayLabel,'Till Now '+displayLabel,'Achievement %','Balance '+displayLabel,'RDT '+displayLabel+'/Day'];
    const data=rows.map(row=>[row.region,row.area,month,row.dbPointName,row.soUnitId?'SO Target':'DB Point Target',row.soUnitId?row.soId:'',row.soUnitId?row.soName:'',row.soUnitId?row.soDesignation:'',row.skuCode,row.skuName,displayQuantity(row.targetCartons,row.skuCode),displayQuantity(row.achievedCartons,row.skuCode),(row.achievementRate*100).toFixed(2),displayQuantity(row.balanceCartons,row.skuCode),row.rdt===null?'':displayQuantity(row.rdt,row.skuCode)]);
    exportSingleSheetXlsx('monthly-target-'+month+'.xlsx','Target Achievement',headers,data,{'Month':month,'Report Date':safeReportDate,'Display Unit':displayUnit});
  };

  if(!canView)return <main className="secondary-page"><section className="coming-panel"><h2>Access Restricted</h2><p>Target &amp; Achievement is not enabled for your account.</p></section></main>;

  return <main className="secondary-page target-page mt-page">
    <section className="mt-toolbar">
      <div><div className="mt-eyebrow"><Target size={13}/> MONTHLY CONTROL</div><h2>Target &amp; Achievement</h2><p>Manage monthly carton targets from the central database.</p></div>
      <div className="mt-toolbar-actions">

        {canCreate&&<button className="mt-add-btn" onClick={openNew}><Plus size={12}/> Add Target</button>}
      </div>
    </section>
    <ExportScopeFilters rows={targets as any[]} optionRows={[...teamDirectory,...skus.map(s=>({category:s.category,subcategory:s.subcategory,skuCode:s.code}))]} value={scope} onChange={next=>{setScope(next);setReportReady(false)}} onShow={showReport} loading={reportLoading} summaryText={'Month ' + month + ' · Report Date ' + safeReportDate}>
      <div className="mt-toolbar-actions" style={{display:'flex',flexWrap:'wrap',gap:7,marginBottom:6}}>
        <label>Month <input type="month" value={month} onChange={e=>{const next=e.target.value;setMonth(next);setReportReady(false);const {startDate:start,endDate:end}=getReportingCycle(next);setReportDate(currentDate()<start?start:currentDate()>end?end:currentDate())}}/></label>
        <label>Report Date <input type="date" min={cycleStart} max={cycleEnd} value={safeReportDate} onChange={e=>{setReportDate(e.target.value);setReportReady(false)}}/></label>
      </div>
    </ExportScopeFilters>
    {reportReady && <section className="mt-kpis">
      <article><span>MONTHLY TARGET</span><strong>{money(displayTotal('targetCartons'))} {displayLabel}</strong></article><article><span>TILL NOW SALES</span><strong>{money(displayTotal('achievedCartons'))} {displayLabel}</strong></article><article><span>BALANCE</span><strong>{money(displayTotal('balanceCartons'))} {displayLabel}</strong></article><article><span>ACHIEVEMENT</span><strong>{percent(displayTotal('targetCartons')?displayTotal('achievedCartons')/displayTotal('targetCartons'):0)}</strong></article><article><span>ADT</span><strong>{kpis.adt===null?'—':money(kpis.adt)+' '+displayLabel}</strong></article><article><span>ADS</span><strong>{kpis.ads===null?'—':money(kpis.ads)+' '+displayLabel}</strong></article><article><span>RDT</span><strong>{kpis.rdt===null?'—':money(kpis.rdt)+' '+displayLabel+'/Day'}</strong></article>
    </section>}
    {formOpen&&<section className="mt-form-panel">
      <header><strong>{editingId?'Edit SKU Target':'Add Monthly Targets'}</strong><button onClick={()=>{setFormOpen(false);setEditingId('')}} aria-label="Close"><X size={13}/></button></header>
      <div className="mt-owner-fields">
        <div><label>DB Point Area <b>*</b><select required value={dbPoint} onChange={e=>{setDbPoint(e.target.value);setSoId('')}}><option value="">Select DB Point Area</option>{dbPointOptions.map(o=><option key={o.id} value={o.id}>{o.name} ({o.code})</option>)}</select></label><button type="button" className="mt-inline-add" style={{display:'block',marginTop:5,fontSize:10}} onClick={()=>{setAddDbPointOpen(v=>!v);setNewDbPointArea('');setNewDbPointName('')}}>{addDbPointOpen?'Cancel':'＋ Add New DB Point Area'}</button></div>
        <label>Employee Name (Designation) <b>*</b><select required value={soId} onChange={e=>setSoId(e.target.value)} disabled={!dbPoint}><option value="">Select SO</option>{soOptions.map(o=>{const member=teamDirectory.find((m:any)=>String(m.employeeId)===String(o.code));return <option key={o.id} value={o.id}>{o.code} - {member?.employeeName||o.name} ({member?.designation||'SO'})</option>})}</select>{dbPoint&&soOptions.length===0&&<small>No active SO is assigned to this DB Point. Assign the SO in Team Master first.</small>}</label>
        {addDbPointOpen&&<div className="mt-new-dbpoint" style={{gridColumn:'1 / -1',display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:8,padding:10,border:'1px solid #cbd5e1',borderRadius:8}}><label>Parent Area <b>*</b><select required value={newDbPointArea} onChange={e=>setNewDbPointArea(e.target.value)}><option value="">Select Area</option>{areas.map(a=><option key={a.id} value={a.id}>{a.name} ({a.code})</option>)}</select></label><label>New DB Point Area Name <b>*</b><input value={newDbPointName} onChange={e=>setNewDbPointName(e.target.value)} placeholder="Enter DB Point Area name" maxLength={120}/></label><div style={{display:'flex',alignItems:'end'}}><button type="button" onClick={createDbPoint} disabled={creatingDbPoint||!newDbPointArea||!newDbPointName.trim()}>{creatingDbPoint?'Saving...':'Save to DB Point Master'}</button></div></div>}
        <label>Target Month <input value={month} readOnly/></label>
      </div>
      <div className="mt-sku-register-heading"><strong>SKU Target Register</strong><span>Enter Target Cartons in the small box beside each SKU. Blank rows are ignored.</span></div>
      <div className="mt-target-sku-list">{orderedSkus.map((sku,index)=><div className="mt-target-sku-row" key={sku.code}><span className="mt-target-serial">{index+1}</span><b className="mt-target-code">{sku.code}</b><span className="mt-target-name">{sku.name}</span><small className="mt-target-subcategory">{sku.subcategory||'—'}</small><input aria-label={'Target Cartons for '+sku.name} type="number" min="0" step="0.01" inputMode="decimal" value={quantities[sku.code]??''} onChange={e=>setQuantities(current=>({...current,[sku.code]:e.target.value}))} placeholder="Target"/><small className="mt-target-value">৳{money((Number(quantities[sku.code])||0)*Number(sku.tpRate??sku.price??sku.dpRate??0))}</small></div>)}</div>
      <footer><span>{orderedSkus.length} active SKUs · Month: {month} · {Object.values(quantities).filter(v=>v.trim()!=='').length} target quantities entered<br/><b>Grand Total: {money(orderedSkus.reduce((sum,sku)=>sum+(Number(quantities[sku.code])||0),0))} Cartons · ৳{money(orderedSkus.reduce((sum,sku)=>sum+(Number(quantities[sku.code])||0)*Number(sku.tpRate??sku.price??sku.dpRate??0),0))}</b></span><button onClick={save} disabled={saving}><Save size={12}/> {saving?'Saving...':'Submit Targets'}</button></footer>
    </section>}
    {reportReady && activeView!=='Monthly Target' && <section className="mt-table-panel">
      <header><div><strong>{activeView}</strong><small>{rows.length} central target rows · {displayLabel} · {month} through {safeReportDate}</small></div><div style={{display:'flex',alignItems:'center',gap:8}}>{(canDownload||canExport)&&<ReportExportActions onExcel={exportCsv} onPdf={()=>window.print()}/>}</div></header>
      <div className="mt-table-wrap">
        {activeView==='Target vs Achievement' && <table className="mt-table"><thead><tr><th>Category</th><th>Subcategory</th><th>SKU Code</th><th>SKU Name</th><th>Target {displayLabel}</th><th>Achievement {displayLabel}</th><th>Ach %</th><th>Balance {displayLabel}</th></tr></thead><tbody>{skuAchievementRows.map(row=><tr key={row.skuCode}><td>{row.category||'—'}</td><td>{row.subcategory||'—'}</td><td>{row.skuCode}</td><td>{row.skuName}</td><td>{money(row.target)}</td><td>{money(row.achieved)}</td><td>{percent(row.target?row.achieved/row.target:0)}</td><td>{money(row.balance)}</td></tr>)}</tbody></table>}
        {activeView==='Daily Required Achievement' && <table className="mt-table"><thead><tr><th>SKU Code</th><th>SKU Name</th><th>Balance {displayLabel}</th><th>Remaining Working Days</th><th>Required / Day ({displayLabel})</th></tr></thead><tbody>{requiredRows.map(row=><tr key={row.skuCode}><td>{row.skuCode}</td><td>{row.skuName}</td><td>{money(row.balance)}</td><td>{remainingWorkingDays}</td><td>{row.requiredPerDay===null?'—':money(row.requiredPerDay)}</td></tr>)}</tbody></table>}
        {activeView==='Monthly Landing' && <table className="mt-table"><thead><tr><th>SKU Code</th><th>SKU Name</th><th>Target {displayLabel}</th><th>Achievement {displayLabel}</th><th>Projected Landing {displayLabel}</th><th>Landing %</th></tr></thead><tbody>{landingRows.map(row=><tr key={row.skuCode}><td>{row.skuCode}</td><td>{row.skuName}</td><td>{money(row.target)}</td><td>{money(row.achieved)}</td><td>{row.projected===null?'—':money(row.projected)}</td><td>{row.landingPct===null?'—':row.landingPct.toFixed(1)+'%'}</td></tr>)}</tbody></table>}
        {activeView==='Area-wise Achievement' && <table className="mt-table"><thead><tr><th>Region</th><th>Area</th><th>Target {displayLabel}</th><th>Achievement {displayLabel}</th><th>Ach %</th><th>Balance {displayLabel}</th></tr></thead><tbody>{areaAchievementRows.map(row=><tr key={row.region+'|'+row.area}><td>{row.region||'—'}</td><td>{row.area||'—'}</td><td>{money(row.target)}</td><td>{money(row.achieved)}</td><td>{percent(row.target?row.achieved/row.target:0)}</td><td>{money(row.balance)}</td></tr>)}</tbody></table>}
        {activeView==='SO-wise Achievement' && <table className="mt-table"><thead><tr><th>Employee ID</th><th>Employee Name / Owner</th><th>Area</th><th>Target {displayLabel}</th><th>Achievement {displayLabel}</th><th>Ach %</th><th>Balance {displayLabel}</th></tr></thead><tbody>{soAchievementRows.map(row=><tr key={row.employeeId+'|'+row.employeeName}><td>{row.employeeId}</td><td>{row.employeeName}</td><td>{row.area||'—'}</td><td>{money(row.target)}</td><td>{money(row.achieved)}</td><td>{percent(row.target?row.achieved/row.target:0)}</td><td>{money(row.balance)}</td></tr>)}</tbody></table>}
        {((activeView==='Target vs Achievement'&&skuAchievementRows.length===0)||(activeView==='Daily Required Achievement'&&requiredRows.length===0)||(activeView==='Monthly Landing'&&landingRows.length===0)||(activeView==='Area-wise Achievement'&&areaAchievementRows.length===0)||(activeView==='SO-wise Achievement'&&soAchievementRows.length===0))&&<div className="mt-empty">No central target or approved achievement data found for the selected month and filters.</div>}
      </div>
    </section>}
    {reportReady && activeView==='Monthly Target' && <section className="mt-table-panel">
      <header><div><strong>Monthly Target Register</strong><small>{rows.length} target rows · Approved IMS through {safeReportDate}</small></div><div style={{display:'flex',alignItems:'center',gap:8}}>{(canDownload||canExport)&&<ReportExportActions onExcel={exportCsv} onPdf={()=>window.print()}/>}<label className="mt-search"><Search size={12}/><input value={query} onChange={e=>{setQuery(e.target.value);setReportReady(false)}} placeholder="Search DB Point, Employee ID, Employee Name or SKU"/></label></div></header>
      <div className="mt-table-wrap"><table className="mt-table"><thead><tr><th>Region</th><th>Area</th><th>DB Point</th><th>Owner Type</th><th>Employee ID</th><th>Employee Name (Designation)</th><th>SKU Code</th><th>SKU Name</th><th>Target {displayLabel}</th><th>Till Now {displayLabel}</th><th>Ach %</th><th>Balance {displayLabel}</th><th>RDT / Day</th><th>Action</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.region||'—'}</td><td>{row.area||'—'}</td><td>{row.dbPointName||'—'}</td><td>{row.soUnitId?'SO Target':'DB Point Target'}</td><td><b>{row.soUnitId?row.soId:'—'}</b></td><td>{row.soUnitId?row.soName+(row.soDesignation?' ('+row.soDesignation+')':''):'—'}</td><td>{row.skuCode}</td><td>{row.skuName}</td><td>{money(displayQuantity(row.targetCartons,row.skuCode))}</td><td>{money(displayQuantity(row.achievedCartons,row.skuCode))}</td><td>{percent(row.achievementRate)}</td><td>{money(displayQuantity(row.balanceCartons,row.skuCode))}</td><td>{row.rdt===null?'—':money(displayQuantity(row.rdt,row.skuCode))}</td><td><div className="mt-row-actions">{canEdit&&<button title="Edit" onClick={()=>openEdit(row)}><Pencil size={12}/></button>}{canDelete&&<button title="Delete" onClick={()=>remove(row.id)}><Trash2 size={12}/></button>}</div></td></tr>)}</tbody></table>{rows.length===0&&<div className="mt-empty">No monthly targets found for the selected filters.</div>}</div>
    </section>}
    {!reportReady && <div className="mt-empty" style={{padding:"8px",fontSize:8,textAlign:"center"}}>{reportLoading ? "LOADING..." : "Select filters and click SHOW REPORT."}</div>}
    {notice&&<p className={'mt-notice '+(notice.toLowerCase().includes('permission')||notice.toLowerCase().includes('select')||notice.toLowerCase().includes('could not')?'error':'')}>{notice}</p>}
    <p className="mt-note">Targets and approved IMS achievement are loaded from Supabase. Data visibility and Create/Edit/Delete actions are checked against the central permission matrix and assigned organization scope.</p>
  </main>;
}

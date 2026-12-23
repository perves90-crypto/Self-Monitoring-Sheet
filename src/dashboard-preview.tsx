import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, CalendarDays, TrendingUp, Trophy } from 'lucide-react';
import { buildLocalDashboardSnapshot, type LocalOrderImsEntry } from './domain/dashboardLocal';
import { mapCentralSkuItems, type CentralSkuRecord } from './domain/skuMaster';
import { buildMonthlyTargetPerformance, type MonthlyTargetRow } from './domain/monthlyTargets';
import { getReportingCycle } from './domain/calculations';
import { supabase } from './lib/supabase';
import './styles.css';

function DashboardPreview() {
  const [period, setPeriod] = useState(() => new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }));
  const [entries, setEntries] = useState<LocalOrderImsEntry[]>([]);
  const [skuMaster, setSkuMaster] = useState<CentralSkuRecord[]>([]);
  const [targets, setTargets] = useState<MonthlyTargetRow[]>([]);
  const [calendar, setCalendar] = useState<Record<string, 'working' | 'off'>>({});
  const [reportDate, setReportDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [dataError, setDataError] = useState('');
  const month = useMemo(() => { const d = new Date(period + ' 1'); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0'); }, [period]);
  const monthStart = month + '-01';
  const monthEnd = month + '-' + String(new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),0).getDate()).padStart(2,'0');
  const safeReportDate = reportDate >= monthStart && reportDate <= monthEnd ? reportDate : (reportDate < monthStart ? monthStart : monthEnd);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!supabase) { setEntries([]); setTargets([]); setCalendar({}); setDataError('Supabase is not configured. Sign in through the main app to view central dashboard data.'); return; }
      try {
        const cycle = getReportingCycle(month);
        const [reportsResult, unitsResult, skuIdsResult, targetsResult, calendarResult] = await Promise.all([
          supabase.from('sales_entry_reports').select('id,so_unit_id,report_date,status,approved_at,entered_at,sales_entry_lines(sku_id,order_qty,order_value,ims_qty,ims_value)').eq('status','approved').gte('report_date',cycle.startDate).lte('report_date',safeReportDate).order('report_date',{ascending:true}),
          supabase.from('org_units').select('id,code,name').eq('unit_type','so').eq('is_active',true),
          supabase.from('sku_items').select('id,sku_code,sku_name,category,sub_category,unit,is_active'),
          supabase.rpc('target_achievement_report',{p_target_month:month+'-01',p_report_date:safeReportDate}),
          supabase.from('sales_work_calendar').select('work_date,day_status').gte('work_date',cycle.startDate).lte('work_date',cycle.endDate)
        ]);
        for (const result of [reportsResult,unitsResult,skuIdsResult,targetsResult,calendarResult]) if (result.error) throw result.error;
        const unitById = new Map((unitsResult.data||[]).map((unit:any)=>[unit.id,unit]));
        const skuById = new Map((skuIdsResult.data||[]).map((sku:any)=>[sku.id,sku.sku_code]));
        const centralSkus=mapCentralSkuItems(skuIdsResult.data||[]);
        const ppcByCode = new Map(centralSkus.map(sku=>[sku.code,Math.max(0,Number(sku.piecesPerCarton)||0)]));
        const mappedEntries:LocalOrderImsEntry[]=(reportsResult.data||[]).flatMap((report:any)=>{
          const unit:any=unitById.get(report.so_unit_id); if(!unit)return [];
          const order:{skuCode:string;cartons:number;pieces:number;value:number}[]=[];
          const ims:{skuCode:string;cartons:number;pieces:number;value:number}[]=[];
          for(const line of report.sales_entry_lines||[]){
            const skuCode=skuById.get(line.sku_id); if(!skuCode)continue;
            const ppc=ppcByCode.get(skuCode)||0;
            const split=(raw:unknown)=>{const qty=Math.max(0,Number(raw)||0);const cartons=Math.floor(qty+1e-9);return {cartons,pieces:ppc>0?Math.max(0,Math.round((qty-cartons)*ppc)):0};};
            const o=split(line.order_qty),i=split(line.ims_qty);
            if(o.cartons||o.pieces)order.push({skuCode,...o,value:Number(line.order_value)||0});
            if(i.cartons||i.pieces)ims.push({skuCode,...i,value:Number(line.ims_value)||0});
          }
          return [{id:report.id,date:report.report_date,employeeId:String(unit.code||unit.id),employeeName:String(unit.name||unit.code||'Sales Officer'),order,ims,status:'Approved',createdAt:report.approved_at||report.entered_at||report.report_date,updatedAt:report.approved_at||report.entered_at||report.report_date}];
        });
        const mappedTargets:MonthlyTargetRow[]=(targetsResult.data||[]).filter((row:any)=>String(row.so_employee_id||'').trim()).map((row:any)=>({id:String(row.target_id),month,soId:String(row.so_employee_id),soName:String(row.so_name||row.so_employee_id),skuCode:String(row.sku_code||''),skuName:String(row.sku_name||''),targetCartons:Number(row.target_qty)||0}));
        const mappedCalendar:Record<string,'working'|'off'>={};
        (calendarResult.data||[]).forEach((day:any)=>{mappedCalendar[day.work_date]=day.day_status==='working_day'?'working':'off';});
        if(alive){setEntries(mappedEntries);setTargets(mappedTargets);setCalendar(mappedCalendar);setSkuMaster(centralSkus.filter(sku=>sku.active));setDataError('');}
      } catch(error) {
        if(alive){setEntries([]);setTargets([]);setCalendar({});setSkuMaster([]);setDataError(error instanceof Error?error.message:'Could not load central dashboard data.');}
      }
    };
    void load();
    const channel=supabase?.channel('dashboard-preview-central-live')
      .on('postgres_changes',{event:'*',schema:'public',table:'sales_entry_reports'},()=>{void load();})
      .on('postgres_changes',{event:'*',schema:'public',table:'monthly_targets'},()=>{void load();})
      .on('postgres_changes',{event:'*',schema:'public',table:'sales_work_calendar'},()=>{void load();})
      .subscribe();
    window.addEventListener('focus',load);
    return()=>{alive=false;window.removeEventListener('focus',load);if(channel)void supabase?.removeChannel(channel);};
  },[month,safeReportDate]);
  const snapshot = useMemo(() => buildLocalDashboardSnapshot(entries, skuMaster, month), [entries, skuMaster, month]);
  const targetPerformance = useMemo(() => buildMonthlyTargetPerformance(targets, entries, calendar, month, safeReportDate), [targets, entries, calendar, month, safeReportDate]);
  const days = useMemo(() => { const [y,m] = month.split('-').map(Number); const count = new Date(y,m,0).getDate(); const map = new Map(snapshot.dailySales.map(x => [x.date,x])); return Array.from({length:count},(_,i)=>({day:i+1, date:month+'-'+String(i+1).padStart(2,'0'), amount:map.get(month+'-'+String(i+1).padStart(2,'0'))?.value ?? 0})).filter(day=>calendar[day.date]==='working'); }, [month,snapshot,calendar]);
  const max = Math.max(1,...days.map(d=>d.amount));
  const qty = (value:number|null) => value===null ? '—' : value.toLocaleString('en-US',{maximumFractionDigits:2});
  const kpis = [
    ['TARGET',qty(targetPerformance.targetCartons)+' Ctn','blue'],['SALES',qty(targetPerformance.achievedCartons)+' Ctn','green'],
    ['BALANCE',qty(targetPerformance.balanceCartons)+' Ctn','slate'],['ACH %',(targetPerformance.achievementRate*100).toFixed(1)+'%','violet'],
    ['ADT',qty(targetPerformance.adt)+' Ctn','blue'],['ADS',qty(targetPerformance.ads)+' Ctn','green'],['RDT',qty(targetPerformance.rdt)+' Ctn/Day','slate'],['LANDING','—','violet']
  ];
  return <div className="app-shell">
    <header className="dashboard-header"><div className="header-brand"><div className="brand-symbol"><TrendingUp size={22}/></div><div className="brand-copy"><h1>Dashboard</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div></div><div className="header-right"><span className="preview-label">CENTRAL SUPABASE · PREVIEW</span></div></header>
    <main className="dashboard-content">
      <section className="overview-section"><div className="section-heading"><div className="section-title"><CalendarDays size={16}/><h2>Monthly Overview</h2></div><label className="period-select"><select value={period} onChange={e=>{const next=e.target.value;setPeriod(next);const d=new Date(next+' 1');const ym=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');const end=ym+'-'+String(new Date(d.getFullYear(),d.getMonth()+1,0).getDate()).padStart(2,'0');const today=new Date().toLocaleDateString('en-CA');setReportDate(today<ym+'-01'?ym+'-01':today>end?end:today)}}>{Array.from({length:7},(_,i)=>{const d=new Date();d.setMonth(d.getMonth()-i);return <option key={i}>{d.toLocaleDateString('en-US',{month:'short',year:'numeric'})}</option>;})}</select></label><label className="period-select report-date-select">Report Date <input type="date" min={monthStart} max={monthEnd} value={safeReportDate} onChange={e=>setReportDate(e.target.value)}/></label></div>
      <div className="kpi-grid">{kpis.map(([label,value,tone])=><article className={'kpi-card '+tone} key={label}><span>{label}</span><strong>{value}</strong></article>)}</div></section>
      <section className="dashboard-activity-strip" aria-label="Approved Order and IMS summary">
        <article><span>ORDER CARTONS</span><strong>{snapshot.orderCartons.toLocaleString('en-US',{maximumFractionDigits:2})}</strong><small>Approved Order quantity</small></article>
        <article><span>ORDER VALUE</span><strong>৳ {snapshot.orderValue.toLocaleString('en-US',{maximumFractionDigits:2})}</strong><small>TP Rate priority</small></article>
        <article><span>IMS CARTONS</span><strong>{snapshot.imsCartons.toLocaleString('en-US',{maximumFractionDigits:2})}</strong><small>Approved IMS quantity</small></article>
        <article><span>NON-EXECUTION</span><strong>{snapshot.nonExecutionCartons.toLocaleString('en-US',{maximumFractionDigits:2})} Ctn</strong><small>{snapshot.nonExecutionRate.toFixed(2)}% of Order</small></article>
      </section>
      <section className="performance-section"><div className="section-heading performance-heading"><div className="section-title"><Activity size={17}/><h2>Daily Performance</h2></div><span className="chart-period">{period}</span></div><div className="chart-subtitle">Daily IMS Value (BDT) <span>· {snapshot.recordCount} approved records · Working days only</span></div>
      <div className="chart-area"><div className="y-axis"><span>{Math.round(max).toLocaleString('en-US')}</span><span>{Math.round(max*.75).toLocaleString('en-US')}</span><span>{Math.round(max*.5).toLocaleString('en-US')}</span><span>{Math.round(max*.25).toLocaleString('en-US')}</span><span>0</span></div><div className="chart-scroll"><div className="bar-chart">{days.map(d=><div className="bar-column" key={d.day}><span className="bar-value">{d.amount.toLocaleString('en-US')}</span><div className="bar-track"><div className="sales-bar" style={{height:(d.amount/max*100)+'%'}}/></div><span className="bar-day">{d.day}</span></div>)}</div></div></div></section>
      <section className="sku-grid">{[['TOP 10 SKU',snapshot.topSku,'top-sku'],['BOTTOM 10 SKU',snapshot.bottomSku,'bottom-sku']].map(([title,rows,cls])=><article className={'sku-panel '+cls} key={title as string}><div className="sku-heading"><div><Trophy size={15}/><h2>{title as string}</h2></div></div>{(rows as typeof snapshot.topSku).map((item,i)=><div className="sku-row" key={item.code}><span className="sku-rank">{i+1}</span><span className="sku-name">{item.name}</span><strong>{item.cartons.toLocaleString('en-US')} Ctn</strong></div>)}</article>)}</section>
      <style>{`.report-date-select{display:flex;align-items:center;gap:5px;font-size:8px;color:#64748b}.report-date-select input{border:1px solid #d7e1eb;border-radius:5px;padding:4px 6px;font-size:8px;max-width:128px}.dashboard-activity-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:0 0 16px}.dashboard-activity-strip article{min-width:0;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:4px}.dashboard-activity-strip article span{font-size:8px;font-weight:800;color:#64748b;letter-spacing:.04em}.dashboard-activity-strip article strong{font-size:15px;color:#0f172a;overflow-wrap:anywhere}.dashboard-activity-strip article small{font-size:7px;color:#64748b}@media(max-width:560px){.dashboard-activity-strip{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.dashboard-activity-strip article{padding:8px}.dashboard-activity-strip article strong{font-size:12px}}`}</style>
      <footer className="dashboard-footer"><span>Self Monitoring Sheet</span><span>Dashboard Overview</span></footer>
      <p className="demo-note">{dataError ? 'Central data could not be loaded: ' + dataError : 'Central Supabase · Approved records only. Pending drafts and unapproved submissions are excluded.'} Target and achieved quantities are carton-based; achievement uses approved IMS through the Report Date. ADT / ADS / RDT follow the central Work Calendar. Landing remains blank until its formula is confirmed. {targets.filter(t=>t.month===month).length===0?'No monthly SO + SKU targets have been entered for this month.':''} {snapshot.recordCount===0?'No approved entries are available for this month yet.':''}</p>
    </main>
  </div>;
}
export default DashboardPreview;

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(<DashboardPreview />);
}

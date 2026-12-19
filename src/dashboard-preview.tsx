import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, CalendarDays, TrendingUp, Trophy } from 'lucide-react';
import { buildLocalDashboardSnapshot, readLocalOrderImsEntries, type LocalOrderImsEntry } from './domain/dashboardLocal';
import { getCentralSkuMaster, type CentralSkuRecord } from './domain/skuMaster';
import { buildMonthlyTargetPerformance, readMonthlyTargets, readWorkCalendarStatuses, type MonthlyTargetRow } from './domain/monthlyTargets';
import './styles.css';

function DashboardPreview() {
  const [period, setPeriod] = useState(() => new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }));
  const [entries, setEntries] = useState<LocalOrderImsEntry[]>(() => readLocalOrderImsEntries());
  const [skuMaster, setSkuMaster] = useState<CentralSkuRecord[]>(() => getCentralSkuMaster().filter(s => s.active));
  const [targets, setTargets] = useState<MonthlyTargetRow[]>(() => readMonthlyTargets());
  const [calendar, setCalendar] = useState(() => readWorkCalendarStatuses());
  const [reportDate, setReportDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  useEffect(() => { const refresh = () => { setEntries(readLocalOrderImsEntries()); setSkuMaster(getCentralSkuMaster().filter(s => s.active)); setTargets(readMonthlyTargets()); setCalendar(readWorkCalendarStatuses()); }; window.addEventListener('focus', refresh); window.addEventListener('storage', refresh); window.addEventListener('sms-work-calendar-updated', refresh); window.addEventListener('sms-monthly-targets-updated', refresh); return () => { window.removeEventListener('focus', refresh); window.removeEventListener('storage', refresh); window.removeEventListener('sms-work-calendar-updated', refresh); window.removeEventListener('sms-monthly-targets-updated', refresh); }; }, []);
  const month = useMemo(() => { const d = new Date(period + ' 1'); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0'); }, [period]);
  const monthStart = month + '-01';
  const monthEnd = month + '-' + String(new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),0).getDate()).padStart(2,'0');
  const safeReportDate = reportDate >= monthStart && reportDate <= monthEnd ? reportDate : (reportDate < monthStart ? monthStart : monthEnd);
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
    <header className="dashboard-header"><div className="header-brand"><div className="brand-symbol"><TrendingUp size={22}/></div><div className="brand-copy"><h1>Dashboard</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div></div><div className="header-right"><span className="preview-label">LIVE LOCAL DATA · PREVIEW</span></div></header>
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
      <p className="demo-note">Local preview data only. Target and achieved quantities are carton-based; achievement uses approved IMS through the Report Date. ADT / ADS / RDT appear only when every date in the selected month has been set as Working Day or Off Day. Landing remains blank until its formula is confirmed. {targets.filter(t=>t.month===month).length===0?'No monthly SO + SKU targets have been entered for this month.':''} {!targetPerformance.calendarComplete?'Work Calendar is incomplete for this month.':''} {snapshot.recordCount===0?'No approved entries are available for this month yet.':'Pending drafts and unapproved submissions are excluded.'}</p>
    </main>
  </div>;
}
export default DashboardPreview;

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(<DashboardPreview />);
}

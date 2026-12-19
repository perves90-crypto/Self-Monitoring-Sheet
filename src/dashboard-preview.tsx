import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, CalendarDays, TrendingUp, Trophy } from 'lucide-react';
import { buildLocalDashboardSnapshot, readLocalOrderImsEntries } from './domain/dashboardLocal';
import { getCentralSkuMaster } from './domain/skuMaster';
import './styles.css';

function DashboardPreview() {
  const [period, setPeriod] = useState(() => new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }));
  const month = useMemo(() => { const d = new Date(period + ' 1'); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0'); }, [period]);
  const snapshot = useMemo(() => buildLocalDashboardSnapshot(readLocalOrderImsEntries(), getCentralSkuMaster().filter(s => s.active), month), [month]);
  const days = useMemo(() => { const [y,m] = month.split('-').map(Number); const count = new Date(y,m,0).getDate(); const map = new Map(snapshot.dailySales.map(x => [x.date,x])); return Array.from({length:count},(_,i)=>({day:i+1, amount:map.get(month+'-'+String(i+1).padStart(2,'0'))?.value ?? 0})); }, [month,snapshot]);
  const max = Math.max(1,...days.map(d=>d.amount));
  const kpis = [
    ['TARGET','—','blue'],['SALES',snapshot.imsValue.toLocaleString('en-US',{maximumFractionDigits:2}),'green'],
    ['BALANCE','—','slate'],['ACH %','—','violet'],['ADT','—','blue'],['ADS','—','green'],['RDT','—','slate'],['LANDING','—','violet']
  ];
  return <div className="app-shell">
    <header className="dashboard-header"><div className="header-brand"><div className="brand-symbol"><TrendingUp size={22}/></div><div className="brand-copy"><h1>Dashboard</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div></div><div className="header-right"><span className="preview-label">LIVE LOCAL DATA · PREVIEW</span></div></header>
    <main className="dashboard-content">
      <section className="overview-section"><div className="section-heading"><div className="section-title"><CalendarDays size={16}/><h2>Monthly Overview</h2></div><label className="period-select"><select value={period} onChange={e=>setPeriod(e.target.value)}>{Array.from({length:7},(_,i)=>{const d=new Date();d.setMonth(d.getMonth()-i);return <option key={i}>{d.toLocaleDateString('en-US',{month:'short',year:'numeric'})}</option>;})}</select></label></div>
      <div className="kpi-grid">{kpis.map(([label,value,tone])=><article className={'kpi-card '+tone} key={label}><span>{label}</span><strong>{value}</strong></article>)}</div></section>
      <section className="performance-section"><div className="section-heading performance-heading"><div className="section-title"><Activity size={17}/><h2>Daily Performance</h2></div><span className="chart-period">{period}</span></div><div className="chart-subtitle">Daily IMS Value (BDT) <span>· {snapshot.recordCount} approved records</span></div>
      <div className="chart-area"><div className="y-axis"><span>{Math.round(max).toLocaleString('en-US')}</span><span>{Math.round(max*.75).toLocaleString('en-US')}</span><span>{Math.round(max*.5).toLocaleString('en-US')}</span><span>{Math.round(max*.25).toLocaleString('en-US')}</span><span>0</span></div><div className="chart-scroll"><div className="bar-chart">{days.map(d=><div className="bar-column" key={d.day}><span className="bar-value">{d.amount.toLocaleString('en-US')}</span><div className="bar-track"><div className="sales-bar" style={{height:(d.amount/max*100)+'%'}}/></div><span className="bar-day">{d.day}</span></div>)}</div></div></div></section>
      <section className="sku-grid">{[['TOP 10 SKU',snapshot.topSku,'top-sku'],['BOTTOM 10 SKU',snapshot.bottomSku,'bottom-sku']].map(([title,rows,cls])=><article className={'sku-panel '+cls} key={title as string}><div className="sku-heading"><div><Trophy size={15}/><h2>{title as string}</h2></div></div>{(rows as typeof snapshot.topSku).map((item,i)=><div className="sku-row" key={item.code}><span className="sku-rank">{i+1}</span><span className="sku-name">{item.name}</span><strong>{item.cartons.toLocaleString('en-US')} Ctn</strong></div>)}</article>)}</section>
      <footer className="dashboard-footer"><span>Self Monitoring Sheet</span><span>Dashboard Overview</span></footer>
      <p className="demo-note">This preview reads locally saved approved Order & IMS entries and the Central SKU Master on this device. Target-based KPIs remain blank until monthly targets and working-day calculations are connected. {snapshot.recordCount===0?'No approved entries are available for this month yet.':'Pending drafts and unapproved submissions are excluded.'}</p>
    </main>
  </div>;
}
export default DashboardPreview;

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(<DashboardPreview />);
}

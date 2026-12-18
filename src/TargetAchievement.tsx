import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Target, TrendingUp, Wallet, CalendarDays, ChevronDown } from 'lucide-react';

type AreaRow = { area: string; target: number; achieved: number };
const sampleRows: AreaRow[] = [
  { area: 'Jashore', target: 2325000, achieved: 1850000 },
  { area: 'Jhenaidah', target: 2325000, achieved: 1790000 },
  { area: 'Kushtia', target: 2325000, achieved: 1740000 },
  { area: 'Narail', target: 2325000, achieved: 1870000 },
];

const money = (value: number) => value.toLocaleString('en-US');
const pct = (value: number) => value.toFixed(1) + '%';

export default function TargetAchievement() {
  const [period, setPeriod] = useState('2026-12');
  const [area, setArea] = useState('All Areas');
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const rows = useMemo(() => area === 'All Areas' ? sampleRows : sampleRows.filter(row => row.area === area), [area]);
  const target = rows.reduce((sum, row) => sum + row.target, 0);
  const achieved = rows.reduce((sum, row) => sum + row.achieved, 0);
  const balance = Math.max(target - achieved, 0);
  const achievement = target ? achieved / target * 100 : 0;
  const kpis = [
    { label: 'MONTHLY TARGET', value: money(target), icon: Target, tone: 'blue' },
    { label: 'ACHIEVED', value: money(achieved), icon: TrendingUp, tone: 'green' },
    { label: 'BALANCE', value: money(balance), icon: Wallet, tone: 'orange' },
    { label: 'ACHIEVEMENT', value: pct(achievement), icon: Target, tone: 'violet' },
  ];
  const downloadCsv = () => {
    const lines = [['Area', 'Target (BDT)', 'Achievement (BDT)', 'Balance (BDT)', 'Achievement %'], ...rows.map(row => [row.area, row.target, row.achieved, Math.max(row.target-row.achieved,0), row.target ? (row.achieved/row.target*100).toFixed(2) : '0'])];
    const csv = lines.map(line => line.map(value => '"' + String(value).replaceAll('"','""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'target-achievement-' + period + '.csv'; link.click(); URL.revokeObjectURL(url);
    setDownloadOpen(false); setExportOpen(false);
  };
  return <main className="secondary-page target-page">
    <section className="target-toolbar">
      <div><h2>Target &amp; Achievement</h2><p>Monitor monthly target, achievement and remaining balance</p></div>
      <div className="target-filters">
        <label><CalendarDays size={13}/><input aria-label="Reporting month" type="month" value={period} onChange={event => setPeriod(event.target.value)}/></label>
        <label><select aria-label="Area filter" value={area} onChange={event => setArea(event.target.value)}><option>All Areas</option>{sampleRows.map(row => <option key={row.area}>{row.area}</option>)}</select><ChevronDown size={12}/></label>
        <div className="target-action-wrap"><button onClick={() => {setDownloadOpen(v=>!v);setExportOpen(false)}}><Download size={12}/> Download</button>{downloadOpen && <div className="target-action-menu"><button onClick={downloadCsv}><FileSpreadsheet size={12}/> Excel File (CSV)</button><button onClick={() => {window.print();setDownloadOpen(false)}}><FileText size={12}/> PDF File (Print)</button></div>}</div>
        <div className="target-action-wrap"><button className="outline" onClick={() => {setExportOpen(v=>!v);setDownloadOpen(false)}}>Export <ChevronDown size={12}/></button>{exportOpen && <div className="target-action-menu"><button onClick={downloadCsv}><FileSpreadsheet size={12}/> Download Excel File (CSV)</button></div>}</div>
      </div>
    </section>
    <section className="target-kpi-grid">{kpis.map(item => {const Icon=item.icon;return <article className={'target-kpi '+item.tone} key={item.label}><Icon size={17}/><span>{item.label}</span><strong>{item.value}</strong></article>})}</section>
    <section className="target-content-grid">
      <article className="target-panel target-trend"><h3>Target vs Achievement</h3><div className="target-legend"><span><i className="target-dot blue-dot"/> Target</span><span><i className="target-dot green-dot"/> Achievement</span></div>
        <div className="target-bars">{rows.map(row => <div className="target-bar-group" key={row.area}><div className="target-bar-pair"><div className="target-bar target-bar-blue" style={{height: (row.target/Math.max(target/rows.length,1)*100)+'%'}}/><div className="target-bar target-bar-green" style={{height: (row.achieved/Math.max(target/rows.length,1)*100)+'%'}}/></div><b>{row.area}</b><small>{pct(row.target ? row.achieved/row.target*100 : 0)}</small></div>)}</div>
      </article>
      <article className="target-panel"><h3>Area Performance</h3><div className="target-table-wrap"><table className="target-table"><thead><tr><th>Area</th><th>Target (BDT)</th><th>Achievement (BDT)</th><th>Balance (BDT)</th><th>Ach %</th></tr></thead><tbody>{rows.map(row=><tr key={row.area}><td>{row.area}</td><td>{money(row.target)}</td><td>{money(row.achieved)}</td><td>{money(Math.max(row.target-row.achieved,0))}</td><td><span className="target-percent">{pct(row.target?row.achieved/row.target*100:0)}</span></td></tr>)}</tbody><tfoot><tr><th>Total</th><th>{money(target)}</th><th>{money(achieved)}</th><th>{money(balance)}</th><th>{pct(achievement)}</th></tr></tfoot></table></div></article>
    </section>
    <section className="target-summary"><div><span>Overall Achievement</span><strong>{pct(achievement)}</strong></div><div className="target-progress"><i style={{width: Math.min(achievement,100)+'%'}}/></div><small>Illustrative preview data — live reporting data connection is not configured yet.</small></section>
  </main>;
}
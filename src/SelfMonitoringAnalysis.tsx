import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Download, FileSpreadsheet, FileText, RefreshCw } from 'lucide-react';
import { getCentralSkuMaster } from './domain/skuMaster';
import { readMonthlyTargets, readWorkCalendarStatuses, type MonthlyTargetRow } from './domain/monthlyTargets';
import { readLocalOrderImsEntries } from './domain/dashboardLocal';

type AnalysisRow = MonthlyTargetRow & { dbPointName?: string };
type Metric = 'Today Sales' | 'Cumulative Sales' | 'RDT' | 'Ach in%' | 'Landing in%';
const METRICS: Metric[] = ['Today Sales', 'Cumulative Sales', 'RDT', 'Ach in%', 'Landing in%'];
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const pct = (n: number) => (n * 100).toFixed(1) + '%';
const today = () => new Date().toLocaleDateString('en-CA');

export default function SelfMonitoringAnalysis() {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [reportDate, setReportDate] = useState(today());
  const [selectedSo, setSelectedSo] = useState('');
  const [selectedUnit, setSelectedUnit] = useState('Carton');
  const [targets, setTargets] = useState<MonthlyTargetRow[]>(() => readMonthlyTargets());
  const [entries, setEntries] = useState(() => readLocalOrderImsEntries());
  const [calendar, setCalendar] = useState(() => readWorkCalendarStatuses());
  const [skus, setSkus] = useState(() => getCentralSkuMaster().filter(s => s.active));
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const monthStart = month + '-01';
  const monthEnd = month + '-' + String(daysInMonth).padStart(2, '0');
  const safeDate = reportDate < monthStart ? monthStart : reportDate > monthEnd ? monthEnd : reportDate;
  const days = useMemo(() => Array.from({ length: daysInMonth }, (_, i) => {
    const date = month + '-' + String(i + 1).padStart(2, '0');
    return { day: i + 1, date, working: calendar[date] === 'working' };
  }), [month, daysInMonth, calendar]);

  const refresh = () => {
    setTargets(readMonthlyTargets());
    setEntries(readLocalOrderImsEntries());
    setCalendar(readWorkCalendarStatuses());
    setSkus(getCentralSkuMaster().filter(s => s.active));
  };
  useEffect(() => {
    const onRefresh = () => refresh();
    window.addEventListener('focus', onRefresh);
    window.addEventListener('storage', onRefresh);
    window.addEventListener('sms-work-calendar-updated', onRefresh);
    window.addEventListener('sms-monthly-targets-updated', onRefresh);
    return () => {
      window.removeEventListener('focus', onRefresh);
      window.removeEventListener('storage', onRefresh);
      window.removeEventListener('sms-work-calendar-updated', onRefresh);
      window.removeEventListener('sms-monthly-targets-updated', onRefresh);
    };
  }, []);

  const monthTargets = targets.filter(row => row.month === month);
  const calendarComplete = days.every(d => calendar[d.date] === 'working' || calendar[d.date] === 'off');
  const totalWorkingDays = days.filter(d => d.working).length;
  const soOptions = [...new Map(monthTargets.filter(row => !row.soId.startsWith('DBPOINT:')).map(row => [row.soId, row.soName])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]));
  const activeSo = selectedSo || soOptions[0]?.[0] || '';
  const selectedTargets = monthTargets.filter(row => row.soId === activeSo);
  const skuByCode = new Map(skus.map(sku => [sku.code, sku]));
  const activeEntries = entries.filter(entry => entry.date >= monthStart && entry.date <= safeDate &&
    ['Approved', 'Approved by RSM', 'Approved by ASM'].includes(entry.status) &&
    (!activeSo || entry.employeeId.trim() === activeSo.trim()));
  const dailySku = new Map<string, Map<string, number>>();
  for (const entry of activeEntries) {
    const dateMap = dailySku.get(entry.date) || new Map<string, number>();
    for (const line of Array.isArray(entry.ims) ? entry.ims : []) {
      dateMap.set(line.skuCode, (dateMap.get(line.skuCode) || 0) + Math.max(0, Number(line.cartons) || 0));
    }
    dailySku.set(entry.date, dateMap);
  }

  const analysis = selectedTargets.map(target => {
    const sku = skuByCode.get(target.skuCode);
    const targetQty = Number(target.targetCartons) || 0;
    const adt = calendarComplete && totalWorkingDays > 0 ? targetQty / totalWorkingDays : null;
    let cumulative = 0;
    const values = days.map(d => {
      const todayQty = d.date <= safeDate ? (dailySku.get(d.date)?.get(target.skuCode) || 0) : 0;
      cumulative += todayQty;
      const elapsedWorking = days.filter(x => x.working && x.date <= d.date).length;
      const remainingWorking = days.filter(x => x.working && x.date > d.date).length;
      const balance = Math.max(targetQty - cumulative, 0);
      const rdt = calendarComplete && remainingWorking > 0 ? balance / remainingWorking : null;
      const achievement = targetQty > 0 ? cumulative / targetQty : null;
      const landing = calendarComplete && targetQty > 0 && elapsedWorking > 0
        ? (cumulative / elapsedWorking * totalWorkingDays) / targetQty : null;
      return { todayQty, cumulative, rdt, achievement, landing };
    });
    const selectedDayIndex = Number(safeDate.slice(8, 10)) - 1;
    const current = values[selectedDayIndex] || values[values.length - 1];
    return { target, sku, adt, values, current };
  }).sort((a, b) => (a.sku?.category || '').localeCompare(b.sku?.category || '') ||
    (a.sku?.subcategory || '').localeCompare(b.sku?.subcategory || '') ||
    a.target.skuCode.localeCompare(b.target.skuCode));

  const totalTarget = analysis.reduce((sum, row) => sum + Number(row.target.targetCartons || 0), 0);
  const totalSales = analysis.reduce((sum, row) => sum + row.current.cumulative, 0);
  const totalWorking = totalWorkingDays;
  const elapsedWorking = days.filter(d => d.working && d.date <= safeDate).length;
  const remainingWorking = days.filter(d => d.working && d.date > safeDate).length;
  const achievement = totalTarget > 0 ? totalSales / totalTarget : 0;
  const avgPerDay = elapsedWorking > 0 ? totalSales / elapsedWorking : 0;
  const landingQty = avgPerDay * totalWorking;
  const landingRate = calendarComplete && totalTarget > 0 ? landingQty / totalTarget : 0;
  const variance = achievement - (totalWorking > 0 ? elapsedWorking / totalWorking : 0);

  const exportCsv = () => {
    const header = ['Category', 'Sub Category', 'SKU Name', 'Target', 'ADT', 'Analysis', ...days.map(d => d.day)];
    const rows: (string | number)[][] = [header];
    for (const row of analysis) {
      METRICS.forEach(metric => {
        rows.push([
          row.sku?.category || '', row.sku?.subcategory || '', row.sku?.name || row.target.skuName,
          row.target.targetCartons, row.adt === null ? '' : row.adt, metric,
          ...row.values.map(v => metric === 'Today Sales' ? v.todayQty :
            metric === 'Cumulative Sales' ? v.cumulative :
            metric === 'RDT' ? (v.rdt ?? '') :
            metric === 'Ach in%' ? (v.achievement === null ? '' : (v.achievement * 100).toFixed(2) + '%') :
            (v.landing === null ? '' : (v.landing * 100).toFixed(2) + '%'))
        ]);
      });
    }
    const csv = rows.map(line => line.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'self-monitoring-analysis-' + month + '.csv'; link.click();
    URL.revokeObjectURL(url); setDownloadOpen(false); setExportOpen(false);
  };

  return <main className="secondary-page sma-page">
    <section className="sma-toolbar">
      <div><div className="sma-eyebrow"><CalendarDays size={12}/> SKU-WISE DAILY TRACKER</div><h2>Self Monitoring Analysis</h2><p>Daily and cumulative SKU performance against monthly target.</p></div>
      <div className="sma-actions">
        <label>Month <input type="month" value={month} onChange={e => { setMonth(e.target.value); setReportDate(e.target.value + '-01'); setSelectedSo(''); }}/></label>
        <label>Report Date <input type="date" min={monthStart} max={monthEnd} value={safeDate} onChange={e => setReportDate(e.target.value)}/></label>
        <label>SO <select value={activeSo} onChange={e => setSelectedSo(e.target.value)}><option value="">Select SO</option>{soOptions.map(([id, name]) => <option key={id} value={id}>{id} · {name}</option>)}</select></label>
        <label>Unit <select value={selectedUnit} onChange={e => setSelectedUnit(e.target.value)}><option>Carton</option><option>Piece</option></select></label>
        <div className="sma-menu"><button onClick={() => {setDownloadOpen(v => !v);setExportOpen(false)}}><Download size={11}/> Download</button>{downloadOpen && <div><button onClick={exportCsv}><FileSpreadsheet size={11}/> Excel File (CSV)</button><button onClick={() => {window.print();setDownloadOpen(false)}}><FileText size={11}/> PDF File</button></div>}</div>
        <div className="sma-menu"><button className="outline" onClick={() => {setExportOpen(v => !v);setDownloadOpen(false)}}>Export ▾</button>{exportOpen && <div><button onClick={exportCsv}><FileSpreadsheet size={11}/> Download Excel File (CSV)</button></div>}</div>
        <button className="sma-refresh" onClick={refresh}><RefreshCw size={11}/> Refresh</button>
      </div>
    </section>

    <section className="sma-summary">
      <div><span>REPORT MONTH</span><strong>{month}</strong></div>
      <div><span>REPORT DATE</span><strong>{safeDate}</strong></div>
      <div><span>SELECTED LEVEL</span><strong>SO</strong></div>
      <div><span>SO NAME</span><strong>{soOptions.find(x => x[0] === activeSo)?.[1] || '—'}</strong></div>
      <div><span>TOTAL WORKING DAYS</span><strong>{calendarComplete ? totalWorking : '—'}</strong></div>
      <div><span>ELAPSED WORKING DAYS</span><strong>{calendarComplete ? elapsedWorking : '—'}</strong></div>
      <div><span>REMAINING DAYS</span><strong>{calendarComplete ? remainingWorking : '—'}</strong></div>
      <div><span>SELECTED UNIT</span><strong>{selectedUnit}</strong></div>
    </section>

    <section className="sma-kpis">
      <article><span>TILL TOTAL ACH</span><strong>{fmt(totalSales)} Ctn</strong></article>
      <article><span>ACHIEVEMENT %</span><strong>{pct(achievement)}</strong></article>
      <article><span>VARIANCE VS TIME %</span><strong>{pct(variance)}</strong></article>
      <article><span>LANDING ACH %</span><strong>{pct(landingRate)}</strong></article>
      <article><span>REMAINING TARGET</span><strong>{fmt(Math.max(totalTarget - totalSales, 0))} Ctn</strong></article>
    </section>

    <section className="sma-table-panel">
      <header><strong>SKU-WISE DAILY ANALYSIS</strong><span>{analysis.length} SKU · {daysInMonth} days · {safeDate}</span></header>
      <div className="sma-table-scroll"><table className="sma-table">
        <thead><tr><th className="sma-fixed sma-category">Category</th><th className="sma-fixed sma-subcategory">Sub Category</th><th className="sma-fixed sma-sku">SKU Name</th><th className="sma-fixed sma-target">Target</th><th className="sma-fixed sma-adt">ADT</th><th className="sma-metric">Details</th>{days.map(d => <th key={d.date} className={d.date === safeDate ? 'sma-current-day' : ''}>{d.day}</th>)}</tr></thead>
        <tbody>{analysis.map(row => <>{METRICS.map((metric, metricIndex) => <tr key={row.target.id + '-' + metric}>
          {metricIndex === 0 && <><td rowSpan={5} className="sma-fixed sma-category sma-merged">{row.sku?.category || '—'}</td><td rowSpan={5} className="sma-fixed sma-subcategory sma-merged">{row.sku?.subcategory || '—'}</td><td rowSpan={5} className="sma-fixed sma-sku sma-merged"><b>{row.sku?.name || row.target.skuName}</b><small>{row.target.skuCode}</small></td><td rowSpan={5} className="sma-fixed sma-target sma-merged">{fmt(row.target.targetCartons)}</td><td rowSpan={5} className="sma-fixed sma-adt sma-merged">{row.adt === null ? '—' : fmt(row.adt)}</td></>}
          <td className="sma-metric">{metric}</td>
          {row.values.map((v, i) => {
            const value = metric === 'Today Sales' ? fmt(v.todayQty) :
              metric === 'Cumulative Sales' ? fmt(v.cumulative) :
              metric === 'RDT' ? (v.rdt === null ? '—' : fmt(v.rdt)) :
              metric === 'Ach in%' ? (v.achievement === null ? '—' : pct(v.achievement)) :
              (v.landing === null ? '—' : pct(v.landing));
            return <td key={days[i].date} className={(days[i].date === safeDate ? 'sma-current-day ' : '') + (metricIndex === 0 ? 'sma-daily-value' : '')}>{value}</td>;
          })}
        </tr>)}</>)}</tbody>
      </table>
      {analysis.length === 0 && <div className="sma-empty">{activeSo ? 'No SKU targets found for this SO and month. Add targets in Target & Achievement.' : 'Select an SO with monthly SKU targets to view analysis.'}</div>}
      </div>
    </section>
    <p className="sma-note">Sales figures use approved IMS entries only. ADT = SKU Target ÷ Total Working Days. RDT = Remaining Target ÷ Remaining Working Days. Landing = average daily sales to date × Total Working Days ÷ Target. Work Calendar must be completed for accurate working-day indicators. Unit selector is a display preference; quantities currently use carton data.</p>
  </main>;
}

import { useMemo, useState } from 'react';
import { Activity, AlertTriangle, BrainCircuit, CalendarDays, ChartNoAxesCombined, Lightbulb, Package, RefreshCw, Target, TrendingUp, Users } from 'lucide-react';
import type { LocalOrderImsEntry } from './domain/dashboardLocal';
import type { MonthlyTargetRow } from './domain/monthlyTargets';
import type { CentralSkuRecord } from './domain/skuMaster';
import './ai-business-intelligence.css';
import './ai-ai-insights.css';
import { supabase } from './lib/supabase';

type DirectoryRow = { employeeId: string; employeeName: string; designation: string; zone: string; division: string; region: string; area: string };
type Props = { entries: LocalOrderImsEntry[]; targets: MonthlyTargetRow[]; skus: CentralSkuRecord[]; directory: DirectoryRow[]; role: string; accountName: string };

const approved = (status: string) => ['Approved', 'Approved by RSM', 'Approved by ASM'].includes(status);
const num = (value: unknown) => Math.max(0, Number(value) || 0);
const pct = (value: number) => (value * 100).toFixed(1) + '%';
const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 1 });

export default function AIBusinessIntelligence({ entries, targets, skus, directory, role, accountName }: Props) {
  const today = new Date().toLocaleDateString('en-CA');
  const month = today.slice(0, 7);
  const [period, setPeriod] = useState<'month' | '30days' | 'all'>('month');
  const [section, setSection] = useState<'overview' | 'sku' | 'team' | 'daily'>('overview');
  const [refreshKey, setRefreshKey] = useState(0);
  const [aiReport, setAiReport] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const rangeStart = period === 'month' ? month + '-01' : period === '30days' ? new Date(Date.now() - 29 * 86400000).toLocaleDateString('en-CA') : '0000-01-01';
  const rangeEnd = today;
  const rows = useMemo(() => entries.filter(row => approved(row.status) && row.date >= rangeStart && row.date <= rangeEnd), [entries, rangeStart, rangeEnd, refreshKey]);
  const monthTargets = useMemo(() => targets.filter(row => row.month === month), [targets, month, refreshKey]);
  const skuByCode = useMemo(() => new Map(skus.map(sku => [sku.code, sku])), [skus]);
  const directoryById = useMemo(() => new Map(directory.map(member => [member.employeeId, member])), [directory]);

  const analysis = useMemo(() => {
    const skuSales = new Map<string, number>();
    const employeeSales = new Map<string, { ims: number; order: number; reports: number }>();
    const daily = new Map<string, { ims: number; order: number }>();
    let ims = 0, order = 0, imsValue = 0, orderValue = 0;
    for (const entry of rows) {
      const person = employeeSales.get(entry.employeeId) || { ims: 0, order: 0, reports: 0 };
      person.reports += 1;
      for (const line of entry.ims || []) {
        const qty = num(line.cartons) + num(line.pieces) / Math.max(1, num(skuByCode.get(line.skuCode)?.piecesPerCarton));
        ims += qty; person.ims += qty;
        skuSales.set(line.skuCode, (skuSales.get(line.skuCode) || 0) + qty);
        imsValue += num(line.value);
        const day = daily.get(entry.date) || { ims: 0, order: 0 }; day.ims += qty; daily.set(entry.date, day);
      }
      for (const line of entry.order || []) {
        const qty = num(line.cartons) + num(line.pieces) / Math.max(1, num(skuByCode.get(line.skuCode)?.piecesPerCarton));
        order += qty; person.order += qty; orderValue += num(line.value);
        const day = daily.get(entry.date) || { ims: 0, order: 0 }; day.order += qty; daily.set(entry.date, day);
      }
      employeeSales.set(entry.employeeId, person);
    }
    const targetBySku = new Map<string, number>();
    const targetByEmployee = new Map<string, number>();
    for (const target of monthTargets) {
      targetBySku.set(target.skuCode, (targetBySku.get(target.skuCode) || 0) + num(target.targetCartons));
      targetByEmployee.set(target.soId, (targetByEmployee.get(target.soId) || 0) + num(target.targetCartons));
    }
    const totalTarget = monthTargets.reduce((sum, target) => sum + num(target.targetCartons), 0);
    const elapsedDays = Math.max(1, Number(today.slice(8, 10)));
    const daysInMonth = new Date(Number(month.slice(0,4)), Number(month.slice(5,7)), 0).getDate();
    const landing = ims / elapsedDays * daysInMonth;
    const achievement = totalTarget ? ims / totalTarget : 0;
    const landingPct = totalTarget ? landing / totalTarget : 0;
    const skuRows = skus.filter(sku => sku.active).map(sku => {
      const target = targetBySku.get(sku.code) || 0;
      const achieved = skuSales.get(sku.code) || 0;
      return { code: sku.code, name: sku.name, target, achieved, achievement: target ? achieved / target : 0, landing: target ? achieved / elapsedDays * daysInMonth / target : 0 };
    }).sort((a,b) => a.achievement - b.achievement || a.name.localeCompare(b.name));
    const teamRows = [...employeeSales.entries()].map(([id, value]) => {
      const member = directoryById.get(id);
      const target = targetByEmployee.get(id) || 0;
      return { id, name: member?.employeeName || rows.find(row => row.employeeId === id)?.employeeName || id, designation: member?.designation || '', area: member?.area || '—', region: member?.region || '—', ims: value.ims, order: value.order, target, achievement: target ? value.ims / target : 0, reports: value.reports };
    }).sort((a,b) => a.achievement - b.achievement || a.name.localeCompare(b.name));
    return { ims, order, imsValue, orderValue, totalTarget, landing, achievement, landingPct, elapsedDays, daysInMonth, skuRows, teamRows, dailyRows: [...daily.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([date,value]) => ({date,...value})) };
  }, [rows, monthTargets, skus, skuByCode, directoryById, today, month]);

  const insights = useMemo(() => {
    const items: { tone: 'risk' | 'good' | 'info'; title: string; detail: string }[] = [];
    if (!analysis.totalTarget) items.push({ tone: 'info', title: 'Monthly target data is missing', detail: 'No monthly SO + SKU target rows were found for the current month. Add approved targets before relying on achievement forecasts.' });
    else if (analysis.landingPct < 1) items.push({ tone: 'risk', title: 'Monthly target is at risk', detail: 'Current IMS pace projects ' + pct(analysis.landingPct) + ' achievement. Required IMS pace is approximately ' + money(analysis.totalTarget / analysis.daysInMonth) + ' cartons per calendar day.' });
    else items.push({ tone: 'good', title: 'Current IMS pace is on track', detail: 'Projected month-end IMS is ' + money(analysis.landing) + ' cartons (' + pct(analysis.landingPct) + ' of target).' });
    const weak = analysis.skuRows.filter(row => row.target > 0 && row.achievement < analysis.elapsedDays / analysis.daysInMonth).slice(0, 3);
    if (weak.length) items.push({ tone: 'risk', title: weak.length + ' priority SKU(s) are behind time pace', detail: weak.map(row => row.name + ' (' + pct(row.achievement) + ')').join(', ') + '. Review availability, distribution and outlet coverage.' });
    const best = [...analysis.teamRows].sort((a,b) => b.achievement - a.achievement)[0];
    const lowest = analysis.teamRows.filter(row => row.target > 0).sort((a,b) => a.achievement - b.achievement)[0];
    if (best) items.push({ tone: 'good', title: 'Leading team member: ' + best.name, detail: 'Recorded IMS of ' + money(best.ims) + ' cartons' + (best.target ? ' against target achievement of ' + pct(best.achievement) : '') + '.' });
    if (lowest && lowest.id !== best?.id) items.push({ tone: 'risk', title: 'Support required: ' + lowest.name, detail: 'Current target achievement is ' + pct(lowest.achievement) + '. Review daily call productivity, SKU availability and pending execution.' });
    if (!rows.length) items.push({ tone: 'info', title: 'No approved reports in selected period', detail: 'Insights are generated only from approved Order and IMS submissions visible to your account.' });
    return items;
  }, [analysis, rows.length]);

  const runAiAnalysis = async () => {
    if (!supabase) { setAiError('Secure AI connection is not configured.'); return; }
    setAiLoading(true); setAiError(''); setAiReport('');
    try {
      const { data, error } = await supabase.functions.invoke('ai-business-insights', {
        body: {
          period,
          reportingDate: today,
          metrics: {
            monthlyTargetCartons: Number(analysis.totalTarget.toFixed(2)),
            imsAchievedCartons: Number(analysis.ims.toFixed(2)),
            orderCartons: Number(analysis.order.toFixed(2)),
            achievementPercent: Number((analysis.achievement * 100).toFixed(2)),
            projectedLandingPercent: Number((analysis.landingPct * 100).toFixed(2)),
            projectedMonthEndImsCartons: Number(analysis.landing.toFixed(2)),
            activeSkuCount: analysis.skuRows.length,
            reportingTeamCount: analysis.teamRows.length,
            reportingDays: analysis.dailyRows.length
          },
          skuRisks: analysis.skuRows.filter(row => row.target > 0).slice(0, 8).map(row => ({
            sku: row.name, targetCartons: Number(row.target.toFixed(2)),
            imsCartons: Number(row.achieved.toFixed(2)),
            achievementPercent: Number((row.achievement * 100).toFixed(2))
          }))
        }
      });
      if (error) throw error;
      if (!data?.analysis) throw new Error(data?.error || 'AI response was empty.');
      setAiReport(String(data.analysis));
    } catch (error) {
      setAiError(error instanceof Error ? error.message : 'AI analysis could not be completed.');
    } finally { setAiLoading(false); }
  };

  return <div className="ai-bi-page">
    <section className="ai-bi-hero">
      <div className="ai-bi-hero-mark"><BrainCircuit size={23}/></div>
      <div className="ai-bi-hero-copy"><span>INTELLIGENT SALES MONITORING</span><h2>AI BUSINESS INTELLIGENCE</h2><p>Performance analysis · Risk detection · Achievement forecasting · Action recommendations</p></div>
      <div className="ai-bi-engine"><i/> ANALYSIS ENGINE ACTIVE</div>
    </section>
    {aiError && <section className="ai-bi-ai-error" role="alert">{aiError}</section>}{aiReport && <section className="ai-bi-ai-report"><header><BrainCircuit size={15}/> GEMINI AI MANAGEMENT INSIGHT</header><div>{aiReport}</div><small>AI-generated guidance. Verify figures against approved system reports before taking action.</small></section>}\n    <section className="ai-bi-controls">
      <label>REPORTING PERIOD<select value={period} onChange={e=>setPeriod(e.target.value as typeof period)}><option value="month">Current Month</option><option value="30days">Last 30 Days</option><option value="all">All Available Data</option></select></label>
      <div className="ai-bi-scope"><span>ACCOUNT</span><strong>{accountName} · {role.replace(/_/g,' ').toUpperCase()}</strong></div>
      <button type="button" onClick={()=>setRefreshKey(v=>v+1)}><RefreshCw size={13}/> REFRESH ANALYSIS</button>\n      <button type="button" className="ai-bi-gemini-button" onClick={runAiAnalysis} disabled={aiLoading}>{aiLoading?<RefreshCw size={13} className="ai-bi-spin"/>:<BrainCircuit size={13}/>} {aiLoading?"GENERATING AI INSIGHT":"GENERATE GEMINI AI INSIGHT"}</button>
    </section>
    <nav className="ai-bi-tabs" aria-label="AI report sections">
      {([{id:'overview',label:'OVERVIEW',icon:ChartNoAxesCombined},{id:'sku',label:'SKU INTELLIGENCE',icon:Package},{id:'team',label:'TEAM PERFORMANCE',icon:Users},{id:'daily',label:'DAILY TREND',icon:CalendarDays}] as const).map(tab=>{const Icon=tab.icon;return <button key={tab.id} className={section===tab.id?'active':''} onClick={()=>setSection(tab.id)}><Icon size={13}/>{tab.label}</button>;})}
    </nav>
    <section className="ai-bi-kpis">
      {[{label:'MONTHLY TARGET',value:money(analysis.totalTarget),icon:Target},{label:'IMS ACHIEVED',value:money(analysis.ims),icon:Activity},{label:'ACHIEVEMENT',value:pct(analysis.achievement),icon:TrendingUp},{label:'MONTH LANDING',value:pct(analysis.landingPct),icon:ChartNoAxesCombined},{label:'ORDER → IMS GAP',value:money(Math.max(0,analysis.order-analysis.ims)),icon:AlertTriangle}].map(item=>{const Icon=item.icon;return <article key={item.label}><span><Icon size={14}/>{item.label}</span><strong>{item.value}</strong><small>Carton equivalent · approved data</small></article>;})}
    </section>
    {section==='overview' && <div className="ai-bi-grid">
      <section className="ai-bi-panel"><header><div><BrainCircuit size={15}/><h3>AI INSIGHT & RECOMMENDATIONS</h3></div><span className="ai-bi-preview-tag">EXPLAINABLE ANALYSIS</span></header><div className="ai-bi-insights">{insights.map((item,index)=><article key={index} className={'tone-'+item.tone}><span>{item.tone==='risk'?'RISK DETECTED':item.tone==='good'?'POSITIVE SIGNAL':'DATA CHECK'}</span><strong>{item.title}</strong><p>{item.detail}</p></article>)}</div></section>
      <section className="ai-bi-panel"><header><div><TrendingUp size={15}/><h3>FORECAST SUMMARY</h3></div></header><div className="ai-bi-forecast"><div><span>PROJECTED MONTH-END IMS</span><strong>{money(analysis.landing)}</strong></div><div><span>PROJECTED ACHIEVEMENT</span><strong>{pct(analysis.landingPct)}</strong></div><div><span>DAILY IMS REQUIRED</span><strong>{money(Math.max(0,(analysis.totalTarget-analysis.ims)/Math.max(1,analysis.daysInMonth-analysis.elapsedDays)))}</strong></div></div><p className="ai-bi-disclaimer">Forecast uses current month-to-date average IMS per calendar day. It is an estimate, not a guaranteed result.</p></section>
    </div>}
    {section==='sku' && <section className="ai-bi-panel"><header><div><Package size={15}/><h3>SKU PERFORMANCE & RISK</h3></div><span>{analysis.skuRows.length} ACTIVE SKU</span></header><div className="ai-bi-table-wrap"><table><thead><tr><th>SKU NAME</th><th>TARGET</th><th>IMS TILL NOW</th><th>ACHIEVEMENT</th><th>MONTH LANDING</th><th>STATUS</th></tr></thead><tbody>{analysis.skuRows.map(row=><tr key={row.code}><td><strong>{row.name}</strong><small>{row.code}</small></td><td>{money(row.target)}</td><td>{money(row.achieved)}</td><td>{pct(row.achievement)}</td><td>{pct(row.landing)}</td><td><b className={'ai-bi-status '+(row.landing>=1?'good':row.achievement>=analysis.elapsedDays/analysis.daysInMonth?'watch':'risk')}>{row.landing>=1?'ON TRACK':row.achievement>=analysis.elapsedDays/analysis.daysInMonth?'WATCH':'AT RISK'}</b></td></tr>)}</tbody></table>{!analysis.skuRows.length&&<p className="ai-bi-empty">No active SKU master records available.</p>}</div></section>}
    {section==='team' && <section className="ai-bi-panel"><header><div><Users size={15}/><h3>TEAM PERFORMANCE ANALYSIS</h3></div><span>{analysis.teamRows.length} TEAM MEMBERS</span></header><div className="ai-bi-table-wrap"><table><thead><tr><th>EMPLOYEE NAME (DESIGNATION)</th><th>EMPLOYEE ID</th><th>AREA</th><th>REGION</th><th>IMS</th><th>TARGET</th><th>ACHIEVEMENT</th></tr></thead><tbody>{analysis.teamRows.map(row=><tr key={row.id}><td><strong>{row.name}{row.designation?' ('+row.designation+')':''}</strong></td><td>{row.id}</td><td>{row.area}</td><td>{row.region}</td><td>{money(row.ims)}</td><td>{money(row.target)}</td><td><b className={'ai-bi-status '+(row.achievement>=1?'good':row.achievement>=analysis.elapsedDays/analysis.daysInMonth?'watch':'risk')}>{pct(row.achievement)}</b></td></tr>)}</tbody></table>{!analysis.teamRows.length&&<p className="ai-bi-empty">No approved team performance records found.</p>}</div></section>}
    {section==='daily' && <section className="ai-bi-panel"><header><div><CalendarDays size={15}/><h3>DAILY ORDER & IMS TREND</h3></div><span>{analysis.dailyRows.length} REPORTING DAYS</span></header><div className="ai-bi-table-wrap"><table><thead><tr><th>DATE</th><th>ORDER</th><th>IMS</th><th>GAP</th><th>IMS / ORDER</th></tr></thead><tbody>{analysis.dailyRows.map(row=><tr key={row.date}><td>{row.date}</td><td>{money(row.order)}</td><td>{money(row.ims)}</td><td>{money(Math.max(0,row.order-row.ims))}</td><td>{row.order?pct(row.ims/row.order):'—'}</td></tr>)}</tbody></table>{!analysis.dailyRows.length&&<p className="ai-bi-empty">No daily records found for this period.</p>}</div></section>}
    <footer className="ai-bi-footnote"><Lightbulb size={13}/> Insights are calculated from approved records returned by the existing account data permissions. AI-style recommendations are currently explainable rule-based analysis; connecting a secure language-model service is a separate backend step and no API key is exposed in the browser.</footer>
  </div>;
}

import { useMemo, useState } from 'react';
import { Activity, CalendarDays, ChartNoAxesCombined, ChevronDown, Download, FileSpreadsheet, FileText, LayoutDashboard, Menu, Settings, Users } from 'lucide-react';

type FormatMenu = 'download' | 'export' | null;
const nav = [
  { label: 'Dashboard', icon: LayoutDashboard },
  { label: 'Self Monitoring Sheet', icon: FileSpreadsheet },
  { label: 'Daily Sales Entry', icon: Activity },
  { label: 'Work Calendar', icon: CalendarDays },
  { label: 'Reports', icon: ChartNoAxesCombined },
  { label: 'Users & Hierarchy', icon: Users },
  { label: 'Settings', icon: Settings }
];

export default function App() {
  const [fontSize, setFontSize] = useState(8);
  const [page, setPage] = useState('Dashboard');
  const [menu, setMenu] = useState<FormatMenu>(null);
  const [level, setLevel] = useState('SO');
  const [period, setPeriod] = useState('December 2026');
  const [mobileNav, setMobileNav] = useState(false);

  const metrics = useMemo(() => [
    { title: 'Monthly Target', value: '—', tone: 'blue' },
    { title: 'Cumulative Sales', value: '—', tone: 'green' },
    { title: 'Achievement', value: '—', tone: 'amber' },
    { title: 'Required Daily Target', value: '—', tone: 'red' }
  ], []);

  return <div className="app-shell" style={{ '--app-font': `${fontSize}px` } as React.CSSProperties}>
    <header className="topbar">
      <button className="icon-button mobile-menu" aria-label="Open menu" onClick={() => setMobileNav(!mobileNav)}><Menu /></button>
      <div className="brand-mark">SM</div>
      <div className="brand-copy"><strong>Self Monitoring Sheet</strong><small>Sales Monitoring Workspace</small></div>
      <div className="top-spacer" />
      <span className="user-label">Workspace</span>
    </header>
    <div className="workspace">
      <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
        <div className="nav-caption">WORKSPACE</div>
        {nav.map(item => <button key={item.label} className={`nav-item ${page === item.label ? 'active' : ''}`} onClick={() => { setPage(item.label); setMobileNav(false); }}><item.icon size={15}/><span>{item.label}</span></button>)}
        <div className="sidebar-foot">Compact interface · v0.1.0</div>
      </aside>
      <main className="main-content">
        <div className="page-heading"><div><div className="eyebrow">SELF MONITORING WORKSPACE</div><h1>{page}</h1><p>Monitor targets, sales performance and working days.</p></div>
          <div className="actions">
            <div className="menu-wrap"><button className="action-button download" onClick={() => setMenu(menu === 'download' ? null : 'download')}><Download size={12}/> Download <ChevronDown size={11}/></button>
              {menu === 'download' && <div className="dropdown"><button onClick={() => setMenu(null)}><FileSpreadsheet size={13}/> Excel File</button><button onClick={() => setMenu(null)}><FileText size={13}/> PDF File</button></div>}
            </div>
            <div className="menu-wrap"><button className="action-button export" onClick={() => setMenu(menu === 'export' ? null : 'export')}><FileSpreadsheet size={12}/> Export <ChevronDown size={11}/></button>
              {menu === 'export' && <div className="dropdown"><button onClick={() => setMenu(null)}><FileSpreadsheet size={13}/> Download Excel File</button></div>}
            </div>
          </div>
        </div>
        <section className="filters panel">
          <label>View Level<select value={level} onChange={e => setLevel(e.target.value)}>{['SO','ASM Area','Region','Zone','National'].map(x => <option key={x}>{x}</option>)}</select></label>
          <label>Reporting Period<select value={period} onChange={e => setPeriod(e.target.value)}><option>December 2026</option><option>January 2027</option></select></label>
          <label>Search / Select<input placeholder={`Select ${level}`} /></label>
          <button className="show-button">Show Report</button>
        </section>
        <section className="metric-grid">{metrics.map(m => <article className={`metric-card ${m.tone}`} key={m.title}><span>{m.title}</span><strong>{m.value}</strong></article>)}</section>
        <section className="panel report-panel">
          <div className="panel-title"><div><strong>Performance Overview</strong><small>Report preview · Live data connection pending</small></div><span className="status-pill">DEMO / NO DATA</span></div>
          <div className="table-scroll"><table><thead><tr><th>SL</th><th>LOCATION / NAME</th><th>ROLE</th><th>TARGET</th><th>SALES</th><th>ACH %</th><th>RDT</th></tr></thead><tbody><tr><td colSpan={7} className="empty">No live records connected yet. Database and verified Excel calculations are the next implementation stage.</td></tr></tbody></table></div>
        </section>
        <footer>Self Monitoring Sheet · Compact view · Font size {fontSize}</footer>
      </main>
    </div>
    <div className="settings-float"><label>Font size <strong>{fontSize}</strong></label><input aria-label="Font size" type="range" min="4" max="36" value={fontSize} onChange={e => setFontSize(Number(e.target.value))}/><button onClick={() => setFontSize(8)}>Reset 8</button></div>
  </div>;
}
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import WorkCalendar from './WorkCalendar';
import TargetAchievement from './TargetAchievement';
import TeamManagement from './TeamManagement';
import Reports from './Reports';
import SettingsPage from './Settings';
import SKUStock from './SKUStock';
import DailySalesReport from './DailySalesReport';
import AuditTrail from './AuditTrail';
import { supabase, employeeLoginEmail, isPhoneIdentifier, normalizeBangladeshPhone } from './lib/supabase';
import {
  Activity, BarChart3, CalendarDays, ChevronDown, ClipboardList, ShieldCheck,
  Home, LogOut, MoreVertical, Package, Settings,
  Target, UserRound, Users, TrendingUp, Trophy
} from 'lucide-react';
type PageName =
  | 'My Profile' | 'Dashboard' | 'Daily Sales Report' | 'Work Calendar'
  | 'Target & Achievement' | 'SKU & Stock' | 'Team Management' | 'Reports' | 'Audit Trail' | 'Settings';

const menuItems: { label: PageName | 'Logout'; icon: typeof Home }[] = [
  { label: 'My Profile', icon: UserRound },
  { label: 'Dashboard', icon: Home },
  { label: 'Daily Sales Report', icon: ClipboardList },
  { label: 'Work Calendar', icon: CalendarDays },
  { label: 'Target & Achievement', icon: Target },
  { label: 'SKU & Stock', icon: Package },
  { label: 'Team Management', icon: Users },
  { label: 'Reports', icon: BarChart3 },
  { label: 'Audit Trail', icon: ShieldCheck },
  { label: 'Settings', icon: Settings },
  { label: 'Logout', icon: LogOut }
];

const kpis = [
  { label: 'TARGET', value: '9,300,000', tone: 'blue' },
  { label: 'SALES', value: '4,250,000', tone: 'green' },
  { label: 'BALANCE', value: '5,050,000', tone: 'slate' },
  { label: 'ACH %', value: '45.7%', tone: 'violet' },
  { label: 'ADT', value: '344,444', tone: 'blue' },
  { label: 'ADS', value: '236,111', tone: 'green' },
  { label: 'RDT', value: '561,111', tone: 'slate' },
  { label: 'LANDING', value: '6,375,000', tone: 'violet' }
];

const dailySales = [
  { day: 1, amount: 12500 }, { day: 2, amount: 14800 }, { day: 3, amount: 9600 },
  { day: 4, amount: 11200 }, { day: 5, amount: 17600 }, { day: 6, amount: 13400 },
  { day: 7, amount: 10800 }, { day: 8, amount: 19200 }, { day: 9, amount: 15300 },
  { day: 10, amount: 22800 }, { day: 11, amount: 14200 }, { day: 12, amount: 16800 },
  { day: 13, amount: 11900 }, { day: 14, amount: 15700 }, { day: 15, amount: 13200 },
  { day: 16, amount: 18100 }, { day: 17, amount: 14500 }, { day: 18, amount: 10500 },
  { day: 19, amount: 16400 }, { day: 20, amount: 13800 }, { day: 21, amount: 12100 },
  { day: 22, amount: 17300 }, { day: 23, amount: 14900 }, { day: 24, amount: 19600 },
  { day: 25, amount: 12800 }, { day: 26, amount: 15800 }, { day: 27, amount: 11000 }
];

const topSku = [
  ['Noodles 30gm', '1,250'], ['Chanachur 150gm', '980'], ['Biscuit 200gm', '850'],
  ['Cake 100gm', '720'], ['Chips 20gm', '680']
];
const bottomSku = [
  ['Juice 250ml', '0'], ['Cake 100gm', '12'], ['Chips 20gm', '25'],
  ['Biscuit 50gm', '30'], ['Drink 200ml', '45']
];

function getReadableTextColor(hex: string) {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#ffffff';
  const channels = [0, 2, 4].map(index => parseInt(clean.slice(index, index + 2), 16) / 255);
  const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  const whiteContrast = 1.05 / (luminance + 0.05);
  const blackContrast = (luminance + 0.05) / 0.05;
  return whiteContrast >= blackContrast ? '#ffffff' : '#17212b';
}

function readUsage(date: string) {
  try {
    const saved = JSON.parse(localStorage.getItem('sms-active-usage') || '{}');
    return saved[date] || 0;
  } catch { return 0; }
}
function formatDuration(seconds: number) {
  const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
  const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return h + ':' + m + ':' + s;
}
function formatTime(date: Date) {
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
}


function LoginScreen({ onLogin }: { onLogin: (identifier: string, password: string) => Promise<void> }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setBusy(true);
    try { await onLogin(identifier, password); }
    catch (err) { setError(err instanceof Error ? err.message : 'Login failed. Check your credentials.'); }
    finally { setBusy(false); }
  };
  return <main className="login-screen"><form className="login-card" onSubmit={submit}>
    <div className="login-mark"><TrendingUp size={25}/></div>
    <h1>Self Monitoring Sheet</h1><p>Secure Account Login</p>
    <label htmlFor="login-identifier">Employee ID / Mobile Number</label>
    <input id="login-identifier" autoComplete="username" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="Enter Employee ID or Mobile Number" required />
    <label htmlFor="login-password">Password</label>
    <input id="login-password" autoComplete="current-password" type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter Password" required />
    <label className="show-password"><input type="checkbox" checked={showPassword} onChange={e => setShowPassword(e.target.checked)}/> Show password</label>
    {error && <div className="login-error" role="alert">{error}</div>}
    {!supabase && <div className="login-error" role="status">Authentication is not configured. Add the Supabase project URL and anonymous key.</div>}
    <button className="login-submit" type="submit" disabled={busy || !supabase}>{busy ? 'Signing in…' : 'Login'}</button>
    <small>Use your registered Employee ID or Mobile Number.</small>
  </form></main>;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [accountName, setAccountName] = useState('');
  const [accountRole, setAccountRole] = useState('');
  const login = async (identifier: string, password: string) => {
    if (!supabase) throw new Error('Authentication is not configured.');
    const value = identifier.trim();
    const credentials = isPhoneIdentifier(value)
      ? { phone: normalizeBangladeshPhone(value), password }
      : { email: employeeLoginEmail(value), password };
    const { data, error } = await supabase.auth.signInWithPassword(credentials);
    if (error || !data.user) throw new Error('Invalid Employee ID/Mobile Number or Password.');
    const [{ data: profile, error: profileError }, { data: assignment, error: assignmentError }] = await Promise.all([
      supabase.from('user_profiles').select('display_name,is_active').eq('user_id', data.user.id).maybeSingle(),
      supabase.from('user_scope_assignments').select('role').eq('user_id', data.user.id).eq('is_active', true).eq('is_primary', true).maybeSingle()
    ]);
    if (profileError || assignmentError || !profile || !profile.is_active || !assignment) {
      await supabase.auth.signOut();
      throw new Error('Account inactive or primary role missing. Contact the administrator.');
    }
    setAccountName(profile.display_name); setAccountRole(assignment.role); setAuthenticated(true);
  };
  useEffect(() => {
    const client = supabase;
    if (!client) { setAuthReady(true); return; }
    let alive = true;
    client.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      const user = data.session?.user;
      if (user) {
        const [{ data: profile }, { data: assignment }] = await Promise.all([
          client.from('user_profiles').select('display_name,is_active').eq('user_id', user.id).maybeSingle(),
          client.from('user_scope_assignments').select('role').eq('user_id', user.id).eq('is_active', true).eq('is_primary', true).maybeSingle()
        ]);
        if (profile?.is_active && assignment) { setAccountName(profile.display_name); setAccountRole(assignment.role); setAuthenticated(true); }
        else await client.auth.signOut();
      }
      setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      if (!session) { setAuthenticated(false); setAccountName(''); setAccountRole(''); }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);
  const logout = async () => { if (supabase) await supabase.auth.signOut(); setAuthenticated(false); };
  if (!authReady) return <main className="login-screen"><div className="login-card">Loading secure session…</div></main>;
  if (!authenticated) return <LoginScreen onLogin={login} />;

  const [page, setPage] = useState<PageName>('Dashboard');
  const [menuOpen, setMenuOpen] = useState(false);
  const [fontSize, setFontSize] = useState(() => Number(localStorage.getItem('sms-font-size') || 8));
  const [theme, setTheme] = useState(() => localStorage.getItem('sms-theme') || 'ocean');
  const [customColor, setCustomColor] = useState(() => localStorage.getItem('sms-custom-color') || '#1769aa');
  const [now, setNow] = useState(() => new Date());
  const [usage, setUsage] = useState(() => readUsage(new Date().toLocaleDateString('en-CA')));
  const [period, setPeriod] = useState('Dec 2026');

  useEffect(() => {
    const tick = () => {
      const current = new Date();
      const dateKey = current.toLocaleDateString('en-CA');
      setNow(current);
      if (document.visibilityState === 'visible') {
        const next = readUsage(dateKey) + 1;
        try {
          const saved = JSON.parse(localStorage.getItem('sms-active-usage') || '{}');
          saved[dateKey] = next;
          localStorage.setItem('sms-active-usage', JSON.stringify(saved));
        } catch { /* storage may be unavailable */ }
        setUsage(next);
      } else {
        setUsage(readUsage(dateKey));
      }
    };
    const timer = window.setInterval(tick, 1000);
    const onVisibility = () => { setUsage(readUsage(new Date().toLocaleDateString('en-CA'))); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('sms-font-size', String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    localStorage.setItem('sms-theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('sms-custom-color', customColor);
  }, [customColor]);

  const chartMax = useMemo(() => Math.max(...dailySales.map(d => d.amount), 25000), []);
  const isDashboard = page === 'Dashboard';

  return (
    <div className="app-shell" data-theme={theme} style={{ '--app-font': fontSize + 'px', '--accent-color': theme === 'custom' ? customColor : undefined, '--accent-contrast': getReadableTextColor(theme === 'custom' ? customColor : theme === 'rainbow' ? '#7952c7' : ({ ruby:'#d83b4b', emerald:'#159568', sunshine:'#d69b12', violet:'#7952c7', sunset:'#e87532', rose:'#d94f91', teal:'#078b91', midnight:'#344b70' } as Record<string,string>)[theme] || '#1769aa') } as React.CSSProperties}>
      <header className="dashboard-header">
        <div className="header-brand">
          <div className="brand-symbol"><TrendingUp size={22} strokeWidth={2.4} /></div>
          <div className="brand-copy"><h1>{page}</h1><span>{accountName} · {accountRole.replace(/_/g, " ")}</span></div>
        </div>
        <div className="header-right">
          <div className="time-block">
            <span className="time-label">TODAY TIME</span>
            <strong>{formatTime(now)}</strong>
            <span className="usage-label">TODAY USAGE <b>{formatDuration(usage)}</b></span>
          </div>
          <div className="menu-anchor">
            <button className="menu-trigger" aria-label="Open main menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}><MoreVertical size={19}/></button>
            {menuOpen && <><button className="menu-dismiss" aria-label="Close menu" onClick={() => setMenuOpen(false)} /><div className="main-dropdown">
              <div className="dropdown-heading">MENU</div>
              {menuItems.filter(item => item.label !== 'Audit Trail' || accountRole.toLowerCase().includes('admin')).map(item => {
                const Icon = item.icon;
                return <button key={item.label} className={item.label === 'Logout' ? 'logout-item' : ''} onClick={() => {
                  setMenuOpen(false);
                  if (item.label === 'Logout') { void logout(); } else setPage(item.label);
                }}><Icon size={14}/><span>{item.label}</span></button>;
              })}
            </div></>}
          </div>
        </div>
      </header>

      {page === 'Audit Trail' ? (accountRole.toLowerCase().includes('admin') ? <AuditTrail /> : <main className="dashboard-content"><section className="empty-state">Administrator access is required to view Audit Trail.</section></main>) : isDashboard ? <main className="dashboard-content">
        <section className="overview-section">
          <div className="section-heading">
            <div className="section-title"><CalendarDays size={16}/><h2>Monthly Overview</h2></div>
            <label className="period-select"><select value={period} onChange={e => setPeriod(e.target.value)}><option>Dec 2026</option><option>Jan 2027</option></select><ChevronDown size={13}/></label>
          </div>
          <div className="kpi-grid">
            {kpis.map(item => <article className={'kpi-card ' + item.tone} key={item.label}>
              <span>{item.label}</span><strong>{item.value}</strong>
            </article>)}
          </div>
        </section>

        <section className="performance-section">
          <div className="section-heading performance-heading">
            <div className="section-title"><Activity size={17}/><h2>Daily Performance</h2></div>
            <span className="chart-period">1 – 31 Dec</span>
          </div>
          <div className="chart-subtitle">Daily Sales (BDT) <span>· 27 Working Days</span></div>
          <div className="chart-area">
            <div className="y-axis"><span>25k</span><span>20k</span><span>15k</span><span>10k</span><span>5k</span><span>0</span></div>
            <div className="chart-scroll"><div className="bar-chart">
              {dailySales.map(d => <div className="bar-column" key={d.day}>
                <span className="bar-value">{d.amount.toLocaleString('en-US')}</span>
                <div className="bar-track"><div className="sales-bar" style={{ height: (d.amount / chartMax * 100) + '%' }} /></div>
                <span className="bar-day">{d.day}</span>
              </div>)}
            </div></div>
          </div>
        </section>

        <section className="sku-grid">
          <article className="sku-panel top-sku">
            <div className="sku-heading"><div><Trophy size={15}/><h2>TOP 10 SKU</h2></div><button onClick={() => setPage('Reports')}>View All <span>→</span></button></div>
            {topSku.map(([name, qty], i) => <div className="sku-row" key={name}><span className="sku-rank">{i + 1}</span><span className="sku-name">{name}</span><strong>{qty} Ctn</strong></div>)}
          </article>
          <article className="sku-panel bottom-sku">
            <div className="sku-heading"><div><Trophy size={15}/><h2>BOTTOM 10 SKU</h2></div><button onClick={() => setPage('Reports')}>View All <span>→</span></button></div>
            {bottomSku.map(([name, qty], i) => <div className="sku-row" key={name}><span className="sku-rank">{i + 1}</span><span className="sku-name">{name}</span><strong>{qty} Ctn</strong></div>)}
          </article>
        </section>
        <footer className="dashboard-footer"><span>Self Monitoring Sheet</span><span>Dashboard Overview</span></footer>
        <p className="demo-note">Illustrative preview data · Connect the approved data source before operational use.</p>
      </main> : <main className="secondary-page">
        {page === 'Daily Sales Report' ? <DailySalesReport /> : page === 'SKU & Stock' ? <SKUStock /> : page === 'Work Calendar' ? <WorkCalendar /> : page === 'Target & Achievement' ? <TargetAchievement /> : page === 'Team Management' ? <TeamManagement /> : page === 'Reports' ? <Reports /> : page === 'Settings' ? <SettingsPage fontSize={fontSize} onFontSizeChange={setFontSize} theme={theme} onThemeChange={setTheme} customColor={customColor} onCustomColorChange={setCustomColor} /> : <section className="coming-panel"><h2>{page}</h2><p>This section will be implemented in its development step.</p><button onClick={() => setPage('Dashboard')}>Back to Dashboard</button></section>}
      </main>}
    </div>
  );
}

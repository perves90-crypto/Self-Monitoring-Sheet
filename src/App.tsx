import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import WorkCalendar from './WorkCalendar';
import TargetAchievement from './TargetAchievement';
import TeamManagement from './TeamManagement';
import Reports from './Reports';
import SettingsPage from './Settings';
import SKUStock from './SKUStock';
import CentralSkuSync from './CentralSkuSync';
import TradePromotion from './TradePromotion';
import CentralDailySalesReport from './CentralDailySalesReport';
import AuditTrail from './AuditTrail';
import SupplyChainManagement from './SupplyChainManagement';
import DistributionSetup from './DistributionSetup';
import './distribution-setup.css';
import SelfMonitoringAnalysis from './SelfMonitoringAnalysis';
import AIBusinessIntelligence from './AIBusinessIntelligence';
import ExportScopeFilters from './ExportScopeFilters';
import { emptyExportScope, filterExportRows, type ExportScopeSelection } from './domain/exportScope';
import { useDisplayUnit, convertCartons, unitLabel } from './domain/displayUnit';
import { buildLocalDashboardSnapshot, readLocalOrderImsEntries } from './domain/dashboardLocal';
import type { LocalOrderImsEntry } from './domain/dashboardLocal';
import { getCentralSkuMaster } from './domain/skuMaster';
import { buildMonthlyTargetPerformance, readMonthlyTargets, readWorkCalendarStatuses } from './domain/monthlyTargets';
import { buildSelfMonitoringStatusSnapshot } from './domain/selfMonitoringStatus';
import { supabase, isPhoneIdentifier, normalizeBangladeshPhone } from './lib/supabase';
import {
  Activity, BarChart3, BrainCircuit, CalendarDays, ChevronDown, ClipboardList, FileText, ShieldCheck, Filter,
  Home, LogOut, MoreVertical, Package, Settings,
  Target, UserRound, Users, Trophy
} from 'lucide-react';
type PageName =
  | 'My Profile' | 'Dashboard' | 'Daily Sales Report' | 'Work Calendar' | 'Supply Chain Management' | 'Distribution Setup'
  | 'Target & Achievement' | 'Self Monitoring Analysis' | 'AI Business Intelligence' | 'SKU & Stock' | 'Lifting Entry' | 'Team Management' | 'Reports' | 'Audit Trail' | 'Panel Access' | 'Settings';


const routablePages: PageName[] = ['My Profile','Dashboard','Daily Sales Report','Work Calendar','Supply Chain Management','Distribution Setup','Target & Achievement','Self Monitoring Analysis','AI Business Intelligence','SKU & Stock','Lifting Entry','Team Management','Reports','Audit Trail','Panel Access','Settings'];
function readPageFromHash(): PageName {
  if (typeof window === 'undefined') return 'Dashboard';
  const slug = decodeURIComponent(window.location.hash.replace(/^#/, '')).toLowerCase();
  return routablePages.find(name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-') === slug) || 'Dashboard';
}

type MenuChild = { label: string; page: PageName; color: string; roles?: string[] };
type MenuSection = { label: string; icon: typeof Home; color: string; children: MenuChild[] };
const menuSections: MenuSection[] = [
  {label:"Dashboard",icon:Home,color:"#0878F9",children:[{label:"Main Dashboard",page:"Dashboard",color:"#770909"},{label:"Sales Overview",page:"Dashboard",color:"#0C7E2D"},{label:"Target vs Achievement",page:"Dashboard",color:"#540F85"},{label:"Area Performance",page:"Dashboard",color:"#93820B"},{label:"Team Performance",page:"Dashboard",color:"#0B6375"}]},
  {label:"Daily Sales Management",icon:ClipboardList,color:"#E04B35",children:[{label:"Daily Sales Entry",page:"Daily Sales Report",color:"#7C0E49"},{label:"Order Entry",page:"Daily Sales Report",color:"#2A8A0A"},{label:"IMS Entry",page:"Daily Sales Report",color:"#130D91"},{label:"Sales History",page:"Daily Sales Report",color:"#732F0D"},{label:"Pending Sales Entries",page:"Daily Sales Report",color:"#0A8054"}]},
  {label:"Self Monitoring Analysis",icon:BarChart3,color:"#059669",children:[{label:"SKU Status Overview",page:"Self Monitoring Analysis",color:"#7D0D87"},{label:"Red SKU Analysis",page:"Self Monitoring Analysis",color:"#748E10"},{label:"Orange SKU Analysis",page:"Self Monitoring Analysis",color:"#094077"},{label:"Green SKU Analysis",page:"Self Monitoring Analysis",color:"#7E0C23"},{label:"Category Analysis",page:"Self Monitoring Analysis",color:"#0F8519"},{label:"Sub Category Analysis",page:"Self Monitoring Analysis",color:"#3E0B93"}]},
  {label:"AI Business Intelligence",icon:BrainCircuit,color:"#9333EA",children:[{label:"AI Overview",page:"AI Business Intelligence",color:"#75520B"},{label:"AI Daily Performance Analysis",page:"AI Business Intelligence",color:"#0E7C78"},{label:"AI SKU Intelligence",page:"AI Business Intelligence",color:"#8A0A69"},{label:"AI Team Performance",page:"AI Business Intelligence",color:"#49910D"},{label:"AI Area Performance",page:"AI Business Intelligence",color:"#0D1D73"},{label:"AI Distributor Analysis",page:"AI Business Intelligence",color:"#80190A"},{label:"AI Achievement Forecast",page:"AI Business Intelligence",color:"#0D8740"},{label:"AI Risk Detection",page:"AI Business Intelligence",color:"#6A108E"},{label:"AI Action Recommendations",page:"AI Business Intelligence",color:"#767709"}]},
  {label:"Target & Achievement",icon:Target,color:"#CA8A04",children:[{label:"Monthly Target",page:"Target & Achievement",color:"#0C5C7E"},{label:"Target vs Achievement",page:"Target & Achievement",color:"#850F40"},{label:"Daily Required Achievement",page:"Target & Achievement",color:"#1C930B"},{label:"Monthly Landing",page:"Target & Achievement",color:"#1D0B75"},{label:"Area-wise Achievement",page:"Target & Achievement",color:"#7C410E"},{label:"SO-wise Achievement",page:"Target & Achievement",color:"#0A8A6A"}]},
  {label:"Reports",icon:FileText,color:"#0284C7",children:[{label:"Daily Sales Report",page:"Reports",color:"#910D8B"},{label:"Order Report",page:"Reports",color:"#50730D"},{label:"IMS Report",page:"Reports",color:"#0A3680"},{label:"SKU-wise Report",page:"Reports",color:"#870D16"},{label:"SO-wise Report",page:"Reports",color:"#108E2B"},{label:"Area-wise Report",page:"Reports",color:"#400977"},{label:"Distributor-wise Report",page:"Reports",color:"#7E670C"},{label:"Monthly Report",page:"Reports",color:"#0F7B85"},{label:"Custom Report",page:"Reports",color:"#930B5F"}]},
  {label:"Distributor Management",icon:Package,color:"#0D9488",children:[{label:"Distributor Point List",page:"SKU & Stock",color:"#2E750B"},{label:"Distributor Information",page:"SKU & Stock",color:"#0E127C"},{label:"Distributor Performance",page:"SKU & Stock",color:"#8A2B0A"},{label:"Distributor-wise Sales",page:"SKU & Stock",color:"#0D9155"},{label:"Distributor Stock",page:"SKU & Stock",color:"#620D73"},{label:"Stock Movement",page:"SKU & Stock",color:"#71800A"},{label:"Market Return",page:"SKU & Stock",color:"#0D5387"}]},
  {label:"Trade Promotion Management",icon:Trophy,color:"#DB2777",children:[{label:"Promotion List",page:"Lifting Entry",color:"#8E1034"},{label:"Promotion Configuration",page:"Lifting Entry",color:"#09770A"},{label:"DB Point Promotion Activation",page:"Lifting Entry",color:"#2E0C7E"},{label:"Active Promotions",page:"Lifting Entry",color:"#85550F"},{label:"Promotion Stock",page:"Lifting Entry",color:"#0B9383"},{label:"Promotion Performance",page:"Lifting Entry",color:"#750B62"}]},
  {label:"Approval Management",icon:ShieldCheck,color:"#4F46E5",children:[{label:"SO Submission",page:"Daily Sales Report",color:"#497C0E"},{label:"ASM Approval",page:"Daily Sales Report",color:"#0A298A"},{label:"RSM Approval",page:"Daily Sales Report",color:"#91140D"},{label:"Returned Entries",page:"Daily Sales Report",color:"#0D7330"},{label:"Approved Entries",page:"Daily Sales Report",color:"#550A80"},{label:"Cancelled Entries",page:"Daily Sales Report",color:"#877E0D"}]},
  {label:"Supply Chain Management",icon:Package,color:"#0F766E",children:[
    {label:"Demand Entry",page:"Supply Chain Management",color:"#0B8F75",roles:['primary','distributor']},
    {label:"My Demand Register",page:"Supply Chain Management",color:"#1672A8",roles:['primary','distributor']},
    {label:"Demand Status & Tracking",page:"Supply Chain Management",color:"#5B55B8",roles:['primary','distributor']},
    {label:"Returned Demands",page:"Supply Chain Management",color:"#C26B19",roles:['primary','distributor']},
    {label:"Demand Inbox",page:"Supply Chain Management",color:"#0B8F75",roles:['asm','rsm']},
    {label:"Demand Review",page:"Supply Chain Management",color:"#1672A8",roles:['asm','rsm']},
    {label:"Returned to My Role",page:"Supply Chain Management",color:"#C26B19",roles:['asm','rsm']},
    {label:"Forwarded Demands",page:"Supply Chain Management",color:"#5B55B8",roles:['asm','rsm']},
    {label:"Approval History",page:"Supply Chain Management",color:"#64748B",roles:['asm','rsm']},
    {label:"Admin Demand Review",page:"Supply Chain Management",color:"#0B8F75",roles:['admin_department']},
    {label:"Demand Routing",page:"Supply Chain Management",color:"#1672A8",roles:['admin_department']},
    {label:"Admin Audit History",page:"Supply Chain Management",color:"#64748B",roles:['admin_department']},
    {label:"Master Data Import",page:"Supply Chain Management",color:"#0D9488",roles:['admin_department']},
    {label:"Order Review Queue",page:"Supply Chain Management",color:"#0B8F75",roles:['order_management']},
    {label:"Order Validation",page:"Supply Chain Management",color:"#1672A8",roles:['order_management']},
    {label:"Returned Orders",page:"Supply Chain Management",color:"#C26B19",roles:['order_management']},
    {label:"Forwarded to Finance",page:"Supply Chain Management",color:"#5B55B8",roles:['order_management']},
    {label:"Bank Deposit Verification",page:"Supply Chain Management",color:"#0B8F75",roles:['finance']},
    {label:"Payment Exceptions",page:"Supply Chain Management",color:"#C26B19",roles:['finance']},
    {label:"Finance Approved Demands",page:"Supply Chain Management",color:"#1672A8",roles:['finance']},
    {label:"Finance History",page:"Supply Chain Management",color:"#64748B",roles:['finance']},
    {label:"Approved Demand Queue",page:"Supply Chain Management",color:"#0B8F75",roles:['distribution_manager']},
    {label:"Depot Allocation",page:"Supply Chain Management",color:"#1672A8",roles:['distribution_manager']},
    {label:"Delivery Pending",page:"Supply Chain Management",color:"#C26B19",roles:['distribution_manager','depot']},
    {label:"Dispatch Tracking",page:"Supply Chain Management",color:"#5B55B8",roles:['distribution_manager']},
    {label:"Batch-wise Stock",page:"Supply Chain Management",color:"#1672A8",roles:['depot']},
    {label:"Demand Fulfillment",page:"Supply Chain Management",color:"#0B8F75",roles:['depot']},
    {label:"Depot Challan History",page:"Supply Chain Management",color:"#64748B",roles:['depot']}
  ]},
  {label:"Team Management",icon:Users,color:"#16A34A",children:[{label:"Employee List",page:"Team Management",color:"#10738E"},{label:"Sales Officer Management",page:"Team Management",color:"#77093F"},{label:"ASM Management",page:"Team Management",color:"#237E0C"},{label:"RSM Management",page:"Team Management",color:"#1A0F85"},{label:"User Roles & Permissions",page:"Team Management",color:"#933F0B"},{label:"Area Assignment",page:"Team Management",color:"#0B7552"}]},
  {label:"Settings",icon:Settings,color:"#64748B",children:[{label:"My Profile",page:"Settings",color:"#780E7C"},{label:"Account Security",page:"Settings",color:"#698A0A"},{label:"Team",page:"Settings",color:"#0D4891"},{label:"Common Password Set",page:"Settings",color:"#730D1D"},{label:"Display Settings",page:"Settings",color:"#0A801A"},{label:"Theme Settings",page:"Settings",color:"#410D87"},{label:"Manual Color",page:"Settings",color:"#8E6B10"}]},
  {label:"Admin & System Control",icon:ShieldCheck,color:"#334155",children:[{label:"User Access Control",page:"Panel Access",color:"#7E0C5C"},{label:"Distribution Setup",page:"Distribution Setup",color:"#0B9488"},{label:"Audit Logs",page:"Audit Trail",color:"#3F850F"},{label:"Data Rollback & Restore",page:"Settings",color:"#0B1B93"},{label:"System Configuration",page:"Settings",color:"#751E0B"},{label:"Data Management",page:"Settings",color:"#0E7C41"}]}
];

type MenuCategory = 'Primary' | 'Secondary' | 'Distributor' | 'Admin Department' | 'Human Resource Department' | 'Factory' | 'Production' | 'Audit Team' | 'Supply Chain';
const menuCategories: MenuCategory[] = ['Primary','Secondary','Distributor','Admin Department','Human Resource Department','Factory','Production','Audit Team','Supply Chain'];
const categorySectionMap: Record<MenuCategory, string[]> = {
  Primary: ['Supply Chain Management'],
  Secondary: menuSections.map(section => section.label),
  Distributor: ['Supply Chain Management'],
  'Admin Department': ['Admin & System Control', 'Supply Chain Management'],
  'Human Resource Department': ['Team Management'],
  Factory: ['Supply Chain Management'],
  Production: ['Supply Chain Management'],
  'Audit Team': ['Reports', 'Admin & System Control'],
  'Supply Chain': ['Supply Chain Management']
};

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


function LoginScreen({ onLogin, recoveryMode, onPasswordUpdate }: { onLogin: (identifier: string, password: string) => Promise<void>; recoveryMode: boolean; onPasswordUpdate: (password: string) => Promise<void> }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [showRecovery, setShowRecovery] = useState(false);
  const updatePassword = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setRecoveryMessage('');
    if (newPassword.length < 8) { setRecoveryMessage('Use at least 8 characters for the new password.'); return; }
    if (newPassword !== confirmPassword) { setRecoveryMessage('Passwords do not match.'); return; }
    setRecoveryBusy(true);
    try { await onPasswordUpdate(newPassword); setRecoveryMessage('Password updated successfully. You can now log in.'); }
    catch (err) { setRecoveryMessage(err instanceof Error ? err.message : 'Could not update password.'); }
    finally { setRecoveryBusy(false); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setBusy(true);
    try { await onLogin(identifier, password); }
    catch (err) { setError(err instanceof Error ? err.message : 'Login failed. Check your credentials.'); }
    finally { setBusy(false); }
  };
  if (recoveryMode) return <main className="login-screen"><form className="login-card" onSubmit={updatePassword}>
    <div className="login-mark"><svg className="sms-brand-art" viewBox="0 0 64 64" role="img" aria-label="Self Monitoring System logo"><circle cx="32" cy="32" r="25" fill="#ed1c24"/><path d="M8 34a25 25 0 0 1 44-16M5 39a29 29 0 0 0 52 7" fill="none" stroke="#159447" strokeWidth="7" strokeLinecap="round"/><path d="M14 43l13-12 9 6 16-20" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/><path d="M41 17h11v11" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/></svg></div><h1>Set New Password</h1><p>Choose a secure password for your account.</p>
    <label htmlFor="new-password">New Password</label><input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} minLength={8} required placeholder="At least 8 characters"/>
    <label htmlFor="confirm-password">Confirm Password</label><input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} required placeholder="Re-enter new password"/>
    {recoveryMessage && <div className="login-error" role="status">{recoveryMessage}</div>}
    <button className="login-submit" type="submit" disabled={recoveryBusy}>{recoveryBusy ? 'Updating…' : 'Update Password'}</button>
  </form></main>;
  if (showRecovery) return <main className="login-screen"><form className="login-card" onSubmit={submit}>
    <div className="login-mark"><svg className="sms-brand-art" viewBox="0 0 64 64" role="img" aria-label="Self Monitoring System logo"><circle cx="32" cy="32" r="25" fill="#ed1c24"/><path d="M8 34a25 25 0 0 1 44-16M5 39a29 29 0 0 0 52 7" fill="none" stroke="#159447" strokeWidth="7" strokeLinecap="round"/><path d="M14 43l13-12 9 6 16-20" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/><path d="M41 17h11v11" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/></svg></div><h1>Forgot Password?</h1><p>Enter your Employee ID and the Admin-provided Common Password to regain access. You may set a personal password later in Settings.</p>
    <label htmlFor="recovery-identifier">Employee ID</label><input id="recovery-identifier" autoComplete="username" value={identifier} onChange={e=>setIdentifier(e.target.value)} required placeholder="Enter Employee ID"/>
    <label htmlFor="recovery-password">Common Password</label><input id="recovery-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required placeholder="Enter Common Password"/>
    <label className="show-password"><input type="checkbox" checked={showPassword} onChange={e=>setShowPassword(e.target.checked)}/> Show password</label>
    {error && <div className="login-error" role="alert">{error}</div>}
    <button className="login-submit" type="submit" disabled={busy || !supabase}>{busy ? 'Signing in…' : 'Login with Common Password'}</button>
    <button type="button" onClick={()=>{setShowRecovery(false);setError('');}}>Back to Login</button>
  </form></main>;
  return <main className="login-screen"><form className="login-card" onSubmit={submit}>
    <div className="login-mark"><svg className="sms-brand-art" viewBox="0 0 64 64" role="img" aria-label="Self Monitoring System logo"><circle cx="32" cy="32" r="25" fill="#ed1c24"/><path d="M8 34a25 25 0 0 1 44-16M5 39a29 29 0 0 0 52 7" fill="none" stroke="#159447" strokeWidth="7" strokeLinecap="round"/><path d="M14 43l13-12 9 6 16-20" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/><path d="M41 17h11v11" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
    <h1>Self Monitoring System</h1><p>Secure Account Login</p>
    <label htmlFor="login-identifier">Employee ID / Mobile Number</label>
    <input id="login-identifier" autoComplete="username" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="Enter Employee ID or Mobile Number" required />
    <label htmlFor="login-password">Password</label>
    <input id="login-password" autoComplete="current-password" type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter Password" required />
    <label className="show-password"><input type="checkbox" checked={showPassword} onChange={e => setShowPassword(e.target.checked)}/> Show password</label>
    {error && <div className="login-error" role="alert">{error}</div>}
    {!supabase && <div className="login-error" role="status">Authentication is not configured. Add the Supabase project URL and anonymous key.</div>}
    <button className="login-submit" type="submit" disabled={busy || !supabase}>{busy ? 'Signing in…' : 'Login'}</button>
    <button type="button" className="login-recovery-link" onClick={()=>{setShowRecovery(true);setError('');}}>Forgot Password?</button>
    <small>Use your registered Employee ID or Mobile Number.</small>
  </form></main>;
}

type PermissionAction = 'create'|'edit'|'delete'|'approve'|'return'|'export'|'download';
type PermissionMatrix = Record<string,Record<string,Record<PermissionAction,boolean>>>;
const permissionActions:PermissionAction[]=['create','edit','delete','approve','return','export','download'];
const roleScopes:Record<string,string>={
  sales_officer:'Own Records Only',
  asm:'Assigned Area + Subordinate SOs',
  rsm:'Assigned Region + Areas + SOs',
  zone_manager:'Assigned Zone + Regions + Areas + SOs',
  national_admin:'All Bangladesh Business Data',
  system_admin:'Technical & Access Management Only',
};
function defaultPermissionMatrix():PermissionMatrix {
  const roles=['sales_officer','asm','rsm','zone_manager','division_manager','national_admin','system_admin','mis'];
  const modules=['Dashboard','Daily Sales Report','Work Calendar','Target & Achievement','Self Monitoring Analysis','AI Business Intelligence','SKU & Stock','Lifting Entry','Team Management','Reports','Audit Trail','Settings'];
  const matrix:PermissionMatrix={};
  for(const role of roles){
    matrix[role]={};
    for(const module of modules) matrix[role][module]={create:false,edit:false,delete:false,approve:false,return:false,export:false,download:false};
  }
  const grant=(role:string,module:string,actions:PermissionAction[])=>{for(const action of actions)matrix[role][module][action]=true};
  const readWrite:PermissionAction[]=['create','edit'];
  const report:PermissionAction[]=['export','download'];
  grant('sales_officer','Daily Sales Report',[...readWrite,'delete',...report]);
  grant('sales_officer','Lifting Entry',readWrite);
  grant('sales_officer','Reports',report);
  grant('sales_officer','Self Monitoring Analysis',report);
  grant('sales_officer','AI Business Intelligence',report);
  grant('sales_officer','Settings',['edit']);
  for(const role of ['asm','rsm','zone_manager','division_manager']){
    grant(role,'Daily Sales Report',[...readWrite,'approve','return',...report]);
    grant(role,'Work Calendar',['edit']);
    grant(role,'Target & Achievement',readWrite);
    grant(role,'SKU & Stock',['edit']);
    grant(role,'Lifting Entry',readWrite);
    grant(role,'Team Management',readWrite);
    grant(role,'Reports',report);
    grant(role,'Self Monitoring Analysis',report);
    grant(role,'AI Business Intelligence',report);
    grant(role,'Settings',['edit']);
  }
  grant('national_admin','Reports',['export','download']);
  grant('national_admin','Self Monitoring Analysis',['export','download']);
  grant('mis','Reports',['export','download']);
  grant('mis','Self Monitoring Analysis',['export','download']);
  grant('system_admin','Team Management',['create','edit','delete']);
  grant('system_admin','Audit Trail',report);
  grant('system_admin','Settings',['edit']);
  return matrix;
}
function readPermissionMatrix():PermissionMatrix {
  const defaults=defaultPermissionMatrix();
  if(supabase) return defaults;
  try{
    const saved=JSON.parse(localStorage.getItem('sms-role-permissions-v1')||'{}');
    for(const role of Object.keys(defaults)){
      for(const module of Object.keys(defaults[role])){
        const savedActions=saved?.[role]?.[module];
        if(savedActions&&typeof savedActions==='object'){
          for(const action of permissionActions){
            if(typeof savedActions[action]==='boolean')defaults[role][module][action]=savedActions[action];
          }
        }
      }
    }
  }catch{/* use safe defaults */}
  return defaults;
}

export default function App() {
  const [authReady, setAuthReady] = useState(!supabase);
  const [authenticated, setAuthenticated] = useState(!supabase);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [pendingAssignment, setPendingAssignment] = useState(false);
  const [accountName, setAccountName] = useState(supabase ? '' : 'Development Preview');
  const [accountRole, setAccountRole] = useState(supabase ? '' : 'development_admin_preview');
  const [supplyChainRole, setSupplyChainRole] = useState<string | null>(supabase ? null : 'admin_department');
  const login = async (identifier: string, password: string) => {
    if (!supabase) throw new Error('Authentication is not configured.');
    const value = identifier.trim();
    let data: { user: { id: string } | null };
    if (isPhoneIdentifier(value)) {
      const { data: signInData, error } = await supabase.auth.signInWithPassword({
        phone: normalizeBangladeshPhone(value), password
      });
      if (error || !signInData.user) throw new Error('Invalid Employee ID/Mobile Number or Password.');
      data = { user: signInData.user };
    } else {
      const { data: loginData, error } = await supabase.functions.invoke('employee-login', {
        body: { employeeId: value, password }
      });
      if (error) {
        let serverMessage = '';
        const response = (error as { context?: unknown }).context;
        if (response && typeof (response as Response).clone === 'function') {
          try {
            const payload = await (response as Response).clone().json();
            if (typeof payload?.error === 'string') serverMessage = payload.error;
            else if (typeof payload?.message === 'string') serverMessage = payload.message;
          } catch { /* The response may not contain JSON. */ }
        }
        throw new Error(serverMessage || `Employee login request failed: ${error.message || 'Unknown server error'}`);
      }
      if (!loginData?.session) {
        throw new Error(loginData?.error || 'The login service responded but did not return a session. Please check the employee-login function deployment and logs.');
      }
      const { data: sessionData, error: sessionError } = await supabase.auth.setSession(loginData.session);
      if (sessionError || !sessionData.user) throw new Error('Could not establish a secure login session. Please try again.');
      data = { user: sessionData.user };
    }
    const authenticatedUser = data.user;
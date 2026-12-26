import { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import DailyFlowerBouquet from './DailyFlowerBouquet';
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
import NotificationCenter from './NotificationCenter';
import FounderDashboard from './FounderDashboard';
import IMSManagement from './IMSManagement';
import IMSDeviceRegistration from './IMSDeviceRegistration';
import IMSDeviceManagement from './IMSDeviceManagement';
import IMSObservability from './IMSObservability';
import IMSReminderPolicy from './IMSReminderPolicy';
import IMSGlobalReminderPolicy from './IMSGlobalReminderPolicy';
import IMSAlertEscalationPolicy from './IMSAlertEscalationPolicy';
import IMSDeviceAlertCenter from './IMSDeviceAlertCenter';
import IMSDeviceSecurityReview from './IMSDeviceSecurityReview';
import IMSBackupRecovery from './IMSBackupRecovery';
import ExportScopeFilters from './ExportScopeFilters';
import { emptyExportScope, filterExportRows, type ExportScopeSelection } from './domain/exportScope';
import { useDisplayUnit, convertCartons, unitLabel } from './domain/displayUnit';
import { buildLocalDashboardSnapshot } from './domain/dashboardLocal';
import type { LocalOrderImsEntry } from './domain/dashboardLocal';
import { mapCentralSkuItems, type CentralSkuRecord } from './domain/skuMaster';
import { buildMonthlyTargetPerformance } from './domain/monthlyTargets';
import { getReportingCycle } from './domain/calculations';
import { buildSelfMonitoringStatusSnapshot, buildWorkCalendarMap } from './domain/selfMonitoringStatus';
import { supabase, isPhoneIdentifier, normalizeBangladeshPhone } from './lib/supabase';
import {
  Activity, BarChart3, BrainCircuit, CalendarDays, ChevronDown, ChevronUp, ClipboardList, FileText, ShieldCheck, Filter,
  Home, LogOut, MoreVertical, Package, Settings, Phone, Heart, X, FileSpreadsheet, Printer,
  Target, UserRound, Users, Trophy, Bell, Mail, MailOpen, Inbox
} from 'lucide-react';
type PageName =
  | 'My Profile' | 'Dashboard' | 'IMS Dashboard' | 'IMS Device Registration' | 'IMS Device Management' | 'IMS Device Monitor' | 'IMS Approval Monitor' | 'IMS Voice Alert' | 'IMS Audit History' | 'IMS Reminder' | 'IMS Global Reminder Policy' | 'IMS Alert Escalation Policy' | 'IMS Device Alert Center' | 'IMS Device Security Review' | 'IMS Backup & Recovery' | 'Founder Dashboard' | 'Daily Sales Report' | 'Work Calendar' | 'Supply Chain Management' | 'Distribution Setup'
  | 'Target & Achievement' | 'Self Monitoring Analysis' | 'AI Business Intelligence' | 'Notification Center' | 'SKU & Stock' | 'Lifting Entry' | 'Team Management' | 'Reports' | 'Audit Trail' | 'Panel Access' | 'Settings';


const routablePages: PageName[] = ['My Profile','Dashboard','IMS Dashboard','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','IMS Reminder','IMS Global Reminder Policy','IMS Alert Escalation Policy','IMS Device Alert Center','IMS Device Security Review','IMS Backup & Recovery','Founder Dashboard','Daily Sales Report','Work Calendar','Supply Chain Management','Distribution Setup','Target & Achievement','Self Monitoring Analysis','AI Business Intelligence','Notification Center','SKU & Stock','Lifting Entry','Team Management','Reports','Audit Trail','Panel Access','Settings'];
function readPageFromHash(): PageName {
  if (typeof window === 'undefined') return 'Dashboard';
  const slug = decodeURIComponent(window.location.hash.replace(/^#/, '')).toLowerCase();
  return routablePages.find(name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-') === slug) || 'Dashboard';
}

type MenuChild = { label: string; page: PageName; color: string; roles?: string[] };
type MenuSection = { label: string; icon: typeof Home; color: string; children: MenuChild[] };
const menuSections: MenuSection[] = [
  {label:"Dashboard",icon:Home,color:"#0878F9",children:[{label:"Founder Dashboard",page:"Founder Dashboard",color:"#D4A84B"},{label:"Main Dashboard",page:"Dashboard",color:"#770909"},{label:"Sales Overview",page:"Dashboard",color:"#0C7E2D"},{label:"Target vs Achievement",page:"Dashboard",color:"#540F85"},{label:"Area Performance",page:"Dashboard",color:"#93820B"},{label:"Team Performance",page:"Dashboard",color:"#0B6375"}]},
  {label:"Work Calendar",icon:CalendarDays,color:"#0D9488",children:[{label:"System Work Calendar",page:"Work Calendar",color:"#0B6E8E"}]},
  {label:"Daily Sales Management",icon:ClipboardList,color:"#E04B35",children:[{label:"Daily Sales Entry",page:"Daily Sales Report",color:"#7C0E49"},{label:"Order Entry",page:"Daily Sales Report",color:"#2A8A0A"},{label:"IMS Entry",page:"Daily Sales Report",color:"#130D91"},{label:"Sales History",page:"Daily Sales Report",color:"#732F0D"},{label:"Pending Sales Entries",page:"Daily Sales Report",color:"#0A8054"}]},
  {label:"Self Monitoring Analysis",icon:BarChart3,color:"#059669",children:[{label:"SKU Status Overview",page:"Self Monitoring Analysis",color:"#7D0D87"},{label:"Red SKU Analysis",page:"Self Monitoring Analysis",color:"#748E10"},{label:"Orange SKU Analysis",page:"Self Monitoring Analysis",color:"#094077"},{label:"Green SKU Analysis",page:"Self Monitoring Analysis",color:"#7E0C23"},{label:"Category Analysis",page:"Self Monitoring Analysis",color:"#0F8519"},{label:"Sub Category Analysis",page:"Self Monitoring Analysis",color:"#3E0B93"}]},
  {label:"AI Business Intelligence",icon:BrainCircuit,color:"#9333EA",children:[{label:"AI Overview",page:"AI Business Intelligence",color:"#75520B"},{label:"AI Daily Performance Analysis",page:"AI Business Intelligence",color:"#0E7C78"},{label:"AI SKU Intelligence",page:"AI Business Intelligence",color:"#8A0A69"},{label:"AI Team Performance",page:"AI Business Intelligence",color:"#49910D"},{label:"AI Area Performance",page:"AI Business Intelligence",color:"#0D1D73"},{label:"AI Distributor Analysis",page:"AI Business Intelligence",color:"#80190A"},{label:"AI Achievement Forecast",page:"AI Business Intelligence",color:"#0D8740"},{label:"AI Risk Detection",page:"AI Business Intelligence",color:"#6A108E"},{label:"AI Action Recommendations",page:"AI Business Intelligence",color:"#767709"},{label:"AI Notifications",page:"Notification Center",color:"#C026D3"}]},
  {label:"Target & Achievement",icon:Target,color:"#CA8A04",children:[{label:"Monthly Target",page:"Target & Achievement",color:"#0C5C7E"},{label:"Target vs Achievement",page:"Target & Achievement",color:"#850F40"},{label:"Daily Required Achievement",page:"Target & Achievement",color:"#1C930B"},{label:"Monthly Landing",page:"Target & Achievement",color:"#1D0B75"},{label:"Area-wise Achievement",page:"Target & Achievement",color:"#7C410E"},{label:"SO-wise Achievement",page:"Target & Achievement",color:"#0A8A6A"}]},
  {label:"Reports",icon:FileText,color:"#0284C7",children:[{label:"Order Report (SO SKU WISE)",page:"Reports",color:"#50730D"},{label:"Daily IMS Report (SO SKU WISE)",page:"Reports",color:"#0A3680"},{label:"Area-wise Order Report (SKU WISE)",page:"Reports",color:"#870D16"},{label:"Area-wise IMS Report (SKU WISE)",page:"Reports",color:"#108E2B"},{label:"Distributor-wise Order Report (SKU WISE)",page:"Reports",color:"#400977"},{label:"Monthly Report (AREA TOTAL SKU WISE Order VS IMS)",page:"Reports",color:"#7E670C"},{label:"Monthly Report (REGION TOTAL SKU WISE)",page:"Reports",color:"#0F7B85"},{label:"Custom Report",page:"Reports",color:"#930B5F"}]},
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
    {label:"Depot Inventory Overview",page:"Supply Chain Management",color:"#0B8F75",roles:['distribution_manager','admin_department']},
    {label:"Batch-wise Stock",page:"Supply Chain Management",color:"#1672A8",roles:['depot']},
    {label:"Demand Fulfillment",page:"Supply Chain Management",color:"#0B8F75",roles:['depot']},
    {label:"Depot Challan History",page:"Supply Chain Management",color:"#64748B",roles:['depot']}
  ]},
  {label:"IMS Management",icon:Phone,color:"#0B7894",children:[{label:"Dashboard",page:"IMS Dashboard",color:"#0B7894"},{label:"Device Registration",page:"IMS Device Registration",color:"#167B59"},{label:"Device Management",page:"IMS Device Management",color:"#1D70A2"},{label:"Device Monitor",page:"IMS Device Monitor",color:"#0C8B85"},{label:"Approval Monitor",page:"IMS Approval Monitor",color:"#A46A15"},{label:"Global Reminder Policy",page:"IMS Global Reminder Policy",color:"#9A5B16"},{label:"Alert Escalation",page:"IMS Alert Escalation Policy",color:"#C04444"},{label:"Device Alert Center",page:"IMS Device Alert Center",color:"#B83232"},{label:"Device Security Review",page:"IMS Device Security Review",color:"#9B3D68"},{label:"Backup & Recovery",page:"IMS Backup & Recovery",color:"#147D64",roles:["admin","system_admin","national_admin"]},{label:"IMS Reminder",page:"IMS Reminder",color:"#B36B18"},{label:"Voice Alert",page:"IMS Voice Alert",color:"#8A4BA5"},{label:"Audit History",page:"IMS Audit History",color:"#475569"}]},
  {label:"Team Management",icon:Users,color:"#16A34A",children:[{label:"Employee List",page:"Team Management",color:"#10738E"},{label:"Sales Officer Management",page:"Team Management",color:"#77093F"},{label:"ASM Management",page:"Team Management",color:"#237E0C"},{label:"RSM Management",page:"Team Management",color:"#1A0F85"},{label:"User Roles & Permissions",page:"Team Management",color:"#933F0B"},{label:"Area Assignment",page:"Team Management",color:"#0B7552"}]},
  {label:"Settings",icon:Settings,color:"#64748B",children:[{label:"My Profile",page:"Settings",color:"#780E7C"},{label:"Account Security",page:"Settings",color:"#698A0A"},{label:"Team",page:"Settings",color:"#0D4891"},{label:"Company & Concern Setup",page:"Settings",color:"#0B6E8E"},{label:"Common Password Set",page:"Settings",color:"#730D1D"},{label:"Display Settings",page:"Settings",color:"#0A801A"},{label:"Theme Settings",page:"Settings",color:"#410D87"},{label:"Manual Color",page:"Settings",color:"#8E6B10"}]},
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


type BroadcastRankItem = { key: string; region: string; dbPoint: string; area: string; name: string; achievementPct: number; imsValue: number; phone?: string };
type BroadcastDetailRow = { skuCode: string; skuName: string; targetCartons: number; achievedCartons: number; achievementPct: number; imsValue: number };
function BroadcastRankPanel({ title, items, limit = 10, onSelect }: { title: string; items: BroadcastRankItem[]; limit?: number; onSelect: (item: BroadcastRankItem) => void }) {
  const [expanded, setExpanded] = useState(true);
  const totalValue = items.reduce((sum, item) => sum + item.imsValue, 0);
  const isSO = title.includes('SO');
  const isASM = title.includes('ASM');
  return <article className="sms-tv-rank-panel">
    <button type="button" className="sms-tv-rank-heading" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
      <span><strong>{title}</strong><small>{items.length ? `৳ ${totalValue.toLocaleString('en-BD',{maximumFractionDigits:0})}` : 'তথ্য পাওয়া যায়নি'}</small></span>
      <span className="sms-tv-rank-heading-meta">{items.length} জন <ChevronDown size={14} className={expanded ? 'is-expanded' : ''}/></span>
    </button>
    {expanded && <div className="sms-tv-rank-list">{items.slice(0, limit).map((item, index) => <div className="sms-tv-rank-row" key={item.key}>
      <span className="sms-tv-rank-index">{index + 1}</span>
      <div className="sms-tv-rank-fields" role="group" aria-label={`${item.name} ranking details`}>
        <span title="Region">{item.region || '—'}</span>{(isSO||isASM)&&<span title="Area">{item.area || '—'}</span>}{isSO&&<span title="DB Point">{item.dbPoint || '—'}</span>}<button type="button" className="sms-tv-rank-name" title="বিস্তারিত SKU Achievement দেখুন" onClick={() => onSelect(item)}>{item.name}</button><b className="sms-tv-rank-ach">{item.achievementPct.toFixed(1)}%</b><b className="sms-tv-rank-value">৳{item.imsValue.toLocaleString('en-BD',{maximumFractionDigits:0})}</b>
      </div>
    </div>)}{items.length === 0 && <p className="sms-tv-empty">নির্বাচিত Reporting Date-এ অনুমোদিত Achievement তথ্য পাওয়া যায়নি।</p>}</div>}
  </article>;
}
function BroadcastEmployeeDialog({ employee, rows, onClose }: { employee: BroadcastRankItem; rows: BroadcastDetailRow[]; onClose: () => void }) {
  const exportExcel = () => {
    const sheet = XLSX.utils.json_to_sheet(rows.map(row => ({ 'SKU Code':row.skuCode,'SKU Name':row.skuName,'Target (Carton)':row.targetCartons,'IMS Achievement (Carton)':row.achievedCartons,'Achievement %':Number(row.achievementPct.toFixed(2)),'IMS Value (BDT)':row.imsValue })));
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'SKU Achievement');
    XLSX.writeFile(book, `${employee.name.replace(/[^a-z0-9-_ ]/gi,'_')}_SKU_Achievement.xlsx`);
  };
  return <div className="sms-tv-detail-backdrop" role="dialog" aria-modal="true" aria-label="কর্মীর SKU-wise Achievement" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section className="sms-tv-detail-dialog">
      <header><div><small>SKU-WISE PERFORMANCE</small><h3>{employee.name}</h3></div><button type="button" aria-label="বন্ধ করুন" onClick={onClose}><X size={18}/></button></header>
      <div className="sms-tv-detail-meta"><span>Region: {employee.region || '—'}</span><span>Area: {employee.area || '—'}</span><span>DB Point: {employee.dbPoint || '—'}</span></div>
      <a className="sms-tv-detail-phone" href={employee.phone ? `tel:${employee.phone.replace(/[^+0-9]/g,'')}` : undefined} aria-disabled={!employee.phone} onClick={event=>{if(!employee.phone)event.preventDefault();}}><Phone size={15}/>{employee.phone || 'মোবাইল নম্বর সংরক্ষিত নেই'}</a>
      <div className="sms-tv-detail-table-wrap"><table className="sms-tv-detail-table"><thead><tr><th>SKU Name</th><th>Target</th><th>IMS</th><th>ACH %</th><th>IMS Value</th></tr></thead><tbody>{rows.map(row=><tr key={row.skuCode}><td>{row.skuName}</td><td>{row.targetCartons.toFixed(2)}</td><td>{row.achievedCartons.toFixed(2)}</td><td>{row.achievementPct.toFixed(1)}%</td><td>৳{row.imsValue.toLocaleString('en-BD',{maximumFractionDigits:0})}</td></tr>)}</tbody></table>{rows.length===0&&<p className="sms-tv-empty">এই কর্মীর SKU-wise Target তথ্য পাওয়া যায়নি।</p>}</div>
      <footer><button type="button" onClick={()=>window.print()}><Printer size={14}/> PDF / Print</button><button type="button" onClick={exportExcel}><FileSpreadsheet size={14}/> Excel Download</button></footer>
    </section>
  </div>;
}
function BroadcastSkuPanel({ title, items, tone }: { title: string; items: {code:string;name:string;value:number;cartons:number;pieces:number}[]; tone: 'top'|'bottom' }) {
  const [expanded, setExpanded] = useState(true);
  const total = items.reduce((sum, item) => sum + item.value, 0);
  return <article className={`sms-tv-sku-panel sms-tv-${tone}`}>
    <button type="button" className="sms-tv-panel-heading sms-tv-panel-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}><span>{title}</span><b>৳{total.toLocaleString('en-BD',{maximumFractionDigits:0})}</b><ChevronDown size={14} className={expanded ? 'is-expanded' : ''}/></button>
    {expanded && <div className="sms-tv-sku-expanded">{items.map((item,index)=><div className="sms-tv-sku-row" key={item.code}><span>{index+1}</span><strong>{item.name}</strong><b>৳{item.value.toLocaleString('en-BD',{maximumFractionDigits:0})}</b></div>)}{items.length===0 && <p className="sms-tv-empty">নির্বাচিত সময়ে অনুমোদিত বিক্রয়ের তথ্য পাওয়া যায়নি।</p>}</div>}
  </article>;
}
function formatTime(date: Date) {
  return date.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}
function getBangladeshClockTheme(date: Date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const year = Number(parts.find(part => part.type === 'year')?.value || 2026);
  const month = Number(parts.find(part => part.type === 'month')?.value || 1);
  const day = Number(parts.find(part => part.type === 'day')?.value || 1);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000) % 7;
}


function LoginScreen({ onLogin, recoveryMode, onPasswordUpdate }: { onLogin: (identifier: string, password: string, mode: 'employee' | 'concern_admin' | 'super_admin') => Promise<void>; recoveryMode: boolean; onPasswordUpdate: (password: string) => Promise<void> }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginMode, setLoginMode] = useState<'employee' | 'concern_admin' | 'super_admin'>('employee');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loginOverlay, setLoginOverlay] = useState(false);
  const [loginTakingLong, setLoginTakingLong] = useState(false);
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
    event.preventDefault(); setError(''); setLoginTakingLong(false); setBusy(true); setLoginOverlay(true);
    const overlayWatchdog = window.setTimeout(() => { setLoginOverlay(false); setLoginTakingLong(true); }, 10000);
    try { await onLogin(identifier, password, loginMode); }
    catch (err) { setError(err instanceof Error ? err.message : 'Login failed. Check your credentials.'); }
    finally { window.clearTimeout(overlayWatchdog); setLoginOverlay(false); setBusy(false); }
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
    <div className="login-mode-options" role="group" aria-label="Choose login mode">
      <button type="button" className={loginMode === 'super_admin' ? 'login-mode-choice active' : 'login-mode-choice'} aria-pressed={loginMode === 'super_admin'} onClick={() => { setLoginMode('super_admin'); setError(''); }}>Super Admin</button>
      <button type="button" className={loginMode === 'concern_admin' ? 'login-mode-choice active' : 'login-mode-choice'} aria-pressed={loginMode === 'concern_admin'} onClick={() => { setLoginMode('concern_admin'); setError(''); }}>Concern Admin</button>
      <button type="button" className={loginMode === 'employee' ? 'login-mode-choice active' : 'login-mode-choice'} aria-pressed={loginMode === 'employee'} onClick={() => { setLoginMode('employee'); setError(''); }}>Employee Login</button>
    </div>
    <label htmlFor="login-identifier">{loginMode === 'employee' ? 'Employee ID / Mobile Number' : 'Employee ID'}</label>
    <input id="login-identifier" autoComplete="username" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder={loginMode === 'employee' ? "Enter Employee ID or Mobile Number" : "Enter Employee ID"} required />
    <label htmlFor="login-password">Password</label>
    <input id="login-password" autoComplete="current-password" type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter Password" required />
    <label className="show-password"><input type="checkbox" checked={showPassword} onChange={e => setShowPassword(e.target.checked)}/> Show password</label>
    {error && <div className="login-error" role="alert">{error}</div>}
    {loginTakingLong && busy && <div className="login-error" role="status">Login is taking longer than expected. The welcome animation has closed while authentication continues.</div>}
    {!supabase && <div className="login-error" role="status">Authentication is not configured. Add the Supabase project URL and anonymous key.</div>}
    <button className="login-submit" type="submit" disabled={busy || !supabase}>{busy ? 'Signing in…' : loginMode === 'super_admin' ? 'Super Admin Login' : loginMode === 'concern_admin' ? 'Concern Admin Login' : 'Employee Login'}</button>
    <button type="button" className="login-recovery-link" onClick={()=>{setShowRecovery(true);setError('');}}>Forgot Password?</button>
    <small>Use your registered Employee ID or Mobile Number.</small>
    {loginOverlay && <div className="sms-login-flower-overlay" role="status" aria-live="polite"><div className="sms-login-flower-bouquet"><DailyFlowerBouquet /></div><strong>Welcome</strong><span>Signing in securely…</span></div>}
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
  system_admin:'System Admin — Assigned Permissions Only',
  primary:'Primary Sales / Supply Chain Scope', distributor:'Assigned Distributor Only', admin_department:'Admin Department — Assigned Concern', order_management:'Order Management — Assigned Concern', finance:'Finance — Assigned Concern', distribution_manager:'Distribution Management — Assigned Concern', depot:'Assigned Depot Only', factory:'Assigned Factory Only', human_resource:'Human Resources — Assigned Organization', production:'Production — Assigned Factory', audit:'Audit — Authorized Organization Scope',
};
function defaultPermissionMatrix():PermissionMatrix {
  const roles=['sales_officer','primary','distributor','asm','rsm','zone_manager','division_manager','national_admin','admin_department','order_management','finance','distribution_manager','depot','factory','human_resource','production','audit','system_admin','mis'];
  const modules=[...new Set([...menuSections.flatMap(section=>[section.label,...section.children.map(child=>child.label)]),'Dashboard','Daily Sales Report','Work Calendar','Target & Achievement','Self Monitoring Analysis','AI Business Intelligence','Notification Center','SKU & Stock','Lifting Entry','Team Management','Reports','Audit Trail','Settings','Supply Chain Management','Distribution Setup','Human Resource Department','Factory','Production'])];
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

function DashboardClock({ visible }: { visible: boolean }) {
  useEffect(() => {
    const key = 'sms-speaking-clock';
    let lastMinute = -1;
    const announce = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
      let prefs: any = {}; try { prefs = JSON.parse(localStorage.getItem(key) || '{}'); } catch { return; }
      if (!prefs.enabled || !('speechSynthesis' in window)) return;
      const now = new Date(); const minute = now.getMinutes();
      const interval = Math.max(1, Number(prefs.interval) || 15);
      if (minute % interval !== 0 || minute === lastMinute) return;
      lastMinute = minute;
      const langs = prefs.language === 'both' ? ['bn','en'] : [prefs.language || 'bn'];
      const time = now.toLocaleTimeString(langs[0] === 'en' ? 'en-US' : 'bn-BD', {timeZone:'Asia/Dhaka',hour:'numeric',minute:'2-digit',hour12:true});
      const date = now.toLocaleDateString(langs[0] === 'en' ? 'en-US' : 'bn-BD', {timeZone:'Asia/Dhaka',weekday:'long',day:'numeric',month:'long',year:'numeric'});
      const synth = window.speechSynthesis; synth.cancel();
      langs.forEach((lang: string) => { const u = new SpeechSynthesisUtterance(lang === 'en' ? `The time is ${time}.${prefs.includeDate ? ` Today is ${date}.` : ''}` : `এখন সময় ${time}.${prefs.includeDate ? ` আজ ${date}।` : ''}`); u.lang = lang === 'en' ? 'en-US' : 'bn-BD'; const v = synth.getVoices().find(x => x.voiceURI === prefs.voiceURI && x.lang.toLowerCase().startsWith(lang)); if (v) u.voice = v; u.rate = .96; synth.speak(u); });
    };
    const timer = window.setInterval(announce, 5000);
    document.addEventListener('visibilitychange', announce); window.addEventListener('focus', announce);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', announce); window.removeEventListener('focus', announce); };
  }, []);
  const [now, setNow] = useState(() => new Date());
  const [usage, setUsage] = useState(() => readUsage(new Date().toLocaleDateString('en-CA')));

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

  if (!visible) return null;
  return (
    <div className="time-block desktop-dashboard-clock" aria-label="Bangladesh digital clock">
      <div className="digital-clock" data-theme-index={getBangladeshClockTheme(now)}>
        <span className="time-label">BANGLADESH TIME</span>
        <strong className="digital-clock-time">{formatTime(now)}</strong>
        <span className="digital-clock-date">{now.toLocaleDateString('bn-BD', { timeZone: 'Asia/Dhaka', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
      </div>
      <span className="usage-label">TODAY USAGE <b>{formatDuration(usage)}</b></span>
    </div>
  );
}


export default function App() {
  const [authReady, setAuthReady] = useState(!supabase);
  const [authenticated, setAuthenticated] = useState(!supabase);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [pendingAssignment, setPendingAssignment] = useState(false);
  const [accountName, setAccountName] = useState(supabase ? '' : 'Development Preview');
  const [isFounder, setIsFounder] = useState(!supabase);
  const [accountRole, setAccountRole] = useState(supabase ? '' : 'development_admin_preview');
  const [deviceAuthorized,setDeviceAuthorized] = useState(!supabase);
  const [deviceGateLoading,setDeviceGateLoading] = useState(Boolean(supabase));
  const [supplyChainRole, setSupplyChainRole] = useState<string | null>(supabase ? null : 'admin_department');
  const [supplyChainCompanyId, setSupplyChainCompanyId] = useState<string | null>(null);
  const [supplyChainConcernId, setSupplyChainConcernId] = useState<string | null>(null);
  const login = async (identifier: string, password: string, loginMode: 'employee' | 'concern_admin' | 'super_admin' = 'employee') => {
    if (!supabase) throw new Error('Authentication is not configured.');
    const value = identifier.trim();
    let data: { user: { id: string } | null };
    let verifiedAccessRole: string | null = null;
    if (isPhoneIdentifier(value)) {
      if (loginMode !== 'employee') throw new Error('Use your Employee ID for Admin login modes.');
      const { data: signInData, error } = await supabase.auth.signInWithPassword({
        phone: normalizeBangladeshPhone(value), password
      });
      if (error || !signInData.user) throw new Error('Invalid Employee ID/Mobile Number or Password.');
      data = { user: signInData.user };
    } else {
      const { data: loginData, error } = await supabase.functions.invoke('employee-login', {
        body: { employeeId: value, password, loginMode }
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
      if (loginMode !== 'employee' && loginData?.mode !== loginMode) {
        throw new Error(loginData?.error || 'This account is not authorized for the selected login mode.');
      }
      if (loginMode === 'employee' && loginData?.mode && loginData.mode !== 'employee') {
        throw new Error('The login service returned an unexpected access mode.');
      }
      if (!loginData?.session) {
        throw new Error(loginData?.error || 'The login service responded but did not return a session. Please check the employee-login function deployment and logs.');
      }
      if (loginMode !== 'employee') verifiedAccessRole = typeof loginData.accessRole === 'string' ? loginData.accessRole : null;
      const { data: sessionData, error: sessionError } = await supabase.auth.setSession(loginData.session);
      if (sessionError || !sessionData.user) throw new Error('Could not establish a secure login session. Please try again.');
      data = { user: sessionData.user };
    }
    const authenticatedUser = data.user;
    if (!authenticatedUser) throw new Error('Invalid Employee ID/Mobile Number or Password.');
    const [{ data: profile, error: profileError }, { data: assignment, error: assignmentError }] = await Promise.all([
      supabase.from('user_profiles').select('display_name,is_active,employee_code,phone').eq('user_id', authenticatedUser.id).maybeSingle(),
      supabase.from('user_scope_assignments').select('role').eq('user_id', authenticatedUser.id).eq('is_active', true).eq('is_primary', true).maybeSingle()
    ]);
    if (profileError || !profile || !profile.is_active || (loginMode === 'employee' && assignmentError)) {
      await supabase.auth.signOut();
      throw new Error('Account inactive or primary role missing. Contact the administrator.');
    }
    if (loginMode === 'concern_admin' || loginMode === 'super_admin') {
      if (!verifiedAccessRole || (loginMode === 'concern_admin' && verifiedAccessRole !== 'concern_admin') || (loginMode === 'super_admin' && !['system_admin','national_admin'].includes(verifiedAccessRole))) {
        await supabase.auth.signOut();
        throw new Error('The server did not confirm the selected administrator role.');
      }
      setPendingAssignment(false);
      setAccountName(profile.display_name);
      setIsFounder(profile.phone === '01720333978' && authenticatedUser.id === '97dce10f-3eea-4300-8d13-e849a5d9e3e0');
      setAccountRole(verifiedAccessRole);
      window.sessionStorage.setItem('sms-active-login-mode', loginMode);
      setAuthenticated(true);
      return;
    }
    if (!assignment) {
      const { data: canWait, error: pendingError } = await supabase.rpc('is_my_pending_db_point_assignment');
      if (pendingError || canWait !== true) {
        await supabase.auth.signOut();
        throw new Error('Account inactive or primary role missing. Contact the administrator.');
      }
      setAccountName(profile.display_name);
      setAccountRole('so');
      setPendingAssignment(true);
      setAuthenticated(true);
      return;
    }
    setPendingAssignment(false);
    window.sessionStorage.removeItem('sms-active-login-mode');
    setAccountName(profile.display_name); setIsFounder(profile.phone === '01720333978' && authenticatedUser.id === '97dce10f-3eea-4300-8d13-e849a5d9e3e0'); setAccountRole(assignment.role); setAuthenticated(true);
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
          client.from('user_profiles').select('display_name,is_active,employee_code,phone').eq('user_id', user.id).maybeSingle(),
          client.from('user_scope_assignments').select('role').eq('user_id', user.id).eq('is_active', true).eq('is_primary', true).maybeSingle()
        ]);
        const activeLoginMode = window.sessionStorage.getItem('sms-active-login-mode');
        if (profile?.is_active && activeLoginMode === 'concern_admin') {
          const { data: membership, error: membershipError } = await client.from('user_concern_memberships').select('role_key').eq('user_id', user.id).eq('role_key', 'concern_admin').eq('is_active', true).limit(1).maybeSingle();
          if (membershipError || !membership) await client.auth.signOut();
          else { setPendingAssignment(false); setAccountName(profile.display_name); setIsFounder(profile.phone === '01720333978' && user.id === '97dce10f-3eea-4300-8d13-e849a5d9e3e0'); setAccountRole('concern_admin'); setAuthenticated(true); }
        } else if (profile?.is_active && activeLoginMode === 'super_admin') {
          const { data: globalRole, error: globalRoleError } = await client.from('user_scope_assignments').select('role').eq('user_id', user.id).in('role', ['system_admin','national_admin']).eq('is_active', true).limit(1).maybeSingle();
          if (globalRoleError || !globalRole) await client.auth.signOut();
          else { setPendingAssignment(false); setAccountName(profile.display_name); setIsFounder(profile.phone === '01720333978' && user.id === '97dce10f-3eea-4300-8d13-e849a5d9e3e0'); setAccountRole(globalRole.role); setAuthenticated(true); }
        } else if (profile?.is_active && assignment) {
          window.sessionStorage.removeItem('sms-active-login-mode');
          setPendingAssignment(false);
          setAccountName(profile.display_name); setIsFounder(profile.phone === '01720333978' && user.id === '97dce10f-3eea-4300-8d13-e849a5d9e3e0'); setAccountRole(assignment.role); setAuthenticated(true);
        } else if (profile?.is_active && !assignment) {
          const { data: canWait, error: pendingError } = await client.rpc('is_my_pending_db_point_assignment');
          if (pendingError || canWait !== true) await client.auth.signOut();
          else { setPendingAssignment(true); setAccountName(profile.display_name); setAccountRole('so'); setAuthenticated(true); }
        } else await client.auth.signOut();
      }
      setAuthReady(true);
    }).catch(() => {
      if (alive) setAuthenticated(false);
    }).finally(() => {
      if (alive) setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') { setPasswordRecovery(true); setAuthenticated(false); return; }
      if (!session) { window.sessionStorage.removeItem('sms-active-login-mode'); setAuthenticated(false); setPendingAssignment(false); setAccountName(''); setIsFounder(false); setAccountRole(''); }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);
  const requiresPhoneDevice = !isFounder && ['so','sales_officer','asm','rsm','region_manager'].includes(accountRole.toLowerCase());
  useEffect(() => {
    const client = supabase;
    if (!client || !authenticated || !requiresPhoneDevice) {
      setDeviceAuthorized(true);
      setDeviceGateLoading(false);
      return;
    }
    let alive = true;
    let firstCheck = true;
    const check = async () => {
      if (!alive) return;
      if(firstCheck)setDeviceGateLoading(true);
      try {
        const {data:userData,error:userError}=await client.auth.getUser();
        if(userError||!userData.user){if(alive)setDeviceAuthorized(false);return;}
        const {data,error}=await client.rpc('ims_current_device_access_status');
        if(alive)setDeviceAuthorized(!error&&data===true);
      } catch { if(alive)setDeviceAuthorized(false); }
      finally { if(alive&&firstCheck){setDeviceGateLoading(false);firstCheck=false;} }
    };
    void check();
    const timer=window.setInterval(()=>void check(),30000);
    return ()=>{alive=false;window.clearInterval(timer);};
  },[authenticated,accountRole,isFounder,requiresPhoneDevice]);
  const logout = async () => { window.sessionStorage.removeItem('sms-active-login-mode'); if (!supabase) { setAuthenticated(true); return; } await supabase.auth.signOut(); setAuthenticated(false); };
  const [page, setPageState] = useState<PageName>(() => readPageFromHash());
  const [pageStack, setPageStack] = useState<PageName[]>(() => [readPageFromHash()]);
  const [settingsSection, setSettingsSection] = useState('My Profile');
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [exitNotice, setExitNotice] = useState(false);
  const setPage = (next: PageName) => {
    if (next === page) return;
    setPageStack(current => [...current, next]);
    setPageState(next);
    window.history.pushState({ smsPage: next }, '', window.location.pathname + window.location.search + '#' + encodeURIComponent(next.toLowerCase().replace(/[^a-z0-9]+/g, '-')));
  };
  const goBackOnePage = () => {
    if (pageStack.length > 1) window.history.back();
    else if (page !== 'Dashboard') { setPageStack(['Dashboard']); setPageState('Dashboard'); }
  };
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const stateTarget = event.state?.smsPage as PageName | undefined;
      const target = stateTarget && routablePages.includes(stateTarget) ? stateTarget : readPageFromHash();
      setPageState(target);
      setPageStack(current => current.length > 1 ? current.slice(0, -1) : [target]);
      setMenuOpen(false);
    };
    const initialPage = readPageFromHash();
    window.history.replaceState({ smsPage: initialPage }, '', window.location.pathname + window.location.search + window.location.hash);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const requestExit = () => setShowExitConfirm(true);
  const confirmExit = () => {
    setShowExitConfirm(false);
    setExitNotice(true);
    try { window.close(); } catch { /* browser may block closing tabs not opened by script */ }
  };
  const panelRoles = ['sales_officer','primary','distributor','asm','rsm','zone_manager','division_manager','national_admin','admin_department','order_management','finance','distribution_manager','depot','factory','human_resource','production','audit','mis','system_admin'];
  const panelNames: PageName[] = ['Dashboard','IMS Dashboard','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','IMS Reminder','IMS Global Reminder Policy','IMS Alert Escalation Policy','IMS Device Alert Center','IMS Device Security Review','IMS Backup & Recovery','Daily Sales Report','Work Calendar','Target & Achievement','Self Monitoring Analysis','AI Business Intelligence','SKU & Stock','Lifting Entry','Team Management','Reports','Audit Trail','Settings'];
  const accessCatalog = [...new Set([...menuSections.flatMap(section=>[section.label,...section.children.map(child=>child.label)]),...panelNames,'Supply Chain Management','Distribution Setup','Human Resource Department','Factory','Production'])];
  const [panelAccess,setPanelAccess] = useState<Record<string,string[]>>(() => { const defaults={admin:['Dashboard','IMS Dashboard','IMS Backup & Recovery','IMS Global Reminder Policy','IMS Alert Escalation Policy','IMS Device Alert Center','IMS Device Security Review','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','Reports'],head_of_sales:['IMS Dashboard'],sales_officer:['Dashboard','IMS Dashboard','IMS Device Alert Center','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','Daily Sales Report','Work Calendar','Self Monitoring Analysis','Lifting Entry'],asm:['Dashboard','IMS Dashboard','IMS Device Alert Center','IMS Device Security Review','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','Daily Sales Report','Work Calendar','Target & Achievement','Self Monitoring Analysis','SKU & Stock','Lifting Entry','Team Management','Reports'],rsm:['Dashboard','IMS Dashboard','IMS Device Alert Center','IMS Device Security Review','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','IMS Reminder','Daily Sales Report','Work Calendar','Target & Achievement','Self Monitoring Analysis','SKU & Stock','Lifting Entry','Team Management','Reports'],zone_manager:['Dashboard','IMS Dashboard','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','Daily Sales Report','Work Calendar','Target & Achievement','Self Monitoring Analysis','SKU & Stock','Lifting Entry','Team Management','Reports'],division_manager:['Dashboard','IMS Dashboard','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','Daily Sales Report','Work Calendar','Target & Achievement','Self Monitoring Analysis','SKU & Stock','Lifting Entry','Reports'],national_admin:['Dashboard','IMS Dashboard','IMS Backup & Recovery','IMS Device Security Review','IMS Global Reminder Policy','IMS Alert Escalation Policy','IMS Device Alert Center','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','Reports','Self Monitoring Analysis','AI Business Intelligence'],mis:['Dashboard','IMS Dashboard','IMS Device Security Review','IMS Global Reminder Policy','IMS Alert Escalation Policy','IMS Device Alert Center','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','Reports','Self Monitoring Analysis','AI Business Intelligence'],system_admin:['Dashboard','IMS Dashboard','IMS Backup & Recovery','IMS Device Security Review','IMS Global Reminder Policy','IMS Alert Escalation Policy','IMS Device Alert Center','IMS Device Registration','IMS Device Management','IMS Device Monitor','IMS Approval Monitor','IMS Voice Alert','IMS Audit History','Reports']}; if(supabase) return defaults; try { return JSON.parse(localStorage.getItem('sms-panel-access-v1') || 'null') || defaults; } catch { return defaults; } });
  const [permissionMatrix,setPermissionMatrix] = useState<PermissionMatrix>(readPermissionMatrix);
  const [selectedPermissionRole,setSelectedPermissionRole] = useState('asm');
  const rawRoleKey = accountRole.toLowerCase().replace(/ /g,'_');
  const roleKey = rawRoleKey === 'so' || rawRoleKey === 'sales_officer' ? 'sales_officer' : rawRoleKey === 'region_manager' ? 'rsm' : rawRoleKey;
  const isAdminRole = isFounder || roleKey === 'admin' || roleKey === 'development_admin_preview';
  const canManagePermissions = isFounder || roleKey === 'admin' || roleKey === 'development_admin_preview';
  const roleAllowedPanels = isFounder || roleKey === 'admin' || roleKey === 'development_admin_preview'
    ? panelNames
    : roleKey === 'concern_admin'
      ? ['Settings']
      : roleKey === 'national_admin'
        ? [...new Set([...(panelAccess.national_admin || ['Dashboard','Reports','Self Monitoring Analysis']), ...((panelAccess.national_admin || ['Dashboard','Reports','Self Monitoring Analysis']).includes('Self Monitoring Analysis') ? ['AI Business Intelligence'] : [])])]
        : roleKey === 'sales_officer'
        ? [...new Set([...(panelAccess.sales_officer || ['Dashboard','Daily Sales Report','Work Calendar','Self Monitoring Analysis','Lifting Entry']), 'Daily Sales Report', ...((panelAccess.sales_officer || ['Dashboard','Daily Sales Report','Work Calendar','Self Monitoring Analysis','Lifting Entry']).includes('Self Monitoring Analysis') ? ['AI Business Intelligence'] : [])])]
        : [...new Set([...(panelAccess[roleKey] || ['Dashboard']), ...((panelAccess[roleKey] || []).includes('Self Monitoring Analysis') ? ['AI Business Intelligence'] : [])])];
  const allowedPanels = requiresPhoneDevice && !deviceAuthorized ? ['IMS Device Registration','IMS Approval Monitor'] : roleAllowedPanels;
  const canManageTeam = isFounder || roleKey === 'admin' || roleKey === 'development_admin_preview';
  const canManageDistributionSetup = isFounder || ['admin_department','admin','development_admin_preview'].includes(roleKey);
  const canManageCalendar = isFounder || roleKey === 'admin' || roleKey === 'development_admin_preview' || Boolean(permissionMatrix[roleKey]?.['Work Calendar']?.edit);
  const persistRolePermission = async (role:string, panels:string[], actions:PermissionMatrix) => {
    if (!supabase) {
      localStorage.setItem('sms-panel-access-v1',JSON.stringify({...panelAccess,[role]:panels}));
      localStorage.setItem('sms-role-permissions-v1',JSON.stringify(actions));
      return;
    }
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw new Error('Admin session is required to save permissions.');
    const { error } = await supabase.from('role_permissions').upsert({
      role_key: role,
      panel_access: panels,
      action_permissions: actions[role] || {},
      updated_by: userData.user.id,
      updated_at: new Date().toISOString()
    }, { onConflict: 'role_key' });
    if (error) throw new Error('Could not save role permissions: ' + error.message);
  };
  const savePanelAccess = (role:string,panel:string,enabled:boolean) => {
    const existing=panelAccess[role]||[];
    const next={...panelAccess,[role]:enabled?[...new Set([...existing,'__granular__',panel])]: [...existing.filter(x=>x!==panel),'__granular__']};
    setPanelAccess(next);
    void persistRolePermission(role,next[role],permissionMatrix).catch(error=>window.alert(error instanceof Error?error.message:'Permission save failed.'));
  };
  const saveActionPermission = (role:string,module:string,action:PermissionAction,enabled:boolean) => {
    const next={...permissionMatrix,[role]:{...permissionMatrix[role],[module]:{...permissionMatrix[role]?.[module],[action]:enabled}}};
    setPermissionMatrix(next);
    void persistRolePermission(role,panelAccess[role]||[],next).catch(error=>window.alert(error instanceof Error?error.message:'Permission save failed.'));
  };
  useEffect(() => {
    if (!supabase || !authenticated) return;
    let alive = true;
    void supabase.from('role_permissions').select('role_key,panel_access,action_permissions').then(({data,error}) => {
      if (!alive) return;
      if (error) { window.alert('Could not load central permissions. Ensure permission migrations 0017 and 0018 are applied. ' + error.message); return; }
      if (!data?.length) return;
      setPanelAccess(current => { const next={...current}; for(const row of data) next[row.role_key]=row.panel_access||[]; return next; });
      setPermissionMatrix(current => { const next={...current}; for(const row of data) { const role=row.role_key; next[role]={...next[role]}; for(const module of Object.keys(next[role]||{})) { const stored=row.action_permissions?.[module]; if(stored&&typeof stored==='object') next[role][module]={...next[role][module],...stored}; } } return next; });
    });
    return () => { alive=false; };
  }, [authenticated]);
  useEffect(() => {
    if (!supabase || !authenticated) {
      setSupplyChainRole(supabase ? null : 'admin_department');
      setSupplyChainCompanyId(null);
      setSupplyChainConcernId(null);
      return;
    }
    let alive = true;
    void (async () => {
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError || !user) throw userError || new Error('Authenticated user is unavailable.');
        const { data: memberships, error: membershipError } = await supabase
          .from('user_concern_memberships')
          .select('company_id,concern_id')
          .eq('user_id', user.id)
          .eq('is_active', true);
        if (membershipError) throw membershipError;
        if ((memberships || []).length !== 1) {
          if (alive) {
            setSupplyChainRole(null);
            setSupplyChainCompanyId(null);
            setSupplyChainConcernId(null);
          }
          return;
        }
        // A single active membership is an explicit tenant context. Do not infer tenant
        // identity from organization-root labels or the membership is_primary flag.
        const membership = memberships![0];
        if (isFounder) {
          if (alive) {
            setSupplyChainCompanyId(membership.company_id);
            setSupplyChainConcernId(membership.concern_id);
            setSupplyChainRole('system_owner');
          }
          return;
        }
        const { data: activeRole, error: roleError } = await supabase.rpc('supply_chain_actor_role', {
          p_company_id: membership.company_id,
          p_concern_id: membership.concern_id
        });
        if (roleError) throw roleError;
        if (alive) {
          setSupplyChainCompanyId(membership.company_id);
          setSupplyChainConcernId(membership.concern_id);
          setSupplyChainRole(typeof activeRole === 'string' ? activeRole : null);
        }
      } catch {
        if (alive) {
          setSupplyChainRole(null);
          setSupplyChainCompanyId(null);
          setSupplyChainConcernId(null);
        }
      }
    })();
    return () => { alive = false; };
  }, [authenticated]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [notificationAlertActive, setNotificationAlertActive] = useState(false);
  const [messageIconCycle, setMessageIconCycle] = useState(() => Math.floor(Date.now() / (6 * 60 * 60 * 1000)) % 4);
  useEffect(() => {
    const updateCycle = () => setMessageIconCycle(Math.floor(Date.now() / (6 * 60 * 60 * 1000)) % 4);
    const timer = window.setInterval(updateCycle, 60 * 1000);
    updateCycle();
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const client = supabase;
    if (!client || !authenticated) { setUnreadNotificationCount(0); return; }
    let active = true;
    const refreshUnread = async () => {
      const { count, error } = await client.from('ai_notification_recipients')
        .select('id', { count: 'exact', head: true }).eq('status', 'unread');
      if (active && !error) setUnreadNotificationCount(count || 0);
    };
    void refreshUnread();
    const channel = client.channel('header-notification-inbox')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ai_notification_recipients' }, payload => {
        const notice = payload.new as { user_id?: string; status?: string };
        if (notice.user_id !== undefined && notice.status === 'unread') setNotificationAlertActive(true);
        void refreshUnread();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'ai_notification_recipients' }, () => {
        void refreshUnread();
      })
      .subscribe();
    return () => { active = false; void client.removeChannel(channel); };
  }, [authenticated]);
  const openNotificationInbox = () => {
    setNotificationAlertActive(false);
    setMenuOpen(false);
    setPage('Notification Center');
  };
  const MessageCycleIcon = [Bell, Mail, MailOpen, Inbox][messageIconCycle];
  const [categoryFilterOpen, setCategoryFilterOpen] = useState(false);
  const [selectedMenuCategory, setSelectedMenuCategory] = useState<MenuCategory>(() => {
    try {
      const saved = localStorage.getItem('sms-main-menu-category') as MenuCategory | null;
      return saved && menuCategories.includes(saved) ? saved : 'Secondary';
    } catch { return 'Secondary'; }
  });
  const [expandedMenu, setExpandedMenu] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(() => { const saved = Number(localStorage.getItem('sms-font-size')); return !Number.isFinite(saved) || saved === 12 ? 8 : Math.min(36, Math.max(4, saved)); });
  const [menuZoom, setMenuZoom] = useState(() => { const saved = Number(localStorage.getItem('sms-menu-zoom')); return Number.isFinite(saved) && saved >= 70 && saved <= 140 ? saved : 100; });
  const menuPinchStart = useRef<{ distance: number; zoom: number } | null>(null);
  const [menuZoomControlsOpen, setMenuZoomControlsOpen] = useState(false);
  const menuPointerStart = useRef<{ pointerId: number; mode: 'resize'; x: number; y: number; zoom: number } | null>(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('sms-theme') || 'ocean');
  const [customColor, setCustomColor] = useState(() => localStorage.getItem('sms-custom-color') || '#1769aa');
  const [displayUnit, setDisplayUnit] = useDisplayUnit();
  const [period, setPeriod] = useState(() => new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }));
  const [dashboardRevision, setDashboardRevision] = useState(0);
  const [selectedSkuStatus, setSelectedSkuStatus] = useState<'ACHIEVEMENT_RED' | 'ACHIEVEMENT_GREEN' | 'RED' | 'ORANGE' | 'GREEN' | null>(null);
  const [centralDashboardEntries, setCentralDashboardEntries] = useState<LocalOrderImsEntry[]>([]);
  const [centralDashboardTargets, setCentralDashboardTargets] = useState<any[]>([]);
  const [centralDashboardSkus, setCentralDashboardSkus] = useState<CentralSkuRecord[]>([]);
  const [centralDashboardCalendar, setCentralDashboardCalendar] = useState<Record<string, 'working' | 'off'>>({});
  const [dashboardTargetError, setDashboardTargetError] = useState('');
  const [dashboardDirectory, setDashboardDirectory] = useState<any[]>([]);
  const [broadcastFilterOpen, setBroadcastFilterOpen] = useState(false);
  const [broadcastCategory, setBroadcastCategory] = useState<'sku'|'so'|'asm'|'rsm'>('sku');
  const [broadcastEmployee, setBroadcastEmployee] = useState<BroadcastRankItem | null>(null);
  const [dashboardScope, setDashboardScope] = useState<ExportScopeSelection>(emptyExportScope);
  const [appliedDashboardScope, setAppliedDashboardScope] = useState<ExportScopeSelection>(emptyExportScope);
  const [dashboardFromDate, setDashboardFromDate] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1).toLocaleDateString('en-CA'));
  const [dashboardToDate, setDashboardToDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [appliedDashboardFromDate, setAppliedDashboardFromDate] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1).toLocaleDateString('en-CA'));
  const [appliedDashboardToDate, setAppliedDashboardToDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [dashboardDataLoading, setDashboardDataLoading] = useState(Boolean(supabase));
  const [dashboardDataError, setDashboardDataError] = useState('');
  const [reportDate, setReportDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const periodMonth = useMemo(() => { const parsed = new Date(period + ' 1'); return parsed.getFullYear() + '-' + String(parsed.getMonth() + 1).padStart(2, '0'); }, [period]);
  const monthStart = periodMonth + '-01';
  const monthEnd = periodMonth + '-' + String(new Date(Number(periodMonth.slice(0,4)),Number(periodMonth.slice(5,7)),0).getDate()).padStart(2,'0');
  const safeReportDate = reportDate < monthStart ? monthStart : reportDate > monthEnd ? monthEnd : reportDate;
  // Dashboard operational data is always sourced from the central Supabase backend.
  const dashboardEntries = centralDashboardEntries;
  const dashboardScopedRows = useMemo(() => filterExportRows(dashboardEntries.map(entry => {
    const member = dashboardDirectory.find((row:any) => String(row.employeeId) === String(entry.employeeId));
    return { ...entry, zone: member?.zone || '', division: member?.division || '', region: member?.region || '', area: member?.area || '' };
  }), appliedDashboardScope).filter((entry:any) => String(entry.date || '') >= appliedDashboardFromDate && String(entry.date || '') <= appliedDashboardToDate), [dashboardEntries, dashboardDirectory, appliedDashboardScope, appliedDashboardFromDate, appliedDashboardToDate]);
  const dashboardScopedTargets = useMemo(() => filterExportRows(centralDashboardTargets.map(target => {
    const member = dashboardDirectory.find((row:any) => String(row.employeeId) === String(target.soId));
    const sku = centralDashboardSkus.find((item:any) => item.code === target.skuCode); return { ...target, employeeId:target.soId, zone:member?.zone || '', division:member?.division || '', region:member?.region || '', area:member?.area || '', category:sku?.category || '', subcategory:sku?.subcategory || '', skuCode:target.skuCode };
  }), appliedDashboardScope), [dashboardDirectory, appliedDashboardScope, dashboardRevision, centralDashboardTargets, centralDashboardSkus]);
  const dashboardSnapshot = useMemo(() => buildLocalDashboardSnapshot(dashboardScopedRows, centralDashboardSkus.filter(s => s.active), periodMonth), [periodMonth, dashboardRevision, dashboardScopedRows, centralDashboardSkus]);
  const dashboardTargetPerformance = useMemo(() => buildMonthlyTargetPerformance(dashboardScopedTargets, dashboardScopedRows, centralDashboardCalendar, periodMonth, safeReportDate), [periodMonth, safeReportDate, dashboardRevision, dashboardScopedRows, dashboardScopedTargets, centralDashboardCalendar]);
  const broadcastRankings = useMemo(() => {
    const soMap = new Map<string, { key:string; region:string; dbPoint:string; area:string; name:string; target:number; achieved:number; imsValue:number; member:any }>();
    const cycleStart = periodMonth + '-01';
    for (const target of dashboardTargetPerformance.byTarget) {
      const id = String(target.soId || '').trim(); if (!id) continue;
      const member:any = dashboardDirectory.find((row:any) => String(row.employeeId) === id) || {};
      const current = soMap.get(id) || { key:id, region:member.region || member.division || '', dbPoint:member.dbPoint || '', area:member.area || '', name:member.employeeName || target.soName || id, target:0, achieved:0, imsValue:0, member, phone:member.mobile || '' };
      current.target += Number(target.targetCartons) || 0;
      current.achieved += Number(target.achievedCartons) || 0;
      soMap.set(id,current);
    }
    for (const entry of dashboardScopedRows) {
      if (entry.date < cycleStart || entry.date > safeReportDate || !['Approved','Approved by ASM','Approved by RSM'].includes(entry.status)) continue;
      const row = soMap.get(String(entry.employeeId).trim()); if (!row) continue;
      row.imsValue += (entry.ims || []).reduce((sum,line) => sum + (Number(line.value) || 0),0);
      if (!row.name || row.name === row.key) row.name = entry.employeeName || row.key;
    }
    const so = [...soMap.values()].map(row => ({ key:row.key, region:row.region, dbPoint:row.dbPoint, area:row.area, name:row.name, achievementPct:row.target ? row.achieved / row.target * 100 : 0, imsValue:row.imsValue, target:row.target, achieved:row.achieved, member:row.member }));
    const rankGroup = (groupBy:(row:typeof so[number])=>string, label:(key:string,rows:typeof so)=>string) => {
      const groups = new Map<string,typeof so>();
      for (const row of so) { const key=groupBy(row).trim(); if (!key) continue; const rows=groups.get(key)||[]; rows.push(row); groups.set(key,rows); }
      return [...groups.entries()].map(([key,rows])=>{ const target=rows.reduce((sum,row)=>sum+row.target,0), achieved=rows.reduce((sum,row)=>sum+row.achieved,0); const manager=dashboardDirectory.find((person:any)=>String(person.employeeName||'').trim().toUpperCase()===key.toUpperCase()); return {key,region:rows[0].region,dbPoint:'',area:rows[0].area,name:label(key,rows),achievementPct:target?achieved/target*100:0,imsValue:rows.reduce((sum,row)=>sum+row.imsValue,0),phone:manager?.mobile||''} as BroadcastRankItem; });
    };
    const asmGroups = new Map<string, typeof so>();
    for (const row of so) {
      const region = String(row.member.region || row.region || '').trim().toUpperCase();
      const area = String(row.member.area || '').trim().toUpperCase();
      if (!region || !area) continue;
      const key = `${region}::${area}`;
      const rows = asmGroups.get(key) || [];
      rows.push(row);
      asmGroups.set(key, rows);
    }
    const asm: BroadcastRankItem[] = [...asmGroups.entries()].map(([key, rows]) => {
      const [region, area] = key.split('::');
      const target = rows.reduce((sum, row) => sum + row.target, 0);
      const achieved = rows.reduce((sum, row) => sum + row.achieved, 0);
      const manager = dashboardDirectory.find((person:any) =>
        String(person.designation || '').toUpperCase().includes('ASM') &&
        String(person.region || '').trim().toUpperCase() === region &&
        String(person.area || '').trim().toUpperCase() === area
      );
      return {
        key, region, dbPoint: '', area,
        name: manager?.employeeName || `ASM · ${area}`,
        achievementPct: target ? achieved / target * 100 : 0,
        imsValue: rows.reduce((sum, row) => sum + row.imsValue, 0),
        phone: manager?.mobile || ''
      };
    });
    const rsm = rankGroup(row => row.region, key => { const manager=dashboardDirectory.find((person:any)=>String(person.designation||'').toUpperCase().includes('RSM') && String(person.region||'').trim().toUpperCase()===key.toUpperCase()); return manager?.employeeName || key; });
    const asItems = (rows:typeof so):BroadcastRankItem[] => rows.map(row=>({key:row.key,region:row.region,dbPoint:row.dbPoint,area:row.area,name:row.name,achievementPct:row.achievementPct,imsValue:row.imsValue,phone:row.member?.mobile||''}));
    const sortHigh=(rows:BroadcastRankItem[])=>[...rows].sort((a,b)=>b.achievementPct-a.achievementPct || b.imsValue-a.imsValue || a.name.localeCompare(b.name));
    const sortLow=(rows:BroadcastRankItem[])=>[...rows].sort((a,b)=>a.achievementPct-b.achievementPct || a.imsValue-b.imsValue || a.name.localeCompare(b.name));
    return { soTop:sortHigh(asItems(so)).slice(0,10), soBottom:sortLow(asItems(so)).slice(0,10), asmTop:sortHigh(asm).slice(0,10), asmBottom:sortLow(asm).slice(0,10), rsmTop:sortHigh(rsm).slice(0,10), rsmBottom:sortLow(rsm).slice(0,10) };
  }, [dashboardTargetPerformance, dashboardDirectory, dashboardScopedRows, periodMonth, safeReportDate]);
  const broadcastEmployeeDetails = useMemo<BroadcastDetailRow[]>(() => {
    if (!broadcastEmployee) return [];
    const totals = new Map<string, BroadcastDetailRow>();
    for (const target of dashboardTargetPerformance.byTarget) {
      const member:any = dashboardDirectory.find((row:any) => String(row.employeeId) === String(target.soId)) || {};
      const included = broadcastCategory === 'so'
        ? String(target.soId) === broadcastEmployee.key
        : broadcastCategory === 'asm'
          ? `${String(member.region || '').trim().toUpperCase()}::${String(member.area || '').trim().toUpperCase()}` === broadcastEmployee.key
          : broadcastCategory === 'rsm'
            ? String(member.region || '').trim().toUpperCase() === broadcastEmployee.key.trim().toUpperCase()
            : false;
      if (!included) continue;
      const current = totals.get(target.skuCode) || { skuCode:target.skuCode, skuName:target.skuName, targetCartons:0, achievedCartons:0, achievementPct:0, imsValue:0 };
      current.targetCartons += Number(target.targetCartons) || 0;
      current.achievedCartons += Number(target.achievedCartons) || 0;
      totals.set(target.skuCode,current);
    }
    for (const entry of dashboardScopedRows) {
      for (const line of entry.ims || []) {
        const row = totals.get(line.skuCode);
        if (!row) continue;
        const member:any = dashboardDirectory.find((person:any) => String(person.employeeId) === String(entry.employeeId)) || {};
        const included = broadcastCategory === 'so'
          ? String(entry.employeeId) === broadcastEmployee.key
          : broadcastCategory === 'asm'
            ? `${String(member.region || '').trim().toUpperCase()}::${String(member.area || '').trim().toUpperCase()}` === broadcastEmployee.key
            : broadcastCategory === 'rsm'
              ? String(member.region || '').trim().toUpperCase() === broadcastEmployee.key.trim().toUpperCase()
              : false;
        if (included) row.imsValue += Number(line.value) || 0;
      }
    }
    return [...totals.values()].map(row => ({ ...row, achievementPct:row.targetCartons ? row.achievedCartons / row.targetCartons * 100 : 0 })).sort((a,b)=>b.achievementPct-a.achievementPct);
  }, [broadcastEmployee, broadcastCategory, dashboardTargetPerformance, dashboardDirectory, dashboardScopedRows]);
  const dashboardSelfMonitoring = useMemo(() => buildSelfMonitoringStatusSnapshot({
    skus: centralDashboardSkus.filter(sku => sku.active),
    targets: dashboardScopedTargets.filter((target:any) => target.month === periodMonth),
    entries: dashboardScopedRows,
    calendar: centralDashboardCalendar,
    startDate: monthStart,
    endDate: monthEnd,
    reportDate: safeReportDate,
  }), [periodMonth, dashboardRevision, dashboardScopedRows, dashboardScopedTargets, centralDashboardCalendar, centralDashboardSkus, appliedDashboardFromDate, appliedDashboardToDate]);
  useEffect(() => {
    const client = supabase;
    if (!client || !authenticated) {
      setCentralDashboardEntries([]);
      setCentralDashboardTargets([]);
      setCentralDashboardCalendar({});
      setCentralDashboardSkus([]);
      setDashboardDataLoading(false);
      return;
    }
    let alive = true;
    const loadApprovedDashboardEntries = async () => {
      setDashboardDataLoading(true);
      setDashboardDataError('');
      try {
        const dashboardCycle = getReportingCycle(periodMonth);
        const [reportsResult, unitsResult, skusResult, directoryResult, targetResult, calendarResult] = await Promise.all([
          client.from('sales_entry_reports').select('id,so_unit_id,report_date,status,approved_at,entered_at,sales_entry_lines(sku_id,order_qty,order_value,ims_qty,ims_value)').eq('status','approved').order('report_date',{ascending:true}),
          client.from('org_units').select('id,code,name').eq('unit_type','so').eq('is_active',true),
          client.from('sku_items').select('id,sku_code,sku_name,category,sub_category,unit,is_active'),
          client.from('team_directory').select('employee_id,full_name,designation,mobile,zone,division,region,area,db_point,reporting_parent_type,reporting_parent_name').order('employee_id'),
          client.rpc('target_achievement_report', { p_target_month: periodMonth + '-01', p_report_date: safeReportDate }),
          client.from('sales_work_calendar').select('work_date,day_status').gte('work_date', dashboardCycle.startDate).lte('work_date', dashboardCycle.endDate)
        ]);
        if (targetResult.error) { setDashboardTargetError(targetResult.error.message || 'Central monthly targets could not be loaded.'); setCentralDashboardTargets([]); }
        else { setDashboardTargetError(''); setCentralDashboardTargets((targetResult.data || []).filter((row:any) => String(row.so_employee_id || '').trim()).map((row:any) => ({ id:String(row.target_id), month:periodMonth, soId:String(row.so_employee_id), soName:String(row.so_name || row.so_employee_id), skuCode:String(row.sku_code || ''), skuName:String(row.sku_name || ''), targetCartons:Number(row.target_qty) || 0 }))); }
        if (reportsResult.error) throw reportsResult.error;
        if (unitsResult.error) throw unitsResult.error;
        if (skusResult.error) throw skusResult.error;
        if (calendarResult.error) throw calendarResult.error;
        if (alive) setCentralDashboardSkus(mapCentralSkuItems(skusResult.data || []));
        const calendarMap = buildWorkCalendarMap(calendarResult.data || [], dashboardCycle.startDate, dashboardCycle.endDate);
        if (alive) setCentralDashboardCalendar(calendarMap);
        if (!directoryResult.error) setDashboardDirectory((directoryResult.data || []).map((row:any) => ({ employeeId:String(row.employee_id || ''), employeeName:String(row.full_name || ''), designation:String(row.designation || ''), mobile:String(row.mobile || ''), zone:String(row.zone || '').trim().toUpperCase(), division:String(row.division || '').trim().toUpperCase(), region:String(row.region || '').trim().toUpperCase(), area:String(row.area || '').trim().toUpperCase(), dbPoint:String(row.db_point || '').trim(), reportingParentType:String(row.reporting_parent_type || '').trim().toUpperCase(), reportingParentName:String(row.reporting_parent_name || '').trim() })));
        else setDashboardDirectory([]);
        const unitById = new Map((unitsResult.data || []).map((unit: any) => [unit.id, unit]));
        const skuById = new Map((skusResult.data || []).map((sku: any) => [sku.id, sku.sku_code]));
        const ppcByCode = new Map(mapCentralSkuItems(skusResult.data || []).map(sku => [sku.code, Math.max(0, Number(sku.piecesPerCarton) || 0)]));
        const entries: LocalOrderImsEntry[] = (reportsResult.data || []).flatMap((report: any) => {
          const unit: any = unitById.get(report.so_unit_id);
          if (!unit) return [];
          const order: {skuCode:string;cartons:number;pieces:number;value:number}[] = [];
          const ims: {skuCode:string;cartons:number;pieces:number;value:number}[] = [];
          for (const line of report.sales_entry_lines || []) {
            const skuCode = skuById.get(line.sku_id);
            if (!skuCode) continue;
            const ppc = ppcByCode.get(skuCode) || 0;
            const split = (raw: unknown) => {
              const qty = Math.max(0, Number(raw) || 0);
              const cartons = Math.floor(qty + 1e-9);
              return { cartons, pieces: ppc > 0 ? Math.max(0, Math.round((qty - cartons) * ppc)) : 0 };
            };
            const orderQty = split(line.order_qty);
            const imsQty = split(line.ims_qty);
            if (orderQty.cartons || orderQty.pieces) order.push({skuCode, ...orderQty, value: Math.max(0, Number(line.order_value) || 0)});
            if (imsQty.cartons || imsQty.pieces) ims.push({skuCode, ...imsQty, value: Math.max(0, Number(line.ims_value) || 0)});
          }
          return [{ id: report.id, date: report.report_date, employeeId: unit.code || unit.id, employeeName: unit.name || unit.code || 'Sales Officer', order, ims, status: 'Approved', createdAt: report.approved_at || report.entered_at || report.report_date, updatedAt: report.approved_at || report.entered_at || report.report_date }];
        });
        if (alive) setCentralDashboardEntries(entries);
      } catch (error) {
        if (alive) {
          setCentralDashboardEntries([]);
          setCentralDashboardTargets([]);
          setCentralDashboardCalendar({});
          setCentralDashboardSkus([]);
          setDashboardDataError(error instanceof Error ? error.message : 'Could not load central Dashboard data from Supabase.');
        }
      } finally {
        if (alive) setDashboardDataLoading(false);
      }
    };
    void loadApprovedDashboardEntries();
    const refreshCentralDashboard = () => { void loadApprovedDashboardEntries(); };
    const channel = client.channel('dashboard-approved-sales-live')
      .on('postgres_changes',{event:'*',schema:'public',table:'sales_entry_reports'},refreshCentralDashboard)
      .on('postgres_changes',{event:'*',schema:'public',table:'monthly_targets'},refreshCentralDashboard)
      .on('postgres_changes',{event:'*',schema:'public',table:'sales_work_calendar'},refreshCentralDashboard)
      .subscribe();
    return () => { alive = false; void client.removeChannel(channel); };
  }, [authenticated, dashboardRevision, periodMonth, safeReportDate]);
  useEffect(() => {
    const refresh = () => setDashboardRevision(value => value + 1);
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('sms-work-calendar-updated', refresh);
    window.addEventListener('sms-monthly-targets-updated', refresh);
    return () => { window.removeEventListener('storage', refresh); window.removeEventListener('focus', refresh); window.removeEventListener('sms-work-calendar-updated', refresh); window.removeEventListener('sms-monthly-targets-updated', refresh); };
  }, []);
  useEffect(() => { setDashboardRevision(value => value + 1); }, [page]);

  useEffect(() => {
    localStorage.setItem('sms-font-size', String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    localStorage.setItem('sms-menu-zoom', String(menuZoom));
  }, [menuZoom]);

  useEffect(() => {
    localStorage.setItem('sms-theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('sms-custom-color', customColor);
  }, [customColor]);

  const chartDays = useMemo(() => {
    const [year, month] = periodMonth.split('-').map(Number);
    const count = new Date(year, month, 0).getDate();
    const byDate = new Map(dashboardSnapshot.dailySales.map(row => [row.date, row]));
    const statuses = centralDashboardCalendar;
    return Array.from({ length: count }, (_, index) => {
      const day = index + 1;
      const date = periodMonth + '-' + String(day).padStart(2, '0');
      const row = byDate.get(date);
      return { day, date, amount: displayUnit === 'Value' ? (row?.value ?? 0) : displayUnit === 'Piece' ? (row?.pieces ?? 0) : (row?.cartons ?? 0), cartons: row?.cartons ?? 0, status: statuses[date] };
    }).filter(day => day.status !== 'off');
  }, [periodMonth, dashboardSnapshot, dashboardRevision, displayUnit, centralDashboardCalendar]);
  const chartMax = useMemo(() => Math.max(...chartDays.map(d => d.amount), 1), [chartDays]);
  const dashboardQty = (value:number|null) => value === null ? '—' : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const dashboardSkus = centralDashboardSkus;
  const convertTargetTotal = (field: 'targetCartons' | 'achievedCartons' | 'balanceCartons') => dashboardTargetPerformance.byTarget.reduce((sum, row) => sum + convertCartons(Number(row[field]) || 0, dashboardSkus.find(s => s.code === row.skuCode), displayUnit), 0);
  const dashboardUnit = unitLabel(displayUnit);
  const dashboardTargetDisplay = convertTargetTotal('targetCartons');
  const dashboardAchievedDisplay = convertTargetTotal('achievedCartons');
  const dashboardBalanceDisplay = convertTargetTotal('balanceCartons');
  const dashboardLandingPct = dashboardTargetDisplay > 0 && dashboardTargetPerformance.elapsedWorkingDays > 0 && dashboardTargetPerformance.totalWorkingDays > 0
    ? ((dashboardAchievedDisplay / dashboardTargetPerformance.elapsedWorkingDays) * dashboardTargetPerformance.totalWorkingDays / dashboardTargetDisplay) * 100
    : null;
  const dashboardKpis = [
    { label: 'TARGET', value: dashboardQty(dashboardTargetDisplay) + ' ' + dashboardUnit, tone: 'blue' },
    { label: 'SALES', value: dashboardQty(dashboardAchievedDisplay) + ' ' + dashboardUnit, tone: 'green' },
    { label: 'BALANCE', value: dashboardQty(dashboardBalanceDisplay) + ' ' + dashboardUnit, tone: 'slate' },
    { label: 'ACH %', value: (dashboardTargetDisplay ? dashboardAchievedDisplay / dashboardTargetDisplay * 100 : 0).toFixed(1) + '%', tone: 'violet' },
    { label: 'ADT', value: dashboardQty(dashboardTargetPerformance.totalWorkingDays > 0 ? dashboardTargetDisplay / dashboardTargetPerformance.totalWorkingDays : null) + ' ' + dashboardUnit, tone: 'blue' },
    { label: 'ADS', value: dashboardQty(dashboardTargetPerformance.elapsedWorkingDays > 0 ? dashboardAchievedDisplay / dashboardTargetPerformance.elapsedWorkingDays : null) + ' ' + dashboardUnit, tone: 'green' },
    { label: 'RDT', value: dashboardQty(dashboardTargetPerformance.remainingWorkingDays > 0 ? Math.ceil(dashboardBalanceDisplay / dashboardTargetPerformance.remainingWorkingDays) : null) + ' ' + dashboardUnit + '/Day', tone: 'slate' },
    { label: 'LANDING', value: dashboardLandingPct === null || !Number.isFinite(dashboardLandingPct) ? '—' : dashboardLandingPct.toFixed(1) + '%', tone: 'violet' }
  ];
  const chartAxisLabels = [1, 0.75, 0.5, 0.25, 0].map(ratio => Math.round(chartMax * ratio).toLocaleString('en-US'));
  const isDashboard = page === 'Dashboard';

  if (!authReady) return <main className="login-screen"><div className="login-card">Loading secure session…</div></main>;
  if (pendingAssignment && authenticated) return <main className="login-screen"><section className="login-card"><div className="login-mark"><Users size={25}/></div><h1>Account Pending Assignment</h1><p>Your login is active, but your DB Point has not been assigned yet.</p><p>Please contact your administrator. Once your DB Point and access scope are assigned, sign in again to access the dashboard.</p><button className="login-submit" type="button" onClick={() => void logout()}>Logout</button></section></main>;
  if (passwordRecovery || !authenticated) return <LoginScreen recoveryMode={passwordRecovery} onPasswordUpdate={async password => { if (!supabase) throw new Error('Authentication is not configured.'); const { error } = await supabase.auth.updateUser({ password }); if (error) throw error; setPasswordRecovery(false); await supabase.auth.signOut(); }} onLogin={login} />;

  return (
    <div className="app-shell" data-theme={theme} style={{ '--app-font': fontSize + 'px', '--font-scale': String(fontSize / 8), '--accent-color': theme === 'custom' ? customColor : undefined, '--accent-contrast': getReadableTextColor(theme === 'custom' ? customColor : theme === 'rainbow' ? '#7952c7' : ({ ruby:'#d83b4b', emerald:'#159568', sunshine:'#d69b12', violet:'#7952c7', sunset:'#e87532', rose:'#d94f91', teal:'#078b91', midnight:'#344b70' } as Record<string,string>)[theme] || '#1769aa') } as React.CSSProperties}>
      <header className="dashboard-header">
        <div className="header-brand">
          <div className="brand-symbol"><svg className="sms-brand-art" viewBox="0 0 64 64" role="img" aria-label="Self Monitoring System logo"><circle cx="32" cy="32" r="25" fill="#ed1c24"/><path d="M8 34a25 25 0 0 1 44-16M5 39a29 29 0 0 0 52 7" fill="none" stroke="#159447" strokeWidth="7" strokeLinecap="round"/><path d="M14 43l13-12 9 6 16-20" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/><path d="M41 17h11v11" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
          {isFounder ? <div className="brand-copy founder-header-brand-copy"><h1>DASHBOARD</h1></div> : <div className="brand-copy"><h1>{page}</h1><span>{accountName} · {accountRole.replace(/_/g, " ")}{!supabase ? ' · LOCAL PREVIEW ONLY' : ''}</span></div>}
        </div>
        {isFounder && <div className="founder-header-identity" aria-label="Founder identity">
          <img src={`${import.meta.env.BASE_URL}founder-perves-profile.svg`} alt="Md Perves Hossain" />
          <div><strong>Md Perves Hossain</strong><span>CEO &amp; FOUNDER</span><small>PERVES IT FARM</small></div>
        </div>}
        {!isFounder && <label className="global-unit-control header-unit-center">DISPLAY UNIT <select aria-label="Global display unit" value={displayUnit} onChange={e => setDisplayUnit(e.target.value as 'Carton' | 'Piece' | 'Value')}><option value="Carton">Carton</option><option value="Piece">Piece</option><option value="Value">Value</option></select></label>}
        <div className="header-right">

          <DashboardClock visible={isDashboard || page === 'Founder Dashboard'} />
          <div className="page-navigation">
            <button type="button" className="page-back-button" onClick={goBackOnePage} disabled={pageStack.length <= 1 && page === 'Dashboard'} aria-label="Back to previous page">‹ Back</button>
            <button type="button" className="page-exit-button" onClick={requestExit}>Exit</button>
          </div>
          <div className="menu-anchor">
            <button className="menu-trigger" aria-label="Open main menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}><MoreVertical size={19}/></button>
            {menuOpen && <><button className="menu-dismiss" aria-label="Close menu" onClick={() => setMenuOpen(false)} /><div className="main-dropdown" style={{'--menu-zoom': String(menuZoom / 100)} as React.CSSProperties}
              onPointerMove={event => {
                const start = menuPointerStart.current;
                if (!start || start.pointerId !== event.pointerId) return;
                const dx = event.clientX - start.x;
                const dy = event.clientY - start.y;
                setMenuZoom(Math.min(140, Math.max(70, start.zoom + Math.round((dx + dy) / 3))));
              }}
              onPointerUp={event => { if (menuPointerStart.current?.pointerId === event.pointerId) menuPointerStart.current = null; }}
              onPointerCancel={() => { menuPointerStart.current = null; }}
              onTouchStart={event => {
                if (event.touches.length === 2) {
                  const dx = event.touches[0].clientX - event.touches[1].clientX;
                  const dy = event.touches[0].clientY - event.touches[1].clientY;
                  menuPinchStart.current = { distance: Math.hypot(dx, dy), zoom: menuZoom };
                }
              }}
              onTouchMove={event => {
                if (event.touches.length === 2 && menuPinchStart.current) {
                  event.preventDefault();
                  const dx = event.touches[0].clientX - event.touches[1].clientX;
                  const dy = event.touches[0].clientY - event.touches[1].clientY;
                  const distance = Math.hypot(dx, dy);
                  const nextZoom = Math.round((menuPinchStart.current.zoom * distance / Math.max(1, menuPinchStart.current.distance)) / 2) * 2;
                  setMenuZoom(Math.min(140, Math.max(70, nextZoom)));
                }
              }}
              onTouchEnd={event => { if (event.touches.length < 2) menuPinchStart.current = null; }}
              onTouchCancel={() => { menuPinchStart.current = null; }}>
              <div className="dropdown-heading">
                <span>MAIN MENU</span><small>FIXED POSITION</small>
              </div>
              <button type="button" className="menu-zoom-toggle" aria-expanded={menuZoomControlsOpen} aria-controls="main-menu-zoom-controls" onClick={() => setMenuZoomControlsOpen(value => !value)}>
                <span>MENU ZOOM</span><span className="menu-zoom-toggle-value">{menuZoom}%</span>{menuZoomControlsOpen ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
              </button>
              {menuZoomControlsOpen && <div id="main-menu-zoom-controls" className="menu-zoom-control-panel">
                <div className="menu-zoom-controls" role="group" aria-label="Menu zoom controls">
                  <button type="button" aria-label="Zoom out menu" title="Zoom out" disabled={menuZoom <= 70} onClick={() => setMenuZoom(value => Math.max(70, value - 10))}>−</button>
                  <strong aria-live="polite">{menuZoom}%</strong>
                  <button type="button" aria-label="Zoom in menu" title="Zoom in" disabled={menuZoom >= 140} onClick={() => setMenuZoom(value => Math.min(140, value + 10))}>+</button>
                  <button type="button" className="menu-zoom-reset" onClick={() => setMenuZoom(100)}>RESET</button>
                </div>
                <label className="menu-zoom-slider">
                  <span>DRAG TO ZOOM</span>
                  <input type="range" min="70" max="140" step="1" value={menuZoom} aria-label="Menu zoom slider" onChange={event => setMenuZoom(Number(event.target.value))}/>
                  <output>{menuZoom}%</output>
                </label>
              </div>}
              <div className="menu-category-filter">
                <button type="button" className="menu-category-filter-trigger" aria-expanded={categoryFilterOpen} onClick={() => setCategoryFilterOpen(value => !value)}>
                  <Filter size={14}/><span>FILTER</span><strong>{selectedMenuCategory}</strong><ChevronDown size={14} className={categoryFilterOpen ? 'filter-chevron open' : 'filter-chevron'}/>
                </button>
                {categoryFilterOpen && <div className="menu-category-options" role="group" aria-label="Filter main menu by category">
                  {menuCategories.filter(category => isFounder || category !== 'Supply Chain' || Boolean(supplyChainRole || canManageTeam)).map(category => <button type="button" key={category} className={'menu-category-option' + (selectedMenuCategory === category ? ' active' : '')} aria-pressed={selectedMenuCategory === category} onClick={() => {
                    setSelectedMenuCategory(category);
                    try { window.localStorage.setItem('sms-main-menu-category', category); } catch {}
                    setExpandedMenu(null);
                    setCategoryFilterOpen(false);
                  }}>{category}{selectedMenuCategory === category && <span>✓</span>}</button>)}
                </div>}
              </div>
              <div className="menu-sections-list">
                {menuSections.filter(section => categorySectionMap[selectedMenuCategory].includes(section.label)).map(section => {
                  const SectionIcon = section.icon;
                  const isDirectPage = section.label === 'AI Business Intelligence';
                  if (isDirectPage && !allowedPanels.includes('AI Business Intelligence') && !isAdminRole) return null;
                  const visibleChildren = isDirectPage ? [] : section.children.filter(child => isFounder ? true : child.page === 'Founder Dashboard' ? isFounder : child.page === 'Distribution Setup' ? canManageDistributionSetup : section.label === 'Supply Chain Management' ? (child.label === 'Master Data Import' ? ['admin_department','distribution_manager'].includes(supplyChainRole || '') : Boolean(supplyChainRole && child.roles?.includes(supplyChainRole))) : child.page === 'Panel Access' ? canManagePermissions : child.page === 'Audit Trail' ? isAdminRole && allowedPanels.includes('Audit Trail') : (panelAccess[roleKey]?.includes('__granular__') ? panelAccess[roleKey]?.includes(child.label) : allowedPanels.includes(child.page)));
                  if (!isDirectPage && !visibleChildren.length) return null;
                  const expanded = expandedMenu === section.label;
                  return <section className={'menu-section' + (expanded ? ' expanded' : '')} key={section.label} style={{'--menu-color':section.color} as React.CSSProperties}>
                    <button type="button" className="menu-parent" aria-expanded={isDirectPage ? undefined : expanded} onClick={() => {if(isDirectPage){setMenuOpen(false);setExpandedMenu(null);setPage('AI Business Intelligence');}else setExpandedMenu(expanded ? null : section.label);}}>
                      <span className="menu-parent-icon"><SectionIcon size={16} strokeWidth={2.5}/></span><span className="menu-parent-label">{section.label}</span>{!isDirectPage&&<ChevronDown className="menu-parent-chevron" size={15}/>}
                    </button>
                    {!isDirectPage&&expanded && <div className="menu-subitems">{visibleChildren.map(child => <button type="button" key={child.label} className="menu-subitem" style={{'--submenu-color':child.color} as React.CSSProperties} onClick={() => {try{window.localStorage.setItem('sms-active-submenu-name', child.label);}catch{}window.dispatchEvent(new CustomEvent('sms-active-submenu-updated',{detail:child.label}));if(section.label === 'Settings') setSettingsSection(child.label);setMenuOpen(false);setExpandedMenu(null);setPage(child.page);}}>
                      <span className="menu-subitem-dot"/><span>{child.label}</span><span className="menu-subitem-arrow">›</span>
                    </button>)}</div>}
                  </section>;
                })}
              </div>
              <div className="menu-utility-actions">
                <button type="button" onClick={() => {setSettingsSection('My Profile');setMenuOpen(false);setPage('Settings');}}><UserRound size={14}/><span>My Profile</span></button>
                {canManagePermissions && <button type="button" onClick={() => {setMenuOpen(false);setPage('Panel Access');}}><ShieldCheck size={14}/><span>Panel Access</span></button>}
                <button type="button" className={'message-inbox-button' + (unreadNotificationCount > 0 && notificationAlertActive ? ' has-new-notifications' : '')} onClick={openNotificationInbox} aria-label={`Open Message Inbox, ${unreadNotificationCount} unread notifications`} title="Message Inbox">
                  <MessageCycleIcon size={27} strokeWidth={2.6}/>
                  {unreadNotificationCount > 0 && <span className="message-inbox-badge">{unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}</span>}
                </button>
                                <button type="button" className="logout-item" onClick={() => {setMenuOpen(false);void logout();}}><LogOut size={14}/><span>Logout</span></button>
              </div>
              <button type="button" className="menu-resize-handle" aria-label="Drag to resize menu zoom" title="Drag to resize / zoom"
                onPointerDown={event => {
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  menuPointerStart.current = { pointerId: event.pointerId, mode: 'resize', x: event.clientX, y: event.clientY, zoom: menuZoom };
                }}><span/></button>
            </div></>}
          </div>
        </div>
      </header>

      {requiresPhoneDevice && deviceGateLoading && !['IMS Device Registration','IMS Approval Monitor'].includes(page) ? <main className="dashboard-content"><section className="empty-state">Checking approved phone registration…</section></main> : requiresPhoneDevice && !deviceAuthorized && !['IMS Device Registration','IMS Approval Monitor'].includes(page) ? <IMSDeviceRegistration /> : page === 'Panel Access' && canManagePermissions ? <main className="secondary-page permission-page">
        <section className="permission-head"><div><h2>Central Access Control Panel</h2><p>Configure each job role by menu, submenu, ribbon/function and action. Founder / System Owner access is permanently unrestricted and cannot be reduced by job-role settings.</p></div><span className="permission-local-tag">{supabase ? "CENTRAL DATABASE CONFIGURATION" : "LOCAL PREVIEW CONFIGURATION"}</span></section>
        <section className="permission-role-bar">
          <label>SELECT ROLE<select value={selectedPermissionRole} onChange={e=>setSelectedPermissionRole(e.target.value)}>{panelRoles.map(role=><option key={role} value={role}>{role==='sales_officer'?'SO':role.replace(/_/g,' ').toUpperCase()}</option>)}</select></label>
          <div className="permission-scope"><span>MAXIMUM DATA SCOPE</span><strong>{roleScopes[selectedPermissionRole]}</strong></div>
        </section>
        <section className="permission-table-panel">
          <div className="permission-table-wrap"><table className="permission-table"><thead><tr><th>MODULE / PANEL</th><th>VIEW</th>{permissionActions.map(action=><th key={action}>{action.toUpperCase()}</th>)}<th>DATA SCOPE</th></tr></thead>
            <tbody>{accessCatalog.map(panel=>{
              const technicalLock=selectedPermissionRole==='system_admin';
              return <tr key={panel}>
                <td><strong>{panel}</strong></td>
                <td><input type="checkbox" aria-label={selectedPermissionRole+' '+panel+' view'} disabled={technicalLock} checked={selectedPermissionRole==='system_admin' ? (panelAccess[selectedPermissionRole]||[]).includes(panel) : (panelAccess[selectedPermissionRole]||[]).includes(panel)} onChange={e=>savePanelAccess(selectedPermissionRole,panel,e.target.checked)}/></td>
                {permissionActions.map(action=><td key={action}><input type="checkbox" aria-label={selectedPermissionRole+' '+panel+' '+action} disabled={technicalLock} checked={Boolean(permissionMatrix[selectedPermissionRole]?.[panel]?.[action])} onChange={e=>saveActionPermission(selectedPermissionRole,panel,action,e.target.checked)}/></td>)}
                <td><span className="permission-scope-chip">{roleScopes[selectedPermissionRole]}</span></td>
              </tr>;
            })}</tbody>
          </table></div>
          <div className="permission-legend"><span><i className="permission-dot allowed"/> Enabled</span><span><i className="permission-dot denied"/> Disabled</span><span>Founder / System Owner has unrestricted access. Other roles follow the selections above.</span></div>
        </section>
        <section className="permission-guidance"><strong>Hierarchy &amp; Team Management Rules</strong><ul>
          <li>SO: own records only.</li><li>ASM: assigned Area and its subordinate SOs only.</li><li>RSM: assigned Region and its Areas only.</li><li>Zone Manager: assigned Zone and its Regions only.</li><li>National Admin: Bangladesh business data. Super Admin / Founder: unrestricted System Owner access across all modules.</li>
          <li>ASM may create or edit SO directory records only when those actions are enabled, and only inside the assigned Area. They cannot change role assignments, expand their scope or grant permissions to others.</li>
        </ul></section>
        <p className="permission-security-note">Permission settings are centrally stored. Action-level enforcement across every module and server-side data operation is a separate security phase; this screen alone is not a security boundary.</p>
      </main> : page === 'Founder Dashboard' ? (isFounder ? <FounderDashboard onNavigate={(target) => setPage(target as PageName)} /> : <main className="dashboard-content"><section className="empty-state">Founder access is required.</section></main>) : page === 'Audit Trail' ? (isAdminRole ? <AuditTrail /> : <main className="dashboard-content"><section className="empty-state">Administrator access is required to view Audit Trail.</section></main>) : isDashboard ? (isFounder ? <FounderDashboard onNavigate={(target) => setPage(target as PageName)} /> : <main className="dashboard-content">
        <ExportScopeFilters rows={dashboardScopedRows} optionRows={dashboardDirectory} value={dashboardScope} onChange={setDashboardScope} onShow={() => { setAppliedDashboardScope(dashboardScope); setAppliedDashboardFromDate(dashboardFromDate); setAppliedDashboardToDate(dashboardToDate); }} summaryText={dashboardFromDate + " to " + dashboardToDate} defaultCollapsed><div className="dashboard-report-date-filters"><label>From Date<input type="date" value={dashboardFromDate} onChange={e=>setDashboardFromDate(e.target.value)} /></label><label>To Date<input type="date" value={dashboardToDate} min={dashboardFromDate} onChange={e=>setDashboardToDate(e.target.value)} /></label></div></ExportScopeFilters>
        <section className="overview-section">
          <div className="section-heading">
            <div className="section-title"><CalendarDays size={16}/><h2>Monthly Overview</h2></div>
            <div className="dashboard-period-controls"><label className="period-select"><select value={period} onChange={e => { const next=e.target.value; setPeriod(next); const d=new Date(next+' 1'); const ym=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); const end=ym+'-'+String(new Date(d.getFullYear(),d.getMonth()+1,0).getDate()).padStart(2,'0'); const today=new Date().toLocaleDateString('en-CA'); setReportDate(today<ym+'-01'?ym+'-01':today>end?end:today); }}>{[0,1,2,3,4,5,6].map(offset => { const date = new Date(); date.setMonth(date.getMonth() - offset); return <option key={offset}>{date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</option>; })}</select><ChevronDown size={13}/></label><label className="dashboard-report-date">Report Date<input type="date" min={monthStart} max={monthEnd} value={safeReportDate} onChange={e=>setReportDate(e.target.value)}/></label></div>
          </div>
          <div className="kpi-grid">
            {dashboardKpis.map(item => <article className={'kpi-card ' + item.tone} key={item.label}>
              <span>{item.label}</span><strong>{item.value}</strong>
            </article>)}
          </div>
        </section>

        <section className="dashboard-activity-strip" aria-label="Approved Order and IMS summary">
          <article><span>ORDER {dashboardUnit.toUpperCase()}</span><strong>{(displayUnit === 'Value' ? dashboardSnapshot.orderValue : displayUnit === 'Piece' ? dashboardSnapshot.orderPieces : dashboardSnapshot.orderCartons).toLocaleString('en-US',{maximumFractionDigits:2})}</strong><small>Approved Order quantity · {dashboardUnit}</small></article>
          <article><span>ORDER VALUE</span><strong>৳ {dashboardSnapshot.orderValue.toLocaleString('en-US',{maximumFractionDigits:2})}</strong><small>TP Rate priority</small></article>
          <article><span>IMS {dashboardUnit.toUpperCase()}</span><strong>{(displayUnit === 'Value' ? dashboardSnapshot.imsValue : displayUnit === 'Piece' ? dashboardSnapshot.imsPieces : dashboardSnapshot.imsCartons).toLocaleString('en-US',{maximumFractionDigits:2})}</strong><small>Approved IMS quantity · {dashboardUnit}</small></article>
          <article><span>NON-EXECUTION</span><strong>{(displayUnit === 'Value' ? Math.max(0,dashboardSnapshot.orderValue-dashboardSnapshot.imsValue) : displayUnit === 'Piece' ? dashboardSnapshot.nonExecutionPieces : dashboardSnapshot.nonExecutionCartons).toLocaleString('en-US',{maximumFractionDigits:2})} {dashboardUnit}</strong><small>{dashboardSnapshot.nonExecutionRate.toFixed(2)}% of Order</small></article>
        </section>

        <section className="performance-section">
          <div className="section-heading performance-heading">
            <div className="section-title"><Activity size={17}/><h2>Daily Performance</h2></div>
            <span className="chart-period">{period}</span>
          </div>
          <div className="chart-subtitle">Daily IMS {displayUnit === 'Value' ? 'Value (BDT)' : displayUnit === 'Piece' ? 'Pieces' : 'Cartons'} <span>· {dashboardSnapshot.recordCount} approved records</span></div>
          <div className="chart-area">
            <div className="y-axis">{chartAxisLabels.map((label, index) => <span key={index}>{label}</span>)}</div>
            <div className="chart-scroll"><div className="bar-chart">
              {chartDays.map(d => <div className="bar-column" key={d.day}>
                <span className="bar-value">{d.amount.toLocaleString('en-US')}</span>
                <div className="bar-track"><div className="sales-bar" style={{ height: (d.amount / chartMax * 100) + '%' }} /></div>
                <span className="bar-day">{d.day}</span>
              </div>)}
            </div></div>
          </div>
        </section>

        <section className="dashboard-self-monitoring" aria-label="Self Monitoring Analysis">
          <div className="dashboard-self-monitoring-heading">
            <div><strong>SELF MONITORING ANALYSIS</strong><span>SKU status overview · {appliedDashboardFromDate} to {appliedDashboardToDate}</span></div>
            <button type="button" onClick={() => setPage("Self Monitoring Analysis")}>VIEW ANALYSIS</button>
          </div>
          <div className="dashboard-status-columns">
            <div className="dashboard-status-group achievement-group">
              <strong className="dashboard-status-group-title">ACHIEVEMENT BASED</strong>
              <div className="dashboard-self-monitoring-grid achievement-grid">
                {(['GREEN', 'RED'] as const).map(status => <button type="button" key={status} className={'dashboard-status-card status-' + status.toLowerCase()} aria-label={'View Achievement ' + status + ' SKU list'} aria-haspopup="dialog" onClick={() => setSelectedSkuStatus(('ACHIEVEMENT_' + status) as 'ACHIEVEMENT_RED' | 'ACHIEVEMENT_GREEN')}>
                  <span className="dashboard-status-lights" aria-hidden="true">{Array.from({length:5},(_,i)=><i className="dashboard-status-light" key={i}/>)}</span>
                  <strong>{dashboardSelfMonitoring.achievementSku[status]}</strong><b>{status}</b><small>ACHIEVEMENT · SKU</small>
                </button>)}
              </div>
            </div>
            <div className="dashboard-status-group landing-group">
              <strong className="dashboard-status-group-title">LANDING BASED</strong>
              <div className="dashboard-self-monitoring-grid landing-grid">
                {(['RED', 'ORANGE', 'GREEN'] as const).map(status => <button type="button" key={status} className={'dashboard-status-card status-' + status.toLowerCase()} aria-label={'View Landing ' + status + ' SKU list'} aria-haspopup="dialog" onClick={() => setSelectedSkuStatus(status)}>
                  <span className="dashboard-status-lights" aria-hidden="true">{Array.from({length:5},(_,i)=><i className="dashboard-status-light" key={i}/>)}</span>
                  <strong>{dashboardSelfMonitoring.sku[status]}</strong><b>{status}</b><small>LANDING · SKU</small>
                </button>)}
              </div>
            </div>
          </div>
          <div className="dashboard-status-subcounts">
            <span>Category <b>R {dashboardSelfMonitoring.category.RED}</b> · <b>O {dashboardSelfMonitoring.category.ORANGE}</b> · <b>G {dashboardSelfMonitoring.category.GREEN}</b></span>
            <span>Sub Category <b>R {dashboardSelfMonitoring.subcategory.RED}</b> · <b>O {dashboardSelfMonitoring.subcategory.ORANGE}</b> · <b>G {dashboardSelfMonitoring.subcategory.GREEN}</b></span>
          </div>
          <div className="dashboard-status-total">TOTAL SKU <strong>{dashboardSelfMonitoring.sku.TOTAL}</strong></div>
        </section>
        {selectedSkuStatus && <div className="dashboard-sku-list-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setSelectedSkuStatus(null); }}>
            <section className={'dashboard-sku-list-dialog status-' + (selectedSkuStatus.startsWith('ACHIEVEMENT_') ? selectedSkuStatus.slice(12) : selectedSkuStatus).toLowerCase()} role="dialog" aria-modal="true" aria-labelledby="dashboard-sku-list-title">
              <header><div><strong id="dashboard-sku-list-title">{selectedSkuStatus.startsWith('ACHIEVEMENT_') ? selectedSkuStatus.slice(12) : selectedSkuStatus} SKU LIST</strong><span>{dashboardSelfMonitoring.skuItems.filter(item => selectedSkuStatus.startsWith('ACHIEVEMENT_') ? item.achievementStatus === selectedSkuStatus.slice(12) : item.status === selectedSkuStatus).length} matching SKUs · {appliedDashboardFromDate} to {appliedDashboardToDate}</span></div><button type="button" aria-label="Close SKU list" onClick={() => setSelectedSkuStatus(null)}>×</button></header>
              <div className="dashboard-sku-list-scroll"><div className="dashboard-sku-list-columns"><span>SKU NAME</span><span>MONTHLY TARGET ({dashboardUnit.toUpperCase()})</span><span>IMS TILL NOW ({dashboardUnit.toUpperCase()})</span><span>ACHIEVEMENT IN %</span><span>MONTH LANDING IN %</span></div>
              <div className="dashboard-sku-list-body">{dashboardSelfMonitoring.skuItems.filter(item => selectedSkuStatus.startsWith('ACHIEVEMENT_') ? item.achievementStatus === selectedSkuStatus.slice(12) : item.status === selectedSkuStatus).map(item => { const sku = dashboardSkus.find(row => row.code === item.code); return <div className="dashboard-sku-list-row" key={item.code}><strong>{item.name}</strong><span className="dashboard-sku-list-number">{dashboardQty(convertCartons(item.targetCartons, sku, displayUnit))}</span><span className="dashboard-sku-list-number">{dashboardQty(convertCartons(item.achievedCartons, sku, displayUnit))}</span><span className="dashboard-sku-list-number">{item.achievementPct === null ? "—" : item.achievementPct.toFixed(1) + "%"}</span><span className="dashboard-sku-list-number">{item.landingPct === null ? "—" : item.landingPct.toFixed(1) + "%"}</span></div>; })}{dashboardSelfMonitoring.skuItems.every(item => selectedSkuStatus.startsWith('ACHIEVEMENT_') ? item.achievementStatus !== selectedSkuStatus.slice(12) : item.status !== selectedSkuStatus) && <p className="dashboard-sku-list-empty">No {selectedSkuStatus} SKUs found for the selected filters and date range.</p>}</div></div>
            </section>
          </div>}
        <section className="sms-tv-shell" aria-label="SMS TV live sales and SKU trends">
          <header className="sms-tv-header">
            <div className="sms-tv-brand">
              <span className="sms-tv-brand-mark" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="25" fill="#ed1c24"/><path d="M8 34a25 25 0 0 1 44-16M5 39a29 29 0 0 0 52 7" fill="none" stroke="#159447" strokeWidth="7" strokeLinecap="round"/><path d="M14 43l13-12 9 6 16-20" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/><path d="M41 17h11v11" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
              <span className="sms-tv-brand-divider" />
              <span className="sms-tv-title"><strong>SMS TV</strong><small>SALES MONITORING SYSTEM</small></span>
            </div>
            <div className="sms-tv-region"><div className="sms-tv-region-title"><strong>ড্যাশবোর্ড লাইভ সম্প্রচার</strong><button type="button" className={`sms-tv-filter-trigger ${broadcastFilterOpen?'is-open':''}`} aria-label="Ranking Filter খুলুন" aria-expanded={broadcastFilterOpen} onClick={()=>setBroadcastFilterOpen(value=>!value)}><ChevronDown size={13}/><ChevronDown size={13}/><ChevronDown size={13}/></button></div><span>{accountName} · {period}</span></div>
            <div className="sms-tv-rotating-logo" aria-label="লাল-সবুজ SMS লোগো ৪ সেকেন্ডে একবার ৩৬০ ডিগ্রি ঘোরে"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="25" fill="#ed1c24"/><path d="M8 34a25 25 0 0 1 44-16M5 39a29 29 0 0 0 52 7" fill="none" stroke="#159447" strokeWidth="7" strokeLinecap="round"/><path d="M14 43l13-12 9 6 16-20" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/><path d="M41 17h11v11" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
          </header>
          {broadcastFilterOpen && <section className="sms-tv-filter-dialog" role="dialog" aria-label="র‍্যাঙ্কিং রিপোর্ট নির্বাচন">
            <div className="sms-tv-filter-dialog-title"><strong>র‍্যাঙ্কিং রিপোর্ট নির্বাচন</strong><button type="button" aria-label="বন্ধ করুন" onClick={()=>setBroadcastFilterOpen(false)}><X size={14}/></button></div>
            <div className="sms-tv-filter-menu" role="menu" aria-label="Ranking নির্বাচন">
              {([{key:'sku',label:'SKU Ranking'},{key:'so',label:'SO Ranking'},{key:'asm',label:'ASM Ranking'},{key:'rsm',label:'RSM Ranking'}] as const).filter(option=>isFounder||accountRole==='development_admin_preview'||accountRole==='admin'||accountRole==='national_admin'||option.key==='sku'||option.key==='so'||(option.key==='asm'&&(accountRole==='asm'||accountRole==='region_manager'))||(option.key==='rsm'&&accountRole==='region_manager')).map(option=><button type="button" role="menuitem" className={broadcastCategory===option.key?'active':''} key={option.key} onClick={()=>{setBroadcastCategory(option.key);setBroadcastFilterOpen(false);}}>{option.label}{broadcastCategory===option.key&&<span>✓</span>}</button>)}
            </div>
          </section>}
          <div className="sms-tv-ticker" role="status" aria-label="লাইভ ব্যবসায়িক তথ্য">
            <strong><i /> লাইভ</strong>
            <div className="sms-tv-ticker-window"><div className="sms-tv-ticker-track">
              <span>নির্বাচিত সময়ের অনুমোদিত অর্ডার: {dashboardSnapshot.orderValue.toLocaleString('bn-BD',{maximumFractionDigits:0})} টাকা</span><b>◆</b>
              <span>নির্বাচিত সময়ের অনুমোদিত আইএমএস: {dashboardSnapshot.imsValue.toLocaleString('bn-BD',{maximumFractionDigits:0})} টাকা</span><b>◆</b>
              <span>নন-এক্সিকিউশন: {dashboardSnapshot.nonExecutionRate.toLocaleString('bn-BD',{maximumFractionDigits:1})}%</span><b>◆</b>
              <span>মোট অনুমোদিত রেকর্ড: {dashboardSnapshot.recordCount.toLocaleString('bn-BD')}</span><b>◆</b>
              <span>নির্বাচিত সময়: {appliedDashboardFromDate} থেকে {appliedDashboardToDate}</span>
            </div></div>
          </div>
          <div className="sms-tv-screen-heading sms-tv-screen-heading-filter">
            <span>বিক্রয় প্রবণতা ও পারফরম্যান্স বিশ্লেষণ</span>
            
            <small>অনুমোদিত ডেটা · {dashboardUnit}</small>
          </div>
          <div className="sms-tv-live-analysis" aria-live="polite">
            {broadcastCategory==='sku'?<><strong>SKU বিক্রয় বিশ্লেষণ</strong><span>নির্বাচিত Reporting Date অনুযায়ী সর্বোচ্চ ও সর্বনিম্ন SKU বিক্রয় দেখানো হচ্ছে।</span>{dashboardSnapshot.topSku[0]&&<p><Heart size={13} fill="currentColor"/> TOP 1 SKU {dashboardSnapshot.topSku[0].name} — অভিনন্দন ও স্বাগতম!</p>}{dashboardSnapshot.bottomSku[0]&&<p className="warning">সতর্কবার্তা: BELOW 1 SKU {dashboardSnapshot.bottomSku[0].name} — বিক্রয় বৃদ্ধিতে বিশেষ উদ্যোগ নিন।</p>}</>:broadcastCategory==='so'?<><strong>SO পারফরম্যান্স বিশ্লেষণ</strong><span>সেরা SO-কে অভিনন্দন ও সর্বনিম্ন অর্জনকারী SO-কে উন্নতির জন্য সতর্ক করা হচ্ছে।</span>{broadcastRankings.soTop[0]&&<p><Heart size={13} fill="currentColor"/> স্বাগতম ও অভিনন্দন, {broadcastRankings.soTop[0].name} — অসাধারণ অর্জনের জন্য ভালোবাসা।</p>}{broadcastRankings.soBottom[0]&&<p className="warning">সতর্কবার্তা: {broadcastRankings.soBottom[0].name}, আপনার অর্জন উন্নত করতে দ্রুত কার্যকর পদক্ষেপ নিন।</p>}</>:broadcastCategory==='asm'?<><strong>ASM পারফরম্যান্স বিশ্লেষণ</strong><span>ASM-দের Achievement ও IMS Value অনুযায়ী তুলনা করা হচ্ছে।</span>{broadcastRankings.asmTop[0]&&<p><Heart size={13} fill="currentColor"/> অভিনন্দন ও স্বাগতম, {broadcastRankings.asmTop[0].name}।</p>}{broadcastRankings.asmBottom[0]&&<p className="warning">সতর্কবার্তা: {broadcastRankings.asmBottom[0].name}, আপনার Area-এর পারফরম্যান্সে বিশেষ মনোযোগ দিন।</p>}</>:<><strong>RSM পারফরম্যান্স বিশ্লেষণ</strong><span>Regional RSM Ranking অনুযায়ী পারফরম্যান্স বিশ্লেষণ।</span>{broadcastRankings.rsmTop[0]&&<p><Heart size={13} fill="currentColor"/> অভিনন্দন, {broadcastRankings.rsmTop[0].name}।</p>}{broadcastRankings.rsmBottom[0]&&<p className="warning">সতর্কবার্তা: {broadcastRankings.rsmBottom[0].name}, দ্রুত উন্নয়নমূলক পদক্ষেপ নিন।</p>}</>}
          </div>
          <div className="sms-tv-ranking-grid">
            {broadcastCategory==='sku'&&<><BroadcastSkuPanel title="▲ TOP 10 SKU · সর্বোচ্চ বিক্রয়" items={dashboardSnapshot.topSku} tone="top"/><BroadcastSkuPanel title="▼ BELOW 10 SKU · সর্বনিম্ন বিক্রয়" items={dashboardSnapshot.bottomSku} tone="bottom"/></>}
            {broadcastCategory==='so'&&<><BroadcastRankPanel title="▲ TOP 10 SO" items={broadcastRankings.soTop} onSelect={setBroadcastEmployee}/><BroadcastRankPanel title="▼ BELOW 10 SO" items={broadcastRankings.soBottom} onSelect={setBroadcastEmployee}/></>}
            {broadcastCategory==='asm'&&<><BroadcastRankPanel title="▲ TOP 10 ASM" items={broadcastRankings.asmTop} onSelect={setBroadcastEmployee}/><BroadcastRankPanel title="▼ BELOW 10 ASM" items={broadcastRankings.asmBottom} onSelect={setBroadcastEmployee}/></>}
            {broadcastCategory==='rsm'&&<><BroadcastRankPanel title="▲ TOP 10 RSM" items={broadcastRankings.rsmTop} limit={10} onSelect={setBroadcastEmployee}/><BroadcastRankPanel title="▼ BELOW 10 RSM" items={broadcastRankings.rsmBottom} limit={10} onSelect={setBroadcastEmployee}/></>}
          </div>
          {broadcastEmployee&&<BroadcastEmployeeDialog employee={broadcastEmployee} rows={broadcastEmployeeDetails} onClose={()=>setBroadcastEmployee(null)}/>}
          <footer className="sms-tv-footer"><span>লাল-সবুজের SMS · Self Monitoring System</span><span>{dashboardDataLoading ? 'তথ্য হালনাগাদ হচ্ছে…' : dashboardDataError ? 'তথ্য আপডেট করা যায়নি' : 'শুধু অনুমোদিত তথ্য প্রদর্শিত হচ্ছে'}</span></footer>
        </section>
        <footer className="dashboard-footer"><span>Self Monitoring System</span><span>© 2026 Self Monitoring System. All rights reserved.</span></footer>
        <p className="demo-note">{dashboardDataLoading ? 'Loading approved Order and IMS records from Central Supabase…' : dashboardDataError ? 'Dashboard data could not be refreshed: ' + dashboardDataError : 'Central Supabase · Approved records only. Pending drafts and unapproved submissions are excluded.'} Quantity cards and trends follow the selected global display unit; target input remains carton-based. ADT, ADS and RDT use the selected reporting calendar. {dashboardTargetPerformance.byTarget.length===0?'No monthly SO + SKU targets have been entered for this month yet.':''} {dashboardTargetError ? 'Central monthly targets could not be loaded: ' + dashboardTargetError : ''} {dashboardSnapshot.recordCount === 0 && !dashboardDataLoading && !dashboardDataError ? 'No approved entries are available for this month yet.' : ''}</p>
      </main>) : <main className={page === 'AI Business Intelligence' ? 'secondary-page ai-bi-full-page' : 'secondary-page'}>
        {page === 'Distribution Setup' ? (canManageDistributionSetup ? <DistributionSetup /> : <section className="coming-panel"><h2>Access Restricted</h2><p>Only System Admin and Admin Department can access Distribution Setup.</p></section>) : page === 'Supply Chain Management' ? <SupplyChainManagement role={supplyChainRole} companyId={supplyChainCompanyId} concernId={supplyChainConcernId} canManageMasterData={canManageTeam} isSystemOwner={isFounder} /> : page === 'Daily Sales Report' ? <CentralDailySalesReport permissions={roleKey === 'admin' || roleKey === 'development_admin_preview' ? { create: true, edit: true, delete: true, approve: true, return: true, export: true, download: true } : (permissionMatrix[roleKey]?.['Daily Sales Report'] || {})} /> : page === 'Lifting Entry' ? <TradePromotion role={accountRole} accountName={accountName} designation={accountRole} /> : page === 'SKU & Stock' ? <><CentralSkuSync /><SKUStock /></> : page === 'Work Calendar' ? <WorkCalendar canManage={canManageCalendar} /> : page === 'Target & Achievement' ? <TargetAchievement canView={allowedPanels.includes('Target & Achievement')} permissions={roleKey === 'admin' ? {create:true,edit:true,delete:true,export:true,download:true} : (permissionMatrix[roleKey]?.['Target & Achievement'] || {})} /> : page === 'Self Monitoring Analysis' ? <SelfMonitoringAnalysis /> : page === 'AI Business Intelligence' ? <AIBusinessIntelligence entries={dashboardEntries} targets={centralDashboardTargets} skus={dashboardSkus} directory={dashboardDirectory} role={accountRole} accountName={accountName} /> : page === 'Notification Center' ? <NotificationCenter /> : page === 'IMS Backup & Recovery' ? <IMSBackupRecovery /> : page === 'IMS Dashboard' ? <IMSManagement /> : page === 'IMS Device Registration' ? <IMSDeviceRegistration /> : page === 'IMS Device Management' ? <IMSDeviceManagement view="management" /> : page === 'IMS Device Monitor' ? <IMSManagement view="monitor" /> : page === 'IMS Approval Monitor' ? <IMSDeviceManagement view="approvals" /> : page === 'IMS Voice Alert' ? <IMSObservability view="voice" /> : page === 'IMS Audit History' ? <IMSObservability view="audit" /> : page === 'IMS Device Alert Center' ? <IMSDeviceAlertCenter /> : page === 'IMS Device Security Review' ? <IMSDeviceSecurityReview /> : page === 'IMS Alert Escalation Policy' ? <IMSAlertEscalationPolicy /> : page === 'IMS Global Reminder Policy' ? <IMSGlobalReminderPolicy /> : page === 'IMS Reminder' ? <IMSReminderPolicy /> : page === 'Team Management' ? <TeamManagement canManage={canManageTeam} /> : page === 'Reports' ? <Reports /> : (page === 'Settings' || page === 'My Profile') ? <SettingsPage fontSize={fontSize} onFontSizeChange={setFontSize} theme={theme} onThemeChange={setTheme} customColor={customColor} onCustomColorChange={setCustomColor} canManageTeam={canManageTeam} isConcernAdmin={roleKey === 'concern_admin'} activeSection={page === 'My Profile' ? 'My Profile' : settingsSection} onSectionChange={setSettingsSection} onNavigateTeam={() => setPage('Team Management')} /> : <section className="coming-panel"><h2>{page}</h2><p>This section will be implemented in its development step.</p><button onClick={() => setPage('Dashboard')}>Back to Dashboard</button></section>}
      </main>}
      {showExitConfirm && <div className="sms-exit-overlay" role="dialog" aria-modal="true" aria-labelledby="sms-exit-title"><section className="sms-exit-dialog"><h2 id="sms-exit-title">Exit Self Monitoring System?</h2><p>Do you want to leave the app now?</p><div><button type="button" onClick={() => setShowExitConfirm(false)}>Cancel</button><button type="button" className="confirm-exit" onClick={confirmExit}>Exit App</button></div></section></div>}
      {exitNotice && <div className="sms-exit-notice" role="status">The browser may block automatic closing. You can now close this app tab/window.</div>}
    </div>
  );
}
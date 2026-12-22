import { exportFileName } from './domain/exportFileName';
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, RefreshCw } from 'lucide-react';
import * as XLSX from 'xlsx';
import { getCentralSkuMaster, type CentralSkuRecord } from './domain/skuMaster';
import { readMonthlyTargets, readWorkCalendarStatuses, type MonthlyTargetRow } from './domain/monthlyTargets';
import { readLocalOrderImsEntries, type LocalOrderImsEntry } from './domain/dashboardLocal';
import { useDisplayUnit, convertCartons, unitLabel } from './domain/displayUnit';
import ExportScopeFilters from './ExportScopeFilters';
import ReportExportActions from './ReportExportActions';
import { emptyExportScope, type ExportScopeSelection } from './domain/exportScope';
import { getReportingCycle, getWorkingDateBounds } from './domain/calculations';
import { supabase } from './lib/supabase';

type Metric = 'Today Sales' | 'Cumulative Sales' | 'RDT' | 'Ach in%' | 'Landing in%';
type Level = 'SO' | 'DB Point' | 'ASM' | 'RSM' | 'Zone Manager' | 'National';
type AnalysisTargetRow = MonthlyTargetRow & { soUnitId: string | null; dbPointUnitId: string; dbPointName: string; region: string; area: string; employeeId: string };
type TeamMember = { id: string; name: string; employeeId: string; role: string; zone: string; division: string; region: string; area: string; dbPoint: string; status: string };
const METRICS: Metric[] = ['Today Sales', 'Cumulative Sales', 'RDT', 'Ach in%', 'Landing in%'];
const TEAM_KEY = 'sms-team-directory-v3';
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const pct = (n: number | null) => n === null ? '—' : (n * 100).toFixed(1) + '%';
const today = () => new Date().toLocaleDateString('en-CA');
const dateLabel = (date: string) => new Date(date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
const dateRange = (start: string, end: string) => {
  const dates: string[] = [];
  const cursor = new Date(start + 'T12:00:00');
  const last = new Date(end + 'T12:00:00');
  while (cursor <= last) {
    dates.push(cursor.getFullYear() + '-' + String(cursor.getMonth() + 1).padStart(2, '0') + '-' + String(cursor.getDate()).padStart(2, '0'));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
};
const DEFAULT_TEAM: TeamMember[] = [
  { id: '1', name: 'Atikul Alam Rahat', employeeId: '5206', role: 'SO', zone: 'SOUTH ZONE', division: '', region: 'JASHORE', area: 'JASHORE SADAR', dbPoint: '', status: 'Active' },
  { id: '2', name: 'Shagor Ahmed', employeeId: '5207', role: 'SO', zone: 'SOUTH ZONE', division: '', region: 'JASHORE', area: 'GANGNI', dbPoint: '', status: 'Active' },
  { id: '4', name: 'Rahim Uddin', employeeId: '4102', role: 'ASM', zone: 'SOUTH ZONE', division: '', region: 'JASHORE', area: 'JASHORE SADAR', dbPoint: '', status: 'Active' },
  { id: '5', name: 'Karim Hasan', employeeId: '3101', role: 'RSM', zone: 'SOUTH ZONE', division: '', region: 'JASHORE', area: '—', dbPoint: '', status: 'Active' },
  { id: '6', name: 'Nusrat Jahan', employeeId: '2101', role: 'Zone Manager', zone: 'SOUTH ZONE', division: '', region: '—', area: '—', dbPoint: '', status: 'Active' },
];
const readTeam = (): TeamMember[] => {
  try { const raw = localStorage.getItem(TEAM_KEY); if (!raw) return DEFAULT_TEAM; const value = JSON.parse(raw); return Array.isArray(value) ? value : DEFAULT_TEAM; }
  catch { return DEFAULT_TEAM; }
};
const normalizeRole = (role: string): Level | '' => {
  const value = role.toLowerCase().replace(/[_-]/g, ' ');
  if (value === 'so' || value.includes('sales officer')) return 'SO';
  if (value === 'asm' || value.includes('area sales')) return 'ASM';
  if (value === 'rsm' || value.includes('regional sales')) return 'RSM';
  if (value.includes('zone')) return 'Zone Manager';
  if (value.includes('national')) return 'National';
  return '';
};
const sortText = (a: string, b: string) => a.localeCompare(b);

export default function SelfMonitoringAnalysis() {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [reportDate, setReportDate] = useState(today());
  const [level, setLevel] = useState<Level>('SO');
  const [selectedOwner, setSelectedOwner] = useState('');
  const [selectedUnit] = useDisplayUnit();
  const displayQty = (cartons:number, sku:CentralSkuRecord) => convertCartons(cartons, sku, selectedUnit);
  const displayUnitLabel = unitLabel(selectedUnit);
  const [targets, setTargets] = useState<AnalysisTargetRow[]>([]);
  const [targetLoading, setTargetLoading] = useState(Boolean(supabase));
  const [targetError, setTargetError] = useState('');
  const [entries, setEntries] = useState<LocalOrderImsEntry[]>(() => readLocalOrderImsEntries());
  const [salesError, setSalesError] = useState('');
  const [calendar, setCalendar] = useState(() => readWorkCalendarStatuses());
  const [skus, setSkus] = useState<CentralSkuRecord[]>(() => getCentralSkuMaster().filter(s => s.active));
  const [team, setTeam] = useState<TeamMember[]>(readTeam);
  const [teamLoading, setTeamLoading] = useState(Boolean(supabase));
  const [teamError, setTeamError] = useState('');
  const [scope,setScope]=useState<ExportScopeSelection>(emptyExportScope); const [reportReady,setReportReady]=useState(false); const [reportLoading,setReportLoading]=useState(false); const showReport=()=>{if(teamLoading||teamError||targetLoading||targetError){setReportReady(false);return;}setReportLoading(true);setReportReady(false);window.setTimeout(()=>{setReportReady(true);setReportLoading(false)},250)};
  const [sheetView, setSheetView] = useState<'REGISTER' | 'SUB CATEGORY' | 'CATEGORY'>('REGISTER');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const toggleGroup = (name: string) => setExpandedGroups(current => {
    const next = new Set(current);
    if (next.has(name)) next.delete(name); else next.add(name);
    return next;
  });

  const cycle = useMemo(() => getReportingCycle(month), [month]);
  const cycleDays = useMemo(() => dateRange(cycle.startDate, cycle.endDate).map(date => ({
    date, off: calendar[date] === 'off', working: calendar[date] === 'working'
  })), [cycle.startDate, cycle.endDate, calendar]);
  const workingDateBounds = useMemo(
    () => getWorkingDateBounds(cycle.startDate, cycle.endDate, calendar),
    [cycle.startDate, cycle.endDate, calendar],
  );
  const monthStart = workingDateBounds.startDate;
  const monthEnd = workingDateBounds.endDate;
  const safeDate = reportDate < monthStart ? monthStart : reportDate > monthEnd ? monthEnd : reportDate;
  const days = useMemo(
    () => cycleDays.filter(day => day.date >= monthStart && day.date <= monthEnd),
    [cycleDays, monthStart, monthEnd],
  );
  const currentDayIndex = days.findIndex(day => day.date === safeDate);

  const refresh = async () => {
    setReportReady(false);
    setEntries(readLocalOrderImsEntries());
    setCalendar(readWorkCalendarStatuses());
    setSkus(getCentralSkuMaster().filter(s => s.active));
    if (supabase) {
      setTeamLoading(true);
      setTargetLoading(true);
      setTeamError('');
      setTargetError('');
      const cycle = getReportingCycle(month);
      const targetReportDate = reportDate < cycle.startDate ? cycle.startDate : reportDate > cycle.endDate ? cycle.endDate : reportDate;
      const [teamResult, targetResult, reportsResult, unitsResult, skuIdsResult] = await Promise.all([
        supabase.from('team_directory').select('id,full_name,employee_id,designation,zone,division,region,area,db_point,account_status').order('employee_id'),
        supabase.rpc('target_achievement_report', { p_target_month: month + '-01', p_report_date: targetReportDate }),
        supabase.from('sales_entry_reports').select('id,so_unit_id,report_date,status,approved_at,entered_at,sales_entry_lines(sku_id,order_qty,ims_qty)').eq('status','approved').gte('report_date', cycle.startDate).lte('report_date', targetReportDate).order('report_date',{ascending:true}),
        supabase.from('org_units').select('id,code,name').eq('unit_type','so').eq('is_active',true),
        supabase.from('sku_items').select('id,sku_code'),
      ]);
      if (reportsResult.error || unitsResult.error || skuIdsResult.error) {
        setEntries([]);
        setSalesError((reportsResult.error || unitsResult.error || skuIdsResult.error)?.message || 'Approved central Order/IMS reports could not be loaded.');
      } else {
        const unitById = new Map((unitsResult.data || []).map((unit:any) => [unit.id, unit]));
        const skuById = new Map((skuIdsResult.data || []).map((sku:any) => [sku.id, sku.sku_code]));
        const ppcByCode = new Map(getCentralSkuMaster().map(sku => [sku.code, Math.max(0, Number(sku.piecesPerCarton) || 0)]));
        const approvedEntries: LocalOrderImsEntry[] = (reportsResult.data || []).flatMap((report:any) => {
          const unit:any = unitById.get(report.so_unit_id);
          if (!unit) return [];
          const ims:{skuCode:string;cartons:number;pieces:number}[] = [];
          for (const line of report.sales_entry_lines || []) {
            const skuCode = skuById.get(line.sku_id);
            if (!skuCode) continue;
            const ppc = ppcByCode.get(skuCode) || 0;
            const qty = Math.max(0, Number(line.ims_qty) || 0);
            const cartons = Math.floor(qty + 1e-9);
            const pieces = ppc > 0 ? Math.max(0, Math.round((qty - cartons) * ppc)) : 0;
            if (cartons || pieces) ims.push({skuCode,cartons,pieces});
          }
          return [{id:report.id,date:report.report_date,employeeId:String(unit.code || unit.id),employeeName:String(unit.name || unit.code || 'Sales Officer'),order:[],ims,status:'Approved',createdAt:report.approved_at || report.entered_at || report.report_date,updatedAt:report.approved_at || report.entered_at || report.report_date}];
        });
        setEntries(approvedEntries);
        setSalesError('');
      }
      if (teamResult.error) {
        setTeam([]);
        setTeamError(teamResult.error.message || 'Central Team Directory could not be loaded.');
      } else {
        const rows = (teamResult.data || []).map((row: any) => ({ id: String(row.id), name: String(row.full_name || ''), employeeId: String(row.employee_id || ''), role: String(row.designation || ''), zone: String(row.zone || '').trim().toUpperCase(), division: String(row.division || '').trim().toUpperCase(), region: String(row.region || '').trim().toUpperCase(), area: String(row.area || '').trim().toUpperCase(), dbPoint: String(row.db_point || '').trim(), status: String(row.account_status || 'Active') }));
        setTeam(rows);
        if (!rows.length) setTeamError('No Central Team Directory records are visible in your assigned scope.');
      }
      if (targetResult.error) {
        setTargets([]);
        setTargetError(targetResult.error.message || 'Central monthly targets could not be loaded.');
      } else {
        const rows = (targetResult.data || []).map((row: any): AnalysisTargetRow => {
          const employeeId = String(row.so_employee_id || '');
          const dbPointUnitId = String(row.db_point_unit_id || '');
          const dbPointName = String(row.db_point_name || '');
          return {
            id: String(row.target_id),
            month,
            soId: employeeId || 'DBPOINT:' + dbPointUnitId,
            soName: employeeId ? String(row.so_name || employeeId) : 'DB Point: ' + dbPointName,
            skuCode: String(row.sku_code || ''),
            skuName: String(row.sku_name || ''),
            targetCartons: Number(row.target_qty) || 0,
            soUnitId: row.so_unit_id ? String(row.so_unit_id) : null,
            dbPointUnitId,
            dbPointName,
            region: String(row.region_name || '').trim().toUpperCase(),
            area: String(row.area_name || '').trim().toUpperCase(),
            employeeId,
          };
        });
        setTargets(rows);
      }
      setTeamLoading(false);
      setTargetLoading(false);
    } else {
      setTargets(readMonthlyTargets().map(row => ({ ...row, soUnitId: null, dbPointUnitId: '', dbPointName: '', region: '', area: '', employeeId: row.soId })));
      setTeam(readTeam());
      setTeamError('');
      setTargetError('');
      setTeamLoading(false);
      setTargetLoading(false);
    }
  };
  useEffect(() => {
    void refresh();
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
  }, [month]);

  const activeTeam = team.filter(m => m.status.toLowerCase() === 'active');
  const levelOptions = useMemo(() => {
    if (level === 'National') return [{ id: 'ALL', name: 'National Total' }];
    if (level === 'DB Point') {
      const points = new Map<string, string>();
      for (const row of targets) if (row.dbPointUnitId) points.set(row.dbPointUnitId, row.dbPointName || row.dbPointUnitId);
      return Array.from(points, ([id, name]) => ({ id, name })).sort((a, b) => sortText(a.name, b.name));
    }
    return activeTeam.filter(m => normalizeRole(m.role) === level)
      .map(m => ({ id: m.employeeId, name: m.name + (m.role ? ' (' + m.role + ')' : '') + ' — ' + m.employeeId }))
      .sort((a, b) => sortText(a.name, b.name));
  }, [team, level, targets]);
  const activeOwner = level === 'National' ? 'ALL' : selectedOwner || levelOptions[0]?.id || '';
  const ownerMember = activeTeam.find(m => m.employeeId === activeOwner);
  const ownerDbPoint = targets.find(row => row.dbPointUnitId === activeOwner);
  const scopedMembers = useMemo(() => {
    if (level === 'SO') return activeTeam.filter(m => m.employeeId === activeOwner);
    if (level === 'DB Point') {
      const targetSoIds = new Set(targets.filter(row => row.dbPointUnitId === activeOwner && !row.soId.startsWith('DBPOINT:')).map(row => row.soId.trim()));
      return activeTeam.filter(m => normalizeRole(m.role) === 'SO' && (targetSoIds.has(m.employeeId.trim()) || (ownerDbPoint?.dbPointName && m.dbPoint.trim().toUpperCase() === ownerDbPoint.dbPointName.trim().toUpperCase())));
    }
    if (level === 'ASM') return activeTeam.filter(m => normalizeRole(m.role) === 'SO' && m.area === ownerMember?.area && m.region === ownerMember?.region);
    if (level === 'RSM') return activeTeam.filter(m => normalizeRole(m.role) === 'SO' && m.region === ownerMember?.region);
    if (level === 'Zone Manager') return activeTeam.filter(m => normalizeRole(m.role) === 'SO' && m.zone === ownerMember?.zone);
    return activeTeam.filter(m => normalizeRole(m.role) === 'SO');
  }, [team, level, activeOwner, ownerMember, ownerDbPoint, targets]);
  const filteredScopedMembers = scopedMembers.filter(member =>
    (!scope.zones.length || scope.zones.includes(member.zone)) &&
    (!scope.divisions.length || scope.divisions.includes(member.division)) &&
    (!scope.regions.length || scope.regions.includes(member.region)) &&
    (!scope.areas.length || scope.areas.includes(member.area)) &&
    (!scope.employees.length || scope.employees.includes(member.employeeId))
  );
  const scopedIds = new Set(filteredScopedMembers.map(m => m.employeeId.trim()));
  const monthTargets = targets.filter(row => {
    if (row.month !== month) return false;
    const targetMember = row.soId.startsWith('DBPOINT:')
      ? activeTeam.find(m => m.dbPoint.trim().toUpperCase() === row.dbPointName.trim().toUpperCase()) ||
        activeTeam.find(m => m.area === row.area && m.region === row.region)
      : activeTeam.find(m => m.employeeId.trim() === row.soId.trim());
    let inLevel = level === 'National';
    if (level === 'SO') inLevel = row.soId === activeOwner;
    else if (level === 'DB Point') inLevel = row.dbPointUnitId === activeOwner;
    else if (level === 'ASM') inLevel = row.area === ownerMember?.area && row.region === ownerMember?.region;
    else if (level === 'RSM') inLevel = row.region === ownerMember?.region;
    else if (level === 'Zone Manager') inLevel = targetMember?.zone === ownerMember?.zone;
    const zone = targetMember?.zone || '';
    const division = targetMember?.division || '';
    const region = row.region || targetMember?.region || '';
    const area = row.area || targetMember?.area || '';
    return inLevel &&
      (!scope.zones.length || scope.zones.includes(zone)) &&
      (!scope.divisions.length || scope.divisions.includes(division)) &&
      (!scope.regions.length || scope.regions.includes(region)) &&
      (!scope.areas.length || scope.areas.includes(area)) &&
      (!scope.employees.length || (row.employeeId && scope.employees.includes(row.employeeId)));
  });
  const activeEntries = entries.filter(entry => entry.date >= cycle.startDate && entry.date <= safeDate &&
    ['Approved', 'Approved by RSM', 'Approved by ASM'].includes(entry.status) &&
    scopedIds.has(entry.employeeId.trim()));
  const skuList = useMemo(() => skus.slice().sort((a, b) =>
    sortText(a.category || '', b.category || '') || sortText(a.subcategory || '', b.subcategory || '') || sortText(a.code, b.code)
  ).filter(sku => (!scope.categories.length || scope.categories.includes(sku.category || '')) && (!scope.subcategories.length || scope.subcategories.includes(sku.subcategory || '')) && (!scope.skus.length || scope.skus.includes(sku.code))).slice(0, 60), [skus, scope.categories, scope.subcategories, scope.skus]);
  const targetBySku = new Map<string, number>();
  for (const target of monthTargets) targetBySku.set(target.skuCode, (targetBySku.get(target.skuCode) || 0) + (Number(target.targetCartons) || 0));
  const dailySku = new Map<string, Map<string, number>>();
  for (const entry of activeEntries) {
    const dateMap = dailySku.get(entry.date) || new Map<string, number>();
    for (const line of Array.isArray(entry.ims) ? entry.ims : []) {
      const sku = skus.find(item => item.code === line.skuCode);
      const cartonEquivalent = Math.max(0, Number(line.cartons) || 0) + Math.max(0, Number((line as typeof line & {pieces?:number}).pieces) || 0) / Math.max(1, Number(sku?.piecesPerCarton) || 1);
      dateMap.set(line.skuCode, (dateMap.get(line.skuCode) || 0) + cartonEquivalent);
    }
    dailySku.set(entry.date, dateMap);
  }

  const analysis = skuList.map(sku => {
    const targetQty = displayQty(targetBySku.get(sku.code) || 0, sku);
    const adt = days.every(d => d.working || d.off) && days.some(d => d.working)
      ? targetQty / days.filter(d => d.working).length : null;
    let cumulative = 0;
    const values = days.map(d => {
      const todayQty = d.date <= safeDate ? displayQty(dailySku.get(d.date)?.get(sku.code) || 0, sku) : 0;
      cumulative += todayQty;
      const elapsedWorking = days.filter(x => x.working && x.date <= d.date).length;
      const remainingWorking = days.filter(x => x.working && x.date > d.date).length;
      const balance = Math.max(targetQty - cumulative, 0);
      const calendarComplete = days.every(x => x.working || x.off);
      const rdt = calendarComplete && remainingWorking > 0 ? balance / remainingWorking : null;
      const achievement = targetQty > 0 ? cumulative / targetQty : null;
      const landing = calendarComplete && targetQty > 0 && elapsedWorking > 0
        ? (cumulative / elapsedWorking * days.filter(x => x.working).length) / targetQty : null;
      return { todayQty, cumulative, rdt, achievement, landing };
    });
    const current = values[currentDayIndex] || values[values.length - 1];
    return { sku, targetQty, adt, values, current };
  });

  const calendarComplete = cycleDays.every(d => d.working || d.off);
  const totalWorking = days.filter(d => d.working).length;
  const elapsedWorking = days.filter(d => d.working && d.date <= safeDate).length;
  const remainingWorking = days.filter(d => d.working && d.date > safeDate).length;
  const totalTarget = analysis.reduce((sum, row) => sum + row.targetQty, 0);
  const totalSales = analysis.reduce((sum, row) => sum + row.current.cumulative, 0);
  const achievement = totalTarget > 0 ? totalSales / totalTarget : 0;
  const landingRate = calendarComplete && totalTarget > 0 && elapsedWorking > 0
    ? (totalSales / elapsedWorking * totalWorking) / totalTarget : 0;
  const variance = achievement - (totalWorking > 0 ? elapsedWorking / totalWorking : 0);
  const timePassRate = calendarComplete && totalWorking > 0 ? elapsedWorking / totalWorking : null;
  const assessedAnalysis = analysis.map(row => {
    const assessmentRate = row.current.achievement;
    const achievementPct = assessmentRate === null ? null : Number((assessmentRate * 100).toFixed(1));
    const timePassPct = timePassRate === null ? null : Number((timePassRate * 100).toFixed(1));
    const assessmentStatus = achievementPct === null || timePassPct === null
      ? 'RED' as const
      : achievementPct === timePassPct ? 'GREEN' as const
      : achievementPct > timePassPct ? 'ORANGE' as const : 'RED' as const;
    return { ...row, assessmentStatus };
  });
  const greenSkuCount = assessedAnalysis.filter(row => row.assessmentStatus === 'GREEN').length;
  const orangeSkuCount = assessedAnalysis.filter(row => row.assessmentStatus === 'ORANGE').length;
  const redSkuCount = assessedAnalysis.filter(row => row.assessmentStatus === 'RED').length;
  const groupedAssessmentCounts = (field: 'category' | 'subcategory') => {
    const groups = new Map<string, { target: number; achieved: number }>();
    for (const row of assessedAnalysis) {
      const key = (field === 'category' ? row.sku.category : row.sku.subcategory) || 'Uncategorized';
      const current = groups.get(key) || { target: 0, achieved: 0 };
      current.target += row.targetQty;
      current.achieved += row.current.cumulative;
      groups.set(key, current);
    }
    const counts = { GREEN: 0, ORANGE: 0, RED: 0 };
    for (const group of groups.values()) {
      const groupAchievement = group.target > 0 ? Number(((group.achieved / group.target) * 100).toFixed(1)) : null;
      const timePassPct = timePassRate === null ? null : Number((timePassRate * 100).toFixed(1));
      const status = groupAchievement === null || timePassPct === null ? 'RED'
        : groupAchievement === timePassPct ? 'GREEN'
        : groupAchievement > timePassPct ? 'ORANGE' : 'RED';
      counts[status]++;
    }
    return counts;
  };
  const subCategoryAssessmentCounts = groupedAssessmentCounts('subcategory');
  const categoryAssessmentCounts = groupedAssessmentCounts('category');
  const groupSkuSummary = useMemo(() => {
    const field = sheetView === 'SUB CATEGORY' ? 'subcategory' : 'category';
    const groups = new Map<string, typeof assessedAnalysis>();
    for (const row of assessedAnalysis) {
      const name = (field === 'subcategory' ? row.sku.subcategory : row.sku.category) || 'Uncategorized';
      const rows = groups.get(name) || [];
      rows.push(row);
      groups.set(name, rows);
    }
    return Array.from(groups, ([name, rows]) => {
      const targetQty = rows.reduce((sum, row) => sum + row.targetQty, 0);
      const totalSku = rows.length;
      const values = days.map((day, index) => {
        const todayQty = rows.reduce((sum, row) => sum + row.values[index].todayQty, 0);
        const cumulative = rows.reduce((sum, row) => sum + row.values[index].cumulative, 0);
        const remaining = Math.max(targetQty - cumulative, 0);
        const elapsed = days.filter(d => d.working && d.date <= day.date).length;
        const remainingDays = days.filter(d => d.working && d.date > day.date).length;
        const rdt = calendarComplete && remainingDays > 0 ? remaining / remainingDays : null;
        const achievement = targetQty > 0 ? cumulative / targetQty : null;
        const landing = calendarComplete && targetQty > 0 && elapsed > 0
          ? (cumulative / elapsed * totalWorking) / targetQty : null;
        return { todayQty, cumulative, rdt, achievement, landing };
      });
      const current = values[currentDayIndex] || values[values.length - 1];
      const adt = calendarComplete && totalWorking > 0 ? targetQty / totalWorking : null;
      const timePassPct = timePassRate === null ? null : Number((timePassRate * 100).toFixed(1));
      const achievementPct = current.achievement === null ? null : Number((current.achievement * 100).toFixed(1));
      const assessmentStatus = achievementPct === null || timePassPct === null ? 'RED' as const
        : achievementPct === timePassPct ? 'GREEN' as const
        : achievementPct > timePassPct ? 'ORANGE' as const : 'RED' as const;
      return { name, totalSku, targetQty, adt, values, current, assessmentStatus };
    }).sort((a, b) => sortText(a.name, b.name));
  }, [assessedAnalysis, sheetView, days, safeDate, calendarComplete, totalWorking, timePassRate]);
  const ownerName = level === 'National' ? 'National Total' : level === 'DB Point' ? ownerDbPoint?.dbPointName || '—' : ownerMember?.name || '—';
  const ownerDesignation = level === 'National' ? '' : level === 'DB Point' ? 'DB Point' : ownerMember?.role || '';
  const ownerEmployeeId = level === 'National' || level === 'DB Point' ? '' : ownerMember?.employeeId || '';
  const ownerDisplayName = ownerName + (ownerDesignation ? ' (' + ownerDesignation + ')' : '');
  const displayAnalysis = useMemo(() => assessedAnalysis.slice().sort((a, b) => {
    if (sheetView === 'SUB CATEGORY') return sortText(a.sku.subcategory || 'Uncategorized', b.sku.subcategory || 'Uncategorized') || sortText(a.sku.category || '', b.sku.category || '') || sortText(a.sku.code, b.sku.code);
    if (sheetView === 'CATEGORY') return sortText(a.sku.category || 'Uncategorized', b.sku.category || 'Uncategorized') || sortText(a.sku.subcategory || '', b.sku.subcategory || '') || sortText(a.sku.code, b.sku.code);
    return sortText(a.sku.category || '', b.sku.category || '') || sortText(a.sku.subcategory || '', b.sku.subcategory || '') || sortText(a.sku.code, b.sku.code);
  }), [assessedAnalysis, sheetView]);

  const exportExcel = () => {
    const groupedView = sheetView !== 'REGISTER';
    const groupLabel = sheetView === 'SUB CATEGORY' ? 'Sub Category' : 'Category';
    const rows: (string | number)[][] = groupedView
      ? [[groupLabel, 'Assessment Status', 'Total SKU', 'Target (' + displayUnitLabel + ')', 'ADT (' + displayUnitLabel + ')', 'Analysis', ...days.map(d => d.off ? dateLabel(d.date) + ' - NO WORKING DAY' : dateLabel(d.date))]]
      : [['Category', 'Sub Category', 'SKU Name', 'Assessment Status', 'Target (' + displayUnitLabel + ')', 'ADT (' + displayUnitLabel + ')', 'Analysis', ...days.map(d => d.off ? dateLabel(d.date) + ' - NO WORKING DAY' : dateLabel(d.date))]];
    if (groupedView) for (const group of groupSkuSummary) METRICS.forEach(metric => rows.push([
      group.name, group.assessmentStatus, group.totalSku, group.targetQty, group.adt ?? '', metric,
      ...group.values.map(v => metric === 'Today Sales' ? v.todayQty : metric === 'Cumulative Sales' ? v.cumulative :
        metric === 'RDT' ? (v.rdt ?? '') : metric === 'Ach in%' ? (v.achievement === null ? '' : v.achievement * 100) :
        (v.landing === null ? '' : v.landing * 100))
    ]));
    if (!groupedView) for (const row of displayAnalysis) METRICS.forEach(metric => rows.push([
      row.sku.category || '', row.sku.subcategory || '', row.sku.name, row.assessmentStatus, row.targetQty, row.adt ?? '', metric,
      ...row.values.map(v => metric === 'Today Sales' ? v.todayQty : metric === 'Cumulative Sales' ? v.cumulative :
        metric === 'RDT' ? (v.rdt ?? '') : metric === 'Ach in%' ? (v.achievement === null ? '' : v.achievement * 100) :
        (v.landing === null ? '' : v.landing * 100))
    ]));
    rows.unshift(['REPORT FILTERS','SELECTED VALUE'],['Level',level],['Employee ID',ownerEmployeeId],['Employee Name',ownerName],['Designation',ownerDesignation],['Zones',scope.zones.join(', ')],['Divisions',scope.divisions.join(', ')],['Regions',scope.regions.join(', ')],['Areas',scope.areas.join(', ')],['Employee IDs',scope.employees.join(', ')],['Categories',scope.categories.join(', ')],['Sub Categories',scope.subcategories.join(', ')],['SKUs',scope.skus.join(', ')],['Display Unit',selectedUnit],[]);
    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    worksheet['!cols'] = groupedView ? [{ wch: 28 }, { wch: 14 }] : [{ wch: 16 }, { wch: 18 }, { wch: 28 }, { wch: 18 }, { wch: 11 }, { wch: 10 }, { wch: 19 }, ...days.map(() => ({ wch: 13 }))];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Self Monitoring');
    XLSX.writeFile(workbook, exportFileName('self-monitoring-analysis-' + month + '-export.xlsx', 'Self Monitoring Analysis'));
  };

  const downloadWorkbook = () => {
    const workbook = XLSX.utils.book_new();
    const filters = [
      ['REPORT FILTERS', 'SELECTED VALUE'], ['Month', month], ['Report Date', safeDate],
      ['Level', level], ['Employee ID', ownerEmployeeId], ['Employee Name', ownerName], ['Designation', ownerDesignation], ['Zones', scope.zones.join(', ')],
      ['Divisions', scope.divisions.join(', ')], ['Regions', scope.regions.join(', ')],
      ['Areas', scope.areas.join(', ')], ['Employee IDs', scope.employees.join(', ')],
      ['Categories', scope.categories.join(', ')], ['Sub Categories', scope.subcategories.join(', ')],
      ['SKUs', scope.skus.join(', ')], []
    ];
    const unitSeries = (unit: 'Carton' | 'Value' | 'Piece') => assessedAnalysis.map(row => {
      const sku = row.sku;
      const target = convertCartons(targetBySku.get(sku.code) || 0, sku, unit);
      let cumulative = 0;
      const values = days.map(day => {
        const todayCartons = day.date <= safeDate ? (dailySku.get(day.date)?.get(sku.code) || 0) : 0;
        const todayQty = convertCartons(todayCartons, sku, unit);
        cumulative += todayQty;
        const elapsed = days.filter(d => d.working && d.date <= day.date).length;
        const remaining = days.filter(d => d.working && d.date > day.date).length;
        return {
          todayQty, cumulative,
          rdt: calendarComplete && remaining > 0 ? Math.max(target - cumulative, 0) / remaining : null,
          achievement: target > 0 ? cumulative / target : null,
          landing: calendarComplete && target > 0 && elapsed > 0 ? (cumulative / elapsed * totalWorking) / target : null,
        };
      });
      return { sku, target, adt: calendarComplete && totalWorking > 0 ? target / totalWorking : null, values };
    });
    const metricValue = (value: any, metric: Metric) => metric === 'Today Sales' ? value.todayQty :
      metric === 'Cumulative Sales' ? value.cumulative : metric === 'RDT' ? (value.rdt ?? '') :
      metric === 'Ach in%' ? (value.achievement === null ? '' : value.achievement * 100) :
      (value.landing === null ? '' : value.landing * 100);
    const addSkuSheet = (unit: 'Carton' | 'Value' | 'Piece') => {
      const series = unitSeries(unit);
      const rows: any[][] = [...filters, ['Category','Sub Category','SKU Code','SKU Name','Status','Target (' + unit + ')','ADT (' + unit + ')','Analysis',...days.map(d=>d.off?dateLabel(d.date)+' - NO WORKING DAY':dateLabel(d.date))]];
      for (const item of series) {
        const status = assessedAnalysis.find(row=>row.sku.code===item.sku.code)?.assessmentStatus || 'RED';
        for (const metric of METRICS) rows.push([item.sku.category||'',item.sku.subcategory||'',item.sku.code,item.sku.name,status,item.target,item.adt??'',metric,...item.values.map(v=>metricValue(v,metric))]);
      }
      const ws=XLSX.utils.aoa_to_sheet(rows);
      ws['!cols']=[{wch:18},{wch:20},{wch:14},{wch:28},{wch:12},{wch:14},{wch:14},{wch:20},...days.map(()=>({wch:13}))];
      XLSX.utils.book_append_sheet(workbook,ws,'SKU '+(unit==='Carton'?'Carton':unit==='Piece'?'Pcs':'Value'));
    };
    const addGroupedSheet = (unit: 'Carton' | 'Value' | 'Piece', field: 'subcategory' | 'total') => {
      const series=unitSeries(unit);
      const groups=new Map<string,typeof series>();
      if(field==='total') groups.set('Grand Total',series);
      else for(const item of series){const key=(item.sku.subcategory||'Uncategorized').trim();const current=groups.get(key)||[];current.push(item);groups.set(key,current);}
      const rows:any[][]=[...filters,[field==='total'?'Summary':'Sub Category','Total SKU','Assessment Status','Target ('+unit+')','ADT ('+unit+')','Analysis',...days.map(d=>d.off?dateLabel(d.date)+' - NO WORKING DAY':dateLabel(d.date))]];
      for(const [name,items] of groups){
        const target=items.reduce((sum,item)=>sum+item.target,0);
        const totalSku=items.length;
        const values=days.map((day,index)=>{
          const todayQty=items.reduce((sum,item)=>sum+item.values[index].todayQty,0);
          const cumulative=items.reduce((sum,item)=>sum+item.values[index].cumulative,0);
          const elapsed=days.filter(d=>d.working&&d.date<=day.date).length;
          const remaining=days.filter(d=>d.working&&d.date>day.date).length;
          return {todayQty,cumulative,rdt:calendarComplete&&remaining>0?Math.max(target-cumulative,0)/remaining:null,achievement:target>0?cumulative/target:null,landing:calendarComplete&&target>0&&elapsed>0?(cumulative/elapsed*totalWorking)/target:null};
        });
        const achievementPct=values[currentDayIndex]?.achievement==null?null:Number((values[currentDayIndex].achievement!*100).toFixed(1));
        const timePct=timePassRate===null?null:Number((timePassRate*100).toFixed(1));
        const status=achievementPct===null||timePct===null?'RED':achievementPct===timePct?'GREEN':achievementPct>timePct?'ORANGE':'RED';
        const adt=calendarComplete&&totalWorking>0?target/totalWorking:null;
        for(const metric of METRICS) rows.push([name,totalSku,status,target,adt??'',metric,...values.map(v=>metricValue(v,metric))]);
      }
      const ws=XLSX.utils.aoa_to_sheet(rows);
      ws['!cols']=[{wch:28},{wch:12},{wch:14},{wch:14},{wch:14},{wch:20},...days.map(()=>({wch:13}))];
      XLSX.utils.book_append_sheet(workbook,ws,(field==='total'?'Total ':'Sub Category ')+(unit==='Carton'?'Carton':unit==='Piece'?'Pcs':'Value'));
    };
    addSkuSheet('Carton'); addSkuSheet('Value'); addSkuSheet('Piece');
    addGroupedSheet('Carton','subcategory'); addGroupedSheet('Value','subcategory'); addGroupedSheet('Piece','subcategory');
    addGroupedSheet('Carton','total'); addGroupedSheet('Value','total'); addGroupedSheet('Piece','total');

    const addStatusSheet = (sheetName: string, rows: {name:string;status:string;totalSku:number;target:number;achieved:number}[]) => {
      const counts={RED:0,ORANGE:0,GREEN:0};
      for(const row of rows) counts[row.status as keyof typeof counts]++;
      const data:any[][]=[...filters,['Name','Status','Total SKU','Target (Carton)','Achieved (Carton)','Achievement %'],['STATUS SUMMARY','', '', '', '', ''],['RED',counts.RED],['ORANGE',counts.ORANGE],['GREEN',counts.GREEN],['TOTAL',rows.length],[],['DETAILS'],['Name','Status','Total SKU','Target (Carton)','Achieved (Carton)','Achievement %']];
      for(const row of rows)data.push([row.name,row.status,row.totalSku,row.target,row.achieved,row.target>0?Number((row.achieved/row.target*100).toFixed(1)):0]);
      const ws=XLSX.utils.aoa_to_sheet(data);ws['!cols']=[{wch:28},{wch:14},{wch:12},{wch:18},{wch:18},{wch:18}];XLSX.utils.book_append_sheet(workbook,ws,sheetName);
    };
    const skuStatusRows=assessedAnalysis.map(row=>({name:row.sku.name+' · '+row.sku.code,status:row.assessmentStatus,totalSku:1,target:targetBySku.get(row.sku.code)||0,achieved:days.reduce((sum,day)=>sum+(dailySku.get(day.date)?.get(row.sku.code)||0),0)}));
    const makeStatusGroups=(field:'category'|'subcategory')=>{
      const map=new Map<string,{target:number;achieved:number;totalSku:number}>();
      for(const row of assessedAnalysis){const name=(row.sku[field]||'').trim()||'Uncategorized';const item=map.get(name)||{target:0,achieved:0,totalSku:0};item.target+=targetBySku.get(row.sku.code)||0;item.achieved+=days.reduce((sum,day)=>sum+(dailySku.get(day.date)?.get(row.sku.code)||0),0);item.totalSku++;map.set(name,item);}
      return [...map.entries()].map(([name,item])=>{const achievementPct=item.target>0?Number((item.achieved/item.target*100).toFixed(1)):null;const timePct=timePassRate===null?null:Number((timePassRate*100).toFixed(1));const status=achievementPct===null||timePct===null?'RED':achievementPct===timePct?'GREEN':achievementPct>timePct?'ORANGE':'RED';return {name,status,totalSku:item.totalSku,target:item.target,achieved:item.achieved};});
    };
    addStatusSheet('SKU Status Analysis',skuStatusRows);
    addStatusSheet('Category Status Analysis',makeStatusGroups('category'));
    addStatusSheet('Sub Category Status Analysis',makeStatusGroups('subcategory'));
    XLSX.writeFile(workbook, exportFileName('self-monitoring-analysis-' + month + '-complete.xlsx', 'Self Monitoring Analysis'));
  };

  return <main className="secondary-page sma-page">
    <section className="sma-toolbar">
      <div><div className="sma-eyebrow"><CalendarDays size={12}/> SKU-WISE DAILY TRACKER · 60 SKU</div><h2>Self Monitoring Analysis</h2><p>Daily and cumulative SKU performance against monthly target.</p></div>
      <div className="sma-actions">

        <button className="sma-refresh" onClick={refresh}><RefreshCw size={11}/> Refresh</button>
      </div>
    </section>

    {teamLoading && <div role="status" style={{padding:'6px 8px',fontSize:8,color:'#475569'}}>Loading Central Team Directory and assigned hierarchy…</div>}
    {teamError && <div role="alert" style={{padding:'7px 8px',fontSize:8,color:'#b91c1c',background:'#fef2f2',border:'1px solid #fecaca',borderRadius:5}}>Central hierarchy unavailable: {teamError} Refresh after the administrator checks the Central Directory and your assigned scope.</div>}
    {salesError && <div role="alert" style={{padding:'7px 8px',fontSize:8,color:'#b91c1c',background:'#fef2f2',border:'1px solid #fecaca',borderRadius:5}}>Approved central Order/IMS data unavailable: {salesError} Refresh after checking Sales Entry access.</div>}
    {targetError && <div role="alert" style={{padding:'7px 8px',fontSize:8,color:'#b91c1c',background:'#fef2f2',border:'1px solid #fecaca',borderRadius:5}}>Central monthly targets unavailable: {targetError} Check Target &amp; Achievement access and refresh.</div>}
    <ExportScopeFilters rows={[...team.map(member=>({zone:member.zone,division:member.division,region:member.region,area:member.area,employeeId:member.employeeId,employeeName:member.name,designation:normalizeRole(member.role)==='SO'?'SO':member.role,dbPoint:member.dbPoint})),...skus.map(sku=>({category:sku.category,subcategory:sku.subcategory,skuCode:sku.code}))] as any[]} optionRows={[...team.map(member=>({zone:member.zone,division:member.division,region:member.region,area:member.area,employeeId:member.employeeId,employeeName:member.name,designation:normalizeRole(member.role)==='SO'?'SO':member.role})),...skus.map(sku=>({category:sku.category,subcategory:sku.subcategory,skuCode:sku.code}))] as any[]} value={scope} onChange={next=>{setScope(next);setReportReady(false)}} onShow={showReport} loading={reportLoading || teamLoading} summaryText={month + ' · ' + safeDate + ' · ' + level + ': ' + ownerDisplayName}>
      <div className="sma-actions" style={{display:'flex',flexWrap:'wrap',gap:7,marginBottom:6}}>
        <label>Month <input type="month" value={month} onChange={e => { const nextMonth=e.target.value; setMonth(nextMonth); setReportReady(false); const nextCycle = getReportingCycle(nextMonth); const nextBounds = getWorkingDateBounds(nextCycle.startDate, nextCycle.endDate, calendar); setReportDate(nextBounds.startDate); setSelectedOwner(''); }}/></label>
        <label>Report Date <input type="date" min={monthStart} max={monthEnd} value={safeDate} onChange={e => { setReportDate(e.target.value); setReportReady(false); }}/></label>
        <label>Level <select value={level} onChange={e => { setLevel(e.target.value as Level); setSelectedOwner(''); setReportReady(false); }}>{(['SO', 'DB Point', 'ASM', 'RSM', 'Zone Manager', 'National'] as Level[]).map(x => <option key={x}>{x}</option>)}</select></label>
        <label>{level === 'National' ? 'Scope' : level + ' Name'} <select value={activeOwner} onChange={e => { setSelectedOwner(e.target.value); setReportReady(false); }}>{levelOptions.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      </div>
    </ExportScopeFilters>
    {!reportReady && <div className="sma-report-placeholder" style={{padding:"7px 9px",fontSize:8,color:"#64748b",textAlign:"center"}}>{reportLoading ? "LOADING..." : "Select filters and click SHOW REPORT."}</div>}
    <section className="sma-summary" style={{display:reportReady?"":"none"}}>
      <div><span>REPORT MONTH</span><strong>{month}</strong></div><div><span>REPORT DATE</span><strong>{safeDate}</strong></div>
      <div><span>SELECTED LEVEL</span><strong>{level}</strong></div><div><span>SELECTED NAME</span><strong>{ownerDisplayName}</strong></div>
      <div><span>TOTAL WORKING DAYS</span><strong>{calendarComplete ? totalWorking : '—'}</strong></div><div><span>ELAPSED WORKING DAYS</span><strong>{calendarComplete ? elapsedWorking : '—'}</strong></div>
      <div><span>REMAINING DAYS</span><strong>{calendarComplete ? remainingWorking : '—'}</strong></div><div><span>SELECTED UNIT</span><strong>{selectedUnit}</strong></div>
    </section>

    <section className="sma-kpis" style={{display:reportReady?"":"none"}}>
      <article><span>TILL TOTAL ACH</span><strong>{fmt(totalSales)} {displayUnitLabel}</strong></article><article><span>ACHIEVEMENT %</span><strong>{pct(achievement)}</strong></article>
      <article><span>VARIANCE VS TIME %</span><strong>{pct(variance)}</strong></article><article><span>LANDING ACH %</span><strong>{calendarComplete ? pct(landingRate) : '—'}</strong></article>
      <article><span>REMAINING TARGET</span><strong>{fmt(Math.max(totalTarget - totalSales, 0))} {displayUnitLabel}</strong></article>
    </section>

    <section className="sma-assessment-summary" style={{display:reportReady?"":"none"}} aria-label="Assessment summary">
      <div className="sma-assessment-heading"><strong>{sheetView === 'REGISTER' ? 'SKU ASSESSMENT SUMMARY' : sheetView === 'SUB CATEGORY' ? 'SUB CATEGORY ASSESSMENT SUMMARY' : 'CATEGORY ASSESSMENT SUMMARY'}</strong><span>Time Pass: {pct(timePassRate)}</span></div>
      {sheetView === 'REGISTER' ? <div className="sma-assessment-counts"><div className="sma-assessment-green"><strong>{greenSkuCount}</strong><span>GREEN SKU</span></div><div className="sma-assessment-orange"><strong>{orangeSkuCount}</strong><span>ORANGE SKU</span></div><div className="sma-assessment-red"><strong>{redSkuCount}</strong><span>RED SKU</span></div><div className="sma-assessment-total"><strong>{assessedAnalysis.length}</strong><span>TOTAL SKU</span></div></div> : <div className="sma-assessment-counts"><div className="sma-assessment-green"><strong>{(sheetView === 'SUB CATEGORY' ? subCategoryAssessmentCounts : categoryAssessmentCounts).GREEN}</strong><span>GREEN {sheetView === 'SUB CATEGORY' ? 'SUB CATEGORY' : 'CATEGORY'}</span></div><div className="sma-assessment-orange"><strong>{(sheetView === 'SUB CATEGORY' ? subCategoryAssessmentCounts : categoryAssessmentCounts).ORANGE}</strong><span>ORANGE {sheetView === 'SUB CATEGORY' ? 'SUB CATEGORY' : 'CATEGORY'}</span></div><div className="sma-assessment-red"><strong>{(sheetView === 'SUB CATEGORY' ? subCategoryAssessmentCounts : categoryAssessmentCounts).RED}</strong><span>RED {sheetView === 'SUB CATEGORY' ? 'SUB CATEGORY' : 'CATEGORY'}</span></div></div>}
    </section>

    <nav className="sma-sheet-tabs" style={{display:reportReady?"":"none",gap:5,overflowX:"auto",padding:"7px 8px 0",borderBottom:"1px solid #d7dee8"}} aria-label="SKU analysis sheets">{(['REGISTER','SUB CATEGORY','CATEGORY'] as const).map(tab => <button key={tab} type="button" onClick={() => setSheetView(tab)} aria-pressed={sheetView===tab} style={{whiteSpace:'nowrap',fontSize:10,fontWeight:700,padding:'7px 12px',border:'1px solid '+(sheetView===tab?'#2563eb':'#cbd5e1'),borderBottom:sheetView===tab?'2px solid #2563eb':'1px solid #cbd5e1',borderRadius:'6px 6px 0 0',background:sheetView===tab?'linear-gradient(180deg,#eff6ff,#dbeafe)':'#f8fafc',color:sheetView===tab?'#1d4ed8':'#475569',boxShadow:sheetView===tab?'0 2px 4px rgba(37,99,235,.16)':'none'}}>{tab==='REGISTER'?'SKU-WISE DAILY ANALYSIS · 60 SKU REGISTER':tab}</button>)}</nav>
    <section className="sma-table-panel" style={{display:reportReady?"":"none"}}>
      <header><div><strong>{sheetView==='REGISTER'?'SKU-WISE DAILY ANALYSIS · 60 SKU REGISTER':sheetView==='SUB CATEGORY'?'SUB CATEGORY SUMMARY':'CATEGORY SUMMARY'}</strong><span>{sheetView==='REGISTER' ? displayAnalysis.length + ' SKU · ' + days.length + ' days · ' + safeDate : groupSkuSummary.length + ' groups · ' + assessedAnalysis.length + ' total SKU · ' + days.length + ' days · ' + safeDate}</span></div><ReportExportActions onExcel={exportExcel} onDownloadExcel={downloadWorkbook} onPdf={()=>window.print()}/></header>
      <div className="sma-table-scroll">
        {sheetView === 'REGISTER' ? <table className="sma-table">
          <thead><tr><th className="sma-fixed sma-category">Category</th><th className="sma-fixed sma-subcategory">Sub Category</th><th className="sma-fixed sma-sku">SKU Name</th><th className="sma-fixed sma-target">Target ({displayUnitLabel})</th><th className="sma-fixed sma-adt">ADT ({displayUnitLabel})</th><th className="sma-metric">Details</th>{days.map(d => <th key={d.date} className={d.off ? 'sma-off-day' : d.date === safeDate ? 'sma-current-day' : ''}>{dateLabel(d.date)}{d.off && <small>NO WORKING DAY</small>}</th>)}</tr></thead>
          <tbody>{displayAnalysis.map(row => <React.Fragment key={row.sku.code}>{METRICS.map((metric, metricIndex) => <tr key={row.sku.code + '-' + metric}>
            {metricIndex === 0 && <><td rowSpan={5} className="sma-fixed sma-category sma-merged">{row.sku.category || '—'}</td><td rowSpan={5} className="sma-fixed sma-subcategory sma-merged">{row.sku.subcategory || '—'}</td><td rowSpan={5} className="sma-fixed sma-sku sma-merged"><b>{row.sku.name}</b><small>{row.sku.code}</small><span className={'sma-status-led ' + (row.assessmentStatus === 'GREEN' ? 'is-green' : row.assessmentStatus === 'ORANGE' ? 'is-orange' : 'is-red')} aria-label={row.assessmentStatus + ' signal'} /><em className={'sma-assessment-pill ' + (row.assessmentStatus === 'GREEN' ? 'is-green' : row.assessmentStatus === 'ORANGE' ? 'is-orange' : 'is-red')}>{row.assessmentStatus}</em></td><td rowSpan={5} className="sma-fixed sma-target sma-merged">{fmt(row.targetQty)}</td><td rowSpan={5} className="sma-fixed sma-adt sma-merged">{row.adt === null ? '—' : fmt(row.adt)}</td></>}
            <td className="sma-metric">{metric}</td>
            {row.values.map((v, i) => { const value = metric === 'Today Sales' ? fmt(v.todayQty) : metric === 'Cumulative Sales' ? fmt(v.cumulative) : metric === 'RDT' ? (v.rdt === null ? '—' : fmt(v.rdt)) : metric === 'Ach in%' ? pct(v.achievement) : pct(v.landing); const achievementClass = metric === 'Ach in%' && v.achievement !== null ? (v.achievement < 0.8 ? 'sma-ach-red' : v.achievement < 1 ? 'sma-ach-orange' : 'sma-ach-green') : ''; return <td key={days[i].date} className={(days[i].off ? 'sma-off-day ' : days[i].date === safeDate ? 'sma-current-day ' : '') + (metricIndex === 0 ? 'sma-daily-value ' : '') + achievementClass}>{days[i].off ? 'NO WORKING DAY' : value}</td>; })}
          </tr>)}</React.Fragment>)}</tbody>
        </table> : <table className="sma-table">
          <thead><tr><th className="sma-fixed sma-sku">{sheetView === 'SUB CATEGORY' ? 'Sub Category' : 'Category'}</th><th className="sma-fixed sma-target">Target ({displayUnitLabel})</th><th className="sma-fixed sma-adt">ADT ({displayUnitLabel})</th><th className="sma-metric">Details</th>{days.map(d => <th key={d.date} className={d.off ? 'sma-off-day' : d.date === safeDate ? 'sma-current-day' : ''}>{dateLabel(d.date)}{d.off && <small>NO WORKING DAY</small>}</th>)}</tr></thead>
          <tbody>{groupSkuSummary.map(group => <React.Fragment key={group.name}>{METRICS.map((metric, metricIndex) => <tr key={group.name + '-' + metric}>
            {metricIndex === 0 && <><td rowSpan={5} className="sma-fixed sma-sku sma-merged"><button type="button" onClick={() => toggleGroup(group.name)} aria-expanded={expandedGroups.has(group.name)} style={{display:'inline-flex',alignItems:'center',gap:5,padding:0,border:0,background:'transparent',color:'inherit',font:'inherit',fontWeight:700,textAlign:'left',cursor:'pointer'}}><span aria-hidden="true">{expandedGroups.has(group.name) ? '▾' : '▸'}</span><b>{group.name}</b></button>{expandedGroups.has(group.name) && <small style={{display:'block',marginTop:4,fontWeight:700}}>Total SKU: {group.totalSku}</small>}<span className={'sma-status-led ' + (group.assessmentStatus === 'GREEN' ? 'is-green' : group.assessmentStatus === 'ORANGE' ? 'is-orange' : 'is-red')} /><em className={'sma-assessment-pill ' + (group.assessmentStatus === 'GREEN' ? 'is-green' : group.assessmentStatus === 'ORANGE' ? 'is-orange' : 'is-red')}>{group.assessmentStatus}</em></td><td rowSpan={5} className="sma-fixed sma-target sma-merged">{fmt(group.targetQty)}</td><td rowSpan={5} className="sma-fixed sma-adt sma-merged">{group.adt === null ? '—' : fmt(group.adt)}</td></>}
            <td className="sma-metric">{metric}</td>
            {group.values.map((v, i) => { const value = metric === 'Today Sales' ? fmt(v.todayQty) : metric === 'Cumulative Sales' ? fmt(v.cumulative) : metric === 'RDT' ? (v.rdt === null ? '—' : fmt(v.rdt)) : metric === 'Ach in%' ? pct(v.achievement) : pct(v.landing); return <td key={days[i].date} className={(days[i].off ? 'sma-off-day ' : days[i].date === safeDate ? 'sma-current-day ' : '') + (metricIndex === 0 ? 'sma-daily-value' : '')}>{days[i].off ? 'NO WORKING DAY' : value}</td>; })}
          </tr>)}</React.Fragment>)}</tbody>
          <tfoot><tr><th>Grand Total · {assessedAnalysis.length} SKU</th><th>{fmt(totalTarget)}</th><th>{calendarComplete && totalWorking > 0 ? fmt(totalTarget / totalWorking) : '—'}</th><th></th>{days.map(d => <th key={d.date}></th>)}</tr></tfoot>
        </table>}
        {assessedAnalysis.length === 0 && <div className="sma-empty">No active SKUs found in the central SKU register.</div>}
      </div>
    </section>
    <p className="sma-note">The register displays up to 60 active SKUs. SO views show SO-owned targets; DB Point views combine targets assigned directly to the DB Point and its SOs; ASM, RSM, Zone Manager and National views roll up each saved target row once according to the central hierarchy. Off dates are highlighted red from the header through every SKU analysis row. ADT, RDT and Landing require a completed Work Calendar. Quantity display follows the global {selectedUnit} setting. Piece and Value conversions use each SKU's Pieces Per Carton and TP Rate.</p>
  </main>;
}
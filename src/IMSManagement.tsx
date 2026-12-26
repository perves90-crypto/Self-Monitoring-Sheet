import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from './lib/supabase';
import './ims-management.css';

type Device = {
  id: string;
  owner_user_id: string;
  installation_id: string;
  installation_type: string;
  org_unit_id: string | null;
  role_snapshot: string;
  employee_code_snapshot: string;
  employee_name_snapshot: string;
  manufacturer: string;
  device_model: string;
  os_version: string;
  app_version: string;
  status: string;
  device_designation: string;
  registration_requested_at: string;
  reviewed_at: string | null;
  activated_at: string | null;
  revoked_at: string | null;
  last_seen_at: string | null;
  last_sync_at: string | null;
  last_telemetry_at: string | null;
  health_state: string;
};
type Telemetry = {
  id: string;
  device_id: string;
  observed_at: string;
  battery_percent: number | null;
  is_charging: boolean | null;
  network_type: string;
  network_connected: boolean | null;
  internet_reachable: boolean | null;
  notification_permission: boolean | null;
  exact_alarm_allowed: boolean | null;
  background_restricted: boolean | null;
  tts_available: boolean | null;
  reminder_service_available: boolean | null;
  health_state: string;
};
type OrgUnit = { id: string; parent_id: string | null; unit_type: string; code: string; name: string };
type AuditEvent = { id: string; action: string; actor_role: string; reason: string; created_at: string };
type ApprovalEvent = { id: string; stage: string; action: string; actor_role: string; reason: string; created_at: string };
type AlertEvent = { id: string; delivery_channel: string; result: string; reason: string; attempted_at: string };

const STATUS_LABEL: Record<string, string> = {
  pending_asm_review: 'Pending ASM Review',
  pending_rsm_decision: 'Pending RSM Decision',
  pending_division_manager: 'Pending Division Manager',
  pending_admin_exception: 'Admin Exception',
  approved_active: 'Active',
  rejected: 'Rejected',
  revoked: 'Revoked',
  inactive: 'Inactive'
};
const HEALTH_LABEL: Record<string, string> = {
  healthy: 'Healthy', warning: 'Warning', offline: 'Offline', stale: 'Stale',
  permission_blocked: 'Permission Blocked', unknown: 'Unknown'
};
const dateTime = (value?: string | null) => value ? new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }) : '—';
const safeName = (value: string) => (value || 'IMS_Device_Report').replace(/[^a-z0-9-_]+/gi, '_');
const networkLabel = (item?: Telemetry) => !item ? 'Unknown' : (item.network_type || 'Unknown') + (item.network_connected == null ? '' : item.network_connected ? ' · Connected' : ' · Disconnected');
const TELEMETRY_FRESHNESS_MS = 15 * 60 * 1000;
const telemetryIsFresh = (item?: Telemetry) => Boolean(item && Date.now() - new Date(item.observed_at).getTime() <= TELEMETRY_FRESHNESS_MS && Date.now() >= new Date(item.observed_at).getTime());
const effectiveHealth = (item?: Telemetry) => item ? (telemetryIsFresh(item) ? item.health_state : 'stale') : 'unknown';
const healthScore = (item?: Telemetry) => {
  if (!item || !telemetryIsFresh(item) || item.reminder_service_available === null
    || item.exact_alarm_allowed === null || item.internet_reachable === null
    || item.notification_permission === null || item.tts_available === null
    || item.battery_percent === null || item.background_restricted === null) return null;
  const score = (item.reminder_service_available && item.exact_alarm_allowed ? 30 : 0)
    + (item.internet_reachable ? 20 : 0) + (item.notification_permission ? 15 : 0)
    + (item.tts_available ? 15 : 0)
    + (item.battery_percent >= 20 && !item.background_restricted ? 20 : 0);
  return {score,classification:score>=90?'Excellent':score>=75?'Good':score>=50?'Warning':'Critical'};
};
const dhakaDate = (value: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));

function downloadExcel(rows: Record<string, unknown>[], filename: string, sheetName: string) {
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, filename + '.xlsx');
}

export default function IMSManagement({ view = 'dashboard' }: { view?: 'dashboard' | 'monitor' }) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [telemetry, setTelemetry] = useState<Telemetry[]>([]);
  const [units, setUnits] = useState<OrgUnit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [healthFilter, setHealthFilter] = useState('all');
  const [zoneFilter, setZoneFilter] = useState('all');
  const [divisionFilter, setDivisionFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [dbPointFilter, setDbPointFilter] = useState('all');
  const [lastSeenFrom, setLastSeenFrom] = useState('');
  const [lastSeenTo, setLastSeenTo] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailDevice, setDetailDevice] = useState<Device | null>(null);
  const [approvalEvents, setApprovalEvents] = useState<ApprovalEvent[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [alertEvents, setAlertEvents] = useState<AlertEvent[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const detailRequestId = useRef(0);
  const dashboardRequestId = useRef(0);

  const loadDashboard = useCallback(async () => {
    const requestId = ++dashboardRequestId.current;
    if (!supabase) {
      setError('Secure database connection is not configured.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    const loadedDevices: Device[] = [];
    let deviceErrorMessage = '';
    const devicePageSize = 1000;
    for (let offset = 0; ; offset += devicePageSize) {
      const { data, error: pageError } = await supabase.from('ims_device_registry')
        .select('id,owner_user_id,installation_id,installation_type,org_unit_id,role_snapshot,employee_code_snapshot,employee_name_snapshot,manufacturer,device_model,os_version,app_version,status,device_designation,registration_requested_at,reviewed_at,activated_at,revoked_at,last_seen_at,last_sync_at,last_telemetry_at,health_state')
        .order('registration_requested_at', { ascending: false })
        .order('id', { ascending: true })
        .range(offset, offset + devicePageSize - 1);
      if (pageError) {
        deviceErrorMessage = pageError.message;
        break;
      }
      const page = (data || []) as Device[];
      loadedDevices.push(...page);
      if (page.length < devicePageSize) break;
    }
    if (requestId !== dashboardRequestId.current) return;
    if (deviceErrorMessage) {
      setError(deviceErrorMessage);
      setDevices(loadedDevices);
      setTelemetry([]);
      setUnits([]);
      setLoading(false);
      return;
    }
    const loadedTelemetry: Telemetry[] = [];
    let telemetryErrorMessage = '';
    const telemetryPageSize = 1000;
    for (let offset = 0; ; offset += telemetryPageSize) {
      const { data, error: pageError } = await supabase.from('ims_device_telemetry')
        .select('id,device_id,observed_at,battery_percent,is_charging,network_type,network_connected,internet_reachable,notification_permission,exact_alarm_allowed,background_restricted,tts_available,reminder_service_available,health_state')
        .order('observed_at', { ascending: false }).order('id', { ascending: true })
        .range(offset, offset + telemetryPageSize - 1);
      if (pageError) {
        telemetryErrorMessage = pageError.message;
        break;
      }
      const page = (data || []) as Telemetry[];
      loadedTelemetry.push(...page);
      if (page.length < telemetryPageSize) break;
    }
    if (requestId !== dashboardRequestId.current) return;
    setDevices(loadedDevices);
    setTelemetry(loadedTelemetry);
    const ids = [...new Set(loadedDevices.map(device => device.org_unit_id).filter((id): id is string => Boolean(id)))];
    let unitErrorMessage = '';
    if (ids.length) {
      const unitRows: OrgUnit[] = [];
      let pending = ids;
      const seen = new Set<string>();
      for (let depth = 0; depth < 6 && pending.length; depth += 1) {
        const fresh = pending.filter(id => !seen.has(id));
        if (!fresh.length) break;
        fresh.forEach(id => seen.add(id));
        const { data, error: unitError } = await supabase.from('org_units').select('id,parent_id,unit_type,code,name').in('id', fresh);
        if (unitError) {
          unitErrorMessage = unitError.message;
          break;
        }
        const rows = (data || []) as OrgUnit[];
        unitRows.push(...rows);
        pending = rows.map(row => row.parent_id).filter((id): id is string => Boolean(id));
      }
      if (requestId !== dashboardRequestId.current) return;
      setUnits(unitRows);
    } else {
      if (requestId !== dashboardRequestId.current) return;
      setUnits([]);
    }
    const loadWarnings = [
      telemetryErrorMessage ? 'Device list loaded, but health telemetry could not be read completely: ' + telemetryErrorMessage : '',
      unitErrorMessage ? 'Organization names could not be loaded completely: ' + unitErrorMessage : ''
    ].filter(Boolean);
    if (requestId !== dashboardRequestId.current) return;
    if (loadWarnings.length) setError(loadWarnings.join(' '));
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadDashboard();
    return () => { dashboardRequestId.current += 1; };
  }, [loadDashboard]);

  const latestTelemetry = useMemo(() => {
    const map = new Map<string, Telemetry>();
    telemetry.forEach(item => {
      const current = map.get(item.device_id);
      if (!current || new Date(item.observed_at).getTime() > new Date(current.observed_at).getTime()) map.set(item.device_id, item);
    });
    return map;
  }, [telemetry]);
  const unitMap = useMemo(() => new Map(units.map(unit => [unit.id, unit])), [units]);
  const unitPath = (device: Device) => {
    const names: Record<string, string> = {};
    const ids: Record<string, string> = {};
    let current = device.org_unit_id ? unitMap.get(device.org_unit_id) : undefined;
    let depth = 0;
    while (current && depth < 6) {
      names[current.unit_type] = current.name;
      ids[current.unit_type] = current.id;
      current = current.parent_id ? unitMap.get(current.parent_id) : undefined;
      depth += 1;
    }
    return {
      zone: names.zone || '—',
      division: names.division || '—',
      region: names.region || '—',
      area: names.asm_area || '—',
      dbPoint: names.db_point || (device.role_snapshot === 'so' ? names.so || '—' : '—'),
      zoneId: ids.zone || '', divisionId: ids.division || '', regionId: ids.region || '', areaId: ids.asm_area || '', dbPointId: ids.db_point || ''
    };
  };
  const visibleDevices = useMemo(() => devices.filter(device => {
    const needle = search.trim().toLowerCase();
    const matchesSearch = !needle || [
      device.employee_name_snapshot, device.employee_code_snapshot, device.id,
      device.installation_id, device.device_model, device.manufacturer
    ].some(value => (value || '').toLowerCase().includes(needle));
    const matchesRole = roleFilter === 'all' || device.role_snapshot === roleFilter;
    const isPending = ['pending_asm_review','pending_rsm_decision','pending_division_manager','pending_admin_exception'].includes(device.status);
    const matchesStatus = statusFilter === 'all' || (statusFilter === 'pending' ? isPending : device.status === statusFilter);
    const health = effectiveHealth(latestTelemetry.get(device.id));
    const matchesHealth = healthFilter === 'all' || health === healthFilter;
    const path = unitPath(device);
    const lastSeen = device.last_seen_at ? dhakaDate(device.last_seen_at) : '';
    const matchesDateFrom = !lastSeenFrom || (lastSeen && lastSeen >= lastSeenFrom);
    const matchesDateTo = !lastSeenTo || (lastSeen && lastSeen <= lastSeenTo);
    return matchesSearch && matchesRole && matchesStatus && matchesHealth
      && (zoneFilter === 'all' || path.zoneId === zoneFilter)
      && (divisionFilter === 'all' || path.divisionId === divisionFilter)
      && (regionFilter === 'all' || path.regionId === regionFilter)
      && (areaFilter === 'all' || path.areaId === areaFilter)
      && (dbPointFilter === 'all' || path.dbPointId === dbPointFilter)
      && matchesDateFrom && matchesDateTo;
  }), [devices, search, roleFilter, statusFilter, healthFilter, zoneFilter, divisionFilter, regionFilter, areaFilter, dbPointFilter, lastSeenFrom, lastSeenTo, latestTelemetry, unitMap]);

  const counts = useMemo(() => ({
    registered: devices.length,
    active: devices.filter(device => device.status === 'approved_active').length,
    offline: devices.filter(device => effectiveHealth(latestTelemetry.get(device.id)) === 'offline').length,
    pending: devices.filter(device => ['pending_asm_review','pending_rsm_decision','pending_division_manager','pending_admin_exception'].includes(device.status)).length,
    rejected: devices.filter(device => device.status === 'rejected').length,
    revoked: devices.filter(device => device.status === 'revoked').length,
    blocked: devices.filter(device => effectiveHealth(latestTelemetry.get(device.id)) === 'permission_blocked').length
  }), [devices, latestTelemetry]);

  const openDetails = async (device: Device) => {
    if (!supabase) return;
    const requestId = ++detailRequestId.current;
    setSelectedId(device.id);
    setDetailDevice(device);
    setDetailLoading(true);
    setDetailError('');
    setApprovalEvents([]);
    setAuditEvents([]);
    setAlertEvents([]);
    const approvalRows: ApprovalEvent[] = [];
    const auditRows: AuditEvent[] = [];
    const alertRows: AlertEvent[] = [];
    const historyErrors: string[] = [];
    const historyPageSize = 1000;
    for (let offset = 0; ; offset += historyPageSize) {
      const { data, error } = await supabase.from('ims_device_approval_events')
        .select('id,stage,action,actor_role,reason,created_at').eq('device_id', device.id)
        .order('created_at', { ascending: false }).order('id', { ascending: true })
        .range(offset, offset + historyPageSize - 1);
      if (error) { historyErrors.push('Approval history: ' + error.message); break; }
      const page = (data || []) as ApprovalEvent[];
      approvalRows.push(...page);
      if (page.length < historyPageSize) break;
    }
    for (let offset = 0; ; offset += historyPageSize) {
      const { data, error } = await supabase.from('ims_device_audit_events')
        .select('id,action,actor_role,reason,created_at').eq('device_id', device.id)
        .order('created_at', { ascending: false }).order('id', { ascending: true })
        .range(offset, offset + historyPageSize - 1);
      if (error) { historyErrors.push('Audit history: ' + error.message); break; }
      const page = (data || []) as AuditEvent[];
      auditRows.push(...page);
      if (page.length < historyPageSize) break;
    }
    for (let offset = 0; ; offset += historyPageSize) {
      const { data, error } = await supabase.from('ims_alert_delivery_events')
        .select('id,delivery_channel,result,reason,attempted_at').eq('device_id', device.id)
        .order('attempted_at', { ascending: false }).order('id', { ascending: true })
        .range(offset, offset + historyPageSize - 1);
      if (error) { historyErrors.push('Alert history: ' + error.message); break; }
      const page = (data || []) as AlertEvent[];
      alertRows.push(...page);
      if (page.length < historyPageSize) break;
    }
    if (requestId !== detailRequestId.current) return;
    if (historyErrors.length) setDetailError(historyErrors.join(' · '));
    setApprovalEvents(approvalRows);
    setAuditEvents(auditRows);
    setAlertEvents(alertRows);
    setDetailLoading(false);
  };
  const closeDetails = () => {
    detailRequestId.current += 1;
    setSelectedId(null);
    setDetailDevice(null);
    setApprovalEvents([]);
    setAuditEvents([]);
    setAlertEvents([]);
    setDetailError('');
  };
  const exportList = () => {
    const rows = visibleDevices.map(device => {
      const path = unitPath(device);
      const health = latestTelemetry.get(device.id);
      return {
        'Employee Code': device.employee_code_snapshot,
        'Employee Name': device.employee_name_snapshot,
        Role: device.role_snapshot.toUpperCase(),
        Zone: path.zone,
        Division: path.division,
        Region: path.region,
        Area: path.area,
        'DB Point': path.dbPoint,
        Device: [device.manufacturer, device.device_model].filter(Boolean).join(' '),
        Battery: !telemetryIsFresh(health) || health?.battery_percent == null ? 'Stale / unknown' : health.battery_percent + '%',
        Network: telemetryIsFresh(health) ? networkLabel(health) : 'Stale / unknown',
        Status: STATUS_LABEL[device.status] || device.status,
        Health: HEALTH_LABEL[effectiveHealth(health)] || 'Unknown',
        'Health Score': healthScore(health) ? healthScore(health)!.score + ' / 100 (' + healthScore(health)!.classification + ')' : 'Unknown / incomplete',
        'Last Sync': dateTime(device.last_sync_at),
        Designation: device.device_designation,
        Platform: device.installation_type,
        'Installation ID': device.installation_id
      };
    });
    downloadExcel(rows, 'IMS_Device_Database_' + dhakaDate(new Date().toISOString()), 'Device Database');
  };
  const exportDetails = () => {
    if (!detailDevice) return;
    const path = unitPath(detailDevice);
    const health = latestTelemetry.get(detailDevice.id);
    const rows: Record<string, unknown>[] = [
      { Section: 'Employee Information', Field: 'Employee Code', Value: detailDevice.employee_code_snapshot },
      { Section: 'Employee Information', Field: 'Employee Name', Value: detailDevice.employee_name_snapshot },
      { Section: 'Employee Information', Field: 'Role', Value: detailDevice.role_snapshot.toUpperCase() },
      { Section: 'Organization', Field: 'Zone', Value: path.zone },
      { Section: 'Organization', Field: 'Division', Value: path.division },
      { Section: 'Organization', Field: 'Region', Value: path.region },
      { Section: 'Organization', Field: 'Area', Value: path.area },
      { Section: 'Organization', Field: 'DB Point', Value: path.dbPoint },
      { Section: 'Device', Field: 'Device', Value: [detailDevice.manufacturer, detailDevice.device_model].filter(Boolean).join(' ') },
      { Section: 'Device', Field: 'Platform', Value: detailDevice.installation_type },
      { Section: 'Device', Field: 'Installation ID', Value: detailDevice.installation_id },
      { Section: 'Device', Field: 'OS / App Version', Value: detailDevice.os_version + ' / ' + detailDevice.app_version },
      { Section: 'Registration', Field: 'Status', Value: STATUS_LABEL[detailDevice.status] || detailDevice.status },
      { Section: 'Registration', Field: 'Designation', Value: detailDevice.device_designation },
      { Section: 'Health', Field: 'Health State', Value: HEALTH_LABEL[effectiveHealth(health)] || 'Unknown' },
      { Section: 'Health', Field: 'Health Score', Value: healthScore(health) ? healthScore(health)!.score + ' / 100 (' + healthScore(health)!.classification + ')' : 'Unknown / incomplete' },
      { Section: 'Health', Field: 'Battery', Value: !telemetryIsFresh(health) || health?.battery_percent == null ? 'Stale / unknown' : health.battery_percent + '%' },
      { Section: 'Health', Field: 'Network', Value: telemetryIsFresh(health) ? networkLabel(health) : 'Stale / unknown' },
      { Section: 'Health', Field: 'Observed At', Value: dateTime(health?.observed_at || detailDevice.last_telemetry_at) },
      ...approvalEvents.map(event => ({ Section: 'Approval History', Field: event.stage + ' / ' + event.action, Value: event.reason, 'Actor Role': event.actor_role, 'Date/Time': dateTime(event.created_at) })),
      ...alertEvents.map(event => ({ Section: 'Alert Delivery', Field: event.delivery_channel + ' / ' + event.result, Value: event.reason, 'Date/Time': dateTime(event.attempted_at) })),
      ...auditEvents.map(event => ({ Section: 'Audit History', Field: event.action, Value: event.reason, 'Actor Role': event.actor_role, 'Date/Time': dateTime(event.created_at) }))
    ];
    downloadExcel(rows, safeName('IMS_Device_Details_' + detailDevice.employee_code_snapshot + '_' + detailDevice.id.slice(0, 8)), 'Device Details');
  };
  const printPdf = () => window.print();

  const health = selectedId ? latestTelemetry.get(selectedId) : undefined;
  const healthFresh = telemetryIsFresh(health);
  const detailPath = detailDevice ? unitPath(detailDevice) : null;

  return <section className="ims-management-page">
    {!selectedId ? <>
      <header className="ims-page-heading">
        <div><span className="ims-eyebrow">IMS UNIFIED INTELLIGENT MANAGEMENT SYSTEM</span><h2>{view === 'monitor' ? 'Device Health Monitor' : 'Device Database Dashboard'}</h2><p>Authorized device records and latest available health observations.</p></div>
        <div className="ims-toolbar ims-no-print">
          <button type="button" onClick={() => void loadDashboard()} disabled={loading}>↻ Refresh</button>
          <button type="button" onClick={exportList} disabled={!visibleDevices.length}>Excel Download</button>
          <button type="button" onClick={printPdf} disabled={!visibleDevices.length}>PDF / Print</button>
        </div>
      </header>
      <div className="ims-kpi-grid">
        {[
          ['Registered', counts.registered, 'all'],
          ['Active', counts.active, 'approved_active'],
          ['Offline', counts.offline, 'offline'],
          ['Pending Registration', counts.pending, 'pending'],
          ['Rejected', counts.rejected, 'rejected'],
          ['Revoked', counts.revoked, 'revoked'],
          ['Permission Blocked', counts.blocked, 'permission_blocked']
        ].map(([label, value, key]) => <button type="button" className="ims-kpi" key={String(label)} onClick={() => {
          if (key === 'offline' || key === 'permission_blocked') setHealthFilter(String(key));
          else if (key === 'all') { setStatusFilter('all'); setHealthFilter('all'); }
          else if (key === 'pending_asm_review') setStatusFilter('pending_asm_review');
          else setStatusFilter(String(key));
        }}><span>{label}</span><strong>{Number(value).toLocaleString('en-US')}</strong></button>)}
      </div>
      <section className="ims-list-panel">
        <div className="ims-list-heading"><div><h3>{view === 'monitor' ? 'Device Health & Connectivity' : 'Registered Device List'}</h3><span>{visibleDevices.length} matching device(s) · RLS-authorized records only</span></div></div>
        <div className="ims-filters ims-no-print">
          <input aria-label="Search devices" placeholder="Search employee, code, device or ID" value={search} onChange={event => setSearch(event.target.value)} />
          <select aria-label="Filter by zone" value={zoneFilter} onChange={event => setZoneFilter(event.target.value)}><option value="all">All Zones</option>{units.filter(unit => unit.unit_type === 'zone').map(unit => <option key={unit.id} value={unit.id}>{unit.name} · {unit.code}</option>)}</select>
          <select aria-label="Filter by division" value={divisionFilter} onChange={event => setDivisionFilter(event.target.value)}><option value="all">All Divisions</option>{units.filter(unit => unit.unit_type === 'division').map(unit => <option key={unit.id} value={unit.id}>{unit.name} · {unit.code}</option>)}</select>
          <select aria-label="Filter by region" value={regionFilter} onChange={event => setRegionFilter(event.target.value)}><option value="all">All Regions</option>{units.filter(unit => unit.unit_type === 'region').map(unit => <option key={unit.id} value={unit.id}>{unit.name} · {unit.code}</option>)}</select>
          <select aria-label="Filter by area" value={areaFilter} onChange={event => setAreaFilter(event.target.value)}><option value="all">All Areas</option>{units.filter(unit => unit.unit_type === 'asm_area').map(unit => <option key={unit.id} value={unit.id}>{unit.name} · {unit.code}</option>)}</select>
          <select aria-label="Filter by DB Point" value={dbPointFilter} onChange={event => setDbPointFilter(event.target.value)}><option value="all">All DB Points</option>{units.filter(unit => unit.unit_type === 'db_point').map(unit => <option key={unit.id} value={unit.id}>{unit.name} · {unit.code}</option>)}</select>
          <select aria-label="Filter by role" value={roleFilter} onChange={event => setRoleFilter(event.target.value)}><option value="all">All Roles</option>{['so','asm','rsm','admin','system_admin','national_admin','division_manager','zone_manager','mis','it'].map(role => <option key={role} value={role}>{role.toUpperCase()}</option>)}</select>
          <select aria-label="Filter by status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All Statuses</option><option value="pending">All Pending Approval Stages</option>{Object.entries(STATUS_LABEL).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select>
          <label className="ims-date-filter">Last Seen From<input aria-label="Last seen from" type="date" value={lastSeenFrom} onChange={event => setLastSeenFrom(event.target.value)} /></label>
          <label className="ims-date-filter">Last Seen To<input aria-label="Last seen to" type="date" value={lastSeenTo} onChange={event => setLastSeenTo(event.target.value)} /></label>
          <select aria-label="Filter by health" value={healthFilter} onChange={event => setHealthFilter(event.target.value)}><option value="all">All Health States</option>{Object.entries(HEALTH_LABEL).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select>
        </div>
        {loading ? <div className="ims-empty">Loading authorized device records…</div> : error && !devices.length ? <div className="ims-error" role="alert">{error}</div> : <div className="ims-table-scroll ims-print-area">
          <div className="ims-print-title"><strong>IMS Unified Intelligent Management System</strong><span>Device Database · Generated {dateTime(new Date().toISOString())}</span></div>
          <table className="ims-table"><thead><tr><th>Employee Code</th><th>Employee Name</th><th>Role</th><th>Region</th><th>Area</th><th>DB Point</th><th>Device / Model</th><th>Platform</th><th>Battery</th><th>Network</th><th>Health</th><th>Health Score</th><th>Status</th><th>Last Sync</th><th>Type</th></tr></thead>
            <tbody>{visibleDevices.map(device => {
              const path = unitPath(device);
              const latest = latestTelemetry.get(device.id);
              return <tr key={device.id}>
                <td>{device.employee_code_snapshot || '—'}</td>
                <td><button type="button" className="ims-name-link ims-no-print" onClick={() => void openDetails(device)}>{device.employee_name_snapshot || device.employee_code_snapshot || 'View Details'}</button><span className="ims-print-only">{device.employee_name_snapshot || device.employee_code_snapshot}</span></td>
                <td>{device.role_snapshot.toUpperCase()}</td><td>{path.region}</td><td>{path.area}</td><td>{path.dbPoint}</td>
                <td>{[device.manufacturer, device.device_model].filter(Boolean).join(' ') || '—'}</td><td>{device.installation_type}</td>
                <td>{!telemetryIsFresh(latest) || latest?.battery_percent == null ? 'Stale / unknown' : latest.battery_percent + '%'}</td>
                <td>{telemetryIsFresh(latest) ? networkLabel(latest) : 'Stale / unknown'}</td><td>{HEALTH_LABEL[effectiveHealth(latest)] || 'Unknown'}</td><td>{healthScore(latest) ? healthScore(latest)!.score + ' / 100' : 'Unknown'}</td>
                <td><span className={'ims-state ims-state-' + device.status}>{STATUS_LABEL[device.status] || device.status}</span></td>
                <td>{dateTime(device.last_sync_at)}</td><td>{device.device_designation}</td>
              </tr>;
            })}</tbody>
          </table>
          {!visibleDevices.length && <div className="ims-empty">No device records match the current filters.</div>}
          <footer className="ims-print-footer">Confidential · Visible records are limited by the signed-in user's authorization.</footer>
        </div>}
        {error && devices.length > 0 && <p className="ims-inline-warning">{error}</p>}
      </section>
    </> : <section className="ims-details-page">
      <header className="ims-page-heading ims-no-print"><div><span className="ims-eyebrow">IMS DEVICE RECORD</span><h2>Device Details</h2><p>{detailDevice?.employee_name_snapshot} · {detailDevice?.employee_code_snapshot}</p></div>
        <div className="ims-toolbar"><button type="button" onClick={closeDetails}>← Back to Dashboard</button><button type="button" onClick={() => detailDevice && void openDetails(detailDevice)}>↻ Refresh</button><button type="button" onClick={exportDetails} disabled={!detailDevice || detailLoading}>Excel Download</button><button type="button" onClick={printPdf} disabled={!detailDevice || detailLoading}>PDF / Print</button></div>
      </header>
      {detailLoading && <div className="ims-empty">Loading device details and history…</div>}
      {detailError && <div className="ims-inline-warning" role="alert">{detailError}</div>}
      {detailDevice && !detailLoading && <div className="ims-print-area">
        <div className="ims-print-title"><strong>IMS Unified Intelligent Management System — Device Details</strong><span>Generated {dateTime(new Date().toISOString())}</span></div>
        <section className="ims-detail-card"><h3>Employee Information</h3><dl><div><dt>Employee Name</dt><dd>{detailDevice.employee_name_snapshot || '—'}</dd></div><div><dt>Employee Code</dt><dd>{detailDevice.employee_code_snapshot || '—'}</dd></div><div><dt>Role</dt><dd>{detailDevice.role_snapshot.toUpperCase()}</dd></div><div><dt>Zone</dt><dd>{detailPath?.zone}</dd></div><div><dt>Division</dt><dd>{detailPath?.division}</dd></div><div><dt>Region</dt><dd>{detailPath?.region}</dd></div><div><dt>Area</dt><dd>{detailPath?.area}</dd></div><div><dt>DB Point</dt><dd>{detailPath?.dbPoint}</dd></div></dl></section>
        <section className="ims-detail-card"><h3>Device / Installation Information</h3><dl><div><dt>Manufacturer / Model</dt><dd>{[detailDevice.manufacturer, detailDevice.device_model].filter(Boolean).join(' ') || '—'}</dd></div><div><dt>Platform</dt><dd>{detailDevice.installation_type}</dd></div><div><dt>Installation ID</dt><dd>{detailDevice.installation_id}</dd></div><div><dt>OS / App Version</dt><dd>{detailDevice.os_version} / {detailDevice.app_version}</dd></div><div><dt>Designation</dt><dd>{detailDevice.device_designation}</dd></div></dl></section>
        <section className="ims-detail-card"><h3>Registration and Approval</h3><dl><div><dt>Status</dt><dd>{STATUS_LABEL[detailDevice.status] || detailDevice.status}</dd></div><div><dt>Requested</dt><dd>{dateTime(detailDevice.registration_requested_at)}</dd></div><div><dt>Reviewed</dt><dd>{dateTime(detailDevice.reviewed_at)}</dd></div><div><dt>Activated</dt><dd>{dateTime(detailDevice.activated_at)}</dd></div><div><dt>Revoked</dt><dd>{dateTime(detailDevice.revoked_at)}</dd></div></dl>
          <HistoryTable title="Approval History" rows={approvalEvents.map(event => ({ date: dateTime(event.created_at), action: event.stage + ' · ' + event.action, actor: event.actor_role, reason: event.reason }))} />
        </section>
        <section className="ims-detail-card"><h3>Current / Last-known Health</h3><p className="ims-observation">Observation time: {dateTime(health?.observed_at || detailDevice.last_telemetry_at)} · {telemetryIsFresh(health) ? 'Recent observation; not a live connection.' : 'Stale / last-known observation; not current device status.'}</p><dl><div><dt>Health</dt><dd>{HEALTH_LABEL[effectiveHealth(health)] || 'Unknown'}</dd></div><div><dt>Health Score</dt><dd>{healthScore(health) ? healthScore(health)!.score + ' / 100 · ' + healthScore(health)!.classification : 'Unknown / incomplete'}</dd></div><div><dt>Battery</dt><dd>{!healthFresh || health?.battery_percent == null ? 'Stale / unknown' : health.battery_percent + '%'}</dd></div><div><dt>Charging</dt><dd>{!healthFresh || health?.is_charging == null ? 'Stale / unknown' : health.is_charging ? 'Yes' : 'No'}</dd></div><div><dt>Network</dt><dd>{telemetryIsFresh(health) ? networkLabel(health) : 'Stale / unknown'}</dd></div><div><dt>Last Sync</dt><dd>{dateTime(detailDevice.last_sync_at)}</dd></div><div><dt>Internet Reachable</dt><dd>{!healthFresh || health?.internet_reachable == null ? 'Stale / unknown' : health.internet_reachable ? 'Yes' : 'No'}</dd></div><div><dt>Notifications</dt><dd>{!healthFresh || health?.notification_permission == null ? 'Stale / unknown' : health.notification_permission ? 'Allowed' : 'Blocked'}</dd></div><div><dt>Exact Alarm</dt><dd>{!healthFresh || health?.exact_alarm_allowed == null ? 'Stale / unknown' : health.exact_alarm_allowed ? 'Allowed' : 'Not Allowed'}</dd></div><div><dt>Background Restricted</dt><dd>{!healthFresh || health?.background_restricted == null ? 'Stale / unknown' : health.background_restricted ? 'Yes' : 'No'}</dd></div><div><dt>Text-to-Speech</dt><dd>{!healthFresh || health?.tts_available == null ? 'Stale / unknown' : health.tts_available ? 'Available' : 'Unavailable'}</dd></div></dl>
        </section>
        <section className="ims-detail-card"><h3>IMS Reminder / Voice Alert Delivery History</h3><HistoryTable title="Delivery History" rows={alertEvents.map(event => ({ date: dateTime(event.attempted_at), action: event.delivery_channel + ' · ' + event.result, actor: 'System', reason: event.reason }))} /></section>
        <section className="ims-detail-card"><h3>Audit History</h3><HistoryTable title="Audit History" rows={auditEvents.map(event => ({ date: dateTime(event.created_at), action: event.action, actor: event.actor_role, reason: event.reason }))} /></section>
        <footer className="ims-print-footer">Confidential · Device details shown only within the signed-in user's authorized scope.</footer>
      </div>}
    </section>}
  </section>;
}

function HistoryTable({ title, rows }: { title: string; rows: { date: string; action: string; actor: string; reason: string }[] }) {
  return <div className="ims-history"><h4>{title}</h4>{rows.length ? <div className="ims-table-scroll"><table className="ims-table"><thead><tr><th>Date / Time</th><th>Action</th><th>Actor</th><th>Reason</th></tr></thead><tbody>{rows.map((row, index) => <tr key={index}><td>{row.date}</td><td>{row.action}</td><td>{row.actor || '—'}</td><td>{row.reason || '—'}</td></tr>)}</tbody></table></div> : <p>No history records are available.</p>}</div>;
}

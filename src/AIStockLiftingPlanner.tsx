import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, RefreshCw, Search, ShieldAlert, Store } from 'lucide-react';
import { supabase } from './lib/supabase';
import './ai-stock-lifting.css';

type OrgUnit = { id: string; code: string; name: string; unit_type: 'so' | 'db_point'; parent_id: string | null };
type SalesReport = { id: string; report_date: string; so_unit_id: string; db_point_unit_id: string | null; status: string };
type SalesLine = { report_id: string; sku_id: string; order_qty: number | string; ims_qty: number | string };
type Sku = { id: string; sku_code: string; sku_name: string; category: string | null; sub_category: string | null };
type StockDocument = { document_key: string; scope_db_code: string; payload: unknown; updated_at: string };
type StockRow = { skuCode?: string; quantity?: number | string; updatedAt?: string };
type Demand = { id: string; workflow_status: string; distributor_location_id: string };
type DemandLine = { demand_id: string; sku_id: string; requested_cartons: number | string };
type Location = { id: string; org_unit_id: string | null; location_code: string; location_name: string };
type PointActivity = { so: OrgUnit; dbName: string; lastOrder: string | null; lastIms: string | null; orderDays: number | null; imsDays: number | null; orderQty: number; imsQty: number };

const quantity = (value: unknown) => Math.max(0, Number(value) || 0);
const signedNumber = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const localDate = (date = new Date()) => date.toLocaleDateString('en-CA');
const dateOffset = (days: number) => localDate(new Date(Date.now() - days * 86400000));
const daysSince = (date: string | null, today: string) => date ? Math.max(0, Math.floor((Date.parse(today + 'T00:00:00Z') - Date.parse(date + 'T00:00:00Z')) / 86400000)) : null;
const fmt = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });
const errorText = (value: unknown) => value instanceof Error ? value.message : String(value || 'Unknown data source error');

export default function AIStockLiftingPlanner() {
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [sourceErrors, setSourceErrors] = useState<string[]>([]);
  const [units, setUnits] = useState<OrgUnit[]>([]);
  const [reports, setReports] = useState<SalesReport[]>([]);
  const [lines, setLines] = useState<SalesLine[]>([]);
  const [skus, setSkus] = useState<Sku[]>([]);
  const [stockDocs, setStockDocs] = useState<StockDocument[]>([]);
  const [demands, setDemands] = useState<Demand[]>([]);
  const [demandLines, setDemandLines] = useState<DemandLine[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [activityDays, setActivityDays] = useState(6);
  const [historyDays, setHistoryDays] = useState(30);
  const [planningDays, setPlanningDays] = useState(6);
  const [safetyDays, setSafetyDays] = useState(2);
  const [minimumStock, setMinimumStock] = useState(0);
  const [maximumStock, setMaximumStock] = useState(0);
  const [cartonStep, setCartonStep] = useState(1);
  const [selectedDb, setSelectedDb] = useState('');
  const [showAllPoints, setShowAllPoints] = useState(false);
  const [skuSearch, setSkuSearch] = useState('');
  const [editedQuantities, setEditedQuantities] = useState<Record<string, string>>({});
  const today = localDate();

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!supabase) {
        setSourceErrors(['Supabase connection is not configured.']);
        return;
      }
      setLoading(true);
      setSourceErrors([]);
      const fromDate = dateOffset(180);
      const { data: authData, error: authError } = await supabase.auth.getUser();
      const [unitResult, reportResult, skuResult, stockResult, demandResult, locationResult, roleResult] = await Promise.all([
        supabase.from('org_units').select('id,code,name,unit_type,parent_id').eq('is_active', true).in('unit_type', ['so', 'db_point']),
        supabase.from('sales_entry_reports').select('id,report_date,so_unit_id,db_point_unit_id,status').in('status', ['approved', 'pending_asm', 'pending_rsm', 'returned_to_so', 'returned_to_asm']).is('deleted_at', null).gte('report_date', fromDate).lte('report_date', today).order('report_date', { ascending: false }).limit(5000),
        supabase.from('sku_items').select('id,sku_code,sku_name,category,sub_category').eq('is_active', true).order('sku_code'),
        supabase.from('sku_stock_documents').select('document_key,scope_db_code,payload,updated_at').eq('document_type', 'db_stock'),
        supabase.from('supply_chain_demands').select('id,workflow_status,distributor_location_id').neq('workflow_status', 'cancelled').limit(5000),
        supabase.from('supply_chain_locations').select('id,org_unit_id,location_code,location_name').eq('location_type', 'distributor').eq('is_active', true),
        authData.user ? supabase.from('supply_chain_role_assignments').select('id,role_key').eq('user_id', authData.user.id).eq('is_active', true).eq('is_primary', true).limit(1) : Promise.resolve({ data: [], error: authError || new Error('Please sign in to check Supply Chain scope.') }),
      ]);
      const failures: string[] = [];
      if (unitResult.error) failures.push('Organization Points: ' + unitResult.error.message);
      if (reportResult.error) failures.push('Approved Sales/IMS: ' + reportResult.error.message);
      if (skuResult.error) failures.push('SKU Master: ' + skuResult.error.message);
      if (stockResult.error) failures.push('Central Distributor Stock: ' + stockResult.error.message);
      if (demandResult.error) failures.push('Pending Demand: ' + demandResult.error.message);
      if (locationResult.error) failures.push('Distributor Mapping: ' + locationResult.error.message);
      if (roleResult.error) failures.push('Pending Demand: ' + roleResult.error.message);
      else if (!roleResult.data?.length) failures.push('Pending Demand: No active Supply Chain role is assigned to this account.');

      const reportRows = reportResult.data || [];
      const demandRows = demandResult.data || [];
      const [lineResult, demandLineResult] = await Promise.all([
        reportRows.length ? supabase.from('sales_entry_lines').select('report_id,sku_id,order_qty,ims_qty').in('report_id', reportRows.map(row => row.id)) : Promise.resolve({ data: [], error: null }),
        demandRows.length ? supabase.from('supply_chain_demand_lines').select('demand_id,sku_id,requested_cartons').in('demand_id', demandRows.map(row => row.id)) : Promise.resolve({ data: [], error: null }),
      ]);
      if (lineResult.error) failures.push('Sales/IMS SKU Lines: ' + lineResult.error.message);
      if (demandLineResult.error) failures.push('Demand SKU Lines: ' + demandLineResult.error.message);
      if (!alive) return;
      setSourceErrors(failures);
      setUnits((unitResult.data || []) as OrgUnit[]);
      setReports(reportRows as SalesReport[]);
      setLines((lineResult.data || []) as SalesLine[]);
      setSkus((skuResult.data || []) as Sku[]);
      setStockDocs((stockResult.data || []) as StockDocument[]);
      setDemands(demandRows as Demand[]);
      setDemandLines((demandLineResult.data || []) as DemandLine[]);
      setLocations((locationResult.data || []) as Location[]);
      setLoading(false);
    };
    void load().catch(error => {
      if (alive) {
        setSourceErrors([errorText(error)]);
        setLoading(false);
      }
    });
    return () => { alive = false; };
  }, [refreshKey, today]);

  const dbPoints = useMemo(() => units.filter(unit => unit.unit_type === 'db_point').sort((a, b) => a.name.localeCompare(b.name)), [units]);
  const soUnits = useMemo(() => units.filter(unit => unit.unit_type === 'so'), [units]);
  const pointActivity = useMemo(() => {
    const linesByReport = new Map<string, SalesLine[]>();
    for (const line of lines) linesByReport.set(line.report_id, [...(linesByReport.get(line.report_id) || []), line]);
    return soUnits.map(so => {
      const db = dbPoints.find(point => point.id === so.parent_id);
      let lastOrder: string | null = null, lastIms: string | null = null, orderQty = 0, imsQty = 0;
      for (const report of reports.filter(row => row.status === 'approved' && row.so_unit_id === so.id)) {
        const reportLines = linesByReport.get(report.id) || [];
        const orderForDay = reportLines.reduce((sum, line) => sum + quantity(line.order_qty), 0);
        const imsForDay = reportLines.reduce((sum, line) => sum + quantity(line.ims_qty), 0);
        if (orderForDay > 0 && (!lastOrder || report.report_date > lastOrder)) lastOrder = report.report_date;
        if (imsForDay > 0 && (!lastIms || report.report_date > lastIms)) lastIms = report.report_date;
        orderQty += orderForDay;
        imsQty += imsForDay;
      }
      return { so, dbName: db?.name || 'Unassigned DB Point', lastOrder, lastIms, orderDays: daysSince(lastOrder, today), imsDays: daysSince(lastIms, today), orderQty, imsQty } satisfies PointActivity;
    }).sort((a, b) => (b.imsDays ?? 99999) - (a.imsDays ?? 99999));
  }, [soUnits, dbPoints, reports, lines, today]);

  const alertPoints = useMemo(() => pointActivity.filter(row => row.orderDays === null || row.imsDays === null || row.orderDays >= activityDays || row.imsDays >= activityDays), [pointActivity, activityDays]);
  const visiblePoints = showAllPoints ? pointActivity : alertPoints;

  const selectedPoint = dbPoints.find(point => point.code === selectedDb) || dbPoints[0] || null;
  useEffect(() => {
    if (!selectedDb && dbPoints.length) setSelectedDb(dbPoints[0].code);
    else if (selectedDb && !dbPoints.some(point => point.code === selectedDb)) setSelectedDb(dbPoints[0]?.code || '');
  }, [dbPoints, selectedDb]);

  const planRows = useMemo(() => {
    if (!selectedPoint) return [];
    const historyStart = dateOffset(historyDays);
    const reportIds = new Set(reports.filter(report => report.status === 'approved' && report.db_point_unit_id === selectedPoint.id && report.report_date >= historyStart && report.report_date <= today).map(report => report.id));
    const pendingReportIds = new Set(reports.filter(report => ['pending_asm', 'pending_rsm', 'returned_to_so', 'returned_to_asm'].includes(report.status) && report.db_point_unit_id === selectedPoint.id).map(report => report.id));
    const skuSales = new Map<string, number>();
    const pendingSoOrderBySku = new Map<string, number>();
    for (const line of lines) {
      if (reportIds.has(line.report_id)) skuSales.set(line.sku_id, (skuSales.get(line.sku_id) || 0) + quantity(line.ims_qty));
      if (pendingReportIds.has(line.report_id)) pendingSoOrderBySku.set(line.sku_id, (pendingSoOrderBySku.get(line.sku_id) || 0) + quantity(line.order_qty));
    }
    const locationIds = new Set(locations.filter(location => location.org_unit_id === selectedPoint.id).map(location => location.id));
    const selectedDemands = demands.filter(demand => locationIds.has(demand.distributor_location_id));
    const pendingDemandIds = new Set(selectedDemands.filter(demand => demand.workflow_status !== 'delivery_pending').map(demand => demand.id));
    const deliveryQueueIds = new Set(selectedDemands.filter(demand => demand.workflow_status === 'delivery_pending').map(demand => demand.id));
    const pendingDemandBySku = new Map<string, number>();
    const deliveryQueueBySku = new Map<string, number>();
    for (const line of demandLines) {
      if (pendingDemandIds.has(line.demand_id)) pendingDemandBySku.set(line.sku_id, (pendingDemandBySku.get(line.sku_id) || 0) + quantity(line.requested_cartons));
      if (deliveryQueueIds.has(line.demand_id)) deliveryQueueBySku.set(line.sku_id, (deliveryQueueBySku.get(line.sku_id) || 0) + quantity(line.requested_cartons));
    }
    const stockDoc = stockDocs.find(doc => doc.scope_db_code.toUpperCase() === selectedPoint.code.toUpperCase() || doc.document_key.toUpperCase() === selectedPoint.code.toUpperCase());
    const stock = new Map<string, number>();
    if (stockDoc && Array.isArray(stockDoc.payload)) for (const row of stockDoc.payload as StockRow[]) stock.set(String(row.skuCode || '').toUpperCase(), signedNumber(row.quantity));
    const allRows = skus.map(sku => {
      const averageDaily = (skuSales.get(sku.id) || 0) / historyDays;
      const currentStock = stockDoc ? (stock.get(sku.sku_code.toUpperCase()) ?? 0) : null;
      const demandPending = pendingDemandBySku.get(sku.id) || 0;
      const pendingSoOrder = pendingSoOrderBySku.get(sku.id) || 0;
      const deliveryPending = deliveryQueueBySku.get(sku.id) || 0;
      const requirement = averageDaily * planningDays;
      const safety = averageDaily * safetyDays;
      const targetStock = Math.max(requirement + safety, minimumStock);
      const rawSuggested = currentStock === null ? 0 : Math.max(0, targetStock - currentStock - deliveryPending);
      const maxAllowed = maximumStock > 0 && currentStock !== null ? Math.max(0, maximumStock - currentStock - deliveryPending) : rawSuggested;
      const suggested = currentStock === null ? 0 : Math.ceil(Math.min(rawSuggested, maxAllowed) / cartonStep) * cartonStep;
      const coverageDays = averageDaily > 0 && currentStock !== null ? currentStock / averageDaily : null;
      return { skuId: sku.id, code: sku.sku_code, name: sku.sku_name, category: sku.category || '', averageDaily, currentStock, demandPending, pendingSoOrder, deliveryPending, requirement, safety, suggested, coverageDays, edited: editedQuantities[sku.sku_code] };
    });
    const positiveSales = allRows.filter(row => row.averageDaily > 0).sort((a, b) => a.averageDaily - b.averageDaily);
    const slowCut = positiveSales.length ? positiveSales[Math.floor((positiveSales.length - 1) * 0.25)].averageDaily : 0;
    const fastCut = positiveSales.length ? positiveSales[Math.floor((positiveSales.length - 1) * 0.75)].averageDaily : Number.POSITIVE_INFINITY;
    return allRows.map(row => ({
      ...row,
      movement: row.averageDaily <= 0 ? 'NO SALES' : row.averageDaily >= fastCut ? 'FAST' : row.averageDaily <= slowCut ? 'SLOW' : 'NORMAL',
      risk: row.currentStock === null ? 'DATA MISSING' : row.averageDaily <= 0 ? 'NO RECENT SALES' : (row.coverageDays !== null && row.coverageDays < planningDays) ? 'STOCK-OUT RISK' : (maximumStock > 0 && row.currentStock > maximumStock) ? 'OVERSTOCK' : 'COVERED',
    })).filter(row => !skuSearch.trim() || (row.code + ' ' + row.name + ' ' + row.category).toLowerCase().includes(skuSearch.trim().toLowerCase())).sort((a, b) => b.suggested - a.suggested);
  }, [selectedPoint, reports, lines, locations, demands, demandLines, stockDocs, skus, historyDays, planningDays, safetyDays, minimumStock, maximumStock, cartonStep, today, skuSearch, editedQuantities]);

  const stockReady = !!selectedPoint && stockDocs.some(doc => doc.scope_db_code.toUpperCase() === selectedPoint.code.toUpperCase() || doc.document_key.toUpperCase() === selectedPoint.code.toUpperCase());
  const demandReady = !sourceErrors.some(error => /Pending Demand|Demand SKU Lines|Distributor Mapping/.test(error));
  const salesReady = !sourceErrors.some(error => /Approved Sales|Sales\/IMS SKU Lines|SKU Master|Organization Points/.test(error));
  const canCalculate = salesReady && demandReady && stockReady && !!selectedPoint && planRows.length > 0;
  const exportPlan = () => {
    if (!canCalculate) return;
    const headers = ['DB Code','DB Point','SKU Code','SKU Name','Average Daily IMS','Current Stock','Pending SO Order','Pending Distributor Demand','Approved Delivery Queue','Planning Days','Safety Stock','Stock Coverage Days','Movement','Stock Risk','Recommended Lifting'];
    const rows = planRows.map(row => [selectedPoint?.code, selectedPoint?.name, row.code, row.name, row.averageDaily, row.currentStock, row.pendingSoOrder, row.demandPending, row.deliveryPending, planningDays, row.safety, row.coverageDays, row.movement, row.risk, Number(row.edited ?? row.suggested)]);
    const csv = [headers, ...rows].map(row => row.map(value => '"' + String(value ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'AI_Lifting_Plan_' + selectedPoint?.code + '_' + today + '.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return <div className="ai-stock-planner">
    <div className="ai-stock-heading"><div><Store size={17}/><div><strong>SALES POINT ACTIVITY & DISTRIBUTOR LIFTING PLANNER</strong><span>Central approved Sales/IMS · Distributor stock · Pending demand</span></div></div><button type="button" onClick={() => setRefreshKey(value => value + 1)} disabled={loading}><RefreshCw size={13}/> REFRESH DATA</button></div>
    {sourceErrors.length > 0 && <div className="ai-stock-warning"><ShieldAlert size={16}/><div><strong>Some required central data sources are unavailable</strong><p>{sourceErrors.join(' · ')}</p><small>Missing or inaccessible sources are never treated as zero stock or zero pending demand.</small></div></div>}
    <section className="ai-stock-panel">
      <header><div><Search size={15}/><h3>SALES POINT / SO ACTIVITY GAP</h3></div><span>{alertPoints.length} POINTS NEED ATTENTION</span></header>
      <div className="ai-stock-filters">
        <label>NO ORDER / IMS ALERT AFTER<select value={activityDays} onChange={event => setActivityDays(Number(event.target.value))}><option value={3}>3 Days</option><option value={6}>6 Days</option><option value={10}>10 Days</option></select></label>
        <label className="ai-stock-check"><input type="checkbox" checked={showAllPoints} onChange={event => setShowAllPoints(event.target.checked)}/> Show all active SOs</label>
      </div>
      <div className="ai-stock-table-wrap"><table><thead><tr><th>SO / SALES POINT</th><th>DB POINT</th><th>LAST ORDER</th><th>NO ORDER DAYS</th><th>LAST IMS</th><th>NO IMS DAYS</th><th>STATUS</th></tr></thead><tbody>
        {visiblePoints.map(row => {
          const alert = row.orderDays === null || row.imsDays === null || row.orderDays >= activityDays || row.imsDays >= activityDays;
          const status = row.orderDays === null && row.imsDays === null ? 'NO RECENT HISTORY' : alert ? 'ACTION REQUIRED' : 'ACTIVE';
          return <tr key={row.so.id}><td><strong>{row.so.name || row.so.code}</strong><small>{row.so.code}</small></td><td>{row.dbName}</td><td>{row.lastOrder || 'No record'}</td><td>{row.orderDays === null ? '—' : row.orderDays}</td><td>{row.lastIms || 'No record'}</td><td>{row.imsDays === null ? '—' : row.imsDays}</td><td><b className={'ai-stock-status ' + (status === 'ACTIVE' ? 'good' : status === 'NO RECENT HISTORY' ? 'neutral' : 'risk')}>{status}</b></td></tr>;
        })}
      </tbody></table>{loading && <p className="ai-stock-empty">Loading central activity data…</p>}{!loading && !visiblePoints.length && <p className="ai-stock-empty">No sales points match the selected alert threshold.</p>}</div>
      <p className="ai-stock-note">Activity is calculated per active SO from approved Order and IMS lines. No approved activity in the last 180 days is shown separately and is not mislabelled as a recent sales stoppage.</p>
    </section>
    <section className="ai-stock-panel">
      <header><div><PackageIcon/><h3>AI DISTRIBUTOR DEMAND & LIFTING PLAN</h3></div><span>PROVISIONAL ANALYSIS</span></header>
      <div className="ai-stock-filters ai-stock-plan-filters">
        <label>DISTRIBUTOR / DB POINT<select value={selectedDb} onChange={event => { setSelectedDb(event.target.value); setEditedQuantities({}); }}><option value="">Select DB Point</option>{dbPoints.map(point => <option key={point.id} value={point.code}>{point.name} ({point.code})</option>)}</select></label>
        <label>SALES HISTORY<select value={historyDays} onChange={event => setHistoryDays(Number(event.target.value))}><option value={7}>Last 7 Days</option><option value={15}>Last 15 Days</option><option value={30}>Last 30 Days</option><option value={60}>Last 60 Days</option></select></label>
        <label>PLANNING PERIOD<select value={planningDays} onChange={event => setPlanningDays(Number(event.target.value))}><option value={3}>3 Days</option><option value={6}>6 Days</option><option value={7}>7 Days</option><option value={10}>10 Days</option><option value={15}>15 Days</option><option value={30}>30 Days</option></select></label>
        <label>SAFETY STOCK (DAYS)<input type="number" min="0" max="30" value={safetyDays} onChange={event => setSafetyDays(Math.max(0, Math.min(30, Number(event.target.value) || 0)))}/></label>
        <label>MINIMUM STOCK (CTN)<input type="number" min="0" value={minimumStock} onChange={event => setMinimumStock(Math.max(0, Number(event.target.value) || 0))}/></label>
        <label>MAXIMUM STOCK (CTN)<input type="number" min="0" value={maximumStock} onChange={event => setMaximumStock(Math.max(0, Number(event.target.value) || 0))}/></label>
        <label>CARTON ROUNDING<select value={cartonStep} onChange={event => setCartonStep(Number(event.target.value))}><option value={1}>Whole Carton</option><option value={0.5}>0.5 Carton</option><option value={0.25}>0.25 Carton</option></select></label>
        <label className="ai-stock-search">SEARCH SKU<input value={skuSearch} onChange={event => setSkuSearch(event.target.value)} placeholder="SKU code or product name"/></label>
      </div>
      <div className="ai-stock-readiness">
        <span className={stockReady ? 'ready' : 'blocked'}>{stockReady ? 'CENTRAL STOCK FOUND' : 'CENTRAL STOCK SNAPSHOT MISSING'}</span>
        <span className={demandReady ? 'ready' : 'blocked'}>{demandReady ? 'PENDING DEMAND SOURCE CHECKED' : 'PENDING DEMAND UNAVAILABLE'}</span>
        <span className={salesReady ? 'ready' : 'blocked'}>{salesReady ? 'APPROVED SALES SOURCE CHECKED' : 'SALES SOURCE UNAVAILABLE'}</span>
        <span className="blocked">FACTORY SUPPLY TRACKING NOT AVAILABLE</span>
        <span className="blocked">DEPOT TRANSFER TRACKING NOT AVAILABLE</span>
        <span className="blocked">DISPATCH / RECEIPT TRACKING NOT AVAILABLE</span>
      </div>
      <div className="ai-stock-table-wrap"><table><thead><tr><th>SKU</th><th>AVG DAILY IMS</th><th>CURRENT STOCK</th><th>PENDING SO ORDER</th><th>PENDING DB DEMAND</th><th>APPROVED DELIVERY QUEUE</th><th>PERIOD NEED</th><th>SAFETY STOCK</th><th>STOCK COVERAGE</th><th>MOVEMENT</th><th>STOCK RISK</th><th>AI LIFTING</th><th>EDIT</th></tr></thead><tbody>
        {planRows.map(row => <tr key={row.skuId}><td><strong>{row.name}</strong><small>{row.code}</small></td><td>{fmt(row.averageDaily)}</td><td>{row.currentStock === null ? '—' : fmt(row.currentStock)}</td><td>{salesReady ? fmt(row.pendingSoOrder) : '—'}</td><td>{demandReady ? fmt(row.demandPending) : '—'}</td><td>{demandReady ? fmt(row.deliveryPending) : '—'}</td><td>{salesReady ? fmt(row.requirement) : '—'}</td><td>{salesReady ? fmt(row.safety) : '—'}</td><td>{row.coverageDays === null ? '—' : fmt(row.coverageDays) + ' days'}</td><td>{salesReady ? row.movement : '—'}</td><td>{stockReady ? row.risk : 'DATA MISSING'}</td><td><strong>{canCalculate ? fmt(row.edited === undefined ? row.suggested : quantity(row.edited)) : '—'}</strong></td><td><input className="ai-stock-qty-edit" type="number" min="0" step="0.01" value={row.edited ?? String(row.suggested)} onChange={event => setEditedQuantities(current => ({ ...current, [row.code]: event.target.value }))}/></td></tr>)}
      </tbody></table>{!selectedPoint && <p className="ai-stock-empty">No accessible Distributor / DB Point is available for this account.</p>}{selectedPoint && !stockReady && <p className="ai-stock-empty">No central stock snapshot exists for {selectedPoint.name}. Upload or synchronize a verified DB stock snapshot before using the lifting calculation.</p>}{selectedPoint && stockReady && !planRows.length && <p className="ai-stock-empty">No active SKU master records are available.</p>}</div>
      <div className="ai-stock-plan-footer"><div><strong>Calculation:</strong> Max(Period Need + Safety Stock, Minimum Stock) − Current Stock − Approved Delivery Queue, capped by Maximum Stock and rounded to the selected Carton step. Pending SO Order and Distributor Demand are displayed separately; neither is treated as received stock.</div><button type="button" onClick={exportPlan} disabled={!canCalculate}><Download size={13}/> EXPORT PROVISIONAL PLAN</button></div>
      <div className="ai-stock-warning compact"><AlertTriangle size={15}/><div><strong>Final submission is locked until dispatch and receipt tracking is available.</strong><p>The current Supply Chain database does not yet record factory supply, depot transfers, SKU-wise dispatch, partial delivery, in-transit quantity or confirmed receipt. The displayed lifting quantity is provisional; do not submit it as a final demand until every pending supply stage is reconciled.</p></div></div>
    </section>
    <p className="ai-stock-note">All quantities are in Cartons. Stock and demand are read from central, scope-controlled sources. No localStorage stock is used for this analysis.</p>
  </div>;
}

function PackageIcon() {
  return <span className="ai-stock-package-icon">SKU</span>;
}

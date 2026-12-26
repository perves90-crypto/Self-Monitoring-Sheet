import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ClipboardList, Clock3, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from './lib/supabase';
import SupplyChainMasterDataImport from './SupplyChainMasterDataImport';
import CompanySetupWizard from './CompanySetupWizard';
import DepotInventory from './DepotInventory';
import SupplyChainDemandWorkflow from './SupplyChainDemandWorkflow';

type DemandRow = {
  id: string;
  demand_number: string;
  workflow_status: string;
  assigned_role: string;
  created_at: string;
  updated_at: string;
  bank_name: string;
  deposit_amount: number;
  deposit_date: string;
  distributor_location_id: string;
  depot_location_id: string | null;
  remarks: string | null;
};
type LocationRow = { id: string; location_name: string; location_code: string; location_type: string };
type EventRow = { id: string; demand_id: string; action: string; actor_role: string; from_status: string | null; to_status: string; reason: string; created_at: string };

const roleLabels: Record<string, string> = {
  primary: 'Primary', distributor: 'Distributor', asm: 'ASM', rsm: 'RSM',
  admin_department: 'Admin Department', order_management: 'Order Management',
  finance: 'Finance', distribution_manager: 'Distribution Manager', depot: 'Depot', factory: 'Factory', system_owner: 'Founder / System Owner'
};
const statusLabels: Record<string, string> = {
  pending_asm: 'Pending ASM', pending_rsm: 'Pending RSM', pending_admin: 'Pending Admin Department',
  pending_order_management: 'Pending Order Management', pending_finance: 'Pending Finance',
  pending_distribution_manager: 'Pending Distribution Manager', delivery_pending: 'Delivery Pending',
  cancelled: 'Cancelled'
};

export default function SupplyChainManagement({ role, companyId, concernId, canManageMasterData = false, isSystemOwner = false }: { role: string | null; companyId: string | null; concernId: string | null; canManageMasterData?: boolean; isSystemOwner?: boolean }) {
  const [rows, setRows] = useState<DemandRow[]>([]);
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const allowedSections = ['Master Data Import', 'Depot Inventory Overview', 'Batch-wise Stock'];
  const [section, setSection] = useState(() => {
    try {
      const saved = localStorage.getItem('sms-active-submenu-name') || '';
      return allowedSections.includes(saved) ? saved : 'Depot Inventory Overview';
    } catch { return 'Depot Inventory Overview'; }
  });

  useEffect(() => {
    const saved = (() => { try { return localStorage.getItem('sms-active-submenu-name'); } catch { return null; } })();
    if (saved && allowedSections.includes(saved)) setSection(saved);
    const syncSection = (event: Event) => {
      const nextSection = (event as CustomEvent<string>).detail;
      if (typeof nextSection === 'string' && allowedSections.includes(nextSection)) setSection(nextSection);
    };
    window.addEventListener('sms-active-submenu-updated', syncSection);
    return () => window.removeEventListener('sms-active-submenu-updated', syncSection);
  }, []);

  const load = async (manual = false) => {
    if (!supabase) {
      setRows([]);
      setError('Connect Supabase and apply the reviewed Supply Chain migrations in staging to load live demand records.');
      setLoading(false);
      setRefreshing(false);
      return;
    }
    if (!companyId || !concernId) {
      setRows([]); setLocations([]); setEvents([]);
      setError('An unambiguous active Company and Concern membership is required.');
      setLoading(false); setRefreshing(false);
      return;
    }
    if (manual) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const [demandResult, locationResult, eventResult] = await Promise.all([
        supabase.from('supply_chain_demands')
          .select('id,demand_number,workflow_status,assigned_role,created_at,updated_at,bank_name,deposit_amount,deposit_date,distributor_location_id,depot_location_id,remarks')
          .eq('company_id', companyId).eq('concern_id', concernId)
          .order('created_at', { ascending: false }).limit(500),
        supabase.from('supply_chain_locations')
          .select('id,location_name,location_code,location_type').eq('company_id', companyId).eq('concern_id', concernId).eq('is_active', true),
        supabase.from('supply_chain_demand_events')
          .select('id,demand_id,action,actor_role,from_status,to_status,reason,created_at').order('created_at', { ascending: false }).limit(1000)
      ]);
      if (demandResult.error) throw demandResult.error;
      if (locationResult.error) throw locationResult.error;
      if (eventResult.error) throw eventResult.error;
      setRows((demandResult.data || []) as DemandRow[]);
      setLocations((locationResult.data || []) as LocationRow[]);
      setEvents((eventResult.data || []) as EventRow[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load Supply Chain demand records.');
      setRows([]);
      setEvents([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { void load(); }, [role, companyId, concernId]);

  const locationById = useMemo(() => new Map(locations.map(item => [item.id, item])), [locations]);
  const filteredRows = useMemo(() => rows.filter(row => {
    const distributor = locationById.get(row.distributor_location_id);
    const depot = row.depot_location_id ? locationById.get(row.depot_location_id) : null;
    const haystack = [row.demand_number, distributor?.location_name, distributor?.location_code, depot?.location_name, row.bank_name]
      .filter(Boolean).join(' ').toLowerCase();
    return (status === 'all' || row.workflow_status === status) && haystack.includes(query.trim().toLowerCase());
  }), [rows, locationById, status, query]);

  const isEntry = section === 'Demand Entry' || section === 'Bank Deposit Details';
  const isDepotInventory = ['Depot Inventory Overview', 'Batch-wise Stock', 'Depot Inventory'].includes(section);
  const isMasterImport = section === 'Master Data Import';
  const isHistory = section === 'Approval History' || section === 'Finance History' || section === 'Depot Challan History' || section === 'Admin Audit History';
  const demandById = useMemo(() => new Map(rows.map(row => [row.id, row])), [rows]);
  const filteredEvents = useMemo(() => events.filter(event => {
    const demand = demandById.get(event.demand_id);
    const distributor = demand ? locationById.get(demand.distributor_location_id) : null;
    const haystack = [demand?.demand_number, distributor?.location_name, event.action, event.actor_role, event.reason]
      .filter(Boolean).join(' ').toLowerCase();
    return (status === 'all' || event.to_status === status) && haystack.includes(query.trim().toLowerCase());
  }), [events, demandById, locationById, status, query]);
  const title = section || 'Demand Status & Tracking';

  if (!isSystemOwner && !role && !(isDepotInventory && canManageMasterData)) return <main className="secondary-page"><section className="coming-panel"><h2>Supply Chain Management</h2><p>No active Supply Chain role is assigned to this account. Ask the administrator to assign an approved Supply Chain role.</p></section></main>;

  return <main className="secondary-page supply-chain-page">
    <section className="supply-chain-heading">
      <div><span className="supply-chain-eyebrow">SUPPLY CHAIN WORKFLOW</span><h2>{title}</h2><p>Role: <strong>{role ? (roleLabels[role] || role) : 'Administrator · Setup Access'}</strong> · Demand records are protected by server-side role and scope policies.</p></div>
      <button type="button" onClick={() => void load(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? 'spin' : ''}/> Refresh</button>
    </section>
    <section className="supply-chain-summary">
      <article><span>VISIBLE DEMANDS</span><strong>{rows.length}</strong></article>
      <article><span>AWAITING REVIEW</span><strong>{rows.filter(row => row.workflow_status.startsWith('pending_')).length}</strong></article>
      <article><span>DELIVERY PENDING</span><strong>{rows.filter(row => row.workflow_status === 'delivery_pending').length}</strong></article>
      <article><span>MY ROLE</span><strong>{role ? (roleLabels[role] || role) : 'Admin Setup'}</strong></article>
    </section>
    {isDepotInventory ? <DepotInventory role={role} canManageMasterData={canManageMasterData} /> : isMasterImport ? (isSystemOwner || role === 'admin_department' || role === 'distribution_manager') ? <><CompanySetupWizard /><SupplyChainMasterDataImport companyId={companyId} concernId={concernId} role={role} /></> : <section className="supply-chain-register"><h3>Access Restricted</h3><p>Only an assigned Admin Department or Distribution Manager, or the Founder / System Owner, can validate or import Supply Chain master data.</p></section> : isHistory ? <section className="supply-chain-register">
        <div className="supply-chain-register-head"><div><h3>{isHistory ? 'Workflow Event History' : 'Demand Register'}</h3><p>Only records permitted by your active Supply Chain role are returned by the database.</p></div><div className="supply-chain-filters"><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search demand, distributor or depot"/><select value={status} onChange={e => setStatus(e.target.value)}><option value="all">All Statuses</option>{Object.entries(statusLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></div></div>
        {error && <div className="supply-chain-error"><AlertCircle size={16}/>{error}</div>}
        {loading ? <div className="supply-chain-empty">Loading authorized demand records…</div> : isHistory ? (filteredEvents.length === 0 ? <div className="supply-chain-empty"><Clock3 size={24}/><strong>No workflow events found</strong><span>Recorded submissions, edits, forwards and rollbacks will appear here.</span></div> : <div className="supply-chain-table-wrap"><table className="supply-chain-table"><thead><tr><th>DATE & TIME</th><th>DEMAND NO.</th><th>ACTION</th><th>ACTOR ROLE</th><th>FROM STATUS</th><th>TO STATUS</th><th>REASON / NOTE</th></tr></thead><tbody>{filteredEvents.map(event => { const demand = demandById.get(event.demand_id); return <tr key={event.id}><td>{new Date(event.created_at).toLocaleString('en-GB')}</td><td><strong>{demand?.demand_number || 'Restricted demand'}</strong></td><td>{event.action.replace(/_/g,' ').toUpperCase()}</td><td>{roleLabels[event.actor_role] || event.actor_role}</td><td>{statusLabels[event.from_status || ''] || event.from_status || '—'}</td><td>{statusLabels[event.to_status] || event.to_status}</td><td>{event.reason || '—'}</td></tr>; })}</tbody></table></div>) : filteredRows.length === 0 ? <div className="supply-chain-empty"><ClipboardList size={24}/><strong>No demand records found</strong><span>New records will appear here after an authorized user submits a demand.</span></div> :
          <div className="supply-chain-table-wrap"><table className="supply-chain-table"><thead><tr><th>DEMAND NO.</th><th>DISTRIBUTOR</th><th>DEPOT</th><th>DEPOSIT</th><th>SUBMITTED</th><th>WORKFLOW STATUS</th><th>ASSIGNED TO</th></tr></thead><tbody>
            {filteredRows.map(row => {
              const distributor = locationById.get(row.distributor_location_id);
              const depot = row.depot_location_id ? locationById.get(row.depot_location_id) : null;
              return <tr key={row.id}><td><strong>{row.demand_number}</strong><small>{row.bank_name || 'Bank details unavailable'}</small></td><td>{distributor?.location_name || '—'}<small>{distributor?.location_code || ''}</small></td><td>{depot?.location_name || 'Not allocated'}</td><td>৳ {Number(row.deposit_amount || 0).toLocaleString('en-BD',{maximumFractionDigits:2})}<small>{row.deposit_date || ''}</small></td><td>{new Date(row.created_at).toLocaleDateString('en-GB')}</td><td><span className={'supply-chain-status status-' + row.workflow_status}>{statusLabels[row.workflow_status] || row.workflow_status}</span></td><td>{roleLabels[row.assigned_role] || row.assigned_role}</td></tr>;
            })}
          </tbody></table></div>}
      </section> : <SupplyChainDemandWorkflow mode={isEntry ? 'entry' : 'review'} role={role} companyId={companyId} concernId={concernId} section={section} isSystemOwner={isSystemOwner} onChanged={() => void load(true)} />}
    <section className="supply-chain-security-note"><ShieldCheck size={15}/><span>Demand submission, edits, forwarding and rollback use tenant-bound database RPCs. Proof files are private and available only to the uploader and authorized demand reviewers.</span></section>
  </main>;
}

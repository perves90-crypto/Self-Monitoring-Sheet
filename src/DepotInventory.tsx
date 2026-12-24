import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Boxes, CalendarClock, PackageCheck, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { supabase } from './lib/supabase';
import './depot-inventory.css';

type BatchRow = {
  id: string;
  depot_location_id: string;
  sku_id: string;
  batch_number: string;
  production_date: string;
  expiry_date: string;
  quantity_on_hand: number;
  quantity_reserved: number;
  source_reference: string;
  received_at: string | null;
  updated_at: string;
};
type LocationRow = { id: string; location_name: string; location_code: string };
type SkuRow = { id: string; sku_code: string; sku_name: string; category: string | null; sub_category: string | null };

const today = () => new Date().toISOString().slice(0, 10);
const daysUntil = (date: string) => Math.ceil((new Date(date + 'T00:00:00').getTime() - new Date(today() + 'T00:00:00').getTime()) / 86400000);

export default function DepotInventory({ role, canManageMasterData = false }: { role: string | null; canManageMasterData?: boolean }) {
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [skus, setSkus] = useState<SkuRow[]>([]);
  const [query, setQuery] = useState('');
  const [depotFilter, setDepotFilter] = useState('all');
  const [expiryFilter, setExpiryFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = async (manual = false) => {
    if (!supabase) {
      setError('Supabase connection is unavailable. Depot inventory is not loaded from local or sample data.');
      setLoading(false);
      setRefreshing(false);
      return;
    }
    if (manual) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const [batchResult, locationResult, skuResult] = await Promise.all([
        supabase.from('supply_chain_depot_inventory_batches')
          .select('id,depot_location_id,sku_id,batch_number,production_date,expiry_date,quantity_on_hand,quantity_reserved,source_reference,received_at,updated_at')
          .order('expiry_date', { ascending: true }).limit(2000),
        supabase.from('supply_chain_locations')
          .select('id,location_name,location_code').eq('location_type', 'depot').eq('is_active', true),
        supabase.from('sku_items')
          .select('id,sku_code,sku_name,category,sub_category').eq('is_active', true)
      ]);
      if (batchResult.error) throw batchResult.error;
      if (locationResult.error) throw locationResult.error;
      if (skuResult.error) throw skuResult.error;
      setBatches((batchResult.data || []) as BatchRow[]);
      setLocations((locationResult.data || []) as LocationRow[]);
      setSkus((skuResult.data || []) as SkuRow[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load authorized depot inventory.');
      setBatches([]);
      setLocations([]);
      setSkus([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { void load(); }, [role]);

  const locationById = useMemo(() => new Map(locations.map(row => [row.id, row])), [locations]);
  const skuById = useMemo(() => new Map(skus.map(row => [row.id, row])), [skus]);
  const rows = useMemo(() => batches.map(batch => {
    const sku = skuById.get(batch.sku_id);
    const depot = locationById.get(batch.depot_location_id);
    const days = daysUntil(batch.expiry_date);
    const expiryStatus = days < 0 ? 'expired' : days <= 30 ? 'soon' : 'good';
    return { ...batch, sku, depot, available: Math.max(0, Number(batch.quantity_on_hand) - Number(batch.quantity_reserved)), expiryStatus, days };
  }).filter(row => {
    const text = [row.sku?.sku_code, row.sku?.sku_name, row.sku?.category, row.sku?.sub_category, row.batch_number, row.depot?.location_name, row.depot?.location_code].filter(Boolean).join(' ').toLowerCase();
    return (depotFilter === 'all' || row.depot_location_id === depotFilter)
      && (expiryFilter === 'all' || row.expiryStatus === expiryFilter)
      && text.includes(query.trim().toLowerCase());
  }), [batches, skuById, locationById, depotFilter, expiryFilter, query]);

  const totalOnHand = rows.reduce((sum, row) => sum + Number(row.quantity_on_hand), 0);
  const totalReserved = rows.reduce((sum, row) => sum + Number(row.quantity_reserved), 0);
  const expiringSoon = rows.filter(row => row.expiryStatus === 'soon').length;
  const expired = rows.filter(row => row.expiryStatus === 'expired').length;
  const authorizedRole = canManageMasterData || ['depot', 'distribution_manager', 'admin_department', 'system_admin', 'admin'].includes(role || '');

  if (!authorizedRole) return <section className="depot-inventory-page"><div className="depot-inventory-empty"><ShieldCheck size={22}/><strong>Depot Inventory access is restricted</strong><span>This view is available to your authorized Depot, Distribution Management or Admin Department scope.</span></div></section>;

  return <section className="depot-inventory-page">
    <header className="depot-inventory-heading">
      <div><span className="depot-inventory-eyebrow">CENTRAL SUPPLY CHAIN · BATCH CONTROL</span><h3>Depot Inventory</h3><p>Live batch-wise stock visibility with production date, expiry, reservations and available cartons.</p></div>
      <button type="button" onClick={() => void load(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? 'spin' : ''}/> Refresh</button>
    </header>
    <div className="depot-inventory-summary">
      <article><span>VISIBLE BATCHES</span><strong>{rows.length}</strong><small>Across authorized depots</small></article>
      <article><span>ON-HAND CARTONS</span><strong>{totalOnHand.toLocaleString('en-US',{maximumFractionDigits:3})}</strong><small>Physical recorded stock</small></article>
      <article><span>RESERVED CARTONS</span><strong>{totalReserved.toLocaleString('en-US',{maximumFractionDigits:3})}</strong><small>Demand allocations</small></article>
      <article className="expiry-warning"><span>EXPIRING ≤ 30 DAYS</span><strong>{expiringSoon}</strong><small>Batch records requiring attention</small></article>
      <article className="expiry-danger"><span>EXPIRED BATCHES</span><strong>{expired}</strong><small>Must not be allocated for dispatch</small></article>
    </div>
    <div className="depot-inventory-filters">
      <label><span>SEARCH SKU / BATCH / DEPOT</span><div><Search size={15}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search code, product, batch or depot"/></div></label>
      <label><span>DEPOT</span><select value={depotFilter} onChange={e => setDepotFilter(e.target.value)}><option value="all">All Authorized Depots</option>{locations.map(item => <option key={item.id} value={item.id}>{item.location_name} ({item.location_code})</option>)}</select></label>
      <label><span>EXPIRY STATUS</span><select value={expiryFilter} onChange={e => setExpiryFilter(e.target.value)}><option value="all">All Batches</option><option value="good">Valid</option><option value="soon">Expiring within 30 days</option><option value="expired">Expired</option></select></label>
    </div>
    {error && <div className="depot-inventory-error"><AlertCircle size={16}/><span>{error}</span></div>}
    {loading ? <div className="depot-inventory-empty">Loading authorized depot stock…</div> : rows.length === 0 ? <div className="depot-inventory-empty"><Boxes size={25}/><strong>No depot batch stock found</strong><span>Only confirmed depot receipts will appear here. No sample stock is displayed.</span></div> :
      <div className="depot-inventory-table-wrap"><table className="depot-inventory-table"><thead><tr><th>DEPOT</th><th>CATEGORY / SUB CATEGORY</th><th>SKU</th><th>BATCH NO.</th><th>PRODUCTION</th><th>EXPIRY</th><th>ON HAND</th><th>RESERVED</th><th>AVAILABLE</th><th>STATUS</th></tr></thead><tbody>
        {rows.map(row => <tr key={row.id}>
          <td><strong>{row.depot?.location_name || '—'}</strong><small>{row.depot?.location_code || ''}</small></td>
          <td>{row.sku?.category || '—'}<small>{row.sku?.sub_category || '—'}</small></td>
          <td><strong>{row.sku?.sku_name || 'Unknown SKU'}</strong><small>{row.sku?.sku_code || ''}</small></td>
          <td>{row.batch_number}</td><td>{row.production_date}</td><td>{row.expiry_date}</td>
          <td>{Number(row.quantity_on_hand).toLocaleString('en-US',{maximumFractionDigits:3})}</td>
          <td>{Number(row.quantity_reserved).toLocaleString('en-US',{maximumFractionDigits:3})}</td>
          <td><strong>{row.available.toLocaleString('en-US',{maximumFractionDigits:3})}</strong></td>
          <td><span className={'depot-inventory-status ' + row.expiryStatus}>{row.expiryStatus === 'expired' ? 'Expired' : row.expiryStatus === 'soon' ? 'Expiring Soon' : 'Valid'}</span></td>
        </tr>)}
      </tbody></table></div>}
    <footer className="depot-inventory-footnote"><PackageCheck size={15}/><span>Stock is displayed from the central batch ledger only. FIFO allocation and all quantity changes will be enforced by secured server-side dispatch and receipt transactions; this screen cannot edit balances.</span><CalendarClock size={15}/><span>Expiry status is calculated from the current date.</span></footer>
  </section>;
}

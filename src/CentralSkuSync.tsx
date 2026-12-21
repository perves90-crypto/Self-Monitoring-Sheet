import { useEffect, useState } from 'react';
import { CheckCircle2, CloudUpload, AlertCircle, RefreshCw } from 'lucide-react';
import { supabase } from './lib/supabase';

type LocalSku = {
  code?: string;
  name?: string;
  category?: string;
  subcategory?: string;
  unit?: string;
  productCode?: string;
  piecesPerCarton?: number;
  packSize?: string;
  barcode?: string;
  customFields?: Record<string, string>;
  reorder?: number;
  dpRate?: number;
  tpRate?: number;
  tpRateManual?: boolean;
  opening?: number;
  stock?: number;
  price?: number;
  active?: boolean;
};

const SKU_STORAGE_KEY = 'sms-sku-stock-v1';
const LAST_SYNC_KEY = 'sms-central-sku-last-sync-v1';

export default function CentralSkuSync() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [lastSynced, setLastSynced] = useState(() => localStorage.getItem(LAST_SYNC_KEY) || '');

  useEffect(() => {
    let alive = true;
    const checkAdmin = async () => {
      if (!supabase) {
        if (alive) {
          setError('Supabase is not configured.');
          setChecking(false);
        }
        return;
      }
      try {
        const { data, error: rpcError } = await supabase.rpc('sales_entry_is_admin');
        if (!alive) return;
        if (rpcError) setError(rpcError.message);
        setIsAdmin(data === true);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Unable to verify Admin access.');
      } finally {
        if (alive) setChecking(false);
      }
    };
    void checkAdmin();
    return () => { alive = false; };
  }, []);

  const syncMaster = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (!supabase) throw new Error('Supabase is not configured.');
      const raw = localStorage.getItem(SKU_STORAGE_KEY);
      if (!raw) throw new Error('No local SKU Master was found on this device.');
      const parsed = JSON.parse(raw);
      const records: LocalSku[] = Array.isArray(parsed?.skus) ? parsed.skus : [];
      if (!records.length) throw new Error('The local SKU Master is empty.');

      const payload = records
        .filter(sku => String(sku.code || '').trim() && String(sku.name || '').trim())
        .map(sku => ({
          sku_code: String(sku.code).trim().toUpperCase(),
          sku_name: String(sku.name).trim(),
          category: String(sku.category || ''),
          sub_category: String(sku.subcategory || ''),
          unit: String(sku.unit || 'Carton'),
          is_active: sku.active !== false,
          product_code: String(sku.productCode || ''),
          pieces_per_carton: sku.piecesPerCarton ?? null,
          pack_size: String(sku.packSize || ''),
          barcode: String(sku.barcode || ''),
          custom_fields: sku.customFields || {},
          reorder_level: Number(sku.reorder || 0),
          dp_rate: Number(sku.dpRate ?? sku.price ?? 0),
          tp_rate: Number(sku.tpRate || 0),
          tp_rate_manual: sku.tpRateManual === true,
          opening_qty: Number(sku.opening || 0),
          stock_qty: Number(sku.stock || 0),
        }));

      if (!payload.length) throw new Error('No valid SKU Code and SKU Name pairs were found.');
      const uniqueCodes = new Set(payload.map(sku => sku.sku_code));
      if (uniqueCodes.size !== payload.length) throw new Error('Duplicate SKU Codes were found. Correct the SKU Master before syncing.');

      const { data, error: syncError } = await supabase.rpc('sales_entry_admin_sync_skus', {
        p_skus: payload,
      });
      if (syncError) throw syncError;

      const syncedCount = Number(data) || payload.length;
      const activeCount = payload.filter(sku => sku.is_active).length;
      const { count, error: verifyError } = await supabase
        .from('sku_items')
        .select('id', { count: 'exact', head: true })
        .eq('is_active', true);
      if (verifyError) throw verifyError;
      const timestamp = new Date().toISOString();
      localStorage.setItem(LAST_SYNC_KEY, timestamp);
      setLastSynced(timestamp);
      setMessage(`Synced ${syncedCount} SKU records. Supabase now confirms ${count ?? activeCount} active SKUs for Order & IMS Entry. Stock balances were not changed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SKU Master sync failed.');
    } finally {
      setBusy(false);
    }
  };

  if (checking || (!isAdmin && !error)) return null;

  return (
    <section style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:10,marginBottom:12,padding:'10px 12px',border:'1px solid #cbd5e1',borderRadius:8,background:'#f8fafc'}}>
      <div style={{flex:'1 1 220px',minWidth:0}}>
        <strong style={{display:'block',fontSize:13,color:'#17212b'}}>Central SKU Master Sync</strong>
        <span style={{display:'block',fontSize:11,color:'#475569',marginTop:3}}>Sync this device's SKU catalogue to Supabase for all Order & IMS Entry users. Stock balances are not changed.</span>
        {lastSynced && <span style={{display:'block',fontSize:10,color:'#64748b',marginTop:3}}>Last synced: {new Date(lastSynced).toLocaleString('en-GB')}</span>}
      </div>
      <button type="button" onClick={() => void syncMaster()} disabled={busy} style={{display:'inline-flex',alignItems:'center',justifyContent:'center',gap:6,padding:'8px 12px',border:0,borderRadius:6,background:'#1769aa',color:'#fff',fontSize:12,fontWeight:700,opacity:busy?0.65:1,cursor:busy?'wait':'pointer'}}>
        {busy ? <RefreshCw size={14}/> : <CloudUpload size={14}/>}
        {busy ? 'Syncing SKU Master…' : 'Sync SKU Master to Supabase'}
      </button>
      {message && <div role="status" style={{flex:'1 1 100%',display:'flex',alignItems:'flex-start',gap:6,color:'#166534',fontSize:11}}><CheckCircle2 size={14}/><span>{message}</span></div>}
      {error && <div role="alert" style={{flex:'1 1 100%',display:'flex',alignItems:'flex-start',gap:6,color:'#b91c1c',fontSize:11}}><AlertCircle size={14}/><span>{error}</span></div>}
    </section>
  );
}

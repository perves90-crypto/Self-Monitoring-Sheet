import { supabase } from '../lib/supabase';

export const SKU_STOCK_STORAGE_KEYS = {
  master: 'sms-sku-stock-v1',
  dbStock: 'sms-db-sku-stock-v1',
  importHistory: 'sms-db-stock-import-history-v1',
  openingLocks: 'sms-db-opening-stock-locked-v1',
  transfers: 'sms-db-stock-transfers-v1',
  masterFields: 'sms-sku-master-fields-v1',
} as const;

type DocumentType = 'sku_master' | 'sku_fields' | 'db_stock' | 'import_history' | 'opening_lock' | 'transfer_history';
type CentralDocument = { document_type: DocumentType; document_key: string; scope_db_code: string; payload: unknown };

const parse = <T,>(value: string | null, fallback: T): T => {
  try { return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};

async function upsertDocument(document_type: DocumentType, document_key: string, scope_db_code: string, payload: unknown) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('Please sign in before saving SKU & Stock data.');
  const { error } = await supabase.from('sku_stock_documents').upsert({
    document_type, document_key, scope_db_code, payload, updated_by: auth.user.id, updated_at: new Date().toISOString(),
  }, { onConflict: 'document_type,document_key,scope_db_code' });
  if (error) throw error;
}

export async function commitSkuStockTransfer(
  transfer: Record<string, unknown>,
  sourceRows: Array<Record<string, unknown>>,
  destinationRows: Array<Record<string, unknown>>,
) {
  if (!supabase) return;
  const { data: canEdit, error: permissionError } = await supabase.rpc('sku_stock_can_edit');
  if (permissionError) throw permissionError;
  if (canEdit !== true) throw new Error('You do not have permission to transfer SKU & Stock.');
  const { error } = await supabase.rpc('sku_stock_commit_transfer', {
    p_transfer: transfer,
    p_source_stock: sourceRows,
    p_destination_stock: destinationRows,
  });
  if (error) throw error;
}

async function persistSkuStockStorageValueNow(storageKey: string, serializedValue: string) {
  if (!supabase) return;
  const { data: canEdit, error: permissionError } = await supabase.rpc('sku_stock_can_edit');
  if (permissionError) throw permissionError;
  if (canEdit !== true) throw new Error('You do not have permission to edit SKU & Stock data. Changes were not synced.');
  const value = parse<unknown>(serializedValue, null);
  switch (storageKey) {
    case SKU_STOCK_STORAGE_KEYS.master: {
      const master = value as { skus?: Array<Record<string, unknown>>; movements?: unknown[] };
      const skus = Array.isArray(master?.skus) ? master.skus : [];
      const payload = skus.map(sku => ({
        sku_code: String(sku.code || '').trim().toUpperCase(),
        sku_name: String(sku.name || '').trim(),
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
      })).filter(sku => sku.sku_code && sku.sku_name);
      if (payload.length) {
        const { error } = await supabase.rpc('sales_entry_admin_sync_skus', { p_skus: payload });
        if (error) throw error;
      }
      await upsertDocument('sku_master', 'master', '', value);
      break;
    }
    case SKU_STOCK_STORAGE_KEYS.masterFields:
      await upsertDocument('sku_fields', 'fields', '', value);
      break;
    case SKU_STOCK_STORAGE_KEYS.dbStock: {
      const rows = Array.isArray(value) ? value as Array<Record<string, unknown>> : [];
      if (!rows.length) throw new Error('DB stock snapshot is empty. No central stock data was changed.');
      const { error } = await supabase.rpc('sku_stock_save_db_stock', { p_rows: rows });
      if (error) throw error;
      break;
    }
    case SKU_STOCK_STORAGE_KEYS.openingLocks: {
      const locked = Array.isArray(value) ? value.map(x => String(x).trim().toUpperCase()).filter(Boolean) : [];
      for (const dbCode of locked) {
        await upsertDocument('opening_lock', dbCode, dbCode, true);
      }
      break;
    }
    case SKU_STOCK_STORAGE_KEYS.importHistory: {
      const history = Array.isArray(value) ? value as Array<Record<string, unknown>> : [];
      const byDb = new Map<string, Array<Record<string, unknown>>>();
      for (const item of history) {
        const dbCodes = Array.isArray(item.dbCodes) ? item.dbCodes.map(code => String(code).trim().toUpperCase()).filter(Boolean) : [];
        for (const dbCode of dbCodes) {
          const stats = (item.dbBreakdown && typeof item.dbBreakdown === 'object' ? item.dbBreakdown as Record<string, {rows?:number;openingRows?:number;liftingRows?:number}> : {})[dbCode];
          if (!stats) continue;
          const scopedItem = { ...item, dbCodes: [dbCode], dbs: 1, rows: Number(stats.rows || 0), openingRows: Number(stats.openingRows || 0), liftingRows: Number(stats.liftingRows || 0), dbBreakdown: { [dbCode]: stats } };
          byDb.set(dbCode, [...(byDb.get(dbCode) || []), scopedItem]);
        }
      }
      for (const [dbCode, rows] of byDb) {
        await upsertDocument('import_history', 'history', dbCode, rows);
      }
      break;
    }
    case SKU_STOCK_STORAGE_KEYS.transfers: {
      const transfers = Array.isArray(value) ? value as Array<Record<string, unknown>> : [];
      for (const transfer of transfers) {
        const { error } = await supabase.rpc('sku_stock_save_transfer', { p_transfer: transfer });
        if (error) throw error;
      }
      break;
    }
  }
}

const storageWriteQueues = new Map<string, Promise<void>>();

// Keep writes for each storage document in invocation order. Rapid imports,
// lifting and edits must not let an older request finish after a newer snapshot.
const PENDING_SYNC_KEY = 'sms-sku-stock-pending-sync-v1';

type PendingSync = Record<string, string>;
const SYNCABLE_STORAGE_KEYS = new Set<string>(Object.values(SKU_STOCK_STORAGE_KEYS));

function readPendingSync(): PendingSync {
  const value = parse<unknown>(localStorage.getItem(PENDING_SYNC_KEY), {});
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] =>
      SYNCABLE_STORAGE_KEYS.has(entry[0]) && typeof entry[1] === 'string'
    )
  );
}

function savePendingSync(pending: PendingSync) {
  if (Object.keys(pending).length) localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(pending));
  else localStorage.removeItem(PENDING_SYNC_KEY);
}

// Retry durable local outbox entries in order. A failed item stays queued for
// the next app start or browser-online event; successful items are removed only
// if no newer value replaced them while the request was in flight.
function enqueueStorageWrite(storageKey: string, operation: () => Promise<void>): Promise<void> {
  const previous = storageWriteQueues.get(storageKey) || Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  storageWriteQueues.set(storageKey, current);
  void current.finally(() => {
    if (storageWriteQueues.get(storageKey) === current) {
      storageWriteQueues.delete(storageKey);
    }
  }).catch(() => undefined);
  return current;
}

export async function retryPendingSkuStockSync(): Promise<string[]> {
  const storageKeys = Object.keys(readPendingSync());
  const failures: string[] = [];
  for (const storageKey of storageKeys) {
    try {
      await enqueueStorageWrite(storageKey, async () => {
        // Read the outbox only after earlier writes for this key finish. A
        // retry must never replay a stale snapshot over a newer local edit.
        const latest = readPendingSync();
        const serializedValue = latest[storageKey];
        if (typeof serializedValue !== 'string') return;
        await persistSkuStockStorageValueNow(storageKey, serializedValue);
        const afterSync = readPendingSync();
        if (afterSync[storageKey] === serializedValue) {
          delete afterSync[storageKey];
          savePendingSync(afterSync);
        }
      });
    } catch (error) {
      failures.push(error instanceof Error ? error.message : 'Unable to sync pending SKU & Stock changes.');
    }
  }
  return failures;
}

export function persistSkuStockStorageValue(storageKey: string, serializedValue: string): Promise<void> {
  return enqueueStorageWrite(storageKey, async () => {
    const pending = readPendingSync();
    pending[storageKey] = serializedValue;
    savePendingSync(pending);
    await persistSkuStockStorageValueNow(storageKey, serializedValue);
    const latest = readPendingSync();
    if (latest[storageKey] === serializedValue) {
      delete latest[storageKey];
      savePendingSync(latest);
    }
  });
}

export async function loadCentralSkuStockSnapshot() {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('sku_stock_documents')
    .select('document_type,document_key,scope_db_code,payload')
    .in('document_type', ['sku_master','sku_fields','db_stock','import_history','opening_lock','transfer_history']);
  if (error) throw error;
  const docs = (data || []) as CentralDocument[];
  const master = docs.find(doc => doc.document_type === 'sku_master');
  const fields = docs.find(doc => doc.document_type === 'sku_fields');
  const dbStocks = docs.filter(doc => doc.document_type === 'db_stock').flatMap(doc => Array.isArray(doc.payload) ? doc.payload : []);
  const importHistoryMap = new Map<string, Record<string, unknown>>();
  for (const doc of docs.filter(doc => doc.document_type === 'import_history')) {
    for (const item of Array.isArray(doc.payload) ? doc.payload as Array<Record<string, unknown>> : []) {
      const id = String(item.id || '');
      if (!id) continue;
      const existing = importHistoryMap.get(id);
      if (!existing) {
        importHistoryMap.set(id, { ...item });
        continue;
      }
      const dbCodes = Array.from(new Set([...(Array.isArray(existing.dbCodes) ? existing.dbCodes as string[] : []), ...(Array.isArray(item.dbCodes) ? item.dbCodes as string[] : [])]));
      const dbBreakdown = { ...(existing.dbBreakdown as Record<string, unknown> || {}), ...(item.dbBreakdown as Record<string, unknown> || {}) };
      const allStats = Object.values(dbBreakdown) as Array<{rows?:number;openingRows?:number;liftingRows?:number}>;
      importHistoryMap.set(id, { ...existing, dbCodes, dbs: dbCodes.length, dbBreakdown, rows: allStats.reduce((n, x) => n + Number(x.rows || 0), 0), openingRows: allStats.reduce((n, x) => n + Number(x.openingRows || 0), 0), liftingRows: allStats.reduce((n, x) => n + Number(x.liftingRows || 0), 0) });
    }
  }
  const openingLocks = docs.filter(doc => doc.document_type === 'opening_lock' && doc.payload === true).map(doc => doc.scope_db_code);
  const transfers = new Map<string, unknown>();
  for (const doc of docs.filter(doc => doc.document_type === 'transfer_history')) {
    for (const row of Array.isArray(doc.payload) ? doc.payload as Array<Record<string, unknown>> : []) {
      transfers.set(String(row.id || doc.document_key), row);
    }
  }
  return {
    hasMaster: Boolean(master),
    master: master?.payload,
    fields: fields?.payload,
    dbStocks,
    importHistory: Array.from(importHistoryMap.values()),
    openingLocks,
    transfers: Array.from(transfers.values()),
  };
}

export async function migrateLocalSkuStockToCentral() {
  if (!supabase) return false;
  const { data: isAdmin, error: adminError } = await supabase.rpc('sales_entry_is_admin');
  if (adminError) throw adminError;
  if (isAdmin !== true) return false;

  const snapshot = await loadCentralSkuStockSnapshot();
  const localMaster = parse<{skus?:Array<Record<string, unknown>>;movements?:Array<Record<string, unknown>>}>(localStorage.getItem(SKU_STOCK_STORAGE_KEYS.master), {});
  const remoteMaster = snapshot?.master as {skus?:Array<Record<string, unknown>>;movements?:Array<Record<string, unknown>>} | undefined;
  const remoteSkus = Array.isArray(remoteMaster?.skus) ? remoteMaster.skus : [];
  const localSkus = Array.isArray(localMaster?.skus) ? localMaster.skus : [];
  const skuMap = new Map<string, Record<string, unknown>>();
  for (const sku of remoteSkus) skuMap.set(String(sku.code || '').trim().toUpperCase(), sku);
  for (const sku of localSkus) {
    const code = String(sku.code || '').trim().toUpperCase();
    if (code && !skuMap.has(code)) skuMap.set(code, sku);
  }
  const movementMap = new Map<string, Record<string, unknown>>();
  for (const movement of [...(remoteMaster?.movements || []), ...(localMaster.movements || [])]) {
    const id = String(movement.id || '');
    if (id && !movementMap.has(id)) movementMap.set(id, movement);
  }
  const mergedMaster = { skus: Array.from(skuMap.values()), movements: Array.from(movementMap.values()) };
  if (mergedMaster.skus.length && JSON.stringify(mergedMaster) !== JSON.stringify(remoteMaster || {})) {
    await persistSkuStockStorageValue(SKU_STOCK_STORAGE_KEYS.master, JSON.stringify(mergedMaster));
  }

  const localStocks = parse<Array<Record<string, unknown>>>(localStorage.getItem(SKU_STOCK_STORAGE_KEYS.dbStock), []);
  const stockMap = new Map<string, Record<string, unknown>>();
  for (const row of snapshot?.dbStocks || []) {
    const key = String(row.dbCode || '').trim().toUpperCase() + '|' + String(row.skuCode || '').trim().toUpperCase();
    stockMap.set(key, row as Record<string, unknown>);
  }
  for (const row of localStocks) {
    const key = String(row.dbCode || '').trim().toUpperCase() + '|' + String(row.skuCode || '').trim().toUpperCase();
    if (!key.startsWith('|')) {
      const existing = stockMap.get(key);
      const localTime = Date.parse(String(row.updatedAt || '')) || 0;
      const remoteTime = Date.parse(String(existing?.updatedAt || '')) || 0;
      if (!existing || localTime > remoteTime) stockMap.set(key, row);
    }
  }
  const mergedStocks = Array.from(stockMap.values());
  if (mergedStocks.length && JSON.stringify(mergedStocks) !== JSON.stringify(snapshot?.dbStocks || [])) {
    await persistSkuStockStorageValue(SKU_STOCK_STORAGE_KEYS.dbStock, JSON.stringify(mergedStocks));
  }

  const localFields = parse<string[]>(localStorage.getItem(SKU_STOCK_STORAGE_KEYS.masterFields), []);
  const mergedFields = Array.from(new Set([...(Array.isArray(snapshot?.fields) ? snapshot.fields as string[] : []), ...localFields]));
  if (mergedFields.length && JSON.stringify(mergedFields) !== JSON.stringify(snapshot?.fields || [])) {
    await persistSkuStockStorageValue(SKU_STOCK_STORAGE_KEYS.masterFields, JSON.stringify(mergedFields));
  }

  const localLocks = parse<string[]>(localStorage.getItem(SKU_STOCK_STORAGE_KEYS.openingLocks), []);
  const mergedLocks = Array.from(new Set([...(snapshot?.openingLocks || []), ...localLocks.map(code => String(code).trim().toUpperCase())]));
  if (mergedLocks.length && JSON.stringify(mergedLocks) !== JSON.stringify(snapshot?.openingLocks || [])) {
    await persistSkuStockStorageValue(SKU_STOCK_STORAGE_KEYS.openingLocks, JSON.stringify(mergedLocks));
  }

  const localImports = parse<Array<Record<string, unknown>>>(localStorage.getItem(SKU_STOCK_STORAGE_KEYS.importHistory), []);
  const importMap = new Map<string, Record<string, unknown>>();
  for (const item of [...(Array.isArray(snapshot?.importHistory) ? snapshot.importHistory as Array<Record<string, unknown>> : []), ...localImports]) {
    const id = String(item.id || '');
    const dbCodes = Array.isArray(item.dbCodes) ? item.dbCodes : [];
    if (id && dbCodes.length && !importMap.has(id)) importMap.set(id, item);
  }
  const mergedImports = Array.from(importMap.values());
  if (mergedImports.length && JSON.stringify(mergedImports) !== JSON.stringify(snapshot?.importHistory || [])) {
    await persistSkuStockStorageValue(SKU_STOCK_STORAGE_KEYS.importHistory, JSON.stringify(mergedImports));
  }

  const localTransfers = parse<Array<Record<string, unknown>>>(localStorage.getItem(SKU_STOCK_STORAGE_KEYS.transfers), []);
  const transferMap = new Map<string, Record<string, unknown>>();
  for (const item of [...(snapshot?.transfers as Array<Record<string, unknown>> || []), ...localTransfers]) {
    const id = String(item.id || '');
    if (id && !transferMap.has(id)) transferMap.set(id, item);
  }
  const mergedTransfers = Array.from(transferMap.values());
  if (mergedTransfers.length && JSON.stringify(mergedTransfers) !== JSON.stringify(snapshot?.transfers || [])) {
    await persistSkuStockStorageValue(SKU_STOCK_STORAGE_KEYS.transfers, JSON.stringify(mergedTransfers));
  }
  return !snapshot?.hasMaster && mergedMaster.skus.length > 0;
}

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

function groupByDb<T extends { dbCode?: string }>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const code = String(row.dbCode || '').trim().toUpperCase();
    if (!code) throw new Error('A DB Code is missing. The central stock update was not saved.');
    groups.set(code, [...(groups.get(code) || []), row]);
  }
  return groups;
}

async function removeStaleScopedDocuments(
  documentType: DocumentType,
  retainedKeys: Set<string>,
) {
  if (!supabase) return;
  // RLS limits this query to DB scopes visible to the signed-in employee.
  // Only stale rows inside those visible scopes are considered for deletion.
  const { data, error } = await supabase
    .from('sku_stock_documents')
    .select('document_key,scope_db_code')
    .eq('document_type', documentType);
  if (error) throw error;
  for (const doc of data || []) {
    const identity = String(doc.document_key) + ':' + String(doc.scope_db_code);
    if (retainedKeys.has(identity)) continue;
    const { error: deleteError } = await supabase
      .from('sku_stock_documents')
      .delete()
      .eq('document_type', documentType)
      .eq('document_key', doc.document_key)
      .eq('scope_db_code', doc.scope_db_code);
    if (deleteError) throw deleteError;
  }
}

export async function persistSkuStockStorageValue(storageKey: string, serializedValue: string) {
  if (!supabase) return;
  const { data: canEdit, error: permissionError } = await supabase.rpc('sku_stock_can_edit');
  if (permissionError) throw permissionError;
  if (canEdit !== true) return;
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
      const groups = groupByDb(Array.isArray(value) ? value as Array<{dbCode?:string}> : []);
      const retained = new Set<string>();
      for (const [dbCode, rows] of groups) {
        await upsertDocument('db_stock', dbCode, dbCode, rows);
        retained.add(dbCode + ':' + dbCode);
      }
      await removeStaleScopedDocuments('db_stock', retained);
      break;
    }
    case SKU_STOCK_STORAGE_KEYS.openingLocks: {
      const locked = Array.isArray(value) ? value.map(x => String(x).trim().toUpperCase()).filter(Boolean) : [];
      const retained = new Set<string>();
      for (const dbCode of locked) {
        await upsertDocument('opening_lock', dbCode, dbCode, true);
        retained.add(dbCode + ':' + dbCode);
      }
      await removeStaleScopedDocuments('opening_lock', retained);
      break;
    }
    case SKU_STOCK_STORAGE_KEYS.importHistory:
      await upsertDocument('import_history', 'history', '', value);
      break;
    case SKU_STOCK_STORAGE_KEYS.transfers: {
      const transfers = Array.isArray(value) ? value as Array<Record<string, unknown>> : [];
      const retained = new Set<string>();
      for (const transfer of transfers) {
        const id = String(transfer.id || '');
        for (const rawCode of [transfer.fromDb, transfer.toDb]) {
          const dbCode = String(rawCode || '').trim().toUpperCase();
          const key = id + ':' + dbCode;
          if (!id || !dbCode || retained.has(key + ':' + dbCode)) continue;
          await upsertDocument('transfer_history', key, dbCode, [transfer]);
          retained.add(key + ':' + dbCode);
        }
      }
      await removeStaleScopedDocuments('transfer_history', retained);
      break;
    }
  }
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
  const importHistory = docs.find(doc => doc.document_type === 'import_history');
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
    importHistory: importHistory?.payload,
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
    if (id && !importMap.has(id)) importMap.set(id, item);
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

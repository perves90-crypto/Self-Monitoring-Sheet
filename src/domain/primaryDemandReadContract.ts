export type PrimaryReadinessState = 'ready' | 'unavailable' | 'not_configured';
export interface PrimaryReadiness { state: PrimaryReadinessState; reasonCode?: string; }
export interface PrimaryDemandReadEnvelope<T> { requestedAt: string; readiness: PrimaryReadiness; data: T | null; }
export interface PrimaryDemandHierarchyNode { id: string; name: string; code: string | null; level: 'national' | 'zone' | 'division' | 'region' | 'area'; parentId: string | null; }
export interface PrimaryDemandPartyRecord { id: string; name: string; areaId: string; dbPointId: string; availableBalance: number | null; balanceReadiness: PrimaryReadiness; }
export interface PrimaryDemandBankRecord { id: string; label: string; accountNumberMasked: string; currency: 'BDT'; }
export interface PrimaryDemandCatalogSku { id: string; code: string; name: string; category: string; subCategory: string; dpRate: number | null; piecesPerCarton: number | null; depotStock: number | null; unapprovedDemand: number | null; depotApprovedUndelivered: number | null; availableStock: number | null; partyApprovedUndelivered: number | null; stockReadiness: PrimaryReadiness; }
export interface PrimaryDemandEntryReadPayload {
  hierarchy: PrimaryDemandReadEnvelope<PrimaryDemandHierarchyNode[]>;
  parties: PrimaryDemandReadEnvelope<PrimaryDemandPartyRecord[]>;
  bankAccounts: PrimaryDemandReadEnvelope<PrimaryDemandBankRecord[]>;
  catalog: PrimaryDemandReadEnvelope<{ depotName: string | null; skus: PrimaryDemandCatalogSku[] }>;
}
export type PrimaryDemandReadValidation = { valid: true; payload: PrimaryDemandEntryReadPayload } | { valid: false; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isReadiness = (value: unknown): value is PrimaryReadiness => isRecord(value) && ['ready', 'unavailable', 'not_configured'].includes(String(value.state)) && (value.reasonCode === undefined || typeof value.reasonCode === 'string');
const isEnvelope = (value: unknown): value is PrimaryDemandReadEnvelope<unknown> => isRecord(value) && typeof value.requestedAt === 'string' && !Number.isNaN(Date.parse(value.requestedAt)) && isReadiness(value.readiness) && (value.data === null || value.data !== undefined);

/** Validates the shape only. Authorization and all business rules remain server-owned. */
export function validatePrimaryDemandReadPayload(value: unknown): PrimaryDemandReadValidation {
  if (!isRecord(value)) return { valid: false, reason: 'payload_not_object' };
  const sections = ['hierarchy', 'parties', 'bankAccounts', 'catalog'] as const;
  for (const section of sections) {
    if (!isEnvelope(value[section])) return { valid: false, reason: section + '_envelope_invalid' };
    const envelope = value[section] as PrimaryDemandReadEnvelope<unknown>;
    if (envelope.readiness.state !== 'ready' && envelope.data !== null) return { valid: false, reason: section + '_unavailable_must_not_include_data' };
    if (envelope.readiness.state === 'ready' && envelope.data === null) return { valid: false, reason: section + '_ready_data_missing' };
  }
  if (value.hierarchy && (value.hierarchy as PrimaryDemandReadEnvelope<unknown>).data !== null && !Array.isArray((value.hierarchy as PrimaryDemandReadEnvelope<unknown>).data)) return { valid: false, reason: 'hierarchy_data_invalid' };
  if (value.parties && (value.parties as PrimaryDemandReadEnvelope<unknown>).data !== null && !Array.isArray((value.parties as PrimaryDemandReadEnvelope<unknown>).data)) return { valid: false, reason: 'parties_data_invalid' };
  if (value.bankAccounts && (value.bankAccounts as PrimaryDemandReadEnvelope<unknown>).data !== null && !Array.isArray((value.bankAccounts as PrimaryDemandReadEnvelope<unknown>).data)) return { valid: false, reason: 'bank_accounts_data_invalid' };
  const catalog = value.catalog as PrimaryDemandReadEnvelope<unknown>;
  if (catalog.data !== null && (!isRecord(catalog.data) || !Array.isArray(catalog.data.skus) || !(catalog.data.depotName === null || typeof catalog.data.depotName === 'string'))) return { valid: false, reason: 'catalog_data_invalid' };
  return { valid: true, payload: value as unknown as PrimaryDemandEntryReadPayload };
}

/** Null, NaN and negative values are never silently converted to zero. */
export function displayVerifiedAmount(value: number | null, readiness: PrimaryReadiness): number | null {
  return readiness.state === 'ready' && value !== null && Number.isFinite(value) && value >= 0 ? value : null;
}
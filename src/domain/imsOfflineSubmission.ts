export type OfflineSalesLine = {
  sku_id: string;
  order_qty: number;
  order_value: number;
  ims_qty: number;
  ims_value: number;
};

const numericValue = (value: unknown) => Number(value || 0);

/** Compare the full committed payload before treating an existing report as an idempotent offline sync. */
export const offlineLinesMatch = (existing: unknown, queued: OfflineSalesLine[]): boolean => {
  if (!Array.isArray(existing) || existing.length !== queued.length) return false;
  const normalize = (rows: OfflineSalesLine[]) => rows.map(line => ({
    sku_id: String(line.sku_id),
    order_qty: numericValue(line.order_qty),
    order_value: numericValue(line.order_value),
    ims_qty: numericValue(line.ims_qty),
    ims_value: numericValue(line.ims_value),
  })).sort((a, b) => a.sku_id.localeCompare(b.sku_id));
  const left = normalize(existing as OfflineSalesLine[]);
  const right = normalize(queued);
  return left.every((line, index) => line.sku_id === right[index].sku_id
    && Math.abs(line.order_qty - right[index].order_qty) < 1e-8
    && Math.abs(line.order_value - right[index].order_value) < 1e-6
    && Math.abs(line.ims_qty - right[index].ims_qty) < 1e-8
    && Math.abs(line.ims_value - right[index].ims_value) < 1e-6);
};

export type LegacyQueueParseResult<T> = { valid: true; entries: T[] } | { valid: false; entries: [] };

/** Parse a legacy browser queue without ever converting malformed or unexpected data into an empty queue. */
export const parseLegacyOfflineQueue = <T>(raw: string | null): LegacyQueueParseResult<T> => {
  if (raw === null || raw.trim() === '') return { valid: true, entries: [] };
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? { valid: true, entries: parsed as T[] }
      : { valid: false, entries: [] };
  } catch {
    return { valid: false, entries: [] };
  }
};

export type LegacyOfflineSubmissionIdentity = {
  id: string;
  ownerUserId: string;
  soUnitId: string;
  reportDate: string;
  lines: unknown[];
};

/** Reject incomplete legacy queue records before attempting native encryption. */
export const isValidLegacyOfflineSubmission = (value: unknown): value is LegacyOfflineSubmissionIdentity => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string' && item.id.length > 0
    && typeof item.ownerUserId === 'string' && item.ownerUserId.length > 0
    && typeof item.soUnitId === 'string' && item.soUnitId.length > 0
    && typeof item.reportDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.reportDate)
    && Array.isArray(item.lines);
};

/** Remove only the exact legacy record proven present in native storage; preserve same-ID records owned by another scope. */
export const removeVerifiedLegacySubmission = <T extends { id: string; ownerUserId: string; soUnitId: string; reportDate: string }>(
  entries: T[], verified: Pick<T, 'id' | 'ownerUserId' | 'soUnitId' | 'reportDate'>,
): T[] => entries.filter(item => !(item.id === verified.id
  && item.ownerUserId === verified.ownerUserId
  && item.soUnitId === verified.soUnitId
  && item.reportDate === verified.reportDate));

/** Read and parse legacy storage defensively; storage access failures must never masquerade as an empty queue. */
export const readLegacyOfflineQueue = <T>(readRaw: () => string | null): LegacyQueueParseResult<T> => {
  try {
    return parseLegacyOfflineQueue<T>(readRaw());
  } catch {
    return { valid: false, entries: [] };
  }
};

export type OfflineSubmissionIdentity = {
  ownerUserId: string;
  entryReason: string;
  lines: OfflineSalesLine[];
};

/** Accept an existing server report as an idempotent retry only when ownership, reason, status and every SKU value match. */
export const isMatchingCommittedOfflineReport = (
  existing: unknown,
  queued: OfflineSubmissionIdentity,
): boolean => {
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) return false;
  const report = existing as Record<string, unknown>;
  return report.entered_by === queued.ownerUserId
    && (typeof report.entry_reason === 'string' ? report.entry_reason : '') === queued.entryReason
    && ['pending_approval', 'pending_correction', 'approved'].includes(String(report.status))
    && offlineLinesMatch(report.sales_entry_lines, queued.lines);
};

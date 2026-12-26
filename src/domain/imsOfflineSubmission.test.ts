import { describe, expect, it } from 'vitest';
import { offlineLinesMatch, isMatchingCommittedOfflineReport, parseLegacyOfflineQueue, isValidLegacyOfflineSubmission, removeVerifiedLegacySubmission, readLegacyOfflineQueue, type OfflineSalesLine } from './imsOfflineSubmission';

const queued: OfflineSalesLine[] = [
  { sku_id: 'sku-b', order_qty: 2, order_value: 120, ims_qty: 1, ims_value: 60 },
  { sku_id: 'sku-a', order_qty: 3, order_value: 90, ims_qty: 2, ims_value: 60 },
];

describe('offline IMS payload verification', () => {
  it('matches the same complete payload regardless of database row order', () => {
    expect(offlineLinesMatch([queued[1], queued[0]], queued)).toBe(true);
  });

  it('rejects a different SKU, missing line, or additional line', () => {
    expect(offlineLinesMatch([{ ...queued[0], sku_id: 'other' }, queued[1]], queued)).toBe(false);
    expect(offlineLinesMatch([queued[0]], queued)).toBe(false);
    expect(offlineLinesMatch([...queued, { ...queued[0], sku_id: 'sku-c' }], queued)).toBe(false);
  });

  it('rejects mismatched order or IMS quantities and values', () => {
    for (const patch of [
      { order_qty: 2.5 }, { order_value: 121 }, { ims_qty: 1.5 }, { ims_value: 61 },
    ]) {
      expect(offlineLinesMatch([{ ...queued[0], ...patch }, queued[1]], queued)).toBe(false);
    }
  });

  it('accepts numeric database strings but rejects non-array data', () => {
    const dbRows = queued.map(line => Object.fromEntries(
      Object.entries(line).map(([key, value]) => [key, typeof value === 'number' ? String(value) : value]),
    )) as unknown as OfflineSalesLine[];
    expect(offlineLinesMatch(dbRows, queued)).toBe(true);
    expect(offlineLinesMatch(null, queued)).toBe(false);
  });
});



describe('offline duplicate recovery identity', () => {
  const report = {
    entered_by: 'user-1',
    entry_reason: 'network outage',
    status: 'pending_approval',
    sales_entry_lines: queued,
  };
  const identity = { ownerUserId: 'user-1', entryReason: 'network outage', lines: queued };

  it('accepts only the same owner, entry reason, allowed status and complete payload', () => {
    expect(isMatchingCommittedOfflineReport(report, identity)).toBe(true);
    expect(isMatchingCommittedOfflineReport({ ...report, entered_by: 'user-2' }, identity)).toBe(false);
    expect(isMatchingCommittedOfflineReport({ ...report, entry_reason: 'other reason' }, identity)).toBe(false);
    expect(isMatchingCommittedOfflineReport({ ...report, status: 'deleted' }, identity)).toBe(false);
    expect(isMatchingCommittedOfflineReport({ ...report, sales_entry_lines: [queued[0]] }, identity)).toBe(false);
    expect(isMatchingCommittedOfflineReport({ ...report, sales_entry_lines: [{ ...queued[0], ims_qty: 99 }, queued[1]] }, identity)).toBe(false);
  });

  it('rejects missing or malformed existing reports', () => {
    expect(isMatchingCommittedOfflineReport(null, identity)).toBe(false);
    expect(isMatchingCommittedOfflineReport([], identity)).toBe(false);
  });
});

describe('legacy offline queue parsing', () => {
  it('treats a missing queue as a valid empty queue', () => {
    expect(parseLegacyOfflineQueue<OfflineSalesLine>(null)).toEqual({ valid: true, entries: [] });
  });

  it('reads a valid queue without changing its entries', () => {
    const legacy = [{ id: 'old-1', ownerUserId: 'user-1' }];
    expect(parseLegacyOfflineQueue(JSON.stringify(legacy))).toEqual({ valid: true, entries: legacy });
  });

  it('rejects malformed JSON and non-array JSON rather than treating them as empty', () => {
    expect(parseLegacyOfflineQueue('{broken')).toEqual({ valid: false, entries: [] });
    expect(parseLegacyOfflineQueue('{"id":"old-1"}')).toEqual({ valid: false, entries: [] });
    expect(parseLegacyOfflineQueue('null')).toEqual({ valid: false, entries: [] });
  });
});


describe('legacy offline submission validation', () => {
  const valid = { id: 'q-1', ownerUserId: 'u-1', soUnitId: 'so-1', reportDate: '2026-12-26', lines: [] };
  it('accepts a complete legacy submission identity', () => {
    expect(isValidLegacyOfflineSubmission(valid)).toBe(true);
  });
  it('rejects missing identity fields, invalid dates, and non-array payloads', () => {
    expect(isValidLegacyOfflineSubmission({ ...valid, ownerUserId: '' })).toBe(false);
    expect(isValidLegacyOfflineSubmission({ ...valid, soUnitId: null })).toBe(false);
    expect(isValidLegacyOfflineSubmission({ ...valid, reportDate: '26-12-2026' })).toBe(false);
    expect(isValidLegacyOfflineSubmission({ ...valid, lines: {} })).toBe(false);
    expect(isValidLegacyOfflineSubmission(null)).toBe(false);
  });
});


describe('verified legacy queue cleanup', () => {
  const verified = { id: 'same-id', ownerUserId: 'user-a', soUnitId: 'so-a', reportDate: '2026-12-26' };
  it('removes only the exact verified record', () => {
    const entries = [verified, { ...verified, ownerUserId: 'user-b' }, { ...verified, soUnitId: 'so-b' }, { ...verified, reportDate: '2026-12-25' }];
    expect(removeVerifiedLegacySubmission(entries, verified)).toEqual(entries.slice(1));
  });
  it('keeps records with a different identity', () => {
    const entries = [{ ...verified, ownerUserId: 'user-b' }];
    expect(removeVerifiedLegacySubmission(entries, verified)).toEqual(entries);
  });
});


describe('legacy offline storage read failures', () => {
  it('marks inaccessible storage invalid instead of treating it as empty', () => {
    expect(readLegacyOfflineQueue(() => { throw new Error('storage blocked'); })).toEqual({ valid: false, entries: [] });
  });
  it('parses the raw queue when storage is readable', () => {
    const entries = [{ id: 'q-2' }];
    expect(readLegacyOfflineQueue(() => JSON.stringify(entries))).toEqual({ valid: true, entries });
  });
});

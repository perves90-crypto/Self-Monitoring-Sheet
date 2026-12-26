import { describe, expect, it } from 'vitest';
import { offlineLinesMatch, parseLegacyOfflineQueue, type OfflineSalesLine } from './imsOfflineSubmission';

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

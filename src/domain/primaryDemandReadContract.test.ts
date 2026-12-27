import { describe, expect, it } from 'vitest';
import { displayVerifiedAmount, validatePrimaryDemandReadPayload } from './primaryDemandReadContract';

const ready = { state: 'ready' as const };
const section = (data: unknown, readiness = ready) => ({
  requestedAt: '2026-12-27T00:00:00.000Z',
  readiness,
  data,
});
const payload = () => ({
  hierarchy: section([]),
  parties: section([]),
  bankAccounts: section([]),
  catalog: section({ depotName: 'Depot A', skus: [] }),
});

describe('Primary Demand secure read response contract', () => {
  it('accepts a structurally valid response with explicit section envelopes', () => {
    expect(validatePrimaryDemandReadPayload(payload()).valid).toBe(true);
  });

  it('rejects a section without timestamp or readiness', () => {
    const p = payload();
    (p as any).parties = { data: [] };
    expect(validatePrimaryDemandReadPayload(p)).toMatchObject({
      valid: false,
      reason: 'parties_envelope_invalid',
    });
  });

  it('requires unavailable sections to return null data, not misleading empty records', () => {
    const p = payload();
    (p as any).parties = section([], {
      state: 'unavailable',
      reasonCode: 'tenant_mapping_missing',
    } as any);
    expect(validatePrimaryDemandReadPayload(p)).toMatchObject({
      valid: false,
      reason: 'parties_unavailable_must_not_include_data',
    });
  });

  it('requires ready sections to include data', () => {
    const p = payload();
    (p as any).catalog = section(null);
    expect(validatePrimaryDemandReadPayload(p)).toMatchObject({
      valid: false,
      reason: 'catalog_ready_data_missing',
    });
  });

  it('rejects malformed catalog shape', () => {
    const p = payload();
    (p as any).catalog = section({ depotName: 7, skus: [] });
    expect(validatePrimaryDemandReadPayload(p)).toMatchObject({
      valid: false,
      reason: 'catalog_data_invalid',
    });
  });

  it('never converts unavailable, null, negative or non-finite amounts to zero', () => {
    expect(displayVerifiedAmount(0, ready)).toBe(0);
    expect(displayVerifiedAmount(null, ready)).toBeNull();
    expect(displayVerifiedAmount(10, { state: 'unavailable' } as any)).toBeNull();
    expect(displayVerifiedAmount(-1, ready)).toBeNull();
    expect(displayVerifiedAmount(Number.NaN, ready)).toBeNull();
  });
});

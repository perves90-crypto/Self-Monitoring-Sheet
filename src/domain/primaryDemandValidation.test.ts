import { describe, expect, it } from 'vitest';
import type { PrimaryDemandSku } from '../PrimaryDemandEntry';
import { validatePrimaryDemandDraft } from './primaryDemandValidation';

const sku = (overrides: Partial<PrimaryDemandSku> = {}): PrimaryDemandSku => ({
  id: 'sku-1', code: 'SKU-1', name: 'Test SKU', category: 'Beverage', subCategory: 'Drink',
  depotStock: 100, unapprovedDemand: 0, depotApprovedUndelivered: 0,
  availableStock: 20, partyApprovedUndelivered: 0, dpRate: 125.5, ...overrides,
});

describe('Primary Demand draft validation', () => {
  it('accepts a valid three-decimal Carton quantity within stock and balance', () => {
    expect(validatePrimaryDemandDraft({ 'sku-1': 2.125 }, [sku()], 1000)).toEqual({ valid: true, totalAmount: 266.69 });
  });
  it('rejects an empty order', () => {
    expect(validatePrimaryDemandDraft({}, [sku()], 1000)).toMatchObject({ valid: false, reason: 'quantity_required' });
  });
  it('rejects negative, zero and non-finite quantities', () => {
    for (const value of [-1, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(validatePrimaryDemandDraft({ 'sku-1': value }, [sku()], 1000)).toMatchObject({ valid: false, reason: 'quantity_must_be_positive' });
    }
  });
  it('rejects quantities with more than three decimal places', () => {
    expect(validatePrimaryDemandDraft({ 'sku-1': 1.0001 }, [sku()], 1000)).toMatchObject({ valid: false, reason: 'quantity_precision_exceeded' });
  });
  it('rejects quantities above available Depot stock', () => {
    expect(validatePrimaryDemandDraft({ 'sku-1': 20.001 }, [sku()], 10000)).toMatchObject({ valid: false, reason: 'quantity_exceeds_available_stock' });
  });
  it('fails closed when stock, DP rate or SKU cannot be verified', () => {
    expect(validatePrimaryDemandDraft({ 'sku-1': 1 }, [sku({ availableStock: null })], 1000)).toMatchObject({ valid: false, reason: 'stock_unverified' });
    expect(validatePrimaryDemandDraft({ 'sku-1': 1 }, [sku({ dpRate: null })], 1000)).toMatchObject({ valid: false, reason: 'sku_or_dp_rate_unverified' });
    expect(validatePrimaryDemandDraft({ 'unknown-sku': 1 }, [sku()], 1000)).toMatchObject({ valid: false, reason: 'sku_or_dp_rate_unverified' });
  });
  it('fails closed when available balance is unverified', () => {
    expect(validatePrimaryDemandDraft({ 'sku-1': 1 }, [sku()], null)).toMatchObject({ valid: false, reason: 'available_balance_unverified' });
  });
  it('rejects an amount above the available balance', () => {
    expect(validatePrimaryDemandDraft({ 'sku-1': 1 }, [sku()], 125.49)).toMatchObject({ valid: false, reason: 'amount_exceeds_available_balance' });
  });
  it('does not modify the draft input when validation fails', () => {
    const draft = { 'sku-1': 21 };
    validatePrimaryDemandDraft(draft, [sku()], 10000);
    expect(draft['sku-1']).toBe(21);
  });
});

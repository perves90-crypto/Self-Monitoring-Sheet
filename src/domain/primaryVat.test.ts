import { describe, expect, it } from 'vitest';
import { calculatePrimaryVat } from './primaryVat';

describe('Primary conditional VAT', () => {
  it('adds no VAT when VAT is not applicable, regardless of configured rate', () => {
    expect(calculatePrimaryVat({
      baseAmountCents: 10_000,
      vatApplicable: false,
      vatRateBasisPoints: 1_500,
    })).toEqual({
      baseAmountCents: 10_000,
      taxableAmountCents: 10_000,
      vatAmountCents: 0,
      totalAmountCents: 10_000,
      vatApplicable: false,
      vatRateBasisPoints: 0,
      priceTreatment: 'not_applicable',
    });
  });

  it('adds VAT separately for an explicitly tax-exclusive DP amount', () => {
    expect(calculatePrimaryVat({
      baseAmountCents: 10_000,
      vatApplicable: true,
      vatRateBasisPoints: 1_500,
      priceTreatment: 'exclusive',
    })).toMatchObject({
      taxableAmountCents: 10_000,
      vatAmountCents: 1_500,
      totalAmountCents: 11_500,
      vatApplicable: true,
      priceTreatment: 'exclusive',
    });
  });

  it('extracts VAT from an explicitly tax-inclusive DP amount', () => {
    expect(calculatePrimaryVat({
      baseAmountCents: 11_500,
      vatApplicable: true,
      vatRateBasisPoints: 1_500,
      priceTreatment: 'inclusive',
    })).toMatchObject({
      taxableAmountCents: 10_000,
      vatAmountCents: 1_500,
      totalAmountCents: 11_500,
      priceTreatment: 'inclusive',
    });
  });

  it('rounds to the nearest paisa using half-up rounding', () => {
    expect(calculatePrimaryVat({
      baseAmountCents: 1,
      vatApplicable: true,
      vatRateBasisPoints: 5_000,
      priceTreatment: 'exclusive',
    }).vatAmountCents).toBe(1);
  });

  it('requires explicit rate and DP tax treatment when VAT applies', () => {
    expect(() => calculatePrimaryVat({
      baseAmountCents: 1_000,
      vatApplicable: true,
      vatRateBasisPoints: 0,
      priceTreatment: 'exclusive',
    })).toThrow('positive rate');
    expect(() => calculatePrimaryVat({
      baseAmountCents: 1_000,
      vatApplicable: true,
      vatRateBasisPoints: 1_500,
    })).toThrow('Explicit VAT price treatment');
  });

  it('rejects invalid amounts and rates', () => {
    expect(() => calculatePrimaryVat({
      baseAmountCents: -1,
      vatApplicable: false,
      vatRateBasisPoints: 0,
    })).toThrow('non-negative');
    expect(() => calculatePrimaryVat({
      baseAmountCents: 1_000,
      vatApplicable: true,
      vatRateBasisPoints: 100_001,
      priceTreatment: 'exclusive',
    })).toThrow('maximum');
  });
});

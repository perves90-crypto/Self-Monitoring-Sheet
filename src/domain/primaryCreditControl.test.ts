import { describe, expect, it } from 'vitest';
import {
  calculatePrimaryCreditCapacity,
  primaryInvoicePostsSales,
  validatePrimaryOrderAmount,
} from './primaryCreditControl';

describe('Primary Demand credit capacity', () => {
  it('uses advance balance plus unused credit within the assigned credit limit', () => {
    expect(calculatePrimaryCreditCapacity({
      creditLimitCents: 10_000_000,
      usedCreditCents: 6_000_000,
      advanceBalanceCents: 1_000_000,
      verifiedUnallocatedOnlinePaymentCents: 5_000_000,
      unusedCreditBalanceCents: 4_000_000,
    })).toEqual({
      availableCents: 5_000_000,
      unusedCreditCents: 4_000_000,
      source: 'credit_limit',
    });
  });

  it('never lets a ledger unused-credit figure exceed the remaining formal limit', () => {
    expect(calculatePrimaryCreditCapacity({
      creditLimitCents: 10_000_000,
      usedCreditCents: 9_000_000,
      advanceBalanceCents: 500_000,
      verifiedUnallocatedOnlinePaymentCents: 0,
      unusedCreditBalanceCents: 4_000_000,
    }).availableCents).toBe(1_500_000);
  });

  it('does not count an online payment twice when it belongs to a credit-limit account', () => {
    expect(calculatePrimaryCreditCapacity({
      creditLimitCents: 10_000_000,
      usedCreditCents: 6_000_000,
      advanceBalanceCents: 1_000_000,
      verifiedUnallocatedOnlinePaymentCents: 5_000_000,
      unusedCreditBalanceCents: 4_000_000,
    }).availableCents).toBe(5_000_000);
  });

  it('uses verified online payment plus advance and unused credit when no limit is assigned', () => {
    expect(calculatePrimaryCreditCapacity({
      creditLimitCents: null,
      usedCreditCents: 0,
      advanceBalanceCents: 1_000_000,
      verifiedUnallocatedOnlinePaymentCents: 5_000_000,
      unusedCreditBalanceCents: 500_000,
    })).toEqual({
      availableCents: 6_500_000,
      unusedCreditCents: 500_000,
      source: 'no_credit_limit',
    });
  });

  it('blocks an order that exceeds the available amount by one paisa', () => {
    expect(validatePrimaryOrderAmount(6_500_001, 6_500_000)).toEqual({
      allowed: false,
      shortfallCents: 1,
    });
    expect(validatePrimaryOrderAmount(6_500_000, 6_500_000)).toEqual({
      allowed: true,
      shortfallCents: 0,
    });
  });

  it('rejects invalid monetary inputs and impossible no-limit credit usage', () => {
    expect(() => calculatePrimaryCreditCapacity({
      creditLimitCents: null,
      usedCreditCents: 1,
      advanceBalanceCents: 0,
      verifiedUnallocatedOnlinePaymentCents: 0,
      unusedCreditBalanceCents: 0,
    })).toThrow('usedCreditCents');
    expect(() => validatePrimaryOrderAmount(1.5, 2)).toThrow('integer number of paisa');
    expect(() => validatePrimaryOrderAmount(-1, 2)).toThrow('non-negative');
  });
});

describe('Primary Sales posting gate', () => {
  it('counts only approved invoices as Primary Sales', () => {
    expect(primaryInvoicePostsSales('draft')).toBe(false);
    expect(primaryInvoicePostsSales('submitted')).toBe(false);
    expect(primaryInvoicePostsSales('pending_approval')).toBe(false);
    expect(primaryInvoicePostsSales('returned')).toBe(false);
    expect(primaryInvoicePostsSales('approved')).toBe(true);
    expect(primaryInvoicePostsSales('cancelled')).toBe(false);
  });
});

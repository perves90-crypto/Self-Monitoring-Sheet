import { describe, expect, it } from 'vitest';
import {
  evaluatePrimaryAccountReadiness,
  primaryAccountCanAcceptOrder,
  primaryPaymentCanContributeToNoLimitCapacity,
  primaryPaymentIsAlreadyInAdvanceBalance,
  type PrimaryAccountReadinessInput,
  type PrimaryPaymentStatus,
} from './primaryAccountReadiness';

const ready: PrimaryAccountReadinessInput = {
  distributorMappingValid: true,
  tenantMappingValid: true,
  openingBalanceReconciled: true,
  creditLimitSemanticsResolved: true,
  paymentAllocationReconciled: true,
  financeVerificationRecorded: true,
  calculatedBalanceMatchesApprovedReconciliation: true,
};

describe('Primary account activation gate', () => {
  it('allows activation only when every reconciliation and authorization check passes', () => {
    expect(evaluatePrimaryAccountReadiness(ready)).toEqual({
      canActivate: true,
      status: 'active',
      blockingChecks: [],
    });
  });

  it('fails closed and identifies every missing check', () => {
    const result = evaluatePrimaryAccountReadiness({
      ...ready,
      openingBalanceReconciled: false,
      financeVerificationRecorded: false,
      paymentAllocationReconciled: false,
    });
    expect(result.canActivate).toBe(false);
    expect(result.status).toBe('setup_required');
    expect(result.blockingChecks).toEqual([
      'openingBalanceReconciled',
      'paymentAllocationReconciled',
      'financeVerificationRecorded',
    ]);
  });

  it('blocks order acceptance for setup-required and suspended accounts', () => {
    expect(primaryAccountCanAcceptOrder('setup_required')).toBe(false);
    expect(primaryAccountCanAcceptOrder('suspended')).toBe(false);
    expect(primaryAccountCanAcceptOrder('active')).toBe(true);
  });
});

describe('Primary online payment eligibility', () => {
  it('allows only available unallocated payment to contribute to no-limit capacity', () => {
    const statuses: PrimaryPaymentStatus[] = [
      'submitted', 'under_review', 'verified', 'posted_to_advance',
      'available_unallocated', 'reserved', 'allocated', 'reversed', 'failed',
    ];
    for (const status of statuses) {
      expect(primaryPaymentCanContributeToNoLimitCapacity(status)).toBe(
        status === 'available_unallocated',
      );
    }
  });

  it('marks posted-to-advance payment as already represented in the advance balance', () => {
    expect(primaryPaymentIsAlreadyInAdvanceBalance('posted_to_advance')).toBe(true);
    expect(primaryPaymentIsAlreadyInAdvanceBalance('available_unallocated')).toBe(false);
    expect(primaryPaymentIsAlreadyInAdvanceBalance('verified')).toBe(false);
  });
});

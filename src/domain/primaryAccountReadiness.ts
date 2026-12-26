export type PrimaryAccountStatus = 'setup_required' | 'active' | 'suspended';

export interface PrimaryAccountReadinessInput {
  distributorMappingValid: boolean;
  tenantMappingValid: boolean;
  openingBalanceReconciled: boolean;
  creditLimitSemanticsResolved: boolean;
  paymentAllocationReconciled: boolean;
  financeVerificationRecorded: boolean;
  calculatedBalanceMatchesApprovedReconciliation: boolean;
}

export interface PrimaryAccountReadiness {
  canActivate: boolean;
  status: 'active' | 'setup_required';
  blockingChecks: (keyof PrimaryAccountReadinessInput)[];
}

const CHECKS: (keyof PrimaryAccountReadinessInput)[] = [
  'distributorMappingValid',
  'tenantMappingValid',
  'openingBalanceReconciled',
  'creditLimitSemanticsResolved',
  'paymentAllocationReconciled',
  'financeVerificationRecorded',
  'calculatedBalanceMatchesApprovedReconciliation',
];

/** Fail-closed activation gate. This helper never changes persisted account state. */
export function evaluatePrimaryAccountReadiness(
  input: PrimaryAccountReadinessInput,
): PrimaryAccountReadiness {
  const blockingChecks = CHECKS.filter((key) => input[key] !== true);
  const canActivate = blockingChecks.length === 0;
  return {
    canActivate,
    status: canActivate ? 'active' : 'setup_required',
    blockingChecks,
  };
}

/** Only a fully active account may be considered by the order-capacity workflow. */
export function primaryAccountCanAcceptOrder(status: PrimaryAccountStatus): boolean {
  return status === 'active';
}

export type PrimaryPaymentStatus =
  | 'submitted'
  | 'under_review'
  | 'verified'
  | 'posted_to_advance'
  | 'available_unallocated'
  | 'reserved'
  | 'allocated'
  | 'reversed'
  | 'failed';

/** Eligible only for the no-credit-limit calculation and only before reservation/allocation. */
export function primaryPaymentCanContributeToNoLimitCapacity(
  status: PrimaryPaymentStatus,
): boolean {
  return status === 'available_unallocated';
}

/** Posted-to-advance payments are represented by Advance Balance, never added separately. */
export function primaryPaymentIsAlreadyInAdvanceBalance(
  status: PrimaryPaymentStatus,
): boolean {
  return status === 'posted_to_advance';
}

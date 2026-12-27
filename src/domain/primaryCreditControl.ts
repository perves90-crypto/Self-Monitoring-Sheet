export interface PrimaryCreditCapacityInput {
  /** Assigned hard credit ceiling. Null means no formal credit limit is configured. */
  creditLimitCents: number | null;
  /** Credit already consumed against the assigned limit. */
  usedCreditCents: number;
  /** Cleared advance balance already posted to the distributor ledger. */
  advanceBalanceCents: number;
  /** Verified online payments not yet transferred into advance balance. */
  verifiedUnallocatedOnlinePaymentCents: number;
  /** Unused credit balance reported by the ledger, before enforcing the hard limit. */
  unusedCreditBalanceCents: number;
}

export interface PrimaryCreditCapacity {
  availableCents: number;
  unusedCreditCents: number;
  source: 'credit_limit' | 'no_credit_limit';
}

/** All monetary values are integer paisa to avoid floating-point rounding. */
function validCents(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative safe integer number of paisa`);
  }
  return value;
}

/**
 * Credit-limit accounts are capped by their remaining formal credit limit.
 * Their cleared advance balance is added; online payments must first be posted
 * into advance balance and are not added a second time.
 *
 * Accounts without a formal credit limit can use cleared, unallocated online
 * payments + posted advance balance + unused credit balance.
 */
export function calculatePrimaryCreditCapacity(
  input: PrimaryCreditCapacityInput,
): PrimaryCreditCapacity {
  const advance = validCents(input.advanceBalanceCents, 'advanceBalanceCents');
  const online = validCents(
    input.verifiedUnallocatedOnlinePaymentCents,
    'verifiedUnallocatedOnlinePaymentCents',
  );
  const unused = validCents(input.unusedCreditBalanceCents, 'unusedCreditBalanceCents');

  if (input.creditLimitCents !== null) {
    const limit = validCents(input.creditLimitCents, 'creditLimitCents');
    const used = validCents(input.usedCreditCents, 'usedCreditCents');
    const remainingLimit = Math.max(limit - used, 0);
    const allowedUnusedCredit = Math.min(unused, remainingLimit);
    const availableCents = advance + allowedUnusedCredit;
    if (!Number.isSafeInteger(availableCents)) throw new Error('Available balance exceeds safe monetary range');
    return {
      availableCents,
      unusedCreditCents: allowedUnusedCredit,
      source: 'credit_limit',
    };
  }

  const used = validCents(input.usedCreditCents, 'usedCreditCents');
  if (used !== 0) throw new Error('usedCreditCents must be zero when no credit limit is assigned');
  const availableCents = online + advance + unused;
  if (!Number.isSafeInteger(availableCents)) throw new Error('Available balance exceeds safe monetary range');
  return {
    availableCents,
    unusedCreditCents: unused,
    source: 'no_credit_limit',
  };
}

export function validatePrimaryOrderAmount(
  requestedAmountCents: number,
  availableAmountCents: number,
): { allowed: boolean; shortfallCents: number } {
  const requested = validCents(requestedAmountCents, 'requestedAmountCents');
  const available = validCents(availableAmountCents, 'availableAmountCents');
  return {
    allowed: requested <= available,
    shortfallCents: Math.max(requested - available, 0),
  };
}

/** Only an approved Primary Invoice is eligible to post into Primary Sales. */
export function primaryInvoicePostsSales(status: string): boolean {
  return status === 'approved';
}

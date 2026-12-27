export interface PrimaryOpeningPaymentRow {
  providerKey: string;
  paymentReference: string;
  amount: string;
  verifiedAmount: string;
  status: 'submitted' | 'under_review' | 'verified' | 'posted_to_advance' | 'available_unallocated' | 'reserved' | 'allocated' | 'reversed' | 'failed';
  verifiedBy: string | null;
  verifiedAt: string | null;
  alreadyIncludedInAdvance: boolean;
}

export interface PrimaryOpeningBalanceRow {
  sourceRecordId: string;
  distributorId: string;
  dbCode: string;
  companyId: string;
  concernId: string;
  effectiveDate: string;
  creditLimit: string | null;
  advanceBalance: string;
  unusedCreditBalance: string;
  usedCredit: string;
  payments: PrimaryOpeningPaymentRow[];
}

export interface PrimaryOpeningImportBatch {
  batchId: string;
  sourceReference: string;
  sourceSha256: string;
  expectedRowCount: number;
  expectedTotals: {
    advanceBalance: string;
    unusedCreditBalance: string;
    usedCredit: string;
  };
  rows: PrimaryOpeningBalanceRow[];
}

export interface PrimaryOpeningDryRun {
  status: 'ready_for_finance_review' | 'rejected';
  writesPerformed: false;
  accountsMayActivate: false;
  rowCount: number;
  totals: { advanceBalance: string; unusedCreditBalance: string; usedCredit: string };
  errors: string[];
}

const MONEY = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
const SHA256 = /^[a-fA-F0-9]{64}$/;

function cents(value: string): bigint | null {
  if (!MONEY.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}
function formatCents(value: bigint): string {
  return `${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`;
}
function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

/** Pure, read-only preflight. It never imports, activates, or mutates an account. */
export function dryRunPrimaryOpeningBalanceImport(batch: PrimaryOpeningImportBatch): PrimaryOpeningDryRun {
  const errors: string[] = [];
  const totals = { advanceBalance: 0n, unusedCreditBalance: 0n, usedCredit: 0n };
  const distributorIds = new Set<string>();
  const sourceIds = new Set<string>();
  const paymentRefs = new Set<string>();

  if (!batch.batchId.trim()) errors.push('Batch ID is required.');
  if (!batch.sourceReference.trim()) errors.push('Authoritative source reference is required.');
  if (!SHA256.test(batch.sourceSha256)) errors.push('A valid SHA-256 source file hash is required.');
  if (!Number.isInteger(batch.expectedRowCount) || batch.expectedRowCount < 1) errors.push('Expected row count must be a positive integer.');
  if (batch.rows.length !== batch.expectedRowCount) errors.push('Actual row count does not match the declared source row count.');
  if (batch.rows.length === 0) errors.push('An empty import batch is not valid.');

  for (const [index, row] of batch.rows.entries()) {
    const label = `Row ${index + 1}`;
    if (!row.sourceRecordId.trim() || sourceIds.has(row.sourceRecordId)) errors.push(`${label}: missing or duplicate source record ID.`);
    sourceIds.add(row.sourceRecordId);
    if (!row.distributorId.trim() || !row.dbCode.trim() || !row.companyId.trim() || !row.concernId.trim()) errors.push(`${label}: Distributor, DB Code, Company and Concern mapping are all required.`);
    if (distributorIds.has(row.distributorId)) errors.push(`${label}: duplicate Distributor opening row.`);
    distributorIds.add(row.distributorId);
    if (!validDate(row.effectiveDate)) errors.push(`${label}: invalid effective date.`);

    for (const field of ['advanceBalance', 'unusedCreditBalance', 'usedCredit'] as const) {
      const amount = cents(row[field]);
      if (amount === null) errors.push(`${label}: ${field} must be a non-negative BDT amount with at most two decimals.`);
      else totals[field] += amount;
    }
    if (row.creditLimit !== null && cents(row.creditLimit) === null) errors.push(`${label}: Credit Limit must be NULL (no limit) or a valid non-negative BDT amount; zero is not NULL.`);
    if (row.creditLimit === null && cents(row.usedCredit) !== 0n) errors.push(`${label}: Used Credit must be zero when Credit Limit is NULL until a separate approved accounting rule exists.`);

    for (const [paymentIndex, payment] of row.payments.entries()) {
      const paymentLabel = `${label} payment ${paymentIndex + 1}`;
      const ref = `${payment.providerKey.trim().toLowerCase()}|${payment.paymentReference.trim()}`;
      if (!payment.providerKey.trim() || !payment.paymentReference.trim() || paymentRefs.has(ref)) errors.push(`${paymentLabel}: missing or duplicate provider/payment reference.`);
      paymentRefs.add(ref);
      const gross = cents(payment.amount);
      const verified = cents(payment.verifiedAmount);
      if (gross === null || gross <= 0n || verified === null || verified > gross) errors.push(`${paymentLabel}: invalid gross or verified amount.`);
      if (['verified', 'posted_to_advance', 'available_unallocated', 'reserved', 'allocated'].includes(payment.status)
        && (!payment.verifiedBy?.trim() || !payment.verifiedAt || Number.isNaN(Date.parse(payment.verifiedAt)) || verified === null || verified <= 0n)) {
        errors.push(`${paymentLabel}: verified payment requires positive verified amount, verifier and valid verification timestamp.`);
      }
      if (payment.status === 'posted_to_advance' && !payment.alreadyIncludedInAdvance) errors.push(`${paymentLabel}: posted-to-advance payment must be reconciled as included in Advance Balance.`);
      if (payment.alreadyIncludedInAdvance && payment.status === 'available_unallocated') errors.push(`${paymentLabel}: payment cannot be both included in Advance Balance and separately available.`);
    }
  }

  for (const field of ['advanceBalance', 'unusedCreditBalance', 'usedCredit'] as const) {
    const expected = cents(batch.expectedTotals[field]);
    if (expected === null || expected !== totals[field]) errors.push(`Batch ${field} total does not match the declared source total.`);
  }

  return {
    status: errors.length ? 'rejected' : 'ready_for_finance_review',
    writesPerformed: false,
    accountsMayActivate: false,
    rowCount: batch.rows.length,
    totals: {
      advanceBalance: formatCents(totals.advanceBalance),
      unusedCreditBalance: formatCents(totals.unusedCreditBalance),
      usedCredit: formatCents(totals.usedCredit),
    },
    errors,
  };
}

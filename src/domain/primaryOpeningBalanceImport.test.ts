import { describe, expect, it } from 'vitest';
import { dryRunPrimaryOpeningBalanceImport, type PrimaryOpeningImportBatch } from './primaryOpeningBalanceImport';

const validBatch = (): PrimaryOpeningImportBatch => ({
  batchId: 'batch-2026-12-26-001',
  sourceReference: 'Finance approved opening report',
  sourceSha256: 'a'.repeat(64),
  expectedRowCount: 1,
  expectedTotals: { advanceBalance: '1000.00', unusedCreditBalance: '500.00', usedCredit: '200.00' },
  rows: [{
    sourceRecordId: 'source-row-1', distributorId: 'db-1', dbCode: 'DB001',
    companyId: 'company-1', concernId: 'concern-1', effectiveDate: '2026-12-26',
    creditLimit: '5000.00', advanceBalance: '1000.00', unusedCreditBalance: '500.00', usedCredit: '200.00',
    payments: [{
      providerKey: 'bank-x', paymentReference: 'TXN-001', amount: '250.00',
      verifiedAmount: '250.00', status: 'posted_to_advance',
      verifiedBy: 'finance-user-1', verifiedAt: '2026-12-26T10:00:00Z',
      alreadyIncludedInAdvance: true,
    }],
  }],
});

describe('Primary opening balance import dry-run', () => {
  it('accepts a fully reconciled source batch for Finance review only', () => {
    const result = dryRunPrimaryOpeningBalanceImport(validBatch());
    expect(result.status).toBe('ready_for_finance_review');
    expect(result.writesPerformed).toBe(false);
    expect(result.accountsMayActivate).toBe(false);
    expect(result.totals).toEqual({ advanceBalance: '1000.00', unusedCreditBalance: '500.00', usedCredit: '200.00' });
    expect(result.errors).toEqual([]);
  });

  it('rejects duplicate Distributor rows and duplicate payment references', () => {
    const batch = validBatch();
    const duplicate = { ...batch.rows[0], sourceRecordId: 'source-row-2' };
    duplicate.payments = [{ ...duplicate.payments[0] }];
    batch.rows.push(duplicate);
    batch.expectedRowCount = 2;
    batch.expectedTotals = { advanceBalance: '2000.00', unusedCreditBalance: '1000.00', usedCredit: '400.00' };
    const result = dryRunPrimaryOpeningBalanceImport(batch);
    expect(result.status).toBe('rejected');
    expect(result.errors.some((error) => error.includes('duplicate Distributor'))).toBe(true);
    expect(result.errors.some((error) => error.includes('duplicate provider/payment reference'))).toBe(true);
  });

  it('distinguishes no credit limit (NULL) from a zero credit limit', () => {
    const batch = validBatch();
    batch.rows[0].creditLimit = null;
    batch.rows[0].usedCredit = '0.00';
    batch.expectedTotals.usedCredit = '0.00';
    expect(dryRunPrimaryOpeningBalanceImport(batch).status).toBe('ready_for_finance_review');
    batch.rows[0].creditLimit = '0.00';
    expect(dryRunPrimaryOpeningBalanceImport(batch).status).toBe('ready_for_finance_review');
  });

  it('rejects missing source hash, mismatched totals, and invalid dates', () => {
    const batch = validBatch();
    batch.sourceSha256 = 'bad';
    batch.expectedTotals.advanceBalance = '999.00';
    batch.rows[0].effectiveDate = '2026-02-30';
    const result = dryRunPrimaryOpeningBalanceImport(batch);
    expect(result.status).toBe('rejected');
    expect(result.errors.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects posted payments not reconciled into Advance Balance and double-counting', () => {
    const batch = validBatch();
    batch.rows[0].payments[0].alreadyIncludedInAdvance = false;
    expect(dryRunPrimaryOpeningBalanceImport(batch).status).toBe('rejected');
    batch.rows[0].payments[0].status = 'available_unallocated';
    batch.rows[0].payments[0].alreadyIncludedInAdvance = true;
    expect(dryRunPrimaryOpeningBalanceImport(batch).status).toBe('rejected');
  });

  it('never promotes an account or performs writes, even for a valid dry-run', () => {
    const result = dryRunPrimaryOpeningBalanceImport(validBatch());
    expect(result.writesPerformed).toBe(false);
    expect(result.accountsMayActivate).toBe(false);
  });
});

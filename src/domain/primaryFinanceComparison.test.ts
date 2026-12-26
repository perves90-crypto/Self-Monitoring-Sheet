import { describe, expect, it } from 'vitest';
import { comparePrimaryFinanceBatches, type PrimaryFinanceComparisonBatch } from './primaryFinanceComparison';

const makeBatch = (batchId: string): PrimaryFinanceComparisonBatch => ({
  batchId,
  sourceReference: 'Finance approved export',
  sourceSha256: 'a'.repeat(64),
  effectiveDate: '2026-12-26',
  rows: [{
    distributorId: 'db-1', dbCode: 'DB001', companyId: 'company-1', concernId: 'concern-1',
    creditLimit: '5000.00', advanceBalance: '1000.00', unusedCreditBalance: '500.00',
    usedCredit: '200.00', verifiedUnallocatedOnlinePayments: '0.00',
  }],
});

describe('Primary Finance source vs candidate comparison', () => {
  it('reconciles exact values and calculated capacity', () => {
    const result = comparePrimaryFinanceBatches(makeBatch('source-1'), makeBatch('candidate-1'));
    expect(result.status).toBe('reconciled');
    expect(result.matchedCount).toBe(1);
    expect(result.sourceTotals.availableCapacity).toBe('1500.00');
    expect(result.candidateTotals.availableCapacity).toBe('1500.00');
    expect(result.writesPerformed).toBe(false);
    expect(result.accountsMayActivate).toBe(false);
  });

  it('reports per-field mismatches and capacity differences', () => {
    const source = makeBatch('source-1');
    const candidate = makeBatch('candidate-1');
    candidate.rows[0].advanceBalance = '999.99';
    const result = comparePrimaryFinanceBatches(source, candidate);
    expect(result.status).toBe('mismatch');
    expect(result.rows[0].differences.some((d) => d.field === 'advanceBalance')).toBe(true);
    expect(result.rows[0].differences.some((d) => d.field === 'availableCapacity')).toBe(true);
  });

  it('distinguishes NULL limit from zero limit', () => {
    const source = makeBatch('source-1');
    const candidate = makeBatch('candidate-1');
    source.rows[0].creditLimit = null;
    source.rows[0].usedCredit = '0.00';
    source.rows[0].verifiedUnallocatedOnlinePayments = '250.00';
    candidate.rows[0].creditLimit = '0.00';
    candidate.rows[0].usedCredit = '0.00';
    candidate.rows[0].verifiedUnallocatedOnlinePayments = '250.00';
    const result = comparePrimaryFinanceBatches(source, candidate);
    expect(result.status).toBe('mismatch');
    expect(result.rows[0].sourceAvailableCapacity).toBe('1750.00');
    expect(result.rows[0].candidateAvailableCapacity).toBe('1000.00');
    expect(result.rows[0].differences.some((d) => d.field === 'creditLimit')).toBe(true);
  });

  it('calculates no-limit capacity from advance, unused credit and verified unallocated payments', () => {
    const source = makeBatch('source-1');
    const candidate = makeBatch('candidate-1');
    for (const batch of [source, candidate]) {
      batch.rows[0].creditLimit = null;
      batch.rows[0].usedCredit = '0.00';
      batch.rows[0].advanceBalance = '100.00';
      batch.rows[0].unusedCreditBalance = '50.00';
      batch.rows[0].verifiedUnallocatedOnlinePayments = '25.00';
    }
    const result = comparePrimaryFinanceBatches(source, candidate);
    expect(result.status).toBe('reconciled');
    expect(result.sourceTotals.availableCapacity).toBe('175.00');
    expect(result.rows[0].sourceAvailableCapacity).toBe('175.00');
  });

  it('reports missing and extra Distributor rows separately', () => {
    const source = makeBatch('source-1');
    const candidate = makeBatch('candidate-1');
    candidate.rows[0].distributorId = 'db-2';
    candidate.rows[0].dbCode = 'DB002';
    const result = comparePrimaryFinanceBatches(source, candidate);
    expect(result.status).toBe('mismatch');
    expect(result.missingCandidateCount).toBe(1);
    expect(result.extraCandidateCount).toBe(1);
  });

  it('rejects duplicate identities and malformed amounts', () => {
    const source = makeBatch('source-1');
    source.rows.push({ ...source.rows[0] });
    const candidate = makeBatch('candidate-1');
    candidate.rows[0].advanceBalance = '1.001';
    const result = comparePrimaryFinanceBatches(source, candidate);
    expect(result.status).toBe('invalid');
    expect(result.errors.some((e) => e.includes('duplicate tenant/Distributor identity'))).toBe(true);
    expect(result.errors.some((e) => e.includes('advanceBalance'))).toBe(true);
  });

  it('does not treat a one-paisa variance as a match', () => {
    const source = makeBatch('source-1');
    const candidate = makeBatch('candidate-1');
    candidate.rows[0].advanceBalance = '999.99';
    const result = comparePrimaryFinanceBatches(source, candidate);
    expect(result.rows[0].status).toBe('mismatch');
  });
});

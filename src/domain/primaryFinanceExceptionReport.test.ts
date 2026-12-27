import { describe, expect, it } from 'vitest';
import { comparePrimaryFinanceBatches, type PrimaryFinanceComparisonBatch } from './primaryFinanceComparison';
import { buildPrimaryFinanceExceptionReport } from './primaryFinanceExceptionReport';

const batch = (batchId: string): PrimaryFinanceComparisonBatch => ({
  batchId, sourceReference: 'Finance source', sourceSha256: 'b'.repeat(64),
  effectiveDate: '2026-12-26',
  rows: [{
    distributorId: 'dist-1', dbCode: 'DB001', companyId: 'co-1', concernId: 'cn-1',
    creditLimit: '5000.00', advanceBalance: '1000.00', unusedCreditBalance: '500.00',
    usedCredit: '200.00', verifiedUnallocatedOnlinePayments: '0.00',
  }],
});

describe('Primary Finance exception report', () => {
  it('returns no exceptions for a reconciled batch pair', () => {
    const comparison = comparePrimaryFinanceBatches(batch('source'), batch('candidate'));
    const report = buildPrimaryFinanceExceptionReport(comparison);
    expect(report.status).toBe('no_exceptions');
    expect(report.exceptionCount).toBe(0);
    expect(report.importAllowed).toBe(false);
    expect(report.accountsMayActivate).toBe(false);
    expect(report.writesPerformed).toBe(false);
  });

  it('reports exact field variance in BDT and blocks import', () => {
    const source = batch('source');
    const candidate = batch('candidate');
    candidate.rows[0].advanceBalance = '999.99';
    const report = buildPrimaryFinanceExceptionReport(comparePrimaryFinanceBatches(source, candidate));
    const exception = report.exceptions.find((item) => item.field === 'advanceBalance');
    expect(report.status).toBe('exceptions_found');
    expect(exception?.code).toBe('OPENING_BALANCE_MISMATCH');
    expect(exception?.variance).toBe('-0.01');
    expect(exception?.blocksImport).toBe(true);
  });

  it('classifies missing and unexpected Distributor rows as critical', () => {
    const source = batch('source');
    const candidate = batch('candidate');
    candidate.rows[0].distributorId = 'dist-2';
    const report = buildPrimaryFinanceExceptionReport(comparePrimaryFinanceBatches(source, candidate));
    expect(report.criticalCount).toBe(2);
    expect(report.exceptions.some((item) => item.code === 'DISTRIBUTOR_MISSING_FROM_CANDIDATE')).toBe(true);
    expect(report.exceptions.some((item) => item.code === 'UNEXPECTED_DISTRIBUTOR_IN_CANDIDATE')).toBe(true);
  });

  it('preserves comparison errors as critical batch exceptions', () => {
    const source = batch('source');
    const candidate = batch('candidate');
    candidate.effectiveDate = '2026-12-25';
    const report = buildPrimaryFinanceExceptionReport(comparePrimaryFinanceBatches(source, candidate));
    expect(report.status).toBe('invalid_comparison');
    expect(report.criticalCount).toBeGreaterThan(0);
    expect(report.batchErrors.length).toBeGreaterThan(0);
  });
});

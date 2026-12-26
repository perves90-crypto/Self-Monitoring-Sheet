import { describe, expect, it } from 'vitest';
import { reconcilePrimaryStatement, type PrimaryStatementInput } from './primaryStatementReconciliation';

const base = (): PrimaryStatementInput => ({
  openingBalancePaisa: 100000,
  entries: [
    { entryId: 'e1', postingKey: 'invoice:1', sourceId: 'invoice-1', type: 'invoice_debit', debitPaisa: 50000, creditPaisa: 0, effectiveAt: '2026-12-26T09:00:00Z', posted: true },
    { entryId: 'e2', postingKey: 'collection:1', sourceId: 'collection-1', type: 'cleared_collection_credit', debitPaisa: 0, creditPaisa: 20000, effectiveAt: '2026-12-26T10:00:00Z', posted: true },
    { entryId: 'e3', postingKey: 'adjustment:1', sourceId: 'adjustment-1', type: 'approved_adjustment_credit', debitPaisa: 0, creditPaisa: 5000, effectiveAt: '2026-12-26T11:00:00Z', posted: true },
    { entryId: 'e4', postingKey: 'pending:1', sourceId: 'invoice-2', type: 'invoice_debit', debitPaisa: 90000, creditPaisa: 0, effectiveAt: '2026-12-26T12:00:00Z', posted: false },
  ],
});

describe('Primary statement reconciliation', () => {
  it('calculates opening + posted debits - posted credits and excludes pending entries', () => {
    const result = reconcilePrimaryStatement(base());
    expect(result.status).toBe('reconciled');
    expect(result.closingBalancePaisa).toBe(125000);
    expect(result.invoiceDebitsPaisa).toBe(50000);
    expect(result.clearedCollectionCreditsPaisa).toBe(20000);
    expect(result.adjustmentCreditsPaisa).toBe(5000);
    expect(result.includedEntryCount).toBe(3);
    expect(result.excludedUnpostedCount).toBe(1);
  });

  it('matches an independently supplied expected closing balance', () => {
    const input = base();
    input.expectedClosingBalancePaisa = 125000;
    expect(reconcilePrimaryStatement(input).status).toBe('reconciled');
    input.expectedClosingBalancePaisa = 125001;
    expect(reconcilePrimaryStatement(input).status).toBe('invalid');
  });

  it('rejects duplicate posting keys and duplicate entry IDs', () => {
    const input = base();
    input.entries.push({ ...input.entries[0], sourceId: 'different-source' });
    const result = reconcilePrimaryStatement(input);
    expect(result.status).toBe('invalid');
    expect(result.errors.some((error) => error.includes('duplicate entry ID'))).toBe(true);
    expect(result.errors.some((error) => error.includes('duplicate posting key'))).toBe(true);
  });

  it('rejects two-sided, zero, negative or fractional-paisa movements', () => {
    const input = base();
    input.entries[0].debitPaisa = 0;
    input.entries[0].creditPaisa = 0;
    input.entries[1].debitPaisa = 1.5;
    const result = reconcilePrimaryStatement(input);
    expect(result.status).toBe('invalid');
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('rejects movement direction that conflicts with entry type', () => {
    const input = base();
    input.entries[0].debitPaisa = 0;
    input.entries[0].creditPaisa = 50000;
    expect(reconcilePrimaryStatement(input).status).toBe('invalid');
  });

  it('rejects opening balance movements mixed into the statement period', () => {
    const input = base();
    input.entries.push({
      entryId: 'e5', postingKey: 'opening:extra', sourceId: 'opening-1',
      type: 'opening_balance_debit', debitPaisa: 100, creditPaisa: 0,
      effectiveAt: '2026-12-26T08:00:00Z', posted: true,
    });
    expect(reconcilePrimaryStatement(input).status).toBe('invalid');
  });

  it('supports a negative opening balance without floating-point currency', () => {
    const input = base();
    input.openingBalancePaisa = -25000;
    expect(reconcilePrimaryStatement(input).closingBalancePaisa).toBe(0);
  });
});

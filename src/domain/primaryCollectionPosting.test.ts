import { describe, expect, it } from 'vitest';
import { evaluatePrimaryCollectionPosting, evaluatePrimaryCollectionReversal, type PrimaryCollectionPostingRequest } from './primaryCollectionPosting';

const request = (): PrimaryCollectionPostingRequest => ({
  collection: {
    collectionId: 'collection-01', companyId: 'company-01', concernId: 'concern-01',
    distributorId: 'db-01', amountPaisa: 250000, status: 'cleared',
    paymentReference: 'BANK-TXN-001', verifiedBy: 'finance-01',
    verifiedAt: '2026-12-26T10:00:00Z', clearedBy: 'finance-02',
    clearedAt: '2026-12-26T11:00:00Z',
  },
  existingPostingKeys: [],
  requestedPostingKey: 'primary-collection:collection-01',
});

describe('Primary collection ledger posting', () => {
  it('allows a fully verified and cleared collection to be credited once', () => {
    const result = evaluatePrimaryCollectionPosting(request());
    expect(result.canPost).toBe(true);
    expect(result.ledgerEntryType).toBe('cleared_collection_credit');
    expect(result.postingKey).toBe('primary-collection:collection-01');
  });

  it('blocks submitted, under-review, verified-but-not-cleared collections', () => {
    for (const status of ['submitted', 'under_review', 'verified'] as const) {
      const input = request();
      input.collection.status = status;
      expect(evaluatePrimaryCollectionPosting(input).canPost).toBe(false);
    }
  });

  it('blocks duplicate posting keys and repeat posting of the same collection', () => {
    const input = request();
    input.existingPostingKeys = ['primary-collection:collection-01'];
    const result = evaluatePrimaryCollectionPosting(input);
    expect(result.canPost).toBe(false);
    expect(result.blockingReasons).toContain('collection_already_posted');
  });

  it('requires a valid tenant, positive integer paisa and verification/clearance audit', () => {
    const input = request();
    input.collection.companyId = '';
    input.collection.amountPaisa = 1.25;
    input.collection.verifiedBy = null;
    input.collection.clearedAt = null;
    const result = evaluatePrimaryCollectionPosting(input);
    expect(result.canPost).toBe(false);
    expect(result.blockingReasons).toEqual(expect.arrayContaining([
      'tenant_or_distributor_mapping_missing',
      'amount_must_be_positive_integer_paisa',
      'verification_actor_or_timestamp_missing',
      'clearance_actor_or_timestamp_missing',
    ]));
  });

  it('requires explicit reversal approval reference, actor, timestamp and amount', () => {
    const result = evaluatePrimaryCollectionReversal({
      originalCollectionId: 'collection-01',
      originalPostingKey: 'primary-collection:collection-01',
      originalWasPosted: true,
      alreadyReversed: false,
      reversalReference: 'FIN-REV-001',
      reversalActorId: 'finance-01',
      reversalAt: '2026-12-26T12:00:00Z',
      amountPaisa: 250000,
    });
    expect(result.canReverse).toBe(true);
    expect(result.reversalEntryType).toBe('approved_adjustment_debit');
  });

  it('does not reverse an unposted or already reversed collection', () => {
    const result = evaluatePrimaryCollectionReversal({
      originalCollectionId: 'collection-01',
      originalPostingKey: 'primary-collection:collection-01',
      originalWasPosted: false,
      alreadyReversed: true,
      reversalReference: '',
      reversalActorId: '',
      reversalAt: '',
      amountPaisa: 0,
    });
    expect(result.canReverse).toBe(false);
  });
});

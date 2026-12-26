export type PrimaryCollectionStatus =
  | 'submitted'
  | 'under_review'
  | 'verified'
  | 'cleared'
  | 'rejected'
  | 'reversed';

export interface PrimaryCollectionRecord {
  collectionId: string;
  companyId: string;
  concernId: string;
  distributorId: string;
  amountPaisa: number;
  status: PrimaryCollectionStatus;
  paymentReference: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  clearedBy: string | null;
  clearedAt: string | null;
}

export interface PrimaryCollectionPostingRequest {
  collection: PrimaryCollectionRecord;
  existingPostingKeys: string[];
  requestedPostingKey: string;
}

export interface PrimaryCollectionPostingDecision {
  canPost: boolean;
  ledgerEntryType: 'cleared_collection_credit' | null;
  postingKey: string | null;
  blockingReasons: string[];
}

/** Validation only. Server authorization, transaction locks and the actual ledger insert remain mandatory. */
export function evaluatePrimaryCollectionPosting(
  request: PrimaryCollectionPostingRequest,
): PrimaryCollectionPostingDecision {
  const { collection, requestedPostingKey, existingPostingKeys } = request;
  const blockingReasons: string[] = [];
  if (!collection.collectionId.trim()) blockingReasons.push('collection_id_missing');
  if (!collection.companyId.trim() || !collection.concernId.trim() || !collection.distributorId.trim()) {
    blockingReasons.push('tenant_or_distributor_mapping_missing');
  }
  if (!Number.isSafeInteger(collection.amountPaisa) || collection.amountPaisa <= 0) {
    blockingReasons.push('amount_must_be_positive_integer_paisa');
  }
  if (!collection.paymentReference.trim()) blockingReasons.push('payment_reference_missing');
  if (collection.status !== 'cleared') blockingReasons.push('collection_not_cleared');
  if (!collection.verifiedBy?.trim() || !collection.verifiedAt
    || Number.isNaN(Date.parse(collection.verifiedAt))) {
    blockingReasons.push('verification_actor_or_timestamp_missing');
  }
  if (!collection.clearedBy?.trim() || !collection.clearedAt
    || Number.isNaN(Date.parse(collection.clearedAt))) {
    blockingReasons.push('clearance_actor_or_timestamp_missing');
  }
  if (!requestedPostingKey.trim()) blockingReasons.push('posting_key_missing');
  if (existingPostingKeys.includes(requestedPostingKey)) blockingReasons.push('duplicate_posting_key');
  if (existingPostingKeys.includes(\`primary-collection:\${collection.collectionId}\`)) {
    blockingReasons.push('collection_already_posted');
  }

  const canPost = blockingReasons.length === 0;
  return {
    canPost,
    ledgerEntryType: canPost ? 'cleared_collection_credit' : null,
    postingKey: canPost ? requestedPostingKey : null,
    blockingReasons,
  };
}

export interface PrimaryCollectionReversalRequest {
  originalCollectionId: string;
  originalPostingKey: string;
  originalWasPosted: boolean;
  alreadyReversed: boolean;
  reversalReference: string;
  reversalActorId: string;
  reversalAt: string;
  amountPaisa: number;
}

/** Reversals are compensating debit entries; the original ledger credit is never edited/deleted. */
export function evaluatePrimaryCollectionReversal(
  request: PrimaryCollectionReversalRequest,
): { canReverse: boolean; reversalEntryType: 'approved_adjustment_debit' | null; blockingReasons: string[] } {
  const blockingReasons: string[] = [];
  if (!request.originalCollectionId.trim() || !request.originalPostingKey.trim()) blockingReasons.push('original_posting_reference_missing');
  if (!request.originalWasPosted) blockingReasons.push('original_collection_not_posted');
  if (request.alreadyReversed) blockingReasons.push('collection_already_reversed');
  if (!request.reversalReference.trim()) blockingReasons.push('reversal_reference_missing');
  if (!request.reversalActorId.trim() || !request.reversalAt || Number.isNaN(Date.parse(request.reversalAt))) {
    blockingReasons.push('reversal_actor_or_timestamp_missing');
  }
  if (!Number.isSafeInteger(request.amountPaisa) || request.amountPaisa <= 0) blockingReasons.push('reversal_amount_must_be_positive_integer_paisa');
  const canReverse = blockingReasons.length === 0;
  return {
    canReverse,
    reversalEntryType: canReverse ? 'approved_adjustment_debit' : null,
    blockingReasons,
  };
}

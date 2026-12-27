export interface PrimaryBatchIdentity {
  batchId: string;
  companyId: string;
  concernId: string;
  factoryId: string;
  skuId: string;
  batchNumber: string;
  productionDate: string;
  expiryDate: string;
}

export interface PrimaryBatchProductionInput extends Omit<PrimaryBatchIdentity, 'batchId'> {
  producedCartons: string | number;
}

export interface PrimaryDepotReceiptInput {
  batch: PrimaryBatchIdentity;
  dispatchedCartons: string | number;
  physicallyReceivedCartons: string | number;
  acceptedCartons: string | number;
  rejectedCartons: string | number;
}

export interface PrimaryOutletDeliveryInput {
  batch: PrimaryBatchIdentity;
  requestedCartons: string | number;
  availableCartons: string | number;
  outletId: string;
  distributorId: string;
  sourceDoId: string;
}

export type PrimaryBatchValidation =
  | { valid: true }
  | { valid: false; reason: string };

function dateIsValid(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function milliCartons(value: string | number, field: string): number {
  const raw = String(value).trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,3})?$/.test(raw)) {
    throw new Error(`${field}_invalid_precision_or_sign`);
  }
  const [whole, fraction = ''] = raw.split('.');
  const result = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
  if (!Number.isSafeInteger(result)) throw new Error(`${field}_out_of_range`);
  return result;
}

export function validatePrimaryBatchProduction(input: PrimaryBatchProductionInput): PrimaryBatchValidation {
  if (!input.companyId || !input.concernId || !input.factoryId || !input.skuId) {
    return { valid: false, reason: 'tenant_factory_and_sku_required' };
  }
  if (!input.batchNumber.trim()) return { valid: false, reason: 'batch_number_required' };
  if (!dateIsValid(input.productionDate) || !dateIsValid(input.expiryDate)) {
    return { valid: false, reason: 'production_and_expiry_dates_must_be_valid' };
  }
  if (input.expiryDate <= input.productionDate) {
    return { valid: false, reason: 'expiry_must_be_after_production' };
  }
  try {
    if (milliCartons(input.producedCartons, 'produced_cartons') <= 0) {
      return { valid: false, reason: 'production_quantity_must_be_positive' };
    }
  } catch (error) {
    return { valid: false, reason: error instanceof Error ? error.message : 'production_quantity_invalid' };
  }
  return { valid: true };
}

/**
 * Depot stock is increased only by accepted physical quantity.
 * Unaccepted/rejected quantity remains outside saleable on-hand stock.
 */
export function validatePrimaryDepotReceipt(input: PrimaryDepotReceiptInput): PrimaryBatchValidation {
  const { batch } = input;
  if (!batch.batchId || !batch.companyId || !batch.concernId || !batch.factoryId || !batch.skuId) {
    return { valid: false, reason: 'source_batch_identity_incomplete' };
  }
  try {
    const dispatched = milliCartons(input.dispatchedCartons, 'dispatched_cartons');
    const received = milliCartons(input.physicallyReceivedCartons, 'physically_received_cartons');
    const accepted = milliCartons(input.acceptedCartons, 'accepted_cartons');
    const rejected = milliCartons(input.rejectedCartons, 'rejected_cartons');
    if (dispatched <= 0 || received > dispatched) return { valid: false, reason: 'received_quantity_exceeds_factory_dispatch' };
    if (accepted + rejected > received) return { valid: false, reason: 'accepted_and_rejected_exceed_received_quantity' };
    if (accepted <= 0) return { valid: false, reason: 'no_accepted_quantity_to_post' };
  } catch (error) {
    return { valid: false, reason: error instanceof Error ? error.message : 'receipt_quantity_invalid' };
  }
  return { valid: true };
}

/** Validate an outlet delivery while preserving the source batch identity unchanged. */
export function validatePrimaryOutletDelivery(input: PrimaryOutletDeliveryInput): PrimaryBatchValidation {
  if (!input.outletId || !input.distributorId || !input.sourceDoId || !input.batch.batchId) {
    return { valid: false, reason: 'outlet_distributor_do_and_batch_required' };
  }
  if (!dateIsValid(input.batch.productionDate) || !dateIsValid(input.batch.expiryDate) ||
      input.batch.expiryDate <= input.batch.productionDate) {
    return { valid: false, reason: 'source_batch_dates_invalid' };
  }
  try {
    const requested = milliCartons(input.requestedCartons, 'requested_cartons');
    const available = milliCartons(input.availableCartons, 'available_cartons');
    if (requested <= 0) return { valid: false, reason: 'delivery_quantity_must_be_positive' };
    if (requested > available) return { valid: false, reason: 'delivery_exceeds_distributor_batch_balance' };
  } catch (error) {
    return { valid: false, reason: error instanceof Error ? error.message : 'delivery_quantity_invalid' };
  }
  return { valid: true };
}

/** Stable source identity copied into downstream movement records; never re-key from client text. */
export function snapshotPrimaryBatchIdentity(batch: PrimaryBatchIdentity): PrimaryBatchIdentity {
  return { ...batch };
}

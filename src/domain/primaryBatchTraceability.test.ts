import { describe, expect, it } from 'vitest';
import {
  snapshotPrimaryBatchIdentity,
  validatePrimaryBatchProduction,
  validatePrimaryDepotReceipt,
  validatePrimaryOutletDelivery,
  type PrimaryBatchIdentity,
} from './primaryBatchTraceability';

const batch: PrimaryBatchIdentity = {
  batchId: 'batch-1', companyId: 'company-1', concernId: 'concern-1',
  factoryId: 'factory-1', skuId: 'sku-1', batchNumber: 'BATCH-2026-001',
  productionDate: '2026-12-27', expiryDate: '2027-06-27',
};

describe('Primary batch traceability', () => {
  it('requires Batch Number, Production Date, Expiry Date and positive Carton quantity', () => {
    expect(validatePrimaryBatchProduction({
      companyId: 'company-1', concernId: 'concern-1', factoryId: 'factory-1',
      skuId: 'sku-1', batchNumber: 'B-1', productionDate: '2026-12-27',
      expiryDate: '2027-06-27', producedCartons: '100.125',
    })).toEqual({ valid: true });
    expect(validatePrimaryBatchProduction({
      companyId: 'company-1', concernId: 'concern-1', factoryId: 'factory-1',
      skuId: 'sku-1', batchNumber: ' ', productionDate: '2026-12-27',
      expiryDate: '2027-06-27', producedCartons: 10,
    })).toMatchObject({ valid: false, reason: 'batch_number_required' });
  });

  it('rejects invalid dates, expiry before production and invalid quantities', () => {
    const base = {
      companyId: 'company-1', concernId: 'concern-1', factoryId: 'factory-1',
      skuId: 'sku-1', batchNumber: 'B-1', productionDate: '2026-02-30',
      expiryDate: '2026-06-01', producedCartons: 10,
    };
    expect(validatePrimaryBatchProduction(base)).toMatchObject({ valid: false, reason: 'production_and_expiry_dates_must_be_valid' });
    expect(validatePrimaryBatchProduction({ ...base, productionDate: '2026-06-01', expiryDate: '2026-06-01' }))
      .toMatchObject({ valid: false, reason: 'expiry_must_be_after_production' });
    expect(validatePrimaryBatchProduction({ ...base, productionDate: '2026-01-01', producedCartons: -1 }))
      .toMatchObject({ valid: false });
  });

  it('posts only physically accepted Depot quantity and rejects over-receipt', () => {
    expect(validatePrimaryDepotReceipt({
      batch, dispatchedCartons: 100, physicallyReceivedCartons: 98,
      acceptedCartons: 95, rejectedCartons: 3,
    })).toEqual({ valid: true });
    expect(validatePrimaryDepotReceipt({
      batch, dispatchedCartons: 90, physicallyReceivedCartons: 91,
      acceptedCartons: 90, rejectedCartons: 1,
    })).toMatchObject({ valid: false, reason: 'received_quantity_exceeds_factory_dispatch' });
    expect(validatePrimaryDepotReceipt({
      batch, dispatchedCartons: 100, physicallyReceivedCartons: 100,
      acceptedCartons: 99, rejectedCartons: 2,
    })).toMatchObject({ valid: false, reason: 'accepted_and_rejected_exceed_received_quantity' });
  });

  it('prevents Outlet delivery beyond the Distributor balance', () => {
    expect(validatePrimaryOutletDelivery({
      batch, requestedCartons: 5, availableCartons: 8,
      outletId: 'outlet-1', distributorId: 'db-1', sourceDoId: 'do-1',
    })).toEqual({ valid: true });
    expect(validatePrimaryOutletDelivery({
      batch, requestedCartons: 9, availableCartons: 8,
      outletId: 'outlet-1', distributorId: 'db-1', sourceDoId: 'do-1',
    })).toMatchObject({ valid: false, reason: 'delivery_exceeds_distributor_batch_balance' });
  });

  it('preserves the original Batch Number and dates in downstream snapshots', () => {
    expect(snapshotPrimaryBatchIdentity(batch)).toEqual(batch);
    expect(snapshotPrimaryBatchIdentity(batch)).not.toBe(batch);
  });
});

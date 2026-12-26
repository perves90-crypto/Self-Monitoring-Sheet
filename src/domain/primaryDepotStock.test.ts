import { describe, expect, it } from 'vitest';
import { calculatePrimaryDepotAvailability } from './primaryDepotStock';

describe('Primary Depot availability projection (Cartons)', () => {
  const batches = [
    { batchId: 'b1', skuId: 'sku1', quantityOnHandCartons: '100.000', sourceReservedCartons: '10.000', expiryDate: '2027-01-31', state: 'available' as const },
    { batchId: 'b2', skuId: 'sku1', quantityOnHandCartons: '50.500', sourceReservedCartons: '0.500', expiryDate: '2027-02-28', state: 'available' as const },
    { batchId: 'expired', skuId: 'sku1', quantityOnHandCartons: '20', sourceReservedCartons: '0', expiryDate: '2026-12-25', state: 'available' as const },
    { batchId: 'damaged', skuId: 'sku1', quantityOnHandCartons: '8', sourceReservedCartons: '0', expiryDate: '2027-03-01', state: 'damaged' as const },
  ];

  it('separates source reservations and Primary unapproved/approved reservations', () => {
    expect(calculatePrimaryDepotAvailability(batches, [
      { batchId: 'b1', skuId: 'sku1', remainingCartons: '12.250', state: 'unapproved_demand' },
      { batchId: 'b2', skuId: 'sku1', remainingCartons: '7.125', state: 'approved_undelivered' },
      { batchId: 'b1', skuId: 'sku1', remainingCartons: '99', state: 'released' },
    ], '2026-12-26')).toEqual([{
      skuId: 'sku1',
      depotStockCartons: 150.5,
      sourceReservedCartons: 10.5,
      primaryUnapprovedDemandCartons: 12.25,
      primaryApprovedUndeliveredCartons: 7.125,
      primaryActiveReservedCartons: 19.375,
      availableStockCartons: 120.625,
    }]);
  });

  it('includes a batch through its expiry date but excludes it from the following date', () => {
    const one = [{ batchId: 'b', skuId: 's', quantityOnHandCartons: 10, sourceReservedCartons: 0, expiryDate: '2026-12-26', state: 'available' as const }];
    expect(calculatePrimaryDepotAvailability(one, [], '2026-12-26')[0].availableStockCartons).toBe(10);
    expect(calculatePrimaryDepotAvailability(one, [], '2026-12-27')).toEqual([]);
  });

  it('retains three-decimal Carton precision without floating-point arithmetic', () => {
    const one = [{ batchId: 'b', skuId: 's', quantityOnHandCartons: '1.005', sourceReservedCartons: '0.001', expiryDate: '2027-01-01', state: 'available' as const }];
    expect(calculatePrimaryDepotAvailability(one, [], '2026-12-26')[0].availableStockCartons).toBe(1.004);
  });

  it('rejects duplicate batches, invalid quantities and reservations against another SKU', () => {
    const duplicate = [batches[0], batches[0]];
    expect(() => calculatePrimaryDepotAvailability(duplicate, [], '2026-12-26')).toThrow('unique');
    const invalid = [{ ...batches[0], quantityOnHandCartons: '1.0001' }];
    expect(() => calculatePrimaryDepotAvailability(invalid, [], '2026-12-26')).toThrow('3 decimal places');
    expect(() => calculatePrimaryDepotAvailability([batches[0]], [
      { batchId: 'b1', skuId: 'other-sku', remainingCartons: 1, state: 'unapproved_demand' },
    ], '2026-12-26')).toThrow('same SKU');
  });

  it('rejects source reserved quantity above batch on-hand', () => {
    const invalid = [{ ...batches[0], sourceReservedCartons: '101' }];
    expect(() => calculatePrimaryDepotAvailability(invalid, [], '2026-12-26')).toThrow('above on-hand');
  });
  it('fails closed when Primary reservations exceed batch stock after source reservations', () => {
    expect(() => calculatePrimaryDepotAvailability([batches[0]], [
      { batchId: 'b1', skuId: 'sku1', remainingCartons: '80', state: 'unapproved_demand' },
      { batchId: 'b1', skuId: 'sku1', remainingCartons: '11', state: 'approved_undelivered' },
    ], '2026-12-26')).toThrow('exceed batch b1 stock');
  });

});

export type PrimaryDepotBatchState = 'available' | 'expired' | 'damaged' | 'blocked' | 'quality_hold';
export type PrimaryDepotReservationState = 'unapproved_demand' | 'approved_undelivered' | 'released' | 'dispatched' | 'cancelled';

export interface PrimaryDepotBatchInput {
  batchId: string;
  skuId: string;
  quantityOnHandCartons: string | number;
  sourceReservedCartons: string | number;
  expiryDate: string;
  state: PrimaryDepotBatchState;
}

export interface PrimaryDepotReservationInput {
  batchId: string;
  skuId: string;
  remainingCartons: string | number;
  state: PrimaryDepotReservationState;
}

export interface PrimaryDepotSkuAvailability {
  skuId: string;
  depotStockCartons: number;
  sourceReservedCartons: number;
  primaryUnapprovedDemandCartons: number;
  primaryApprovedUndeliveredCartons: number;
  primaryActiveReservedCartons: number;
  availableStockCartons: number;
}

/** Convert a Carton quantity to integer milli-Cartons (numeric(18,3) precision). */
function toMilliCartons(value: string | number, field: string): number {
  const text = String(value).trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,3})?$/.test(text)) {
    throw new Error(`${field} must be a non-negative quantity with at most 3 decimal places`);
  }
  const [whole, fraction = ''] = text.split('.');
  const milli = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
  if (!Number.isSafeInteger(milli)) throw new Error(`${field} exceeds the safe Carton quantity range`);
  return milli;
}

function addSafe(total: number, amount: number, field: string): number {
  const result = total + amount;
  if (!Number.isSafeInteger(result)) throw new Error(`${field} exceeds the safe Carton quantity range`);
  return result;
}

/**
 * Read-only projection of Depot availability. It does not reserve or mutate stock.
 * All inputs and outputs are Cartons. Expired, damaged, blocked and quality-hold
 * batches are excluded. Primary reservations are counted only once by lifecycle state.
 */
export function calculatePrimaryDepotAvailability(
  batches: PrimaryDepotBatchInput[],
  reservations: PrimaryDepotReservationInput[],
  asOfDate: string,
): PrimaryDepotSkuAvailability[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfDate) || Number.isNaN(Date.parse(`${asOfDate}T00:00:00Z`))) {
    throw new Error('asOfDate must be a valid YYYY-MM-DD date');
  }

  const batchById = new Map<string, PrimaryDepotBatchInput>();
  const totals = new Map<string, {
    depot: number; source: number; unapproved: number; approved: number;
  }>();

  for (const batch of batches) {
    if (!batch.batchId || !batch.skuId || batchById.has(batch.batchId)) {
      throw new Error('Depot batch IDs must be non-empty and unique');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(batch.expiryDate) || Number.isNaN(Date.parse(`${batch.expiryDate}T00:00:00Z`))) {
      throw new Error(`Batch ${batch.batchId} has an invalid expiry date`);
    }
    const onHand = toMilliCartons(batch.quantityOnHandCartons, 'quantityOnHandCartons');
    const sourceReserved = toMilliCartons(batch.sourceReservedCartons, 'sourceReservedCartons');
    if (sourceReserved > onHand) throw new Error(`Batch ${batch.batchId} has source reservations above on-hand stock`);
    batchById.set(batch.batchId, batch);
    if (batch.state !== 'available' || batch.expiryDate < asOfDate) continue;

    const current = totals.get(batch.skuId) ?? { depot: 0, source: 0, unapproved: 0, approved: 0 };
    current.depot = addSafe(current.depot, onHand, 'Depot stock');
    current.source = addSafe(current.source, sourceReserved, 'Source reserved stock');
    totals.set(batch.skuId, current);
  }

  const primaryReservedByBatch = new Map<string, number>();
  for (const reservation of reservations) {
    if (reservation.state !== 'unapproved_demand' && reservation.state !== 'approved_undelivered') continue;
    const batch = batchById.get(reservation.batchId);
    if (!batch || batch.skuId !== reservation.skuId) {
      throw new Error('Active Primary reservation must reference an existing batch for the same SKU');
    }
    if (batch.state !== 'available' || batch.expiryDate < asOfDate) continue;
    const qty = toMilliCartons(reservation.remainingCartons, 'remainingCartons');
    const batchReserved = addSafe(primaryReservedByBatch.get(reservation.batchId) ?? 0, qty, 'Primary batch reservations');
    const batchFreeAfterSource = toMilliCartons(batch.quantityOnHandCartons, 'quantityOnHandCartons') - toMilliCartons(batch.sourceReservedCartons, 'sourceReservedCartons');
    if (batchReserved > batchFreeAfterSource) {
      throw new Error(`Primary reservations exceed batch ${reservation.batchId} stock after source reservations`);
    }
    primaryReservedByBatch.set(reservation.batchId, batchReserved);
    const current = totals.get(reservation.skuId) ?? { depot: 0, source: 0, unapproved: 0, approved: 0 };
    if (reservation.state === 'unapproved_demand') {
      current.unapproved = addSafe(current.unapproved, qty, 'Unapproved Demand');
    } else {
      current.approved = addSafe(current.approved, qty, 'Approved Undelivered');
    }
    totals.set(reservation.skuId, current);
  }

  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([skuId, value]) => {
    const primaryReserved = addSafe(value.unapproved, value.approved, 'Primary active reservations');
    const deductions = addSafe(value.source, primaryReserved, 'Total reserved stock');
    const available = Math.max(0, value.depot - deductions);
    return {
      skuId,
      depotStockCartons: value.depot / 1000,
      sourceReservedCartons: value.source / 1000,
      primaryUnapprovedDemandCartons: value.unapproved / 1000,
      primaryApprovedUndeliveredCartons: value.approved / 1000,
      primaryActiveReservedCartons: primaryReserved / 1000,
      availableStockCartons: available / 1000,
    };
  });
}

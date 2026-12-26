export type PrimaryDepotReservationLifecycle =
  | 'unapproved_demand'
  | 'approved_undelivered'
  | 'partially_dispatched'
  | 'dispatched'
  | 'released';

export interface PrimaryDepotReservationSnapshot {
  status: PrimaryDepotReservationLifecycle;
  reservedMilliCartons: number;
  remainingMilliCartons: number;
}

export type PrimaryDepotReservationAction =
  | { type: 'approve' }
  | { type: 'release' }
  | { type: 'dispatch'; quantityMilliCartons: number };

export interface PrimaryDepotReservationTransition {
  before: PrimaryDepotReservationSnapshot;
  after: PrimaryDepotReservationSnapshot;
  action: PrimaryDepotReservationAction['type'];
  dispatchedMilliCartons: number;
  releasedMilliCartons: number;
}

function validQuantity(value: number, field: string, allowZero = false): number {
  if (!Number.isSafeInteger(value) || value < (allowZero ? 0 : 1)) {
    throw new Error(`${field} must be a ${allowZero ? 'non-negative' : 'positive'} integer milli-Carton quantity`);
  }
  return value;
}

function validateSnapshot(snapshot: PrimaryDepotReservationSnapshot): void {
  validQuantity(snapshot.reservedMilliCartons, 'reservedMilliCartons');
  validQuantity(snapshot.remainingMilliCartons, 'remainingMilliCartons', true);
  if (snapshot.remainingMilliCartons > snapshot.reservedMilliCartons) {
    throw new Error('remaining quantity cannot exceed the original reservation');
  }
  const terminal = snapshot.status === 'dispatched' || snapshot.status === 'released';
  if (terminal !== (snapshot.remainingMilliCartons === 0)) {
    throw new Error('terminal status and remaining quantity are inconsistent');
  }
}

/**
 * Pure lifecycle guard for UI/domain tests only. The database transaction remains
 * authoritative; this helper never persists a reservation or changes Depot stock.
 */
export function transitionPrimaryDepotReservation(
  current: PrimaryDepotReservationSnapshot,
  action: PrimaryDepotReservationAction,
): PrimaryDepotReservationTransition {
  validateSnapshot(current);
  const before = { ...current };

  if (action.type === 'approve') {
    if (current.status !== 'unapproved_demand') {
      throw new Error('only unapproved demand can be approved');
    }
    const after = { ...current, status: 'approved_undelivered' as const };
    return { before, after, action: action.type, dispatchedMilliCartons: 0, releasedMilliCartons: 0 };
  }

  if (action.type === 'release') {
    if (current.status !== 'unapproved_demand' && current.status !== 'approved_undelivered' && current.status !== 'partially_dispatched') {
      throw new Error('only an active reservation can be released');
    }
    const after = { ...current, status: 'released' as const, remainingMilliCartons: 0 };
    return {
      before, after, action: action.type,
      dispatchedMilliCartons: 0,
      releasedMilliCartons: current.remainingMilliCartons,
    };
  }

  if (current.status !== 'approved_undelivered' && current.status !== 'partially_dispatched') {
    throw new Error('dispatch requires an approved undelivered reservation');
  }
  const dispatchQty = validQuantity(action.quantityMilliCartons, 'dispatch quantity');
  if (dispatchQty > current.remainingMilliCartons) {
    throw new Error('dispatch quantity exceeds the remaining reservation');
  }
  const remaining = current.remainingMilliCartons - dispatchQty;
  const nextStatus: PrimaryDepotReservationLifecycle = remaining === 0
    ? 'dispatched'
    : 'partially_dispatched';
  const after = { ...current, status: nextStatus, remainingMilliCartons: remaining };
  return {
    before, after, action: action.type,
    dispatchedMilliCartons: dispatchQty,
    releasedMilliCartons: 0,
  };
}

import { describe, expect, it } from 'vitest';
import { transitionPrimaryDepotReservation } from './primaryDepotReservationLifecycle';

describe('Primary Depot reservation lifecycle', () => {
  const unapproved = {
    status: 'unapproved_demand' as const,
    reservedMilliCartons: 10_000,
    remainingMilliCartons: 10_000,
  };

  it('approval reclassifies the same reservation without changing quantity', () => {
    const result = transitionPrimaryDepotReservation(unapproved, { type: 'approve' });
    expect(result.after).toEqual({
      status: 'approved_undelivered',
      reservedMilliCartons: 10_000,
      remainingMilliCartons: 10_000,
    });
    expect(result.dispatchedMilliCartons).toBe(0);
  });

  it('partial dispatch reduces only the remaining reservation', () => {
    const approved = { ...unapproved, status: 'approved_undelivered' as const };
    const result = transitionPrimaryDepotReservation(approved, {
      type: 'dispatch', quantityMilliCartons: 3_250,
    });
    expect(result.after).toEqual({
      status: 'partially_dispatched',
      reservedMilliCartons: 10_000,
      remainingMilliCartons: 6_750,
    });
    expect(result.dispatchedMilliCartons).toBe(3_250);
  });

  it('full dispatch moves the reservation to a zero-remaining terminal state', () => {
    const approved = { ...unapproved, status: 'approved_undelivered' as const };
    const result = transitionPrimaryDepotReservation(approved, {
      type: 'dispatch', quantityMilliCartons: 10_000,
    });
    expect(result.after.status).toBe('dispatched');
    expect(result.after.remainingMilliCartons).toBe(0);
  });

  it('releases only the undispatched remainder', () => {
    const partial = {
      status: 'partially_dispatched' as const,
      reservedMilliCartons: 10_000,
      remainingMilliCartons: 6_750,
    };
    const result = transitionPrimaryDepotReservation(partial, { type: 'release' });
    expect(result.releasedMilliCartons).toBe(6_750);
    expect(result.after.status).toBe('released');
    expect(result.after.remainingMilliCartons).toBe(0);
  });

  it('rejects approval after approval and dispatch before approval', () => {
    const approved = { ...unapproved, status: 'approved_undelivered' as const };
    expect(() => transitionPrimaryDepotReservation(approved, { type: 'approve' })).toThrow('only unapproved');
    expect(() => transitionPrimaryDepotReservation(unapproved, {
      type: 'dispatch', quantityMilliCartons: 1,
    })).toThrow('dispatch requires');
  });

  it('rejects over-dispatch, zero dispatch and inconsistent terminal records', () => {
    const approved = { ...unapproved, status: 'approved_undelivered' as const };
    expect(() => transitionPrimaryDepotReservation(approved, {
      type: 'dispatch', quantityMilliCartons: 10_001,
    })).toThrow('exceeds the remaining');
    expect(() => transitionPrimaryDepotReservation(approved, {
      type: 'dispatch', quantityMilliCartons: 0,
    })).toThrow('positive integer');
    expect(() => transitionPrimaryDepotReservation({
      status: 'dispatched', reservedMilliCartons: 10_000, remainingMilliCartons: 1,
    }, { type: 'release' })).toThrow('terminal status');
  });

  it('does not permit a second release or dispatch after terminal completion', () => {
    const released = {
      status: 'released' as const,
      reservedMilliCartons: 10_000,
      remainingMilliCartons: 0,
    };
    expect(() => transitionPrimaryDepotReservation(released, { type: 'release' })).toThrow('active reservation');
    expect(() => transitionPrimaryDepotReservation(released, {
      type: 'dispatch', quantityMilliCartons: 1,
    })).toThrow('dispatch requires');
  });
});

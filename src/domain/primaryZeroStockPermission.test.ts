import { describe, expect, it } from 'vitest';
import {
  evaluatePrimaryDoCancellation,
  evaluateZeroStockOrderPermission,
  type ZeroStockPermission,
} from './primaryZeroStockPermission';

const permission: ZeroStockPermission = {
  id: 'permission-1',
  regionId: 'region-jashore',
  skuId: 'sku-energy',
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  maximumQuantity: 500,
  active: true,
};

describe('Region + SKU cumulative zero-stock permission', () => {
  it('allows an order within the date window and reports the cumulative balance', () => {
    const result = evaluateZeroStockOrderPermission({
      permission, regionId: permission.regionId, skuId: permission.skuId,
      orderDate: '2026-12-27', requestedQuantity: 300,
      usageEvents: [{ kind: 'order_consumed', quantity: 100 }],
    });
    expect(result.allowed).toBe(true);
    expect(result.usedQuantity).toBe(100);
    expect(result.remainingQuantity).toBe(400);
    expect(result.remainingAfterRequest).toBe(100);
  });

  it('blocks an order that would exceed the cumulative cap', () => {
    const result = evaluateZeroStockOrderPermission({
      permission, regionId: permission.regionId, skuId: permission.skuId,
      orderDate: '2026-12-27', requestedQuantity: 250,
      usageEvents: [{ kind: 'order_consumed', quantity: 300 }],
    });
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('cumulative_maximum_exceeded');
    expect(result.remainingQuantity).toBe(200);
  });

  it('credits a full or partial pre-dispatch cancellation back to the allowance', () => {
    const result = evaluateZeroStockOrderPermission({
      permission, regionId: permission.regionId, skuId: permission.skuId,
      orderDate: '2026-12-27', requestedQuantity: 300,
      usageEvents: [
        { kind: 'order_consumed', quantity: 300 },
        { kind: 'pre_dispatch_cancellation_released', quantity: 100 },
      ],
    });
    expect(result.allowed).toBe(true);
    expect(result.usedQuantity).toBe(200);
    expect(result.remainingAfterRequest).toBe(0);
  });

  it('keeps the permission region-specific and date-limited', () => {
    const base = { permission, skuId: permission.skuId, orderDate: '2026-12-27', requestedQuantity: 1, usageEvents: [] };
    expect(evaluateZeroStockOrderPermission({ ...base, regionId: 'region-east' }).reason).toBe('region_mismatch');
    expect(evaluateZeroStockOrderPermission({ ...base, regionId: permission.regionId, orderDate: '2027-01-01' }).reason).toBe('permission_outside_date_window');
  });

  it('rejects invalid quantity precision and malformed usage ledgers', () => {
    const invalidQuantity = evaluateZeroStockOrderPermission({
      permission, regionId: permission.regionId, skuId: permission.skuId,
      orderDate: '2026-12-27', requestedQuantity: 0.0001, usageEvents: [],
    });
    expect(invalidQuantity.reason).toBe('requested_quantity_invalid');

    const invalidLedger = evaluateZeroStockOrderPermission({
      permission, regionId: permission.regionId, skuId: permission.skuId,
      orderDate: '2026-12-27', requestedQuantity: 1,
      usageEvents: [{ kind: 'pre_dispatch_cancellation_released', quantity: 1 }],
    });
    expect(invalidLedger.reason).toBe('permission_usage_ledger_invalid');
  });
});

describe('DO-holder cancellation policy', () => {
  const base = {
    status: 'pending_stock_fulfillment' as const,
    actorUserId: 'user-holder',
    currentDoHolderUserId: 'user-holder',
    cancellationReason: 'Distributor requested correction',
    cancellationQuantity: 100,
    remainingUndispatchedQuantity: 300,
    permissionConsumedQuantityRemaining: 300,
  };

  it('allows the current DO holder to cancel all or part with a reason', () => {
    const result = evaluatePrimaryDoCancellation(base);
    expect(result.allowed).toBe(true);
    expect(result.permissionQuantityToRelease).toBe(100);
  });

  it('does not allow a different user to cancel the DO', () => {
    expect(evaluatePrimaryDoCancellation({ ...base, actorUserId: 'another-user' }).reason)
      .toBe('actor_is_not_current_do_holder');
  });

  it('requires a reason and rejects quantities above the undispatched balance', () => {
    expect(evaluatePrimaryDoCancellation({ ...base, cancellationReason: '  ' }).reason)
      .toBe('cancellation_reason_required');
    expect(evaluatePrimaryDoCancellation({ ...base, cancellationQuantity: 301 }).reason)
      .toBe('cancellation_quantity_invalid');
  });

  it('releases no zero-stock allowance for a normal-stock line', () => {
    const result = evaluatePrimaryDoCancellation({ ...base, permissionConsumedQuantityRemaining: 0 });
    expect(result.allowed).toBe(true);
    expect(result.permissionQuantityToRelease).toBe(0);
  });

  it('blocks direct cancellation after dispatch', () => {
    expect(evaluatePrimaryDoCancellation({ ...base, status: 'dispatched' }).reason)
      .toBe('dispatched_do_requires_finance_return_workflow');
  });
});

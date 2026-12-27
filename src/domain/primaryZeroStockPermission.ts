export type ZeroStockPermission = {
  id: string;
  regionId: string;
  skuId: string;
  startDate: string;
  endDate: string;
  maximumQuantity: number;
  active: boolean;
};

export type ZeroStockUsageEvent = {
  kind: 'order_consumed' | 'pre_dispatch_cancellation_released';
  quantity: number;
};

export type ZeroStockPermissionDecision = {
  allowed: boolean;
  reason: string | null;
  usedQuantity: number;
  remainingQuantity: number;
  remainingAfterRequest: number | null;
};

const SCALE = 1000;
const EPSILON = 1e-8;

function toMilliQuantity(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const scaled = value * SCALE;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > EPSILON || !Number.isSafeInteger(rounded)) return null;
  return rounded;
}

function fromMilliQuantity(value: number): number {
  return value / SCALE;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function getNetUsage(events: ZeroStockUsageEvent[]): { valid: boolean; usedMilli: number } {
  let consumedMilli = 0;
  let releasedMilli = 0;
  for (const event of events) {
    const quantity = toMilliQuantity(event.quantity);
    if (quantity === null) return { valid: false, usedMilli: 0 };
    if (event.kind === 'order_consumed') consumedMilli += quantity;
    else releasedMilli += quantity;
    if (!Number.isSafeInteger(consumedMilli) || !Number.isSafeInteger(releasedMilli)) return { valid: false, usedMilli: 0 };
  }
  if (releasedMilli > consumedMilli) return { valid: false, usedMilli: 0 };
  return { valid: true, usedMilli: consumedMilli - releasedMilli };
}

/**
 * Client/domain preview only. The authoritative implementation must lock the
 * permission row and append usage events in one server-side transaction.
 */
export function evaluateZeroStockOrderPermission(input: {
  permission: ZeroStockPermission;
  regionId: string;
  skuId: string;
  orderDate: string;
  requestedQuantity: number;
  usageEvents: ZeroStockUsageEvent[];
}): ZeroStockPermissionDecision {
  const deny = (reason: string, usedMilli = 0, remainingMilli = 0): ZeroStockPermissionDecision => ({
    allowed: false,
    reason,
    usedQuantity: fromMilliQuantity(usedMilli),
    remainingQuantity: fromMilliQuantity(remainingMilli),
    remainingAfterRequest: null,
  });

  const { permission } = input;
  if (!permission.active) return deny('permission_inactive');
  if (!permission.id || !permission.regionId || !permission.skuId) return deny('permission_identity_missing');
  if (input.regionId !== permission.regionId) return deny('region_mismatch');
  if (input.skuId !== permission.skuId) return deny('sku_mismatch');
  if (!isIsoDate(permission.startDate) || !isIsoDate(permission.endDate) || permission.startDate > permission.endDate) {
    return deny('permission_date_range_invalid');
  }
  if (!isIsoDate(input.orderDate)) return deny('order_date_invalid');
  if (input.orderDate < permission.startDate || input.orderDate > permission.endDate) return deny('permission_outside_date_window');

  const maximumMilli = toMilliQuantity(permission.maximumQuantity);
  if (maximumMilli === null) return deny('maximum_quantity_invalid');

  const requestedMilli = toMilliQuantity(input.requestedQuantity);
  if (requestedMilli === null) return deny('requested_quantity_invalid');

  const usage = getNetUsage(input.usageEvents);
  if (!usage.valid || usage.usedMilli > maximumMilli) return deny('permission_usage_ledger_invalid');

  const remainingMilli = maximumMilli - usage.usedMilli;
  if (requestedMilli > remainingMilli) {
    return deny('cumulative_maximum_exceeded', usage.usedMilli, remainingMilli);
  }

  return {
    allowed: true,
    reason: null,
    usedQuantity: fromMilliQuantity(usage.usedMilli),
    remainingQuantity: fromMilliQuantity(remainingMilli),
    remainingAfterRequest: fromMilliQuantity(remainingMilli - requestedMilli),
  };
}

export type PrimaryDoStatus =
  | 'draft'
  | 'submitted'
  | 'pending_approval'
  | 'approved'
  | 'pending_stock_fulfillment'
  | 'stock_reserved'
  | 'dispatched'
  | 'cancelled'
  | 'rejected';

export type PrimaryDoCancellationDecision = {
  allowed: boolean;
  reason: string | null;
  permissionQuantityToRelease: number;
};

/**
 * Cancellation authority follows the current DO holder, not a role label.
 * Dispatched DOs must use the separately approved Finance return workflow.
 */
export function evaluatePrimaryDoCancellation(input: {
  status: PrimaryDoStatus;
  actorUserId: string;
  currentDoHolderUserId: string;
  cancellationReason: string;
  cancellationQuantity: number;
  remainingUndispatchedQuantity: number;
  permissionConsumedQuantityRemaining: number;
}): PrimaryDoCancellationDecision {
  const deny = (reason: string): PrimaryDoCancellationDecision => ({
    allowed: false,
    reason,
    permissionQuantityToRelease: 0,
  });

  if (!input.actorUserId || !input.currentDoHolderUserId) return deny('do_holder_identity_missing');
  if (input.actorUserId !== input.currentDoHolderUserId) return deny('actor_is_not_current_do_holder');
  if (!input.cancellationReason.trim()) return deny('cancellation_reason_required');
  if (input.status === 'dispatched') return deny('dispatched_do_requires_finance_return_workflow');
  if (!['draft', 'submitted', 'pending_approval', 'approved', 'pending_stock_fulfillment', 'stock_reserved'].includes(input.status)) {
    return deny('order_status_cannot_be_cancelled');
  }

  const cancelMilli = toMilliQuantity(input.cancellationQuantity);
  const remainingMilli = toMilliQuantity(input.remainingUndispatchedQuantity);
  const permissionRemainingMilli = input.permissionConsumedQuantityRemaining === 0
    ? 0
    : toMilliQuantity(input.permissionConsumedQuantityRemaining);
  if (cancelMilli === null || remainingMilli === null || permissionRemainingMilli === null || cancelMilli > remainingMilli) {
    return deny('cancellation_quantity_invalid');
  }

  return {
    allowed: true,
    reason: null,
    permissionQuantityToRelease: fromMilliQuantity(Math.min(cancelMilli, permissionRemainingMilli)),
  };
}

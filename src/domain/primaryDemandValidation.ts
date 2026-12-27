import type { PrimaryDemandSku } from '../PrimaryDemandEntry';

export type PrimaryDemandValidationResult =
  | { valid: true; totalAmount: number }
  | { valid: false; reason: string };

const hasAtMostThreeDecimals = (value: number) =>
  Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-7;

/**
 * Client-side preflight only. The trusted submit RPC must independently
 * recalculate DP, stock and available balance from authoritative records.
 * This function never disables or locks quantity inputs.
 */
export function validatePrimaryDemandDraft(
  quantities: Record<string, number>,
  skus: PrimaryDemandSku[],
  availableBalance: number | null,
): PrimaryDemandValidationResult {
  const entries = Object.entries(quantities);
  if (entries.length === 0) return { valid: false, reason: 'quantity_required' };

  const skuById = new Map(skus.map((sku) => [sku.id, sku]));
  let totalAmount = 0;

  for (const [skuId, quantity] of entries) {
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { valid: false, reason: 'quantity_must_be_positive' };
    }
    if (!hasAtMostThreeDecimals(quantity)) {
      return { valid: false, reason: 'quantity_precision_exceeded' };
    }

    const sku = skuById.get(skuId);
    if (!sku || sku.dpRate === null || !Number.isFinite(sku.dpRate) || sku.dpRate < 0) {
      return { valid: false, reason: 'sku_or_dp_rate_unverified' };
    }
    if (sku.availableStock === null || !Number.isFinite(sku.availableStock) || sku.availableStock < 0) {
      return { valid: false, reason: 'stock_unverified' };
    }
    if (quantity > sku.availableStock) {
      return { valid: false, reason: 'quantity_exceeds_available_stock' };
    }

    totalAmount += quantity * sku.dpRate;
  }

  if (availableBalance === null || !Number.isFinite(availableBalance) || availableBalance < 0) {
    return { valid: false, reason: 'available_balance_unverified' };
  }
  if (totalAmount > availableBalance + 0.000001) {
    return { valid: false, reason: 'amount_exceeds_available_balance' };
  }

  return { valid: true, totalAmount: Math.round(totalAmount * 100) / 100 };
}

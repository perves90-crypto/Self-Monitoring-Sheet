export type PrimaryVatPriceTreatment = 'exclusive' | 'inclusive';

export interface PrimaryVatCalculation {
  /** Original line amount in paisa, using the snapshotted SKU DP Rate. */
  baseAmountCents: number;
  /** Amount before VAT. For inclusive pricing, VAT is extracted from baseAmountCents. */
  taxableAmountCents: number;
  vatAmountCents: number;
  /** Amount payable for this line after VAT. */
  totalAmountCents: number;
  vatApplicable: boolean;
  vatRateBasisPoints: number;
  priceTreatment: PrimaryVatPriceTreatment | 'not_applicable';
}

function validNonNegativeSafeInteger(value: number, field: string): bigint {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative safe integer`);
  }
  return BigInt(value);
}

/** Round a positive rational amount to the nearest paisa, half up. */
function divideHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error('VAT denominator must be positive');
  return (numerator + denominator / 2n) / denominator;
}

/**
 * Calculate optional VAT from an already quantity-extended DP Rate line amount.
 * The tax treatment must be explicit when VAT applies; no rate or treatment is inferred.
 */
export function calculatePrimaryVat(input: {
  baseAmountCents: number;
  vatApplicable: boolean;
  vatRateBasisPoints: number;
  priceTreatment?: PrimaryVatPriceTreatment;
}): PrimaryVatCalculation {
  const base = validNonNegativeSafeInteger(input.baseAmountCents, 'baseAmountCents');
  const rate = validNonNegativeSafeInteger(input.vatRateBasisPoints, 'vatRateBasisPoints');

  if (!input.vatApplicable) {
    return {
      baseAmountCents: Number(base),
      taxableAmountCents: Number(base),
      vatAmountCents: 0,
      totalAmountCents: Number(base),
      vatApplicable: false,
      vatRateBasisPoints: 0,
      priceTreatment: 'not_applicable',
    };
  }

  if (rate <= 0n) throw new Error('An applicable VAT rule must have a positive rate');
  if (rate > 100_000n) throw new Error('VAT rate exceeds the supported maximum');
  if (input.priceTreatment !== 'inclusive' && input.priceTreatment !== 'exclusive') {
    throw new Error('Explicit VAT price treatment is required when VAT applies');
  }

  const denominator = 10_000n;
  let taxable: bigint;
  let vat: bigint;
  let total: bigint;

  if (input.priceTreatment === 'exclusive') {
    taxable = base;
    vat = divideHalfUp(base * rate, denominator);
    total = base + vat;
  } else {
    total = base;
    vat = divideHalfUp(base * rate, denominator + rate);
    taxable = base - vat;
  }

  for (const [field, value] of [['taxableAmountCents', taxable], ['vatAmountCents', vat], ['totalAmountCents', total]] as const) {
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`${field} exceeds safe monetary range`);
  }

  return {
    baseAmountCents: Number(base),
    taxableAmountCents: Number(taxable),
    vatAmountCents: Number(vat),
    totalAmountCents: Number(total),
    vatApplicable: true,
    vatRateBasisPoints: Number(rate),
    priceTreatment: input.priceTreatment,
  };
}

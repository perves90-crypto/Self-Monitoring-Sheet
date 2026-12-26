export type PrimaryLedgerEntryType =
  | 'invoice_debit'
  | 'cleared_collection_credit'
  | 'approved_adjustment_debit'
  | 'approved_adjustment_credit'
  | 'opening_balance_debit'
  | 'opening_balance_credit';

export interface PrimaryStatementLedgerEntry {
  entryId: string;
  postingKey: string;
  sourceId: string;
  type: PrimaryLedgerEntryType;
  debitPaisa: number;
  creditPaisa: number;
  effectiveAt: string;
  posted: boolean;
}

export interface PrimaryStatementInput {
  openingBalancePaisa: number;
  entries: PrimaryStatementLedgerEntry[];
  expectedClosingBalancePaisa?: number;
}

export interface PrimaryStatementResult {
  status: 'reconciled' | 'mismatch' | 'invalid';
  openingBalancePaisa: number;
  invoiceDebitsPaisa: number;
  clearedCollectionCreditsPaisa: number;
  adjustmentDebitsPaisa: number;
  adjustmentCreditsPaisa: number;
  totalDebitsPaisa: number;
  totalCreditsPaisa: number;
  closingBalancePaisa: number;
  includedEntryCount: number;
  excludedUnpostedCount: number;
  errors: string[];
}

const ENTRY_TYPES: PrimaryLedgerEntryType[] = [
  'invoice_debit',
  'cleared_collection_credit',
  'approved_adjustment_debit',
  'approved_adjustment_credit',
  'opening_balance_debit',
  'opening_balance_credit',
];

function isPaisa(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/** Read-only statement projection. It never posts or mutates ledger entries. */
export function reconcilePrimaryStatement(input: PrimaryStatementInput): PrimaryStatementResult {
  const errors: string[] = [];
  const totals = {
    invoiceDebitsPaisa: 0,
    clearedCollectionCreditsPaisa: 0,
    adjustmentDebitsPaisa: 0,
    adjustmentCreditsPaisa: 0,
  };
  let totalDebitsPaisa = 0;
  let totalCreditsPaisa = 0;
  let includedEntryCount = 0;
  let excludedUnpostedCount = 0;
  const ids = new Set<string>();
  const postingKeys = new Set<string>();

  if (!Number.isSafeInteger(input.openingBalancePaisa)) {
    errors.push('Opening balance must be a safe integer number of paisa; it may be negative or positive.');
  }

  for (const [index, entry] of input.entries.entries()) {
    const label = \`Entry \${index + 1}\`;
    if (!entry.entryId.trim() || ids.has(entry.entryId)) errors.push(\`\${label}: missing or duplicate entry ID.\`);
    ids.add(entry.entryId);
    if (!entry.postingKey.trim() || postingKeys.has(entry.postingKey)) errors.push(\`\${label}: missing or duplicate posting key.\`);
    postingKeys.add(entry.postingKey);
    if (!entry.sourceId.trim()) errors.push(\`\${label}: source ID is required.\`);
    if (!ENTRY_TYPES.includes(entry.type)) errors.push(\`\${label}: unsupported ledger entry type.\`);
    if (!Number.isFinite(Date.parse(entry.effectiveAt))) errors.push(\`\${label}: invalid effective timestamp.\`);
    if (!isPaisa(entry.debitPaisa) || !isPaisa(entry.creditPaisa)) {
      errors.push(\`\${label}: debit and credit must be non-negative safe integer paisa.\`);
      continue;
    }
    if ((entry.debitPaisa > 0) === (entry.creditPaisa > 0)) {
      errors.push(\`\${label}: exactly one of debit or credit must be greater than zero.\`);
      continue;
    }
    const debitType = entry.type === 'invoice_debit'
      || entry.type === 'approved_adjustment_debit'
      || entry.type === 'opening_balance_debit';
    const creditType = entry.type === 'cleared_collection_credit'
      || entry.type === 'approved_adjustment_credit'
      || entry.type === 'opening_balance_credit';
    if ((debitType && entry.debitPaisa === 0) || (creditType && entry.creditPaisa === 0)) {
      errors.push(\`\${label}: amount direction does not match its ledger entry type.\`);
      continue;
    }
    if (!entry.posted) {
      excludedUnpostedCount += 1;
      continue;
    }

    includedEntryCount += 1;
    totalDebitsPaisa += entry.debitPaisa;
    totalCreditsPaisa += entry.creditPaisa;
    if (entry.type === 'invoice_debit') totals.invoiceDebitsPaisa += entry.debitPaisa;
    if (entry.type === 'cleared_collection_credit') totals.clearedCollectionCreditsPaisa += entry.creditPaisa;
    if (entry.type === 'approved_adjustment_debit') totals.adjustmentDebitsPaisa += entry.debitPaisa;
    if (entry.type === 'approved_adjustment_credit') totals.adjustmentCreditsPaisa += entry.creditPaisa;
    if (entry.type === 'opening_balance_debit' || entry.type === 'opening_balance_credit') {
      errors.push(\`\${label}: opening balance belongs in the statement opening balance, not as an in-period movement.\`);
    }
  }

  const closingBalancePaisa = input.openingBalancePaisa + totalDebitsPaisa - totalCreditsPaisa;
  if (!Number.isSafeInteger(totalDebitsPaisa) || !Number.isSafeInteger(totalCreditsPaisa)
    || !Number.isSafeInteger(closingBalancePaisa)) {
    errors.push('Statement arithmetic exceeds safe integer paisa precision.');
  }
  if (input.expectedClosingBalancePaisa !== undefined
    && (!Number.isSafeInteger(input.expectedClosingBalancePaisa)
      || input.expectedClosingBalancePaisa !== closingBalancePaisa)) {
    errors.push('Calculated closing balance does not match the expected reconciliation balance.');
  }

  const invalid = errors.length > 0;
  const mismatch = !invalid && input.expectedClosingBalancePaisa !== undefined
    && input.expectedClosingBalancePaisa !== closingBalancePaisa;
  return {
    status: invalid ? 'invalid' : mismatch ? 'mismatch' : 'reconciled',
    openingBalancePaisa: input.openingBalancePaisa,
    ...totals,
    totalDebitsPaisa,
    totalCreditsPaisa,
    closingBalancePaisa,
    includedEntryCount,
    excludedUnpostedCount,
    errors,
  };
}

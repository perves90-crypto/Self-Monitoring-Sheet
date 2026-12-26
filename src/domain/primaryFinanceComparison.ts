export interface PrimaryFinanceComparisonRow {
  distributorId: string;
  dbCode: string;
  companyId: string;
  concernId: string;
  creditLimit: string | null;
  advanceBalance: string;
  unusedCreditBalance: string;
  usedCredit: string;
  /** Verified, unallocated payments not already included in Advance Balance. */
  verifiedUnallocatedOnlinePayments: string;
}

export interface PrimaryFinanceComparisonBatch {
  batchId: string;
  sourceReference: string;
  sourceSha256: string;
  effectiveDate: string;
  rows: PrimaryFinanceComparisonRow[];
}

export type PrimaryFinanceRowStatus =
  | 'matched'
  | 'mismatch'
  | 'missing_candidate'
  | 'extra_candidate'
  | 'invalid';

export interface PrimaryFinanceFieldDifference {
  field: 'dbCode' | 'companyId' | 'concernId' | 'creditLimit'
    | 'advanceBalance' | 'unusedCreditBalance' | 'usedCredit'
    | 'verifiedUnallocatedOnlinePayments' | 'availableCapacity';
  sourceValue: string | null;
  candidateValue: string | null;
}

export interface PrimaryFinanceComparisonRowResult {
  distributorId: string;
  sourceDbCode: string | null;
  candidateDbCode: string | null;
  status: PrimaryFinanceRowStatus;
  sourceAvailableCapacity: string | null;
  candidateAvailableCapacity: string | null;
  differences: PrimaryFinanceFieldDifference[];
  errors: string[];
}

export interface PrimaryFinanceComparisonResult {
  status: 'reconciled' | 'mismatch' | 'invalid';
  sourceBatchId: string;
  candidateBatchId: string;
  sourceRowCount: number;
  candidateRowCount: number;
  matchedCount: number;
  mismatchCount: number;
  missingCandidateCount: number;
  extraCandidateCount: number;
  invalidCount: number;
  sourceTotals: {
    advanceBalance: string;
    unusedCreditBalance: string;
    usedCredit: string;
    verifiedUnallocatedOnlinePayments: string;
    availableCapacity: string;
  };
  candidateTotals: {
    advanceBalance: string;
    unusedCreditBalance: string;
    usedCredit: string;
    verifiedUnallocatedOnlinePayments: string;
    availableCapacity: string;
  };
  rows: PrimaryFinanceComparisonRowResult[];
  errors: string[];
  writesPerformed: false;
  accountsMayActivate: false;
}

const MONEY = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
const SHA256 = /^[a-fA-F0-9]{64}$/;

function parseMoney(value: string): bigint | null {
  if (!MONEY.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

function formatMoney(value: bigint): string {
  return `${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

type MoneyField = 'advanceBalance' | 'unusedCreditBalance' | 'usedCredit' | 'verifiedUnallocatedOnlinePayments';

function availableCapacity(row: PrimaryFinanceComparisonRow): bigint | null {
  const advance = parseMoney(row.advanceBalance);
  const unused = parseMoney(row.unusedCreditBalance);
  const used = parseMoney(row.usedCredit);
  const online = parseMoney(row.verifiedUnallocatedOnlinePayments);
  const limit = row.creditLimit === null ? null : parseMoney(row.creditLimit);
  if (advance === null || unused === null || used === null || online === null
    || (row.creditLimit !== null && limit === null)) return null;
  if (row.creditLimit === null) {
    if (used !== 0n) return null;
    return advance + unused + online;
  }
  // Narrow the parsed value explicitly: TypeScript cannot infer that a
  // non-null source string necessarily produced a non-null parsed amount.
  if (limit === null) return null;
  const remaining = limit > used ? limit - used : 0n;
  return advance + (unused < remaining ? unused : remaining);
}

function identity(row: PrimaryFinanceComparisonRow): string {
  return `${row.companyId.trim()}|${row.concernId.trim()}|${row.distributorId.trim()}`;
}

/**
 * Pure read-only comparison of an authoritative Finance source batch against a
 * staged candidate batch. It does not validate live identity, authenticate a
 * reviewer, import data, activate accounts or authorize orders.
 */
export function comparePrimaryFinanceBatches(
  source: PrimaryFinanceComparisonBatch,
  candidate: PrimaryFinanceComparisonBatch,
): PrimaryFinanceComparisonResult {
  const errors: string[] = [];
  const validateBatch = (batch: PrimaryFinanceComparisonBatch, label: string) => {
    if (!batch.batchId.trim()) errors.push(`${label}: batch ID is required.`);
    if (!batch.sourceReference.trim()) errors.push(`${label}: source reference is required.`);
    if (!SHA256.test(batch.sourceSha256)) errors.push(`${label}: valid SHA-256 hash is required.`);
    if (!validDate(batch.effectiveDate)) errors.push(`${label}: effective date is invalid.`);
    if (batch.rows.length === 0) errors.push(`${label}: batch must contain at least one Distributor row.`);
  };
  validateBatch(source, 'Source');
  validateBatch(candidate, 'Candidate');

  if (source.effectiveDate !== candidate.effectiveDate) {
    errors.push('Source and candidate effective dates do not match.');
  }

  const indexRows = (batch: PrimaryFinanceComparisonBatch, label: string) => {
    const map = new Map<string, PrimaryFinanceComparisonRow>();
    for (const [i, row] of batch.rows.entries()) {
      const key = identity(row);
      if (!row.distributorId.trim() || !row.companyId.trim() || !row.concernId.trim()) {
        errors.push(`${label} row ${i + 1}: Distributor, Company and Concern IDs are required.`);
        continue;
      }
      if (map.has(key)) errors.push(`${label} row ${i + 1}: duplicate tenant/Distributor identity.`);
      else map.set(key, row);
      if (!row.dbCode.trim()) errors.push(`${label} row ${i + 1}: DB Code is required.`);
      for (const field of ['advanceBalance', 'unusedCreditBalance', 'usedCredit', 'verifiedUnallocatedOnlinePayments'] as const) {
        if (parseMoney(row[field]) === null) errors.push(`${label} row ${i + 1}: ${field} is not a valid non-negative BDT amount.`);
      }
      if (row.creditLimit !== null && parseMoney(row.creditLimit) === null) {
        errors.push(`${label} row ${i + 1}: Credit Limit must be NULL or a valid non-negative BDT amount.`);
      }
      if (row.creditLimit === null && row.usedCredit !== '0' && row.usedCredit !== '0.0' && row.usedCredit !== '0.00') {
        errors.push(`${label} row ${i + 1}: Used Credit must be zero for a no-limit account under the current approved calculation.`);
      }
    }
    return map;
  };

  const sourceMap = indexRows(source, 'Source');
  const candidateMap = indexRows(candidate, 'Candidate');
  const allKeys = new Set([...sourceMap.keys(), ...candidateMap.keys()]);
  const rows: PrimaryFinanceComparisonRowResult[] = [];

  const totals = () => ({
    advanceBalance: 0n,
    unusedCreditBalance: 0n,
    usedCredit: 0n,
    verifiedUnallocatedOnlinePayments: 0n,
    availableCapacity: 0n,
  });
  const sourceTotals = totals();
  const candidateTotals = totals();
  const accumulate = (target: ReturnType<typeof totals>, row: PrimaryFinanceComparisonRow) => {
    for (const field of ['advanceBalance', 'unusedCreditBalance', 'usedCredit', 'verifiedUnallocatedOnlinePayments'] as const) {
      target[field] += parseMoney(row[field]) ?? 0n;
    }
    target.availableCapacity += availableCapacity(row) ?? 0n;
  };
  for (const row of sourceMap.values()) accumulate(sourceTotals, row);
  for (const row of candidateMap.values()) accumulate(candidateTotals, row);

  for (const key of [...allKeys].sort()) {
    const s = sourceMap.get(key);
    const c = candidateMap.get(key);
    if (!s) {
      rows.push({
        distributorId: c!.distributorId, sourceDbCode: null, candidateDbCode: c!.dbCode,
        status: 'extra_candidate', sourceAvailableCapacity: null,
        candidateAvailableCapacity: availableCapacity(c!) === null ? null : formatMoney(availableCapacity(c!)!),
        differences: [], errors: [],
      });
      continue;
    }
    if (!c) {
      rows.push({
        distributorId: s.distributorId, sourceDbCode: s.dbCode, candidateDbCode: null,
        status: 'missing_candidate',
        sourceAvailableCapacity: availableCapacity(s) === null ? null : formatMoney(availableCapacity(s)!),
        candidateAvailableCapacity: null, differences: [], errors: [],
      });
      continue;
    }

    const differences: PrimaryFinanceFieldDifference[] = [];
    const compareText = (field: 'dbCode' | 'companyId' | 'concernId', sv: string, cv: string) => {
      if (sv !== cv) differences.push({ field, sourceValue: sv, candidateValue: cv });
    };
    compareText('dbCode', s.dbCode, c.dbCode);
    compareText('companyId', s.companyId, c.companyId);
    compareText('concernId', s.concernId, c.concernId);
    if (s.creditLimit !== c.creditLimit) differences.push({ field: 'creditLimit', sourceValue: s.creditLimit, candidateValue: c.creditLimit });
    for (const field of ['advanceBalance', 'unusedCreditBalance', 'usedCredit', 'verifiedUnallocatedOnlinePayments'] as const) {
      const sv = parseMoney(s[field]);
      const cv = parseMoney(c[field]);
      if (sv !== null && cv !== null && sv !== cv) {
        differences.push({ field, sourceValue: formatMoney(sv), candidateValue: formatMoney(cv) });
      }
    }
    const sourceCapacity = availableCapacity(s);
    const candidateCapacity = availableCapacity(c);
    if (sourceCapacity !== null && candidateCapacity !== null && sourceCapacity !== candidateCapacity) {
      differences.push({
        field: 'availableCapacity',
        sourceValue: formatMoney(sourceCapacity),
        candidateValue: formatMoney(candidateCapacity),
      });
    }
    const rowErrors: string[] = [];
    const rowInvalid = [s, c].some((r) =>
      availableCapacity(r) === null
      || ['advanceBalance', 'unusedCreditBalance', 'usedCredit', 'verifiedUnallocatedOnlinePayments'].some((f) => parseMoney(r[f as MoneyField]) === null)
      || (r.creditLimit !== null && parseMoney(r.creditLimit) === null));
    if (rowInvalid) rowErrors.push('One or more monetary fields are invalid; capacity cannot be reconciled.');
    rows.push({
      distributorId: s.distributorId,
      sourceDbCode: s.dbCode,
      candidateDbCode: c.dbCode,
      status: rowInvalid ? 'invalid' : differences.length ? 'mismatch' : 'matched',
      sourceAvailableCapacity: sourceCapacity === null ? null : formatMoney(sourceCapacity),
      candidateAvailableCapacity: candidateCapacity === null ? null : formatMoney(candidateCapacity),
      differences,
      errors: rowErrors,
    });
  }

  const matchedCount = rows.filter((r) => r.status === 'matched').length;
  const mismatchCount = rows.filter((r) => r.status === 'mismatch').length;
  const missingCandidateCount = rows.filter((r) => r.status === 'missing_candidate').length;
  const extraCandidateCount = rows.filter((r) => r.status === 'extra_candidate').length;
  const invalidCount = rows.filter((r) => r.status === 'invalid').length;
  const duplicateOrSchemaErrors = errors.length > 0;
  const status = duplicateOrSchemaErrors || invalidCount
    ? 'invalid'
    : mismatchCount || missingCandidateCount || extraCandidateCount
      ? 'mismatch'
      : 'reconciled';

  return {
    status,
    sourceBatchId: source.batchId,
    candidateBatchId: candidate.batchId,
    sourceRowCount: source.rows.length,
    candidateRowCount: candidate.rows.length,
    matchedCount,
    mismatchCount,
    missingCandidateCount,
    extraCandidateCount,
    invalidCount,
    sourceTotals: Object.fromEntries(Object.entries(sourceTotals).map(([k, v]) => [k, formatMoney(v)])) as Record<keyof typeof sourceTotals, string>,
    candidateTotals: Object.fromEntries(Object.entries(candidateTotals).map(([k, v]) => [k, formatMoney(v)])) as Record<keyof typeof candidateTotals, string>,
    rows,
    errors,
    writesPerformed: false,
    accountsMayActivate: false,
  };
}

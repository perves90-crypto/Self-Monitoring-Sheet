import type {
  PrimaryFinanceComparisonResult,
  PrimaryFinanceFieldDifference,
} from './primaryFinanceComparison';

export type PrimaryFinanceExceptionSeverity = 'critical' | 'high' | 'medium';

export interface PrimaryFinanceException {
  code:
    | 'INVALID_SOURCE_OR_CANDIDATE'
    | 'DISTRIBUTOR_MISSING_FROM_CANDIDATE'
    | 'UNEXPECTED_DISTRIBUTOR_IN_CANDIDATE'
    | 'IDENTITY_MISMATCH'
    | 'CREDIT_LIMIT_MISMATCH'
    | 'OPENING_BALANCE_MISMATCH'
    | 'ONLINE_PAYMENT_MISMATCH'
    | 'AVAILABLE_CAPACITY_MISMATCH'
    | 'BATCH_VALIDATION_ERROR';
  severity: PrimaryFinanceExceptionSeverity;
  distributorId: string | null;
  dbCode: string | null;
  field: string | null;
  sourceValue: string | null;
  candidateValue: string | null;
  variance: string | null;
  message: string;
  blocksImport: true;
}

export interface PrimaryFinanceExceptionReport {
  status: 'no_exceptions' | 'exceptions_found' | 'invalid_comparison';
  sourceBatchId: string;
  candidateBatchId: string;
  exceptionCount: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  exceptions: PrimaryFinanceException[];
  batchErrors: string[];
  importAllowed: false;
  accountsMayActivate: false;
  writesPerformed: false;
}

function parseAmount(value: string): bigint | null {
  if (!/^-?(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(value)) return null;
  const negative = value.startsWith('-');
  const normalized = negative ? value.slice(1) : value;
  const [whole, fraction = ''] = normalized.split('.');
  const amount = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  return negative ? -amount : amount;
}

function formatAmount(value: bigint): string {
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
}

function variance(source: string | null, candidate: string | null): string | null {
  if (source === null || candidate === null) return null;
  const s = parseAmount(source);
  const c = parseAmount(candidate);
  return s === null || c === null ? null : formatAmount(c - s);
}

function exceptionFromDifference(
  distributorId: string,
  dbCode: string | null,
  difference: PrimaryFinanceFieldDifference,
): PrimaryFinanceException {
  const field = difference.field;
  const identity = field === 'dbCode' || field === 'companyId' || field === 'concernId';
  const credit = field === 'creditLimit';
  const payment = field === 'verifiedUnallocatedOnlinePayments';
  const capacity = field === 'availableCapacity';
  const code: PrimaryFinanceException['code'] = identity
    ? 'IDENTITY_MISMATCH'
    : credit
      ? 'CREDIT_LIMIT_MISMATCH'
      : payment
        ? 'ONLINE_PAYMENT_MISMATCH'
        : capacity
          ? 'AVAILABLE_CAPACITY_MISMATCH'
          : 'OPENING_BALANCE_MISMATCH';
  const severity: PrimaryFinanceExceptionSeverity = identity || capacity
    ? 'high'
    : credit || payment
      ? 'medium'
      : 'high';
  return {
    code,
    severity,
    distributorId,
    dbCode,
    field,
    sourceValue: difference.sourceValue,
    candidateValue: difference.candidateValue,
    variance: variance(difference.sourceValue, difference.candidateValue),
    message: `${field} differs between Finance source and candidate data.`,
    blocksImport: true,
  };
}

/** Converts comparison output into a deterministic, read-only exception report. */
export function buildPrimaryFinanceExceptionReport(
  comparison: PrimaryFinanceComparisonResult,
): PrimaryFinanceExceptionReport {
  const exceptions: PrimaryFinanceException[] = [];

  for (const row of comparison.rows) {
    if (row.status === 'invalid') {
      exceptions.push({
        code: 'INVALID_SOURCE_OR_CANDIDATE',
        severity: 'critical',
        distributorId: row.distributorId,
        dbCode: row.candidateDbCode ?? row.sourceDbCode,
        field: null,
        sourceValue: null,
        candidateValue: null,
        variance: null,
        message: row.errors.join(' ') || 'This Distributor row contains invalid financial data.',
        blocksImport: true,
      });
    } else if (row.status === 'missing_candidate') {
      exceptions.push({
        code: 'DISTRIBUTOR_MISSING_FROM_CANDIDATE',
        severity: 'critical',
        distributorId: row.distributorId,
        dbCode: row.sourceDbCode,
        field: null,
        sourceValue: 'present',
        candidateValue: 'missing',
        variance: null,
        message: 'Finance source contains this Distributor but the candidate batch does not.',
        blocksImport: true,
      });
    } else if (row.status === 'extra_candidate') {
      exceptions.push({
        code: 'UNEXPECTED_DISTRIBUTOR_IN_CANDIDATE',
        severity: 'critical',
        distributorId: row.distributorId,
        dbCode: row.candidateDbCode,
        field: null,
        sourceValue: 'missing',
        candidateValue: 'present',
        variance: null,
        message: 'Candidate batch contains a Distributor absent from the Finance source.',
        blocksImport: true,
      });
    }
    for (const difference of row.differences) {
      exceptions.push(exceptionFromDifference(
        row.distributorId,
        row.candidateDbCode ?? row.sourceDbCode,
        difference,
      ));
    }
  }

  for (const error of comparison.errors) {
    exceptions.push({
      code: 'BATCH_VALIDATION_ERROR',
      severity: 'critical',
      distributorId: null,
      dbCode: null,
      field: null,
      sourceValue: null,
      candidateValue: null,
      variance: null,
      message: error,
      blocksImport: true,
    });
  }

  const criticalCount = exceptions.filter((item) => item.severity === 'critical').length;
  const highCount = exceptions.filter((item) => item.severity === 'high').length;
  const mediumCount = exceptions.filter((item) => item.severity === 'medium').length;
  const status = comparison.status === 'invalid'
    ? 'invalid_comparison'
    : exceptions.length
      ? 'exceptions_found'
      : 'no_exceptions';

  return {
    status,
    sourceBatchId: comparison.sourceBatchId,
    candidateBatchId: comparison.candidateBatchId,
    exceptionCount: exceptions.length,
    criticalCount,
    highCount,
    mediumCount,
    exceptions,
    batchErrors: [...comparison.errors],
    importAllowed: false,
    accountsMayActivate: false,
    writesPerformed: false,
  };
}

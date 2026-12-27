import type { PrimaryFinanceComparisonResult } from './primaryFinanceComparison';
import type { PrimaryFinanceExceptionReport } from './primaryFinanceExceptionReport';

export type PrimaryFinanceReviewDecision = 'approve' | 'reject';

export interface PrimaryImportApprovalInput {
  decision: PrimaryFinanceReviewDecision;
  comparison: PrimaryFinanceComparisonResult;
  exceptionReport: PrimaryFinanceExceptionReport;
  evidence: {
    sourceBatchId: string;
    candidateBatchId: string;
    sourceSha256: string;
    candidateSha256: string;
    approvedSourceSha256: string;
    approvedCandidateSha256: string;
    effectiveDate: string;
    approvedEffectiveDate: string;
  };
  /** These attestations must be computed by trusted server-side checks, never browser form fields. */
  serverVerified: {
    sourceAuthority: boolean;
    canonicalTenantMappings: boolean;
    accountingDefinitions: boolean;
    paymentAllocationAndDoubleCountReconciliation: boolean;
    dryRun: boolean;
    existingPermissionCanApprove: boolean;
  };
  /** Must be derived from auth.uid() by the trusted server caller. */
  actorUserId: string | null;
  approvalReference: string | null;
  decidedAt: string | null;
}

export interface PrimaryImportApprovalResult {
  status: 'blocked' | 'approved_pending_persistence' | 'rejected_pending_persistence';
  approvalEligible: boolean;
  blockingChecks: string[];
  auditEventIntent: null | {
    action: 'approve' | 'reject';
    actorUserId: string;
    approvalReference: string;
    decidedAt: string;
    sourceBatchId: string;
    candidateBatchId: string;
    sourceSha256: string;
    candidateSha256: string;
    effectiveDate: string;
  };
  approvalPersisted: false;
  importAllowed: false;
  accountsMayActivate: false;
  writesPerformed: false;
}

const SHA256 = /^[a-fA-F0-9]{64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Fail-closed eligibility evaluator only. It does not authenticate an actor,
 * persist an approval/audit event, or authorize/execute an import.
 * Every serverVerified flag must be computed server-side from authoritative data.
 */
export function evaluatePrimaryImportApproval(
  input: PrimaryImportApprovalInput,
): PrimaryImportApprovalResult {
  const { evidence, serverVerified, comparison, exceptionReport } = input;
  const checks: [string, boolean][] = [
    ['comparisonReconciled', comparison.status === 'reconciled'],
    ['comparisonHasNoErrors', comparison.errors.length === 0],
    ['exceptionReportHasNoExceptions', exceptionReport.status === 'no_exceptions'
      && exceptionReport.exceptionCount === 0 && exceptionReport.exceptions.length === 0],
    ['exceptionReportMatchesComparisonBatches',
      exceptionReport.sourceBatchId === comparison.sourceBatchId
      && exceptionReport.candidateBatchId === comparison.candidateBatchId],
    ['sourceBatchIdentityMatches', Boolean(evidence.sourceBatchId.trim())
      && evidence.sourceBatchId === comparison.sourceBatchId],
    ['candidateBatchIdentityMatches', Boolean(evidence.candidateBatchId.trim())
      && evidence.candidateBatchId === comparison.candidateBatchId],
    ['sourceHashValid', SHA256.test(evidence.sourceSha256)],
    ['candidateHashValid', SHA256.test(evidence.candidateSha256)],
    ['approvalBoundToExactSourceHash', SHA256.test(evidence.approvedSourceSha256)
      && evidence.approvedSourceSha256.toLowerCase() === evidence.sourceSha256.toLowerCase()],
    ['approvalBoundToExactCandidateHash', SHA256.test(evidence.approvedCandidateSha256)
      && evidence.approvedCandidateSha256.toLowerCase() === evidence.candidateSha256.toLowerCase()],
    ['effectiveDateValid', validDate(evidence.effectiveDate)],
    ['approvalBoundToEffectiveDate', validDate(evidence.approvedEffectiveDate)
      && evidence.approvedEffectiveDate === evidence.effectiveDate],
    ['sourceAuthorityVerified', serverVerified.sourceAuthority === true],
    ['canonicalTenantMappingsVerified', serverVerified.canonicalTenantMappings === true],
    ['accountingDefinitionsVerified', serverVerified.accountingDefinitions === true],
    ['paymentAllocationAndDoubleCountReconciled',
      serverVerified.paymentAllocationAndDoubleCountReconciliation === true],
    ['serverDryRunPassed', serverVerified.dryRun === true],
    ['existingPermissionCanApprove', serverVerified.existingPermissionCanApprove === true],
    ['authenticatedActorIdentityPresent', Boolean(input.actorUserId?.trim())],
    ['approvalReferencePresent', Boolean(input.approvalReference?.trim())],
    ['decisionTimestampValid', Boolean(input.decidedAt) && !Number.isNaN(Date.parse(input.decidedAt!))],
  ];
  const blockingChecks = checks.filter(([, passed]) => !passed).map(([name]) => name);
  const approvalEligible = blockingChecks.length === 0;
  const auditEventIntent = approvalEligible && input.actorUserId && input.approvalReference && input.decidedAt
    ? {
        action: input.decision,
        actorUserId: input.actorUserId,
        approvalReference: input.approvalReference,
        decidedAt: input.decidedAt,
        sourceBatchId: evidence.sourceBatchId,
        candidateBatchId: evidence.candidateBatchId,
        sourceSha256: evidence.sourceSha256.toLowerCase(),
        candidateSha256: evidence.candidateSha256.toLowerCase(),
        effectiveDate: evidence.effectiveDate,
      }
    : null;

  return {
    status: !approvalEligible ? 'blocked'
      : input.decision === 'approve' ? 'approved_pending_persistence' : 'rejected_pending_persistence',
    approvalEligible,
    blockingChecks,
    auditEventIntent,
    approvalPersisted: false,
    importAllowed: false,
    accountsMayActivate: false,
    writesPerformed: false,
  };
}

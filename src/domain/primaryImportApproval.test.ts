import { describe, expect, it } from 'vitest';
import { evaluatePrimaryImportApproval, type PrimaryImportApprovalInput } from './primaryImportApproval';
import type { PrimaryFinanceComparisonResult } from './primaryFinanceComparison';
import type { PrimaryFinanceExceptionReport } from './primaryFinanceExceptionReport';

const comparison = {
  status: 'reconciled',
  sourceBatchId: 'finance-source-01',
  candidateBatchId: 'candidate-01',
  errors: [],
  rows: [{ status: 'matched', differences: [], errors: [] }],
} as unknown as PrimaryFinanceComparisonResult;

const exceptions = {
  status: 'no_exceptions',
  sourceBatchId: 'finance-source-01',
  candidateBatchId: 'candidate-01',
  exceptionCount: 0,
  exceptions: [],
} as unknown as PrimaryFinanceExceptionReport;

const readyInput = (): PrimaryImportApprovalInput => ({
  decision: 'approve',
  comparison,
  exceptionReport: exceptions,
  evidence: {
    sourceBatchId: 'finance-source-01',
    candidateBatchId: 'candidate-01',
    sourceSha256: 'a'.repeat(64),
    candidateSha256: 'b'.repeat(64),
    approvedSourceSha256: 'a'.repeat(64),
    approvedCandidateSha256: 'b'.repeat(64),
    effectiveDate: '2026-12-25',
    approvedEffectiveDate: '2026-12-25',
  },
  serverVerified: {
    sourceAuthority: true,
    canonicalTenantMappings: true,
    accountingDefinitions: true,
    paymentAllocationAndDoubleCountReconciliation: true,
    dryRun: true,
    existingPermissionCanApprove: true,
  },
  actorUserId: 'auth-user-123',
  approvalReference: 'FIN-REVIEW-001',
  decidedAt: '2026-12-26T12:00:00.000Z',
});

describe('Primary finance approval eligibility gate', () => {
  it('creates an exact-batch approval audit intent but never authorizes import', () => {
    const result = evaluatePrimaryImportApproval(readyInput());
    expect(result.status).toBe('approved_pending_persistence');
    expect(result.approvalEligible).toBe(true);
    expect(result.auditEventIntent).toMatchObject({
      action: 'approve',
      actorUserId: 'auth-user-123',
      sourceBatchId: 'finance-source-01',
      candidateBatchId: 'candidate-01',
      sourceSha256: 'a'.repeat(64),
      candidateSha256: 'b'.repeat(64),
      effectiveDate: '2026-12-25',
    });
    expect(result.approvalPersisted).toBe(false);
    expect(result.importAllowed).toBe(false);
    expect(result.accountsMayActivate).toBe(false);
    expect(result.writesPerformed).toBe(false);
  });

  it('blocks unauthorized or unverified actors and unresolved finance attestations', () => {
    const input = readyInput();
    input.serverVerified.existingPermissionCanApprove = false;
    input.serverVerified.sourceAuthority = false;
    input.serverVerified.paymentAllocationAndDoubleCountReconciliation = false;
    const result = evaluatePrimaryImportApproval(input);
    expect(result.status).toBe('blocked');
    expect(result.auditEventIntent).toBeNull();
    expect(result.blockingChecks).toEqual(expect.arrayContaining([
      'existingPermissionCanApprove',
      'sourceAuthorityVerified',
      'paymentAllocationAndDoubleCountReconciled',
    ]));
  });

  it('blocks any comparison exception, even if an approval is requested', () => {
    const input = readyInput();
    input.exceptionReport = {
      ...exceptions,
      status: 'exceptions_found',
      exceptionCount: 1,
      exceptions: [{ blocksImport: true }],
    } as unknown as PrimaryFinanceExceptionReport;
    const result = evaluatePrimaryImportApproval(input);
    expect(result.status).toBe('blocked');
    expect(result.blockingChecks).toContain('exceptionReportHasNoExceptions');
  });

  it('invalidates approval when either batch hash, batch identity or effective date changes', () => {
    const input = readyInput();
    input.evidence.candidateSha256 = 'c'.repeat(64);
    input.evidence.sourceBatchId = 'other-source';
    input.evidence.approvedEffectiveDate = '2026-12-24';
    const result = evaluatePrimaryImportApproval(input);
    expect(result.status).toBe('blocked');
    expect(result.blockingChecks).toEqual(expect.arrayContaining([
      'approvalBoundToExactCandidateHash',
      'sourceBatchIdentityMatches',
      'approvalBoundToEffectiveDate',
    ]));
  });

  it('records an eligible rejection as a pending immutable audit intent, not approval', () => {
    const input = readyInput();
    input.decision = 'reject';
    const result = evaluatePrimaryImportApproval(input);
    expect(result.status).toBe('rejected_pending_persistence');
    expect(result.auditEventIntent?.action).toBe('reject');
    expect(result.importAllowed).toBe(false);
  });

  it('fails closed when actor, reference or timestamp is missing', () => {
    const input = readyInput();
    input.actorUserId = null;
    input.approvalReference = null;
    input.decidedAt = null;
    const result = evaluatePrimaryImportApproval(input);
    expect(result.status).toBe('blocked');
    expect(result.auditEventIntent).toBeNull();
  });
});

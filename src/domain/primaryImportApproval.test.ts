import { describe, expect, it } from 'vitest';
import { evaluatePrimaryImportApproval, type PrimaryImportApprovalInput } from './primaryImportApproval';

const readyInput = (): PrimaryImportApprovalInput => ({
  dryRunPassed: true,
  batchId: 'batch-001',
  sourceSha256: 'b'.repeat(64),
  approvedBatchId: 'batch-001',
  approvedSourceSha256: 'b'.repeat(64),
  sourceTotalsReconciled: true,
  distributorTenantMappingsVerified: true,
  accountingDefinitionsApproved: true,
  existingPermissionVerified: true,
  approverUserId: 'existing-admin-user',
  approvalReference: 'FIN-APP-001',
  approvedAt: '2026-12-26T12:00:00Z',
});

describe('Primary opening import approval gate', () => {
  it('requires all approvals to bind to the exact dry-run batch and source hash', () => {
    expect(evaluatePrimaryImportApproval(readyInput())).toEqual({
      readyForAtomicImport: true,
      status: 'approved_for_import',
      blockingChecks: [],
    });
  });

  it('blocks a changed source file or changed batch after approval', () => {
    const input = readyInput();
    input.sourceSha256 = 'c'.repeat(64);
    input.batchId = 'batch-002';
    const result = evaluatePrimaryImportApproval(input);
    expect(result.readyForAtomicImport).toBe(false);
    expect(result.blockingChecks).toContain('approvalBoundToExactBatch');
    expect(result.blockingChecks).toContain('approvalBoundToExactSourceHash');
  });

  it('blocks when existing permission or financial reconciliation is not verified', () => {
    const input = readyInput();
    input.existingPermissionVerified = false;
    input.sourceTotalsReconciled = false;
    input.accountingDefinitionsApproved = false;
    const result = evaluatePrimaryImportApproval(input);
    expect(result.status).toBe('blocked');
    expect(result.blockingChecks).toEqual(expect.arrayContaining([
      'existingPermissionVerified',
      'sourceTotalsReconciled',
      'accountingDefinitionsApproved',
    ]));
  });

  it('fails closed when approver identity, reference or timestamp is missing', () => {
    const input = readyInput();
    input.approverUserId = null;
    input.approvalReference = null;
    input.approvedAt = null;
    expect(evaluatePrimaryImportApproval(input).readyForAtomicImport).toBe(false);
  });

  it('does not authenticate or execute an import', () => {
    const result = evaluatePrimaryImportApproval(readyInput());
    expect(result.readyForAtomicImport).toBe(true);
    expect(Object.keys(result)).toEqual(['readyForAtomicImport', 'status', 'blockingChecks']);
  });
});

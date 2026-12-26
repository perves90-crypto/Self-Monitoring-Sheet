export interface PrimaryImportApprovalInput {
  dryRunPassed: boolean;
  batchId: string;
  sourceSha256: string;
  approvedBatchId: string | null;
  approvedSourceSha256: string | null;
  sourceTotalsReconciled: boolean;
  distributorTenantMappingsVerified: boolean;
  accountingDefinitionsApproved: boolean;
  existingPermissionVerified: boolean;
  approverUserId: string | null;
  approvalReference: string | null;
  approvedAt: string | null;
}

export interface PrimaryImportApprovalResult {
  readyForAtomicImport: boolean;
  status: 'blocked' | 'approved_for_import';
  blockingChecks: string[];
}

const SHA256 = /^[a-fA-F0-9]{64}$/;

/** Pure gate only: it does not authenticate the approver or perform an import. */
export function evaluatePrimaryImportApproval(
  input: PrimaryImportApprovalInput,
): PrimaryImportApprovalResult {
  const checks: [string, boolean][] = [
    ['dryRunPassed', input.dryRunPassed === true],
    ['batchIdPresent', Boolean(input.batchId.trim())],
    ['sourceHashValid', SHA256.test(input.sourceSha256)],
    ['approvalBoundToExactBatch', input.approvedBatchId === input.batchId],
    ['approvalBoundToExactSourceHash', Boolean(input.approvedSourceSha256)
      && input.approvedSourceSha256?.toLowerCase() === input.sourceSha256.toLowerCase()],
    ['sourceTotalsReconciled', input.sourceTotalsReconciled === true],
    ['distributorTenantMappingsVerified', input.distributorTenantMappingsVerified === true],
    ['accountingDefinitionsApproved', input.accountingDefinitionsApproved === true],
    ['existingPermissionVerified', input.existingPermissionVerified === true],
    ['approverIdentityPresent', Boolean(input.approverUserId?.trim())],
    ['approvalReferencePresent', Boolean(input.approvalReference?.trim())],
    ['approvalTimestampValid', Boolean(input.approvedAt) && !Number.isNaN(Date.parse(input.approvedAt!))],
  ];
  const blockingChecks = checks.filter(([, passed]) => !passed).map(([name]) => name);
  const readyForAtomicImport = blockingChecks.length === 0;
  return {
    readyForAtomicImport,
    status: readyForAtomicImport ? 'approved_for_import' : 'blocked',
    blockingChecks,
  };
}

export type SupplyChainRole =
  | 'primary' | 'distributor' | 'asm' | 'rsm' | 'admin_department'
  | 'order_management' | 'finance' | 'distribution_manager' | 'depot' | 'factory';

const NEXT_ROLE_BY_STAGE: Record<number, SupplyChainRole> = {
  1: 'rsm',
  2: 'admin_department',
  3: 'order_management',
  4: 'finance',
  5: 'distribution_manager',
  6: 'depot'
};

const APPROVAL_ROLES: SupplyChainRole[] = [
  'asm', 'rsm', 'admin_department', 'order_management', 'finance', 'distribution_manager'
];

export function nextSupplyChainRole(stageRank: number): SupplyChainRole | null {
  return NEXT_ROLE_BY_STAGE[stageRank] || null;
}

export function rollbackSupplyChainRoles(stageRank: number): SupplyChainRole[] {
  return APPROVAL_ROLES.slice(0, Math.max(0, Math.min(stageRank - 1, APPROVAL_ROLES.length)));
}

export function depositProofObjectPath(
  companyId: string,
  concernId: string,
  distributorLocationId: string,
  userId: string,
  fileId: string,
  extension: string
): string {
  const safeExtension = extension.toLowerCase().replace(/^\./, '');
  if (!['pdf', 'png', 'jpg', 'jpeg'].includes(safeExtension)) {
    throw new Error('Only PDF, PNG and JPG/JPEG proof files are supported.');
  }
  return [companyId, concernId, distributorLocationId, userId, fileId + '.' + safeExtension].join('/');
}

export function validateDepositProofFile(file: File): string | null {
  const allowed = new Set(['application/pdf', 'image/png', 'image/jpeg']);
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  const allowedExtensions = new Set(['pdf', 'png', 'jpg', 'jpeg']);
  if (!allowed.has(file.type) || !allowedExtensions.has(extension)) {
    return 'Choose a PDF, PNG or JPG/JPEG file.';
  }
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
    return 'The proof file must be smaller than or equal to 10 MB.';
  }
  return null;
}

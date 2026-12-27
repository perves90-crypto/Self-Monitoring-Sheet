export type PrimaryEmployeeSubmitRole = 'so' | 'asm' | 'rsm';

export interface PrimaryEmployeeScopeAssignment {
  userId: string;
  role: string;
  orgUnitId: string | null;
  active: boolean;
}

export interface PrimaryEmployeeOrgNode {
  id: string;
  parentId: string | null;
  unitType: string;
  companyId: string;
  concernId: string;
  active: boolean;
}

export type PrimaryEmployeeScopeFailure =
  | 'unauthenticated'
  | 'unsupported_submit_role'
  | 'active_role_assignment_missing_or_ambiguous'
  | 'assigned_scope_missing_or_inactive'
  | 'target_db_point_missing_or_inactive'
  | 'scope_unit_type_mismatch'
  | 'db_point_outside_assigned_scope'
  | 'organization_chain_invalid'
  | 'tenant_boundary_mismatch';

export type PrimaryEmployeeScopeResult =
  | {
      authorized: true;
      userId: string;
      role: PrimaryEmployeeSubmitRole;
      assignedScopeId: string;
      dbPointId: string;
      companyId: string;
      concernId: string;
    }
  | { authorized: false; reason: PrimaryEmployeeScopeFailure };

const deny = (reason: PrimaryEmployeeScopeFailure): PrimaryEmployeeScopeResult => ({
  authorized: false,
  reason,
});

/**
 * Resolves whether an authenticated employee may submit for a DB Point.
 * The caller must load assignments and org units server-side after verifying
 * auth.uid(). Client-supplied roles, assignments and tenant IDs are not trusted.
 *
 * SO: one SO unit whose parent is the target DB Point.
 * ASM: one assigned asm_area that is an ancestor of the target DB Point.
 * RSM: one assigned region that is an ancestor of the target DB Point.
 */
export function resolvePrimaryEmployeeDbPointScope(
  authUserId: string | null,
  role: string,
  targetDbPointId: string,
  assignments: PrimaryEmployeeScopeAssignment[],
  orgUnits: PrimaryEmployeeOrgNode[],
): PrimaryEmployeeScopeResult {
  const userId = authUserId?.trim();
  if (!userId) return deny('unauthenticated');

  const normalizedRole = role.trim().toLowerCase();
  if (normalizedRole !== 'so' && normalizedRole !== 'asm' && normalizedRole !== 'rsm') {
    return deny('unsupported_submit_role');
  }
  if (!targetDbPointId.trim()) return deny('target_db_point_missing_or_inactive');

  const ownAssignments = assignments.filter(
    (row) => row.userId === userId && row.active && row.role.trim().toLowerCase() === normalizedRole,
  );
  if (ownAssignments.length !== 1 || !ownAssignments[0].orgUnitId) {
    return deny('active_role_assignment_missing_or_ambiguous');
  }

  const byId = new Map<string, PrimaryEmployeeOrgNode>();
  for (const node of orgUnits) {
    if (byId.has(node.id)) return deny('organization_chain_invalid');
    byId.set(node.id, node);
  }

  const assigned = byId.get(ownAssignments[0].orgUnitId);
  const dbPoint = byId.get(targetDbPointId);
  if (!assigned || !assigned.active) return deny('assigned_scope_missing_or_inactive');
  if (!dbPoint || !dbPoint.active || dbPoint.unitType !== 'db_point') {
    return deny('target_db_point_missing_or_inactive');
  }

  const expectedScopeType = normalizedRole === 'so' ? 'so' : normalizedRole === 'asm' ? 'asm_area' : 'region';
  if (assigned.unitType !== expectedScopeType) return deny('scope_unit_type_mismatch');

  if (assigned.companyId !== dbPoint.companyId || assigned.concernId !== dbPoint.concernId) {
    return deny('tenant_boundary_mismatch');
  }

  if (normalizedRole === 'so') {
    if (assigned.parentId !== dbPoint.id) return deny('db_point_outside_assigned_scope');
    return {
      authorized: true,
      userId,
      role: normalizedRole,
      assignedScopeId: assigned.id,
      dbPointId: dbPoint.id,
      companyId: dbPoint.companyId,
      concernId: dbPoint.concernId,
    };
  }

  const visited = new Set<string>();
  const chain: PrimaryEmployeeOrgNode[] = [];
  let current: PrimaryEmployeeOrgNode | undefined = dbPoint;
  while (current) {
    if (visited.has(current.id)) return deny('organization_chain_invalid');
    visited.add(current.id);
    if (!current.active) return deny('organization_chain_invalid');
    if (current.companyId !== dbPoint.companyId || current.concernId !== dbPoint.concernId) {
      return deny('tenant_boundary_mismatch');
    }
    chain.push(current);
    if (!current.parentId) break;
    current = byId.get(current.parentId);
    if (!current) return deny('organization_chain_invalid');
  }

  if (!chain.some((node) => node.id === assigned.id)) {
    return deny('db_point_outside_assigned_scope');
  }

  return {
    authorized: true,
    userId,
    role: normalizedRole,
    assignedScopeId: assigned.id,
    dbPointId: dbPoint.id,
    companyId: dbPoint.companyId,
    concernId: dbPoint.concernId,
  };
}

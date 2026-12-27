export interface PrimarySoScopeAssignment {
  userId: string;
  role: string;
  orgUnitId: string | null;
  unitType: string | null;
  parentOrgUnitId: string | null;
  parentUnitType: string | null;
  active: boolean;
}

export type PrimarySoScopeResult =
  | { authorized: true; userId: string; soUnitId: string; dbPointId: string }
  | { authorized: false; reason: 'unauthenticated' | 'so_role_required' | 'db_point_scope_missing_or_ambiguous' };

/**
 * Approved SO scope policy: one SO assignment, represented by its SO org unit,
 * whose trusted parent must be exactly one DB Point. The parent is resolved
 * server-side from org_units; it is never accepted from a client payload.
 */
export function resolvePrimarySoDbPointScope(
  authUserId: string | null,
  assignments: PrimarySoScopeAssignment[],
): PrimarySoScopeResult {
  const userId = authUserId?.trim();
  if (!userId) return { authorized: false, reason: 'unauthenticated' };
  const own = assignments.filter((row) => row.userId === userId && row.active && row.role.toLowerCase() === 'so');
  if (own.length === 0) return { authorized: false, reason: 'so_role_required' };
  if (
    own.length !== 1 ||
    !own[0].orgUnitId ||
    own[0].unitType !== 'so' ||
    !own[0].parentOrgUnitId ||
    own[0].parentUnitType !== 'db_point'
  ) {
    return { authorized: false, reason: 'db_point_scope_missing_or_ambiguous' };
  }
  return {
    authorized: true,
    userId,
    soUnitId: own[0].orgUnitId,
    dbPointId: own[0].parentOrgUnitId,
  };
}

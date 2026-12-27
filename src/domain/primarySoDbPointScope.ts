export interface PrimarySoScopeAssignment {
  userId: string;
  role: string;
  orgUnitId: string | null;
  unitType: string | null;
  active: boolean;
}

export type PrimarySoScopeResult =
  | { authorized: true; userId: string; dbPointId: string }
  | { authorized: false; reason: 'unauthenticated' | 'so_role_required' | 'db_point_scope_missing_or_ambiguous' };

/**
 * Approved SO scope policy: one SO can operate only one assigned DB Point.
 * Call with assignments loaded server-side for the verified auth.uid().
 */
export function resolvePrimarySoDbPointScope(
  authUserId: string | null,
  assignments: PrimarySoScopeAssignment[],
): PrimarySoScopeResult {
  const userId = authUserId?.trim();
  if (!userId) return { authorized: false, reason: 'unauthenticated' };
  const own = assignments.filter((row) => row.userId === userId && row.active && row.role.toLowerCase() === 'so');
  if (own.length === 0) return { authorized: false, reason: 'so_role_required' };
  const dbPointScopes = own.filter((row) => row.orgUnitId && row.unitType === 'db_point');
  if (dbPointScopes.length !== 1 || own.length !== 1) {
    return { authorized: false, reason: 'db_point_scope_missing_or_ambiguous' };
  }
  return { authorized: true, userId, dbPointId: dbPointScopes[0].orgUnitId as string };
}

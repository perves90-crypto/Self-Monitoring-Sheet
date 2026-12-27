import { describe, expect, it } from 'vitest';
import { resolvePrimarySoDbPointScope, type PrimarySoScopeAssignment } from './primarySoDbPointScope';

const oneScope: PrimarySoScopeAssignment[] = [
  { userId: 'so-1', role: 'so', orgUnitId: 'db-1', unitType: 'db_point', active: true },
];

describe('SO single DB Point scope (approved Option A)', () => {
  it('allows exactly one active DB Point for the authenticated SO', () => {
    expect(resolvePrimarySoDbPointScope('so-1', oneScope)).toEqual({
      authorized: true, userId: 'so-1', dbPointId: 'db-1',
    });
  });
  it('rejects unauthenticated and non-SO actors', () => {
    expect(resolvePrimarySoDbPointScope(null, oneScope)).toMatchObject({ authorized: false, reason: 'unauthenticated' });
    expect(resolvePrimarySoDbPointScope('manager-1', oneScope)).toMatchObject({ authorized: false, reason: 'so_role_required' });
  });
  it('fails closed for missing, multiple or non-DB Point scopes', () => {
    expect(resolvePrimarySoDbPointScope('so-1', [])).toMatchObject({ authorized: false });
    expect(resolvePrimarySoDbPointScope('so-1', [
      ...oneScope, { ...oneScope[0], orgUnitId: 'db-2' },
    ])).toMatchObject({ authorized: false, reason: 'db_point_scope_missing_or_ambiguous' });
    expect(resolvePrimarySoDbPointScope('so-1', [
      { ...oneScope[0], unitType: 'area' },
    ])).toMatchObject({ authorized: false, reason: 'db_point_scope_missing_or_ambiguous' });
  });
});

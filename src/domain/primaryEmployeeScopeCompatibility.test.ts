import { describe, expect, it } from 'vitest';
import {
  resolvePrimaryEmployeeDbPointScope,
  type PrimaryEmployeeOrgNode,
  type PrimaryEmployeeScopeAssignment,
} from './primaryEmployeeScopeCompatibility';

const org: PrimaryEmployeeOrgNode[] = [
  { id: 'zone-1', parentId: null, unitType: 'zone', companyId: 'co-1', concernId: 'cn-1', active: true },
  { id: 'division-1', parentId: 'zone-1', unitType: 'division', companyId: 'co-1', concernId: 'cn-1', active: true },
  { id: 'region-1', parentId: 'division-1', unitType: 'region', companyId: 'co-1', concernId: 'cn-1', active: true },
  { id: 'area-1', parentId: 'region-1', unitType: 'asm_area', companyId: 'co-1', concernId: 'cn-1', active: true },
  { id: 'db-1', parentId: 'area-1', unitType: 'db_point', companyId: 'co-1', concernId: 'cn-1', active: true },
  { id: 'so-unit-1', parentId: 'db-1', unitType: 'so', companyId: 'co-1', concernId: 'cn-1', active: true },
  { id: 'area-2', parentId: 'region-1', unitType: 'asm_area', companyId: 'co-1', concernId: 'cn-1', active: true },
  { id: 'db-2', parentId: 'area-2', unitType: 'db_point', companyId: 'co-1', concernId: 'cn-1', active: true },
  { id: 'other-concern-area', parentId: 'region-1', unitType: 'asm_area', companyId: 'co-1', concernId: 'cn-2', active: true },
];

const assignment = (userId: string, role: string, orgUnitId: string): PrimaryEmployeeScopeAssignment[] => [
  { userId, role, orgUnitId, active: true },
];

describe('Primary employee role-to-DB Point compatibility', () => {
  it('allows SO only for the DB Point parent of its assigned SO unit', () => {
    expect(resolvePrimaryEmployeeDbPointScope('so-1', 'so', 'db-1', assignment('so-1', 'so', 'so-unit-1'), org))
      .toMatchObject({ authorized: true, role: 'so', dbPointId: 'db-1' });
    expect(resolvePrimaryEmployeeDbPointScope('so-1', 'so', 'db-2', assignment('so-1', 'so', 'so-unit-1'), org))
      .toMatchObject({ authorized: false, reason: 'db_point_outside_assigned_scope' });
  });

  it('allows ASM only for DB Points beneath the assigned Area', () => {
    expect(resolvePrimaryEmployeeDbPointScope('asm-1', 'asm', 'db-1', assignment('asm-1', 'asm', 'area-1'), org))
      .toMatchObject({ authorized: true, role: 'asm', dbPointId: 'db-1' });
    expect(resolvePrimaryEmployeeDbPointScope('asm-1', 'asm', 'db-2', assignment('asm-1', 'asm', 'area-1'), org))
      .toMatchObject({ authorized: false, reason: 'db_point_outside_assigned_scope' });
  });

  it('allows RSM only for DB Points beneath the assigned Region', () => {
    expect(resolvePrimaryEmployeeDbPointScope('rsm-1', 'rsm', 'db-2', assignment('rsm-1', 'rsm', 'region-1'), org))
      .toMatchObject({ authorized: true, role: 'rsm', dbPointId: 'db-2' });
  });

  it('rejects unauthenticated actors, unsupported roles and role spoofing', () => {
    expect(resolvePrimaryEmployeeDbPointScope(null, 'so', 'db-1', assignment('so-1', 'so', 'so-unit-1'), org))
      .toMatchObject({ authorized: false, reason: 'unauthenticated' });
    expect(resolvePrimaryEmployeeDbPointScope('admin-1', 'admin', 'db-1', assignment('admin-1', 'admin', 'zone-1'), org))
      .toMatchObject({ authorized: false, reason: 'unsupported_submit_role' });
    expect(resolvePrimaryEmployeeDbPointScope('so-1', 'asm', 'db-1', assignment('so-1', 'so', 'so-unit-1'), org))
      .toMatchObject({ authorized: false, reason: 'active_role_assignment_missing_or_ambiguous' });
  });

  it('fails closed for missing, duplicate, inactive and malformed scope assignments', () => {
    expect(resolvePrimaryEmployeeDbPointScope('so-1', 'so', 'db-1', [], org))
      .toMatchObject({ authorized: false, reason: 'active_role_assignment_missing_or_ambiguous' });
    expect(resolvePrimaryEmployeeDbPointScope('so-1', 'so', 'db-1', [
      ...assignment('so-1', 'so', 'so-unit-1'), ...assignment('so-1', 'so', 'so-unit-1'),
    ], org)).toMatchObject({ authorized: false, reason: 'active_role_assignment_missing_or_ambiguous' });
    expect(resolvePrimaryEmployeeDbPointScope('so-1', 'so', 'db-1', [
      { userId: 'so-1', role: 'so', orgUnitId: 'so-unit-1', active: false },
    ], org)).toMatchObject({ authorized: false });
    expect(resolvePrimaryEmployeeDbPointScope('asm-1', 'asm', 'db-1', assignment('asm-1', 'asm', 'region-1'), org))
      .toMatchObject({ authorized: false, reason: 'scope_unit_type_mismatch' });
  });

  it('rejects cross-tenant, inactive and broken hierarchy chains', () => {
    expect(resolvePrimaryEmployeeDbPointScope('asm-1', 'asm', 'db-1', assignment('asm-1', 'asm', 'other-concern-area'), org))
      .toMatchObject({ authorized: false, reason: 'tenant_boundary_mismatch' });
    expect(resolvePrimaryEmployeeDbPointScope('asm-1', 'asm', 'missing-db', assignment('asm-1', 'asm', 'area-1'), org))
      .toMatchObject({ authorized: false, reason: 'target_db_point_missing_or_inactive' });
    const broken = org.map((node) => node.id === 'db-1' ? { ...node, parentId: 'missing-parent' } : node);
    expect(resolvePrimaryEmployeeDbPointScope('asm-1', 'asm', 'db-1', assignment('asm-1', 'asm', 'area-1'), broken))
      .toMatchObject({ authorized: false, reason: 'organization_chain_invalid' });
  });
});

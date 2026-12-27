import { describe, expect, it } from 'vitest';
import {
  resolvePrimaryDistributorAccess,
  type PrimaryDistributorIdentity,
  type PrimaryOrgNode,
  type PrimaryConcernMembership,
  type PrimaryDepot,
  type ResolvePrimaryDistributorAccessInput,
} from './primaryDistributorAccess';

const tenant = { companyId: 'company-a', concernId: 'concern-a' };
const units: PrimaryOrgNode[] = [
  { id: 'zone-a', ...tenant, parentId: null, unitType: 'zone', active: true },
  { id: 'division-a', ...tenant, parentId: 'zone-a', unitType: 'division', active: true },
  { id: 'region-a', ...tenant, parentId: 'division-a', unitType: 'region', active: true },
  { id: 'area-a', ...tenant, parentId: 'region-a', unitType: 'asm_area', active: true },
  { id: 'db-a', ...tenant, parentId: 'area-a', unitType: 'db_point', active: true },
];
const distributor: PrimaryDistributorIdentity = {
  id: 'distributor-a',
  authUserId: 'user-a',
  ...tenant,
  active: true,
  divisionId: 'division-a',
  regionId: 'region-a',
  areaId: 'area-a',
  dbPointId: 'db-a',
  locationDbPointId: 'db-a',
  assignedDepotId: 'depot-a',
};
const membership: PrimaryConcernMembership = {
  userId: 'user-a',
  ...tenant,
  active: true,
};
const depot: PrimaryDepot = { id: 'depot-a', ...tenant, active: true };
const fixture = (): ResolvePrimaryDistributorAccessInput => ({
  authUserId: 'user-a',
  distributors: [distributor],
  memberships: [membership],
  orgUnits: units,
  depots: [depot],
});

describe('Primary Distributor server authorization contract', () => {
  it('resolves only the authenticated Distributor own DB Point and assigned Depot', () => {
    expect(resolvePrimaryDistributorAccess(fixture())).toEqual({
      authorized: true,
      distributorId: 'distributor-a',
      ...tenant,
      divisionId: 'division-a',
      regionId: 'region-a',
      areaId: 'area-a',
      dbPointId: 'db-a',
      depotId: 'depot-a',
    });
  });

  it('denies missing authentication and duplicate Distributor identities', () => {
    expect(resolvePrimaryDistributorAccess({ ...fixture(), authUserId: null })).toMatchObject({
      authorized: false, reason: 'unauthenticated',
    });
    expect(resolvePrimaryDistributorAccess({
      ...fixture(), distributors: [distributor, { ...distributor, id: 'distributor-b' }],
    })).toMatchObject({ authorized: false, reason: 'distributor_identity_missing_or_ambiguous' });
  });

  it('requires exact active Company and Concern membership', () => {
    expect(resolvePrimaryDistributorAccess({ ...fixture(), memberships: [] })).toMatchObject({
      authorized: false, reason: 'tenant_membership_missing_or_ambiguous',
    });
    expect(resolvePrimaryDistributorAccess({
      ...fixture(), memberships: [{ ...membership, concernId: 'concern-b' }],
    })).toMatchObject({ authorized: false, reason: 'tenant_membership_missing_or_ambiguous' });
  });

  it('rejects a broken hierarchy parent chain or cross-tenant unit', () => {
    expect(resolvePrimaryDistributorAccess({
      ...fixture(), orgUnits: units.map((unit) => unit.id === 'db-a' ? { ...unit, parentId: 'region-a' } : unit),
    })).toMatchObject({ authorized: false, reason: 'organization_chain_invalid' });
    expect(resolvePrimaryDistributorAccess({
      ...fixture(), orgUnits: units.map((unit) => unit.id === 'area-a' ? { ...unit, concernId: 'concern-b' } : unit),
    })).toMatchObject({ authorized: false, reason: 'organization_chain_invalid' });
  });

  it('requires the Distributor Location to point to its canonical DB Point', () => {
    expect(resolvePrimaryDistributorAccess({
      ...fixture(), distributors: [{ ...distributor, locationDbPointId: 'db-other' }],
    })).toMatchObject({ authorized: false, reason: 'location_db_point_mismatch' });
  });

  it('requires one active Depot in the same Company and Concern', () => {
    expect(resolvePrimaryDistributorAccess({ ...fixture(), depots: [] })).toMatchObject({
      authorized: false, reason: 'depot_missing_or_inactive',
    });
    expect(resolvePrimaryDistributorAccess({
      ...fixture(), depots: [{ ...depot, concernId: 'concern-b' }],
    })).toMatchObject({ authorized: false, reason: 'depot_tenant_mismatch' });
  });
});

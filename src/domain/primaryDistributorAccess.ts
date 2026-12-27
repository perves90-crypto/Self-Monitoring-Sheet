export interface PrimaryTenantPair {
  companyId: string;
  concernId: string;
}

export interface PrimaryOrgNode extends PrimaryTenantPair {
  id: string;
  parentId: string | null;
  unitType: 'zone' | 'division' | 'region' | 'asm_area' | 'db_point' | 'so';
  active: boolean;
}

export interface PrimaryDistributorIdentity extends PrimaryTenantPair {
  id: string;
  authUserId: string;
  active: boolean;
  divisionId: string;
  regionId: string;
  areaId: string;
  dbPointId: string;
  locationDbPointId: string;
  assignedDepotId: string;
}

export interface PrimaryConcernMembership extends PrimaryTenantPair {
  userId: string;
  active: boolean;
}

export interface PrimaryDepot extends PrimaryTenantPair {
  id: string;
  active: boolean;
}

export interface ResolvePrimaryDistributorAccessInput {
  authUserId: string | null;
  distributors: PrimaryDistributorIdentity[];
  memberships: PrimaryConcernMembership[];
  orgUnits: PrimaryOrgNode[];
  depots: PrimaryDepot[];
}

export type PrimaryDistributorAccessFailure =
  | 'unauthenticated'
  | 'distributor_identity_missing_or_ambiguous'
  | 'distributor_inactive'
  | 'tenant_membership_missing_or_ambiguous'
  | 'organization_chain_invalid'
  | 'location_db_point_mismatch'
  | 'depot_missing_or_inactive'
  | 'depot_tenant_mismatch';

export type PrimaryDistributorAccessResult =
  | {
      authorized: true;
      distributorId: string;
      companyId: string;
      concernId: string;
      divisionId: string;
      regionId: string;
      areaId: string;
      dbPointId: string;
      depotId: string;
    }
  | { authorized: false; reason: PrimaryDistributorAccessFailure };

const denied = (reason: PrimaryDistributorAccessFailure): PrimaryDistributorAccessResult => ({
  authorized: false,
  reason,
});

/**
 * Pure, fail-closed authorization contract for a Distributor/DB actor.
 * The Edge Function must supply rows obtained using the verified JWT actor;
 * this helper does not authenticate, query Supabase, or grant permissions.
 */
export function resolvePrimaryDistributorAccess(
  input: ResolvePrimaryDistributorAccessInput,
): PrimaryDistributorAccessResult {
  const userId = input.authUserId?.trim();
  if (!userId) return denied('unauthenticated');

  const identities = input.distributors.filter((row) => row.authUserId === userId);
  if (identities.length !== 1) return denied('distributor_identity_missing_or_ambiguous');

  const distributor = identities[0];
  if (!distributor.active) return denied('distributor_inactive');

  const memberships = input.memberships.filter(
    (row) =>
      row.userId === userId &&
      row.active &&
      row.companyId === distributor.companyId &&
      row.concernId === distributor.concernId,
  );
  if (memberships.length !== 1) return denied('tenant_membership_missing_or_ambiguous');

  const units = new Map(input.orgUnits.map((unit) => [unit.id, unit]));
  const division = units.get(distributor.divisionId);
  const region = units.get(distributor.regionId);
  const area = units.get(distributor.areaId);
  const dbPoint = units.get(distributor.dbPointId);
  if (!division || !region || !area || !dbPoint) return denied('organization_chain_invalid');

  const chain = [division, region, area, dbPoint];
  if (
    chain.some(
      (unit) =>
        !unit.active ||
        unit.companyId !== distributor.companyId ||
        unit.concernId !== distributor.concernId,
    ) ||
    division.unitType !== 'division' ||
    region.unitType !== 'region' ||
    area.unitType !== 'asm_area' ||
    dbPoint.unitType !== 'db_point' ||
    !division.parentId ||
    !region.parentId ||
    !area.parentId ||
    region.parentId !== division.id ||
    area.parentId !== region.id ||
    dbPoint.parentId !== area.id
  ) {
    return denied('organization_chain_invalid');
  }

  const zone = units.get(division.parentId);
  if (
    !zone ||
    !zone.active ||
    zone.unitType !== 'zone' ||
    zone.parentId !== null ||
    zone.companyId !== distributor.companyId ||
    zone.concernId !== distributor.concernId
  ) {
    return denied('organization_chain_invalid');
  }

  if (distributor.locationDbPointId !== dbPoint.id) {
    return denied('location_db_point_mismatch');
  }

  const depotMatches = input.depots.filter((depot) => depot.id === distributor.assignedDepotId);
  if (depotMatches.length !== 1 || !depotMatches[0].active) {
    return denied('depot_missing_or_inactive');
  }
  if (
    depotMatches[0].companyId !== distributor.companyId ||
    depotMatches[0].concernId !== distributor.concernId
  ) {
    return denied('depot_tenant_mismatch');
  }

  return {
    authorized: true,
    distributorId: distributor.id,
    companyId: distributor.companyId,
    concernId: distributor.concernId,
    divisionId: division.id,
    regionId: region.id,
    areaId: area.id,
    dbPointId: dbPoint.id,
    depotId: depotMatches[0].id,
  };
}

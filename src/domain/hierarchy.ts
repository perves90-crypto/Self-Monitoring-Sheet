export type OrgUnitType = 'zone' | 'region' | 'asm_area' | 'db_point' | 'so';
export type UserRole = 'so' | 'asm' | 'region_manager' | 'zone_manager' | 'national_admin' | 'system_admin';

export interface OrgUnit {
  id: string;
  parent_id: string | null;
  unit_type: OrgUnitType;
  code: string;
  name: string;
  is_active: boolean;
}

export interface HierarchyOption extends Pick<OrgUnit, 'id' | 'code' | 'name' | 'unit_type'> {}

export interface UserScope {
  role: UserRole;
  org_unit_id: string | null;
}

export const hierarchyChildType: Record<Exclude<OrgUnitType, 'zone'>, OrgUnitType> = {
  region: 'zone',
  asm_area: 'region',
  db_point: 'asm_area',
  so: 'db_point'
};

export function nextChildType(type: OrgUnitType): OrgUnitType | null {
  switch (type) {
    case 'zone': return 'region';
    case 'region': return 'asm_area';
    case 'asm_area': return 'db_point';
    case 'db_point': return 'so';
    case 'so': return null;
  }
}

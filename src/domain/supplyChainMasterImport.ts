export type SupplyChainImportSheet = { name: string; rows: Record<string, string>[] };

const read = (row: Record<string, string>, header: string) =>
  row[header.toLowerCase().replace(/[^a-z0-9]/g, '')] || '';
const asBoolean = (value: string) => !value || ['yes', 'true', '1'].includes(value.trim().toLowerCase());

export function buildSupplyChainMasterImportPayload(sheets: SupplyChainImportSheet[]) {
  const rows = (name: string) => sheets.find(sheet => sheet.name === name)?.rows || [];
  return {
    depots: rows('Central Depots').map(row => ({
      code: read(row, 'Depot Code'),
      name: read(row, 'Depot Name'),
      address: read(row, 'Depot Address'),
      active: asBoolean(read(row, 'Active'))
    })),
    factories: rows('Factories').map(row => ({
      code: read(row, 'Factory Code'),
      name: read(row, 'Factory Name'),
      address: read(row, 'Factory Address'),
      active: asBoolean(read(row, 'Active'))
    })),
    distributors: rows('Distributor Master').map(row => ({
      code: read(row, 'Distributor Code'),
      name: read(row, 'DB Name'),
      depot_code: read(row, 'Assigned Depot Code'),
      db_point_area: read(row, 'DB Point Area'),
      db_id: read(row, 'DB ID'),
      address: read(row, 'DB Address'),
      mobile_number: read(row, 'DB Mobile Number'),
      login_id: read(row, 'Login ID'),
      active: asBoolean(read(row, 'Active'))
    })),
    assignments: rows('Role Assignments').map(row => ({
      employee_id: read(row, 'Employee ID'),
      role: read(row, 'Supply Chain Role').toLowerCase(),
      org_unit_type: read(row, 'Org Unit Type').toLowerCase(),
      org_unit_code: read(row, 'Org Unit Code'),
      location_code: read(row, 'Location Code'),
      primary: asBoolean(read(row, 'Primary Assignment')),
      active: asBoolean(read(row, 'Active'))
    }))
  };
}

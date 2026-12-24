import { describe, expect, it } from 'vitest';
import { buildSupplyChainMasterImportPayload } from './supplyChainMasterImport';

describe('buildSupplyChainMasterImportPayload', () => {
  it('maps workbook rows to the Phase 33 RPC contract and converts YES/NO flags to booleans', () => {
    const payload = buildSupplyChainMasterImportPayload([
      { name: 'Central Depots', rows: [{ depotcode: 'DEP-JSR', depotname: 'Jashore Central Depot', depotaddress: 'Jashore', active: 'YES' }] },
      { name: 'Factories', rows: [{ factorycode: 'FAC-01', factoryname: 'Factory One', factoryaddress: 'Khulna', active: 'NO' }] },
      { name: 'Distributor Master', rows: [{ division: 'Khulna', region: 'Jashore', area: 'Jashore', dbpointarea: 'Jashore DB Area', assigneddepotcode: 'DEP-JSR', dbid: 'DB-01', dbname: 'Distributor One', dbaddress: 'Town', dbmobilenumber: '01700000000', loginid: 'db01', distributorcode: 'DST-01', active: 'YES' }] },
      { name: 'Role Assignments', rows: [{ employeeid: '5206', employeename: 'Employee One', supplychainrole: 'ASM', orgunittype: 'AREA', orgunitcode: 'AREA-01', locationcode: '', primaryassignment: 'YES', active: 'NO' }] }
    ]);
    expect(payload.depots[0]).toEqual({ code: 'DEP-JSR', name: 'Jashore Central Depot', address: 'Jashore', active: true });
    expect(payload.factories[0].active).toBe(false);
    expect(payload.distributors[0]).toEqual({
      code: 'DST-01', name: 'Distributor One', depot_code: 'DEP-JSR', db_point_area: 'Jashore DB Area',
      db_id: 'DB-01', address: 'Town', mobile_number: '01700000000', login_id: 'db01', active: true
    });
    expect(payload.assignments[0]).toEqual({
      employee_id: '5206', role: 'asm', org_unit_type: 'area', org_unit_code: 'AREA-01',
      location_code: '', primary: true, active: false
    });
  });

  it('defaults blank Active and Primary Assignment flags to true, matching the workbook convention', () => {
    const payload = buildSupplyChainMasterImportPayload([
      { name: 'Central Depots', rows: [{ depotcode: 'DEP-JSR', depotname: 'Jashore Central Depot' }] },
      { name: 'Factories', rows: [] },
      { name: 'Distributor Master', rows: [] },
      { name: 'Role Assignments', rows: [{ employeeid: '5206', supplychainrole: 'finance' }] }
    ]);
    expect(payload.depots[0].active).toBe(true);
    expect(payload.assignments[0].primary).toBe(true);
    expect(payload.assignments[0].active).toBe(true);
  });
});

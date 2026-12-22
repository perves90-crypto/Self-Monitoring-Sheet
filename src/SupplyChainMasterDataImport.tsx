import { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import * as XLSX from 'xlsx';

type DataRow = Record<string, string>;
type ParsedSheet = { name: string; rows: DataRow[] };
type Issue = { sheet: string; row: number; message: string; severity: 'error' | 'warning' };

const depotHeaders = ['Depot Code', 'Depot Name', 'Depot Address', 'Active'];
const factoryHeaders = ['Factory Code', 'Factory Name', 'Factory Address', 'Active'];
const distributorHeaders = [
  'Division', 'Region', 'Area', 'DB Point Area', 'Assigned Depot Code',
  'DB ID', 'DB Name', 'DB Address', 'DB Mobile Number', 'Login ID', 'Distributor Code', 'Active'
];
const roleHeaders = ['Employee ID', 'Employee Name', 'Existing Designation', 'Supply Chain Role', 'Org Unit Type', 'Org Unit Code', 'Location Code', 'Primary Assignment', 'Active'];
const depotNames = [
  'Jashore Central Depot',
  'Mymensingh Central Depot',
  'Chittagong Central Depot',
  'Bogura Central Depot',
  'Faridpur Central Depot',
  'Rangpur Central Depot',
  'Dhaka Warehouse Central Depot'
];
const allowedOrgTypes = ['zone', 'division', 'region', 'area', 'db_point_area', 'db_point', 'so'];
const allowedRoles = ['primary', 'distributor', 'asm', 'rsm', 'admin_department', 'order_management', 'finance', 'distribution_manager', 'depot'];

const normalize = (value: unknown) => String(value ?? '').trim();
const keyOf = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const toRows = (sheet: XLSX.WorkSheet): DataRow[] => XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false })
  .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [keyOf(key), normalize(value)])) as DataRow)
  .filter(row => Object.values(row).some(Boolean));
const read = (row: DataRow, header: string) => row[keyOf(header)] || '';
const makeSheet = (rows: Record<string, unknown>[], widths: number[]) => {
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet['!cols'] = widths.map(wch => ({ wch }));
  sheet['!autofilter'] = { ref: sheet['!ref'] || 'A1' };
  sheet['!freeze'] = { xSplit: 0, ySplit: 1, topLeftCell: 'A2', activePane: 'bottomLeft', state: 'frozen' };
  return sheet;
};

function downloadTemplate() {
  const workbook = XLSX.utils.book_new();
  const instructions = [
    { Section: 'Purpose', Details: 'Prepare the Factory, Central Depot, Distributor and employee role master data. Upload is validation and preview only; it does not write to the live database.' },
    { Section: 'Central Depots sheet', Details: 'The seven requested Central Depots are prefilled. Review the suggested Depot Codes and edit them only if your official codes are different. Keep all seven depots.' },
    { Section: 'Organization Structure sheet', Details: 'Enter the actual Zone, Division, Region, Area and DB Point Area hierarchy. Use unique Unit Codes and the exact Parent Unit Code.' },
    { Section: 'SKU Master sheet', Details: 'Enter each active SKU once using its official code, name, category, subcategory, unit and pieces per carton.' },
    { Section: 'Opening Stock sheet', Details: 'Enter verified stock by location, SKU and batch. Keep production date, expiry date and carton quantity accurate.' },
    { Section: 'Production History sheet', Details: 'Optionally enter production history by Factory, SKU and Batch. Do not duplicate quantities already included in Opening Stock.' },
    { Section: 'Factories sheet', Details: 'Add one row for every Factory with its official unique Factory Code, name and address.' },
    { Section: 'Factory supply rule', Details: 'Every active Factory is allowed to send products to every active Central Depot. No restrictive Factory-to-Depot mapping is required.' },
    { Section: 'Distributor Master sheet', Details: 'Add one row per Distributor. Each Distributor must have exactly one Assigned Depot Code. That is the default and only depot for normal demand and delivery.' },
    { Section: 'Organization fields', Details: 'Fill Division, Region, Area and DB Point Area exactly as maintained in the organization master.' },
    { Section: 'Distributor identity', Details: 'DB ID, DB Name, DB Address, DB Mobile Number, Login ID and Distributor Code are required. Distributor Code must be globally unique.' },
    { Section: 'Alternate Depot Assignment', Details: 'A different Depot may be selected for an individual demand only by Distribution Management, with a reason and audit history. This exception does not change the Distributor permanent Assigned Depot.' },
    { Section: 'Challan Number', Details: 'The system-generated challan will append the Distributor Code in parentheses after the challan number, for example CH-2026-000001 (JSR001). The example is illustrative only.' },
    { Section: 'Role Assignments sheet', Details: 'Use Employee ID exactly as shown in Team Management. Supply Chain Role must use one of the allowed values listed in this sheet.' },
    { Section: 'Location Code in Role Assignments', Details: 'For a distributor role, enter the matching Distributor Code. For a depot role, enter the matching Depot Code.' },
    { Section: 'Sample rows', Details: 'Rows containing SAMPLE- are fictional examples. Replace or delete them before submitting real data.' },
    { Section: 'Upload process', Details: 'Upload the completed workbook here for validation and preview. Also attach the completed workbook in your ChatGPT conversation for data review before any implementation.' },
    { Section: 'Security', Details: 'Do not include passwords, bank account numbers, bank slips, NID numbers or other sensitive personal/payment information.' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(instructions, [27, 118]), 'Instructions');

  const depots = [
    { 'Depot Code': 'DEP-JSR', 'Depot Name': depotNames[0], 'Depot Address': '', Active: 'YES' },
    { 'Depot Code': 'DEP-MYM', 'Depot Name': depotNames[1], 'Depot Address': '', Active: 'YES' },
    { 'Depot Code': 'DEP-CTG', 'Depot Name': depotNames[2], 'Depot Address': '', Active: 'YES' },
    { 'Depot Code': 'DEP-BOG', 'Depot Name': depotNames[3], 'Depot Address': '', Active: 'YES' },
    { 'Depot Code': 'DEP-FAR', 'Depot Name': depotNames[4], 'Depot Address': '', Active: 'YES' },
    { 'Depot Code': 'DEP-RNG', 'Depot Name': depotNames[5], 'Depot Address': '', Active: 'YES' },
    { 'Depot Code': 'DEP-DHK', 'Depot Name': depotNames[6], 'Depot Address': '', Active: 'YES' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(depots, [18, 36, 52, 12]), 'Central Depots');

  const factories = [
    { 'Factory Code': 'SAMPLE-FAC-001', 'Factory Name': 'SAMPLE Factory Name', 'Factory Address': 'SAMPLE Address', Active: 'YES' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(factories, [22, 34, 52, 12]), 'Factories');

  const distributors = [
    {
      Division: 'SAMPLE Division', Region: 'SAMPLE Region', Area: 'SAMPLE Area', 'DB Point Area': 'SAMPLE DB Point Area',
      'Assigned Depot Code': 'DEP-JSR', 'DB ID': 'SAMPLE-DB-001', 'DB Name': 'SAMPLE Distributor Name',
      'DB Address': 'SAMPLE Address', 'DB Mobile Number': '01XXXXXXXXX', 'Login ID': 'SAMPLE-LOGIN-001',
      'Distributor Code': 'SAMPLE-DIST-001', Active: 'YES'
    }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(distributors, [20, 22, 22, 26, 22, 18, 30, 48, 22, 22, 22, 12]), 'Distributor Master');

  const assignments = [
    { 'Employee ID': 'SAMPLE-EMP-ASM', 'Employee Name': 'SAMPLE ASM Name', 'Existing Designation': 'ASM', 'Supply Chain Role': 'asm', 'Org Unit Type': 'area', 'Org Unit Code': 'SAMPLE-AREA-001', 'Location Code': '', 'Primary Assignment': 'YES', Active: 'YES' },
    { 'Employee ID': 'SAMPLE-EMP-DIST', 'Employee Name': 'SAMPLE Distributor User', 'Existing Designation': 'Distributor', 'Supply Chain Role': 'distributor', 'Org Unit Type': '', 'Org Unit Code': '', 'Location Code': 'SAMPLE-DIST-001', 'Primary Assignment': 'YES', Active: 'YES' },
    { 'Employee ID': 'SAMPLE-EMP-FIN', 'Employee Name': 'SAMPLE Finance User', 'Existing Designation': 'Finance', 'Supply Chain Role': 'finance', 'Org Unit Type': '', 'Org Unit Code': '', 'Location Code': '', 'Primary Assignment': 'YES', Active: 'YES' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(assignments, [18, 28, 24, 24, 20, 22, 22, 20, 12]), 'Role Assignments');

  const organization = [
    { 'Unit Type': 'zone', 'Unit Code': 'SAMPLE-ZONE-001', 'Unit Name': 'SAMPLE Zone', 'Parent Unit Code': '', Active: 'YES' },
    { 'Unit Type': 'division', 'Unit Code': 'SAMPLE-DIV-001', 'Unit Name': 'SAMPLE Division', 'Parent Unit Code': 'SAMPLE-ZONE-001', Active: 'YES' },
    { 'Unit Type': 'region', 'Unit Code': 'SAMPLE-REG-001', 'Unit Name': 'SAMPLE Region', 'Parent Unit Code': 'SAMPLE-DIV-001', Active: 'YES' },
    { 'Unit Type': 'area', 'Unit Code': 'SAMPLE-AREA-001', 'Unit Name': 'SAMPLE Area', 'Parent Unit Code': 'SAMPLE-REG-001', Active: 'YES' },
    { 'Unit Type': 'db_point_area', 'Unit Code': 'SAMPLE-DBPA-001', 'Unit Name': 'SAMPLE DB Point Area', 'Parent Unit Code': 'SAMPLE-AREA-001', Active: 'YES' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(organization, [20, 24, 34, 26, 12]), 'Organization Structure');

  const skus = [
    { 'SKU Code': 'SAMPLE-SKU-001', 'SKU Name': 'SAMPLE Product 500g', Category: 'SAMPLE Category', Subcategory: 'SAMPLE Subcategory', UOM: 'Carton', 'Pieces Per Carton': 12, Active: 'YES' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(skus, [20, 34, 26, 28, 14, 22, 12]), 'SKU Master');

  const openingStock = [
    { 'Location Type': 'depot', 'Location Code': 'DEP-JSR', 'SKU Code': 'SAMPLE-SKU-001', 'Batch Number': 'SAMPLE-BATCH-001', 'Production Date': '2026-01-01', 'Expiry Date': '2026-12-31', 'Opening Cartons': 100, Remarks: 'SAMPLE ONLY — replace with verified physical stock' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(openingStock, [18, 22, 20, 24, 20, 20, 20, 58]), 'Opening Stock');

  const production = [
    { 'Factory Code': 'SAMPLE-FAC-001', 'SKU Code': 'SAMPLE-SKU-001', 'Batch Number': 'SAMPLE-BATCH-002', 'Production Date': '2026-01-02', 'Expiry Date': '2026-12-31', 'Production Cartons': 250, Remarks: 'SAMPLE ONLY — do not duplicate in Opening Stock' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(production, [22, 20, 24, 20, 20, 22, 58]), 'Production History');

  XLSX.writeFile(workbook, 'Supply_Chain_Master_Data_Import_Sample.xlsx');
}

function validateSheets(sheets: ParsedSheet[]): Issue[] {
  const issues: Issue[] = [];
  const depots = sheets.find(sheet => sheet.name === 'Central Depots');
  const factories = sheets.find(sheet => sheet.name === 'Factories');
  const distributors = sheets.find(sheet => sheet.name === 'Distributor Master');
  const assignments = sheets.find(sheet => sheet.name === 'Role Assignments');
  const organization = sheets.find(sheet => sheet.name === 'Organization Structure');
  const skus = sheets.find(sheet => sheet.name === 'SKU Master');
  const openingStock = sheets.find(sheet => sheet.name === 'Opening Stock');
  const production = sheets.find(sheet => sheet.name === 'Production History');
  const required = [
    ['Central Depots', depots], ['Factories', factories],
    ['Distributor Master', distributors], ['Role Assignments', assignments]
  ] as const;
  required.forEach(([name, sheet]) => {
    if (!sheet) issues.push({ sheet: name, row: 1, message: 'Required worksheet is missing. Download and use the current sample template.', severity: 'error' });
  });
  if (!depots || !factories || !distributors || !assignments) return issues;

  const depotCodes = new Set<string>();
  const depotNameSet = new Set<string>();
  depots.rows.forEach((row, index) => {
    const rowNo = index + 2;
    const code = read(row, 'Depot Code');
    const name = read(row, 'Depot Name');
    if (!code || !name) issues.push({ sheet: 'Central Depots', row: rowNo, message: 'Depot Code and Depot Name are required.', severity: 'error' });
    if (code && depotCodes.has(code.toLowerCase())) issues.push({ sheet: 'Central Depots', row: rowNo, message: 'Duplicate Depot Code.', severity: 'error' });
    if (code) depotCodes.add(code.toLowerCase());
    if (name) depotNameSet.add(name.toLowerCase());
    if (read(row, 'Active') && !['yes', 'no'].includes(read(row, 'Active').toLowerCase())) issues.push({ sheet: 'Central Depots', row: rowNo, message: 'Active must be YES or NO.', severity: 'error' });
  });
  depotNames.forEach(name => {
    if (!depotNameSet.has(name.toLowerCase())) issues.push({ sheet: 'Central Depots', row: 1, message: 'Required Central Depot is missing: ' + name + '.', severity: 'error' });
  });

  const factoryCodes = new Set<string>();
  factories.rows.forEach((row, index) => {
    const rowNo = index + 2;
    const code = read(row, 'Factory Code');
    const name = read(row, 'Factory Name');
    if (!code || !name) issues.push({ sheet: 'Factories', row: rowNo, message: 'Factory Code and Factory Name are required.', severity: 'error' });
    if (code && factoryCodes.has(code.toLowerCase())) issues.push({ sheet: 'Factories', row: rowNo, message: 'Duplicate Factory Code.', severity: 'error' });
    if (code) factoryCodes.add(code.toLowerCase());
    if (code.toUpperCase().startsWith('SAMPLE-')) issues.push({ sheet: 'Factories', row: rowNo, message: 'Replace this fictional SAMPLE row with real Factory data or delete it.', severity: 'warning' });
  });

  const dbIds = new Set<string>();
  const distributorCodes = new Set<string>();
  const loginIds = new Set<string>();
  distributors.rows.forEach((row, index) => {
    const rowNo = index + 2;
    const code = read(row, 'Distributor Code');
    const dbId = read(row, 'DB ID');
    const loginId = read(row, 'Login ID');
    const depotCode = read(row, 'Assigned Depot Code');
    const requiredFields = ['Division', 'Region', 'Area', 'DB Point Area', 'Assigned Depot Code', 'DB ID', 'DB Name', 'DB Address', 'DB Mobile Number', 'Login ID', 'Distributor Code'];
    requiredFields.forEach(field => {
      if (!read(row, field)) issues.push({ sheet: 'Distributor Master', row: rowNo, message: field + ' is required.', severity: 'error' });
    });
    if (code && distributorCodes.has(code.toLowerCase())) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Duplicate Distributor Code.', severity: 'error' });
    if (code) distributorCodes.add(code.toLowerCase());
    if (dbId && dbIds.has(dbId.toLowerCase())) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Duplicate DB ID.', severity: 'error' });
    if (dbId) dbIds.add(dbId.toLowerCase());
    if (loginId && loginIds.has(loginId.toLowerCase())) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Duplicate Login ID.', severity: 'error' });
    if (loginId) loginIds.add(loginId.toLowerCase());
    if (depotCode && !depotCodes.has(depotCode.toLowerCase())) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Assigned Depot Code does not exist in Central Depots.', severity: 'error' });
    if (read(row, 'Active') && !['yes', 'no'].includes(read(row, 'Active').toLowerCase())) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Active must be YES or NO.', severity: 'error' });
    if (code.toUpperCase().startsWith('SAMPLE-') || dbId.toUpperCase().startsWith('SAMPLE-')) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Replace this fictional SAMPLE row with real Distributor data or delete it.', severity: 'warning' });
  });

  const employeeIds = new Set<string>();
  assignments.rows.forEach((row, index) => {
    const rowNo = index + 2;
    const employeeId = read(row, 'Employee ID');
    const role = read(row, 'Supply Chain Role').toLowerCase();
    const locationCode = read(row, 'Location Code');
    const orgType = read(row, 'Org Unit Type').toLowerCase();
    const orgCode = read(row, 'Org Unit Code');
    if (!employeeId || !role) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Employee ID and Supply Chain Role are required.', severity: 'error' });
    if (employeeId && employeeIds.has(employeeId.toLowerCase())) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Duplicate Employee ID. Keep one active primary role per employee in this template.', severity: 'error' });
    if (employeeId) employeeIds.add(employeeId.toLowerCase());
    if (role && !allowedRoles.includes(role)) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Supply Chain Role is not in the approved role list.', severity: 'error' });
    if (role === 'distributor' && !distributorCodes.has(locationCode.toLowerCase())) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Distributor role Location Code must match a Distributor Code in Distributor Master.', severity: 'error' });
    if (role === 'depot' && !depotCodes.has(locationCode.toLowerCase())) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Depot role Location Code must match a Depot Code in Central Depots.', severity: 'error' });
    if (!!orgType !== !!orgCode) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Org Unit Type and Org Unit Code must be supplied together.', severity: 'error' });
    if (orgType && !allowedOrgTypes.includes(orgType)) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Unknown Org Unit Type.', severity: 'error' });
    if (['primary', 'asm', 'rsm'].includes(role) && !orgCode) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Add the correct organization scope for this role before final setup.', severity: 'warning' });
    if (employeeId.toUpperCase().startsWith('SAMPLE-')) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Replace this fictional SAMPLE row with a real employee or delete it.', severity: 'warning' });
  });
  const checkUnique = (rows: DataRow[], sheetName: string, field: string, label: string) => {
    const seen = new Set<string>();
    rows.forEach((row, index) => {
      const value = read(row, field);
      if (!value) issues.push({ sheet: sheetName, row: index + 2, message: label + ' is required.', severity: 'error' });
      else if (seen.has(value.toLowerCase())) issues.push({ sheet: sheetName, row: index + 2, message: 'Duplicate ' + label + '.', severity: 'error' });
      if (value) seen.add(value.toLowerCase());
    });
  };
  if (organization) {
    checkUnique(organization.rows, 'Organization Structure', 'Unit Code', 'Unit Code');
    organization.rows.forEach((row, index) => {
      const type = read(row, 'Unit Type').toLowerCase();
      if (!['zone', 'division', 'region', 'area', 'db_point_area'].includes(type)) issues.push({ sheet: 'Organization Structure', row: index + 2, message: 'Invalid organization Unit Type.', severity: 'error' });
      if (!read(row, 'Unit Name')) issues.push({ sheet: 'Organization Structure', row: index + 2, message: 'Unit Name is required.', severity: 'error' });
      if (type !== 'zone' && !read(row, 'Parent Unit Code')) issues.push({ sheet: 'Organization Structure', row: index + 2, message: 'Parent Unit Code is required below Zone level.', severity: 'error' });
      if (read(row, 'Unit Code').toUpperCase().startsWith('SAMPLE-')) issues.push({ sheet: 'Organization Structure', row: index + 2, message: 'Replace this fictional SAMPLE row or delete it.', severity: 'warning' });
    });
  }
  if (skus) {
    checkUnique(skus.rows, 'SKU Master', 'SKU Code', 'SKU Code');
    skus.rows.forEach((row, index) => {
      ['SKU Name', 'Category', 'Subcategory', 'UOM', 'Pieces Per Carton'].forEach(field => {
        if (!read(row, field)) issues.push({ sheet: 'SKU Master', row: index + 2, message: field + ' is required.', severity: 'error' });
      });
      if (Number(read(row, 'Pieces Per Carton')) <= 0) issues.push({ sheet: 'SKU Master', row: index + 2, message: 'Pieces Per Carton must be greater than zero.', severity: 'error' });
      if (read(row, 'SKU Code').toUpperCase().startsWith('SAMPLE-')) issues.push({ sheet: 'SKU Master', row: index + 2, message: 'Replace this fictional SAMPLE row or delete it.', severity: 'warning' });
    });
  }
  const depotCodeSet = new Set(depots.rows.map(row => read(row, 'Depot Code').toLowerCase()));
  const factoryCodeSet = new Set(factories.rows.map(row => read(row, 'Factory Code').toLowerCase()));
  const skuCodeSet = new Set((skus?.rows || []).map(row => read(row, 'SKU Code').toLowerCase()));
  if (openingStock) openingStock.rows.forEach((row, index) => {
    const type = read(row, 'Location Type').toLowerCase();
    const location = read(row, 'Location Code').toLowerCase();
    if (!['factory', 'depot', 'distributor'].includes(type)) issues.push({ sheet: 'Opening Stock', row: index + 2, message: 'Location Type must be factory, depot or distributor.', severity: 'error' });
    if (!read(row, 'Batch Number') || !read(row, 'SKU Code') || !read(row, 'Opening Cartons')) issues.push({ sheet: 'Opening Stock', row: index + 2, message: 'Batch Number, SKU Code and Opening Cartons are required.', severity: 'error' });
    if (type === 'depot' && !depotCodeSet.has(location)) issues.push({ sheet: 'Opening Stock', row: index + 2, message: 'Location Code does not match a Central Depot.', severity: 'error' });
    if (type === 'factory' && !factoryCodeSet.has(location)) issues.push({ sheet: 'Opening Stock', row: index + 2, message: 'Location Code does not match a Factory.', severity: 'error' });
    if (skus && !skuCodeSet.has(read(row, 'SKU Code').toLowerCase())) issues.push({ sheet: 'Opening Stock', row: index + 2, message: 'SKU Code does not match SKU Master.', severity: 'error' });
    if (Number(read(row, 'Opening Cartons')) < 0) issues.push({ sheet: 'Opening Stock', row: index + 2, message: 'Opening Cartons cannot be negative.', severity: 'error' });
  });
  if (production) production.rows.forEach((row, index) => {
    if (!factoryCodeSet.has(read(row, 'Factory Code').toLowerCase())) issues.push({ sheet: 'Production History', row: index + 2, message: 'Factory Code does not match Factories.', severity: 'error' });
    if (skus && !skuCodeSet.has(read(row, 'SKU Code').toLowerCase())) issues.push({ sheet: 'Production History', row: index + 2, message: 'SKU Code does not match SKU Master.', severity: 'error' });
    ['Batch Number', 'Production Date', 'Expiry Date', 'Production Cartons'].forEach(field => {
      if (!read(row, field)) issues.push({ sheet: 'Production History', row: index + 2, message: field + ' is required.', severity: 'error' });
    });
    if (Number(read(row, 'Production Cartons')) <= 0) issues.push({ sheet: 'Production History', row: index + 2, message: 'Production Cartons must be greater than zero.', severity: 'error' });
  });
  return issues;
}

export default function SupplyChainMasterDataImport() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const errorCount = useMemo(() => issues.filter(issue => issue.severity === 'error').length, [issues]);
  const warningCount = useMemo(() => issues.filter(issue => issue.severity === 'warning').length, [issues]);

  const handleFile = async (file?: File) => {
    if (!file) return;
    setBusy(true); setNotice(''); setSheets([]); setIssues([]);
    try {
      if (!/\.xlsx?$|\.xls$/i.test(file.name)) throw new Error('Please upload an Excel workbook (.xlsx or .xls).');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const parsed = workbook.SheetNames.map(name => ({ name, rows: toRows(workbook.Sheets[name]) }));
      const required = ['Central Depots', 'Factories', 'Distributor Master', 'Role Assignments'];
      const missing = required.filter(name => !parsed.some(sheet => sheet.name === name));
      if (missing.length) throw new Error('Missing required worksheet(s): ' + missing.join(', ') + '. Please download the latest sample template.');
      const nextIssues = validateSheets(parsed);
      setFileName(file.name); setSheets(parsed); setIssues(nextIssues);
      setNotice('Workbook loaded for review only. No data has been saved or changed in the live system.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Unable to read this workbook.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const sheetConfig = [
    { name: 'Central Depots', headers: depotHeaders },
    { name: 'Factories', headers: factoryHeaders },
    { name: 'Distributor Master', headers: distributorHeaders },
    { name: 'Role Assignments', headers: roleHeaders },
    { name: 'Organization Structure', headers: ['Unit Type', 'Unit Code', 'Unit Name', 'Parent Unit Code', 'Active'] },
    { name: 'SKU Master', headers: ['SKU Code', 'SKU Name', 'Category', 'Subcategory', 'UOM', 'Pieces Per Carton', 'Active'] },
    { name: 'Opening Stock', headers: ['Location Type', 'Location Code', 'SKU Code', 'Batch Number', 'Production Date', 'Expiry Date', 'Opening Cartons', 'Remarks'] },
    { name: 'Production History', headers: ['Factory Code', 'SKU Code', 'Batch Number', 'Production Date', 'Expiry Date', 'Production Cartons', 'Remarks'] }
  ];
  const rowCount = (name: string) => sheets.find(sheet => sheet.name === name)?.rows.length || 0;

  return <section className="supply-chain-register sc-master-import">
    <div className="supply-chain-register-head">
      <div><h3>Supply Chain Master Data Import</h3><p>Prepare Factory, Central Depot, Distributor and employee role mapping before workflow activation.</p></div>
      <button type="button" onClick={downloadTemplate}><Download size={16}/> Download Sample Excel</button>
    </div>
    <div className="supply-chain-notice"><FileSpreadsheet size={18}/><div><strong>Use the updated sample workbook</strong><p>It includes all seven Central Depots, Factory master data, Distributor-to-Depot assignment and employee role assignments. Every Factory can supply every Depot. Each Distributor has one default Depot. Do not enter passwords, bank slips or sensitive personal data.</p></div></div>
    <div className="sc-import-drop">
      <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={event => void handleFile(event.target.files?.[0])} />
      <Upload size={22}/><strong>Upload completed Excel workbook</strong><span>Accepted formats: .xlsx and .xls · Review and validation only</span>
      <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Reading Workbook…' : 'Choose Excel File'}</button>
    </div>
    {notice && <div className={errorCount ? 'supply-chain-error' : 'sc-import-notice'}>{errorCount ? <AlertCircle size={16}/> : <CheckCircle2 size={16}/>} {notice}</div>}
    {fileName && <div className="sc-import-file-name"><FileSpreadsheet size={14}/> Loaded workbook: <strong>{fileName}</strong></div>}
    {sheets.length > 0 && <>
      <div className="sc-import-summary">
        <article><span>CENTRAL DEPOTS</span><strong>{rowCount('Central Depots')}</strong></article>
        <article><span>FACTORIES</span><strong>{rowCount('Factories')}</strong></article>
        <article><span>DISTRIBUTORS</span><strong>{rowCount('Distributor Master')}</strong></article>
        <article><span>ROLE ASSIGNMENTS</span><strong>{rowCount('Role Assignments')}</strong></article>
        <article><span>ORG UNITS</span><strong>{rowCount('Organization Structure')}</strong></article>
        <article><span>SKUs</span><strong>{rowCount('SKU Master')}</strong></article>
        <article><span>OPENING STOCK</span><strong>{rowCount('Opening Stock')}</strong></article>
        <article><span>PRODUCTION ROWS</span><strong>{rowCount('Production History')}</strong></article>
        <article><span>ERRORS</span><strong className={errorCount ? 'sc-import-error-count' : ''}>{errorCount}</strong></article>
        <article><span>WARNINGS</span><strong>{warningCount}</strong></article>
      </div>
      {issues.length > 0 && <div className="sc-import-issues"><h4>Validation Results</h4>{issues.slice(0, 100).map((issue, index) => <p key={index} className={issue.severity}><b>{issue.severity.toUpperCase()}</b> · {issue.sheet} · Row {issue.row}: {issue.message}</p>)}{issues.length > 100 && <small>Showing first 100 of {issues.length} validation messages.</small>}</div>}
      {sheetConfig.map(config => {
        const rows = sheets.find(sheet => sheet.name === config.name)?.rows || [];
        return <div className="sc-import-preview" key={config.name}><h4>{config.name} Preview <small>({rows.length} rows)</small></h4><div className="supply-chain-table-wrap"><table className="supply-chain-table"><thead><tr>{config.headers.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.slice(0, 12).map((row, index) => <tr key={index}>{config.headers.map(header => <td key={header}>{read(row, header) || '—'}</td>)}</tr>)}</tbody></table></div>{rows.length > 12 && <small>Showing first 12 rows.</small>}</div>;
      })}
      <div className="sc-import-footnote"><CheckCircle2 size={15} aria-hidden="true"/> This is a preflight preview only. Importing, creating role assignments or changing database records remains disabled until the data is reviewed and the secure server-side import process is approved.</div>
    </>}
  </section>;
}

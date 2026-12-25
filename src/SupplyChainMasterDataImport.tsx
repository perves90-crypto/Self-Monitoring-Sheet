import { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from './lib/supabase';
import { buildSupplyChainMasterImportPayload } from './domain/supplyChainMasterImport';

type DataRow = Record<string, string>;
type ParsedSheet = { name: string; headers: string[]; rows: DataRow[] };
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
const allowedRoles = ['primary', 'distributor', 'asm', 'rsm', 'admin_department', 'order_management', 'finance', 'distribution_manager', 'depot', 'factory'];

const normalize = (value: unknown) => String(value ?? '').trim();
const keyOf = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const toRows = (sheet: XLSX.WorkSheet): DataRow[] => XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false })
  .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [keyOf(key), normalize(value)])) as DataRow)
  .filter(row => Object.values(row).some(Boolean));
const read = (row: DataRow, header: string) => row[keyOf(header)] || '';
const sheetHeaders = (sheet: XLSX.WorkSheet) => {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  return (matrix[0] || []).map(normalize).filter(Boolean);
};
const yesNo = (value: string) => !value || ['yes', 'no'].includes(value.trim().toLowerCase());
const makeSheet = (rows: Record<string, unknown>[], widths: number[]) => {
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet['!cols'] = widths.map(wch => ({ wch }));
  sheet['!autofilter'] = { ref: sheet['!ref'] || 'A1' };
  sheet['!freeze'] = { xSplit: 0, ySplit: 1, topLeftCell: 'A2', activePane: 'bottomLeft', state: 'frozen' };
  return sheet;
};

function downloadValidationReport(issues: Issue[], fileName: string) {
  const workbook = XLSX.utils.book_new();
  const reportRows = issues.length
    ? issues.map(issue => ({
        Severity: issue.severity.toUpperCase(),
        Worksheet: issue.sheet,
        'Excel Row': issue.row,
        Message: issue.message
      }))
    : [{ Severity: 'PASS', Worksheet: '', 'Excel Row': '', Message: 'No workbook-level validation errors or warnings were found.' }];
  XLSX.utils.book_append_sheet(workbook, makeSheet(reportRows, [14, 26, 14, 100]), 'Validation Report');
  XLSX.writeFile(workbook, 'Supply_Chain_Validation_' + fileName.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') + '.xlsx');
}

function downloadTemplate() {
  const workbook = XLSX.utils.book_new();
  const instructions = [
    { Section: 'Purpose', Details: 'Prepare the Factory, Central Depot, Distributor and employee role master data. Upload is validation and preview only; it does not write to the live database.' },
    { Section: 'Central Depots sheet', Details: 'The seven requested Central Depots are prefilled. Review the suggested Depot Codes and edit them only if your official codes are different. Keep all seven depots.' },
    { Section: 'Factories sheet', Details: 'Add one row for every Factory with its official unique Factory Code, name and address.' },
    { Section: 'Factory supply rule', Details: 'Every active Factory is allowed to send products to every active Central Depot. No restrictive Factory-to-Depot mapping is required.' },
    { Section: 'Distributor Master sheet', Details: 'Add one row per Distributor. Each Distributor must have exactly one Assigned Depot Code. That is the default and only depot for normal demand and delivery.' },
    { Section: 'Organization fields', Details: 'Fill Division, Region, Area and DB Point Area exactly as maintained in the organization master.' },
    { Section: 'Distributor identity', Details: 'DB ID, DB Name, DB Address, DB Mobile Number, Login ID and Distributor Code are required. Distributor Code must be globally unique.' },
    { Section: 'Alternate Depot Assignment', Details: 'A different Depot may be selected for an individual demand only by Distribution Management, with a reason and audit history. This exception does not change the Distributor permanent Assigned Depot.' },
    { Section: 'Challan Number', Details: 'The system-generated challan will append the Distributor Code in parentheses after the challan number, for example CH-2026-000001 (JSR001). The example is illustrative only.' },
    { Section: 'Role Assignments sheet', Details: 'Use Employee ID exactly as shown in Team Management. Supply Chain Role must use one of the allowed values listed in this sheet.' },
    { Section: 'Location Code in Role Assignments', Details: 'For a distributor role, enter the matching Distributor Code. For a depot role, enter the matching Depot Code. For a factory role, enter the matching Factory Code.' },
    { Section: 'Sample rows', Details: 'Rows containing SAMPLE- are fictional examples. Replace or delete them before submitting real data.' },
    { Section: 'Upload process', Details: 'Upload the completed workbook here. Run local checks, then Secure Server Validation. The final Import button appears only after the server confirms the selected Company + Concern and the authorized role.' },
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
  XLSX.writeFile(workbook, 'Supply_Chain_Master_Data_Import_Sample.xlsx');
}

function validateSheets(sheets: ParsedSheet[]): Issue[] {
  const issues: Issue[] = [];
  const depots = sheets.find(sheet => sheet.name === 'Central Depots');
  const factories = sheets.find(sheet => sheet.name === 'Factories');
  const distributors = sheets.find(sheet => sheet.name === 'Distributor Master');
  const assignments = sheets.find(sheet => sheet.name === 'Role Assignments');
  const required = [
    ['Central Depots', depots, depotHeaders], ['Factories', factories, factoryHeaders],
    ['Distributor Master', distributors, distributorHeaders], ['Role Assignments', assignments, roleHeaders]
  ] as const;
  required.forEach(([name, sheet, expectedHeaders]) => {
    if (!sheet) {
      issues.push({ sheet: name, row: 1, message: 'Required worksheet is missing. Download and use the current sample template.', severity: 'error' });
      return;
    }
    const actual = new Set(sheet.headers.map(keyOf));
    expectedHeaders.filter(header => !actual.has(keyOf(header))).forEach(header => {
      issues.push({ sheet: name, row: 1, message: 'Required column is missing: ' + header + '.', severity: 'error' });
    });
    if (sheet.rows.length === 0) issues.push({ sheet: name, row: 2, message: 'Add at least one data row to this worksheet.', severity: 'error' });
  });
  if (!depots || !factories || !distributors || !assignments) return issues;

  const depotCodes = new Set<string>();
  const depotNameSet = new Set<string>();
  depots.rows.forEach((row, index) => {
    const rowNo = index + 2;
    const code = read(row, 'Depot Code');
    const name = read(row, 'Depot Name');
    if (!code || !name) issues.push({ sheet: 'Central Depots', row: rowNo, message: 'Depot Code and Depot Name are required.', severity: 'error' });
    if (code && depotCodes.has(keyOf(code))) issues.push({ sheet: 'Central Depots', row: rowNo, message: 'Duplicate Depot Code.', severity: 'error' });
    if (code) depotCodes.add(keyOf(code));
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
    if (code && factoryCodes.has(keyOf(code))) issues.push({ sheet: 'Factories', row: rowNo, message: 'Duplicate Factory Code.', severity: 'error' });
    if (code) factoryCodes.add(keyOf(code));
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
    if (code && distributorCodes.has(keyOf(code))) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Duplicate Distributor Code.', severity: 'error' });
    if (code) distributorCodes.add(keyOf(code));
    if (dbId && dbIds.has(keyOf(dbId))) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Duplicate DB ID.', severity: 'error' });
    if (dbId) dbIds.add(keyOf(dbId));
    if (loginId && loginIds.has(keyOf(loginId))) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Duplicate Login ID.', severity: 'error' });
    if (loginId) loginIds.add(keyOf(loginId));
    if (depotCode && !depotCodes.has(keyOf(depotCode))) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Assigned Depot Code does not exist in Central Depots.', severity: 'error' });
    if (read(row, 'Active') && !['yes', 'no'].includes(read(row, 'Active').toLowerCase())) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Active must be YES or NO.', severity: 'error' });
    if (code.toUpperCase().startsWith('SAMPLE-') || dbId.toUpperCase().startsWith('SAMPLE-')) issues.push({ sheet: 'Distributor Master', row: rowNo, message: 'Replace this fictional SAMPLE row with real Distributor data or delete it.', severity: 'warning' });
  });

  const assignmentKeys = new Set<string>();
  const employeeKeys = new Set<string>();
  const activePrimaryCounts = new Map<string, number>();
  assignments.rows.forEach((row, index) => {
    const rowNo = index + 2;
    const employeeId = read(row, 'Employee ID');
    const role = read(row, 'Supply Chain Role').toLowerCase();
    const locationCode = read(row, 'Location Code');
    const orgType = read(row, 'Org Unit Type').toLowerCase();
    const orgCode = read(row, 'Org Unit Code');
    const employeeName = read(row, 'Employee Name');
    const active = (read(row, 'Active') || 'YES').toLowerCase();
    const isPrimary = (read(row, 'Primary Assignment') || 'YES').toLowerCase();
    if (!employeeId || !employeeName || !role) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Employee ID, Employee Name and Supply Chain Role are required.', severity: 'error' });
    if (!yesNo(active)) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Active must be YES or NO.', severity: 'error' });
    if (!yesNo(isPrimary)) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Primary Assignment must be YES or NO.', severity: 'error' });
    const assignmentKey = [employeeId, role, locationCode, orgType, orgCode].map(keyOf).join('|');
    if (employeeId && assignmentKeys.has(assignmentKey)) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Duplicate employee role and scope assignment.', severity: 'error' });
    if (employeeId) {
      assignmentKeys.add(assignmentKey);
      employeeKeys.add(keyOf(employeeId));
    }
    if (employeeId && active === 'yes' && isPrimary === 'yes') activePrimaryCounts.set(keyOf(employeeId), (activePrimaryCounts.get(keyOf(employeeId)) || 0) + 1);
    if (role && !allowedRoles.includes(role)) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Supply Chain Role is not in the approved role list.', severity: 'error' });
    if (role === 'distributor' && !locationCode) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Distributor role requires a Location Code.', severity: 'error' });
    if (role === 'distributor' && !distributorCodes.has(keyOf(locationCode))) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Distributor role Location Code must match a Distributor Code in Distributor Master.', severity: 'error' });
    if (role === 'depot' && !locationCode) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Depot role requires a Location Code.', severity: 'error' });
    if (role === 'depot' && !depotCodes.has(keyOf(locationCode))) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Depot role Location Code must match a Depot Code in Central Depots.', severity: 'error' });
    if (role === 'factory' && !locationCode) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Factory role requires a Location Code.', severity: 'error' });
    if (role === 'factory' && !factoryCodes.has(keyOf(locationCode))) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Factory role Location Code must match a Factory Code in Factories.', severity: 'error' });
    if (!!orgType !== !!orgCode) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Org Unit Type and Org Unit Code must be supplied together.', severity: 'error' });
    if (orgType && !allowedOrgTypes.includes(orgType)) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Unknown Org Unit Type.', severity: 'error' });
    if (['primary', 'asm', 'rsm'].includes(role) && (!orgType || !orgCode)) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Primary, ASM and RSM roles require an Org Unit Type and Org Unit Code.', severity: 'error' });
    if (employeeId.toUpperCase().startsWith('SAMPLE-')) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Replace this fictional SAMPLE row with a real employee or delete it.', severity: 'warning' });
  });
  employeeKeys.forEach(employeeKey => {
    const count = activePrimaryCounts.get(employeeKey) || 0;
    if (count !== 1) issues.push({ sheet: 'Role Assignments', row: 1, message: 'Each employee must have exactly one active primary assignment in this workbook; employee key ' + employeeKey + ' currently has ' + count + '.', severity: 'error' });
  });
  return issues;
}

export default function SupplyChainMasterDataImport({ companyId, concernId, role }: { companyId: string | null; concernId: string | null; role: string | null }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [serverBusy, setServerBusy] = useState(false);
  const [commitBusy, setCommitBusy] = useState(false);
  const [serverIssues, setServerIssues] = useState<Issue[]>([]);
  const [serverValidated, setServerValidated] = useState(false);
  const [showCommitConfirm, setShowCommitConfirm] = useState(false);
  const [commitResult, setCommitResult] = useState<{ success?: boolean; created?: Record<string, number> } | null>(null);
  const idempotencyKey = useRef('');
  const canUseImport = Boolean(supabase && companyId && concernId && (role === 'system_owner' || role === 'admin_department' || role === 'distribution_manager'));
  const errorCount = useMemo(() => issues.filter(issue => issue.severity === 'error').length, [issues]);
  const warningCount = useMemo(() => issues.filter(issue => issue.severity === 'warning').length, [issues]);

  const handleFile = async (file?: File) => {
    if (!file) return;
    setBusy(true); setNotice(''); setSheets([]); setIssues([]);
    try {
      if (!/\.xlsx?$|\.xls$/i.test(file.name)) throw new Error('Please upload an Excel workbook (.xlsx or .xls).');
      if (file.size > 10 * 1024 * 1024) throw new Error('Workbook must be 10 MB or smaller.');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const parsed = workbook.SheetNames.map(name => ({ name, headers: sheetHeaders(workbook.Sheets[name]), rows: toRows(workbook.Sheets[name]) }));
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
    { name: 'Role Assignments', headers: roleHeaders }
  ];
  const rowCount = (name: string) => sheets.find(sheet => sheet.name === name)?.rows.length || 0;
  const payload = () => buildSupplyChainMasterImportPayload(sheets);
  const allIssues = [...issues, ...serverIssues];

  const runServerPreflight = async () => {
    if (!supabase || !companyId || !concernId || !canUseImport) {
      setNotice('A valid authenticated Supply Chain Admin Department or Distribution Manager role and active Company + Concern context are required.');
      return;
    }
    if (errorCount > 0) {
      setNotice('Fix all workbook validation errors before running server validation.');
      return;
    }
    setServerBusy(true); setServerIssues([]); setServerValidated(false); setShowCommitConfirm(false); setCommitResult(null);
    try {
      const { data, error } = await supabase.rpc('supply_chain_master_import_preflight', {
        p_company_id: companyId,
        p_concern_id: concernId,
        p_payload: payload()
      });
      if (error) throw error;
      const result = data as { valid?: boolean; errors?: unknown[]; counts?: Record<string, number> };
      const messages = Array.isArray(result?.errors) ? result.errors.map(String) : [];
      setServerIssues(messages.map(message => ({ sheet: 'Server validation', row: 1, message, severity: 'error' as const })));
      const valid = result?.valid === true && messages.length === 0;
      setServerValidated(valid);
      setNotice(valid ? 'Server validation passed for the selected Company and Concern. No records have been written.' : 'Server validation found issues. Review the server errors below; no records have been written.');
    } catch (error) {
      setServerIssues([{ sheet: 'Server validation', row: 1, message: error instanceof Error ? error.message : 'Server validation failed.', severity: 'error' }]);
      setNotice('Server validation failed. No records have been written.');
    } finally {
      setServerBusy(false);
    }
  };

  const commitImport = async () => {
    if (!supabase || !companyId || !concernId || !canUseImport || !serverValidated || commitResult) return;
    setCommitBusy(true);
    try {
      if (!idempotencyKey.current) idempotencyKey.current = crypto.randomUUID();
      const { data, error } = await supabase.rpc('supply_chain_master_import_commit', {
        p_company_id: companyId,
        p_concern_id: concernId,
        p_payload: payload(),
        p_idempotency_key: idempotencyKey.current
      });
      if (error) throw error;
      const result = data as { success?: boolean; created?: Record<string, number> };
      if (result?.success !== true) throw new Error('The server did not return a successful import receipt.');
      setCommitResult(result);
      setShowCommitConfirm(false);
      setNotice('Import committed successfully. The server returned an idempotent import receipt.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Import commit failed. You may safely retry; the same idempotency key is retained.';
      setServerIssues([{ sheet: 'Import commit', row: 1, message, severity: 'error' }]);
      setNotice(message);
    } finally {
      setCommitBusy(false);
    }
  };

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
    {notice && <div className={errorCount || serverIssues.length ? 'supply-chain-error' : 'sc-import-notice'}>{errorCount || serverIssues.length ? <AlertCircle size={16}/> : <CheckCircle2 size={16}/>} {notice}</div>}
    {fileName && <div className="sc-import-file-name"><FileSpreadsheet size={14}/> Loaded workbook: <strong>{fileName}</strong>{' '}<button type="button" onClick={() => downloadValidationReport(allIssues, fileName)}><Download size={13}/> Download Validation Report</button></div>}
    {sheets.length > 0 && <>
      <div className="sc-import-summary">
        <article><span>CENTRAL DEPOTS</span><strong>{rowCount('Central Depots')}</strong></article>
        <article><span>FACTORIES</span><strong>{rowCount('Factories')}</strong></article>
        <article><span>DISTRIBUTORS</span><strong>{rowCount('Distributor Master')}</strong></article>
        <article><span>ROLE ASSIGNMENTS</span><strong>{rowCount('Role Assignments')}</strong></article>
        <article><span>ERRORS</span><strong className={errorCount + serverIssues.length ? 'sc-import-error-count' : ''}>{errorCount + serverIssues.length}</strong></article>
        <article><span>WARNINGS</span><strong>{warningCount}</strong></article>
      </div>
      <div className="sc-import-server-panel">
        <div><strong>Secure Server Validation</strong><p>Checks existing tenant records, employee identity, active Concern membership, org-unit references and Supply Chain role permissions.</p></div>
        {!canUseImport && <p className="sc-import-server-warning">Server validation is available only to an authenticated Admin Department or Distribution Manager with an active Company + Concern context.</p>}
        <button type="button" disabled={!canUseImport || errorCount > 0 || serverBusy || busy || Boolean(commitResult)} onClick={() => void runServerPreflight()}>{serverBusy ? 'Checking Server…' : 'Run Server Preflight'}</button>
        {serverValidated && <span className="sc-import-server-pass"><CheckCircle2 size={14}/> Server validation passed · No database changes yet</span>}
        {serverValidated && !commitResult && <button type="button" className="sc-import-commit-button" disabled={commitBusy} onClick={() => setShowCommitConfirm(true)}>Continue to Final Import Confirmation</button>}
        {commitResult?.success && <div className="sc-import-commit-result"><strong>Import receipt confirmed</strong><span>Depots: {commitResult.created?.depots ?? 0} · Factories: {commitResult.created?.factories ?? 0} · Distributors: {commitResult.created?.distributors ?? 0} · Role assignments: {commitResult.created?.assignments ?? 0}</span></div>}
      </div>
      {showCommitConfirm && serverValidated && !commitResult && <div className="sc-import-confirm" role="alertdialog" aria-modal="false" aria-labelledby="sc-import-confirm-title">
        <h4 id="sc-import-confirm-title">Confirm Supply Chain Master Data Import</h4>
        <p>This will create {rowCount('Central Depots')} Depots, {rowCount('Factories')} Factories, {rowCount('Distributor Master')} Distributors and {rowCount('Role Assignments')} employee role assignments in the selected Company + Concern. The operation is atomic: if any row fails, none of these records will be committed. Existing records will not be updated or deleted. Stock, demand and ledger data are not touched.</p>
        <div><button type="button" disabled={commitBusy} onClick={() => setShowCommitConfirm(false)}>Cancel</button><button type="button" className="sc-import-commit-button" disabled={commitBusy} onClick={() => void commitImport()}>{commitBusy ? 'Committing…' : 'Confirm & Import Master Data'}</button></div>
      </div>}
      {allIssues.length > 0 && <div className="sc-import-issues"><h4>Validation Results</h4>{allIssues.slice(0, 100).map((issue, index) => <p key={index} className={issue.severity}><b>{issue.severity.toUpperCase()}</b> · {issue.sheet} · Row {issue.row}: {issue.message}</p>)}{allIssues.length > 100 && <small>Showing first 100 of {allIssues.length} validation messages.</small>}</div>}
      {sheetConfig.map(config => {
        const rows = sheets.find(sheet => sheet.name === config.name)?.rows || [];
        return <div className="sc-import-preview" key={config.name}><h4>{config.name} Preview <small>({rows.length} rows)</small></h4><div className="supply-chain-table-wrap"><table className="supply-chain-table"><thead><tr>{config.headers.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.slice(0, 12).map((row, index) => <tr key={index}>{config.headers.map(header => <td key={header}>{read(row, header) || '—'}</td>)}</tr>)}</tbody></table></div>{rows.length > 12 && <small>Showing first 12 rows.</small>}</div>;
      })}
      <div className="sc-import-footnote"><CheckCircle2 size={15} aria-hidden="true"/> Workbook checks run locally first. Run Secure Server Validation to check tenant records and authorization. Database changes occur only after the separate final confirmation.</div>
    </>}
  </section>;
}

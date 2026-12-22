import { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import * as XLSX from 'xlsx';

type DataRow = Record<string, string>;
type ParsedSheet = { name: string; rows: DataRow[] };
type Issue = { sheet: string; row: number; message: string; severity: 'error' | 'warning' };

const locationHeaders = ['Location Type', 'Location Code', 'Location Name', 'Org Unit Type', 'Org Unit Code', 'Parent Location Code', 'Active'];
const roleHeaders = ['Employee ID', 'Employee Name', 'Existing Designation', 'Supply Chain Role', 'Org Unit Type', 'Org Unit Code', 'Location Code', 'Primary Assignment', 'Active'];
const allowedLocationTypes = ['distributor', 'depot', 'factory'];
const allowedOrgTypes = ['zone', 'region', 'asm_area', 'db_point', 'so'];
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
    { Section: 'Purpose', Details: 'Collect Supply Chain locations and employee role assignments for review. This workbook does not directly create accounts or change live data.' },
    { Section: 'Locations sheet', Details: 'Add one row per Distributor, Depot or Factory. Location Code must be unique within Location Type.' },
    { Section: 'Org Unit fields', Details: 'Use the exact existing organization unit type and code from the system: zone, region, asm_area, db_point or so. Leave blank only if the location is not mapped yet.' },
    { Section: 'Parent Location Code', Details: 'Optional location hierarchy link. Enter the parent location code only when the relationship is confirmed.' },
    { Section: 'Role Assignments sheet', Details: 'Use Employee ID exactly as shown in Team Management. Employee Name and Existing Designation are for reference and matching only.' },
    { Section: 'Supply Chain Role', Details: 'Allowed values: primary, distributor, asm, rsm, admin_department, order_management, finance, distribution_manager, depot.' },
    { Section: 'Distributor / Depot role', Details: 'For distributor and depot roles, Location Code is required and must match a row in Locations.' },
    { Section: 'ASM / RSM / Primary role', Details: 'Provide Org Unit Type and Org Unit Code to identify the employee scope. The exact scope will be reviewed before activation.' },
    { Section: 'Primary Assignment', Details: 'Use YES or NO. Do not assign more than one active primary Supply Chain role to the same Employee ID.' },
    { Section: 'Active', Details: 'Use YES or NO. Inactive rows are provided for reference and will not be activated.' },
    { Section: 'Sample rows', Details: 'Rows beginning SAMPLE- are fictional examples. Replace or delete every sample row before submitting your real data.' },
    { Section: 'Upload process', Details: 'Upload the completed workbook in the Master Data Import screen. The app will validate and preview it only. Attach the completed workbook in your ChatGPT conversation so the data can be reviewed before implementation.' },
    { Section: 'Security', Details: 'Do not include passwords, bank account numbers, bank slips, NID numbers or other sensitive personal/payment information.' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(instructions, [24, 110]), 'Instructions');
  const locations = [
    { 'Location Type': 'distributor', 'Location Code': 'SAMPLE-DIST-001', 'Location Name': 'SAMPLE Distributor Point', 'Org Unit Type': 'db_point', 'Org Unit Code': 'SAMPLE-DB-001', 'Parent Location Code': '', Active: 'YES' },
    { 'Location Type': 'depot', 'Location Code': 'SAMPLE-DEP-001', 'Location Name': 'SAMPLE Distribution Depot', 'Org Unit Type': '', 'Org Unit Code': '', 'Parent Location Code': '', Active: 'YES' },
    { 'Location Type': 'factory', 'Location Code': 'SAMPLE-FAC-001', 'Location Name': 'SAMPLE Factory', 'Org Unit Type': '', 'Org Unit Code': '', 'Parent Location Code': '', Active: 'YES' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(locations, [18, 22, 34, 20, 22, 24, 12]), 'Locations');
  const assignments = [
    { 'Employee ID': 'SAMPLE-EMP-ASM', 'Employee Name': 'SAMPLE ASM Name', 'Existing Designation': 'ASM', 'Supply Chain Role': 'asm', 'Org Unit Type': 'asm_area', 'Org Unit Code': 'SAMPLE-AREA-001', 'Location Code': '', 'Primary Assignment': 'YES', Active: 'YES' },
    { 'Employee ID': 'SAMPLE-EMP-DIST', 'Employee Name': 'SAMPLE Distributor User', 'Existing Designation': 'Distributor', 'Supply Chain Role': 'distributor', 'Org Unit Type': '', 'Org Unit Code': '', 'Location Code': 'SAMPLE-DIST-001', 'Primary Assignment': 'YES', Active: 'YES' },
    { 'Employee ID': 'SAMPLE-EMP-FIN', 'Employee Name': 'SAMPLE Finance User', 'Existing Designation': 'Finance', 'Supply Chain Role': 'finance', 'Org Unit Type': '', 'Org Unit Code': '', 'Location Code': '', 'Primary Assignment': 'YES', Active: 'YES' }
  ];
  XLSX.utils.book_append_sheet(workbook, makeSheet(assignments, [18, 28, 24, 24, 20, 22, 22, 20, 12]), 'Role Assignments');
  XLSX.writeFile(workbook, 'Supply_Chain_Master_Data_Import_Sample.xlsx');
}

function validateSheets(sheets: ParsedSheet[]): Issue[] {
  const issues: Issue[] = [];
  const locations = sheets.find(sheet => sheet.name === 'Locations');
  const assignments = sheets.find(sheet => sheet.name === 'Role Assignments');
  if (!locations) issues.push({ sheet: 'Locations', row: 1, message: 'Required sheet is missing.', severity: 'error' });
  if (!assignments) issues.push({ sheet: 'Role Assignments', row: 1, message: 'Required sheet is missing.', severity: 'error' });
  if (!locations || !assignments) return issues;

  const locationCodes = new Set<string>();
  locations.rows.forEach((row, index) => {
    const rowNo = index + 2;
    const type = read(row, 'Location Type').toLowerCase();
    const code = read(row, 'Location Code');
    const name = read(row, 'Location Name');
    if (!type || !code || !name) issues.push({ sheet: 'Locations', row: rowNo, message: 'Location Type, Location Code and Location Name are required.', severity: 'error' });
    if (type && !allowedLocationTypes.includes(type)) issues.push({ sheet: 'Locations', row: rowNo, message: 'Location Type must be distributor, depot or factory.', severity: 'error' });
    const uniqueKey = type + ':' + code.toLowerCase();
    if (code && locationCodes.has(uniqueKey)) issues.push({ sheet: 'Locations', row: rowNo, message: 'Duplicate Location Type + Location Code.', severity: 'error' });
    if (code) locationCodes.add(uniqueKey);
    const orgType = read(row, 'Org Unit Type').toLowerCase();
    const orgCode = read(row, 'Org Unit Code');
    if (!!orgType !== !!orgCode) issues.push({ sheet: 'Locations', row: rowNo, message: 'Org Unit Type and Org Unit Code must be supplied together.', severity: 'error' });
    if (orgType && !allowedOrgTypes.includes(orgType)) issues.push({ sheet: 'Locations', row: rowNo, message: 'Unknown Org Unit Type.', severity: 'error' });
    if (code.toUpperCase().startsWith('SAMPLE-')) issues.push({ sheet: 'Locations', row: rowNo, message: 'Replace this fictional SAMPLE row with real data or delete it.', severity: 'warning' });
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
    if ((role === 'distributor' || role === 'depot') && !locationCode) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Location Code is required for Distributor and Depot roles.', severity: 'error' });
    if (locationCode && !locations.rows.some(item => read(item, 'Location Code').toLowerCase() === locationCode.toLowerCase())) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Location Code does not match a Locations sheet row.', severity: 'error' });
    if (!!orgType !== !!orgCode) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Org Unit Type and Org Unit Code must be supplied together.', severity: 'error' });
    if (orgType && !allowedOrgTypes.includes(orgType)) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Unknown Org Unit Type.', severity: 'error' });
    if (['primary', 'asm', 'rsm'].includes(role) && !orgCode) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Add the correct organization scope for this role before final setup.', severity: 'warning' });
    if (employeeId.toUpperCase().startsWith('SAMPLE-')) issues.push({ sheet: 'Role Assignments', row: rowNo, message: 'Replace this fictional SAMPLE row with a real employee or delete it.', severity: 'warning' });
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
      const required = ['Locations', 'Role Assignments'];
      const missing = required.filter(name => !parsed.some(sheet => sheet.name === name));
      if (missing.length) throw new Error('Missing required worksheet(s): ' + missing.join(', ') + '. Please use the supplied sample template.');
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

  const locationRows = sheets.find(sheet => sheet.name === 'Locations')?.rows || [];
  const assignmentRows = sheets.find(sheet => sheet.name === 'Role Assignments')?.rows || [];

  return <section className="supply-chain-register sc-master-import">
    <div className="supply-chain-register-head">
      <div><h3>Supply Chain Master Data Import</h3><p>Prepare the Distributor, Depot, Factory and employee role mapping required before workflow activation.</p></div>
      <button type="button" onClick={downloadTemplate}><Download size={16}/> Download Sample Excel</button>
    </div>
    <div className="supply-chain-notice"><FileSpreadsheet size={18}/><div><strong>Use the sample workbook first</strong><p>It contains separate Locations and Role Assignments sheets with sample rows and field instructions. Replace every SAMPLE row with actual information. Do not enter passwords, bank slips or sensitive personal data.</p></div></div>
    <div className="sc-import-drop">
      <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={event => void handleFile(event.target.files?.[0])} />
      <Upload size={22}/><strong>Upload completed Excel workbook</strong><span>Accepted formats: .xlsx and .xls · Review and validation only</span>
      <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Reading Workbook…' : 'Choose Excel File'}</button>
    </div>
    {notice && <div className={errorCount ? 'supply-chain-error' : 'sc-import-notice'}>{errorCount ? <AlertCircle size={16}/> : <CheckCircle2 size={16}/>} {notice}</div>}
    {fileName && <div className="sc-import-file-name"><FileSpreadsheet size={14}/> Loaded workbook: <strong>{fileName}</strong></div>}
    {sheets.length > 0 && <>
      <div className="sc-import-summary">
        <article><span>LOCATION ROWS</span><strong>{locationRows.length}</strong></article>
        <article><span>ROLE ASSIGNMENTS</span><strong>{assignmentRows.length}</strong></article>
        <article><span>ERRORS</span><strong className={errorCount ? 'sc-import-error-count' : ''}>{errorCount}</strong></article>
        <article><span>WARNINGS</span><strong>{warningCount}</strong></article>
      </div>
      {issues.length > 0 && <div className="sc-import-issues"><h4>Validation Results</h4>{issues.slice(0, 80).map((issue, index) => <p key={index} className={issue.severity}><b>{issue.severity.toUpperCase()}</b> · {issue.sheet} · Row {issue.row}: {issue.message}</p>)}{issues.length > 80 && <small>Showing first 80 of {issues.length} validation messages.</small>}</div>}
      {(['Locations', 'Role Assignments'] as const).map(sheetName => {
        const rows = sheetName === 'Locations' ? locationRows : assignmentRows;
        const headers = sheetName === 'Locations' ? locationHeaders : roleHeaders;
        return <div className="sc-import-preview" key={sheetName}><h4>{sheetName} Preview <small>({rows.length} rows)</small></h4><div className="supply-chain-table-wrap"><table className="supply-chain-table"><thead><tr>{headers.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.slice(0, 12).map((row, index) => <tr key={index}>{headers.map(header => <td key={header}>{read(row, header) || '—'}</td>)}</tr>)}</tbody></table></div>{rows.length > 12 && <small>Showing first 12 rows.</small>}</div>;
      })}
      <div className="sc-import-footnote"><ShieldCheckIcon /> This is a preflight preview only. Importing, creating role assignments or changing database records will remain disabled until the data is reviewed and the secure server-side import process is approved.</div>
    </>}
  </section>;
}

function ShieldCheckIcon() {
  return <CheckCircle2 size={15} aria-hidden="true" />;
}

import { exportFileName } from './exportFileName';
import ExcelJS from 'exceljs';

export type ExportScopeSelection = {
  zones: string[]; divisions: string[]; regions: string[]; areas: string[];
  employees: string[]; categories: string[]; subcategories: string[]; skus: string[];
};
export type ExportScopeRow = {
  zone?: unknown; division?: unknown; region?: unknown; area?: unknown;
  employeeId?: unknown; soId?: unknown; employeeName?: unknown; name?: unknown; designation?: unknown;
  category?: unknown; subcategory?: unknown; skuCode?: unknown;
};
export const emptyExportScope = (): ExportScopeSelection => ({
  zones: [], divisions: [], regions: [], areas: [], employees: [], categories: [], subcategories: [], skus: [],
});
const text = (value: unknown) => String(value ?? '').trim();
const normalized = (value: unknown) => text(value).toLocaleUpperCase('en-US');
const matches = (selected: string[], value: unknown) => selected.length === 0 || selected.some(item => normalized(item) === normalized(value));
export function filterExportRows<T extends ExportScopeRow>(rows: T[], scope: ExportScopeSelection): T[] {
  return rows.filter(row =>
    matches(scope.zones, row.zone) && matches(scope.divisions, row.division) &&
    matches(scope.regions, row.region) && matches(scope.areas, row.area) &&
    matches(scope.employees, row.employeeId ?? row.soId) &&
    matches(scope.categories, row.category) && matches(scope.subcategories, row.subcategory) &&
    matches(scope.skus, row.skuCode)
  );
}
export async function exportSingleSheetXlsx(filename: string, sheetName: string, headers: unknown[], rows: unknown[][], filters: Record<string, string> = {}) {
  const filterRows = Object.entries(filters).filter(([, value]) => Boolean(value)).map(([key, value]) => [key, value]);
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet(sheetName.slice(0, 31) || 'Report');
  worksheet.addRows([...(filterRows.length ? [['REPORT FILTERS', 'SELECTED VALUE'], ...filterRows, []] : []), headers, ...rows]);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = exportFileName(filename.endsWith('.xlsx') ? filename : filename + '.xlsx', sheetName);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function uniqueScopeOptions<T extends ExportScopeRow>(rows: T[], field: keyof ExportScopeRow): string[] {
  const byNormalizedValue = new Map<string, string>();
  for (const row of rows) {
    const value = text(row[field]);
    if (!value || value === '—' || normalized(value) === 'NOT ASSIGNED') continue;
    const key = normalized(value);
    const displayValue = ['zone', 'division', 'region', 'area'].includes(String(field)) ? key : value;
    const current = byNormalizedValue.get(key);
    if (!current || displayValue.localeCompare(current) < 0) byNormalizedValue.set(key, displayValue);
  }
  return [...byNormalizedValue.values()].sort((a, b) => a.localeCompare(b));
}

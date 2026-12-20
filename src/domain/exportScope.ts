import * as XLSX from 'xlsx';

export type ExportScopeSelection = {
  regions: string[];
  areas: string[];
  employees: string[];
  categories: string[];
  subcategories: string[];
  skus: string[];
};

export type ExportScopeRow = {
  region?: unknown;
  area?: unknown;
  employeeId?: unknown;
  soId?: unknown;
  category?: unknown;
  subcategory?: unknown;
  skuCode?: unknown;
};

export const emptyExportScope = (): ExportScopeSelection => ({
  regions: [], areas: [], employees: [], categories: [], subcategories: [], skus: [],
});

const text = (value: unknown) => String(value ?? '').trim();
const matches = (selected: string[], value: unknown) => selected.length === 0 || selected.includes(text(value));

export function filterExportRows<T extends ExportScopeRow>(rows: T[], scope: ExportScopeSelection): T[] {
  return rows.filter(row =>
    matches(scope.regions, row.region) &&
    matches(scope.areas, row.area) &&
    matches(scope.employees, row.employeeId ?? row.soId) &&
    matches(scope.categories, row.category) &&
    matches(scope.subcategories, row.subcategory) &&
    matches(scope.skus, row.skuCode)
  );
}

export function exportSingleSheetXlsx(
  filename: string,
  sheetName: string,
  headers: unknown[],
  rows: unknown[][],
  filters: Record<string, string> = {},
) {
  const filterRows = Object.entries(filters).filter(([, value]) => Boolean(value)).map(([key, value]) => [key, value]);
  const worksheet = XLSX.utils.aoa_to_sheet([
    ...(filterRows.length ? [['REPORT FILTERS', 'SELECTED VALUE'], ...filterRows, []] : []),
    headers,
    ...rows,
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31) || 'Report');
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : filename + '.xlsx');
}

export function uniqueScopeOptions<T extends ExportScopeRow>(rows: T[], field: keyof ExportScopeRow): string[] {
  return [...new Set(rows.map(row => text(row[field])).filter(value => value && value !== '—' && value !== 'Not assigned'))].sort((a, b) => a.localeCompare(b));
}

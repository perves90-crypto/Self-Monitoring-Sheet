import { useMemo } from 'react';
import type { ExportScopeRow, ExportScopeSelection } from './domain/exportScope';
import { uniqueScopeOptions } from './domain/exportScope';

type Props = { rows: ExportScopeRow[]; value: ExportScopeSelection; onChange: (next: ExportScopeSelection) => void; className?: string; onShow?: () => void; loading?: boolean };
type FilterField = { key: keyof ExportScopeSelection; label: string; source: keyof ExportScopeRow };
const fields: FilterField[] = [
  { key: 'zones', label: 'Zones', source: 'zone' },
  { key: 'divisions', label: 'Divisions', source: 'division' },
  { key: 'regions', label: 'Regions', source: 'region' },
  { key: 'areas', label: 'Areas', source: 'area' },
  { key: 'employees', label: 'SO / Employee', source: 'employeeId' },
  { key: 'categories', label: 'Categories', source: 'category' },
  { key: 'subcategories', label: 'Sub Categories', source: 'subcategory' },
  { key: 'skus', label: 'SKUs', source: 'skuCode' },
];
export default function ExportScopeFilters({ rows, value, onChange, className = '', onShow, loading = false }: Props) {
  const options = useMemo(() => {
    const scopedRows = rows.filter(row =>
      (!value.zones.length || value.zones.includes(String(row.zone ?? '').trim().toUpperCase())) &&
      (!value.divisions.length || value.divisions.includes(String(row.division ?? '').trim().toUpperCase())) &&
      (!value.regions.length || value.regions.includes(String(row.region ?? '').trim().toUpperCase())) &&
      (!value.areas.length || value.areas.includes(String(row.area ?? '').trim().toUpperCase()))
    );
    const result = Object.fromEntries(fields.map(field => [field.key, uniqueScopeOptions(
      field.key === 'zones' ? rows :
      field.key === 'divisions' ? rows.filter(row => !value.zones.length || value.zones.includes(String(row.zone ?? '').trim().toUpperCase())) :
      field.key === 'regions' ? rows.filter(row =>
        (!value.zones.length || value.zones.includes(String(row.zone ?? '').trim().toUpperCase())) &&
        (!value.divisions.length || value.divisions.includes(String(row.division ?? '').trim().toUpperCase()))
      ) :
      field.key === 'areas' ? rows.filter(row =>
        (!value.zones.length || value.zones.includes(String(row.zone ?? '').trim().toUpperCase())) &&
        (!value.divisions.length || value.divisions.includes(String(row.division ?? '').trim().toUpperCase())) &&
        (!value.regions.length || value.regions.includes(String(row.region ?? '').trim().toUpperCase()))
      ) :
      field.key === 'employees' ? scopedRows.filter(row => String(row.designation ?? 'SO').toUpperCase() === 'SO') :
      field.key === 'employees' ? scopedRows : rows, field.source
    )])) as Record<keyof ExportScopeSelection, string[]>;
    return result;
  }, [rows, value.zones, value.divisions, value.regions, value.areas]);
  const employeeLabels = useMemo(() => {
    const result = new Map<string, string>();
    for (const row of rows) {
      const id = String(row.employeeId ?? row.soId ?? '').trim();
      const name = String(row.employeeName ?? row.name ?? '').trim();
      if (id) result.set(id, name ? name + ' (' + id + ')' : id);
    }
    return result;
  }, [rows]);
  const toggle = (key: keyof ExportScopeSelection, option: string) => {
    const current = value[key];
    const next = current.includes(option) ? current.filter(item => item !== option) : [...current, option];
    const cleared: Partial<ExportScopeSelection> = {};
    if (key === 'zones') Object.assign(cleared, { divisions: [], regions: [], areas: [], employees: [] });
    if (key === 'divisions') Object.assign(cleared, { regions: [], areas: [], employees: [] });
    if (key === 'regions') Object.assign(cleared, { areas: [], employees: [] });
    if (key === 'areas') Object.assign(cleared, { employees: [] });
    onChange({ ...value, ...cleared, [key]: next });
  };
  const clearAll = () => onChange({ zones: [], divisions: [], regions: [], areas: [], employees: [], categories: [], subcategories: [], skus: [] });
  return <section className={'export-scope-filters ' + className} aria-label="Export scope filters">
    <div className="export-scope-heading"><strong>REPORT SCOPE FILTERS</strong><button type="button" onClick={clearAll}>Clear All</button></div>
    <div className="export-scope-grid">
      {fields.map(field => <details className="export-scope-field" key={field.key}>
        <summary>{field.label}<span>{value[field.key].length ? value[field.key].length + ' selected' : 'All'}</span></summary>
        <div className="export-scope-options">
          {options[field.key].length ? options[field.key].map(option => <label key={option}>
            <input type="checkbox" checked={value[field.key].includes(option)} onChange={() => toggle(field.key, option)} />
            <span>{field.key === 'employees' ? employeeLabels.get(option) || option : option}</span>
          </label>) : <small>No assigned options available</small>}
        </div>
      </details>)}
    </div>
    <div className="export-scope-footer"><small className="export-scope-note">Leave a filter unselected to include all available records in that field.</small>
      {onShow && <button type="button" className="export-show-report" onClick={onShow} disabled={loading}>{loading ? 'LOADING...' : 'SHOW REPORT'}</button>}
    </div>
    <style>{".export-scope-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px}.export-show-report{flex:0 0 auto;border:1px solid #38bdf8;border-radius:4px;background:#38bdf8;color:#082f49;font-size:8px;font-weight:800;line-height:1;padding:5px 9px;min-height:22px;letter-spacing:.2px;cursor:pointer}.export-show-report:disabled{opacity:.8;cursor:wait}@media(max-width:520px){.export-scope-footer{align-items:flex-start}.export-show-report{font-size:7px;padding:5px 7px}}"}</style>
  </section>;
}

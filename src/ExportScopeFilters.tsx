import { useMemo } from 'react';
import type { ExportScopeRow, ExportScopeSelection } from './domain/exportScope';
import { uniqueScopeOptions } from './domain/exportScope';

type Props = {
  rows: ExportScopeRow[];
  optionRows?: ExportScopeRow[];
  value: ExportScopeSelection;
  onChange: (next: ExportScopeSelection) => void;
  className?: string;
  onShow?: () => void;
  loading?: boolean;
};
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
const normalized = (value: unknown) => String(value ?? '').trim().toLocaleUpperCase('en-US');
const inSelection = (selected: string[], value: unknown) => !selected.length || selected.includes(normalized(value));

export default function ExportScopeFilters({ rows, optionRows, value, onChange, className = '', onShow, loading = false }: Props) {
  // Hierarchy choices come from the authorized Central Team Directory, never from
  // report rows that may be empty before SHOW REPORT is pressed.
  const directoryRows = optionRows ?? rows;
  const optionSource = useMemo(() => [...directoryRows, ...rows], [directoryRows, rows]);
  const options = useMemo(() => {
    const zoneRows = directoryRows;
    const divisionRows = directoryRows.filter(row => inSelection(value.zones, row.zone));
    const regionRows = directoryRows.filter(row => inSelection(value.zones, row.zone) && inSelection(value.divisions, row.division));
    const areaRows = directoryRows.filter(row => inSelection(value.zones, row.zone) && inSelection(value.divisions, row.division) && inSelection(value.regions, row.region));
    const employeeRows = directoryRows.filter(row =>
      inSelection(value.zones, row.zone) &&
      inSelection(value.divisions, row.division) &&
      inSelection(value.regions, row.region) &&
      inSelection(value.areas, row.area) &&
      String(row.designation ?? 'SO').trim().toUpperCase() === 'SO'
    );
    const sourceFor = (key: keyof ExportScopeSelection) => {
      if (key === 'zones') return zoneRows;
      if (key === 'divisions') return divisionRows;
      if (key === 'regions') return regionRows;
      if (key === 'areas') return areaRows;
      if (key === 'employees') return employeeRows;
      return optionSource;
    };
    return Object.fromEntries(fields.map(field => [field.key, uniqueScopeOptions(sourceFor(field.key), field.source)])) as Record<keyof ExportScopeSelection, string[]>;
  }, [directoryRows, optionSource, value.zones, value.divisions, value.regions, value.areas]);
  const employeeLabels = useMemo(() => {
    const result = new Map<string, string>();
    for (const row of directoryRows) {
      const id = String(row.employeeId ?? row.soId ?? '').trim();
      const name = String(row.employeeName ?? row.name ?? '').trim();
      if (id) result.set(id, name ? name + ' (' + id + ')' : id);
    }
    return result;
  }, [directoryRows]);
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
  return <section className={'export-scope-filters ' + className} aria-label="Hierarchy and data filters">
    <div className="export-scope-heading"><strong>HIERARCHY &amp; DATA FILTERS</strong><button type="button" onClick={clearAll}>Clear All</button></div>
    <div className="export-scope-grid">
      <div className="export-scope-field export-scope-national" aria-label="National scope">
        <span>National</span><strong>Bangladesh</strong>
      </div>
      {fields.map(field => <details className="export-scope-field" key={field.key}>
        <summary>{field.label}<span>{value[field.key].length ? value[field.key].length + ' selected' : 'All'}</span></summary>
        <div className="export-scope-options">
          {options[field.key].length ? options[field.key].map(option => <label key={option}>
            <input type="checkbox" checked={value[field.key].includes(option)} onChange={() => toggle(field.key, option)} />
            <span>{field.key === 'employees' ? employeeLabels.get(option) || option : option}</span>
          </label>) : <small>{field.key === 'zones' || field.key === 'divisions' || field.key === 'regions' || field.key === 'areas' || field.key === 'employees' ? 'No authorized directory options available' : 'No options available'}</small>}
        </div>
      </details>)}
    </div>
    <div className="export-scope-footer"><small className="export-scope-note">Leave a filter unselected to include all available records in that field.</small>
      {onShow && <button type="button" className="export-show-report" onClick={onShow} disabled={loading}>{loading ? 'LOADING...' : 'SHOW REPORT'}</button>}
    </div>
    <style>{".export-scope-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px}.export-scope-national{display:flex;flex-direction:column;justify-content:center;gap:4px;padding:7px 8px;border:1px solid #cbd5e1;border-radius:5px;background:#f8fafc;font-size:8px}.export-scope-national span{font-weight:700;color:#64748b}.export-scope-national strong{font-size:9px;color:#0f172a}.export-show-report{flex:0 0 auto;border:1px solid #38bdf8;border-radius:4px;background:#38bdf8;color:#082f49;font-size:8px;font-weight:800;line-height:1;padding:5px 9px;min-height:22px;letter-spacing:.2px;cursor:pointer}.export-show-report:disabled{opacity:.8;cursor:wait}@media(max-width:520px){.export-scope-footer{align-items:flex-start}.export-show-report{font-size:7px;padding:5px 7px}}"} </style>
  </section>;
}

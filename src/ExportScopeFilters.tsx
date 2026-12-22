import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';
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
  children?: ReactNode;
  summaryText?: string;
  defaultCollapsed?: boolean;
  collapsible?: boolean;
};
type FilterField = { key: keyof ExportScopeSelection; label: string; source: keyof ExportScopeRow };
const fields: FilterField[] = [
  { key: 'zones', label: 'Zones', source: 'zone' },
  { key: 'divisions', label: 'Divisions', source: 'division' },
  { key: 'regions', label: 'Regions', source: 'region' },
  { key: 'areas', label: 'Areas', source: 'area' },
  { key: 'employees', label: 'Employee ID / Employee Name', source: 'employeeId' },
  { key: 'categories', label: 'Categories', source: 'category' },
  { key: 'subcategories', label: 'Sub Categories', source: 'subcategory' },
  { key: 'skus', label: 'SKUs', source: 'skuCode' },
];
const normalized = (value: unknown) => String(value ?? '').trim().toLocaleUpperCase('en-US');
const inSelection = (selected: string[], value: unknown) => !selected.length || selected.includes(normalized(value));

export default function ExportScopeFilters({ rows, optionRows, value, onChange, className = '', onShow, loading = false, children, summaryText = '', defaultCollapsed = false, collapsible = false }: Props) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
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
      if (id) result.set(id, name ? name + (String(row.designation ?? '').trim() ? ' (' + String(row.designation).trim() + ')' : '') + ' — ' + id : id);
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
  const selectedSummary = fields.filter(field => value[field.key].length).map(field => field.label + ': ' + value[field.key].join(', '));
  const summary = [summaryText, selectedSummary.length ? selectedSummary.join(' · ') : 'All authorized data'].filter(Boolean).join(' · ');
  const collapseAfterShow = () => {
    if (!onShow || loading) return;
    onShow();
    setCollapsed(true);
  };
  return <section className={'export-scope-filters ' + className} aria-label="Report filters">
    {collapsed ? <button type="button" className="export-scope-collapsed" onClick={() => setCollapsed(false)} aria-expanded="false">
      <span className="export-scope-collapsed-title"><strong>REPORT FILTER</strong><em>APPLIED</em></span>
      <span className="export-scope-expand-label">Click to Expand <span className="export-scope-chevron-pair"><ChevronUp size={12}/><ChevronUp size={12}/></span></span>
      <small className="export-scope-applied-summary">{summary}</small>
    </button> : <>
      <div className="export-scope-heading"><strong>REPORT FILTER</strong><div className="export-scope-heading-actions">{collapsible && <button type="button" onClick={() => setCollapsed(true)} aria-expanded="true" aria-label="Collapse report filters"><ChevronUp size={11}/> Collapse</button>}<button type="button" onClick={clearAll}>Clear All</button></div></div>
      {children}
      <div className="export-scope-grid">
        <div className="export-scope-control"><label>National</label><div className="export-scope-field export-scope-national" aria-label="National scope"><strong>Bangladesh</strong></div></div>
        {fields.map(field => <div className="export-scope-control" key={field.key}>
          <label>{field.label}</label>
          <details className="export-scope-field">
            <summary><span>{value[field.key].length ? value[field.key].length + ' selected' : 'All'}</span><ChevronDown size={11}/></summary>
            <div className="export-scope-options">
              {options[field.key].length ? options[field.key].map(option => <label key={option}>
                <input type="checkbox" checked={value[field.key].includes(option)} onChange={() => toggle(field.key, option)} />
                <span>{field.key === 'employees' ? employeeLabels.get(option) || option : option}</span>
              </label>) : <small>{field.key === 'zones' || field.key === 'divisions' || field.key === 'regions' || field.key === 'areas' || field.key === 'employees' ? 'No authorized directory options available' : 'No options available'}</small>}
            </div>
          </details>
        </div>)}
      </div>
      <div className="export-scope-footer"><small className="export-scope-note">Leave a filter unselected to include all available records in that field.</small>
        {onShow && <button type="button" className="export-show-report" onClick={collapseAfterShow} disabled={loading}>{loading ? 'LOADING...' : 'SHOW REPORT'}</button>}
      </div>
    </>}
    <style>{`.export-scope-filters{margin:6px 0}.export-scope-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:8px;color:#17212b}.export-scope-heading-actions{display:flex;align-items:center;gap:5px}.export-scope-heading button{display:inline-flex;align-items:center;gap:3px;border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:3px;padding:4px 7px;font-size:8px}.export-scope-grid{display:grid;grid-template-columns:1fr;gap:5px}.export-scope-control{display:grid;grid-template-columns:1fr;gap:2px;min-width:0}.export-scope-control>label{display:block;font-size:7px;line-height:1.1;font-weight:700;color:#475569;padding-left:1px}.export-scope-control .export-scope-field{width:100%;box-sizing:border-box}.export-scope-control .export-scope-field summary{min-height:22px;align-items:center;padding:4px 6px}.export-scope-control .export-scope-field summary span{font-size:8px;color:#17212b}.export-scope-national{min-height:22px;box-sizing:border-box;padding:4px 6px}.export-scope-field{min-width:0;border:1px solid #cbd5e1;border-radius:3px;background:#fff;color:#17212b;font-size:8px}.export-scope-field{position:relative;z-index:0}.export-scope-field[open]{z-index:30;background:#fff;box-shadow:0 3px 10px rgba(15,23,42,.12)}.export-scope-field summary{display:flex;justify-content:space-between;align-items:center;gap:4px;min-height:30px;padding:7px 8px;cursor:pointer;list-style:none;touch-action:manipulation;user-select:none;-webkit-tap-highlight-color:transparent}.export-scope-field summary::-webkit-details-marker{display:none}.export-scope-field summary span{color:#64748b;white-space:nowrap}.export-scope-options{position:relative;z-index:31;max-height:min(220px,40vh);overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;background:#fff;border-top:1px solid #e2e8f0;padding:7px;display:grid;gap:7px}.export-scope-options label{min-height:28px;padding:4px 2px;cursor:pointer;touch-action:manipulation}.export-scope-options label{display:flex;align-items:center;gap:5px}.export-scope-options input{margin:0}.export-scope-national{display:flex;flex-direction:column;justify-content:center;gap:4px;padding:7px 8px;font-size:8px}.export-scope-national span{font-weight:700;color:#64748b}.export-scope-national strong{font-size:9px;color:#0f172a}.export-scope-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px}.export-scope-note{font-size:7px;color:#64748b}.export-show-report{flex:0 0 auto;border:1px solid #2563eb;border-radius:3px;background:#2563eb;color:#fff;font-size:8px;font-weight:800;line-height:1;padding:5px 9px;min-height:22px;letter-spacing:.2px;cursor:pointer}.export-show-report:disabled{opacity:.65;cursor:wait}.export-scope-collapsed{width:100%;display:grid;grid-template-columns:auto 1fr;align-items:center;gap:3px 10px;text-align:left;border:1px solid #cbd5e1;border-radius:4px;background:#fff;color:#17212b;padding:6px 8px;cursor:pointer}.export-scope-collapsed-title{display:flex;align-items:center;gap:7px;font-size:8px}.export-scope-collapsed-title em{font-style:normal;font-size:7px;font-weight:800;color:#15803d;border:1px solid #bbf7d0;border-radius:10px;padding:2px 5px}.export-scope-expand-label{justify-self:end;display:flex;align-items:center;gap:5px;font-size:8px;font-weight:700;color:#1d4ed8}.export-scope-chevron-pair{display:inline-flex;flex-direction:column;gap:0;animation:report-filter-bounce 1.25s ease-in-out infinite}.export-scope-chevron-pair svg+svg{margin-top:-7px}.export-scope-applied-summary{grid-column:1/-1;color:#64748b;font-size:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}@keyframes report-filter-bounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}@media(max-width:520px){.export-scope-grid{grid-template-columns:1fr}.export-scope-footer{align-items:center}.export-scope-collapsed{padding:6px}.export-scope-expand-label{font-size:7px}}`}</style>
  </section>;
}

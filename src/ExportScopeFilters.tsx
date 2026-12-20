import { useMemo } from 'react';
import type { ExportScopeRow, ExportScopeSelection } from './domain/exportScope';
import { uniqueScopeOptions } from './domain/exportScope';

type Props = {
  rows: ExportScopeRow[];
  value: ExportScopeSelection;
  onChange: (next: ExportScopeSelection) => void;
  className?: string;
};

const fields: { key: keyof ExportScopeSelection; label: string; source: keyof ExportScopeRow }[] = [
  { key: 'regions', label: 'Regions', source: 'region' },
  { key: 'areas', label: 'Areas', source: 'area' },
  { key: 'employees', label: 'SO / Employee IDs', source: 'employeeId' },
  { key: 'categories', label: 'Categories', source: 'category' },
  { key: 'subcategories', label: 'Sub Categories', source: 'subcategory' },
  { key: 'skus', label: 'SKUs', source: 'skuCode' },
];

export default function ExportScopeFilters({ rows, value, onChange, className = '' }: Props) {
  const options = useMemo(() => {
    const result = Object.fromEntries(fields.map(field => [field.key, uniqueScopeOptions(rows, field.source)])) as Record<keyof ExportScopeSelection, string[]>;
    if (value.regions.length) {
      result.areas = uniqueScopeOptions(rows.filter(row => value.regions.includes(String(row.region ?? '').trim())), 'area');
    }
    return result;
  }, [rows, value.regions]);

  const toggle = (key: keyof ExportScopeSelection, option: string) => {
    const current = value[key];
    const next = current.includes(option) ? current.filter(item => item !== option) : [...current, option];
    onChange({ ...value, [key]: next, ...(key === 'regions' ? { areas: [] } : {}) });
  };

  return <section className={'export-scope-filters ' + className} aria-label="Export scope filters">
    <div className="export-scope-heading"><strong>REPORT SCOPE FILTERS</strong><button type="button" onClick={() => onChange({ regions: [], areas: [], employees: [], categories: [], subcategories: [], skus: [] })}>Clear All</button></div>
    <div className="export-scope-grid">
      {fields.map(field => <details className="export-scope-field" key={field.key}>
        <summary>{field.label}<span>{value[field.key].length ? value[field.key].length + ' selected' : 'All'}</span></summary>
        <div className="export-scope-options">
          {options[field.key].length ? options[field.key].map(option => <label key={option}>
            <input type="checkbox" checked={value[field.key].includes(option)} onChange={() => toggle(field.key, option)} />
            <span>{option}</span>
          </label>) : <small>No assigned options available</small>}
        </div>
      </details>)}
    </div>
    <small className="export-scope-note">Leave a filter unselected to include all available records in that field.</small>
  </section>;
}

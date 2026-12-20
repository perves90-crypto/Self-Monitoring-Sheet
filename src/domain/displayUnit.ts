import { useEffect, useState } from 'react';

export type DisplayUnit = 'Carton' | 'Piece' | 'Value';
const STORAGE_KEY = 'sms-global-display-unit-v1';

export function readDisplayUnit(): DisplayUnit {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'Piece' || value === 'Value' ? value : 'Carton';
  } catch { return 'Carton'; }
}

export function useDisplayUnit(): [DisplayUnit, (unit: DisplayUnit) => void] {
  const [unit, setUnit] = useState<DisplayUnit>(readDisplayUnit);
  useEffect(() => {
    const refresh = () => setUnit(readDisplayUnit());
    window.addEventListener('storage', refresh);
    window.addEventListener('sms-display-unit-updated', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('sms-display-unit-updated', refresh);
    };
  }, []);
  const update = (next: DisplayUnit) => {
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* storage unavailable */ }
    setUnit(next);
    window.dispatchEvent(new Event('sms-display-unit-updated'));
  };
  return [unit, update];
}

export function convertCartons(cartons: number, sku: { piecesPerCarton?: number; tpRate?: number; price?: number; dpRate?: number } | undefined, unit: DisplayUnit): number {
  if (unit === 'Piece') return cartons * (Number(sku?.piecesPerCarton) || 0);
  if (unit === 'Value') return cartons * (Number(sku?.tpRate ?? sku?.price ?? sku?.dpRate) || 0);
  return cartons;
}

export function unitLabel(unit: DisplayUnit): string {
  return unit === 'Carton' ? 'Ctn' : unit === 'Piece' ? 'Pcs' : 'BDT';
}

export function formatUnit(value: number | null, unit: DisplayUnit): string {
  return value === null ? '—' : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

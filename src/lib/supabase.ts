import { createClient } from '@supabase/supabase-js';

declare global {
  interface Window {
    ImsNative?: { getDeviceInfo: () => string };
  }
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

function currentInstallationId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const nativeInfo = window.ImsNative?.getDeviceInfo();
    if (nativeInfo) {
      const parsed = JSON.parse(nativeInfo) as { installationId?: string };
      if (parsed.installationId && /^[0-9a-f-]{36}$/i.test(parsed.installationId)) return parsed.installationId;
    }
  } catch { /* fall back to the browser-scoped installation ID */ }
  try {
    const storageKey = 'sms-ims-installation-id-v1';
    const saved = window.localStorage.getItem(storageKey);
    if (saved && /^[0-9a-f-]{36}$/i.test(saved)) return saved;
    const generated = crypto.randomUUID();
    window.localStorage.setItem(storageKey, generated);
    return generated;
  } catch {
    return '';
  }
}

const installationId = currentInstallationId();
const requestHeaders = installationId ? { 'x-ims-installation-id': installationId } : {};

export const supabase = url && key ? createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { headers: requestHeaders }
}) : null;

export function normalizeBangladeshPhone(value: string): string {
  const digits = value.replace(/[^0-9]/g, '');
  if (digits.startsWith('880')) return '+' + digits;
  if (digits.startsWith('0')) return '+88' + digits;
  if (digits.length === 10) return '+880' + digits;
  return value.trim();
}

export function isPhoneIdentifier(value: string): boolean {
  const digits = value.replace(/\\D/g, '');
  return /^01\\d{9}$/.test(digits) || /^8801\\d{9}$/.test(digits);
}

export function employeeLoginEmail(employeeId: string): string {
  return employeeId.trim().toLowerCase() + '@employee.self-monitoring-sheet.app';
}

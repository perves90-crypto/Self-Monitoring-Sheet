import { createClient } from '@supabase/supabase-js';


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
const requestHeaders: Record<string,string> = {};

const nativeFetch: typeof fetch = async (input, init = {}) => {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const isProtectedRequest = rawUrl.includes('/rest/v1/') || rawUrl.includes('/functions/v1/');
  if (!isProtectedRequest) return fetch(input, init);
  const inheritedHeaders = typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined;
  const headers = new Headers(init.headers || inheritedHeaders);
  const clientInfo = (headers.get('x-client-info') || 'self-monitoring-system').replace(/;\\s*ims-device-proof=[^;]*/g,'').replace(/;\\s*ims-installation=[^;]*/g,'');
  if (installationId) headers.set('x-client-info', clientInfo + '; ims-installation=' + installationId);
  try {
    const raw = typeof window !== 'undefined' ? window.ImsNative?.signDeviceRequest() : undefined;
    if (raw) {
      const proof = JSON.parse(raw) as {installationId?:string;timestamp?:string;signature?:string};
      if (proof.installationId && proof.timestamp && proof.signature) {
        headers.set('x-client-info', clientInfo + '; ims-device-proof=' + proof.installationId + '.' + proof.timestamp + '.' + proof.signature);
      }
    }
  } catch { /* protected requests without proof are denied by RLS */ }
  return fetch(input, { ...init, headers });
};

export const supabase = url && key ? createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { headers: requestHeaders, fetch: nativeFetch }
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

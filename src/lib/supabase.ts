import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase = url && key ? createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
}) : null;

export function normalizeBangladeshPhone(value: string): string {
  const digits = value.replace(/[^0-9]/g, '');
  if (digits.startsWith('880')) return '+' + digits;
  if (digits.startsWith('0')) return '+88' + digits;
  if (digits.length === 10) return '+880' + digits;
  return value.trim();
}

export function isPhoneIdentifier(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return /^01\d{9}$/.test(digits) || /^8801\d{9}$/.test(digits);
}

export function employeeLoginEmail(employeeId: string): string {
  return employeeId.trim().toLowerCase() + '@employee.self-monitoring-sheet.app';
}

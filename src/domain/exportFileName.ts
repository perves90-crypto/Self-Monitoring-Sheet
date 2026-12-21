export const ACTIVE_SUBMENU_STORAGE_KEY = 'sms-active-submenu-name';

export function exportFileName(_originalName: string, fallbackSubmenu = 'Report'): string {
  let submenu = fallbackSubmenu;
  try {
    const active = window.localStorage.getItem(ACTIVE_SUBMENU_STORAGE_KEY);
    if (active?.trim()) submenu = active.trim();
  } catch { /* use the supplied fallback */ }
  const safeName = submenu.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '').replace(/^[-_]+|[-_]+$/g, '') || 'Report';
  const extension = _originalName.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || 'xlsx';
  const now = new Date();
  const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  return safeName + '_' + date + '.' + extension;
}

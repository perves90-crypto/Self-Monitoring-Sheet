export const ACTIVE_SUBMENU_STORAGE_KEY = 'sms-active-submenu-name';

export function exportFileName(_originalName: string, fallbackSubmenu = 'Report'): string {
  let submenu = fallbackSubmenu;
  try {
    const active = window.localStorage.getItem(ACTIVE_SUBMENU_STORAGE_KEY);
    if (active?.trim()) submenu = active.trim();
  } catch { /* use the supplied fallback */ }
  const safeName = submenu.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '').replace(/^[-_]+|[-_]+$/g, '') || 'Report';
  const extension = _originalName.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || 'xlsx';
  const date = new Date().toLocaleDateString('en-CA');
  return safeName + '_' + date + '.' + extension;
}

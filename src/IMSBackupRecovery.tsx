import { useCallback, useEffect, useState } from "react";
import { supabase } from "./lib/supabase";
import "./ims-management.css";
import "./ims-backup-recovery.css";

type BackupSettings = {
  enabled: boolean; daily_backup_time: string; daily_retention_days: number;
  monthly_retention_count: number; yearly_retention_count: number; retry_limit: number;
  integrations?: { encryptionKeyConfigured: boolean; googleDriveConfigured: boolean; cloudflareR2Configured: boolean; cronSecretConfigured: boolean };
};
type BackupRow = {
  id: string; backup_date: string; status: string; backup_kind: string;
  checksum_hex?: string | null; encrypted_size_bytes?: number | null;
  destinations?: Record<string, { status?: string; path?: string; fileId?: string; objectKey?: string }>;
  created_at: string; completed_at?: string | null;
};
type BackupAlert = { id: string; title: string; message: string; severity: string; status: string; created_at: string };
const bytesLabel = (value?: number | null) => !value ? "—" : value < 1024 * 1024 ? `${Math.round(value / 1024)} KB` : `${(value / 1024 / 1024).toFixed(2)} MB`;

export default function IMSBackupRecovery() {
  const [settings, setSettings] = useState<BackupSettings | null>(null);
  const [backups, setBackups] = useState<BackupRow[]>([]);
  const [alerts, setAlerts] = useState<BackupAlert[]>([]);
  const [preview, setPreview] = useState<{ backupId: string; rowCounts: Record<string, number>; checksumVerified: boolean } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const invoke = useCallback(async (operation: string, payload: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Secure database connection is not configured.");
    const { data, error: invokeError } = await supabase.functions.invoke("ims-backup-recovery", { body: { operation, ...payload } });
    if (invokeError || data?.error) throw new Error(data?.error || invokeError?.message || "Backup operation failed.");
    return data;
  }, []);

  const load = useCallback(async () => {
    setError("");
    try {
      const [settingsResult, backupResult, alertResult] = await Promise.all([
        invoke("get_settings"), invoke("list_backups"), invoke("list_backup_alerts"),
      ]);
      setSettings({ ...(settingsResult.settings as BackupSettings), integrations: settingsResult.integrations });
      setBackups((backupResult.backups || []) as BackupRow[]);
      setAlerts((alertResult.alerts || []) as BackupAlert[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load Backup & Recovery.");
    }
  }, [invoke]);

  useEffect(() => { void load(); }, [load]);

  const act = async (key: string, operation: string, payload: Record<string, unknown> = {}) => {
    setBusy(key); setError(""); setMessage("");
    try {
      const result = await invoke(operation, payload);
      if (operation === "preview_restore") {
        setPreview({ backupId: result.backupId, rowCounts: result.rowCounts || {}, checksumVerified: result.checksumVerified === true });
        setMessage("Backup integrity verified. Review the data counts before confirming restore.");
      } else if (operation === "restore_backup") {
        setPreview(null);
        setMessage("Restore completed. All restored device registrations are inactive and require fresh registration.");
      } else if (operation === "run_backup") {
        setMessage(result.status === "completed" ? "Backup completed on all three destinations." : "Backup is partial. Admin alert records have been created.");
      } else if (operation === "update_settings") {
        setSettings(result.settings as BackupSettings);
        setMessage(result.configurationError
          ? "Automatic backup remains disabled: " + result.configurationError
          : !result.settings?.enabled
            ? "Backup automation disabled; the scheduled job was removed."
            : result.scheduleConfigured
              ? "Backup settings saved and the daily schedule is configured."
              : "Settings saved, but the daily schedule is not configured yet. Add the three required Vault entries and save again.");
      } else if (operation === "acknowledge_backup_alert") {
        setMessage("Backup alert acknowledged.");
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backup operation failed.");
    } finally { setBusy(""); }
  };

  const saveSettings = () => {
    if (!settings) return;
    void act("settings", "update_settings", {
      enabled: settings.enabled, dailyBackupTime: settings.daily_backup_time,
      dailyRetentionDays: settings.daily_retention_days,
      monthlyRetentionCount: settings.monthly_retention_count,
      yearlyRetentionCount: settings.yearly_retention_count, retryLimit: settings.retry_limit,
    });
  };

  const restore = () => {
    if (!preview?.checksumVerified) return;
    const confirmed = window.confirm("Restore this backup now? This merges recoverable records, keeps existing IMS submissions without creating duplicates, revokes old device proof credentials, and sets all restored devices to INACTIVE. Every employee device must register again.");
    if (confirmed) void act(preview.backupId, "restore_backup", { backupId: preview.backupId, confirmRestore: true });
  };

  return <section className="ims-management-page ims-backup-recovery">
    <header className="ims-page-heading">
      <div><span className="ims-eyebrow">IMS UNIFIED INTELLIGENT MANAGEMENT SYSTEM</span><h2>Backup &amp; Recovery</h2><p>Encrypted daily backups, three storage destinations, integrity checks and Admin-controlled recovery.</p></div>
      <div className="ims-toolbar ims-no-print">
        <button type="button" onClick={() => void load()} disabled={!!busy}>↻ Refresh</button>
        <button type="button" onClick={() => void act("backup", "run_backup", { backupKind: "manual" })} disabled={!!busy}>{busy === "backup" ? "Creating…" : "Run Backup Now"}</button>
      </div>
    </header>
    {message && <p className="ims-success" role="status">{message}</p>}
    {error && <p className="ims-inline-warning" role="alert">{error}</p>}

    <section className="ims-list-panel">
      <div className="ims-list-heading"><div><h3>Backup Schedule &amp; Retention</h3><span>Daily schedule uses Asia/Dhaka time (UTC+6).</span></div></div>
      {!settings ? <div className="ims-empty">Loading settings…</div> : <div className="ims-backup-settings-grid">
        <label className="ims-backup-settings-field"><span>Automatic Daily Backup</span><input type="checkbox" checked={settings.enabled} onChange={e => setSettings({ ...settings, enabled: e.target.checked })} /></label>
        <label className="ims-backup-settings-field"><span>Backup Time (Bangladesh)</span><input type="time" value={settings.daily_backup_time} readOnly disabled /></label>
        <label className="ims-backup-settings-field"><span>Daily Copies</span><input type="number" min="1" max="365" value={settings.daily_retention_days} onChange={e => setSettings({ ...settings, daily_retention_days: Number(e.target.value) })} /></label>
        <label className="ims-backup-settings-field"><span>Monthly Copies</span><input type="number" min="1" max="60" value={settings.monthly_retention_count} onChange={e => setSettings({ ...settings, monthly_retention_count: Number(e.target.value) })} /></label>
        <label className="ims-backup-settings-field"><span>Yearly Copies</span><input type="number" min="1" max="20" value={settings.yearly_retention_count} onChange={e => setSettings({ ...settings, yearly_retention_count: Number(e.target.value) })} /></label>
        <label className="ims-backup-settings-field"><span>Automatic Retry Attempts</span><input type="number" min="1" max="20" value={settings.retry_limit} onChange={e => setSettings({ ...settings, retry_limit: Number(e.target.value) })} /></label>
        <div className="ims-backup-settings-actions"><button type="button" onClick={saveSettings} disabled={!!busy || !settings}>{busy === "settings" ? "Saving…" : "Save Backup Settings"}</button></div>
      </div>}
      {settings?.integrations && <div className="ims-backup-readiness">
        <b>Secure Integration Readiness</b>
        <span>Encryption key: {settings.integrations.encryptionKeyConfigured ? "Configured" : "Missing"}</span>
        <span>Google Drive: {settings.integrations.googleDriveConfigured ? "Configured" : "Missing"}</span>
        <span>Cloudflare R2: {settings.integrations.cloudflareR2Configured ? "Configured" : "Missing"}</span>
        <span>Scheduler secret: {settings.integrations.cronSecretConfigured ? "Configured" : "Missing"}</span>
      </div>}
      <p className="ims-observation">Approved policy defaults: 12:00 AM, 30 daily copies, 12 monthly copies and 3 yearly copies. Secondary destinations are fixed to Google Drive and Cloudflare R2.</p>
    </section>

    <section className="ims-list-panel">
      <div className="ims-list-heading"><div><h3>Backup History</h3><span>{backups.length} backup record(s).</span></div></div>
      <div className="ims-table-scroll"><table className="ims-table"><thead><tr><th>Date</th><th>Status</th><th>Size</th><th>SHA-256</th><th>Supabase</th><th>Google Drive</th><th>Cloudflare R2</th><th>Recovery</th></tr></thead>
        <tbody>{backups.map(row => <tr key={row.id}>
          <td>{row.backup_date}<small>{row.backup_kind}</small></td>
          <td><span className={"ims-state ims-state-" + row.status}>{row.status.toUpperCase()}</span></td>
          <td>{bytesLabel(row.encrypted_size_bytes)}</td>
          <td><small>{row.checksum_hex ? row.checksum_hex.slice(0, 16) + "…" : "—"}</small></td>
          <td>{row.destinations?.supabase_private?.status || "—"}</td>
          <td>{row.destinations?.google_drive?.status || "—"}</td>
          <td>{row.destinations?.cloudflare_r2?.status || "—"}</td>
          <td>{["completed", "partial", "restored"].includes(row.status) && <button type="button" disabled={!!busy} onClick={() => void act(row.id, "preview_restore", { backupId: row.id })}>Preview Restore</button>}</td>
        </tr>)}</tbody>
      </table>{!backups.length && <div className="ims-empty">No backup records yet.</div>}</div>
    </section>

    {preview && <section className="ims-list-panel">
      <div className="ims-list-heading"><div><h3>Restore Preview</h3><span>SHA-256: {preview.checksumVerified ? "Verified" : "Not verified"}</span></div></div>
      <div className="ims-table-scroll"><table className="ims-table"><thead><tr><th>Table</th><th>Rows in Backup</th></tr></thead><tbody>
        {Object.entries(preview.rowCounts).map(([table, count]) => <tr key={table}><td>{table}</td><td>{count.toLocaleString()}</td></tr>)}
      </tbody></table></div>
      <p className="ims-inline-warning">Restore deactivates all registered devices and revokes old device proof credentials. Restored devices must complete registration again. Existing IMS submissions are not duplicated.</p>
      <div className="ims-backup-preview-actions"><button type="button" disabled={!!busy || !preview.checksumVerified} onClick={restore}>{busy === preview.backupId ? "Restoring…" : "Confirm & Restore Backup"}</button>
      <button type="button" onClick={() => setPreview(null)} disabled={!!busy}>Cancel</button></div>
    </section>}

    <section className="ims-list-panel">
      <div className="ims-list-heading"><div><h3>Backup Failure Alerts</h3><span>{alerts.filter(x => x.status === "new").length} unacknowledged alert(s).</span></div></div>
      {alerts.map(alert => <article key={alert.id} className="ims-backup-alert">
        <div><b>{alert.title}</b><p>{alert.message}</p><small>{new Date(alert.created_at).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })} · {alert.severity} · {alert.status}</small></div>
        {alert.status === "new" && <button type="button" disabled={!!busy} onClick={() => void act(alert.id, "acknowledge_backup_alert", { alertId: alert.id })}>Acknowledge</button>}
      </article>)}
      {!alerts.length && <div className="ims-empty">No backup failure alerts.</div>}
    </section>
  </section>;
}

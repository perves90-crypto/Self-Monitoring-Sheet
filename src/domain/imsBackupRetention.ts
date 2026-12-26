export type BackupRetentionCandidate = {
  status: string;
  destinations?: Record<string, unknown> | null;
};

/**
 * Incomplete uploads must never be pruned. A partial run is eligible only
 * when a previous retention attempt marked deletion work as pending.
 */
export function isBackupRetentionCandidate(run: BackupRetentionCandidate): boolean {
  if (run.status === "completed" || run.status === "restored") return true;
  if (run.status !== "partial") return false;
  const retention = run.destinations?._retention;
  return !!retention && typeof retention === "object"
    && (retention as { pending?: unknown }).pending === true;
}

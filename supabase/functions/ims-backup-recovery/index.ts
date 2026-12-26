import { isBackupRetentionCandidate } from "../../../src/domain/imsBackupRetention.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-ims-backup-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: Record<string, unknown>, status = 200) =>
  Response.json(body, { status, headers: cors });
const enc = new TextEncoder();
const arrayBuffer = (bytes: Uint8Array): ArrayBuffer => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
const b64 = (bytes: Uint8Array) => { let binary = ""; for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)); return btoa(binary); };
const fromB64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const hex = (bytes: Uint8Array) => [...bytes].map(v => v.toString(16).padStart(2, "0")).join("");
const sha256 = async (bytes: Uint8Array) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", arrayBuffer(bytes))));
const jsonBytes = (value: unknown) => enc.encode(JSON.stringify(value));
const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};
function pemBytes(pem: string) {
  return fromB64(pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, ""));
}
async function hmac(key: CryptoKey, value: string) {
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(value)));
}
async function importHmac(raw: Uint8Array) {
  return crypto.subtle.importKey("raw", arrayBuffer(raw), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
async function r2Upload(objectKey: string, bytes: Uint8Array) {
  const account = Deno.env.get("CLOUDFLARE_R2_ACCOUNT_ID") || "";
  const access = Deno.env.get("CLOUDFLARE_R2_ACCESS_KEY_ID") || "";
  const secret = Deno.env.get("CLOUDFLARE_R2_SECRET_ACCESS_KEY") || "";
  const bucket = Deno.env.get("CLOUDFLARE_R2_BUCKET") || "";
  if (!account || !access || !secret || !bucket) throw new Error("Cloudflare R2 credentials are not configured.");
  const host = `${account}.r2.cloudflarestorage.com`;
  const region = "auto", service = "s3", now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const path = `/${bucket}/${objectKey.split("/").map(encodeURIComponent).join("/")}`;
  const payloadHash = await sha256(bytes);
  const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = `PUT\n${path}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const scope = `${date}/${region}/${service}/aws4_request`;
  const toSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256(enc.encode(canonicalRequest))}`;
  const kDate = await hmac(await importHmac(enc.encode("AWS4" + secret)), date);
  const kRegion = await hmac(await importHmac(kDate), region);
  const kService = await hmac(await importHmac(kRegion), service);
  const kSigning = await hmac(await importHmac(kService), "aws4_request");
  const signature = hex(await hmac(await importHmac(kSigning), toSign));
  const authorization = `AWS4-HMAC-SHA256 Credential=${access}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const response = await fetch(`https://${host}${path}`, {
    method: "PUT", headers: {
      Authorization: authorization, "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash, "Content-Type": "application/octet-stream",
    }, body: arrayBuffer(bytes),
  });
  if (!response.ok) throw new Error(`Cloudflare R2 upload failed (${response.status}).`);
  return { objectKey, status: "uploaded" };
}
async function googleDriveAccessToken(): Promise<string> {
  const serviceAccountJson = Deno.env.get("GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON") || "";
  if (serviceAccountJson) {
    const account = JSON.parse(serviceAccountJson);
    if (!account.client_email || !account.private_key) throw new Error("Google Drive service account JSON is incomplete.");
    const now = Math.floor(Date.now() / 1000);
    const b64url = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
    const unsigned = `${b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })))}.${b64url(enc.encode(JSON.stringify({
      iss: account.client_email, scope: "https://www.googleapis.com/auth/drive.file",
      aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    })))}`;
    const key = await crypto.subtle.importKey("pkcs8", arrayBuffer(pemBytes(account.private_key)), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, arrayBuffer(enc.encode(unsigned))));
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64url(signature)}` }),
    });
    if (!response.ok) throw new Error(`Google Drive service-account token request failed (${response.status}).`);
    return (await response.json()).access_token as string;
  }
  const clientId = Deno.env.get("GOOGLE_DRIVE_CLIENT_ID") || "";
  const clientSecret = Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET") || "";
  const refreshToken = Deno.env.get("GOOGLE_DRIVE_REFRESH_TOKEN") || "";
  if (!clientId || !clientSecret || !refreshToken) throw new Error("Google Drive OAuth refresh credentials are not configured.");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken }),
  });
  if (!response.ok) throw new Error(`Google Drive OAuth refresh failed (${response.status}).`);
  return (await response.json()).access_token as string;
}
async function googleDriveUpload(objectKey: string, bytes: Uint8Array) {
  const token = await googleDriveAccessToken();
  const fileName = objectKey.split("/").pop() || objectKey;
  const folder = Deno.env.get("GOOGLE_DRIVE_FOLDER_ID");
  const escapedName = fileName.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
  const query = `name = '${escapedName}' and trashed = false${folder ? ` and '${folder}' in parents` : ""}`;
  const existingResponse = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&pageSize=1&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name)`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!existingResponse.ok) throw new Error(`Google Drive idempotency lookup failed (${existingResponse.status}).`);
  const existingFiles = (await existingResponse.json()).files || [];
  if (existingFiles.length) {
    const existing = existingFiles[0];
    const updateResponse = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existing.id)}?uploadType=media&supportsAllDrives=true`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
      body: arrayBuffer(bytes),
    });
    if (!updateResponse.ok) throw new Error(`Google Drive existing backup update failed (${updateResponse.status}).`);
    return { fileId: existing.id, fileName: existing.name, status: "updated_existing" };
  }
  const metadata: Record<string, unknown> = { name: fileName, mimeType: "application/octet-stream" };
  if (folder) metadata.parents = [folder];
  const boundary = "ims_backup_boundary_2026";
  const prefix = enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`);
  const suffix = enc.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(prefix.length + bytes.length + suffix.length);
  body.set(prefix); body.set(bytes, prefix.length); body.set(suffix, prefix.length + bytes.length);
  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name", {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` }, body: arrayBuffer(body),
  });
  if (!response.ok) throw new Error(`Google Drive upload failed (${response.status}).`);
  const file = await response.json();
  return { fileId: file.id, fileName: file.name, status: "uploaded" };
}
async function googleDriveDelete(fileId: string) {
  const token = await googleDriveAccessToken();
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: "DELETE", headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok && response.status !== 404) throw new Error(`Google Drive delete failed (${response.status}).`);
}
async function r2Delete(objectKey: string) {
  const account = Deno.env.get("CLOUDFLARE_R2_ACCOUNT_ID") || "";
  const access = Deno.env.get("CLOUDFLARE_R2_ACCESS_KEY_ID") || "";
  const secret = Deno.env.get("CLOUDFLARE_R2_SECRET_ACCESS_KEY") || "";
  const bucket = Deno.env.get("CLOUDFLARE_R2_BUCKET") || "";
  if (!account || !access || !secret || !bucket) throw new Error("Cloudflare R2 credentials are not configured.");
  const host = `${account}.r2.cloudflarestorage.com`;
  const region = "auto", service = "s3", now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ""), date = amzDate.slice(0, 8);
  const path = `/${bucket}/${objectKey.split("/").map(encodeURIComponent).join("/")}`;
  const payloadHash = await sha256(new Uint8Array());
  const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = `DELETE\n${path}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const scope = `${date}/${region}/${service}/aws4_request`;
  const toSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256(enc.encode(canonicalRequest))}`;
  const kDate = await hmac(await importHmac(enc.encode("AWS4" + secret)), date);
  const kRegion = await hmac(await importHmac(kDate), region);
  const kService = await hmac(await importHmac(kRegion), service);
  const kSigning = await hmac(await importHmac(kService), "aws4_request");
  const signature = hex(await hmac(await importHmac(kSigning), toSign));
  const response = await fetch(`https://${host}${path}`, {
    method: "DELETE", headers: {
      Authorization: `AWS4-HMAC-SHA256 Credential=${access}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      "x-amz-date": amzDate, "x-amz-content-sha256": payloadHash,
    },
  });
  if (!response.ok && response.status !== 404) throw new Error(`Cloudflare R2 delete failed (${response.status}).`);
}
async function googleDriveDownload(fileId: string): Promise<Uint8Array> {
  const token = await googleDriveAccessToken();
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Google Drive download failed (${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}
async function r2Download(objectKey: string): Promise<Uint8Array> {
  const account = Deno.env.get("CLOUDFLARE_R2_ACCOUNT_ID") || "";
  const access = Deno.env.get("CLOUDFLARE_R2_ACCESS_KEY_ID") || "";
  const secret = Deno.env.get("CLOUDFLARE_R2_SECRET_ACCESS_KEY") || "";
  const bucket = Deno.env.get("CLOUDFLARE_R2_BUCKET") || "";
  if (!account || !access || !secret || !bucket) throw new Error("Cloudflare R2 credentials are not configured.");
  const host = `${account}.r2.cloudflarestorage.com`, region = "auto", service = "s3";
  const now = new Date(), amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ""), date = amzDate.slice(0, 8);
  const path = `/${bucket}/${objectKey.split("/").map(encodeURIComponent).join("/")}`;
  const payloadHash = await sha256(new Uint8Array());
  const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = `GET\n${path}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const scope = `${date}/${region}/${service}/aws4_request`;
  const toSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256(enc.encode(canonicalRequest))}`;
  const kDate = await hmac(await importHmac(enc.encode("AWS4" + secret)), date);
  const kRegion = await hmac(await importHmac(kDate), region);
  const kService = await hmac(await importHmac(kRegion), service);
  const kSigning = await hmac(await importHmac(kService), "aws4_request");
  const signature = hex(await hmac(await importHmac(kSigning), toSign));
  const response = await fetch(`https://${host}${path}`, {
    headers: {
      Authorization: `AWS4-HMAC-SHA256 Credential=${access}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      "x-amz-date": amzDate, "x-amz-content-sha256": payloadHash,
    },
  });
  if (!response.ok) throw new Error(`Cloudflare R2 download failed (${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}
async function downloadVerifiedBackup(admin: SupabaseClient, run: any) {
  const errors: string[] = [];
  const candidates: Array<{ name: string; load: () => Promise<Uint8Array> }> = [];
  const primaryPath = run.destinations?.supabase_private?.path;
  if (primaryPath) candidates.push({ name: "supabase_private", load: async () => {
    const { data, error } = await admin.storage.from("ims-backups").download(primaryPath);
    if (error || !data) throw new Error(error?.message || "Private storage object is missing.");
    return new Uint8Array(await data.arrayBuffer());
  }});
  const driveId = run.destinations?.google_drive?.fileId;
  if (driveId) candidates.push({ name: "google_drive", load: () => googleDriveDownload(driveId) });
  const r2Key = run.destinations?.cloudflare_r2?.objectKey;
  if (r2Key) candidates.push({ name: "cloudflare_r2", load: () => r2Download(r2Key) });
  for (const candidate of candidates) {
    try {
      const bytes = await candidate.load();
      const checksum = await sha256(bytes);
      if (!run.checksum_hex || !safeEqual(checksum, run.checksum_hex)) throw new Error("SHA-256 checksum mismatch.");
      return { bytes, checksum, source: candidate.name };
    } catch (error) {
      errors.push(candidate.name + ": " + (error instanceof Error ? error.message : "download failed"));
    }
  }
  throw new Error("No backup destination returned a checksum-verified copy. " + errors.join(" | "));
}
async function pruneRetention(admin: SupabaseClient, actorId: string | null, actorType: string) {
  const { data: settings, error: settingsError } = await admin.from("ims_backup_settings")
    .select("daily_retention_days,monthly_retention_count,yearly_retention_count").eq("id", true).single();
  if (settingsError) throw settingsError;
  const { data: runs, error } = await admin.from("ims_backup_runs")
    .select("id,backup_date,backup_kind,status,destinations")
    .in("status", ["completed", "restored", "partial"]).order("backup_date", { ascending: false }).limit(2000);
  if (error) throw error;
  // Only partial runs explicitly marked as retention-prune retries are eligible.
  // Incomplete backup uploads remain untouched by retention cleanup.
  const candidates = (runs || []).filter(isBackupRetentionCandidate);
  const keep = new Set<string>();
  candidates.filter((run: any) => run.backup_kind === "manual").forEach((run: any) => keep.add(run.id));
  candidates.filter((run: any) => run.backup_kind !== "manual").slice(0, settings.daily_retention_days)
    .forEach((run: any) => keep.add(run.id));
  const monthLatest = new Map<string, any>(), yearLatest = new Map<string, any>();
  for (const run of candidates) {
    const month = String(run.backup_date).slice(0, 7), year = String(run.backup_date).slice(0, 4);
    if (!monthLatest.has(month)) monthLatest.set(month, run);
    if (!yearLatest.has(year)) yearLatest.set(year, run);
  }
  [...monthLatest.values()].slice(0, settings.monthly_retention_count).forEach((run: any) => keep.add(run.id));
  [...yearLatest.values()].slice(0, settings.yearly_retention_count).forEach((run: any) => keep.add(run.id));
  const results: Array<{ id: string; pruned: boolean; errors: string[] }> = [];
  for (const run of candidates) {
    if (keep.has(run.id)) continue;
    const destinations = { ...(run.destinations || {}) } as Record<string, any>;
    const errors: string[] = [];
    // Persist the retry marker before deleting any remote object. If the
    // final metadata write fails, the next retention pass can safely resume.
    destinations._retention = { pending: true, lastAttemptAt: new Date().toISOString() };
    const { error: claimError } = await admin.from("ims_backup_runs").update({
      status: "partial", destinations, updated_at: new Date().toISOString(),
    }).eq("id", run.id);
    if (claimError) {
      errors.push("Could not persist retention retry marker: " + claimError.message);
      results.push({ id: run.id, pruned: false, errors });
      continue;
    }
    const primaryPath = destinations.supabase_private?.path;
    if (primaryPath) {
      const removed = await admin.storage.from("ims-backups").remove([primaryPath]);
      if (removed.error) errors.push("Supabase Private Storage: " + removed.error.message);
      else destinations.supabase_private = { status: "pruned" };
    }
    const driveId = destinations.google_drive?.fileId;
    if (driveId) {
      try { await googleDriveDelete(driveId); destinations.google_drive = { status: "pruned" }; }
      catch (error) { errors.push("Google Drive: " + (error instanceof Error ? error.message : "delete failed")); }
    }
    const r2Key = destinations.cloudflare_r2?.objectKey;
    if (r2Key) {
      try { await r2Delete(r2Key); destinations.cloudflare_r2 = { status: "pruned" }; }
      catch (error) { errors.push("Cloudflare R2: " + (error instanceof Error ? error.message : "delete failed")); }
    }
    const fullyPruned = errors.length === 0;
    destinations._retention = { pending: !fullyPruned, lastAttemptAt: new Date().toISOString() };
    const { error: updateError } = await admin.from("ims_backup_runs").update({
      status: fullyPruned ? "pruned" : "partial",
      destinations, last_error: errors.join("; ").slice(0, 1000) || null, updated_at: new Date().toISOString(),
    }).eq("id", run.id);
    if (updateError) errors.push("Metadata: " + updateError.message);
    await audit(admin, run.id, actorId, actorType, "retention_pruned", null, { fullyPruned, errors });
    results.push({ id: run.id, pruned: fullyPruned, errors });
  }
  return results;
}
async function retryUpload<T>(label: string, operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try { return await operation(); }
    catch (error) {
      lastError = error;
      if (attempt + 1 < attempts) await new Promise(resolve => setTimeout(resolve, 500 * (2 ** attempt)));
    }
  }
  throw new Error(`${label} failed after ${attempts} attempts: ${lastError instanceof Error ? lastError.message : "unknown upload error"}`);
}
async function snapshot(admin: SupabaseClient) {
  const { data, error } = await admin.rpc("ims_build_backup_snapshot");
  if (error) throw new Error("Consistent database snapshot failed: " + error.message);
  if (!data || typeof data !== "object" || !data.tables || typeof data.tables !== "object") {
    throw new Error("Database snapshot RPC returned an invalid bundle.");
  }
  const rowCounts: Record<string, number> = {};
  for (const [table, rows] of Object.entries(data.tables as Record<string, unknown>)) {
    if (!Array.isArray(rows)) throw new Error("Snapshot table payload is invalid: " + table);
    rowCounts[table] = rows.length;
  }
  return { ...data, rowCounts };
}
function validateBackupEnvelope(value: any) {
  if (!value || value.version !== 1 || value.algorithm !== "AES-256-GCM"
    || typeof value.iv !== "string" || typeof value.ciphertext !== "string") {
    throw new Error("Backup encryption envelope is invalid or unsupported.");
  }
  const iv = fromB64(value.iv);
  const ciphertext = fromB64(value.ciphertext);
  if (iv.length !== 12 || ciphertext.length < 16) {
    throw new Error("Backup encryption envelope has invalid IV or ciphertext length.");
  }
  return { iv, ciphertext };
}
function validateBackupBundle(value: any) {
  if (!value || typeof value !== "object" || value.schemaVersion !== 1
    || !value.tables || typeof value.tables !== "object" || Array.isArray(value.tables)) {
    throw new Error("Backup snapshot schema is invalid or unsupported.");
  }
  const allowedTables = new Set([
    "org_units", "user_profiles", "user_scope_assignments", "approval_events", "audit_log",
    "sku_items", "reporting_cycles", "monthly_targets", "work_calendar_days", "sales_work_calendar",
    "sales_entry_date_unlocks", "daily_sales_entries", "sales_entry_reports", "sales_entry_lines",
    "sales_entry_workflow_events", "sku_stock_documents", "sku_stock_ledger",
    "ims_device_registry", "ims_device_role_permissions", "ims_device_approval_events",
    "ims_device_telemetry", "ims_alert_delivery_events", "ims_reminder_jobs", "ims_device_audit_events",
    "ims_device_security_incidents", "ims_device_reactivation_requests", "ims_device_alerts",
    "ims_device_alert_escalation_events", "ims_device_alert_escalation_settings",
    "ims_global_reminder_policy", "ims_reminder_policies", "ims_regional_reminder_policies",
  ]);
  const verifiedCounts: Record<string, number> = {};
  for (const [table, rows] of Object.entries(value.tables)) {
    if (!allowedTables.has(table)) throw new Error("Backup snapshot contains an unsupported table: " + table);
    if (!Array.isArray(rows)) throw new Error("Backup snapshot contains an invalid table payload: " + table);
    verifiedCounts[table] = rows.length;
  }
  if (value.rowCounts !== undefined && value.rowCounts !== null) {
    if (typeof value.rowCounts !== "object" || Array.isArray(value.rowCounts)) {
      throw new Error("Backup snapshot row-count metadata is invalid.");
    }
    const suppliedCounts = value.rowCounts as Record<string, unknown>;
    const suppliedKeys = Object.keys(suppliedCounts).sort();
    const verifiedKeys = Object.keys(verifiedCounts).sort();
    if (suppliedKeys.length !== verifiedKeys.length
      || suppliedKeys.some((key, index) => key !== verifiedKeys[index])
      || verifiedKeys.some(key => !Number.isSafeInteger(suppliedCounts[key])
        || suppliedCounts[key] !== verifiedCounts[key])) {
      throw new Error("Backup snapshot row counts do not match its table contents.");
    }
  }
  return { ...value, rowCounts: verifiedCounts };
}
async function encryptBundle(value: unknown) {
  const secret = Deno.env.get("IMS_BACKUP_ENCRYPTION_KEY") || "";
  if (!secret) throw new Error("IMS_BACKUP_ENCRYPTION_KEY is not configured.");
  const raw = fromB64(secret);
  if (raw.length !== 32) throw new Error("IMS_BACKUP_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  const key = await crypto.subtle.importKey("raw", arrayBuffer(raw), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: arrayBuffer(iv) }, key, arrayBuffer(jsonBytes(value))));
  const envelope = jsonBytes({ version: 1, algorithm: "AES-256-GCM", iv: b64(iv), ciphertext: b64(cipher) });
  if (envelope.length > 500 * 1024 * 1024) throw new Error("Encrypted backup exceeds the configured 500 MB private bucket limit.");
  return { bytes: envelope, checksum: await sha256(envelope) };
}
async function adminActor(req: Request, admin: SupabaseClient) {
  const cronSecret = Deno.env.get("IMS_BACKUP_CRON_SECRET") || "";
  const supplied = req.headers.get("x-ims-backup-cron-secret") || "";
  if (cronSecret && supplied && safeEqual(cronSecret, supplied)) return { actorId: null, actorType: "scheduler" as const };
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) throw new Error("Authentication required.");
  const { data: { user }, error } = await admin.auth.getUser(jwt);
  if (error || !user) throw new Error("Authentication required.");
  const { data: roles, error: roleError } = await admin.from("user_scope_assignments")
    .select("role").eq("user_id", user.id).eq("is_active", true).eq("is_primary", true);
  if (roleError) throw roleError;
  if (!(roles || []).some((x: { role: string }) => ["admin", "system_admin", "national_admin"].includes(x.role))) {
    throw new Error("Only Admin can manage IMS backups.");
  }
  return { actorId: user.id, actorType: "admin" as const };
}
async function notifyBackupAdmins(admin: SupabaseClient, runId: string | null, title: string, message: string, severity = "high") {
  const { data, error } = await admin.from("user_scope_assignments").select("user_id")
    .in("role", ["admin", "system_admin", "national_admin"]).eq("is_active", true).eq("is_primary", true);
  if (error) throw error;
  const recipients = [...new Set((data || []).map((row: { user_id: string }) => row.user_id))];
  const rows = (recipients.length ? recipients : [null]).map(recipient_user_id => ({
    backup_run_id: runId, recipient_user_id, severity, title, message,
  }));
  const { error: insertError } = await admin.from("ims_backup_alerts").insert(rows);
  if (insertError) throw insertError;
}
async function audit(admin: SupabaseClient, runId: string | null, actorId: string | null, actorType: string, action: string, destination: string | null, details: Record<string, unknown>, reason = "") {
  const { error } = await admin.from("ims_backup_audit_events").insert({
    backup_run_id: runId, actor_user_id: actorId, actor_type: actorType,
    action, destination, details, reason,
  });
  if (error) throw error;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  let admin: SupabaseClient | null = null;
  let runId: string | null = null;
  let restoreRunId: string | null = null;
  let restoreSucceeded = false;
  let actorId: string | null = null;
  let actorType = "system";
  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) throw new Error("Supabase service credentials are unavailable.");
    admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const actor = await adminActor(req, admin);
    actorId = actor.actorId; actorType = actor.actorType;
    const body = await req.json();
    const operation = typeof body.operation === "string" ? body.operation : "";
    if (actorType === "scheduler" && operation !== "run_backup") {
      return reply({ error: "The scheduled backup credential is restricted to the run_backup operation." }, 403);
    }
    if (operation === "get_settings") {
      const { data, error } = await admin.from("ims_backup_settings").select("*").eq("id", true).single();
      if (error) throw error;
      return reply({
        settings: { ...data, daily_backup_time: String(data.daily_backup_time).slice(0, 5) },
        integrations: {
          encryptionKeyConfigured: Boolean(Deno.env.get("IMS_BACKUP_ENCRYPTION_KEY")),
          googleDriveConfigured: Boolean(Deno.env.get("GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON") || (Deno.env.get("GOOGLE_DRIVE_CLIENT_ID") && Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET") && Deno.env.get("GOOGLE_DRIVE_REFRESH_TOKEN"))),
          cloudflareR2Configured: Boolean(Deno.env.get("CLOUDFLARE_R2_ACCOUNT_ID") && Deno.env.get("CLOUDFLARE_R2_ACCESS_KEY_ID") && Deno.env.get("CLOUDFLARE_R2_SECRET_ACCESS_KEY") && Deno.env.get("CLOUDFLARE_R2_BUCKET")),
          cronSecretConfigured: Boolean(Deno.env.get("IMS_BACKUP_CRON_SECRET")),
        },
      });
    }
    if (operation === "update_settings") {
      const enabled = body.enabled === true;
      if (enabled) {
        const missing: string[] = [];
        if (!Deno.env.get("IMS_BACKUP_ENCRYPTION_KEY")) missing.push("IMS_BACKUP_ENCRYPTION_KEY");
        const googleDriveConfigured = Boolean(Deno.env.get("GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON")
          || (Deno.env.get("GOOGLE_DRIVE_CLIENT_ID") && Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET") && Deno.env.get("GOOGLE_DRIVE_REFRESH_TOKEN")));
        if (!googleDriveConfigured) missing.push("Google Drive credentials");
        if (!Deno.env.get("CLOUDFLARE_R2_ACCOUNT_ID") || !Deno.env.get("CLOUDFLARE_R2_ACCESS_KEY_ID")
          || !Deno.env.get("CLOUDFLARE_R2_SECRET_ACCESS_KEY") || !Deno.env.get("CLOUDFLARE_R2_BUCKET")) {
          missing.push("Cloudflare R2 credentials");
        }
        if (!Deno.env.get("IMS_BACKUP_CRON_SECRET")) missing.push("IMS_BACKUP_CRON_SECRET");
        if (missing.length) {
          return reply({ error: "Automatic backups cannot be enabled until all required integrations are configured: " + missing.join(", ") + "." }, 400);
        }
      }
      const time = typeof body.dailyBackupTime === "string" ? body.dailyBackupTime : "00:00";
      const daily = Number(body.dailyRetentionDays), monthly = Number(body.monthlyRetentionCount);
      const yearly = Number(body.yearlyRetentionCount), retries = Number(body.retryLimit);
      const timeParts = time.split(":");
      const hour = Number(timeParts[0]), minute = Number(timeParts[1]);
      if (time !== "00:00" || timeParts.length !== 2 || !Number.isInteger(hour) || hour < 0 || hour > 23
        || !Number.isInteger(minute) || minute < 0 || minute > 59
        || !Number.isInteger(daily) || daily < 1 || daily > 365
        || !Number.isInteger(monthly) || monthly < 1 || monthly > 60
        || !Number.isInteger(yearly) || yearly < 1 || yearly > 20
        || !Number.isInteger(retries) || retries < 1 || retries > 20) {
        return reply({ error: "Invalid backup schedule or retention settings." }, 400);
      }
      const { data, error } = await admin.from("ims_backup_settings").update({
        enabled, daily_backup_time: time, daily_retention_days: daily,
        monthly_retention_count: monthly, yearly_retention_count: yearly,
        retry_limit: retries, updated_by: actorId, updated_at: new Date().toISOString(),
      }).eq("id", true).select("*").single();
      if (error) throw error;
      await audit(admin, null, actorId, actorType, "settings_changed", null, {
        enabled, dailyBackupTime: time, dailyRetentionDays: daily,
        monthlyRetentionCount: monthly, yearlyRetentionCount: yearly, retryLimit: retries,
      });
      const { data: scheduleConfigured, error: scheduleError } = await admin.rpc("ims_ensure_backup_cron_schedule");
      if (scheduleError || (enabled && scheduleConfigured !== true)) {
        const configurationError = scheduleError?.message || "Required Supabase Vault entries or pg_cron scheduling are not ready.";
        const { data: disabledSettings, error: rollbackError } = await admin.from("ims_backup_settings")
          .update({ enabled: false, updated_by: actorId, updated_at: new Date().toISOString() })
          .eq("id", true).select("*").single();
        if (rollbackError) throw rollbackError;
        await admin.rpc("ims_ensure_backup_cron_schedule");
        await audit(admin, null, actorId, actorType, "settings_changed", null, {
          enabled: false, rejectedEnableAttempt: true, reason: configurationError,
        });
        return reply({
          settings: { ...disabledSettings, daily_backup_time: String(disabledSettings.daily_backup_time).slice(0, 5) },
          scheduleConfigured: false, configurationError,
        });
      }
      return reply({ settings: { ...data, daily_backup_time: String(data.daily_backup_time).slice(0, 5) }, scheduleConfigured: scheduleConfigured === true });
    }
    if (operation === "run_backup") {
      const { data: settings, error: settingsError } = await admin.from("ims_backup_settings").select("*").eq("id", true).single();
      if (settingsError) throw settingsError;
      if (actorType === "scheduler" && settings.enabled !== true) return reply({ skipped: true, reason: "IMS Backup & Recovery is disabled in Admin Settings." });
      const missing = ["IMS_BACKUP_ENCRYPTION_KEY","CLOUDFLARE_R2_ACCOUNT_ID","CLOUDFLARE_R2_ACCESS_KEY_ID","CLOUDFLARE_R2_SECRET_ACCESS_KEY","CLOUDFLARE_R2_BUCKET"]
        .filter(name => !Deno.env.get(name));
      const googleDriveConfigured = Boolean(Deno.env.get("GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON") || (Deno.env.get("GOOGLE_DRIVE_CLIENT_ID") && Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET") && Deno.env.get("GOOGLE_DRIVE_REFRESH_TOKEN")));
      if (!googleDriveConfigured) missing.push("Google Drive service-account JSON or OAuth client ID/secret/refresh token");
      if (missing.length) throw new Error(`Backup destinations are not fully configured: ${missing.join(", ")}.`);
      const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
      const backupKind = body.backupKind === "manual" ? "manual" : "daily";
      let selectedRun: { id: string } | null = null;
      if (backupKind === "daily") {
        const { data: existing, error: existingError } = await admin.from("ims_backup_runs")
          .select("id,status,checksum_hex").eq("backup_date", date).eq("backup_kind", "daily")
          .in("status", ["queued", "running", "partial", "completed", "restored"]).maybeSingle();
        if (existingError) throw existingError;
        if (existing && existing.status === "partial") {
          const { data: resumed, error: resumeError } = await admin.from("ims_backup_runs")
            .update({ status: "running", started_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() })
            .eq("id", existing.id).eq("status", "partial").select("id").maybeSingle();
          if (resumeError) throw resumeError;
          if (resumed) selectedRun = resumed;
          else return reply({ skipped: true, backupId: existing.id, status: "running", reason: "Another backup retry has already claimed this daily run." });
        } else if (existing) {
          return reply({ success: existing.status === "completed" || existing.status === "restored", skipped: true, backupId: existing.id, status: existing.status, checksum: existing.checksum_hex, reason: "A daily backup for this Bangladesh date already exists; duplicate run prevented." });
        }
      }
      if (!selectedRun) {
        const { data: created, error: runError } = await admin.from("ims_backup_runs").insert({
          backup_date: date, status: "running", backup_kind: backupKind,
          started_at: new Date().toISOString(), created_by: actorId,
        }).select("id").single();
        if (runError) {
          if (runError.code === "23505" && backupKind === "daily") {
            const { data: existing } = await admin.from("ims_backup_runs")
              .select("id,status,checksum_hex").eq("backup_date", date).eq("backup_kind", "daily")
              .in("status", ["queued", "running", "partial", "completed", "restored"]).maybeSingle();
            if (existing) return reply({ success: existing.status === "completed" || existing.status === "restored", skipped: true, backupId: existing.id, status: existing.status, checksum: existing.checksum_hex, reason: "Concurrent daily backup request was deduplicated." });
          }
          throw runError;
        }
        selectedRun = created;
      }
      runId = selectedRun.id;
      await audit(admin, runId, actorId, actorType, "backup_started", null, { date });
      const bundle = await snapshot(admin);
      const encrypted = await encryptBundle(bundle);
      const key = `ims-backups/${date}/${runId}.json.enc`;
      const storage = admin.storage.from("ims-backups");
      await retryUpload("Supabase Private Storage", async () => {
        const primary = await storage.upload(key, encrypted.bytes, { contentType: "application/octet-stream", upsert: true });
        if (primary.error) throw new Error(primary.error.message);
        return primary.data;
      }, Number(settings.retry_limit) || 5);
      const destinations: Record<string, unknown> = { supabase_private: { status: "uploaded", path: key } };
      await audit(admin, runId, actorId, actorType, "backup_destination_uploaded", "supabase_private", { path: key });
      const results = await Promise.allSettled([
        retryUpload("Google Drive", () => googleDriveUpload(key, encrypted.bytes), Number(settings.retry_limit) || 5),
        retryUpload("Cloudflare R2", () => r2Upload(key, encrypted.bytes), Number(settings.retry_limit) || 5),
      ]);
      const names = ["google_drive", "cloudflare_r2"];
      for (let i = 0; i < results.length; i++) {
        const result = results[i];
        destinations[names[i]] = result.status === "fulfilled" ? result.value : { status: "failed", error: result.reason instanceof Error ? result.reason.message : "Upload failed." };
        if (result.status === "fulfilled") await audit(admin, runId, actorId, actorType, "backup_destination_uploaded", names[i], result.value as Record<string, unknown>);
        else await audit(admin, runId, actorId, actorType, "backup_failed", names[i], { error: String(result.reason) });
      }
      const allOk = results.every(result => result.status === "fulfilled");
      const { error: updateError } = await admin.from("ims_backup_runs").update({
        status: allOk ? "completed" : "partial", checksum_hex: encrypted.checksum,
        encrypted_size_bytes: encrypted.bytes.length, row_counts: bundle.rowCounts,
        destinations, completed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("id", runId);
      if (updateError) throw updateError;
      await audit(admin, runId, actorId, actorType, allOk ? "backup_completed" : "backup_failed", null, { checksum: encrypted.checksum, rowCounts: bundle.rowCounts });
      if (!allOk) {
        await notifyBackupAdmins(admin, runId, "IMS Backup partially failed", "One or more approved backup destinations failed after automatic retries. Review the Backup & Recovery destination status.", "critical");
      } else {
        await admin.from("ims_backup_alerts").update({ status: "resolved", resolved_at: new Date().toISOString() })
          .in("status", ["new", "acknowledged"]);
      }
      const pruned = allOk ? await pruneRetention(admin, actorId, actorType) : [];
      return reply({ success: allOk, backupId: runId, status: allOk ? "completed" : "partial", checksum: encrypted.checksum, rowCounts: bundle.rowCounts, destinations, retention: pruned });
    }
    if (operation === "prune_retention") {
      const results = await pruneRetention(admin, actorId, actorType);
      return reply({ success: results.every(item => item.pruned), retention: results });
    }
    if (operation === "acknowledge_backup_alert") {
      const alertId = typeof body.alertId === "string" ? body.alertId : "";
      if (!/^[0-9a-f-]{36}$/i.test(alertId)) throw new Error("A valid backup alert ID is required.");
      const { data, error } = await admin.from("ims_backup_alerts").update({
        status: "acknowledged", acknowledged_by: actorId, acknowledged_at: new Date().toISOString(),
      }).eq("id", alertId).eq("status", "new").select("id,status,acknowledged_at").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Backup alert is missing or already acknowledged.");
      await audit(admin, null, actorId, actorType, "backup_alert_acknowledged", null, { alertId });
      return reply({ alert: data });
    }
    if (operation === "list_backup_alerts") {
      const { data, error } = await admin.from("ims_backup_alerts").select("*").order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return reply({ alerts: data || [] });
    }
    if (operation === "list_backups") {
      const { data, error } = await admin.from("ims_backup_runs").select("id,backup_date,status,backup_kind,checksum_hex,encrypted_size_bytes,destinations,created_at,completed_at").order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return reply({ backups: data || [] });
    }
    if (operation === "restore_backup") {
      if (actorType !== "admin" || !actorId) throw new Error("Only an authenticated Admin can restore a backup.");
      if (body.confirmRestore !== true) throw new Error("Explicit restore confirmation is required.");
      const backupId = typeof body.backupId === "string" ? body.backupId : "";
      const { data: run, error: runError } = await admin.from("ims_backup_runs").select("*").eq("id", backupId).single();
      if (runError) throw runError;
      if (!["completed", "partial", "restored"].includes(run.status) || !run.checksum_hex || !run.destinations) {
        throw new Error("Selected backup is not eligible for restore.");
      }
      restoreRunId = run.id;
      await audit(admin, run.id, actorId, actorType, "restore_started", null, { checksum: run.checksum_hex, confirmed: true });
      const verified = await downloadVerifiedBackup(admin, run);
      const bytes = verified.bytes;
      const checksum = verified.checksum;
      await audit(admin, run.id, actorId, actorType, "backup_downloaded", verified.source, { checksum, bytes: bytes.length });
      const envelope = validateBackupEnvelope(JSON.parse(new TextDecoder().decode(bytes)));
      const raw = fromB64(Deno.env.get("IMS_BACKUP_ENCRYPTION_KEY") || "");
      if (raw.length !== 32) throw new Error("Backup encryption key is not configured correctly.");
      const key = await crypto.subtle.importKey("raw", arrayBuffer(raw), "AES-GCM", false, ["decrypt"]);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: arrayBuffer(envelope.iv) }, key, arrayBuffer(envelope.ciphertext));
      const bundle = validateBackupBundle(JSON.parse(new TextDecoder().decode(plain)));
      const { data: restoreResult, error: restoreError } = await admin.rpc("ims_restore_backup_snapshot", {
        p_snapshot: bundle, p_actor_user_id: actorId, p_confirm: true,
      });
      if (restoreError) throw new Error(restoreError.message);
      restoreSucceeded = true;
      await audit(admin, run.id, actorId, actorType, "restore_completed", verified.source, { checksum, result: restoreResult as Record<string, unknown> });
      const { error: statusError } = await admin.from("ims_backup_runs").update({
        status: "restored", updated_at: new Date().toISOString(),
      }).eq("id", run.id);
      return reply({ success: true, backupId: run.id, restore: restoreResult, metadataUpdated: !statusError });
    }
    if (operation === "preview_restore") {
      const backupId = typeof body.backupId === "string" ? body.backupId : "";
      const { data: run, error } = await admin.from("ims_backup_runs").select("*").eq("id", backupId).single();
      if (error) throw error;
      if (!run.checksum_hex || !run.destinations) throw new Error("Backup has no checksum-verified destination metadata.");
      const verified = await downloadVerifiedBackup(admin, run);
      const bytes = verified.bytes;
      const checksum = verified.checksum;
      await audit(admin, run.id, actorId, actorType, "backup_downloaded", verified.source, { checksum, bytes: bytes.length });
      const envelope = validateBackupEnvelope(JSON.parse(new TextDecoder().decode(bytes)));
      const raw = fromB64(Deno.env.get("IMS_BACKUP_ENCRYPTION_KEY") || "");
      if (raw.length !== 32) throw new Error("Backup encryption key is not configured correctly.");
      const key = await crypto.subtle.importKey("raw", arrayBuffer(raw), "AES-GCM", false, ["decrypt"]);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: arrayBuffer(envelope.iv) }, key, arrayBuffer(envelope.ciphertext));
      const bundle = validateBackupBundle(JSON.parse(new TextDecoder().decode(plain)));
      await audit(admin, run.id, actorId, actorType, "restore_previewed", verified.source, { checksum, rowCounts: bundle.rowCounts });
      return reply({ previewOnly: true, restoreEnabled: false, backupId: run.id, backupDate: run.backup_date, checksumVerified: true, rowCounts: bundle.rowCounts, message: "Integrity and contents preview passed. Confirm explicitly to restore this backup." });
    }
    return reply({ error: "Unsupported backup operation." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Backup operation failed.";
    if (admin && restoreRunId && !restoreSucceeded) {
      try { await audit(admin, restoreRunId, actorId, actorType, "restore_failed", null, { error: message }); }
      catch { /* retain the original restore failure */ }
    }
    if (admin && runId) {
      // Keep daily runs retryable after any interrupted stage. Marking a
      // run "failed" would exclude it from the daily retry lookup while the
      // unique (backup_date, backup_kind) key still prevents a replacement.
      try {
        const { error: retryStateError } = await admin.from("ims_backup_runs")
          .update({ status: "partial", last_error: message.slice(0, 1000), updated_at: new Date().toISOString() })
          .eq("id", runId);
        if (retryStateError) throw retryStateError;
      } catch { /* preserve the original failure; continue independent alerting */ }
      try {
        await audit(admin, runId, actorId, actorType, "backup_failed", null, { error: message });
      } catch { /* alert delivery must not depend on audit availability */ }
      try {
        await notifyBackupAdmins(admin, runId, "IMS Backup failed", message.slice(0, 900), "critical");
      } catch { /* retain the original operation failure */ }
    }
    const status = /Authentication|required|Only Admin/i.test(message) ? 403 : 500;
    return reply({ error: message }, status);
  }
});

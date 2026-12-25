import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
type Assignment = { role: string; org_unit_id: string | null; is_primary: boolean; is_active: boolean };
type OrgUnit = { id: string; parent_id: string | null; unit_type: string; code: string; name: string };
type Device = {
  id: string; owner_user_id: string; org_unit_id: string | null; role_snapshot: string;
  status: string; installation_id: string; employee_code_snapshot: string; employee_name_snapshot: string;
};
const allowedDeviceRoles = new Set(["so", "asm", "rsm", "admin", "system_admin", "national_admin", "mis", "it", "division_manager", "zone_manager"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const textValue = (value: unknown, max = 120) => typeof value === "string" ? value.trim().slice(0, max) : "";

function response(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}
function cleanError(error: unknown) {
  return error instanceof Error ? error.message : "Request could not be completed.";
}
async function getUnit(admin: SupabaseClient, id: string | null): Promise<OrgUnit | null> {
  if (!id) return null;
  const { data, error } = await admin.from("org_units").select("id,parent_id,unit_type,code,name").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as OrgUnit | null;
}
async function getAncestors(admin: SupabaseClient, id: string | null) {
  const result: Record<string, OrgUnit> = {};
  let current = await getUnit(admin, id);
  for (let depth = 0; current && depth < 7; depth += 1) {
    result[current.unit_type] = current;
    current = current.parent_id ? await getUnit(admin, current.parent_id) : null;
  }
  return result;
}
async function activeAssignments(admin: SupabaseClient, userId: string) {
  const { data, error } = await admin.from("user_scope_assignments")
    .select("role,org_unit_id,is_primary,is_active").eq("user_id", userId).eq("is_active", true);
  if (error) throw error;
  return (data || []) as Assignment[];
}
async function actorHasCapability(admin: SupabaseClient, userId: string, capability: string, scopeUnitId?: string | null) {
  let query = admin.from("ims_device_role_permissions").select("id").eq("user_id", userId).eq("capability_key", capability);
  if (scopeUnitId) query = query.or("scope_unit_id.is.null,scope_unit_id.eq." + scopeUnitId);
  else query = query.is("scope_unit_id", null);
  const { data, error } = await query.limit(1);
  if (error) throw error;
  return Boolean(data?.length);
}
async function writeAudit(admin: SupabaseClient, device: Device | null, actorId: string, actorRole: string, action: string, reason: string, beforeData?: unknown, afterData?: unknown) {
  const { error } = await admin.from("ims_device_audit_events").insert({
    device_id: device?.id || null, actor_user_id: actorId, actor_role: actorRole,
    action, reason, before_data: beforeData ?? null, after_data: afterData ?? null,
  });
  if (error) throw error;
}
async function findApprover(admin: SupabaseClient, role: string, scopeId: string | null) {
  if (!scopeId) return { userId: null as string | null, ambiguous: false };
  const { data, error } = await admin.from("user_scope_assignments")
    .select("user_id").eq("role", role).eq("org_unit_id", scopeId).eq("is_active", true);
  if (error) throw error;
  const ids = [...new Set((data || []).map((row: { user_id: string }) => row.user_id))];
  return { userId: ids.length === 1 ? ids[0] : null, ambiguous: ids.length > 1 };
}
async function getDevice(admin: SupabaseClient, deviceId: string) {
  const { data, error } = await admin.from("ims_device_registry")
    .select("id,owner_user_id,org_unit_id,role_snapshot,status,installation_id,employee_code_snapshot,employee_name_snapshot")
    .eq("id", deviceId).maybeSingle();
  if (error) throw error;
  return data as Device | null;
}
async function actorRoleForScope(admin: SupabaseClient, actorId: string, role: string, scopeId: string) {
  const { data, error } = await admin.from("user_scope_assignments").select("role")
    .eq("user_id", actorId).eq("role", role).eq("org_unit_id", scopeId).eq("is_active", true).limit(2);
  if (error) throw error;
  return (data || []).length === 1;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) throw new Error("IMS device service is not configured.");

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return response({ error: "Authentication required." }, 401);
    const verifier = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await verifier.auth.getUser(token);
    if (authError || !authData.user) return response({ error: "Invalid or expired session." }, 401);
    const actorId = authData.user.id;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const { data: profile, error: profileError } = await admin.from("user_profiles")
      .select("user_id,display_name,employee_code,is_active").eq("user_id", actorId).maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.is_active) return response({ error: "Active employee profile is required." }, 403);
    const assignments = await activeAssignments(admin, actorId);
    const activeRoleAssignments = assignments.filter(item => allowedDeviceRoles.has(item.role));
    const primary = activeRoleAssignments.filter(item => item.is_primary);
    const ownAssignment = primary.length === 1 ? primary[0] : activeRoleAssignments.length === 1 ? activeRoleAssignments[0] : null;
    const actorRole = ownAssignment?.role || "unassigned";
    const body = await req.json();
    const operation = textValue(body?.operation, 48);

    if (operation === "request_registration") {
      if (!ownAssignment || !allowedDeviceRoles.has(ownAssignment.role)) return response({ error: "A single active primary organization assignment is required before device registration." }, 403);
      const installationId = textValue(body.installationId, 64);
      if (!uuidPattern.test(installationId)) return response({ error: "A valid random installation ID is required." }, 400);
      const role = ownAssignment.role;
      const globalRole = ["admin", "system_admin", "national_admin", "mis", "it"].includes(role);
      if (!globalRole && !ownAssignment.org_unit_id) return response({ error: "An active organization scope is required." }, 403);
      const ancestors = await getAncestors(admin, ownAssignment.org_unit_id);
      let status = "pending_admin_exception";
      let assignedApprover: string | null = null;
      let approvalStage = "admin_exception_decision";
      if (role === "so") {
        const area = ancestors.asm_area;
        const approver = await findApprover(admin, "asm", area?.id || null);
        if (approver.userId && approver.userId !== actorId && !approver.ambiguous) {
          status = "pending_asm_review"; assignedApprover = approver.userId; approvalStage = "asm_recommendation";
        }
      } else if (role === "asm") {
        const approver = await findApprover(admin, "rsm", ancestors.region?.id || null);
        if (approver.userId && approver.userId !== actorId && !approver.ambiguous) {
          status = "pending_rsm_decision"; assignedApprover = approver.userId; approvalStage = "rsm_decision";
        }
      } else if (role === "rsm") {
        const approver = await findApprover(admin, "division_manager", ancestors.division?.id || null);
        if (approver.userId && approver.userId !== actorId && !approver.ambiguous) {
          status = "pending_division_manager"; assignedApprover = approver.userId; approvalStage = "division_manager_decision";
        }
      }
      if (globalRole) status = "pending_admin_exception";
      const { data: existing, error: existingError } = await admin.from("ims_device_registry")
        .select("id,status").eq("owner_user_id", actorId).eq("installation_id", installationId).maybeSingle();
      if (existingError) throw existingError;
      if (existing) return response({ deviceId: existing.id, status: existing.status, alreadyRegistered: true });
      const insert = {
        owner_user_id: actorId, installation_id: installationId, org_unit_id: ownAssignment.org_unit_id,
        role_snapshot: role, employee_code_snapshot: profile.employee_code || "",
        employee_name_snapshot: profile.display_name || "", manufacturer: textValue(body.manufacturer),
        device_model: textValue(body.deviceModel), os_version: textValue(body.osVersion),
        app_version: textValue(body.appVersion), device_designation: body.designation === "primary" ? "primary" : "secondary",
        status,
      };
      const { data: created, error: insertError } = await admin.from("ims_device_registry").insert(insert).select("id,status").single();
      if (insertError) throw insertError;
      await admin.from("ims_device_approval_events").insert({
        device_id: created.id, stage: approvalStage, action: status === "pending_admin_exception" ? "exception_queued" : "forwarded",
        actor_user_id: actorId, actor_role: role, reason: assignedApprover ? "Registration request submitted for assigned approver." : "No unique active approver was found; routed to Admin exception queue.",
        to_status: status,
      });
      const device = { id: created.id } as Device;
      await writeAudit(admin, device, actorId, role, "registration_requested", "New installation registration submitted.", null, { status, installationId });
      return response({ deviceId: created.id, status, assignedApprover: Boolean(assignedApprover) });
    }

    if (operation === "asm_recommend" || operation === "rsm_decide" || operation === "division_manager_decide" || operation === "admin_exception_decide") {
      const deviceId = textValue(body.deviceId, 64);
      if (!uuidPattern.test(deviceId)) return response({ error: "Valid device ID is required." }, 400);
      const device = await getDevice(admin, deviceId);
      if (!device) return response({ error: "Device record not found." }, 404);
      const reason = textValue(body.reason, 1000);
      if (reason.length < 3) return response({ error: "A decision reason of at least 3 characters is required." }, 400);
      const decision = textValue(body.decision, 24);
      const ancestors = await getAncestors(admin, device.org_unit_id);
      let stage = "";
      let action = "";
      let nextStatus = "";
      let permitted = false;
      if (operation === "asm_recommend") {
        if (device.role_snapshot !== "so" || device.status !== "pending_asm_review" || !["approve", "reject"].includes(decision)) return response({ error: "This device is not awaiting an ASM recommendation." }, 409);
        const area = ancestors.asm_area;
        permitted = Boolean(area && await actorRoleForScope(admin, actorId, "asm", area.id));
        stage = "asm_recommendation"; action = decision === "approve" ? "recommended_approve" : "recommended_reject";
        nextStatus = "pending_rsm_decision";
      } else if (operation === "rsm_decide") {
        if (!["so", "asm"].includes(device.role_snapshot) || device.status !== "pending_rsm_decision" || !["approve", "reject"].includes(decision)) return response({ error: "This device is not awaiting an RSM decision." }, 409);
        permitted = Boolean(ancestors.region && await actorRoleForScope(admin, actorId, "rsm", ancestors.region.id));
        stage = "rsm_decision"; action = decision === "approve" ? "approved" : "rejected";
        nextStatus = decision === "approve" ? "approved_active" : "rejected";
      } else if (operation === "division_manager_decide") {
        if (device.role_snapshot !== "rsm" || device.status !== "pending_division_manager" || !["approve", "reject"].includes(decision)) return response({ error: "This device is not awaiting a Division Manager decision." }, 409);
        permitted = Boolean(ancestors.division && await actorRoleForScope(admin, actorId, "division_manager", ancestors.division.id));
        stage = "division_manager_decision"; action = decision === "approve" ? "approved" : "rejected";
        nextStatus = decision === "approve" ? "approved_active" : "rejected";
      } else {
        if (device.status !== "pending_admin_exception" || !["approve", "reject"].includes(decision)) return response({ error: "This device is not awaiting an Admin exception decision." }, 409);
        permitted = await actorHasCapability(admin, actorId, "ims_device_admin_override", null);
        stage = "admin_exception_decision"; action = decision === "approve" ? "override_approved" : "override_rejected";
        nextStatus = decision === "approve" ? "approved_active" : "rejected";
      }
      if (!permitted) return response({ error: "You are not the assigned approver for this device and approval stage." }, 403);
      const { data: updated, error: updateError } = await admin.from("ims_device_registry").update({
        status: nextStatus, reviewed_by: actorId, reviewed_at: new Date().toISOString(),
        activated_at: nextStatus === "approved_active" ? new Date().toISOString() : null,
      }).eq("id", device.id).eq("status", device.status).select("id,status").maybeSingle();
      if (updateError) throw updateError;
      if (!updated) return response({ error: "The device approval status changed concurrently. Refresh and try again." }, 409);
      const eventAction = operation === "asm_recommend" ? action : action;
      const eventRows = [{ device_id: device.id, stage, action: eventAction, actor_user_id: actorId, actor_role: actorRole, reason, from_status: device.status, to_status: nextStatus }];
      if (operation === "asm_recommend") eventRows.push({ device_id: device.id, stage: "asm_recommendation", action: "forwarded", actor_user_id: actorId, actor_role: actorRole, reason: "Forwarded to assigned RSM for final decision.", from_status: device.status, to_status: nextStatus });
      const { error: eventError } = await admin.from("ims_device_approval_events").insert(eventRows);
      if (eventError) throw eventError;
      await writeAudit(admin, device, actorId, actorRole, operation, reason, { status: device.status }, { status: nextStatus, decision });
      return response({ deviceId: device.id, status: nextStatus });
    }

    if (operation === "revoke_device" || operation === "set_designation") {
      const deviceId = textValue(body.deviceId, 64);
      if (!uuidPattern.test(deviceId)) return response({ error: "Valid device ID is required." }, 400);
      const device = await getDevice(admin, deviceId);
      if (!device) return response({ error: "Device record not found." }, 404);
      const isOwner = device.owner_user_id === actorId;
      const canManage = await actorHasCapability(admin, actorId, "ims_device_manage_all", device.org_unit_id);
      if (!isOwner && !canManage) return response({ error: "You cannot manage this device." }, 403);
      const reason = textValue(body.reason, 1000);
      if (operation === "revoke_device") {
        if (!reason || device.status === "revoked") return response({ error: "A reason is required and the device must not already be revoked." }, 400);
        const { error: revokeError } = await admin.from("ims_device_registry").update({ status: "revoked", revoked_at: new Date().toISOString(), revocation_reason: reason }).eq("id", device.id).eq("status", device.status);
        if (revokeError) throw revokeError;
        await admin.from("ims_device_alert_credentials").update({ revoked_at: new Date().toISOString() }).eq("device_id", device.id).is("revoked_at", null);
        await writeAudit(admin, device, actorId, actorRole, "device_revoked", reason, { status: device.status }, { status: "revoked" });
        return response({ deviceId: device.id, status: "revoked" });
      }
      const designation = textValue(body.designation, 16);
      if (!["primary", "secondary"].includes(designation)) return response({ error: "Designation must be Primary or Secondary." }, 400);
      const { error: designationError } = await admin.from("ims_device_registry").update({ device_designation: designation }).eq("id", device.id);
      if (designationError) throw designationError;
      await writeAudit(admin, device, actorId, actorRole, "device_designation_changed", reason || "Device designation updated.", { designation: "unchanged" }, { designation });
      return response({ deviceId: device.id, designation });
    }

    if (operation === "submit_telemetry") {
      const deviceId = textValue(body.deviceId, 64);
      if (!uuidPattern.test(deviceId)) return response({ error: "Valid device ID is required." }, 400);
      const device = await getDevice(admin, deviceId);
      if (!device || device.owner_user_id !== actorId || device.status !== "approved_active") return response({ error: "Only the owner of an approved active device can submit telemetry." }, 403);
      const battery = Number.isInteger(body.batteryPercent) ? body.batteryPercent : null;
      if (battery !== null && (battery < 0 || battery > 100)) return response({ error: "Battery percentage must be between 0 and 100." }, 400);
      const notification = typeof body.notificationPermission === "boolean" ? body.notificationPermission : null;
      const exactAlarm = typeof body.exactAlarmAllowed === "boolean" ? body.exactAlarmAllowed : null;
      const backgroundRestricted = typeof body.backgroundRestricted === "boolean" ? body.backgroundRestricted : null;
      const networkConnected = typeof body.networkConnected === "boolean" ? body.networkConnected : null;
      const healthState = notification === false || exactAlarm === false ? "permission_blocked"
        : networkConnected === false ? "offline"
        : backgroundRestricted === true || (battery !== null && battery < 20) ? "warning" : "healthy";
      const observedAt = new Date().toISOString();
      const { error: telemetryError } = await admin.from("ims_device_telemetry").insert({
        device_id: device.id, observed_at: observedAt, battery_percent: battery,
        is_charging: typeof body.isCharging === "boolean" ? body.isCharging : null,
        network_type: textValue(body.networkType, 40) || "unknown",
        network_connected: networkConnected,
        internet_reachable: typeof body.internetReachable === "boolean" ? body.internetReachable : null,
        notification_permission: notification, exact_alarm_allowed: exactAlarm,
        background_restricted: backgroundRestricted,
        tts_available: typeof body.ttsAvailable === "boolean" ? body.ttsAvailable : null,
        os_version: textValue(body.osVersion), app_version: textValue(body.appVersion),
        health_state: healthState,
        diagnostic: {},
      });
      if (telemetryError) throw telemetryError;
      const updates: Record<string, unknown> = { last_seen_at: observedAt, last_telemetry_at: observedAt, health_state: healthState, updated_at: observedAt };
      if (body.syncSuccessful === true) updates.last_sync_at = observedAt;
      const { error: updateError } = await admin.from("ims_device_registry").update(updates).eq("id", device.id);
      if (updateError) throw updateError;
      return response({ deviceId: device.id, healthState, observedAt });
    }

    return response({ error: "Unsupported IMS device operation." }, 400);
  } catch (error) {
    return response({ error: cleanError(error) }, 500);
  }
});

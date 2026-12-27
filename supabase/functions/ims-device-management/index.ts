import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { calculateImsHealthScore } from "./health-score.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-ims-installation-id, x-ims-device-timestamp, x-ims-device-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
type Assignment = { role: string; org_unit_id: string | null; is_primary: boolean; is_active: boolean };
type OrgUnit = { id: string; parent_id: string | null; unit_type: string; code: string; name: string };
type Device = {
  id: string; owner_user_id: string; org_unit_id: string | null; role_snapshot: string; installation_type: string;
  status: string; installation_id: string; employee_code_snapshot: string; employee_name_snapshot: string;
};
const allowedDeviceRoles = new Set(["so", "asm", "rsm", "admin", "system_admin", "national_admin", "mis", "it", "division_manager", "zone_manager"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const textValue = (value: unknown, max = 120) => typeof value === "string" ? value.trim().slice(0, max) : "";
function isNativeAppOrigin(req:Request) {
  return req.headers.get("origin")==="https://appassets.androidplatform.net";
}
function deviceProofFromRequest(req:Request) {
  const clientInfo=req.headers.get("x-client-info")||"";
  const proof=/ims-device-proof=([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.([0-9]{13})\.([0-9a-f]{64})/i.exec(clientInfo);
  const install=/ims-installation=([0-9a-f-]{36})/i.exec(clientInfo);
  return {installationId:proof?.[1]||install?.[1]||"",timestamp:proof?.[2]||"",signature:proof?.[3]||""};
}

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
    .select("user_id").eq("role", role).eq("org_unit_id", scopeId).eq("is_active", true).eq("is_primary", true);
  if (error) throw error;
  const ids = [...new Set((data || []).map((row: { user_id: string }) => row.user_id))];
  return { userId: ids.length === 1 ? ids[0] : null, ambiguous: ids.length > 1 };
}
async function getDevice(admin: SupabaseClient, deviceId: string) {
  const { data, error } = await admin.from("ims_device_registry")
    .select("id,owner_user_id,org_unit_id,role_snapshot,installation_type,status,installation_id,employee_code_snapshot,employee_name_snapshot")
    .eq("id", deviceId).maybeSingle();
  if (error) throw error;
  return data as Device | null;
}
async function getCurrentApprovedDevice(admin:SupabaseClient,actorId:string,req:Request) {
  if(!isNativeAppOrigin(req))return null;
  const proof=deviceProofFromRequest(req);
  const installationId=proof.installationId;
  const timestampText=proof.timestamp;
  const signature=proof.signature;
  if(!uuidPattern.test(installationId)||!/^\d{13}$/.test(timestampText)||!/^([0-9a-f]{64})$/i.test(signature))return null;
  const {data,error}=await admin.from("ims_device_registry").select("id,owner_user_id,org_unit_id,role_snapshot,installation_type,status,installation_id")
    .eq("owner_user_id",actorId).eq("installation_id",installationId)
    .eq("installation_type","native_android").eq("status","approved_active").maybeSingle();
  if(error)throw error;
  if(!data)return null;
  const {data:verified,error:proofError}=await admin.rpc("ims_verify_device_proof",{
    p_owner_user_id:actorId,p_installation_id:installationId,
    p_timestamp_ms:Number(timestampText),p_signature:signature
  });
  if(proofError)throw proofError;
  return verified?data:null;
}
async function actorRoleForScope(admin: SupabaseClient, actorId: string, role: string, scopeId: string) {
  const roles = role === "rsm" ? ["rsm", "region_manager"] : [role];
  const { data, error } = await admin.from("user_scope_assignments").select("role")
    .eq("user_id", actorId).in("role", roles).eq("org_unit_id", scopeId)
    .eq("is_active", true).eq("is_primary", true).limit(2);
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
    const strictOperations=["request_registration","issue_alert_credential","review_reactivation_request","reactivate_device","report_security_incident","review_security_incident"];
    const rateLimit=operation==="submit_telemetry"?60:strictOperations.includes(operation)?10:120;
    const {data:rateRows,error:rateError}=await admin.rpc("ims_consume_rate_limit",{
      p_bucket_key:"ims-device-management:"+actorId+":"+operation,p_limit:rateLimit,p_window_seconds:60
    });
    if(rateError)throw rateError;
    const rate=Array.isArray(rateRows)?rateRows[0]:rateRows;
    if(!rate?.allowed)return response({error:"IMS API rate limit exceeded.",retryAfterSeconds:rate?.retry_after_seconds||60},429);

    if (operation === "list_capabilities") {
      const { data: grants, error: grantError } = await admin.from("ims_device_role_permissions")
        .select("capability_key,scope_unit_id").eq("user_id", actorId);
      if (grantError) throw grantError;
      return response({ capabilities: grants || [] });
    }

    if (operation === "list_security_workflow") {
      const globalAdmin = ["admin","system_admin","national_admin"].includes(actorRole);
      const scopeAssignments = assignments.filter(item => item.is_primary && item.org_unit_id);
      const { data: deviceRows, error: deviceError } = await admin.from("ims_device_registry")
        .select("id,owner_user_id,org_unit_id,employee_name_snapshot,employee_code_snapshot,role_snapshot,status,manufacturer,device_model")
        .order("registration_requested_at",{ascending:false}).limit(2000);
      if (deviceError) throw deviceError;
      const visibleDevices = [];
      for (const row of deviceRows || []) {
        let allowed = globalAdmin || row.owner_user_id === actorId;
        if (!allowed && row.org_unit_id) {
          const ancestors = await getAncestors(admin,row.org_unit_id);
          for (const assignment of scopeAssignments) {
            if (assignment.role === "rsm" || assignment.role === "region_manager") {
              if (ancestors.region?.id === assignment.org_unit_id) allowed = true;
            } else if (assignment.role === "asm") {
              if (ancestors.asm_area?.id === assignment.org_unit_id) allowed = true;
            }
          }
        }
        if (allowed) visibleDevices.push(row);
      }
      const ids = visibleDevices.map(row=>row.id);
      if (!ids.length) return response({ incidents: [], reactivationRequests: [] });
      const [incidentResult,requestResult] = await Promise.all([
        admin.from("ims_device_security_incidents")
          .select("id,device_id,incident_type,severity,status,description,opened_at,reviewed_at,review_note")
          .in("device_id",ids).order("opened_at",{ascending:false}).limit(500),
        admin.from("ims_device_reactivation_requests")
          .select("id,device_id,requested_by,request_reason,status,created_at,reviewed_at,review_reason")
          .in("device_id",ids).order("created_at",{ascending:false}).limit(500)
      ]);
      if (incidentResult.error) throw incidentResult.error;
      if (requestResult.error) throw requestResult.error;
      const byId = new Map(visibleDevices.map(device=>[device.id,device]));
      return response({
        incidents:(incidentResult.data||[]).map(item=>({...item,device:byId.get(item.device_id)})),
        reactivationRequests:(requestResult.data||[]).map(item=>({...item,device:byId.get(item.device_id)}))
      });
    }

    if (operation === "set_reminder_policy") {
      const regionUnitId = textValue(body.regionUnitId, 64);
      const intervalMinutes = Number(body.intervalMinutes);
      const enabled = typeof body.isEnabled === "boolean" ? body.isEnabled : true;
      if (!uuidPattern.test(regionUnitId) || !Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 60 || intervalMinutes % 5 !== 0) {
        return response({ error: "Select a valid Region and an interval from 5 to 60 minutes in 5-minute steps." }, 400);
      }
      const region = await getUnit(admin, regionUnitId);
      if (!region || region.unit_type !== "region" || !region.parent_id) return response({ error: "An active Region organizational unit is required." }, 400);
      const isAssignedRsm = ["rsm","region_manager"].includes(ownAssignment?.role||"") && ownAssignment?.org_unit_id === regionUnitId;
      const hasPolicyCapability = await actorHasCapability(admin, actorId, "ims_device_policy_manage", regionUnitId);
      if (!isAssignedRsm && !hasPolicyCapability) return response({ error: "Only the assigned RSM or a user with the scoped policy-management capability can change this Region's reminder policy." }, 403);
      if(["so","asm","rsm"].includes(actorRole)){
        const currentDevice=await getCurrentApprovedDevice(admin,actorId,req);
        if(!currentDevice)return response({error:"An approved active native phone is required to change operational IMS reminder settings."},403);
      }
      const { data: policyRows, error: policyError } = await admin.rpc("ims_upsert_reminder_policy", {
        p_region_unit_id: regionUnitId,
        p_actor_user_id: actorId,
        p_actor_role: isAssignedRsm ? "rsm" : actorRole,
        p_interval_minutes: intervalMinutes,
        p_is_enabled: enabled,
      });
      if (policyError) throw policyError;
      const policy = Array.isArray(policyRows) ? policyRows[0] : policyRows;
      return response({ regionUnitId: policy?.region_unit_id || regionUnitId, intervalMinutes: policy?.reminder_interval_minutes || intervalMinutes, isEnabled: policy?.is_enabled ?? enabled, updatedAt: policy?.updated_at || new Date().toISOString() });
    }

    if (operation === "get_global_reminder_policy") {
      const permitted = ["admin","system_admin","national_admin"].includes(actorRole)
        || await actorHasCapability(admin, actorId, "ims_device_admin_override", null);
      if (!permitted) return response({ error: "Only an authorized Admin can view the Global Reminder Policy." }, 403);
      const { data: policy, error } = await admin.from("ims_global_reminder_policy")
        .select("reminder_interval_minutes,is_enabled,global_override_enabled,updated_at").eq("id", true).maybeSingle();
      if (error) throw error;
      return response({
        intervalMinutes: policy?.reminder_interval_minutes || 10,
        isEnabled: policy?.is_enabled ?? true,
        globalOverrideEnabled: policy?.global_override_enabled ?? false,
        updatedAt: policy?.updated_at || null,
      });
    }

    if (operation === "set_global_reminder_policy") {
      const intervalMinutes = Number(body.intervalMinutes);
      const enabled = typeof body.isEnabled === "boolean" ? body.isEnabled : true;
      const globalOverrideEnabled = body.globalOverrideEnabled === true;
      if (!Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 60 || intervalMinutes % 5 !== 0) {
        return response({ error: "Reminder interval must be 5 to 60 minutes in 5-minute steps." }, 400);
      }
      const globalRoles = ["admin", "system_admin", "national_admin"];
      const permitted = globalRoles.includes(actorRole) || await actorHasCapability(admin, actorId, "ims_device_admin_override", null);
      if (!permitted) return response({ error: "Only an authorized Admin can change the Global Reminder Policy." }, 403);
      const { data: rows, error } = await admin.rpc("ims_upsert_global_reminder_policy", {
        p_actor_user_id: actorId, p_actor_role: actorRole,
        p_interval_minutes: intervalMinutes, p_is_enabled: enabled,
        p_global_override_enabled: globalOverrideEnabled,
      });
      if (error) throw error;
      const policy = Array.isArray(rows) ? rows[0] : rows;
      return response({
        intervalMinutes: policy?.reminder_interval_minutes || intervalMinutes,
        isEnabled: policy?.is_enabled ?? enabled,
        globalOverrideEnabled: policy?.global_override_enabled ?? globalOverrideEnabled,
        updatedAt: policy?.updated_at || new Date().toISOString(),
      });
    }

    if (operation === "get_effective_reminder_policy") {
      const regionUnitId = textValue(body.regionUnitId, 64);
      if (!uuidPattern.test(regionUnitId)) return response({ error: "A valid Region is required." }, 400);
      const region = await getUnit(admin, regionUnitId);
      if (!region || region.unit_type !== "region") return response({ error: "An active Region organizational unit is required." }, 400);
      const isAssignedRsm = ["rsm","region_manager"].includes(ownAssignment?.role || "") && ownAssignment?.org_unit_id === regionUnitId;
      const canReadGlobal = ["admin","system_admin","national_admin"].includes(actorRole) || await actorHasCapability(admin, actorId, "ims_device_admin_override", null);
      const canReadRegional = isAssignedRsm || await actorHasCapability(admin, actorId, "ims_device_policy_manage", regionUnitId);
      if (!canReadGlobal && !canReadRegional) return response({ error: "You cannot view this Region's reminder policy." }, 403);
      const { data: rows, error } = await admin.rpc("ims_get_effective_reminder_policy", { p_region_unit_id: regionUnitId });
      if (error) throw error;
      const policy = Array.isArray(rows) ? rows[0] : rows;
      return response({
        regionUnitId, source: policy?.source || "global_default",
        intervalMinutes: policy?.reminder_interval_minutes || 10,
        isEnabled: policy?.is_enabled ?? true,
        globalOverrideEnabled: policy?.global_override_enabled ?? false,
        updatedAt: policy?.updated_at || null,
      });
    }

    if (operation === "request_registration") {
      if (!ownAssignment || !allowedDeviceRoles.has(ownAssignment.role)) return response({ error: "A single active primary organization assignment is required before device registration." }, 403);
      const installationId = textValue(body.installationId, 64);
      if (!uuidPattern.test(installationId)) return response({ error: "A valid random installation ID is required." }, 400);
      const requestInstallationId=deviceProofFromRequest(req).installationId;
      if(!uuidPattern.test(requestInstallationId)||requestInstallationId!==installationId)return response({error:"The installation identity header does not match this registration request."},403);
      const installationType = body.installationType === "native_android" ? "native_android" : "web_browser";
      const deviceSecretHex = installationType === "native_android" ? textValue(body.deviceSecretHex, 64) : "";
      if (installationType === "native_android" && !/^[0-9a-f]{64}$/i.test(deviceSecretHex)) {
        return response({ error: "Android Keystore device proof key is missing or invalid." }, 400);
      }
      if(installationType==="native_android"&&!isNativeAppOrigin(req))return response({error:"Native Android registration must originate from the installed Self Monitoring System app."},403);
      const role = ownAssignment.role === "region_manager" ? "rsm" : ownAssignment.role === "sales_officer" ? "so" : ownAssignment.role;
      if (["so","asm","rsm"].includes(role) && installationType !== "native_android") {
        return response({ error: "SO, ASM and RSM accounts must register their phone from the Self Monitoring System Android app. A browser session is not an approved phone device." }, 403);
      }
      const globalRole = ["admin", "system_admin", "national_admin", "mis", "it"].includes(role);
      if (!globalRole && !ownAssignment.org_unit_id) return response({ error: "An active organization scope is required." }, 403);
      let additionalActiveSoDevice = false;
      if (role === "so") {
        const { data: activeDevices, error: activeDeviceError } = await admin.from("ims_device_registry")
          .select("id").eq("owner_user_id",actorId).eq("role_snapshot","so")
          .in("status",["approved_active","pending_asm_review","pending_rsm_decision","pending_division_manager","pending_admin_exception"])
          .neq("installation_id",installationId).limit(1);
        if (activeDeviceError) throw activeDeviceError;
        additionalActiveSoDevice = Boolean(activeDevices?.length);
      }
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
      if (globalRole || additionalActiveSoDevice) {
        status = "pending_admin_exception";
        assignedApprover = null;
        approvalStage = "admin_exception_decision";
      }
      const { data: createdRows, error: createError } = await admin.rpc("ims_create_device_registration_secure", {
        p_owner_user_id: actorId,
        p_actor_user_id: actorId,
        p_installation_id: installationId,
        p_installation_type: installationType,
        p_org_unit_id: ownAssignment.org_unit_id,
        p_role_snapshot: role,
        p_employee_code_snapshot: profile.employee_code || "",
        p_employee_name_snapshot: profile.display_name || "",
        p_manufacturer: textValue(body.manufacturer),
        p_device_model: textValue(body.deviceModel),
        p_os_version: textValue(body.osVersion),
        p_app_version: textValue(body.appVersion),
        p_device_designation: body.designation === "primary" ? "primary" : "secondary",
        p_status: status,
        p_approval_stage: approvalStage,
        p_actor_role: role,
        p_reason: additionalActiveSoDevice ? "Additional active SO device requires explicit Admin approval." : assignedApprover ? "Registration request submitted for assigned approver." : "No unique active approver was found; routed to Admin exception queue.",
        p_secret_hex: installationType === "native_android" ? deviceSecretHex : null,
      });
      if (createError) throw createError;
      const created = Array.isArray(createdRows) ? createdRows[0] : createdRows;
      if (!created?.device_id) throw new Error("Device registration did not return a device ID.");
      return response({ deviceId: created.device_id, status: created.status, assignedApprover: Boolean(assignedApprover), alreadyRegistered: Boolean(created.already_registered) });
    }

    if (operation === "asm_recommend" || operation === "rsm_decide" || operation === "division_manager_decide" || operation === "admin_exception_decide") {
      const deviceId = textValue(body.deviceId, 64);
      if (!uuidPattern.test(deviceId)) return response({ error: "Valid device ID is required." }, 400);
      const device = await getDevice(admin, deviceId);
      if (!device) return response({ error: "Device record not found." }, 404);
      if (["so","asm","rsm"].includes(device.role_snapshot)) {
        const ownerAssignments = await activeAssignments(admin, device.owner_user_id);
        const expectedOwnerRoles = device.role_snapshot === "so" ? ["so", "sales_officer"]
          : device.role_snapshot === "rsm" ? ["rsm", "region_manager"] : [device.role_snapshot];
        const stillAssigned = ownerAssignments.some(item => expectedOwnerRoles.includes(item.role)
          && item.org_unit_id === device.org_unit_id && item.is_primary);
        if (!stillAssigned) return response({ error: "The employee's active role or scope no longer matches this registration. Route this record to Admin review." }, 409);
      }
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
      const decisionActorRole = stage === "asm_recommendation" ? "asm" : stage === "rsm_decision" ? "rsm" : stage === "division_manager_decision" ? "division_manager" : actorRole;
      const { data: appliedRows, error: applyError } = await admin.rpc("ims_apply_device_decision", {
        p_device_id: device.id,
        p_actor_user_id: actorId,
        p_actor_role: decisionActorRole,
        p_stage: stage,
        p_action: action,
        p_reason: reason,
        p_expected_status: device.status,
        p_next_status: nextStatus,
      });
      if (applyError) {
        if (/concurrently|status changed/i.test(applyError.message)) return response({ error: "The device approval status changed concurrently. Refresh and try again." }, 409);
        throw applyError;
      }
      const applied = Array.isArray(appliedRows) ? appliedRows[0] : appliedRows;
      return response({ deviceId: device.id, status: applied?.status || nextStatus });
    }

    if (operation === "report_security_incident") {
      const deviceId = textValue(body.deviceId, 64);
      const incidentType = textValue(body.incidentType, 80);
      const description = textValue(body.description, 1500);
      const severity = ["low","medium","high","critical"].includes(body.severity) ? body.severity : "medium";
      if (!uuidPattern.test(deviceId) || !incidentType || description.length < 5) {
        return response({ error: "Device, incident type and a description of at least 5 characters are required." }, 400);
      }
      const device = await getDevice(admin, deviceId);
      if (!device) return response({ error: "Device record not found." }, 404);
      const ancestors = await getAncestors(admin, device.org_unit_id);
      const globalAdmin = ["admin","system_admin","national_admin"].includes(actorRole);
      const inArea = Boolean(ancestors.asm_area && await actorRoleForScope(admin, actorId, "asm", ancestors.asm_area.id));
      const inRegion = Boolean(ancestors.region && await actorRoleForScope(admin, actorId, "rsm", ancestors.region.id));
      if (device.owner_user_id !== actorId && !globalAdmin && !inArea && !inRegion) {
        return response({ error: "You cannot report an incident for this device." }, 403);
      }
      const { data: incident, error } = await admin.from("ims_device_security_incidents").insert({
        device_id: device.id, incident_type: incidentType, severity, description, opened_by: actorId,
      }).select("id,status,severity,opened_at").single();
      if (error) throw error;
      await writeAudit(admin, device, actorId, actorRole, "security_incident_opened", description,
        null, { incident_id: incident.id, incident_type: incidentType, severity, status: incident.status });
      return response({ deviceId: device.id, incident });
    }

    if (operation === "review_security_incident") {
      const incidentId = textValue(body.incidentId, 64);
      const decision = textValue(body.decision, 16);
      const reason = textValue(body.reason, 1000);
      if (!uuidPattern.test(incidentId) || !["resolve","keep_open"].includes(decision) || reason.length < 3) {
        return response({ error: "A valid incident, review decision and reason are required." }, 400);
      }
      const { data: incident, error: incidentError } = await admin.from("ims_device_security_incidents")
        .select("id,device_id,status,reviewed_at").eq("id", incidentId).maybeSingle();
      if (incidentError) throw incidentError;
      if (!incident || incident.status === "resolved") return response({ error: "This incident is missing or already resolved." }, 409);
      const device = await getDevice(admin, incident.device_id);
      if (!device) return response({ error: "Device record not found." }, 404);
      const ancestors = await getAncestors(admin, device.org_unit_id);
      const globalAdmin = ["admin","system_admin","national_admin"].includes(actorRole);
      const inArea = Boolean(ancestors.asm_area && await actorRoleForScope(admin, actorId, "asm", ancestors.asm_area.id));
      const inRegion = Boolean(ancestors.region && await actorRoleForScope(admin, actorId, "rsm", ancestors.region.id));
      if (!globalAdmin && !inArea && !inRegion) return response({ error: "Only Admin, the responsible RSM, or the responsible ASM can review this incident." }, 403);
      const { data: reviewedRows, error: reviewError } = await admin.rpc("ims_review_device_security_incident", {
        p_incident_id: incidentId, p_actor_user_id: actorId, p_actor_role: actorRole,
        p_decision: decision, p_reason: reason,
      });
      if (reviewError) throw reviewError;
      const reviewed = Array.isArray(reviewedRows) ? reviewedRows[0] : reviewedRows;
      return response({ incidentId, status: reviewed?.status || (decision === "resolve" ? "resolved" : incident.status), reviewed: true });
    }

    if (operation === "request_reactivation") {
      const deviceId = textValue(body.deviceId, 64);
      const reason = textValue(body.reason, 1000);
      if (!uuidPattern.test(deviceId) || reason.length < 3) return response({ error: "A valid device and request reason of at least 3 characters are required." }, 400);
      const device = await getDevice(admin, deviceId);
      if (!device || device.owner_user_id !== actorId || device.status !== "revoked" && device.status !== "inactive") {
        return response({ error: "You can request reactivation only for your own revoked or inactive device." }, 403);
      }
      const { data: existing, error: existingError } = await admin.from("ims_device_reactivation_requests")
        .select("id").eq("device_id", device.id).eq("status", "pending").limit(1);
      if (existingError) throw existingError;
      if (existing?.length) return response({ error: "A reactivation request is already pending for this device." }, 409);
      const { data: request, error: requestError } = await admin.from("ims_device_reactivation_requests")
        .insert({ device_id: device.id, requested_by: actorId, request_reason: reason })
        .select("id,status").single();
      if (requestError) throw requestError;
      await writeAudit(admin, device, actorId, actorRole, "device_reactivation_requested", reason,
        { status: device.status }, { request_id: request.id, status: request.status });
      return response({ deviceId: device.id, requestId: request.id, status: request.status });
    }

    if (operation === "review_reactivation_request") {
      const requestId = textValue(body.requestId, 64);
      const decision = textValue(body.decision, 16);
      const reason = textValue(body.reason, 1000);
      if (!uuidPattern.test(requestId) || !["approve","reject"].includes(decision) || reason.length < 3) {
        return response({ error: "A valid request, decision and review reason are required." }, 400);
      }
      const { data: request, error: requestError } = await admin.from("ims_device_reactivation_requests")
        .select("id,device_id,requested_by,request_reason,status").eq("id", requestId).maybeSingle();
      if (requestError) throw requestError;
      if (!request || request.status !== "pending") return response({ error: "This reactivation request is no longer pending." }, 409);
      const device = await getDevice(admin, request.device_id);
      if (!device) return response({ error: "Device record not found." }, 404);
      const ancestors = await getAncestors(admin, device.org_unit_id);
      const globalAdmin = ["admin","system_admin","national_admin"].includes(actorRole);
      const inArea = Boolean(ancestors.asm_area && await actorRoleForScope(admin, actorId, "asm", ancestors.asm_area.id));
      const inRegion = Boolean(ancestors.region && await actorRoleForScope(admin, actorId, "rsm", ancestors.region.id));
      if (!globalAdmin && !inRegion && !inArea) return response({ error: "Only Admin, the responsible RSM, or the responsible ASM can review this request." }, 403);
      if (decision === "approve") {
        const { data: rows, error } = await admin.rpc("ims_approve_device_reactivation_request", {
          p_request_id: requestId, p_actor_user_id: actorId, p_actor_role: actorRole, p_reason: reason,
        });
        if (error) {
          if (/security incident review|no longer pending|no longer eligible/i.test(error.message)) {
            return response({ error: error.message }, 409);
          }
          throw error;
        }
        const result = Array.isArray(rows) ? rows[0] : rows;
        return response({ requestId, deviceId: result?.device_id || device.id,
          status: result?.device_status || "approved_active", requestStatus: result?.request_status || "approved" });
      }
      const { data: rejectedRows, error: rejectError } = await admin.rpc("ims_reject_device_reactivation_request", {
        p_request_id: requestId, p_actor_user_id: actorId, p_actor_role: actorRole, p_reason: reason,
      });
      if (rejectError) throw rejectError;
      const rejected = Array.isArray(rejectedRows) ? rejectedRows[0] : rejectedRows;
      return response({ requestId, deviceId: rejected?.device_id || device.id, status: rejected?.status || "rejected" });
    }

    if (operation === "reactivate_device") {
      const deviceId = textValue(body.deviceId, 64);
      const reason = textValue(body.reason, 1000);
      if (!uuidPattern.test(deviceId) || reason.length < 3) return response({ error: "A valid device and reactivation reason are required." }, 400);
      const device = await getDevice(admin, deviceId);
      if (!device) return response({ error: "Device record not found." }, 404);
      const ancestors = await getAncestors(admin, device.org_unit_id);
      const globalAdmin = ["admin","system_admin","national_admin"].includes(actorRole);
      const inArea = Boolean(ancestors.asm_area && await actorRoleForScope(admin, actorId, "asm", ancestors.asm_area.id));
      const inRegion = Boolean(ancestors.region && await actorRoleForScope(admin, actorId, "rsm", ancestors.region.id));
      if (!globalAdmin && !inRegion && !inArea) return response({ error: "Only Admin, the responsible RSM, or the responsible ASM can reactivate this device." }, 403);
      const { data: rows, error } = await admin.rpc("ims_reactivate_device", {
        p_device_id: device.id, p_actor_user_id: actorId, p_actor_role: actorRole,
        p_reason: reason, p_expected_status: device.status,
      });
      if (error) {
        if (/security incident review/i.test(error.message)) return response({ error: error.message }, 409);
        throw error;
      }
      const result = Array.isArray(rows) ? rows[0] : rows;
      return response({ deviceId: device.id, status: result?.status || "approved_active" });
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
        const { data: revokedRows, error: revokeError } = await admin.rpc("ims_revoke_device", {
          p_device_id: device.id, p_actor_user_id: actorId, p_actor_role: actorRole,
          p_reason: reason, p_expected_status: device.status,
        });
        if (revokeError) throw revokeError;
        const revoked = Array.isArray(revokedRows) ? revokedRows[0] : revokedRows;
        return response({ deviceId: device.id, status: revoked?.status || "revoked" });
      }
      const designation = textValue(body.designation, 16);
      if (!["primary", "secondary"].includes(designation)) return response({ error: "Designation must be Primary or Secondary." }, 400);
      const { data: designationRows, error: designationError } = await admin.rpc("ims_set_device_designation", {
        p_device_id: device.id, p_actor_user_id: actorId, p_actor_role: actorRole,
        p_designation: designation, p_reason: reason || "Device designation updated.",
      });
      if (designationError) throw designationError;
      const updatedDesignation = Array.isArray(designationRows) ? designationRows[0] : designationRows;
      return response({ deviceId: device.id, designation: updatedDesignation?.designation || designation });
    }

    if (operation === "issue_alert_credential") {
      const deviceId = textValue(body.deviceId, 64);
      if (!uuidPattern.test(deviceId)) return response({ error: "Valid device ID is required." }, 400);
      const device = await getDevice(admin, deviceId);
      const currentDevice=await getCurrentApprovedDevice(admin,actorId,req);
      if (!device || !currentDevice || currentDevice.id!==device.id || device.owner_user_id !== actorId || device.status !== "approved_active" || device.installation_type !== "native_android") {
        return response({ error: "Only the owner of an approved active device can issue an alert credential." }, 403);
      }
      const random = new Uint8Array(32);
      crypto.getRandomValues(random);
      const rawCredential = Array.from(random).map(value => value.toString(16).padStart(2,"0")).join("");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawCredential));
      const tokenHash = Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2,"0")).join("");
      const issuedAt = new Date();
      const expiresAt = new Date(issuedAt.getTime() + 90 * 24 * 60 * 60 * 1000);
      const { error: credentialError } = await admin.from("ims_device_alert_credentials").upsert({
        device_id: device.id, token_hash: tokenHash, issued_at: issuedAt.toISOString(),
        expires_at: expiresAt.toISOString(), revoked_at: null, last_used_at: null,
      }, { onConflict: "device_id" });
      if (credentialError) throw credentialError;
      await writeAudit(admin, device, actorId, device.role_snapshot, "alert_credential_issued",
        "A 90-day device-scoped alert credential was issued; the raw value is returned once.",
        null, { expires_at: expiresAt.toISOString() });
      return response({ deviceId: device.id, credential: rawCredential, expiresAt: expiresAt.toISOString(), storeSecurely: "Android Keystore" });
    }

    if (operation === "submit_telemetry") {
      const deviceId = textValue(body.deviceId, 64);
      if (!uuidPattern.test(deviceId)) return response({ error: "Valid device ID is required." }, 400);
      const device = await getDevice(admin, deviceId);
      const currentDevice=await getCurrentApprovedDevice(admin,actorId,req);
      if (!device || !currentDevice || currentDevice.id!==device.id || device.owner_user_id !== actorId || device.status !== "approved_active" || device.installation_type !== "native_android") return response({ error: "Only the current approved active native phone can submit its own telemetry." }, 403);
      const battery = Number.isInteger(body.batteryPercent) ? body.batteryPercent : null;
      if (battery !== null && (battery < 0 || battery > 100)) return response({ error: "Battery percentage must be between 0 and 100." }, 400);
      const notification = typeof body.notificationPermission === "boolean" ? body.notificationPermission : null;
      const exactAlarm = typeof body.exactAlarmAllowed === "boolean" ? body.exactAlarmAllowed : null;
      const backgroundRestricted = typeof body.backgroundRestricted === "boolean" ? body.backgroundRestricted : null;
      const networkConnected = typeof body.networkConnected === "boolean" ? body.networkConnected : null;
      const internetReachable = typeof body.internetReachable === "boolean" ? body.internetReachable : null;
      const ttsAvailable = typeof body.ttsAvailable === "boolean" ? body.ttsAvailable : null;
      const healthState = notification === false || exactAlarm === false || ttsAvailable === false ? "permission_blocked"
        : networkConnected === false || internetReachable === false ? "offline"
        : backgroundRestricted === true || body.reminderServiceAvailable === false || (battery !== null && battery < 20) ? "warning"
        : notification === null || exactAlarm === null || networkConnected === null || internetReachable === null || ttsAvailable === null || typeof body.reminderServiceAvailable !== "boolean" ? "unknown"
        : "healthy";
      const { data: telemetryRows, error: telemetryError } = await admin.rpc("ims_submit_device_telemetry", {
        p_device_id: device.id,
        p_owner_user_id: actorId,
        p_battery_percent: battery,
        p_is_charging: typeof body.isCharging === "boolean" ? body.isCharging : null,
        p_network_type: textValue(body.networkType, 40) || "unknown",
        p_network_connected: networkConnected,
        p_internet_reachable: typeof body.internetReachable === "boolean" ? body.internetReachable : null,
        p_notification_permission: notification,
        p_exact_alarm_allowed: exactAlarm,
        p_background_restricted: backgroundRestricted,
        p_tts_available: typeof body.ttsAvailable === "boolean" ? body.ttsAvailable : null,
        p_reminder_service_available: typeof body.reminderServiceAvailable === "boolean" ? body.reminderServiceAvailable : null,
        p_os_version: textValue(body.osVersion),
        p_app_version: textValue(body.appVersion),
        p_health_state: healthState,
        p_sync_successful: body.syncSuccessful === true,
      });
      if (telemetryError) throw telemetryError;
      const telemetry = Array.isArray(telemetryRows) ? telemetryRows[0] : telemetryRows;
      const score = calculateImsHealthScore({
        reminderServiceAvailable: typeof body.reminderServiceAvailable === "boolean" ? body.reminderServiceAvailable : null,
        exactAlarmAllowed: exactAlarm, internetReachable, notificationPermission: notification,
        ttsAvailable, batteryPercent: battery, backgroundRestricted,
      });
      return response({
        deviceId: device.id, healthState: telemetry?.health_state || healthState,
        healthScore: score.score, healthClassification: score.classification,
        healthScoreComplete: score.complete, healthScoreBreakdown: score.breakdown,
        observedAt: telemetry?.observed_at || new Date().toISOString(),
      });
    }

    return response({ error: "Unsupported IMS device operation." }, 400);
  } catch (error) {
    return response({ error: cleanError(error) }, 500);
  }
});

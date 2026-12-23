import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const loginEmail = (id: string) => id.trim().toLowerCase() + "@employee.self-monitoring-sheet.app";
const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

type Unit = { id: string; parent_id: string | null; unit_type: string; code: string; name: string; is_active: boolean };
function designationRole(value: unknown) {
  const d = String(value ?? "").trim().toUpperCase().replace(/[._-]+/g, " ").replace(/\s+/g, " ");
  if (["SO", "SALES OFFICER"].includes(d)) return { role: "so", unit: "so", field: "db_point", parent: "asm_area" };
  if (["ASI", "ASM", "AREA SALES IN CHARGE", "AREA SALES MANAGER"].includes(d)) return { role: "asm", unit: "asm_area", field: "area", parent: "region" };
  if (["RSI", "RSM", "REGIONAL SALES IN CHARGE", "REGIONAL SALES MANAGER"].includes(d)) return { role: "rsm", unit: "region", field: "region", parent: "division" };
  if (["SM", "SALES MANAGER", "DSM", "DIVISIONAL SALES MANAGER"].includes(d)) return { role: "division_manager", unit: "division", field: "division", parent: "zone" };
  if (["AGM", "NSM", "ASSISTANT GENERAL MANAGER", "NATIONAL SALES MANAGER"].includes(d)) return { role: "zone_manager", unit: "zone", field: "zone", parent: null };
  if (["GM", "DGM", "HS", "HEAD OF SALES"].includes(d)) return { role: "national_admin", unit: null, field: null, parent: null };
  if (d === "MIS") return { role: "mis", unit: null, field: null, parent: null };
  if (d === "IT") return { role: "it", unit: null, field: null, parent: null };
  if (["ADMIN", "HEAD OFFICE ADMIN", "HO ADMIN"].includes(d)) return { role: "admin", unit: null, field: null, parent: null };
  if (["SYSTEM ADMIN", "SYSTEM ADMINISTRATOR"].includes(d)) return { role: "system_admin", unit: null, field: null, parent: null };
  throw new Error("Unsupported designation: " + String(value || "(blank)") + ". Update the designation mapping before creating this account.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return Response.json({ error: "Admin authentication required." }, { status: 401, headers: corsHeaders });
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("Server authentication configuration is incomplete.");
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return Response.json({ error: "Your session is invalid. Please sign in again." }, { status: 401, headers: corsHeaders });
    const { data: adminRole, error: roleError } = await admin.from("user_scope_assignments").select("id").eq("user_id", authData.user.id).eq("role", "admin").eq("is_active", true).eq("is_primary", true).maybeSingle();
    if (roleError || !adminRole) return Response.json({ error: "Only the active primary Head Office Admin can create employee accounts." }, { status: 403, headers: corsHeaders });
    const { data: concernAdmin, error: concernAdminError } = await admin.from("user_concern_memberships")
      .select("company_id,concern_id")
      .eq("user_id", authData.user.id)
      .eq("is_active", true)
      .eq("is_primary", true)
      .eq("role_key", "concern_admin")
      .maybeSingle();
    if (concernAdminError || !concernAdmin) return Response.json({ error: "An active primary Concern Admin membership is required for employee provisioning." }, { status: 403, headers: corsHeaders });

    const body = await req.json();
    const employeeId = String(body?.employee_id ?? "").trim();
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(employeeId)) return Response.json({ error: "A valid Employee ID is required." }, { status: 400, headers: corsHeaders });
    const action = String(body?.action ?? "activate").toLowerCase();
    const { data: member, error: memberError } = await admin.from("team_directory").select("*").eq("employee_id", employeeId).maybeSingle();
    if (memberError) throw memberError;
    if (!member) throw new Error("Employee was not found in the Central Team Directory.");
    if (action === "deactivate") {
      const { data: profiles, error: profileError } = await admin.from("user_profiles").select("user_id").ilike("employee_code", employeeId);
      if (profileError) throw profileError;
      for (const profile of profiles || []) {
        const { error: disableProfileError } = await admin.from("user_profiles").update({ is_active: false }).eq("user_id", profile.user_id);
        if (disableProfileError) throw disableProfileError;
        const { error: disableAssignmentError } = await admin.from("user_scope_assignments").update({ is_active: false, is_primary: false }).eq("user_id", profile.user_id).eq("is_active", true);
        if (disableAssignmentError) throw disableAssignmentError;
        const { error: auditError } = await admin.from("audit_log").insert({ actor_user_id: authData.user.id, entity_table: "user_profiles", entity_id: profile.user_id, action: "admin_deactivated_employee_login", new_data: { employee_id: employeeId } });
        if (auditError) throw auditError;
      }
      return Response.json({ success: true, message: profiles?.length ? "Login access deactivated for " + employeeId + "." : "No login account exists for " + employeeId + ".", employee_id: employeeId }, { headers: corsHeaders });
    }
    if (action !== "activate") throw new Error("Unsupported account action.");
    if (String(member.account_status).toLowerCase() !== "active") throw new Error("Inactive employees cannot receive login accounts.");
    if (!String(member.full_name || "").trim()) throw new Error("Full Name is required.");
    const mapped = designationRole(member.designation);

    const { data: units, error: unitsError } = await admin.from("org_units").select("id,parent_id,unit_type,code,name,is_active").eq("is_active", true);
    if (unitsError) throw unitsError;
    const all = (units || []) as Unit[];
    const findUnit = (type: string, name: unknown, parentId?: string | null) => {
      const matches = all.filter(u => u.unit_type === type && same(u.name, name) && (parentId === undefined || u.parent_id === parentId));
      if (matches.length !== 1) throw new Error(matches.length ? type + " assignment is ambiguous for " + String(name) + "." : type + " assignment was not found for " + String(name) + ".");
      return matches[0];
    };
    let assignedUnit: Unit | null = null;
    if (mapped.unit) {
      if (!mapped.field) throw new Error("The organization assignment field is missing for this designation.");
      const assignedName = member[mapped.field];
      if (!String(assignedName || "").trim()) throw new Error("Missing required directory assignment: " + mapped.field.replace("_", " ") + ".");
      if (mapped.unit === "zone") assignedUnit = findUnit("zone", assignedName, null);
      else if (mapped.unit === "division") {
        const zone = findUnit("zone", member.zone, null);
        assignedUnit = findUnit("division", assignedName, zone.id);
      } else if (mapped.unit === "region") {
        const zone = findUnit("zone", member.zone, null);
        const division = findUnit("division", member.division, zone.id);
        assignedUnit = findUnit("region", assignedName, division.id);
      } else if (mapped.unit === "asm_area") {
        const zone = findUnit("zone", member.zone, null);
        const division = findUnit("division", member.division, zone.id);
        const region = findUnit("region", member.region, division.id);
        assignedUnit = findUnit("asm_area", assignedName, region.id);
      } else if (mapped.unit === "so") {
        const zone = findUnit("zone", member.zone, null);
        const division = findUnit("division", member.division, zone.id);
        const region = findUnit("region", member.region, division.id);
        const area = findUnit("asm_area", member.area, region.id);
        const dbPoint = findUnit("db_point", assignedName, area.id);
        const existing = all.filter(u => u.unit_type === "so" && same(u.code, employeeId) && u.is_active);
        if (existing.some(u => u.parent_id !== dbPoint.id)) throw new Error("An active SO organization unit with this Employee ID is linked to a different DB Point.");
        assignedUnit = existing[0] || null;
        if (!assignedUnit) {
          const { data, error } = await admin.from("org_units").insert({ unit_type: "so", code: employeeId, name: String(member.full_name).trim(), parent_id: dbPoint.id, is_active: true }).select("id,parent_id,unit_type,code,name,is_active").single();
          if (error) throw error;
          assignedUnit = data as Unit;
          all.push(assignedUnit);
        }
      }
    }

    const { data: profiles, error: profileError } = await admin.from("user_profiles").select("user_id,employee_code").ilike("employee_code", employeeId);
    if (profileError) throw profileError;
    if ((profiles || []).length > 1) throw new Error("Multiple profiles use this Employee ID. Account creation stopped for safety.");
    let userId = profiles?.[0]?.user_id as string | undefined;
    const email = loginEmail(employeeId);
    if (userId) {
      const { data, error } = await admin.auth.admin.getUserById(userId);
      if (error || !data.user) throw new Error("A profile exists but its Auth account is missing. Contact the administrator for account recovery.");
    } else {
      let existing: { id: string } | undefined;
      for (let page = 1; page <= 20; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        const found = (data.users || []).find(u => (u.email || "").toLowerCase() === email);
        if (found) { existing = { id: found.id }; break; }
        if ((data.users || []).length < 1000) break;
      }
      if (existing) userId = existing.id;
      else {
        const random = Array.from(crypto.getRandomValues(new Uint8Array(32))).map(v => v.toString(16).padStart(2, "0")).join("") + "aA1!";
        const { data, error } = await admin.auth.admin.createUser({ email, password: random, email_confirm: true, user_metadata: { employee_id: employeeId, account_created_by: "head-office-admin" } });
        if (error || !data.user) throw error || new Error("Supabase Auth account could not be created.");
        userId = data.user.id;
      }
    }
    if (!profiles?.length) {
      const { error } = await admin.from("user_profiles").insert({ user_id: userId, display_name: String(member.full_name).trim(), employee_code: employeeId, phone: String(member.mobile || "").trim() || null, is_active: true });
      if (error) throw error;
    } else {
      const { error } = await admin.from("user_profiles").update({ display_name: String(member.full_name).trim(), phone: String(member.mobile || "").trim() || null, is_active: true }).eq("user_id", userId);
      if (error) throw error;
    }
    const { data: existingMembership, error: membershipLookupError } = await admin.from("user_concern_memberships")
      .select("id,is_active,role_key")
      .eq("user_id", userId)
      .eq("concern_id", concernAdmin.concern_id)
      .maybeSingle();
    if (membershipLookupError) throw membershipLookupError;
    if (existingMembership && !existingMembership.is_active) {
      throw new Error("This employee has an inactive Concern membership. Review it before reactivation.");
    }
    if (!existingMembership) {
      const { error: membershipInsertError } = await admin.from("user_concern_memberships").insert({
        user_id: userId,
        company_id: concernAdmin.company_id,
        concern_id: concernAdmin.concern_id,
        role_key: "member",
        is_primary: false,
        is_active: true,
        created_by: authData.user.id,
      });
      if (membershipInsertError) throw membershipInsertError;
    }

    const { error: deactivateError } = await admin.from("user_scope_assignments").update({ is_active: false, is_primary: false }).eq("user_id", userId).eq("is_active", true);
    if (deactivateError) throw deactivateError;
    const { error: assignmentError } = await admin.from("user_scope_assignments").insert({ user_id: userId, role: mapped.role, org_unit_id: assignedUnit?.id ?? null, is_primary: true, is_active: true });
    if (assignmentError) throw assignmentError;
    const { error: auditError } = await admin.from("audit_log").insert({ actor_user_id: authData.user.id, entity_table: "user_profiles", entity_id: userId, action: "admin_created_or_repaired_employee_account", new_data: { employee_id: employeeId, designation: member.designation, role: mapped.role, org_unit_id: assignedUnit?.id ?? null } });
    if (auditError) throw auditError;
    return Response.json({ success: true, message: "Login account and " + mapped.role + " access are ready for " + employeeId + ". The employee can sign in with the configured Common Password.", employee_id: employeeId, role: mapped.role }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to create employee account." }, { status: 400, headers: corsHeaders });
  }
});

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const loginEmail = (id: string) => id.trim().toLowerCase() + "@employee.self-monitoring-sheet.app";
const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
    if (!token) return Response.json({ error: "Admin authentication required." }, { status: 401, headers: corsHeaders });
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("Server authentication configuration is incomplete.");
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return Response.json({ error: "Your session is invalid. Please sign in again." }, { status: 401, headers: corsHeaders });
    const { data: adminRole, error: roleError } = await admin.from("user_scope_assignments").select("id").eq("user_id", authData.user.id).eq("role", "admin").eq("is_active", true).eq("is_primary", true).maybeSingle();
    if (roleError || !adminRole) return Response.json({ error: "Only an active primary Admin can create employee accounts." }, { status: 403, headers: corsHeaders });
    const body = await req.json();
    const employeeId = String(body?.employee_id ?? "").trim();
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(employeeId)) return Response.json({ error: "A valid Employee ID is required." }, { status: 400, headers: corsHeaders });
    const { data: member, error: memberError } = await admin.from("team_directory").select("*").eq("employee_id", employeeId).maybeSingle();
    if (memberError) throw memberError;
    if (!member) throw new Error("Employee was not found in the Central Team Directory.");
    if (String(member.account_status).toLowerCase() !== "active") throw new Error("Inactive employees cannot receive login accounts.");
    if (!["SO", "SALES OFFICER"].includes(String(member.designation || "").trim().toUpperCase())) throw new Error("This setup action currently supports Sales Officers only.");
    for (const field of ["full_name", "region", "area", "db_point"] as const) if (!String(member[field] || "").trim()) throw new Error("Missing required directory field: " + field.replace("_", " ") + ". Assign the DB Point and try again.");
    const { data: units, error: unitsError } = await admin.from("org_units").select("id,parent_id,unit_type,code,name,is_active").eq("is_active", true);
    if (unitsError) throw unitsError;
    const all = units || [];
    const regions = all.filter(u => u.unit_type === "region" && same(u.name, member.region));
    if (regions.length !== 1) throw new Error(regions.length ? "Region name is ambiguous in the organization hierarchy." : "Assigned Region was not found in the organization hierarchy.");
    const areas = all.filter(u => u.unit_type === "asm_area" && u.parent_id === regions[0].id && same(u.name, member.area));
    if (areas.length !== 1) throw new Error(areas.length ? "Area name is ambiguous under the assigned Region." : "Assigned Area was not found under the selected Region.");
    const dbPoints = all.filter(u => u.unit_type === "db_point" && u.parent_id === areas[0].id && same(u.name, member.db_point));
    if (dbPoints.length !== 1) throw new Error(dbPoints.length ? "DB Point name is ambiguous under the assigned Area." : "Assigned DB Point was not found under the selected Area.");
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
        const { data, error } = await admin.auth.admin.createUser({ email, password: random, email_confirm: true, user_metadata: { employee_id: employeeId, account_created_by: "team-management" } });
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
    const { data: soUnits, error: soError } = await admin.from("org_units").select("id,parent_id,code,name,is_active").eq("unit_type", "so").eq("code", employeeId);
    if (soError) throw soError;
    let soUnit = (soUnits || []).find(u => u.is_active && u.parent_id === dbPoints[0].id);
    if ((soUnits || []).some(u => u.is_active && u.parent_id !== dbPoints[0].id)) throw new Error("An active SO organization unit with this Employee ID is linked to a different DB Point. Profile exists; resolve the organization assignment before retrying.");
    if (!soUnit) {
      const { data, error } = await admin.from("org_units").insert({ unit_type: "so", code: employeeId, name: String(member.full_name).trim(), parent_id: dbPoints[0].id, is_active: true }).select("id,parent_id,code,name,is_active").single();
      if (error) throw error;
      soUnit = data;
    }
    const { data: assignments, error: assignmentError } = await admin.from("user_scope_assignments").select("id,org_unit_id,is_active,is_primary").eq("user_id", userId).eq("role", "so");
    if (assignmentError) throw assignmentError;
    const correct = (assignments || []).find(a => a.is_active && a.is_primary && a.org_unit_id === soUnit!.id);
    if (!correct) {
      if ((assignments || []).some(a => a.is_active)) {
        const { error } = await admin.from("user_scope_assignments").update({ is_active: false, is_primary: false }).eq("user_id", userId).eq("role", "so").eq("is_active", true);
        if (error) throw error;
      }
      const { error } = await admin.from("user_scope_assignments").insert({ user_id: userId, role: "so", org_unit_id: soUnit.id, is_primary: true, is_active: true });
      if (error) throw error;
    }
    const { error: auditError } = await admin.from("audit_log").insert({ actor_user_id: authData.user.id, entity_table: "user_profiles", entity_id: userId, action: "admin_created_or_repaired_employee_account", new_data: { employee_id: employeeId, designation: member.designation, db_point: member.db_point, org_unit_id: soUnit.id } });
    if (auditError) throw auditError;
    return Response.json({ success: true, message: "Login account and profile are ready for " + employeeId + ". The employee can sign in with the configured Common Password.", employee_id: employeeId }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to create employee account." }, { status: 400, headers: corsHeaders });
  }
});

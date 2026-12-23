import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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
    if (authError || !authData.user) {
      return Response.json({ error: "Your session is invalid. Please sign in again." }, { status: 401, headers: corsHeaders });
    }

    const { data: adminRole, error: roleError } = await admin.from("user_scope_assignments")
      .select("id")
      .eq("user_id", authData.user.id)
      .eq("role", "admin")
      .eq("is_active", true)
      .eq("is_primary", true)
      .maybeSingle();
    if (roleError || !adminRole) {
      return Response.json({ error: "Only an active primary Admin can run Account Preflight." }, { status: 403, headers: corsHeaders });
    }
    const { data: concernAdmin, error: concernAdminError } = await admin.from("user_concern_memberships")
      .select("concern_id")
      .eq("user_id", authData.user.id)
      .eq("is_active", true)
      .eq("is_primary", true)
      .eq("role_key", "concern_admin")
      .maybeSingle();
    if (concernAdminError || !concernAdmin) {
      return Response.json({ error: "An active primary Concern Admin membership is required for Account Preflight." }, { status: 403, headers: corsHeaders });
    }

    const [{ data: directory, error: directoryError }, { data: profiles, error: profilesError }] = await Promise.all([
      admin.from("team_directory")
        .select("employee_id,full_name,designation,access_scope,zone,division,region,area,db_point,account_status")
        .order("employee_id", { ascending: true }),
      admin.from("user_profiles").select("user_id,employee_code,is_active"),
    ]);
    if (directoryError) throw directoryError;
    if (profilesError) throw profilesError;
    const { data: assignments, error: assignmentsError } = await admin.from("user_scope_assignments").select("user_id,role,is_active,is_primary");
    if (assignmentsError) throw assignmentsError;
    const { data: memberships, error: membershipsError } = await admin.from("user_concern_memberships")
      .select("user_id,is_active")
      .eq("concern_id", concernAdmin.concern_id);
    if (membershipsError) throw membershipsError;

    const authUsers: Array<{ id: string; email?: string }> = [];
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      const batch = data.users || [];
      authUsers.push(...batch.map((user) => ({ id: user.id, email: user.email || undefined })));
      if (batch.length < 1000) break;
      if (page === 20) throw new Error("Auth user list exceeded the safe preflight limit. Contact the system administrator.");
    }

    const profileByEmployee = new Map<string, { user_id: string; is_active: boolean }>();
    for (const profile of profiles || []) {
      const employeeCode = String(profile.employee_code || "").trim().toLowerCase();
      if (employeeCode) profileByEmployee.set(employeeCode, { user_id: profile.user_id, is_active: profile.is_active });
    }
    const authById = new Map(authUsers.map((user) => [user.id, user]));
    const authByEmail = new Map(authUsers.filter((user) => user.email).map((user) => [user.email!.toLowerCase(), user]));
    const activeAssignmentByUser = new Map((assignments || []).filter(a => a.is_active && a.is_primary).map(a => [a.user_id, a]));
    const activeMembershipByUser = new Set((memberships || []).filter(m => m.is_active).map(m => m.user_id));
    const supportedDesignations = new Set([
      "SO","SALES OFFICER","ASI","ASM","AREA SALES IN CHARGE","AREA SALES MANAGER",
      "RSI","RSM","REGIONAL SALES IN CHARGE","REGIONAL SALES MANAGER",
      "SM","SALES MANAGER","DSM","DIVISIONAL SALES MANAGER","AGM","NSM",
      "ASSISTANT GENERAL MANAGER","NATIONAL SALES MANAGER","GM","DGM","HS","HEAD OF SALES",
      "MIS","IT","ADMIN","HEAD OFFICE ADMIN","HO ADMIN","SYSTEM ADMIN","SYSTEM ADMINISTRATOR"
    ]);

    const rows = (directory || []).map((member) => {
      const employeeId = String(member.employee_id || "").trim();
      const profile = profileByEmployee.get(employeeId.toLowerCase());
      const authUser = profile ? authById.get(profile.user_id) : authByEmail.get((employeeId + "@employee.self-monitoring-sheet.app").toLowerCase());
      const active = String(member.account_status || "").toLowerCase() === "active";
      const designation = String(member.designation || "").trim().toUpperCase().replace(/[._-]+/g, " ").replace(/\\s+/g, " ");
      const missing: string[] = [];
      if (!employeeId) missing.push("Employee ID");
      if (!String(member.full_name || "").trim()) missing.push("Full Name");
      if (!designation) missing.push("Designation");
      const requiredByDesignation: Record<string, string[]> = {
        "SO": ["zone","division","region","area","db_point"], "SALES OFFICER": ["zone","division","region","area","db_point"],
        "ASI": ["zone","division","region","area"], "ASM": ["zone","division","region","area"],
        "RSI": ["zone","division","region"], "RSM": ["zone","division","region"],
        "SM": ["zone","division"], "SALES MANAGER": ["zone","division"], "DSM": ["zone","division"], "DIVISIONAL SALES MANAGER": ["zone","division"],
        "AGM": ["zone"], "NSM": ["zone"], "ASSISTANT GENERAL MANAGER": ["zone"], "NATIONAL SALES MANAGER": ["zone"],
      };
      if (active) for (const field of requiredByDesignation[designation] || []) if (!String((member as Record<string, unknown>)[field] || "").trim()) missing.push(field.replace("_"," "));
      if (active && !supportedDesignations.has(designation)) missing.push("Designation role mapping");
      const assignment = profile ? activeAssignmentByUser.get(profile.user_id) : undefined;
      const dbPointPending = active && ["SO", "SALES OFFICER"].includes(designation) && !String(member.db_point || "").trim();
      const assignmentStatus = !active ? "Not Applicable" : assignment ? "Assigned" : "Missing Assignment";
      const tenantStatus = profile ? (activeMembershipByUser.has(profile.user_id) ? "Active Concern Membership" : "Missing Concern Membership") : "Pending Account Creation";
      return {
        employee_id: employeeId,
        full_name: member.full_name,
        designation: member.designation,
        access_scope: member.access_scope,
        account_status: member.account_status,
        auth_status: authUser ? "Existing Auth Account" : "No Auth Account",
        profile_status: profile ? (profile.is_active ? "Active Profile" : "Inactive Profile") : "No Profile",
        assignment_status: dbPointPending ? "Pending DB Point" : assignmentStatus,
        tenant_status: tenantStatus,
        validation_status: missing.length ? "Needs Review" : (dbPointPending ? "Pending DB Point" : "Directory Ready"),
        validation_notes: missing.join(", "),
      };
    });

    const count = (predicate: (row: typeof rows[number]) => boolean) => rows.filter(predicate).length;
    const summary = {
      directory_members: rows.length,
      active_members: count((row) => String(row.account_status).toLowerCase() === "active"),
      inactive_members: count((row) => String(row.account_status).toLowerCase() !== "active"),
      existing_auth_accounts: count((row) => row.auth_status === "Existing Auth Account"),
      missing_auth_accounts: count((row) => row.auth_status === "No Auth Account" && String(row.account_status).toLowerCase() === "active"),
      pending_db_point: count((row) => row.assignment_status === "Pending DB Point"),
      needs_review: count((row) => row.validation_status === "Needs Review"),
      directory_ready: count((row) => row.validation_status === "Directory Ready"),
      missing_concern_memberships: count((row) => row.profile_status === "Active Profile" && row.tenant_status === "Missing Concern Membership"),
      needs_role_mapping: count((row) => row.validation_notes.includes("Designation role mapping")),
      auth_users_scanned: authUsers.length,
    };

    return Response.json({ success: true, read_only: true, summary, rows }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Account preflight failed." }, { status: 400, headers: corsHeaders });
  }
});

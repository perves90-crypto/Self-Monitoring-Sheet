import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return Response.json({ error: "Account provisioning service is not configured." }, { status: 500, headers: corsHeaders });

  let createdUserId: string | null = null;
  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return Response.json({ error: "Administrator session required." }, { status: 401, headers: corsHeaders });

    const publicClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const token = authorization.slice(7);
    const { data: authData, error: authError } = await publicClient.auth.getUser(token);
    if (authError || !authData.user) return Response.json({ error: "Administrator session is invalid." }, { status: 401, headers: corsHeaders });

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profileError } = await admin.from("user_profiles")
      .select("is_active").eq("user_id", authData.user.id).maybeSingle();
    const { data: assignments, error: assignmentError } = await admin.from("user_scope_assignments")
      .select("role,is_active").eq("user_id", authData.user.id).eq("is_active", true);
    if (profileError || assignmentError || !profile?.is_active ||
      !assignments?.some((item) => ["system_admin", "admin_department", "admin"].includes(item.role))) {
      return Response.json({ error: "Only System Admin and Admin Department can create Distributor accounts." }, { status: 403, headers: corsHeaders });
    }

    const body = await req.json();
    const loginId = String(body?.login_id ?? "").trim();
    const password = String(body?.initial_password ?? "");
    const dbName = String(body?.db_name ?? "").trim();
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(loginId)) throw new Error("Login ID must be 3–32 letters, numbers, underscores or hyphens.");
    if (password.length < 10 || password.length > 128) throw new Error("Initial password must contain 10–128 characters.");
    if (!dbName) throw new Error("DB Name is required.");

    const email = loginId.toLowerCase() + "@distributor.self-monitoring-system.app";
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: dbName, employee_code: loginId, account_type: "distributor" },
    });
    if (createError || !created.user) throw new Error(createError?.message || "Could not create Distributor login account.");
    createdUserId = created.user.id;

    const { initial_password: _initialPassword, ...masterData } = body;
    const { data: distributorId, error: rpcError } = await admin.rpc("admin_create_distributor_setup", {
      p_user_id: createdUserId,
      p_actor_user_id: authData.user.id,
      p_data: masterData,
    });
    if (rpcError || !distributorId) {
      await admin.auth.admin.deleteUser(createdUserId);
      createdUserId = null;
      throw new Error(rpcError?.message || "Could not save Distributor master data.");
    }

    return Response.json({ success: true, distributor_id: distributorId, login_id: loginId }, { headers: corsHeaders });
  } catch (error) {
    if (createdUserId) {
      const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
      await admin.auth.admin.deleteUser(createdUserId);
    }
    const message = error instanceof Error ? error.message : "Could not complete Distributor setup.";
    return Response.json({ error: message }, { status: 400, headers: corsHeaders });
  }
});

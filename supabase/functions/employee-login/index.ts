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
    const { employeeId, password } = await req.json();
    const code = String(employeeId ?? "").trim();
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(code) || typeof password !== "string" || password.length < 1 || password.length > 256) {
      return Response.json({ error: "Invalid Employee ID/Mobile Number or Password." }, { status: 400, headers: corsHeaders });
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profileError } = await admin
      .from("user_profiles").select("user_id,is_active").eq("employee_code", code).maybeSingle();
    if (profileError || !profile?.user_id || !profile.is_active) {
      return Response.json({ error: "Invalid Employee ID/Mobile Number or Password." }, { status: 401, headers: corsHeaders });
    }

    const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(profile.user_id);
    const email = authUser.user?.email;
    if (authUserError || !email) {
      return Response.json({ error: "This account has no email-based login configured. Contact the administrator." }, { status: 401, headers: corsHeaders });
    }

    const publicClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: signedIn, error: signInError } = await publicClient.auth.signInWithPassword({ email, password });
    if (signInError || !signedIn.session) {
      return Response.json({ error: "Invalid Employee ID/Mobile Number or Password." }, { status: 401, headers: corsHeaders });
    }
    return Response.json({ session: signedIn.session }, { headers: corsHeaders });
  } catch {
    return Response.json({ error: "Unable to complete login. Please try again." }, { status: 400, headers: corsHeaders });
  }
});

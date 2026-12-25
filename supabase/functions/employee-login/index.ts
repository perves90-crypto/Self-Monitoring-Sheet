import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const encoder = new TextEncoder();
const fromBase64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));

async function verifyPassword(password: string, saltText: string, expected: string, iterations: number) {
  const salt = fromBase64(saltText);
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  const actual = new Uint8Array(bits);
  const target = fromBase64(expected);
  if (actual.length !== target.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ target[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  try {
    const { employeeId, password, loginMode = "employee" } = await req.json();
    if (!["employee", "concern_admin", "super_admin"].includes(loginMode)) {
      return Response.json({ error: "Invalid login mode." }, { status: 400, headers: corsHeaders });
    }
    const code = String(employeeId ?? "").trim();
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(code) || typeof password !== "string" || password.length < 1 || password.length > 256) {
      return Response.json({ error: "Invalid Employee ID/Mobile Number or Password." }, { status: 400, headers: corsHeaders });
    }

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) throw new Error("Login service is not configured.");

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profileError } = await admin.from("user_profiles")
      .select("user_id,is_active").eq("employee_code", code).maybeSingle();
    if (profileError || !profile?.user_id || !profile.is_active) {
      return Response.json({ error: "Invalid Employee ID/Mobile Number or Password." }, { status: 401, headers: corsHeaders });
    }
    let authorizedAccessRole: string | null = null;
    if (loginMode === "concern_admin") {
      const { data: membership, error: membershipCheckError } = await admin.from("user_concern_memberships")
        .select("id,role_key").eq("user_id", profile.user_id).eq("role_key", "concern_admin").eq("is_active", true).limit(1).maybeSingle();
      if (membershipCheckError) throw membershipCheckError;
      if (!membership) {
        return Response.json({ error: "This account does not have active Concern Admin access." }, { status: 403, headers: corsHeaders });
      }
      authorizedAccessRole = membership.role_key;
    }
    if (loginMode === "super_admin") {
      const { data: globalAssignment, error: globalCheckError } = await admin.from("user_scope_assignments")
        .select("id,role").eq("user_id", profile.user_id).in("role", ["system_admin", "national_admin"]).eq("is_active", true).limit(1).maybeSingle();
      if (globalCheckError) throw globalCheckError;
      if (!globalAssignment) {
        return Response.json({ error: "This account is not authorized as a Platform Super Admin." }, { status: 403, headers: corsHeaders });
      }
      authorizedAccessRole = globalAssignment.role;
    }

    const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(profile.user_id);
    const email = authUser.user?.email;
    if (authUserError || !email) {
      return Response.json({ error: "This account has no email-based login configured. Contact the administrator." }, { status: 401, headers: corsHeaders });
    }

    // Concern Common Passwords are resolved only against Concerns assigned to this employee.
    const { data: memberships, error: membershipError } = await admin.from("user_concern_memberships")
      .select("concern_id").eq("user_id", profile.user_id).eq("is_active", true);
    if (membershipError) throw membershipError;

    let matchedConcernPassword = false;
    for (const membership of memberships || []) {
      const { data: credential, error: credentialError } = await admin.from("concern_common_passwords")
        .select("password_salt,password_hash,iterations").eq("concern_id", membership.concern_id).maybeSingle();
      if (credentialError) throw credentialError;
      if (credential && await verifyPassword(password, credential.password_salt, credential.password_hash, credential.iterations)) {
        matchedConcernPassword = true;
        break;
      }
    }

    // A successful Concern match updates this employee's Auth credential before sign-in.
    if (matchedConcernPassword) {
      const { error: resetError } = await admin.auth.admin.updateUserById(profile.user_id, { password });
      if (resetError) throw resetError;
    } else {
      // Explicitly reject the retired Global Common Password, including accounts whose
      // Auth password was previously reset to that shared value during the legacy flow.
      const { data: legacy, error: legacyError } = await admin.from("team_login_security")
        .select("password_salt,password_hash,iterations").eq("id", 1).maybeSingle();
      if (legacyError) throw legacyError;
      if (legacy && await verifyPassword(password, legacy.password_salt, legacy.password_hash, legacy.iterations)) {
        return Response.json({
          error: "The old Global Common Password is no longer accepted. Ask your Concern Admin to set the separate Common Password for your Concern.",
        }, { status: 401, headers: corsHeaders });
      }
    }

    const publicClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const signedIn = await publicClient.auth.signInWithPassword({ email, password });
    if (signedIn.error || !signedIn.data.session) {
      return Response.json({ error: "Invalid Employee ID/Mobile Number or Password." }, { status: 401, headers: corsHeaders });
    }
    return Response.json({ session: signedIn.data.session, mode: loginMode, accessRole: authorizedAccessRole }, { headers: corsHeaders });
  } catch {
    return Response.json({ error: "Unable to complete login. Please try again." }, { status: 400, headers: corsHeaders });
  }
});

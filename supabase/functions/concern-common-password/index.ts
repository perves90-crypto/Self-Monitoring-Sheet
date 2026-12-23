import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ITERATIONS = 310000;
const encoder = new TextEncoder();
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

async function hashPassword(password: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
    key,
    256,
  );
  return toBase64(new Uint8Array(bits));
}

async function matchesLegacyGlobalPassword(admin: ReturnType<typeof createClient>, password: string) {
  const { data, error } = await admin.from("team_login_security")
    .select("password_salt,password_hash,iterations").eq("id", 1).maybeSingle();
  if (error) throw error;
  if (!data) return false;
  const salt = Uint8Array.from(atob(data.password_salt), value => value.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: data.iterations }, key, 256);
  const actual = new Uint8Array(bits);
  const expected = Uint8Array.from(atob(data.password_hash), value => value.charCodeAt(0));
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  }

  try {
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token) {
      return Response.json({ error: "Sign-in is required." }, { status: 401, headers: corsHeaders });
    }

    const body = await req.json();
    const concernId = typeof body?.concern_id === "string" ? body.concern_id : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!/^[0-9a-f-]{36}$/i.test(concernId)) {
      return Response.json({ error: "Select a valid Concern." }, { status: 400, headers: corsHeaders });
    }
    if (password.length < 8 || password.length > 128) {
      return Response.json({ error: "Common Password must contain 8–128 characters." }, { status: 400, headers: corsHeaders });
    }

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("Server configuration is incomplete.");

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (await matchesLegacyGlobalPassword(admin, password)) {
      return Response.json({ error: "The retired Global Common Password cannot be reused. Choose a different password for this Concern." }, {
        status: 409,
        headers: corsHeaders,
      });
    }

    if (authError || !authData.user) {
      return Response.json({ error: "Your session is invalid. Please sign in again." }, { status: 401, headers: corsHeaders });
    }

    const { data: membership, error: membershipError } = await admin
      .from("user_concern_memberships")
      .select("id,role_key")
      .eq("user_id", authData.user.id)
      .eq("concern_id", concernId)
      .eq("is_active", true)
      .in("role_key", ["concern_admin", "platform_super_admin"])
      .maybeSingle();

    if (membershipError || !membership) {
      return Response.json({ error: "Only this Concern's active Concern Admin or Platform Super Admin can change its Common Password." }, {
        status: 403,
        headers: corsHeaders,
      });
    }

    const { data: fingerprint, error: fingerprintError } = await admin
      .rpc("concern_password_fingerprint", { p_password: password });
    if (fingerprintError || typeof fingerprint !== "string") {
      throw new Error("Unable to validate password uniqueness securely.");
    }

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const passwordHash = await hashPassword(password, salt);
    const { data: version, error: saveError } = await admin
      .rpc("set_concern_common_password", {
        p_concern_id: concernId,
        p_password_salt: toBase64(salt),
        p_password_hash: passwordHash,
        p_password_fingerprint: fingerprint,
        p_iterations: ITERATIONS,
        p_actor_user_id: authData.user.id,
      });

    if (saveError) {
      if (saveError.code === "23505") {
        return Response.json({ error: "This Common Password is already assigned to another Concern. Each Concern must have a different password." }, {
          status: 409,
          headers: corsHeaders,
        });
      }
      throw saveError;
    }

    return Response.json({
      success: true,
      password_version: version,
      message: "This Concern's Common Password has been updated. It will not be displayed again.",
    }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({
      error: error instanceof Error ? error.message : "Unable to update Concern Common Password.",
    }, { status: 400, headers: corsHeaders });
  }
});

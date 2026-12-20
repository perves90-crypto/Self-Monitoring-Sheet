import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ITERATIONS = 210000;
const encoder = new TextEncoder();
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

async function hashPassword(password: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256);
  return toBase64(new Uint8Array(bits));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  try {
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token) return Response.json({ error: "Admin authentication required." }, { status: 401, headers: corsHeaders });
    const { password } = await req.json();
    if (typeof password !== "string" || password.length < 8 || password.length > 128) {
      return Response.json({ error: "Common Password must contain 8–128 characters." }, { status: 400, headers: corsHeaders });
    }
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return Response.json({ error: "Your session is invalid. Please sign in again." }, { status: 401, headers: corsHeaders });
    const { data: role, error: roleError } = await admin.from("user_scope_assignments")
      .select("id").eq("user_id", authData.user.id).eq("role", "admin").eq("is_active", true).eq("is_primary", true).maybeSingle();
    if (roleError || !role) return Response.json({ error: "Only an active Admin can change the Common Password." }, { status: 403, headers: corsHeaders });

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const passwordHash = await hashPassword(password, salt);
    const { error: saveError } = await admin.from("team_login_security").upsert({
      id: 1, password_salt: toBase64(salt), password_hash: passwordHash,
      iterations: ITERATIONS, updated_by: authData.user.id, updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (saveError) throw saveError;
    return Response.json({ success: true, message: "Common Password updated successfully." }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to update Common Password." }, { status: 400, headers: corsHeaders });
  }
});

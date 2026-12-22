import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => binary += String.fromCharCode(byte));
  return btoa(binary);
}
function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function encryptionKey(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error("DISTRIBUTOR_CONFIG_ENCRYPTION_KEY must be at least 32 characters.");
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptPassword(password: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(secret);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(password));
  return toBase64(iv) + "." + toBase64(new Uint8Array(encrypted));
}
async function decryptPassword(payload: string, secret: string): Promise<string> {
  const [ivPart, encryptedPart] = payload.split(".");
  if (!ivPart || !encryptedPart) throw new Error("Saved common password configuration is invalid.");
  const key = await encryptionKey(secret);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(ivPart) }, key, fromBase64(encryptedPart));
  return decoder.decode(decrypted);
}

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
    const { data: authData, error: authError } = await publicClient.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return Response.json({ error: "Administrator session is invalid." }, { status: 401, headers: corsHeaders });

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profileError } = await admin.from("user_profiles")
      .select("is_active").eq("user_id", authData.user.id).maybeSingle();
    const { data: assignments, error: assignmentError } = await admin.from("user_scope_assignments")
      .select("role,is_active").eq("user_id", authData.user.id).eq("is_active", true);
    if (profileError || assignmentError || !profile?.is_active ||
      !assignments?.some((item) => ["system_admin", "admin_department", "admin"].includes(item.role))) {
      return Response.json({ error: "Only System Admin and Admin Department can manage Distributor setup." }, { status: 403, headers: corsHeaders });
    }

    const body = await req.json();
    const mode = String(body?.mode ?? "create");
    if (mode === "status") {
      const { data, error } = await admin.rpc("admin_get_distributor_code_status");
      if (error) throw error;
      const status = Array.isArray(data) ? data[0] : data;
      return Response.json({ success: true, configured: Boolean(status?.configured), next_code: status?.next_code ?? null }, { headers: corsHeaders });
    }

    const encryptionSecret = Deno.env.get("DISTRIBUTOR_CONFIG_ENCRYPTION_KEY") ?? "";
    if (mode === "configure") {
      const startingCode = String(body?.starting_code ?? "").trim();
      const commonPassword = String(body?.common_password ?? "");
      if (!/^\d{6,30}$/.test(startingCode)) throw new Error("Starting DB Code must contain at least 6 digits (maximum 30).");
      if (commonPassword.length < 10 || commonPassword.length > 128) throw new Error("Common Password must contain 10–128 characters.");
      const ciphertext = await encryptPassword(commonPassword, encryptionSecret);
      const { data, error } = await admin.rpc("admin_save_distributor_code_config", {
        p_starting_code: startingCode,
        p_common_password_ciphertext: ciphertext,
        p_actor_user_id: authData.user.id,
      });
      if (error) throw error;
      return Response.json({ success: true, next_code: data || startingCode }, { headers: corsHeaders });
    }

    if (mode !== "create") throw new Error("Unsupported Distribution Setup operation.");
    const dbName = String(body?.db_name ?? "").trim();
    const dbId = String(body?.db_id ?? "").trim();
    const dbType = String(body?.db_type ?? "").trim();
    if (!dbName || !dbId) throw new Error("DB ID and DB Name are required.");
    const allowedTypes = [
      "General Distributor", "Commission Distributor", "Wholesale Distributor", "Export",
      "Corporate", "Chain Shop", "Institutional Distributor", "Sub-Distributor",
      "E-commerce Distributor", "Project & Tender Distributor", "Exclusive Distributor", "Regional Distributor",
    ];
    if (!allowedTypes.includes(dbType)) throw new Error("Select a valid DB Type.");

    const { data: encryptedPassword, error: passwordError } = await admin.rpc("admin_get_distributor_common_password_ciphertext");
    if (passwordError) throw passwordError;
    if (!encryptedPassword) throw new Error("Configure the Starting DB Code and Common Password first.");
    const password = await decryptPassword(encryptedPassword, encryptionSecret);

    const { data: allocatedCode, error: codeError } = await admin.rpc("admin_allocate_distributor_code");
    if (codeError || !allocatedCode) throw new Error(codeError?.message || "Could not allocate the next DB Code.");
    const loginId = String(allocatedCode);
    const email = loginId + "@distributor.self-monitoring-system.app";
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: dbName, employee_code: loginId, account_type: "distributor" },
    });
    if (createError || !created.user) throw new Error(createError?.message || "Could not create Distributor login account.");
    createdUserId = created.user.id;

    const masterData = {
      division_unit_id: body.division_unit_id,
      region_unit_id: body.region_unit_id,
      area_unit_id: body.area_unit_id,
      db_point_area_unit_id: body.db_point_area_unit_id,
      assigned_depot_location_id: body.assigned_depot_location_id,
      db_id: dbId,
      db_name: dbName,
      db_type: dbType,
      db_code: loginId,
      login_id: loginId,
      db_address: String(body.db_address ?? "").trim(),
      db_mobile_number: String(body.db_mobile_number ?? "").trim(),
    };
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

    return Response.json({ success: true, distributor_id: distributorId, login_id: loginId, db_code: loginId }, { headers: corsHeaders });
  } catch (error) {
    if (createdUserId) {
      const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
      await admin.auth.admin.deleteUser(createdUserId);
    }
    const message = error instanceof Error ? error.message : "Could not complete Distributor setup.";
    return Response.json({ error: message }, { status: 400, headers: corsHeaders });
  }
});

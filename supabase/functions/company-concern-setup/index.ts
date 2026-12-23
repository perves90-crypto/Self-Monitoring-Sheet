import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });

  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
    if (!token) return Response.json({ error: "Sign-in is required." }, { status: 401, headers: corsHeaders });

    const body = await req.json();
    const required = ["company_name", "company_address", "company_phone", "company_email", "working_days", "working_hours", "concern_code", "concern_name", "brand_name"] as const;
    for (const field of required) {
      if (typeof body?.[field] !== "string" || !body[field].trim()) {
        return Response.json({ error: "Please complete all required Company, Concern and Brand fields." }, { status: 400, headers: corsHeaders });
      }
    }
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(body.company_email.trim())) {
      return Response.json({ error: "Enter a valid official company email address." }, { status: 400, headers: corsHeaders });
    }

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("Server configuration is incomplete.");

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return Response.json({ error: "Your session is invalid. Please sign in again." }, { status: 401, headers: corsHeaders });

    const { data, error } = await admin.rpc("create_company_with_initial_concern", {
      p_actor_user_id: authData.user.id,
      p_company_name: body.company_name.trim(),
      p_company_address: body.company_address.trim(),
      p_company_phone: body.company_phone.trim(),
      p_company_email: body.company_email.trim(),
      p_working_days: body.working_days.trim(),
      p_working_hours: body.working_hours.trim(),
      p_concern_code: body.concern_code.trim(),
      p_concern_name: body.concern_name.trim(),
      p_brand_name: body.brand_name.trim(),
    });
    if (error) {
      if (error.message?.includes("authorized platform administrator")) {
        return Response.json({ error: "Only an authorized Platform Administrator can create a Company and Concern." }, { status: 403, headers: corsHeaders });
      }
      throw error;
    }

    const row = Array.isArray(data) ? data[0] : data;
    return Response.json({
      success: true,
      company_id: row?.company_id,
      concern_id: row?.concern_id,
      brand_id: row?.brand_id,
      message: "Company, first Concern and Brand created. You have been assigned as Concern Admin.",
    }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to create Company, Concern and Brand." }, { status: 400, headers: corsHeaders });
  }
});

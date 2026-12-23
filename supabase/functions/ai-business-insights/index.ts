import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  if (!token || !supabaseUrl || !anonKey) return json({ error: "Authenticated session is required." }, 401);

  const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  const { data: userData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !userData.user) return json({ error: "Your session is invalid. Please sign in again." }, 401);
  if (!geminiKey) return json({ error: "Gemini API key is not configured yet. Add GEMINI_API_KEY in Supabase Edge Function Secrets." }, 503);

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }
  const metrics = input.metrics && typeof input.metrics === "object" ? input.metrics as Record<string, unknown> : null;
  const skuRisks = Array.isArray(input.skuRisks) ? input.skuRisks.slice(0, 8) : [];
  if (!metrics || Object.keys(metrics).length > 20 || JSON.stringify(input).length > 12000) {
    return json({ error: "The analysis request is invalid or too large." }, 400);
  }

  const safeMetrics = Object.fromEntries(Object.entries(metrics).filter(([key, value]) =>
    /^[A-Za-z][A-Za-z0-9]{0,40}$/.test(key) && typeof value === "number" && Number.isFinite(value)
  ));
  const safeSkuRisks = skuRisks.map((row) => {
    const item = row && typeof row === "object" ? row as Record<string, unknown> : {};
    return {
      sku: String(item.sku || "SKU").slice(0, 80),
      targetCartons: Number(item.targetCartons) || 0,
      imsCartons: Number(item.imsCartons) || 0,
      achievementPercent: Number(item.achievementPercent) || 0,
    };
  });

  const prompt = `You are a careful FMCG sales operations analyst. Analyze the following approved, aggregated sales indicators for a management dashboard. Do not invent facts or claim certainty. Clearly distinguish observed figures from forecasts. Give concise actionable recommendations in English with headings: Executive Summary, Key Risks, Recommended Actions (prioritized), Data Limitations. Do not request or reveal personal data. Use carton units.\nReporting period: ${String(input.period || "selected period").slice(0, 30)}\nMetrics: ${JSON.stringify(safeMetrics)}\nSKU indicators: ${JSON.stringify(safeSkuRisks)}`;

  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" + encodeURIComponent(geminiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 900 }
      }),
    });

    let result: Record<string, any> = {};
    try {
      result = await response.json();
    } catch {
      console.error("Gemini returned a non-JSON response", { status: response.status, statusText: response.statusText });
      return json({ error: `Gemini service returned HTTP ${response.status}. Please try again.` }, 502);
    }

    if (!response.ok) {
      const providerMessage = typeof result?.error?.message === "string"
        ? result.error.message.slice(0, 300).replaceAll(geminiKey, "[REDACTED]")
        : "Gemini service request failed.";
      const providerCode = result?.error?.status || result?.error?.code || "UNKNOWN";
      console.error("Gemini API request failed", {
        httpStatus: response.status,
        providerCode,
        providerMessage,
      });
      return json({
        error: `Gemini API error (${providerCode}): ${providerMessage}`,
        providerStatus: response.status,
      }, response.status === 429 ? 429 : 502);
    }

    const analysis = result?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("\n").trim();
    if (!analysis) {
      console.error("Gemini response contained no analysis", {
        finishReason: result?.candidates?.[0]?.finishReason || "UNKNOWN",
        promptFeedback: result?.promptFeedback?.blockReason || null,
      });
      return json({ error: "Gemini returned no analysis. Please try again." }, 502);
    }
    return json({ analysis });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 200) : "Unknown network error";
    console.error("Gemini fetch failed", { message });
    return json({ error: "Could not reach Gemini. Please try again later." }, 502);
  }
});

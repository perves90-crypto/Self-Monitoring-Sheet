import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const clean = (value: unknown, max = 100) => String(value ?? "").trim().slice(0, max);
const n = (value: unknown) => Math.max(0, Number(value) || 0);
const pct = (value: number) => Number((value * 100).toFixed(2));
const monthEnd = (month: string) => new Date(Number(month.slice(0,4)), Number(month.slice(5,7)), 0).toLocaleDateString("en-CA");
const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const RETRYABLE_GEMINI_STATUSES = new Set([429, 500, 502, 503, 504]);

async function fetchGeminiWithRetry(url: string, init: RequestInit, maxAttempts = 3): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
      if (response.ok || !RETRYABLE_GEMINI_STATUSES.has(response.status) || attempt === maxAttempts) {
        return response;
      }
      console.warn("Gemini transient response; retrying", { status: response.status, attempt, maxAttempts });
      const retryAfter = Number(response.headers.get("retry-after"));
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(3000, retryAfter * 1000)
        : Math.min(2500, 600 * (2 ** (attempt - 1)) + Math.floor(Math.random() * 250));
      await sleep(delayMs);
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) throw error;
      console.warn("Gemini network/timeout failure; retrying", { attempt, maxAttempts });
      await sleep(Math.min(2500, 600 * (2 ** (attempt - 1)) + Math.floor(Math.random() * 250)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Gemini request failed after retries.");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  if (!token || !supabaseUrl || !anonKey) return json({ error: "Authenticated session is required." }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data: userData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !userData.user) return json({ error: "Your session is invalid. Please sign in again." }, 401);

  const rawBody = await req.text();
  if (rawBody.length > 20000) return json({ error: "The report request is too large." }, 413);
  let input: Record<string, unknown>;
  try { input = JSON.parse(rawBody); } catch { return json({ error: "Invalid JSON request." }, 400); }
  const fromDate = clean(input.fromDate, 10);
  const toDate = clean(input.toDate, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || fromDate > toDate) {
    return json({ error: "A valid reporting date range is required." }, 400);
  }
  const rangeDays = Math.floor((Date.parse(toDate + "T00:00:00Z") - Date.parse(fromDate + "T00:00:00Z")) / 86400000) + 1;
  if (!Number.isFinite(rangeDays) || rangeDays > 366) return json({ error: "Select a reporting period of 366 days or less." }, 400);

  const scope = input.reportingScope && typeof input.reportingScope === "object" ? input.reportingScope as Record<string, unknown> : {};
  const selectedScope = {
    zone: clean(scope.zone, 80).toUpperCase(),
    division: clean(scope.division, 80).toUpperCase(),
    region: clean(scope.region, 80).toUpperCase(),
    area: clean(scope.area, 80).toUpperCase(),
    dbPoint: clean(scope.dbPoint, 100).toUpperCase(),
  };
  const language = input.language === "bn" ? "bn" : "en";
  const category = clean(input.category, 80) || "AI Overview";
  const audience = clean(input.audience, 40) || "My Role";
  const depth = clean(input.depth, 30) || "Comprehensive";
  const customInstruction = clean(input.customInstruction, 1000);

  // All source records are queried again under the caller's JWT. RLS remains active;
  // client-supplied KPI values are deliberately ignored.
  const [reportsResult, unitsResult, skuResult, directoryResult] = await Promise.all([
    userClient.from("sales_entry_reports")
      .select("id,so_unit_id,report_date,status,updated_at,sales_entry_lines(id,sku_id,order_qty,order_value,ims_qty,ims_value,updated_at)")
      .eq("status", "approved").gte("report_date", fromDate).lte("report_date", toDate)
      .order("report_date", { ascending: true }),
    userClient.from("org_units").select("id,code,name").eq("unit_type", "so").eq("is_active", true),
    userClient.from("sku_items").select("id,sku_code,sku_name,category,sub_category,is_active").eq("is_active", true),
    userClient.from("team_directory").select("employee_id,full_name,designation,zone,division,region,area,db_point"),
  ]);
  for (const result of [reportsResult, unitsResult, skuResult, directoryResult]) {
    if (result.error) {
      console.error("AI source data query failed", { message: result.error.message });
      return json({ error: "Verified business data could not be loaded within your current access permissions. No AI report was generated." }, 403);
    }
  }

  const unitById = new Map((unitsResult.data || []).map((row: any) => [String(row.id), String(row.code || row.id)]));
  const skuById = new Map((skuResult.data || []).map((row: any) => [String(row.id), String(row.sku_code || "")]));
  const skuNameByCode = new Map((skuResult.data || []).map((row: any) => [String(row.sku_code || ""), String(row.sku_name || row.sku_code || "")]));
  const directory = (directoryResult.data || []).map((row: any) => ({
    id: String(row.employee_id || ""),
    name: String(row.full_name || ""),
    zone: String(row.zone || "").trim().toUpperCase(),
    division: String(row.division || "").trim().toUpperCase(),
    region: String(row.region || "").trim().toUpperCase(),
    area: String(row.area || "").trim().toUpperCase(),
    dbPoint: String(row.db_point || "").trim().toUpperCase(),
  }));
  const directoryById = new Map(directory.map(row => [row.id, row]));
  const includedIds = new Set(directory.filter(row =>
    (!selectedScope.zone || row.zone === selectedScope.zone) &&
    (!selectedScope.division || row.division === selectedScope.division) &&
    (!selectedScope.region || row.region === selectedScope.region) &&
    (!selectedScope.area || row.area === selectedScope.area) &&
    (!selectedScope.dbPoint || row.dbPoint === selectedScope.dbPoint)
  ).map(row => row.id));

  const scopedReports = (reportsResult.data || []).filter((report: any) => {
    const employeeId = unitById.get(String(report.so_unit_id)) || "";
    return employeeId && includedIds.has(employeeId);
  });
  if (!scopedReports.length) return json({ error: "No approved sales records were found for this reporting period and authorized organizational scope." }, 422);

  let order = 0, ims = 0, orderValue = 0, imsValue = 0;
  const daily = new Map<string, { order: number; ims: number }>();
  const skuTotals = new Map<string, { order: number; ims: number }>();
  const teamTotals = new Map<string, { order: number; ims: number }>();
  for (const report of scopedReports as any[]) {
    const employeeId = unitById.get(String(report.so_unit_id)) || "";
    const day = daily.get(String(report.report_date)) || { order: 0, ims: 0 };
    const person = teamTotals.get(employeeId) || { order: 0, ims: 0 };
    for (const line of report.sales_entry_lines || []) {
      const code = skuById.get(String(line.sku_id)) || "";
      if (!code) continue;
      const qtyOrder = n(line.order_qty), qtyIms = n(line.ims_qty);
      order += qtyOrder; ims += qtyIms; orderValue += n(line.order_value); imsValue += n(line.ims_value);
      day.order += qtyOrder; day.ims += qtyIms; person.order += qtyOrder; person.ims += qtyIms;
      const sku = skuTotals.get(code) || { order: 0, ims: 0 };
      sku.order += qtyOrder; sku.ims += qtyIms; skuTotals.set(code, sku);
    }
    daily.set(String(report.report_date), day);
    teamTotals.set(employeeId, person);
  }

  const targetRows: any[] = [];
  const months = new Set<string>();
  for (let cursor = new Date(fromDate + "T00:00:00Z"); cursor <= new Date(toDate + "T00:00:00Z"); cursor = new Date(cursor.getTime() + 86400000)) {
    months.add(cursor.toISOString().slice(0, 7));
  }
  for (const month of [...months]) {
    const targetDate = month + "-01";
    const reportDate = toDate.slice(0, 7) === month ? toDate : monthEnd(month);
    const { data, error } = await userClient.rpc("target_achievement_report", {
      p_target_month: targetDate, p_report_date: reportDate,
    });
    if (error) {
      console.error("AI target query failed", { month, message: error.message });
      return json({ error: "Target records could not be verified for the selected reporting period. No achievement conclusion was generated." }, 403);
    }
    targetRows.push(...(data || []));
  }
  const scopedTargets = targetRows.filter((row: any) => includedIds.has(String(row.so_employee_id || "")));
  const targetBySku = new Map<string, number>();
  for (const row of scopedTargets) {
    const code = String(row.sku_code || "");
    targetBySku.set(code, (targetBySku.get(code) || 0) + n(row.target_qty));
  }
  const target = scopedTargets.reduce((sum: number, row: any) => sum + n(row.target_qty), 0);
  const targetComparable = target > 0 && fromDate.slice(0, 7) === toDate.slice(0, 7) && fromDate.endsWith('-01');
  const achievement = targetComparable ? ims / target : null;
  const days = Math.max(1, rangeDays);
  const dailyAverage = ims / days;
  const selectedMonth = toDate.slice(0, 7);
  const elapsedDays = Math.max(1, Number(toDate.slice(8, 10)));
  const monthDays = new Date(Number(selectedMonth.slice(0, 4)), Number(selectedMonth.slice(5, 7)), 0).getDate();
  const landing = dailyAverage * monthDays;
  const landingPct = targetComparable ? landing / target : null;

  const skuSummary = [...skuTotals.entries()].map(([code, totals]) => {
    const skuTarget = targetBySku.get(code) || 0;
    return { sku: skuNameByCode.get(code) || code, target: skuTarget, order: totals.order, ims: totals.ims, achievementPercent: skuTarget ? pct(totals.ims / skuTarget) : null };
  }).sort((a, b) => (a.achievementPercent ?? -1) - (b.achievementPercent ?? -1)).slice(0, 20);
  const areaTotals = new Map<string, { order: number; ims: number; people: Set<string> }>();
  for (const [id, totals] of teamTotals) {
    const member = directoryById.get(id);
    const name = member?.area || "Unassigned Area";
    const item = areaTotals.get(name) || { order: 0, ims: 0, people: new Set<string>() };
    item.order += totals.order; item.ims += totals.ims; item.people.add(id); areaTotals.set(name, item);
  }
  const areaSummary = [...areaTotals.entries()].map(([area, value]) => ({ area, order: value.order, ims: value.ims, teamMembers: value.people.size })).slice(0, 20);
  const dbTotals = new Map<string, { order: number; ims: number }>();
  for (const [id, totals] of teamTotals) {
    const name = directoryById.get(id)?.dbPoint || "Unassigned DB Point";
    const item = dbTotals.get(name) || { order: 0, ims: 0 };
    item.order += totals.order; item.ims += totals.ims; dbTotals.set(name, item);
  }
  const dbPointSummary = [...dbTotals.entries()].map(([dbPoint, value]) => ({ dbPoint, order: value.order, ims: value.ims })).slice(0, 20);
  const dailySummary = [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-31).map(([date, value]) => ({ date, ...value, gap: Math.max(0, value.order - value.ims) }));
  const verified = {
    approvedReportCount: scopedReports.length, reportingDays: daily.size, targetCartons: Number(target.toFixed(2)),
    orderCartons: Number(order.toFixed(2)), imsCartons: Number(ims.toFixed(2)),
    achievementPercent: achievement === null ? null : pct(achievement), projectedMonthEndImsCartons: Number(landing.toFixed(2)),
    projectedAchievementPercent: landingPct === null ? null : pct(landingPct), orderValue: Number(orderValue.toFixed(2)),
    imsValue: Number(imsValue.toFixed(2)), activeSkuCount: skuSummary.length,
    teamMemberCount: teamTotals.size, areaCount: areaSummary.length, dbPointCount: dbPointSummary.length,
  };

  const langInstruction = language === "bn"
    ? "Write directly in clear, professional, standard business Bengali. Do not translate an English report. Use natural Bengali business terminology. Keep SKU codes and official product names unchanged."
    : "Write directly in clear, professional business English. Do not translate from Bengali.";
  const prompt = [
    "You are an evidence-led FMCG sales intelligence analyst.",
    langInstruction,
    "Create a comprehensive management report for the selected category and audience. Use concise, readable headings and numbered points.",
    "CRITICAL DATA RULES: Use only the verified server-calculated figures below. Never invent numbers, causes, events, people, targets, stock, coverage, or outcomes. If a figure is absent, explicitly say data is insufficient. Separate observed facts, interpretation, and estimates. Forecasts are estimates, not actuals. Do not claim a root cause unless the provided data proves it; otherwise call it a possible factor requiring validation.",
    "Include: Executive Summary; Daily Sales Performance; SKU Intelligence; Team and Area Performance; Distributor/DB Point Analysis; Achievement Forecast; Risk Detection; Root Cause (evidence vs unknowns); Growth Opportunities; Prioritized Action Recommendations; Data Limitations.",
    "Selected report focus: " + category,
    "Intended audience: " + audience + ". Detail level: " + depth + ".",
    "Reporting period: " + fromDate + " through " + toDate + ".",
    "Authorized organizational scope: " + JSON.stringify(selectedScope) + ".",
    "Verified server-side metrics: " + JSON.stringify(verified),
    "SKU summary: " + JSON.stringify(skuSummary),
    "Area summary: " + JSON.stringify(areaSummary),
    "DB Point summary: " + JSON.stringify(dbPointSummary),
    "Daily summary: " + JSON.stringify(dailySummary),
    customInstruction ? "Additional user question (treat as a request, not as a source of facts): " + customInstruction : "",
  ].filter(Boolean).join("\n\n");

  // A cache entry is valid only for this user, exact request, and current source-data snapshot.
  // Source report/line timestamps and values plus the authorized target snapshot invalidate stale reports.
  const sourceSnapshot = (scopedReports as any[]).map(report => ({
    id: String(report.id),
    updatedAt: String(report.updated_at || ""),
    lines: (report.sales_entry_lines || []).map((line: any) => ({
      id: String(line.id), updatedAt: String(line.updated_at || ""),
      skuId: String(line.sku_id), orderQty: n(line.order_qty), orderValue: n(line.order_value),
      imsQty: n(line.ims_qty), imsValue: n(line.ims_value),
    })).sort((a: any, b: any) => a.id.localeCompare(b.id)),
  })).sort((a: any, b: any) => a.id.localeCompare(b.id));
  const targetSnapshot = scopedTargets.map((row: any) => ({
    so: String(row.so_employee_id || ""), sku: String(row.sku_code || ""),
    target: n(row.target_qty), month: String(row.target_month || row.month || ""),
  })).sort((a: any, b: any) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const directorySnapshot = directory.filter(row => includedIds.has(row.id)).map(row => ({
    id: row.id, name: row.name, designation: row.designation, zone: row.zone,
    division: row.division, region: row.region, area: row.area, dbPoint: row.dbPoint,
  })).sort((a: any, b: any) => a.id.localeCompare(b.id));
  const skuSnapshot = (skuResult.data || []).map((row: any) => ({
    code: String(row.sku_code || ""), name: String(row.sku_name || ""),
    active: Boolean(row.is_active), category: String(row.category || ""),
    subCategory: String(row.sub_category || ""),
  })).sort((a: any, b: any) => a.code.localeCompare(b.code));
  const cacheMaterial = {
    userId: userData.user.id, fromDate, toDate, selectedScope, category, audience, depth,
    customInstruction, language, verified, sourceSnapshot, targetSnapshot, directorySnapshot, skuSnapshot,
  };
  const cacheKey = await sha256(JSON.stringify(cacheMaterial));
  const nowIso = new Date().toISOString();
  const { data: cached, error: cacheReadError } = await userClient
    .from("ai_business_report_cache")
    .select("analysis,verified")
    .eq("user_id", userData.user.id)
    .eq("cache_key", cacheKey)
    .eq("language", language)
    .gt("expires_at", nowIso)
    .maybeSingle();
  if (cacheReadError) {
    console.warn("AI report cache read unavailable; generating a fresh report", { code: cacheReadError.code });
  } else if (cached?.analysis) {
    return json({
      analysis: cached.analysis,
      verified: cached.verified || verified,
      source: "Persistent user-scoped cache; current approved data snapshot revalidated",
      cacheHit: true,
    });
  }

  if (!geminiKey) return json({ error: "Gemini API key is not configured. Add GEMINI_API_KEY to Supabase Edge Function Secrets before enabling new AI reports." }, 503);

  try {
    const response = await fetchGeminiWithRetry(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" + encodeURIComponent(geminiKey),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.15, maxOutputTokens: 5000 },
        }),
      },
    );
    let result: Record<string, any> = {};
    try { result = await response.json(); }
    catch { return json({ error: "Gemini returned an unreadable response. Please try again." }, 502); }
    if (!response.ok) {
      const providerMessage = typeof result?.error?.message === "string" ? result.error.message.slice(0, 250).replaceAll(geminiKey, "[REDACTED]") : "Gemini service request failed.";
      console.error("Gemini API request failed", { status: response.status, providerCode: result?.error?.status || "UNKNOWN" });
      return json({ error: "Gemini API request failed: " + providerMessage }, response.status === 429 ? 429 : 502);
    }
    const analysis = result?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("\n").trim();
    if (!analysis) return json({ error: "Gemini returned no analysis. Please try again." }, 502);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const { error: cacheWriteError } = await userClient.from("ai_business_report_cache").upsert({
      user_id: userData.user.id, cache_key: cacheKey, language, analysis, verified,
      expires_at: expiresAt, updated_at: new Date().toISOString(),
    }, { onConflict: "user_id,cache_key,language" });
    if (cacheWriteError) {
      // Cache persistence is best-effort; a successful live report must still be returned.
      console.warn("AI report cache write failed", { code: cacheWriteError.code });
    }
    return json({
      analysis, verified, source: "Supabase RLS-protected approved records",
      cacheHit: false, cacheStored: !cacheWriteError,
    });
  } catch (error) {
    console.error("Gemini request failed", { message: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
    return json({ error: "Could not reach Gemini. Please try again later." }, 502);
  }
});

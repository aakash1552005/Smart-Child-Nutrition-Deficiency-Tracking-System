// Supabase Edge Function: high-risk-alert
// Deploy: npx supabase functions deploy high-risk-alert
// Required Secret for DB Webhooks: npx supabase secrets set WEBHOOK_SECRET=<random-32-byte-hex>
// Optional Secret for real email dispatch: npx supabase secrets set RESEND_API_KEY=re_...
// Supports BOTH:
//   1. Authenticated UI calls: { child_id, district, risk_label, alert_email?, test? }
//   2. Authenticated Supabase Database Webhooks (x-webhook-secret): { type: "INSERT" | "UPDATE", table, record }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const resendApiKey = Deno.env.get("RESEND_API_KEY") ?? "";
    const webhookSecret = Deno.env.get("WEBHOOK_SECRET") ?? "";

    const body = await req.json();
    const isWebhook = Boolean(body?.record && (body?.type === "INSERT" || body?.type === "UPDATE"));

    const authHeader = req.headers.get("Authorization") ?? "";
    const providedWebhookSecret = req.headers.get("x-webhook-secret") ?? "";
    let actorEmail = "db-webhook@cnit.local";
    let actorUserId: string | null = null;
    let actorRole = "webhook";

    if (isWebhook) {
      const bearerMatches =
        Boolean(webhookSecret) && authHeader === `Bearer ${webhookSecret}`;
      const headerMatches =
        Boolean(webhookSecret) && providedWebhookSecret === webhookSecret;
      if (!webhookSecret || (!bearerMatches && !headerMatches)) {
        return Response.json(
          { error: "Unauthorized webhook request" },
          { status: 401, headers: corsHeaders }
        );
      }
    } else {
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const {
        data: { user },
        error: authErr,
      } = await userClient.auth.getUser();
      if (authErr || !user) {
        return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
      }
      actorEmail = user.email ?? "system";
      actorUserId = user.id;
      actorRole = String(user.app_metadata?.role ?? "viewer");
      if (actorRole !== "state_admin" && actorRole !== "district_officer") {
        return Response.json(
          { error: "Forbidden: clinical alert dispatch requires officer or admin role" },
          { status: 403, headers: corsHeaders }
        );
      }
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: settings } = await admin
      .from("system_settings")
      .select("alert_email, high_risk_threshold")
      .eq("id", 1)
      .maybeSingle();

    const rec = isWebhook ? body.record : body;
    const riskLabel = String(rec?.risk_label || "High Risk");
    const muacVal = rec?.muac_cm !== null && rec?.muac_cm !== undefined ? Number(rec.muac_cm) : null;
    const isCritical =
      (!isWebhook && Boolean(body?.test)) ||
      riskLabel.toLowerCase().includes("high") ||
      (muacVal !== null && Number.isFinite(muacVal) && muacVal < 11.5);

    if (isWebhook && !isCritical) {
      return Response.json({ ok: true, skipped: "non_critical_record" }, { headers: corsHeaders });
    }

    // Never trust caller-supplied alert_email in webhook mode; only state_admin test calls may override.
    const defaultEmail = String(settings?.alert_email || "admin@wcd.karnataka.gov.in");
    const requestedEmail =
      !isWebhook && actorRole === "state_admin" && body?.test && typeof body?.alert_email === "string"
        ? body.alert_email.trim()
        : "";
    const targetEmail =
      requestedEmail && isValidEmail(requestedEmail) ? requestedEmail : defaultEmail;

    const childId = String(rec?.child_id || "TEST-ALERT");
    const district = String(rec?.district || "Karnataka");
    const isTest = !isWebhook && Boolean(body?.test);
    const muacNote = muacVal !== null && Number.isFinite(muacVal) ? ` · MUAC ${muacVal.toFixed(1)} cm` : "";

    let delivery = "audit_logged_only";
    if (resendApiKey) {
      const emailRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "CNIT Portal <alerts@cnit-portal.local>",
          to: [targetEmail],
          subject: `[CNIT ${isTest ? "Test " : ""}Alert] ${riskLabel} (${childId} · ${district}${muacNote})`,
          html: `<p><strong>Child ID:</strong> ${escapeHtml(childId)}</p><p><strong>District:</strong> ${escapeHtml(district)}</p><p><strong>Classification:</strong> ${escapeHtml(riskLabel)}${escapeHtml(muacNote)}</p><p>Source: ${isWebhook ? `Webhook (${escapeHtml(body.table)})` : escapeHtml(actorEmail)}</p>`,
        }),
      });
      if (emailRes.ok) {
        delivery = "resend_dispatched";
      }
    }

    const { error: auditErr } = await admin.from("audit_logs").insert([
      {
        actor_user_id: actorUserId,
        actor_email: actorEmail,
        module: "Alert",
        action: `${isTest ? "Test alert" : isWebhook ? "Webhook critical alert" : "High-risk alert"} → ${targetEmail} (${delivery})`,
        target_id: childId,
        metadata: { district, risk_label: riskLabel, muac_cm: muacVal, delivery },
      },
    ]);
    if (auditErr) {
      return Response.json(
        { error: `Failed to record audit log: ${auditErr.message}` },
        { status: 500, headers: corsHeaders }
      );
    }

    return Response.json(
      { ok: true, target_email: targetEmail, delivery },
      { headers: corsHeaders }
    );
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Alert dispatch error" },
      { status: 500, headers: corsHeaders }
    );
  }
});

// Supabase Edge Function: high-risk-alert
// Deploy: npx supabase functions deploy high-risk-alert
// Optional Secret for real email dispatch: npx supabase secrets set RESEND_API_KEY=re_...

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const resendApiKey = Deno.env.get("RESEND_API_KEY") ?? "";

    const authHeader = req.headers.get("Authorization") ?? "";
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

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json();

    const { data: settings } = await admin
      .from("system_settings")
      .select("alert_email, high_risk_threshold")
      .eq("id", 1)
      .maybeSingle();

    const targetEmail = String(
      body?.alert_email || settings?.alert_email || "admin@wcd.karnataka.gov.in"
    );
    const childId = String(body?.child_id || "TEST-ALERT");
    const district = String(body?.district || "Karnataka");
    const riskLabel = String(body?.risk_label || "High Risk");
    const isTest = Boolean(body?.test);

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
          subject: `[CNIT ${isTest ? "Test " : ""}Alert] ${riskLabel} Child Detected (${childId} · ${district})`,
          html: `<p><strong>Child ID:</strong> ${childId}</p><p><strong>District:</strong> ${district}</p><p><strong>Classification:</strong> ${riskLabel}</p><p>Triggered by ${user.email} via CNIT Clinical Portal.</p>`,
        }),
      });
      if (emailRes.ok) {
        delivery = "resend_dispatched";
      }
    }

    await admin.from("audit_logs").insert([
      {
        actor_user_id: user.id,
        actor_email: user.email ?? "system",
        module: "Alert",
        action: `${isTest ? "Test alert" : "High-risk alert"} → ${targetEmail} (${delivery})`,
        target_id: childId,
        metadata: { district, risk_label: riskLabel, delivery },
      },
    ]);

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

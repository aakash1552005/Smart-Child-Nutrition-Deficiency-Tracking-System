// Supabase Edge Function: admin-users
// Deploy: npx supabase functions deploy admin-users
// Keeps SUPABASE_SERVICE_ROLE_KEY strictly on the server while allowing verified
// state_admin callers to invite officers, assign districts/roles, or toggle status.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const VALID_ROLES = new Set(["state_admin", "district_officer", "analyst", "viewer"]);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return Response.json(
        { error: "Supabase environment secrets missing on Edge Function." },
        { status: 500, headers: corsHeaders }
      );
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user: caller },
      error: authErr,
    } = await userClient.auth.getUser();

    if (authErr || !caller) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }
    if (caller.app_metadata?.role !== "state_admin") {
      return Response.json(
        { error: "Forbidden: state_admin privilege required." },
        { status: 403, headers: corsHeaders }
      );
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json();
    const action = String(body?.action ?? "");

    if (action === "invite") {
      const email = String(body?.email ?? "").trim().toLowerCase();
      const fullName = String(body?.full_name ?? "Portal Staff").trim();
      const role = VALID_ROLES.has(String(body?.role)) ? String(body.role) : "district_officer";
      const district = role === "state_admin" ? null : String(body?.district ?? "").trim() || null;
      if (!email) {
        return Response.json({ error: "email is required." }, { status: 400, headers: corsHeaders });
      }

      const { data: invited, error: invErr } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { full_name: fullName },
      });
      if (invErr || !invited?.user) {
        return Response.json(
          { error: invErr?.message || "Invite failed." },
          { status: 400, headers: corsHeaders }
        );
      }

      const { error: metaErr } = await admin.auth.admin.updateUserById(invited.user.id, {
        app_metadata: { role, district },
      });
      if (metaErr) {
        return Response.json(
          { error: `User created but role metadata failed: ${metaErr.message}` },
          { status: 500, headers: corsHeaders }
        );
      }

      const { error: profileErr } = await admin.from("profiles").upsert(
        [
          {
            id: invited.user.id,
            email,
            full_name: fullName,
            role,
            district,
            active: true,
          },
        ],
        { onConflict: "id" }
      );
      if (profileErr) {
        return Response.json(
          { error: `Profile sync failed: ${profileErr.message}` },
          { status: 500, headers: corsHeaders }
        );
      }

      const { error: auditErr } = await admin.from("audit_logs").insert([
        {
          actor_user_id: caller.id,
          actor_email: caller.email ?? "state_admin",
          module: "Users",
          action: `Invited ${email} as ${role}${district ? ` (${district})` : ""}`,
          target_id: invited.user.id,
        },
      ]);
      if (auditErr) {
        return Response.json(
          { error: `Invite succeeded but audit log failed: ${auditErr.message}` },
          { status: 500, headers: corsHeaders }
        );
      }

      return Response.json({ ok: true, user_id: invited.user.id }, { headers: corsHeaders });
    }

    if (action === "update_role") {
      const userId = String(body?.user_id ?? "").trim();
      const role = VALID_ROLES.has(String(body?.role)) ? String(body.role) : "district_officer";
      const district = role === "state_admin" ? null : String(body?.district ?? "").trim() || null;
      if (!userId) {
        return Response.json({ error: "user_id is required." }, { status: 400, headers: corsHeaders });
      }

      const { error: updErr } = await admin.auth.admin.updateUserById(userId, {
        app_metadata: { role, district },
      });
      if (updErr) {
        return Response.json({ error: updErr.message }, { status: 400, headers: corsHeaders });
      }

      await admin.from("profiles").update({ role, district }).eq("id", userId);
      await admin.from("audit_logs").insert([
        {
          actor_user_id: caller.id,
          actor_email: caller.email ?? "state_admin",
          module: "Users",
          action: `Updated role to ${role}${district ? ` (${district})` : ""}`,
          target_id: userId,
        },
      ]);

      return Response.json({ ok: true }, { headers: corsHeaders });
    }

    if (action === "toggle_active") {
      const userId = String(body?.user_id ?? "").trim();
      const active = Boolean(body?.active);
      if (!userId || userId === caller.id) {
        return Response.json(
          { error: "Cannot deactivate missing or own state_admin account." },
          { status: 400, headers: corsHeaders }
        );
      }

      const { error: banErr } = await admin.auth.admin.updateUserById(userId, {
        ban_duration: active ? "none" : "876000h",
      });
      if (banErr) {
        return Response.json({ error: banErr.message }, { status: 400, headers: corsHeaders });
      }

      await admin.from("profiles").update({ active }).eq("id", userId);
      await admin.from("audit_logs").insert([
        {
          actor_user_id: caller.id,
          actor_email: caller.email ?? "state_admin",
          module: "Users",
          action: `${active ? "Reactivated" : "Deactivated"} staff account`,
          target_id: userId,
        },
      ]);

      return Response.json({ ok: true }, { headers: corsHeaders });
    }

    return Response.json({ error: "Unsupported action." }, { status: 400, headers: corsHeaders });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Internal Edge Function error" },
      { status: 500, headers: corsHeaders }
    );
  }
});

"use client";

import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Settings,
  Database,
  Users,
  Download,
  RefreshCw,
  Shield,
  Plus,
  Check,
  AlertTriangle,
  ChevronRight,
  Activity,
  Send,
  UserPlus,
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import { checkHealth } from "@/lib/ml-api";
import { enqueueOfflineCapture } from "@/lib/offline-queue";
import { escapeCsvCell, KARNATAKA_DISTRICTS } from "@/lib/constants";
import {
  fetchAuditLogs,
  fetchOverviewMetrics,
  fetchProfiles,
  fetchSystemSettings,
  invokeAdminUsers,
  logAudit,
  registerChildRecord,
  syncOfflineCaptures,
  triggerHighRiskAlert,
  updateSystemSettings,
  type StaffRole,
} from "@/lib/supabase-data";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";

type Tab = "overview" | "sync" | "export" | "users" | "audit" | "add_child" | "system";

const TABS = [
  { id: "overview", icon: Activity, label: "Overview", color: "#14b8a6" },
  { id: "sync", icon: RefreshCw, label: "Data Audit & Sync", color: "#60a5fa" },
  { id: "export", icon: Download, label: "Real Export", color: "#34d399" },
  { id: "users", icon: Users, label: "RBAC Profiles", color: "#c084fc" },
  { id: "audit", icon: Shield, label: "Audit Log", color: "#f59e0b" },
  { id: "add_child", icon: Plus, label: "Add Child (ML)", color: "#f87171" },
  { id: "system", icon: Settings, label: "System Settings", color: "#94a3b8" },
] as const;

function Badge({
  color,
  bg,
  children,
}: {
  color: string;
  bg: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className="text-[11px] px-2 py-0.5 rounded-full font-medium"
      style={{ color, background: bg }}
    >
      {children}
    </span>
  );
}

function OverviewTab() {
  const [dbState, setDbState] = useState<{ ok: boolean; status: string; detail: string }>({
    ok: false,
    status: "Checking...",
    detail: "Probing Supabase PostgreSQL",
  });

  const { data: mlProbe, isFetching: mlProbing } = useQuery({
    queryKey: ["admin-ml-health"],
    queryFn: async () => {
      const t0 = performance.now();
      const h = await checkHealth();
      return { ...h, ms: Math.round(performance.now() - t0) };
    },
    retry: 3,
    retryDelay: 5000,
    refetchInterval: (query) =>
      query.state.data?.status === "ok" ? 60 * 1000 : 12 * 1000,
  });

  const apiState =
    mlProbe?.status === "ok"
      ? {
          ok: true,
          status: mlProbe.models_loaded === false ? "Warming Models" : "Online",
          detail: `${mlProbe.framework === "fastapi" ? "FastAPI" : "ML"} · ${mlProbe.models?.length ?? 6} components · ${mlProbe.ms} ms`,
        }
      : {
          ok: false,
          status: mlProbing ? "Waking..." : "Sleeping / Offline",
          detail: "Render free tier waking up (~20–45s on first cold start)",
        };

  useEffect(() => {
    async function probeDb() {
      try {
        const supabase = createClient();
        const { count, error } = await supabase
          .from("child_records")
          .select("*", { count: "exact", head: true });
        if (error) throw error;
        setDbState({
          ok: true,
          status: "Connected",
          detail: `Supabase PostgreSQL · ${(count ?? 0).toLocaleString()} records`,
        });
      } catch {
        setDbState({
          ok: false,
          status: "Offline / Error",
          detail: "Supabase PostgreSQL unreachable",
        });
      }
    }
    probeDb();
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-white">System Overview</h2>
        <p className="text-xs text-slate-400">Live probe status of connected infrastructure</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[
          { label: "Database", status: dbState.status, ok: dbState.ok, detail: dbState.detail },
          {
            label: "Clinical ML Models",
            status: apiState.ok ? "8 Calibrated Models" : apiState.status,
            ok: apiState.ok,
            detail: apiState.ok
              ? "WHO LMS + XGBoost + LightGBM + RF + TreeSHAP"
              : "Waiting for ML service health check",
          },
          { label: "API Backend", status: apiState.status, ok: apiState.ok, detail: apiState.detail },
          {
            label: "Frontend",
            status: "Deployed",
            ok: true,
            detail: "Next.js 14 + TanStack Query on Vercel",
          },
        ].map(({ label, status, ok, detail }) => (
          <div key={label} className="surface-card p-4 flex items-center gap-3.5">
            <div
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{
                background: ok ? "#34d399" : "#f87171",
                boxShadow: ok ? "0 0 8px #34d39988" : "0 0 8px #f8717188",
              }}
            />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-white">{label}</div>
              <div className="text-xs text-slate-400 truncate">{detail}</div>
            </div>
            <Badge
              color={ok ? "#34d399" : "#f87171"}
              bg={ok ? "rgba(52,211,153,0.1)" : "rgba(248,113,113,0.1)"}
            >
              {status}
            </Badge>
          </div>
        ))}
      </div>
    </div>
  );
}

function SyncTab() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<"idle" | "syncing" | "done" | "error">("idle");
  const [report, setReport] = useState<{
    total: number;
    rpcMode: string;
    high: number;
    offlineSynced: number;
    offlineFailed: number;
    timestamp: string;
  } | null>(null);

  async function runIntegrityAudit() {
    setStatus("syncing");
    try {
      const queueRes = await syncOfflineCaptures();
      const ov = await fetchOverviewMetrics("All", "All");
      const now = new Date().toISOString();
      await updateSystemSettings({ last_sync_at: now }).catch(() => {});
      await logAudit(
        "Sync",
        `Verified ${ov.summary.total} child_records (${ov.source}); offline queue synced ${queueRes.synced}, failed ${queueRes.failed}`,
        "child_records"
      );
      await queryClient.invalidateQueries();
      setReport({
        total: ov.summary.total,
        rpcMode: ov.source === "rpc" ? "PostgreSQL RPC Active" : "Paginated Query Fallback",
        high: ov.summary.high,
        offlineSynced: queueRes.synced,
        offlineFailed: queueRes.failed,
        timestamp: new Date().toLocaleString("en-IN"),
      });
      setStatus("done");
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-white">Live Data Verification &amp; Cache Refresh</h2>
        <p className="text-xs text-slate-400">
          Revalidates Supabase PostgreSQL RPCs, refreshes React Query cache, and records an audit entry.
        </p>
      </div>
      <div className="surface-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-white">PostgreSQL Analytical Engine</div>
          <div className="text-xs text-slate-400 mt-0.5">
            Requires <code className="text-teal-300">20261231000000_startup_rpcs_and_ops.sql</code> in Supabase for RPC acceleration
          </div>
        </div>
        <button
          type="button"
          onClick={runIntegrityAudit}
          disabled={status === "syncing"}
          className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${status === "syncing" ? "animate-spin" : ""}`} />
          {status === "syncing" ? "Verifying..." : "Run Integrity Audit"}
        </button>
      </div>

      {status === "done" && report && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 text-xs text-emerald-200 space-y-1">
          <div className="font-semibold flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400" /> Audit Complete ({report.rpcMode})
          </div>
          <div className="text-slate-300 tabular-nums">
            Records verified: <strong>{report.total.toLocaleString()}</strong> · High Risk:{" "}
            <strong>{report.high}</strong> · Offline synced: <strong>{report.offlineSynced}</strong>
            {report.offlineFailed > 0 ? ` (${report.offlineFailed} failed)` : ""} · Checked at{" "}
            {report.timestamp}
          </div>
        </div>
      )}
    </div>
  );
}

function ExportTab() {
  const { districts } = useDashboardContext();
  const distOptions = districts.length > 0 ? districts : [...KARNATAKA_DISTRICTS];
  const [exporting, setExporting] = useState(false);
  const [format, setFormat] = useState<"csv" | "json">("csv");
  const [district, setDistrict] = useState("All");
  const [risk, setRisk] = useState("All");
  const [exportedCount, setExportedCount] = useState<number | null>(null);

  async function doRealExport() {
    setExporting(true);
    setExportedCount(null);
    try {
      const supabase = createClient();
      let allRows: any[] = [];
      let from = 0;
      const batchSize = 1000;
      while (true) {
        let query = supabase
          .from("child_records")
          .select("*")
          .order("child_id", { ascending: true })
          .range(from, from + batchSize - 1);
        if (district !== "All") query = query.eq("district", district);
        if (risk !== "All") query = query.ilike("risk_label", `%${risk}%`);

        const { data, error } = await query;
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows = allRows.concat(data);
        if (data.length < batchSize) break;
        from += batchSize;
      }

      const fileBase = `cnit_live_${district.replace(/\s+/g, "_")}_${new Date().toISOString().slice(0, 10)}`;
      let blob: Blob;
      if (format === "json") {
        blob = new Blob([JSON.stringify(allRows, null, 2)], { type: "application/json" });
      } else {
        const headers = allRows.length > 0 ? Object.keys(allRows[0]) : [];
        const lines = [
          headers.join(","),
          ...allRows.map((row) =>
            headers.map((h) => escapeCsvCell(row[h])).join(",")
          ),
        ];
        blob = new Blob([lines.join("\n")], { type: "text/csv" });
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileBase}.${format}`;
      a.click();
      URL.revokeObjectURL(url);

      setExportedCount(allRows.length);
      await logAudit("Export", `Exported ${allRows.length} live child_records (.${format})`, district);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-white">Export Live Supabase Dataset</h2>
        <p className="text-xs text-slate-400">
          Downloads real filtered rows directly from Supabase PostgreSQL as CSV or JSON.
        </p>
      </div>
      <div className="surface-card p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] text-slate-400 font-medium mb-1">FORMAT</label>
            <div className="flex gap-2">
              {(["csv", "json"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold border ${
                    format === f
                      ? "bg-teal-500/15 border-teal-500 text-teal-300"
                      : "bg-slate-900 border-slate-800 text-slate-400"
                  }`}
                >
                  .{f.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="export-district" className="block text-[11px] text-slate-400 font-medium mb-1">
              DISTRICT
            </label>
            <select
              id="export-district"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            >
              <option value="All">All Districts</option>
              {distOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="export-risk" className="block text-[11px] text-slate-400 font-medium mb-1">
              RISK LEVEL
            </label>
            <select
              id="export-risk"
              value={risk}
              onChange={(e) => setRisk(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            >
              <option value="All">All Risks</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <div className="text-xs text-slate-400 tabular-nums">
            {exportedCount !== null
              ? `Downloaded ${exportedCount.toLocaleString()} live rows.`
              : "Streams all matching batches from Supabase"}
          </div>
          <button
            type="button"
            onClick={doRealExport}
            disabled={exporting}
            className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            {exporting ? "Streaming from Supabase..." : `Export Live .${format.toUpperCase()}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function UsersTab() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-profiles"],
    queryFn: fetchProfiles,
    retry: 0,
  });
  const [currentUser, setCurrentUser] = useState<{
    id?: string;
    email?: string;
    role?: string;
  } | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<StaffRole>("district_officer");
  const [inviteDistrict, setInviteDistrict] = useState<string>(KARNATAKA_DISTRICTS[0]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: res }) => {
      if (res.user) {
        setCurrentUser({
          id: res.user.id,
          email: res.user.email,
          role: String(res.user.app_metadata?.role || "district_officer"),
        });
      }
    });
  }, []);

  const isAdmin = currentUser?.role === "state_admin";
  const profiles = data?.data ?? [];

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setActionMsg(null);
    setBusyId("invite");
    const res = await invokeAdminUsers({
      action: "invite",
      email: inviteEmail.trim(),
      full_name: inviteName.trim() || "Portal Staff",
      role: inviteRole,
      district: inviteRole === "state_admin" ? null : inviteDistrict,
    });
    setBusyId(null);
    if (!res.ok) {
      setActionMsg({
        ok: false,
        text: `${res.error || "Invite failed."} (Deploy via: npx supabase functions deploy admin-users)`,
      });
      return;
    }
    setActionMsg({ ok: true, text: `Invited ${inviteEmail.trim()} as ${inviteRole}.` });
    setInviteEmail("");
    setInviteName("");
    await queryClient.invalidateQueries({ queryKey: ["admin-profiles"] });
    await queryClient.invalidateQueries({ queryKey: ["audit-logs"] });
  }

  async function handleRoleChange(userId: string, role: StaffRole, district: string | null) {
    setActionMsg(null);
    setBusyId(userId);
    const res = await invokeAdminUsers({
      action: "update_role",
      user_id: userId,
      role,
      district: role === "state_admin" ? null : district || KARNATAKA_DISTRICTS[0],
    });
    setBusyId(null);
    if (!res.ok) {
      setActionMsg({
        ok: false,
        text: `${res.error || "Role update failed."} (Ensure admin-users Edge Function is deployed.)`,
      });
      return;
    }
    setActionMsg({ ok: true, text: "Updated staff role & district claims." });
    await queryClient.invalidateQueries({ queryKey: ["admin-profiles"] });
    await queryClient.invalidateQueries({ queryKey: ["audit-logs"] });
  }

  async function handleToggleActive(userId: string, nextActive: boolean) {
    setActionMsg(null);
    setBusyId(userId);
    const res = await invokeAdminUsers({
      action: "toggle_active",
      user_id: userId,
      active: nextActive,
    });
    setBusyId(null);
    if (!res.ok) {
      setActionMsg({ ok: false, text: res.error || "Status update failed." });
      return;
    }
    setActionMsg({
      ok: true,
      text: nextActive ? "Reactivated staff account." : "Deactivated staff account.",
    });
    await queryClient.invalidateQueries({ queryKey: ["admin-profiles"] });
    await queryClient.invalidateQueries({ queryKey: ["audit-logs"] });
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-white">Staff Profiles &amp; District RBAC</h2>
        <p className="text-xs text-slate-400">
          Backed by <code className="text-teal-300">public.profiles</code>, JWT{" "}
          <code className="text-teal-300">app_metadata</code> district RLS, and the{" "}
          <code className="text-teal-300">admin-users</code> Edge Function (keeping{" "}
          <code className="text-slate-300">service_role</code> strictly server-side).
        </p>
      </div>

      {currentUser && (
        <div className="surface-card p-4 flex items-center justify-between text-xs">
          <div>
            <div className="font-semibold text-white">Current Session Identity</div>
            <div className="text-slate-400">{currentUser.email}</div>
          </div>
          <Badge color="#14b8a6" bg="rgba(20,184,166,0.12)">
            {currentUser.role}
          </Badge>
        </div>
      )}

      {actionMsg && (
        <div
          className={`rounded-xl border p-3 text-xs ${
            actionMsg.ok
              ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-200"
              : "border-amber-500/25 bg-amber-500/10 text-amber-200"
          }`}
        >
          {actionMsg.text}
        </div>
      )}

      {Boolean(error || data?.error) && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-xs text-amber-200">
          Apply <code className="font-mono">supabase/migrations/20261231000000_startup_rpcs_and_ops.sql</code> in Supabase SQL Editor to enable the <code className="font-mono">profiles</code> table.
        </div>
      )}

      {/* Invite Staff Panel (state_admin only) */}
      <form onSubmit={handleInvite} className="surface-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <UserPlus className="w-4 h-4 text-teal-400" /> Invite Staff Officer via Edge Function
          </div>
          {!isAdmin && (
            <span className="text-[11px] text-slate-400">
              Requires <code className="text-teal-300">state_admin</code> role
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label htmlFor="invite-name" className="block text-[11px] text-slate-400 mb-1">
              Full Name
            </label>
            <input
              id="invite-name"
              type="text"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Officer name"
              disabled={!isAdmin || busyId === "invite"}
              className="input-field w-full rounded-lg px-3 py-2 text-xs disabled:opacity-50"
            />
          </div>
          <div>
            <label htmlFor="invite-email" className="block text-[11px] text-slate-400 mb-1">
              Work Email
            </label>
            <input
              id="invite-email"
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="officer@wcd.karnataka.gov.in"
              disabled={!isAdmin || busyId === "invite"}
              className="input-field w-full rounded-lg px-3 py-2 text-xs disabled:opacity-50"
            />
          </div>
          <div>
            <label htmlFor="invite-role" className="block text-[11px] text-slate-400 mb-1">
              Role
            </label>
            <select
              id="invite-role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as StaffRole)}
              disabled={!isAdmin || busyId === "invite"}
              className="input-field w-full rounded-lg px-3 py-2 text-xs disabled:opacity-50"
            >
              <option value="district_officer">district_officer</option>
              <option value="analyst">analyst</option>
              <option value="viewer">viewer</option>
              <option value="state_admin">state_admin</option>
            </select>
          </div>
          <div>
            <label htmlFor="invite-district" className="block text-[11px] text-slate-400 mb-1">
              District Scope
            </label>
            <select
              id="invite-district"
              value={inviteRole === "state_admin" ? "" : inviteDistrict}
              onChange={(e) => setInviteDistrict(e.target.value)}
              disabled={!isAdmin || inviteRole === "state_admin" || busyId === "invite"}
              className="input-field w-full rounded-lg px-3 py-2 text-xs disabled:opacity-50"
            >
              {inviteRole === "state_admin" && <option value="">Statewide</option>}
              {KARNATAKA_DISTRICTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!isAdmin || busyId === "invite"}
            className="btn-primary px-4 py-2 rounded-lg text-xs disabled:opacity-50"
          >
            {busyId === "invite" ? "Inviting..." : "Send Staff Invite"}
          </button>
        </div>
      </form>

      <div className="surface-card overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-500">
            <tr>
              <th className="py-2.5 px-4">Staff Member</th>
              <th className="py-2.5 px-4">Role</th>
              <th className="py-2.5 px-4">District</th>
              <th className="py-2.5 px-4">Status</th>
              <th className="py-2.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-500">
                  Loading profiles...
                </td>
              </tr>
            ) : profiles.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-500">
                  No staff rows found in <code className="font-mono">public.profiles</code> yet.
                </td>
              </tr>
            ) : (
              profiles.map((u: any) => {
                const isSelf = u.id === currentUser?.id;
                const rowBusy = busyId === u.id;
                return (
                  <tr key={u.id} className="border-b border-slate-800/40">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-white">{u.full_name}</div>
                      <div className="text-[11px] text-slate-400">{u.email}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      {isAdmin && !isSelf ? (
                        <select
                          aria-label={`Role for ${u.email || u.full_name || u.id}`}
                          value={u.role}
                          disabled={rowBusy}
                          onChange={(e) =>
                            handleRoleChange(u.id, e.target.value as StaffRole, u.district)
                          }
                          className="input-field rounded-md px-2 py-1 text-xs"
                        >
                          <option value="state_admin">state_admin</option>
                          <option value="district_officer">district_officer</option>
                          <option value="analyst">analyst</option>
                          <option value="viewer">viewer</option>
                        </select>
                      ) : (
                        <span className="text-slate-300">{u.role}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      {isAdmin && !isSelf && u.role !== "state_admin" ? (
                        <select
                          aria-label={`District for ${u.email || u.full_name || u.id}`}
                          value={u.district || KARNATAKA_DISTRICTS[0]}
                          disabled={rowBusy}
                          onChange={(e) => handleRoleChange(u.id, u.role, e.target.value)}
                          className="input-field rounded-md px-2 py-1 text-xs"
                        >
                          {KARNATAKA_DISTRICTS.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-slate-300">{u.district || "Statewide"}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <Badge
                        color={u.active ? "#34d399" : "#f87171"}
                        bg={u.active ? "rgba(52,211,153,0.1)" : "rgba(248,113,113,0.1)"}
                      >
                        {u.active ? "Active" : "Inactive"}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {isAdmin && !isSelf ? (
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() => handleToggleActive(u.id, !u.active)}
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-medium disabled:opacity-50 ${
                            u.active
                              ? "border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                          }`}
                        >
                          {rowBusy ? "..." : u.active ? "Deactivate" : "Reactivate"}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          {isSelf ? "Current session" : "View only"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AuditTab() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["audit-logs"],
    queryFn: () => fetchAuditLogs(50),
    retry: 0,
  });

  const logs = data?.data ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-white">Live Audit Log</h2>
        <p className="text-xs text-slate-400">
          Persistent trail of exports, enrollments, child additions, and settings updates in Supabase.
        </p>
      </div>

      {Boolean(error || data?.error) && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-xs text-amber-200">
          Apply <code className="font-mono">20261231000000_startup_rpcs_and_ops.sql</code> in Supabase SQL Editor to activate <code className="font-mono">audit_logs</code>.
        </div>
      )}

      <div className="surface-card overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-500">
            <tr>
              <th className="py-2.5 px-4">Timestamp</th>
              <th className="py-2.5 px-4">Actor</th>
              <th className="py-2.5 px-4">Module</th>
              <th className="py-2.5 px-4">Action</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-slate-500">
                  Loading audit logs...
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-slate-500">
                  No persisted audit events yet.
                </td>
              </tr>
            ) : (
              logs.map((l: any) => (
                <tr key={l.id} className="border-b border-slate-800/40">
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                    {new Date(l.created_at).toLocaleString("en-IN")}
                  </td>
                  <td className="py-2.5 px-4 text-slate-300">{l.actor_email}</td>
                  <td className="py-2.5 px-4 text-teal-300 font-medium">{l.module}</td>
                  <td className="py-2.5 px-4 text-white">{l.action}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AddChildTab() {
  const { districts, district: globalDistrict } = useDashboardContext();
  const distOptions = districts.length > 0 ? districts : [...KARNATAKA_DISTRICTS];
  const queryClient = useQueryClient();
  const { data: settingsRes } = useQuery({
    queryKey: ["system-settings"],
    queryFn: fetchSystemSettings,
    retry: 0,
  });

  const [ageMonths, setAgeMonths] = useState("24");
  const [gender, setGender] = useState("Female");
  const [district, setDistrict] = useState(
    globalDistrict && globalDistrict !== "All" ? globalDistrict : "Kalaburagi"
  );
  const [weightKg, setWeightKg] = useState("9.2");
  const [heightCm, setHeightCm] = useState("78.5");
  const [muacCm, setMuacCm] = useState("");
  const [hemoglobin, setHemoglobin] = useState("");
  const [income, setIncome] = useState("Low");
  const [motherEdu, setMotherEdu] = useState("Primary");
  const [hhSize, setHhSize] = useState("4");
  const [vacc, setVacc] = useState("Partial");
  const [bf, setBf] = useState("Yes");
  const [poshan, setPoshan] = useState("Yes");
  const [vitA, setVitA] = useState("No");
  const [iron, setIron] = useState("No");
  const [protein, setProtein] = useState("No");
  const [zinc, setZinc] = useState("No");
  const [uw, setUw] = useState("No");
  const [wasting, setWasting] = useState("No");
  const [stunting, setStunting] = useState("No");

  const [lastSaved, setLastSaved] = useState<{
    id: string;
    risk: string;
    alertNote?: string;
  } | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [errMsg, setErrMsg] = useState("");

  async function save() {
    const age = parseInt(ageMonths, 10);
    const wt = parseFloat(weightKg);
    const ht = parseFloat(heightCm);
    const hh = parseInt(hhSize, 10);
    if (Number.isNaN(hh) || hh < 1 || hh > 20) {
      setErrMsg("Household size must be between 1 and 20.");
      return;
    }
    const muac = muacCm.trim() ? parseFloat(muacCm) : null;
    const hb = hemoglobin.trim() ? parseFloat(hemoglobin) : null;

    if (Number.isNaN(age) || age < 0 || age > 60) {
      setErrMsg("Age must be between 0 and 60 months.");
      return;
    }
    if (Number.isNaN(wt) || wt < 1.5 || wt > 40) {
      setErrMsg("Weight must be between 1.5 and 40.0 kg.");
      return;
    }
    if (Number.isNaN(ht) || ht < 40 || ht > 150) {
      setErrMsg("Height must be between 40 and 150 cm.");
      return;
    }
    if (muac !== null && (Number.isNaN(muac) || muac < 6 || muac > 26)) {
      setErrMsg("MUAC must be between 6.0 and 26.0 cm.");
      return;
    }
    if (hb !== null && (Number.isNaN(hb) || hb < 2 || hb > 20)) {
      setErrMsg("Hemoglobin must be between 2.0 and 20.0 g/dL.");
      return;
    }

    const capturePayload = {
      age_months: age,
      gender,
      district,
      weight_kg: wt,
      height_cm: ht,
      muac_cm: muac,
      hemoglobin_g_dl: hb,
      lab_confirmed: hb !== null,
      family_income: income,
      mother_education: motherEdu,
      household_size: hh,
      vaccination_status: vacc,
      breastfeeding: bf,
      poshan_abhiyaan: poshan === "Yes" ? 1 : 0,
      vitamin_a_deficiency: vitA === "Yes" ? 1 : 0,
      iron_deficiency: iron === "Yes" ? 1 : 0,
      protein_deficiency: protein === "Yes" ? 1 : 0,
      zinc_deficiency: zinc === "Yes" ? 1 : 0,
      underweight: uw === "Yes" ? 1 : 0,
      wasting: wasting === "Yes" ? 1 : 0,
      stunting: stunting === "Yes" ? 1 : 0,
      high_risk_threshold: settingsRes?.data?.high_risk_threshold
        ? Number(settingsRes.data.high_risk_threshold)
        : undefined,
      medium_risk_threshold: settingsRes?.data?.medium_risk_threshold
        ? Number(settingsRes.data.medium_risk_threshold)
        : undefined,
      alert_email: settingsRes?.data?.alert_email,
    };

    setErrMsg("");
    setStatus("saving");
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      try {
        const offlineChildId = `KA${Math.floor(10000 + Math.random() * 89999)}`;
        const queueId = await enqueueOfflineCapture({
          kind: "add_child",
          payload: { ...capturePayload, child_id: offlineChildId },
        });
        setLastSaved({
          id: `${offlineChildId} (${queueId})`,
          risk: "Queued Offline",
          alertNote: " · Saved in IndexedDB (auto-syncs when 4G returns)",
        });
        setStatus("done");
      } catch (queueErr) {
        setErrMsg(
          queueErr instanceof Error
            ? queueErr.message
            : "Could not save offline capture to browser storage."
        );
        setStatus("idle");
      }
      return;
    }

    try {
      const saved = await registerChildRecord(capturePayload);
      await queryClient.invalidateQueries();
      setLastSaved({
        id: saved.child_id,
        risk: saved.risk_label,
        alertNote: saved.alertNote,
      });
      setStatus("done");
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (msg.toLowerCase().includes("fetch") || msg.toLowerCase().includes("network")) {
        const queueId = await enqueueOfflineCapture({
          kind: "add_child",
          payload: capturePayload,
        });
        setLastSaved({
          id: queueId,
          risk: "Queued Offline",
          alertNote: " · Network interrupted; queued in IndexedDB for auto-sync",
        });
        setStatus("done");
      } else {
        setErrMsg(msg || "Insert failed.");
        setStatus("error");
      }
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-white">Register Child Record (WHO LMS + ML Auto-Scored)</h2>
        <p className="text-xs text-slate-400">
          Validates clinical bounds, computes WHO Z-scores &amp; Risk via FastAPI, then saves to Supabase.
        </p>
      </div>

      {status === "done" && lastSaved && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-200 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>
            Saved <strong>{lastSaved.id}</strong> classified as <strong>{lastSaved.risk}</strong>
            {lastSaved.alertNote}!
          </span>
        </div>
      )}

      {errMsg && (
        <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400" />
          {errMsg}
        </div>
      )}

      <div className="surface-card p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="add-age" className="block text-[11px] text-slate-400 mb-1">
              Age (0–60 months) *
            </label>
            <input
              id="add-age"
              type="number"
              value={ageMonths}
              onChange={(e) => setAgeMonths(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="add-weight" className="block text-[11px] text-slate-400 mb-1">
              Weight (1.5–40 kg) *
            </label>
            <input
              id="add-weight"
              type="number"
              step="0.1"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="add-height" className="block text-[11px] text-slate-400 mb-1">
              Height (40–150 cm) *
            </label>
            <input
              id="add-height"
              type="number"
              step="0.1"
              value={heightCm}
              onChange={(e) => setHeightCm(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="add-muac" className="block text-[11px] text-slate-400 mb-1">
              MUAC (cm · SAM &lt;11.5)
            </label>
            <input
              id="add-muac"
              type="number"
              step="0.1"
              min={6}
              max={26}
              placeholder="Optional e.g. 12.2"
              value={muacCm}
              onChange={(e) => setMuacCm(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="add-hb" className="block text-[11px] text-slate-400 mb-1">
              Hemoglobin (g/dL · Lab)
            </label>
            <input
              id="add-hb"
              type="number"
              step="0.1"
              min={2}
              max={20}
              placeholder="Optional e.g. 10.6"
              value={hemoglobin}
              onChange={(e) => setHemoglobin(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="add-gender" className="block text-[11px] text-slate-400 mb-1">
              Sex
            </label>
            <select
              id="add-gender"
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            >
              <option>Female</option>
              <option>Male</option>
            </select>
          </div>
          <div>
            <label htmlFor="add-district" className="block text-[11px] text-slate-400 mb-1">
              District
            </label>
            <select
              id="add-district"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            >
              {distOptions.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="add-income" className="block text-[11px] text-slate-400 mb-1">
              Family Income
            </label>
            <select
              id="add-income"
              value={income}
              onChange={(e) => setIncome(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            >
              <option>Below Poverty</option>
              <option>Low</option>
              <option>Middle</option>
              <option>High</option>
            </select>
          </div>
          <div>
            <label htmlFor="add-edu" className="block text-[11px] text-slate-400 mb-1">
              Mother Education
            </label>
            <select
              id="add-edu"
              value={motherEdu}
              onChange={(e) => setMotherEdu(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            >
              <option>No Education</option>
              <option>Primary</option>
              <option>Secondary</option>
              <option>Graduate</option>
            </select>
          </div>
          <div>
            <label htmlFor="add-vacc" className="block text-[11px] text-slate-400 mb-1">
              Vaccination
            </label>
            <select
              id="add-vacc"
              value={vacc}
              onChange={(e) => setVacc(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            >
              <option>Complete</option>
              <option>Partial</option>
              <option>None</option>
            </select>
          </div>
          <div>
            <label htmlFor="add-poshan" className="block text-[11px] text-slate-400 mb-1">
              POSHAN Enrolled
            </label>
            <select
              id="add-poshan"
              value={poshan}
              onChange={(e) => setPoshan(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            >
              <option>Yes</option>
              <option>No</option>
            </select>
          </div>
          <div>
            <label htmlFor="add-bf" className="block text-[11px] text-slate-400 mb-1">
              Breastfeeding
            </label>
            <select
              id="add-bf"
              value={bf}
              onChange={(e) => setBf(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            >
              <option>Yes</option>
              <option>No</option>
            </select>
          </div>
          <div>
            <label htmlFor="add-hh" className="block text-[11px] text-slate-400 mb-1">
              Household Size
            </label>
            <input
              id="add-hh"
              type="number"
              min={1}
              max={20}
              value={hhSize}
              onChange={(e) => setHhSize(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          {([
            ["Iron Def.", iron, setIron],
            ["Vitamin A Def.", vitA, setVitA],
            ["Protein Def.", protein, setProtein],
            ["Zinc Def.", zinc, setZinc],
            ["Underweight", uw, setUw],
            ["Wasting", wasting, setWasting],
            ["Stunting", stunting, setStunting],
          ] as [string, string, (v: string) => void][]).map(([label, val, setter]) => {
            const fieldId = `add-flag-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
            return (
              <div key={label}>
                <label htmlFor={fieldId} className="block text-[11px] text-slate-400 mb-1">
                  {label}
                </label>
                <select
                  id={fieldId}
                  value={val}
                  onChange={(e) => setter(e.target.value)}
                  className="input-field w-full rounded-lg px-3 py-1.5 text-xs"
                >
                  <option>No</option>
                  <option>Yes</option>
                </select>
              </div>
            );
          })}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={save}
            disabled={status === "saving"}
            className="btn-primary px-6 py-2.5 rounded-xl text-xs disabled:opacity-60"
          >
            {status === "saving" ? "Scoring & Saving..." : "Score via ML & Save Child"}
          </button>
        </div>
      </div>
    </div>
  );
}

function SystemTab() {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ["system-settings"],
    queryFn: fetchSystemSettings,
    retry: 0,
  });

  const [highRisk, setHighRisk] = useState(0.7);
  const [medRisk, setMedRisk] = useState(0.4);
  const [alertEmail, setAlertEmail] = useState("admin@wcd.karnataka.gov.in");
  const [syncInterval, setSyncInterval] = useState(24);
  const [msg, setMsg] = useState("");
  const [testLoading, setTestLoading] = useState(false);

  useEffect(() => {
    if (data?.data) {
      setHighRisk(Number(data.data.high_risk_threshold ?? 0.7));
      setMedRisk(Number(data.data.medium_risk_threshold ?? 0.4));
      setAlertEmail(data.data.alert_email || "admin@wcd.karnataka.gov.in");
      setSyncInterval(Number(data.data.sync_interval_hours ?? 24));
    }
  }, [data]);

  async function saveSettings() {
    setMsg("");
    if (medRisk >= highRisk) {
      setMsg("Medium Risk Threshold must be strictly less than High Risk Threshold.");
      return;
    }
    if (!Number.isFinite(syncInterval) || syncInterval < 1 || syncInterval > 168) {
      setMsg("Sync interval must be between 1 and 168 hours.");
      return;
    }
    const { error } = await updateSystemSettings({
      high_risk_threshold: highRisk,
      medium_risk_threshold: medRisk,
      alert_email: alertEmail,
      sync_interval_hours: syncInterval,
    });
    if (error) {
      setMsg("Apply 20261231 SQL migration + ensure state_admin role to persist settings.");
    } else {
      await queryClient.invalidateQueries({ queryKey: ["system-settings"] });
      setMsg("Settings saved to Supabase system_settings (live across Risk Assessment & Add Child).");
    }
  }

  async function sendTestAlert() {
    setMsg("");
    setTestLoading(true);
    const res = await triggerHighRiskAlert({ test: true, alert_email: alertEmail });
    setTestLoading(false);
    if (!res.ok) {
      setMsg(
        `${res.error || "Test alert failed."} (Deploy via: npx supabase functions deploy high-risk-alert)`
      );
      return;
    }
    setMsg(
      `Test alert processed for ${res.target_email ?? alertEmail} (delivery: ${res.delivery ?? "audit_logged_only"}).`
    );
    await queryClient.invalidateQueries({ queryKey: ["audit-logs"] });
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-white">System Settings</h2>
        <p className="text-xs text-slate-400">
          Persisted in <code className="text-teal-300">public.system_settings</code> (state_admin write-protected).
        </p>
      </div>

      {msg && (
        <div className="rounded-xl border border-teal-500/25 bg-teal-500/10 p-3 text-xs text-teal-200">
          {msg}
        </div>
      )}

      <div className="surface-card p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="sys-high-risk" className="block text-xs text-slate-300 mb-1 tabular-nums">
              High Risk Threshold: <strong>{highRisk}</strong>
            </label>
            <input
              id="sys-high-risk"
              type="range"
              min={0.5}
              max={0.95}
              step={0.05}
              value={highRisk}
              onChange={(e) => setHighRisk(parseFloat(e.target.value))}
              className="w-full accent-teal-500"
            />
          </div>
          <div>
            <label htmlFor="sys-med-risk" className="block text-xs text-slate-300 mb-1 tabular-nums">
              Medium Risk Threshold: <strong>{medRisk}</strong>
            </label>
            <input
              id="sys-med-risk"
              type="range"
              min={0.2}
              max={0.6}
              step={0.05}
              value={medRisk}
              onChange={(e) => setMedRisk(parseFloat(e.target.value))}
              className="w-full accent-teal-500"
            />
          </div>
          <div>
            <label htmlFor="sys-alert-email" className="block text-xs text-slate-400 mb-1">
              Alert Email
            </label>
            <input
              id="sys-alert-email"
              type="email"
              value={alertEmail}
              onChange={(e) => setAlertEmail(e.target.value)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label htmlFor="sys-sync-interval" className="block text-xs text-slate-400 mb-1">
              Sync Interval (hours)
            </label>
            <input
              id="sys-sync-interval"
              type="number"
              value={syncInterval}
              onChange={(e) => setSyncInterval(parseInt(e.target.value, 10) || 24)}
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <a
            href="https://supabase.com/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300 font-semibold"
          >
            <Database className="w-4 h-4" /> Supabase Console <ChevronRight className="w-3.5 h-3.5" />
          </a>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={sendTestAlert}
              disabled={testLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 text-xs font-semibold disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {testLoading ? "Sending..." : "Send Test Alert"}
            </button>
            <button
              type="button"
              onClick={saveSettings}
              className="btn-primary px-5 py-2.5 rounded-xl text-xs"
            >
              Save Configuration
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AdminPage() {
  const [tab, setTab] = useState<Tab>("overview");

  return (
    <div className="p-4 md:p-6 space-y-5 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-white">Admin &amp; Operations Panel</h1>
        <p className="text-xs text-slate-400 mt-1">
          Live infrastructure diagnostics, data integrity audit, filtered exports, and clinical record entry
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map(({ id, icon: Icon, label, color }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                active
                  ? ""
                  : "bg-white dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
              style={
                active
                  ? {
                      background: `${color}18`,
                      borderColor: `${color}50`,
                      color,
                    }
                  : undefined
              }
            >
              <Icon size={14} />
              {label}
            </button>
          );
        })}
      </div>

      <div>
        {tab === "overview" && <OverviewTab />}
        {tab === "sync" && <SyncTab />}
        {tab === "export" && <ExportTab />}
        {tab === "users" && <UsersTab />}
        {tab === "audit" && <AuditTab />}
        {tab === "add_child" && <AddChildTab />}
        {tab === "system" && <SystemTab />}
      </div>
    </div>
  );
}

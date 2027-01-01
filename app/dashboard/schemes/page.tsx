"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Gift,
  TrendingUp,
  Users,
  AlertCircle,
  Search,
  ChevronDown,
  UserX,
  CheckCircle2,
  PlusCircle,
  Download,
} from "lucide-react";
import { escapeCsvCell, WELFARE_SCHEMES } from "@/lib/constants";
import {
  enrollChildInScheme,
  fetchChildRecords,
  fetchSchemeCoverage,
  logAudit,
} from "@/lib/supabase-data";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { DashboardSkeleton, ErrorBanner } from "@/components/dashboard/Skeletons";

const RISK_STYLE = (r: string) =>
  r?.toLowerCase().includes("high")
    ? "risk-high"
    : r?.toLowerCase().includes("med")
      ? "risk-medium"
      : "risk-low";

export default function SchemesPage() {
  const queryClient = useQueryClient();
  const { district, ageBand, districts, openChildDrawer } = useDashboardContext();

  const [activeScheme, setActiveScheme] = useState<"poshan_abhiyaan" | "icds_enrolled" | "mid_day_meal" | null>(
    "poshan_abhiyaan"
  );
  const [riskFilter, setRiskFilter] = useState("All");
  const [localDist, setLocalDist] = useState("UseGlobal");
  const [search, setSearch] = useState("");
  const [queuePage, setQueuePage] = useState(0);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const effectiveDistrict = localDist === "UseGlobal" ? district : localDist;
  const QUEUE_PAGE_SIZE = 50;

  const { data: coverage, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["schemes", effectiveDistrict],
    queryFn: () => fetchSchemeCoverage(effectiveDistrict),
  });

  const { data: queueRes, isLoading: queueLoading } = useQuery({
    queryKey: [
      "scheme-unenrolled",
      activeScheme,
      effectiveDistrict,
      riskFilter,
      ageBand,
      search,
      queuePage,
    ],
    queryFn: () =>
      fetchChildRecords({
        district: effectiveDistrict,
        risk_label: riskFilter,
        age_band: ageBand,
        min_age_months: activeScheme === "mid_day_meal" ? 36 : undefined,
        search,
        scheme_unenrolled: activeScheme ?? undefined,
        limit: QUEUE_PAGE_SIZE,
        offset: queuePage * QUEUE_PAGE_SIZE,
      }),
    enabled: Boolean(activeScheme),
  });

  if (isLoading) return <DashboardSkeleton />;
  if (isError || !coverage) {
    return (
      <ErrorBanner
        message={(error as Error)?.message || "Could not load welfare scheme coverage."}
        onRetry={() => refetch()}
      />
    );
  }

  const schemeStats = WELFARE_SCHEMES.map((s) => {
    const bucket = coverage[s.key];
    const enrolled = bucket?.enrolled ?? 0;
    const eligible = bucket?.eligible ?? 0;
    const unenrolled = Math.max(0, eligible - enrolled);
    const pct = eligible ? Math.round((enrolled / eligible) * 100) : 0;
    const badge =
      pct >= 70
        ? { text: "Strong", color: "#34d399", bg: "rgba(52,211,153,0.12)" }
        : pct >= 50
          ? { text: "Moderate", color: "#f59e0b", bg: "rgba(245,158,11,0.12)" }
          : { text: "Outreach Needed", color: "#f87171", bg: "rgba(248,113,113,0.12)" };
    return { ...s, enrolled, eligible, unenrolled, pct, badge };
  });

  const avgCoverage = schemeStats.length
    ? Math.round(schemeStats.reduce((sum, x) => sum + x.pct, 0) / schemeStats.length)
    : 0;

  const unenrolledList = queueRes?.data ?? [];
  const queueTotal = queueRes?.count ?? 0;

  async function handleQuickEnroll(child: any) {
    if (!activeScheme) return;
    setBusyId(child.child_id);
    setNotice("");
    try {
      await enrollChildInScheme(child.child_id, child.district, activeScheme, "Enrolled via Welfare Outreach Queue");
      setNotice(`Enrolled ${child.child_id} in ${activeScheme.replace(/_/g, " ")}.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["schemes"] }),
        queryClient.invalidateQueries({ queryKey: ["scheme-unenrolled"] }),
        queryClient.invalidateQueries({ queryKey: ["overview"] }),
      ]);
    } catch (e: any) {
      setNotice(e?.message || "Failed to update enrollment.");
    } finally {
      setBusyId(null);
    }
  }

  async function exportOutreachCSV() {
    if (!activeScheme || exportingCsv) return;
    setExportingCsv(true);
    try {
      const cols = [
        "child_id",
        "age_months",
        "gender",
        "district",
        "risk_label",
        "vaccination_status",
        "breastfeeding",
      ];
      const allRows: any[] = [];
      for (let off = 0; off < 5000; off += 500) {
        const res = await fetchChildRecords({
          district: effectiveDistrict,
          risk_label: riskFilter,
          age_band: ageBand,
          min_age_months: activeScheme === "mid_day_meal" ? 36 : undefined,
          search,
          scheme_unenrolled: activeScheme,
          limit: 500,
          offset: off,
        });
        if (!res.data.length) break;
        allRows.push(...res.data);
        if (res.data.length < 500) break;
      }
      if (!allRows.length) return;
      const lines = [
        cols.join(","),
        ...allRows.map((r: any) => cols.map((c) => escapeCsvCell(r[c])).join(",")),
      ];
      const blob = new Blob([lines.join("\n")], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `outreach_${activeScheme}_${effectiveDistrict}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      logAudit("Schemes", `Exported ${allRows.length} unenrolled outreach rows for ${activeScheme}`);
    } finally {
      setExportingCsv(false);
    }
  }

  return (
    <div className="p-4 md:p-6 space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-white">Welfare Schemes &amp; Outreach</h1>
        <p className="text-xs text-slate-400 mt-1">
          Age-aware eligibility tracking and 1-click enrollment across Karnataka ·{" "}
          {effectiveDistrict === "All" ? "Statewide" : effectiveDistrict}
        </p>
      </div>

      {notice && (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-2.5 text-xs text-teal-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
          {notice}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { label: "Active Programmes", value: WELFARE_SCHEMES.length, icon: Gift, color: "#14b8a6" },
          { label: "Cohort Children", value: coverage.total.toLocaleString(), icon: Users, color: "#60a5fa" },
          { label: "Avg Eligibility Coverage", value: `${avgCoverage}%`, icon: TrendingUp, color: "#34d399" },
          { label: "Zero-Scheme Children", value: coverage.unenrolled_all.toLocaleString(), icon: UserX, color: "#f87171" },
        ].map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="surface-card stat-card p-5 flex items-center gap-3.5">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: `${color}1f` }}
            >
              <Icon size={18} color={color} />
            </div>
            <div>
              <div className="text-2xl font-extrabold tabular-nums" style={{ color }}>
                {value}
              </div>
              <div className="text-xs text-slate-400">{label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Scheme Cards */}
      <div className="space-y-4">
        {schemeStats.map((s) => {
          const isOpen = activeScheme === s.key;
          return (
            <div key={s.key} className="surface-card overflow-hidden">
              <div className="p-5 md:p-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckCircle2 size={16} color={s.color} />
                      <h3 className="text-base font-semibold text-white">{s.name}</h3>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                        {s.eligibilityRule}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{s.desc}</p>
                    <div className="text-xs text-slate-300 tabular-nums">
                      {s.enrolled.toLocaleString()} enrolled of {s.eligible.toLocaleString()} eligible
                    </div>
                    <div className="h-2 rounded-full bg-slate-800 max-w-lg overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{
                          width: `${s.pct}%`,
                          background: `linear-gradient(90deg, ${s.color}88, ${s.color})`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="sm:text-right shrink-0">
                    <div className="text-3xl font-extrabold tabular-nums" style={{ color: s.color }}>
                      {s.pct}%
                    </div>
                    <div className="text-[11px] text-slate-500 mb-1">eligible coverage</div>
                    <span
                      className="text-[11px] px-2.5 py-0.5 rounded-full font-semibold"
                      style={{ color: s.badge.color, background: s.badge.bg }}
                    >
                      {s.badge.text}
                    </span>
                  </div>
                </div>

                <div className="mt-4 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-red-400 font-medium tabular-nums">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{s.unenrolled.toLocaleString()} eligible children unenrolled</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveScheme(isOpen ? null : s.key)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-300 bg-teal-500/10 border border-teal-500/25 rounded-lg px-3.5 py-1.5 hover:bg-teal-500/20"
                  >
                    {isOpen ? "Hide Outreach Queue" : "Open Outreach Queue"}
                    <ChevronDown
                      size={14}
                      className={`transition-transform ${isOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                </div>
              </div>

              {isOpen && (
                <div className="border-t border-slate-800 bg-slate-950/60">
                  <div className="px-5 py-3 flex flex-wrap items-center gap-2.5 border-b border-slate-800/80">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="scheme-queue-search"
                        aria-label="Filter scheme outreach queue by Child ID"
                        value={search}
                        onChange={(e) => {
                          setSearch(e.target.value);
                          setQueuePage(0);
                        }}
                        placeholder="Filter Child ID..."
                        className="input-field w-full rounded-lg pl-8 pr-3 py-1.5 text-xs"
                      />
                    </div>
                    <select
                      id="scheme-queue-district"
                      aria-label="Filter scheme outreach queue by district"
                      value={localDist}
                      onChange={(e) => {
                        setLocalDist(e.target.value);
                        setQueuePage(0);
                      }}
                      className="input-field rounded-lg px-3 py-1.5 text-xs"
                    >
                      <option value="UseGlobal">Global ({district})</option>
                      <option value="All">All Districts</option>
                      {districts.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                    <select
                      id="scheme-queue-risk"
                      aria-label="Filter scheme outreach queue by risk level"
                      value={riskFilter}
                      onChange={(e) => {
                        setRiskFilter(e.target.value);
                        setQueuePage(0);
                      }}
                      className="input-field rounded-lg px-3 py-1.5 text-xs"
                    >
                      <option value="All">All Risks</option>
                      <option value="High">High Risk</option>
                      <option value="Medium">Medium Risk</option>
                      <option value="Low">Low Risk</option>
                    </select>
                    <button
                      type="button"
                      onClick={exportOutreachCSV}
                      disabled={exportingCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" /> {exportingCsv ? "Exporting..." : "Outreach CSV"}
                    </button>
                    <span className="text-xs text-slate-400 tabular-nums ml-auto">
                      {queueTotal.toLocaleString()} matching
                    </span>
                  </div>

                  <div className="overflow-x-auto max-h-96 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-slate-950/95 border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="py-2.5 px-4">Child ID</th>
                          <th className="py-2.5 px-4">Age / Sex</th>
                          <th className="py-2.5 px-4">District</th>
                          <th className="py-2.5 px-4">Risk</th>
                          <th className="py-2.5 px-4">Vaccination</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {queueLoading ? (
                          <tr>
                            <td colSpan={6} className="py-10 text-center text-slate-500">
                              Loading outreach queue...
                            </td>
                          </tr>
                        ) : unenrolledList.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-10 text-center text-slate-500">
                              No unenrolled children match the current filters.
                            </td>
                          </tr>
                        ) : (
                          unenrolledList.map((c: any) => (
                            <tr
                              key={c.child_id}
                              className="table-row-hover border-b border-slate-800/40"
                            >
                              <td className="py-2.5 px-4 font-mono">
                                <button
                                  type="button"
                                  onClick={() => openChildDrawer(c)}
                                  className="text-teal-300 hover:underline font-semibold"
                                >
                                  {c.child_id}
                                </button>
                              </td>
                              <td className="py-2.5 px-4 text-slate-300 tabular-nums">
                                {c.age_months}m · {c.gender}
                              </td>
                              <td className="py-2.5 px-4 text-slate-300">{c.district}</td>
                              <td className="py-2.5 px-4">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${RISK_STYLE(
                                    c.risk_label
                                  )}`}
                                >
                                  {c.risk_label}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-slate-400">
                                {c.vaccination_status || "None"}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <button
                                  type="button"
                                  disabled={busyId === c.child_id}
                                  onClick={() => handleQuickEnroll(c)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 border border-teal-500/30 font-semibold disabled:opacity-50"
                                >
                                  <PlusCircle className="w-3.5 h-3.5" />
                                  {busyId === c.child_id ? "Saving..." : "Enroll"}
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {queueTotal > QUEUE_PAGE_SIZE && (
                    <div className="px-5 py-2.5 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                      <span className="tabular-nums">
                        Page {queuePage + 1} of {Math.max(1, Math.ceil(queueTotal / QUEUE_PAGE_SIZE))}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={queuePage === 0}
                          onClick={() => setQueuePage((p) => Math.max(0, p - 1))}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-40"
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          disabled={(queuePage + 1) * QUEUE_PAGE_SIZE >= queueTotal}
                          onClick={() => setQueuePage((p) => p + 1)}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-40"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

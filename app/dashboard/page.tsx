"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Users,
  CheckCircle2,
  TrendingDown,
  Activity,
  Shield,
  ArrowUpRight,
  HeartPulse,
  Gift,
} from "lucide-react";
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { DEFICIENCIES } from "@/lib/constants";
import { fetchMonthlyRiskSeries, fetchOverviewMetrics } from "@/lib/supabase-data";
import {
  computeLocalForecastPreview,
  getForecast,
  simulateForecast,
} from "@/lib/ml-api";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { DashboardSkeleton, ErrorBanner } from "@/components/dashboard/Skeletons";

const ChartTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl bg-slate-950/95 border border-slate-700/80 px-3.5 py-2.5 text-xs shadow-xl">
      <div className="font-semibold text-white mb-1.5">{label}</div>
      {payload
        .filter((p: any) => !String(p.name).startsWith("80% CI Band"))
        .map((p: any) => (
          <div key={p.name} className="flex items-center gap-2 mb-0.5 tabular-nums">
            <span className="w-2 h-2 rounded-full" style={{ background: p.color }} />
            <span className="text-slate-400">{p.name}:</span>
            <span className="text-white font-semibold">
              {typeof p.value === "number" && String(p.name).includes("%")
                ? `${p.value}%`
                : p.value}
            </span>
          </div>
        ))}
    </div>
  );
};

export default function DashboardPage() {
  const router = useRouter();
  const { district, setDistrict, ageBand } = useDashboardContext();

  const [matrixSort, setMatrixSort] = useState<"pct" | "count">("pct");
  const [distChartMode, setDistChartMode] = useState<"pct" | "count">("pct");
  const [indScale, setIndScale] = useState<"100" | "25">("100");

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["overview", district, ageBand],
    queryFn: () => fetchOverviewMetrics(district, ageBand),
  });

  const { data: monthlySeries = [] } = useQuery({
    queryKey: ["monthly-risk-series", district],
    queryFn: () => fetchMonthlyRiskSeries(district),
    staleTime: 5 * 60 * 1000,
  });

  const summary = data?.summary;
  const obsHighSeries = monthlySeries.map((r) => r.high_count);
  const obsMedSeries = monthlySeries.map((r) => r.medium_count);

  const { data: fcData } = useQuery({
    queryKey: [
      "overview-forecast",
      summary?.high ?? 66,
      summary?.medium ?? 721,
      obsHighSeries.length,
    ],
    queryFn: async () => {
      if (obsHighSeries.length >= 3) {
        const sim = await simulateForecast({
          current_high: summary?.high ?? 66,
          current_medium: summary?.medium ?? 721,
          poshan_boost_pct: 0,
          iron_boost_pct: 0,
          steps: 6,
          observed_high_series: obsHighSeries,
          observed_medium_series: obsMedSeries,
        });
        return {
          forecast: sim.baseline,
          model: "EmpiricalCohortTrend",
          source: "growth_visits_calibrated",
          confidence: 91,
        };
      }
      return getForecast(summary?.high ?? 66, summary?.medium ?? 721, 6);
    },
    enabled: Boolean(summary),
    retry: 3,
    retryDelay: 5000,
    placeholderData: () => ({
      forecast: computeLocalForecastPreview(summary?.high ?? 66, summary?.medium ?? 721),
      model: "LocalCohortPreview",
      source: "client_preview_while_ml_wakes",
      confidence: 89,
    }),
  });

  if (isLoading) return <DashboardSkeleton />;
  if (isError || !summary) {
    return (
      <ErrorBanner
        message={(error as Error)?.message || "Could not load child_records overview."}
        onRetry={() => refetch()}
      />
    );
  }

  const total = summary.total || 0;
  const n = total || 1;
  const unvacCount = Math.max(0, total - summary.vaccinated);
  const vacPct = total ? ((summary.vaccinated / total) * 100).toFixed(1) : "0.0";
  const unvacPct = total ? ((unvacCount / total) * 100).toFixed(1) : "0.0";
  const bfPct = total ? ((summary.breastfed / total) * 100).toFixed(1) : "0.0";
  const highPct = total ? ((summary.high / total) * 100).toFixed(1) : "0.0";
  const poshanPct = total ? ((summary.poshan_count / total) * 100).toFixed(1) : "0.0";

  const highIntervened = summary.high_risk_intervened ?? 0;
  const highAwaiting = Math.max(0, summary.high - highIntervened);
  const intervenedPct = summary.high ? Math.round((highIntervened / summary.high) * 100) : 0;
  const pendingReferrals = summary.pending_referrals ?? 0;
  const hasFieldLabs = (summary.muac_sam_count ?? 0) > 0 || (summary.lab_confirmed_count ?? 0) > 0;

  const countLookup: Record<string, number> = {
    iron_deficiency: summary.iron_count,
    vitamin_a_deficiency: summary.vitamin_a_count,
    protein_deficiency: summary.protein_count,
    zinc_deficiency: summary.zinc_count,
    stunting: summary.stunting_count,
    wasting: summary.wasting_count,
    underweight: summary.underweight_count,
  };

  const indicators = DEFICIENCIES.map((d) => ({
    key: d.key,
    name: d.short,
    value: +(((countLookup[d.key] ?? 0) / n) * 100).toFixed(1),
    count: countLookup[d.key] ?? 0,
    color: d.color,
  }));

  const rawDistricts = data?.districts ?? [];
  const sortedMatrix = [...rawDistricts].sort((a, b) => {
    if (matrixSort === "pct") {
      const rateA = a.total ? a.high / a.total : 0;
      const rateB = b.total ? b.high / b.total : 0;
      return rateB - rateA || b.high - a.high;
    }
    return b.high - a.high || b.medium - a.medium;
  });

  const distChartData = [...rawDistricts]
    .sort((a, b) => {
      const riskA = a.total ? (a.high + a.medium) / a.total : 0;
      const riskB = b.total ? (b.high + b.medium) / b.total : 0;
      return riskB - riskA;
    })
    .map((d) => {
      const tot = d.total || 1;
      return {
        district: d.district,
        low: d.low,
        medium: d.medium,
        high: d.high,
        highPct: +((d.high / tot) * 100).toFixed(1),
        mediumPct: +((d.medium / tot) * 100).toFixed(1),
      };
    });

  const forecastSeries = (fcData?.forecast ?? []).map((pt: any) => ({
    ...pt,
    high_ci_band: [pt.high_lower ?? pt.high_predicted, pt.high_upper ?? pt.high_predicted],
  }));

  const scaleCeiling = indScale === "25" ? 25 : 100;
  const scaleTicks =
    indScale === "25"
      ? ["0%", "5%", "10%", "15%", "20%", "25%"]
      : ["0%", "25%", "50%", "75%", "100%"];

  return (
    <div className="p-4 md:p-6 space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            Executive Overview
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {district === "All" ? "Karnataka Statewide" : district} ·{" "}
            {ageBand === "All" ? "0–60 months cohort" : `${ageBand} cohort`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => router.push("/dashboard/risk")}
          className="btn-primary self-start sm:self-auto px-4 py-2 rounded-xl text-xs inline-flex items-center gap-1.5"
        >
          New Clinical Assessment <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Priority Intervention Banner */}
      {summary.high > 0 && (
        <div className="rounded-2xl border border-red-500/25 bg-red-500/5 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs md:text-sm text-slate-300">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>
              {highAwaiting > 0 ? (
                <>
                  <strong className="text-red-400 tabular-nums">{highAwaiting} of {summary.high}</strong>{" "}
                  High-Risk children await care ({highIntervened} already enrolled/logged)
                </>
              ) : (
                <>
                  All <strong className="text-emerald-400 tabular-nums">{summary.high}</strong>{" "}
                  High-Risk children have an active care record
                </>
              )}{" "}
              ·{" "}
              <button
                type="button"
                onClick={() => router.push("/dashboard/records?vaccination=incomplete")}
                className="font-semibold text-amber-300 underline hover:text-amber-200 tabular-nums"
              >
                {unvacCount.toLocaleString()} ({unvacPct}%) partial or unvaccinated
              </button>
              .
            </span>
          </div>
          <button
            type="button"
            onClick={() => router.push("/dashboard/records?risk=High")}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-300 hover:text-red-200 shrink-0"
          >
            Open High-Risk Triage <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Actionable KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => router.push("/dashboard/records")}
          className="surface-card stat-card p-5 text-left relative overflow-hidden"
          style={{ borderLeft: "3px solid #60a5fa" }}
        >
          <div className="absolute top-4 right-4 w-10 h-10 rounded-xl bg-blue-500/15 flex items-center justify-center">
            <Users size={18} color="#60a5fa" />
          </div>
          <div className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider mb-2">
            Registered Cohort
          </div>
          <div className="text-3xl font-extrabold text-blue-400 tabular-nums mb-1">
            {total.toLocaleString()}
          </div>
          <div className="text-xs text-slate-400">
            {summary.low.toLocaleString()} Low · {summary.medium.toLocaleString()} Medium risk
          </div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/dashboard/records?risk=High")}
          className="surface-card stat-card p-5 text-left relative overflow-hidden"
          style={{ borderLeft: "3px solid #ef4444" }}
        >
          <div className="absolute top-4 right-4 w-10 h-10 rounded-xl bg-red-500/15 flex items-center justify-center">
            <AlertTriangle size={18} color="#ef4444" />
          </div>
          <div className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider mb-2">
            High Risk Triage
          </div>
          <div className="flex items-baseline gap-2 mb-1">
            <span className="text-3xl font-extrabold text-red-400 tabular-nums">
              {summary.high.toLocaleString()}
            </span>
            {summary.mom_high_delta !== null &&
            summary.mom_high_delta !== undefined &&
            summary.mom_high_delta !== 0 ? (
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                  summary.mom_high_delta < 0
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-red-500/15 text-red-300"
                }`}
              >
                {summary.mom_high_delta < 0
                  ? `↓ ${Math.abs(summary.mom_high_delta)} vs 30d`
                  : `↑ ${summary.mom_high_delta} vs 30d`}
              </span>
            ) : (
              <span className="text-[11px] text-slate-400 tabular-nums">({highPct}%)</span>
            )}
          </div>
          <div className="text-xs text-slate-400">Immediate NRC / therapeutic care →</div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/dashboard/schemes")}
          className="surface-card stat-card p-5 text-left relative overflow-hidden"
          style={{ borderLeft: "3px solid #14b8a6" }}
        >
          <div className="absolute top-4 right-4 w-10 h-10 rounded-xl bg-teal-500/15 flex items-center justify-center">
            <CheckCircle2 size={18} color="#14b8a6" />
          </div>
          <div className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider mb-2">
            High-Risk Intervened
          </div>
          <div className="text-3xl font-extrabold text-teal-300 tabular-nums mb-1">
            {intervenedPct}%
          </div>
          <div className="text-xs text-slate-400 tabular-nums">
            {highIntervened}/{summary.high} in POSHAN/logged · {pendingReferrals} open NRC referrals
          </div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/dashboard/records?vaccination=incomplete")}
          className="surface-card stat-card p-5 text-left relative overflow-hidden"
          style={{ borderLeft: "3px solid #f59e0b" }}
        >
          <div className="absolute top-4 right-4 w-10 h-10 rounded-xl bg-amber-500/15 flex items-center justify-center">
            <Shield size={18} color="#f59e0b" />
          </div>
          <div className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider mb-2">
            Vaccination Follow-Up Gap
          </div>
          <div className="text-3xl font-extrabold text-amber-400 tabular-nums mb-1">
            {unvacCount.toLocaleString()}
          </div>
          <div className="text-xs text-slate-400 tabular-nums">
            {unvacPct}% partial/none ({vacPct}% full coverage) →
          </div>
        </button>
      </div>

      {/* Compact Secondary Operational Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="surface-card p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-pink-500/10 flex items-center justify-center shrink-0">
            <Activity size={18} color="#ec4899" />
          </div>
          <div>
            <div className="text-lg font-bold text-pink-400 tabular-nums">{bfPct}%</div>
            <div className="text-xs text-slate-300 font-medium">
              Breastfeeding Rate ({summary.breastfed.toLocaleString()} children)
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => router.push("/dashboard/schemes")}
          className="surface-card p-4 flex items-center gap-3.5 text-left hover:border-teal-500/35 transition-colors"
        >
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
            <Gift size={18} color="#f59e0b" />
          </div>
          <div>
            <div className="text-lg font-bold text-amber-300 tabular-nums">{poshanPct}%</div>
            <div className="text-xs text-slate-300 font-medium">
              POSHAN Abhiyaan ({summary.poshan_count.toLocaleString()} enrolled)
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/dashboard/risk")}
          className="surface-card p-4 flex items-center gap-3.5 text-left hover:border-teal-500/35 transition-colors"
        >
          <div className="w-10 h-10 rounded-xl bg-red-500/10 flex items-center justify-center shrink-0">
            <HeartPulse size={18} color="#ef4444" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-100 tabular-nums">
              {hasFieldLabs
                ? `${summary.muac_sam_count ?? 0} MUAC SAM · ${summary.lab_confirmed_count ?? 0} Lab Hb`
                : "Awaiting Field MUAC & Hb"}
            </div>
            <div className="text-xs text-slate-400 font-medium">
              {hasFieldLabs
                ? "Field MUAC (<11.5cm) & lab-confirmed screenings"
                : "Updates as follow-up visits record tape/lab values"}
            </div>
          </div>
        </button>
      </div>

      {/* Interactive Karnataka District Matrix */}
      {district === "All" && sortedMatrix.length > 0 && (
        <div className="surface-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Karnataka District Matrix</h2>
              <p className="text-xs text-slate-400">
                {matrixSort === "pct"
                  ? "Sorted by High Risk concentration (%) — click a district to filter"
                  : "Sorted by raw High Risk child count — click a district to filter"}
              </p>
            </div>
            <div className="flex rounded-lg bg-slate-900 border border-slate-800 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setMatrixSort("pct")}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  matrixSort === "pct"
                    ? "bg-teal-500/20 text-teal-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                By % High Risk
              </button>
              <button
                type="button"
                onClick={() => setMatrixSort("count")}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  matrixSort === "count"
                    ? "bg-teal-500/20 text-teal-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                By Raw Count
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {sortedMatrix.map((d) => {
              const distHighPct = d.total ? ((d.high / d.total) * 100).toFixed(2) : "0.00";
              return (
                <button
                  key={d.district}
                  type="button"
                  onClick={() => setDistrict(d.district)}
                  className="text-left rounded-xl border border-slate-800 bg-slate-900/60 hover:border-teal-500/40 hover:bg-slate-900 p-3 transition-colors"
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-xs font-semibold text-white truncate">
                      {d.district}
                    </span>
                    <span className="text-[10px] font-mono text-red-400 font-bold tabular-nums">
                      {distHighPct}%
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    <span className="text-red-400 font-semibold">{d.high} High</span> ·{" "}
                    <span className="text-amber-400">{d.medium} Med</span> · {d.total}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Charts Row 1: All 10 Districts Readable + True-Scale Clickable Malnutrition Indicators */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="surface-card p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-white">
                District-wise Risk Distribution
              </h3>
              <p className="text-xs text-slate-400">
                {distChartMode === "pct"
                  ? "At-risk concentration (% High + % Medium) across all 10 districts"
                  : "Full cohort volume breakdown across all 10 districts"}
              </p>
            </div>
            <div className="flex rounded-lg bg-slate-900 border border-slate-800 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setDistChartMode("pct")}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  distChartMode === "pct"
                    ? "bg-teal-500/20 text-teal-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                % At-Risk
              </button>
              <button
                type="button"
                onClick={() => setDistChartMode("count")}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  distChartMode === "count"
                    ? "bg-teal-500/20 text-teal-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Total Count
              </button>
            </div>
          </div>

          <ResponsiveContainer width="100%" height={310}>
            <BarChart data={distChartData} layout="vertical" margin={{ left: 4, right: 16 }}>
              <XAxis
                type="number"
                tick={{ fontSize: 10 }}
                unit={distChartMode === "pct" ? "%" : ""}
              />
              <YAxis
                type="category"
                dataKey="district"
                width={116}
                interval={0}
                tick={{ fontSize: 11, fill: "#cbd5e1" }}
              />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {distChartMode === "pct" ? (
                <>
                  <Bar dataKey="highPct" name="High Risk %" fill="#ef4444" stackId="riskPct" />
                  <Bar
                    dataKey="mediumPct"
                    name="Medium Risk %"
                    fill="#f59e0b"
                    stackId="riskPct"
                    radius={[0, 4, 4, 0]}
                  />
                </>
              ) : (
                <>
                  <Bar dataKey="high" name="High" fill="#ef4444" stackId="cnt" />
                  <Bar dataKey="medium" name="Medium" fill="#f59e0b" stackId="cnt" />
                  <Bar
                    dataKey="low"
                    name="Low"
                    fill="#14b8a6"
                    stackId="cnt"
                    radius={[0, 4, 4, 0]}
                  />
                </>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="surface-card p-5 lg:col-span-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-white">Malnutrition Indicators</h3>
                <p className="text-xs text-slate-400">
                  Click any indicator to inspect matching records
                </p>
              </div>
              <div className="flex rounded-lg bg-slate-900 border border-slate-800 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setIndScale("100")}
                  className={`px-2 py-1 rounded-md font-medium ${
                    indScale === "100"
                      ? "bg-teal-500/20 text-teal-300"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  0–100%
                </button>
                <button
                  type="button"
                  onClick={() => setIndScale("25")}
                  className={`px-2 py-1 rounded-md font-medium ${
                    indScale === "25"
                      ? "bg-teal-500/20 text-teal-300"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Zoom 0–25%
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {indicators.map(({ key, name, value, count, color }) => {
                const widthPct = Math.min(100, (value / scaleCeiling) * 100);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => router.push(`/dashboard/records?deficiency=${key}`)}
                    className="w-full text-left group rounded-lg p-1.5 -mx-1.5 hover:bg-slate-900/80 transition-colors"
                  >
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-300 group-hover:text-teal-300 transition-colors flex items-center gap-1">
                        {name}
                        <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </span>
                      <span className="font-mono font-bold tabular-nums" style={{ color }}>
                        {count.toLocaleString()} ({value}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${widthPct}%`,
                          background: `linear-gradient(90deg, ${color}88, ${color})`,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 pt-2 border-t border-slate-800/80">
            <div className="flex justify-between text-[10px] font-mono text-slate-500 tabular-nums">
              {scaleTicks.map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
            <div className="text-[10px] text-slate-500 mt-1 text-center">
              Explicit {indScale === "100" ? "0–100% Cohort Scale" : "0–25% Zoomed Scale"} (no distorted autoscaling)
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Dynamic Calendar 6-Month Anchored Forecast with Shaded CI Band */}
      <div className="surface-card p-5 flex flex-col justify-between">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-white">
              6-Month Cohort-Anchored Forecast
            </h3>
            <p className="text-xs text-slate-400">
              {obsHighSeries.length >= 3
                ? "Calibrated from longitudinal visit velocity"
                : "Anchored to live cohort baseline"}{" "}
              (High: {summary.high} · Medium: {summary.medium}) with shaded 80% uncertainty band
            </p>
          </div>
        </div>

        {forecastSeries.length > 0 ? (
          <ResponsiveContainer width="100%" height={230}>
            <AreaChart data={forecastSeries} margin={{ left: 0, right: 8 }}>
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis
                yAxisId="left"
                tick={{ fontSize: 11, fill: "#fca5a5" }}
                domain={[0, (max: number) => Math.max(80, Math.ceil(max * 1.2))]}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fontSize: 11, fill: "#fcd34d" }}
                domain={["auto", "auto"]}
              />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Area
                yAxisId="left"
                type="monotone"
                dataKey="high_ci_band"
                name="80% CI Band (High)"
                legendType="rect"
                stroke="#f87171"
                strokeOpacity={0.45}
                strokeDasharray="3 3"
                fill="#ef44442a"
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="high_predicted"
                name="High Risk"
                stroke="#ef4444"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: "#ef4444" }}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="medium_predicted"
                name="Medium Risk"
                stroke="#f59e0b"
                strokeWidth={2}
                dot={{ r: 3, fill: "#f59e0b" }}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-52 flex items-center justify-center text-xs text-slate-500">
            Loading forecast trajectory...
          </div>
        )}

        <div className="mt-3 px-3.5 py-2 rounded-xl bg-emerald-500/5 border border-emerald-500/15 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-300">
          <span className="flex items-center gap-2 tabular-nums">
            <TrendingDown className="w-4 h-4 shrink-0" />
            {forecastSeries[5]
              ? `Projected ${forecastSeries[5].month} High Risk: ${forecastSeries[5].high_predicted} (CI: ${forecastSeries[5].high_lower}–${forecastSeries[5].high_upper})`
              : "6-month horizon tracking"}
          </span>
          <button
            type="button"
            onClick={() => router.push("/dashboard/forecast")}
            className="font-semibold underline hover:text-emerald-200"
          >
            Simulate POSHAN &amp; IFA Impact →
          </button>
        </div>
      </div>
    </div>
  );
}

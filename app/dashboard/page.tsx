"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Users,
  CheckCircle2,
  TrendingDown,
  Shield,
  ArrowUpRight,
  ChevronRight,
  Download,
  Calendar,
  HeartPulse,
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
    <div className="rounded-xl bg-white dark:bg-slate-950/95 border border-slate-200 dark:border-slate-700/80 px-3.5 py-2.5 text-xs shadow-lg">
      <div className="font-semibold text-slate-900 dark:text-white mb-1.5">{label}</div>
      {payload
        .filter((p: any) => !String(p.name).startsWith("80% CI Band"))
        .map((p: any) => (
          <div key={p.name} className="flex items-center gap-2 mb-0.5 tabular-nums">
            <span className="w-2 h-2 rounded-full" style={{ background: p.color }} />
            <span className="text-slate-500 dark:text-slate-400">{p.name}:</span>
            <span className="text-slate-900 dark:text-white font-semibold">
              {typeof p.value === "number" && String(p.name).includes("%")
                ? `${p.value}%`
                : p.value}
            </span>
          </div>
        ))}
    </div>
  );
};

function SparkWave({ color, id, path }: { color: string; id: string; path: string }) {
  return (
    <svg viewBox="0 0 110 38" className="w-24 h-10 shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={`${path} L 110 38 L 0 38 Z`} fill={`url(#${id})`} />
      <path d={path} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function SemiCircleGauge({ pct, inCare, awaiting }: { pct: number; inCare: number; awaiting: number }) {
  const r = 56;
  const cx = 74;
  const cy = 72;
  const circum = Math.PI * r;
  const dash = circum * (Math.max(0, Math.min(100, pct)) / 100);
  return (
    <div className="flex items-center gap-5">
      <svg viewBox="0 0 148 86" className="w-36 h-24 shrink-0" aria-label={`Care coverage ${pct}%`}>
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="#2563eb"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circum}`}
        />
        <text
          x={cx}
          y={cy - 10}
          textAnchor="middle"
          className="fill-slate-900 dark:fill-white font-extrabold text-[22px] tabular-nums"
        >
          {pct}%
        </text>
        <text
          x={cx}
          y={cy + 8}
          textAnchor="middle"
          className="fill-slate-400 text-[10px] font-medium"
        >
          in care
        </text>
      </svg>
      <div className="space-y-2 text-xs flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
            Enrolled / Logged
          </span>
          <span className="font-bold text-slate-900 dark:text-white tabular-nums">{inCare}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
            Awaiting Care
          </span>
          <span className="font-bold text-slate-900 dark:text-white tabular-nums">{awaiting}</span>
        </div>
      </div>
    </div>
  );
}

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
  const lowPct = total ? ((summary.low / total) * 100).toFixed(1) : "0.0";
  const medPct = total ? ((summary.medium / total) * 100).toFixed(1) : "0.0";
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

  function exportSummaryCSV() {
    const header = "District,Total,Low,Medium,High,High_Pct";
    const rows = sortedMatrix.map((d) => {
      const pct = d.total ? ((d.high / d.total) * 100).toFixed(2) : "0.00";
      return `${JSON.stringify(d.district)},${d.total},${d.low},${d.medium},${d.high},${pct}`;
    });
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cnit_overview_${district.replace(/\s+/g, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="p-4 md:p-6 space-y-5 animate-fade-in">
      {/* Header Row matching reference */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1
            className="text-2xl font-extrabold tracking-tight"
            style={{ color: "var(--text-primary)" }}
          >
            Executive Overview
          </h1>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
            {district === "All" ? "Karnataka Statewide" : district} ·{" "}
            {ageBand === "All" ? "0–60 months cohort" : `${ageBand} cohort`}
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            {new Date().toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
          </span>
          <button
            type="button"
            onClick={exportSummaryCSV}
            className="btn-primary px-4 py-2 rounded-full text-xs inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        </div>
      </div>

      {/* Soft Coral Priority Banner */}
      {summary.high > 0 && (
        <div className="rounded-2xl border border-red-200/80 dark:border-red-500/25 bg-red-50/90 dark:bg-red-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 text-xs md:text-[13px] text-slate-700 dark:text-slate-200">
            <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
            <span>
              {highAwaiting > 0 ? (
                <>
                  <strong className="text-red-600 dark:text-red-400 tabular-nums">
                    {highAwaiting} of {summary.high}
                  </strong>{" "}
                  High-Risk children await care ({highIntervened} already enrolled/logged)
                </>
              ) : (
                <>
                  All{" "}
                  <strong className="text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {summary.high}
                  </strong>{" "}
                  High-Risk children have an active care record
                </>
              )}{" "}
              ·{" "}
              <button
                type="button"
                onClick={() => router.push("/dashboard/records?vaccination=incomplete")}
                className="font-semibold text-amber-700 dark:text-amber-300 underline hover:opacity-80 tabular-nums"
              >
                {unvacCount.toLocaleString()} ({unvacPct}%) partial or unvaccinated
              </button>
            </span>
          </div>
          <button
            type="button"
            onClick={() => router.push("/dashboard/records?risk=High")}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-red-100/90 dark:bg-red-500/20 text-xs font-semibold text-red-700 dark:text-red-200 hover:bg-red-200/70 shrink-0 transition-colors"
          >
            Open High-Risk Triage <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Row 1: 4 Sparkline KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => router.push("/dashboard/records")}
          className="surface-card stat-card p-5 text-left flex flex-col justify-between"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-500/15 flex items-center justify-center">
                <Users size={18} className="text-blue-600 dark:text-blue-400" />
              </div>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Registered Cohort
              </span>
            </div>
            <ChevronRight size={15} className="text-slate-400" />
          </div>
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-none">
                {total.toLocaleString()}
              </div>
              <div className="text-[11px] text-blue-600 dark:text-blue-400 font-semibold mt-2 tabular-nums">
                {summary.low.toLocaleString()} Low · {summary.medium.toLocaleString()} Med
              </div>
            </div>
            <SparkWave
              color="#3b82f6"
              id="sparkBlue"
              path="M 0 32 Q 18 28 30 22 T 60 20 T 86 12 T 110 8"
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/dashboard/schemes")}
          className="surface-card stat-card p-5 text-left flex flex-col justify-between"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 flex items-center justify-center">
                <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400" />
              </div>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                High-Risk Intervened
              </span>
            </div>
            <ChevronRight size={15} className="text-slate-400" />
          </div>
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-none">
                {intervenedPct}%
              </div>
              <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-2 tabular-nums">
                {highIntervened}/{summary.high} in care · {pendingReferrals} NRC
              </div>
            </div>
            <SparkWave
              color="#10b981"
              id="sparkGreen"
              path="M 0 30 Q 20 26 35 18 T 66 21 T 92 11 T 110 7"
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/dashboard/records?risk=High")}
          className="surface-card stat-card p-5 text-left flex flex-col justify-between"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-red-500/15 flex items-center justify-center">
                <AlertTriangle size={18} className="text-rose-600 dark:text-red-400" />
              </div>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                High Risk Triage
              </span>
            </div>
            <ChevronRight size={15} className="text-slate-400" />
          </div>
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-none">
                {summary.high.toLocaleString()}
              </div>
              <div className="text-[11px] text-rose-600 dark:text-red-400 font-semibold mt-2 tabular-nums">
                {summary.mom_high_delta !== null &&
                summary.mom_high_delta !== undefined &&
                summary.mom_high_delta !== 0
                  ? summary.mom_high_delta < 0
                    ? `↓ ${Math.abs(summary.mom_high_delta)} vs 30d`
                    : `↑ ${summary.mom_high_delta} vs 30d`
                  : `${highPct}% of cohort`}
              </div>
            </div>
            <SparkWave
              color="#ef4444"
              id="sparkRed"
              path="M 0 18 Q 18 28 38 22 T 70 14 T 94 20 T 110 10"
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/dashboard/records?vaccination=incomplete")}
          className="surface-card stat-card p-5 text-left flex flex-col justify-between"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-violet-50 dark:bg-violet-500/15 flex items-center justify-center">
                <Shield size={18} className="text-violet-600 dark:text-violet-400" />
              </div>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Vaccination Gap
              </span>
            </div>
            <ChevronRight size={15} className="text-slate-400" />
          </div>
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-none">
                {unvacCount.toLocaleString()}
              </div>
              <div className="text-[11px] text-violet-600 dark:text-violet-400 font-semibold mt-2 tabular-nums">
                {unvacPct}% partial/none
              </div>
            </div>
            <SparkWave
              color="#8b5cf6"
              id="sparkViolet"
              path="M 0 28 Q 20 18 40 24 T 72 13 T 96 18 T 110 9"
            />
          </div>
        </button>
      </div>

      {/* Row 2: 3 Balanced Summary Cards matching reference image */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1: Cohort Risk Split */}
        <div className="surface-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Cohort Risk Split
            </h2>
            <span className="text-[11px] text-slate-400 tabular-nums">
              {total.toLocaleString()} total
            </span>
          </div>
          <div className="space-y-2.5">
            <div className="rounded-xl px-4 py-3 bg-emerald-50/90 dark:bg-emerald-500/10 flex items-center justify-between">
              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {summary.low.toLocaleString()}
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {lowPct}%
                </span>
              </div>
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                Low Risk
              </span>
            </div>
            <div className="rounded-xl px-4 py-3 bg-amber-50/90 dark:bg-amber-500/10 flex items-center justify-between">
              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {summary.medium.toLocaleString()}
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 tabular-nums">
                  {medPct}%
                </span>
              </div>
              <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                Medium Risk
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: Immunization & Nutrition Mix */}
        <div className="surface-card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Immunization Mix
              </h2>
              <button
                type="button"
                onClick={() => router.push("/dashboard/risk")}
                className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
              >
                <HeartPulse size={12} />
                {hasFieldLabs
                  ? `${summary.muac_sam_count ?? 0} SAM · ${summary.lab_confirmed_count ?? 0} Hb`
                  : "Awaiting MUAC/Hb"}
              </button>
            </div>
            <div className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {vacPct}%
            </div>
            <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium mt-0.5">
              Breastfeeding {bfPct}% · POSHAN {poshanPct}%
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
              <div
                className="h-full bg-blue-600 transition-all duration-500"
                style={{ width: `${vacPct}%` }}
              />
              <div
                className="h-full bg-amber-400 transition-all duration-500"
                style={{ width: `${unvacPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-600" />
                Complete <strong>{vacPct}%</strong>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                Partial / None <strong>{unvacPct}%</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Card 3: High-Risk Care Coverage Gauge */}
        <div className="surface-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              High-Risk Care Coverage
            </h2>
            <span className="text-[11px] text-slate-400 tabular-nums">
              {pendingReferrals} open NRC
            </span>
          </div>
          <SemiCircleGauge pct={intervenedPct} inCare={highIntervened} awaiting={highAwaiting} />
        </div>
      </div>

      {/* Row 3: 10-District Risk Chart + Clickable Malnutrition Indicators */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="surface-card p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                District-wise Risk Distribution
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {distChartMode === "pct"
                  ? "At-risk concentration (% High + % Medium) across all 10 districts"
                  : "Full cohort volume breakdown across all 10 districts"}
              </p>
            </div>
            <div className="flex rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setDistChartMode("pct")}
                className={`px-3 py-1 rounded-full font-medium transition-all ${
                  distChartMode === "pct"
                    ? "bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-sm"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                % At-Risk
              </button>
              <button
                type="button"
                onClick={() => setDistChartMode("count")}
                className={`px-3 py-1 rounded-full font-medium transition-all ${
                  distChartMode === "count"
                    ? "bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-sm"
                    : "text-slate-500 dark:text-slate-400"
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
                tick={{ fontSize: 11 }}
              />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {distChartMode === "pct" ? (
                <>
                  <Bar dataKey="highPct" name="High Risk %" fill="#ef4444" stackId="riskPct" />
                  <Bar
                    dataKey="mediumPct"
                    name="Medium Risk %"
                    fill="#2563eb"
                    stackId="riskPct"
                    radius={[0, 5, 5, 0]}
                  />
                </>
              ) : (
                <>
                  <Bar dataKey="high" name="High" fill="#ef4444" stackId="cnt" />
                  <Bar dataKey="medium" name="Medium" fill="#f59e0b" stackId="cnt" />
                  <Bar
                    dataKey="low"
                    name="Low"
                    fill="#2563eb"
                    stackId="cnt"
                    radius={[0, 5, 5, 0]}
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
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Malnutrition Indicators
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click any indicator to inspect records
                </p>
              </div>
              <div className="flex rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setIndScale("100")}
                  className={`px-2.5 py-1 rounded-full font-medium transition-all ${
                    indScale === "100"
                      ? "bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-sm"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  0–100%
                </button>
                <button
                  type="button"
                  onClick={() => setIndScale("25")}
                  className={`px-2.5 py-1 rounded-full font-medium transition-all ${
                    indScale === "25"
                      ? "bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-sm"
                      : "text-slate-500 dark:text-slate-400"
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
                    className="w-full text-left group rounded-xl p-1.5 -mx-1.5 hover:bg-blue-50/70 dark:hover:bg-slate-800/70 transition-colors"
                  >
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-700 dark:text-slate-300 group-hover:text-blue-700 dark:group-hover:text-blue-300 font-medium flex items-center gap-1">
                        {name}
                        <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </span>
                      <span className="font-mono font-bold tabular-nums" style={{ color }}>
                        {count.toLocaleString()} ({value}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${widthPct}%`,
                          background: `linear-gradient(90deg, ${color}aa, ${color})`,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex justify-between text-[10px] font-mono text-slate-400 tabular-nums">
              {scaleTicks.map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
            <div className="text-[10px] text-slate-400 mt-1 text-center">
              Explicit {indScale === "100" ? "0–100% Cohort Scale" : "0–25% Zoomed Scale"}
            </div>
          </div>
        </div>
      </div>

      {/* Row 4: Forecast + Karnataka District Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="surface-card p-5 lg:col-span-7 flex flex-col justify-between">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              6-Month Cohort-Anchored Forecast
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {obsHighSeries.length >= 3
                ? "Calibrated from longitudinal visit velocity"
                : "Anchored to live cohort baseline"}{" "}
              (High: {summary.high} · Medium: {summary.medium})
            </p>
          </div>

          {forecastSeries.length > 0 ? (
            <ResponsiveContainer width="100%" height={235}>
              <AreaChart data={forecastSeries} margin={{ left: -10, right: 8 }}>
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis
                  yAxisId="left"
                  tick={{ fontSize: 11 }}
                  domain={[0, (max: number) => Math.max(80, Math.ceil(max * 1.2))]}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="high_ci_band"
                  name="80% CI Band (High)"
                  legendType="rect"
                  stroke="#ef4444"
                  strokeOpacity={0.5}
                  strokeDasharray="3 3"
                  fill="#ef444428"
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="high_predicted"
                  name="High Risk"
                  stroke="#dc2626"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: "#dc2626" }}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-52 flex items-center justify-center text-xs text-slate-400">
              Loading forecast trajectory...
            </div>
          )}

          <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/20 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300">
            <span className="flex items-center gap-2 tabular-nums font-medium">
              <TrendingDown className="w-4 h-4 shrink-0" />
              {forecastSeries[5]
                ? `Projected ${forecastSeries[5].month} High Risk: ${forecastSeries[5].high_predicted} (CI: ${forecastSeries[5].high_lower}–${forecastSeries[5].high_upper})`
                : "6-month horizon tracking"}
            </span>
            <button
              type="button"
              onClick={() => router.push("/dashboard/forecast")}
              className="font-semibold underline hover:opacity-80"
            >
              Simulate POSHAN &amp; IFA Impact →
            </button>
          </div>
        </div>

        <div className="surface-card p-5 lg:col-span-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Karnataka District Matrix
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {matrixSort === "pct" ? "Sorted by % High Risk" : "Sorted by raw count"}
              </p>
            </div>
            <div className="flex rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setMatrixSort("pct")}
                className={`px-2.5 py-1 rounded-full font-medium transition-all ${
                  matrixSort === "pct"
                    ? "bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-sm"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                By % High Risk
              </button>
              <button
                type="button"
                onClick={() => setMatrixSort("count")}
                className={`px-2.5 py-1 rounded-full font-medium transition-all ${
                  matrixSort === "count"
                    ? "bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-sm"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                By Raw Count
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 max-h-[300px] overflow-y-auto pr-1">
            {sortedMatrix.map((d) => {
              const distHighPct = d.total ? ((d.high / d.total) * 100).toFixed(2) : "0.00";
              const isSelected = district === d.district;
              return (
                <button
                  key={d.district}
                  type="button"
                  onClick={() => setDistrict(isSelected ? "All" : d.district)}
                  className={`text-left rounded-xl border p-3 transition-colors ${
                    isSelected
                      ? "border-blue-500 bg-blue-50 dark:bg-blue-500/15"
                      : "border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 hover:border-blue-300 hover:bg-blue-50/50 dark:hover:border-blue-500/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {d.district}
                    </span>
                    <span className="text-[10px] font-mono text-red-600 dark:text-red-400 font-bold tabular-nums">
                      {distHighPct}%
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span className="text-red-600 dark:text-red-400 font-semibold">{d.high} High</span>{" "}
                    · {d.medium} Med · {d.total}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

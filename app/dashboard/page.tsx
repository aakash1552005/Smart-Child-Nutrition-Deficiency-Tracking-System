"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  Calendar,
  Plus,
} from "lucide-react";
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { DEFICIENCIES, escapeCsvCell } from "@/lib/constants";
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
    <div className="rounded-xl bg-white dark:bg-slate-950/95 border border-slate-200 dark:border-slate-700/80 px-3 py-2 text-xs shadow-xl">
      <div className="font-semibold text-slate-900 dark:text-white mb-1">{label}</div>
      {payload
        .filter((p: any) => !String(p.name).startsWith("Expected range"))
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

function SparkLine({ color, id, path }: { color: string; id: string; path: string }) {
  return (
    <svg viewBox="0 0 96 32" className="w-20 h-8 shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={`${path} L 96 32 L 0 32 Z`} fill={`url(#${id})`} />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CareDonutRing({
  pct,
  inCare,
  awaiting,
}: {
  pct: number;
  inCare: number;
  awaiting: number;
}) {
  const ringData = [
    { name: "Getting Help", value: Math.max(inCare, 0), color: "#2563eb" },
    { name: "Still Waiting", value: Math.max(awaiting, 0), color: "#e11d48" },
  ];
  const empty = inCare === 0 && awaiting === 0;
  const chartData = empty ? [{ name: "No urgent cases", value: 1, color: "#cbd5e1" }] : ringData;

  return (
    <div className="flex items-center gap-5">
      <div className="relative w-24 h-24 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData}
              dataKey="value"
              cx="50%"
              cy="50%"
              innerRadius={32}
              outerRadius={44}
              startAngle={90}
              endAngle={-270}
              stroke="none"
              paddingAngle={empty ? 0 : 2}
            >
              {chartData.map((entry) => (
                <Cell key={entry.name} fill={entry.color} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-lg font-extrabold text-slate-900 dark:text-white leading-none tabular-nums">
            {pct}%
          </span>
          <span className="text-[9px] font-medium text-slate-400 mt-0.5">in care</span>
        </div>
      </div>

      <div className="space-y-2 text-xs flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
            Getting Help
          </span>
          <span className="font-bold text-slate-900 dark:text-white tabular-nums">{inCare}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
            Still Waiting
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
    queryKey: ["monthly-risk-series", district, ageBand],
    queryFn: () => fetchMonthlyRiskSeries(district, ageBand),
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
  })).sort((a, b) => b.value - a.value);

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
  const lastPoint = forecastSeries[forecastSeries.length - 1];

  function exportSummaryCSV() {
    const header = "District,Total,Low,Medium,High,High_Pct";
    const rows = sortedMatrix.map((d) => {
      const pct = d.total ? ((d.high / d.total) * 100).toFixed(2) : "0.00";
      return [d.district, d.total, d.low, d.medium, d.high, pct]
        .map(escapeCsvCell)
        .join(",");
    });
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cnit_overview_${district.replace(/\s+/g, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function buildSparkPath(vals: number[], fallback: string): string {
    if (vals.length < 2) return fallback;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    return vals
      .map((v, i) => {
        const x = Math.round((i / (vals.length - 1)) * 96);
        const y = Math.round(26 - ((v - min) / span) * 20);
        return `${i === 0 ? "M" : "L"} ${x} ${y}`;
      })
      .join(" ");
  }

  const distTotals = sortedMatrix.map((d) => d.total);
  const distHighs = sortedMatrix.map((d) => d.high);
  const obsHighVals = monthlySeries.map((r) => r.high_count);
  const fcHighVals = forecastSeries.map((f: any) => Number(f.high_predicted ?? 0));

  return (
    <div className="p-4 md:p-5 space-y-4 animate-fade-in">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
            Dashboard Overview
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {district === "All" ? "All of Karnataka" : district} ·{" "}
            {ageBand === "All" ? "Children ages 0–5 years" : `Age group ${ageBand}`}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            {new Date().toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
          </span>
          <button
            type="button"
            onClick={exportSummaryCSV}
            className="btn-primary px-3.5 py-1.5 rounded-lg text-xs inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        </div>
      </div>

      {/* Slim Alert Bar */}
      {summary.high > 0 && (
        <div className="rounded-xl border border-rose-200/90 dark:border-rose-500/25 bg-rose-50/85 dark:bg-rose-500/10 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>
              {highAwaiting > 0 ? (
                <>
                  <strong className="text-rose-700 dark:text-rose-400 tabular-nums">
                    {highAwaiting} of {summary.high}
                  </strong>{" "}
                  urgent cases still need help ({highIntervened} already getting care)
                </>
              ) : (
                <>
                  All{" "}
                  <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {summary.high}
                  </strong>{" "}
                  urgent cases are getting care
                </>
              )}{" "}
              ·{" "}
              <button
                type="button"
                onClick={() => router.push("/dashboard/records?vaccination=incomplete")}
                className="font-semibold text-amber-700 dark:text-amber-300 hover:underline tabular-nums"
              >
                {unvacCount.toLocaleString()} ({unvacPct}%) missed or incomplete vaccines
              </button>
            </span>
          </div>
          <button
            type="button"
            onClick={() => router.push("/dashboard/records?risk=High")}
            className="text-xs font-semibold text-rose-700 dark:text-rose-300 hover:underline inline-flex items-center gap-1 shrink-0"
          >
            View Urgent Cases <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Row 1: 4 Sleek Compact KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => router.push("/dashboard/records")}
          className="surface-card stat-card px-4 py-3.5 text-left"
        >
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
            Total Children
          </div>
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">
                {total.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                {summary.low.toLocaleString()} healthy · {summary.medium.toLocaleString()} to watch
              </div>
            </div>
            <SparkLine
              color="#2563eb"
              id="spBlue"
              path={buildSparkPath(distTotals, "M 0 18 L 96 18")}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/dashboard/schemes")}
          className="surface-card stat-card px-4 py-3.5 text-left"
        >
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
            Receiving Care
          </div>
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums leading-none">
                {intervenedPct}%
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                {highIntervened} of {summary.high} urgent cases
              </div>
            </div>
            <SparkLine
              color="#10b981"
              id="spGreen"
              path={buildSparkPath(
                sortedMatrix.map((d) => (d.total ? Math.round((d.low / d.total) * 100) : 0)),
                "M 0 14 L 96 14"
              )}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/dashboard/records?risk=High")}
          className="surface-card stat-card px-4 py-3.5 text-left"
        >
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
            Urgent Cases
          </div>
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums leading-none">
                {summary.high.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                {highPct}% of all children
              </div>
            </div>
            <SparkLine
              color="#e11d48"
              id="spRed"
              path={buildSparkPath(
                obsHighVals.length >= 2 ? obsHighVals : fcHighVals.length >= 2 ? fcHighVals : distHighs,
                "M 0 20 L 96 20"
              )}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => router.push("/dashboard/records?vaccination=incomplete")}
          className="surface-card stat-card px-4 py-3.5 text-left"
        >
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
            Missed Vaccines
          </div>
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">
                {unvacCount.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                {unvacPct}% not fully vaccinated
              </div>
            </div>
            <SparkLine
              color="#7c3aed"
              id="spViolet"
              path={buildSparkPath(
                sortedMatrix.map((d) => d.medium),
                "M 0 18 L 96 18"
              )}
            />
          </div>
        </button>
      </div>

      {/* Row 2: 3 Modern Horizontal Summary Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
        {/* Card 1: Children by Health Status */}
        <div className="surface-card p-4 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Children by Health Status
            </h2>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {total.toLocaleString()} total
            </p>
          </div>
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                  Healthy: {summary.low.toLocaleString()}
                </span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {lowPct}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                  style={{ width: `${lowPct}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                  Needs Watching: {summary.medium.toLocaleString()}
                </span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 tabular-nums">
                  {medPct}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-amber-500 transition-all duration-500"
                  style={{ width: `${medPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Vaccination Status */}
        <div className="surface-card p-4 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
              Vaccination Status
            </h2>
            <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {vacPct}%
            </div>
          </div>

          <div className="my-2.5 space-y-1.5">
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
              <div className="h-full bg-blue-600" style={{ width: `${vacPct}%` }} />
              <div className="h-full bg-slate-200 dark:bg-slate-700" style={{ width: `${unvacPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>{vacPct}% Complete</span>
              <span>{unvacPct}% Partial/None</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300 tabular-nums">
              Breastfeeding {bfPct}%
            </span>
            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300 tabular-nums">
              POSHAN {poshanPct}%
            </span>
            <button
              type="button"
              onClick={() => router.push("/dashboard/risk")}
              className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-500/15 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 inline-flex items-center gap-0.5"
            >
              <Plus size={11} /> Add Health Check
            </button>
          </div>
        </div>

        {/* Card 3: Care for Urgent Cases Donut */}
        <div className="surface-card p-4 flex flex-col justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
            Care for Urgent Cases
          </h2>
          <CareDonutRing pct={intervenedPct} inCare={highIntervened} awaiting={highAwaiting} />
        </div>
      </div>

      {/* Row 3: Modern Bento Analytics Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* Left: Districts Needing Help Horizontal Pill Bars */}
        <div className="surface-card p-4 lg:col-span-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Districts Needing Help
            </h3>
            <div className="flex rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setDistChartMode("pct")}
                className={`px-2.5 py-0.5 rounded-md font-medium transition-all ${
                  distChartMode === "pct"
                    ? "bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                % At-Risk
              </button>
              <button
                type="button"
                onClick={() => setDistChartMode("count")}
                className={`px-2.5 py-0.5 rounded-md font-medium transition-all ${
                  distChartMode === "count"
                    ? "bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                Total Count
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-[290px]">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart
                data={distChartData}
                layout="vertical"
                margin={{ top: 4, left: 4, right: 16, bottom: 4 }}
                barSize={14}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" strokeOpacity={0.7} />
                <XAxis
                  type="number"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 10, fill: "#64748b" }}
                  unit={distChartMode === "pct" ? "%" : ""}
                />
                <YAxis
                  type="category"
                  dataKey="district"
                  axisLine={false}
                  tickLine={false}
                  width={108}
                  interval={0}
                  tick={{ fontSize: 11, fill: "#475569", fontWeight: 500 }}
                />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(37,99,235,0.05)" }} />
                {distChartMode === "pct" ? (
                  <>
                    <Bar dataKey="highPct" name="High Risk %" fill="#e11d48" stackId="riskPct" radius={[4, 0, 0, 4]} />
                    <Bar
                      dataKey="mediumPct"
                      name="Medium Risk %"
                      fill="#f59e0b"
                      stackId="riskPct"
                      radius={[0, 6, 6, 0]}
                    />
                  </>
                ) : (
                  <>
                    <Bar dataKey="high" name="Urgent" fill="#e11d48" stackId="cnt" />
                    <Bar dataKey="medium" name="Watch" fill="#f59e0b" stackId="cnt" />
                    <Bar dataKey="low" name="Healthy" fill="#2563eb" stackId="cnt" radius={[0, 6, 6, 0]} />
                  </>
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="flex items-center justify-center gap-5 pt-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-600" />
              {distChartMode === "pct" ? "High Risk %" : "Urgent"}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
              {distChartMode === "pct" ? "Medium Risk %" : "Watch"}
            </span>
            {distChartMode === "count" && (
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" />
                Healthy
              </span>
            )}
          </div>
        </div>

        {/* Right Stack: Common Deficiencies + Forecast & Districts */}
        <div className="lg:col-span-6 flex flex-col gap-3.5">
          {/* Top: Compact 3-Column Common Deficiencies Grid */}
          <div className="surface-card p-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              Common Deficiencies
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
              {indicators.map(({ key, name, value, count }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => router.push(`/dashboard/records?deficiency=${key}`)}
                  className="text-left group"
                >
                  <div className="flex items-center justify-between text-[11px] mb-1 gap-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300 group-hover:text-blue-600 truncate">
                      {name}
                    </span>
                    <span className="tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      <strong className="text-slate-900 dark:text-white">{value}%</strong> · {count}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-600 group-hover:bg-blue-500 transition-all duration-500"
                      style={{ width: `${Math.min(100, Math.max(value > 0 ? 2 : 0, value))}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Bottom Split: Smooth Outlook Spline + Compact All 10 Districts */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 flex-1">
            <div className="surface-card p-4 sm:col-span-7 flex flex-col justify-between relative">
              <div className="flex items-start justify-between gap-2 mb-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Next 6 Months Outlook
                </h3>
                {lastPoint && (
                  <button
                    type="button"
                    onClick={() => router.push("/dashboard/forecast")}
                    className="rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/95 dark:bg-emerald-500/15 px-2.5 py-1.5 text-left text-[10px] leading-snug text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 transition-colors shrink-0"
                  >
                    <div className="font-bold">Expected by {lastPoint.month}:</div>
                    <div className="tabular-nums">
                      {lastPoint.high_predicted} urgent ({lastPoint.high_lower}–{lastPoint.high_upper})
                    </div>
                    <div className="font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
                      Try Improvement Plan →
                    </div>
                  </button>
                )}
              </div>

              {forecastSeries.length > 0 ? (
                <ResponsiveContainer width="100%" height={155}>
                  <AreaChart data={forecastSeries} margin={{ top: 8, left: -18, right: 8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="outlookFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2563eb" stopOpacity={0.22} />
                        <stop offset="100%" stopColor="#2563eb" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" strokeOpacity={0.7} />
                    <XAxis
                      dataKey="month"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: "#64748b" }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: "#64748b" }}
                      domain={[0, (max: number) => Math.max(80, Math.ceil(max * 1.15))]}
                    />
                    <Tooltip content={<ChartTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="high_ci_band"
                      name="Expected range"
                      stroke="none"
                      fill="#93c5fd"
                      fillOpacity={0.25}
                    />
                    <Area
                      type="monotone"
                      dataKey="high_predicted"
                      name="Urgent Cases"
                      stroke="#2563eb"
                      strokeWidth={2.5}
                      fill="url(#outlookFill)"
                      dot={{ r: 3.5, fill: "#ffffff", stroke: "#2563eb", strokeWidth: 2 }}
                      activeDot={{ r: 5, fill: "#2563eb" }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-36 flex items-center justify-center text-xs text-slate-400">
                  Loading outlook...
                </div>
              )}
            </div>

            <div className="surface-card p-4 sm:col-span-5 flex flex-col">
              <div className="flex items-center justify-between gap-1 mb-2.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {sortedMatrix.length === 1 ? sortedMatrix[0].district : `All ${sortedMatrix.length} Districts`}
                </h2>
                <button
                  type="button"
                  onClick={() => setMatrixSort(matrixSort === "pct" ? "count" : "pct")}
                  className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-50 shrink-0"
                >
                  {matrixSort === "pct" ? "% Urgent" : "Count"}
                </button>
              </div>
              <div className="space-y-1 overflow-y-auto max-h-[168px] pr-1">
                {sortedMatrix.map((d, idx) => {
                  const distHighPct = d.total ? ((d.high / d.total) * 100).toFixed(2) : "0.00";
                  const isSelected = district === d.district;
                  return (
                    <button
                      key={d.district}
                      type="button"
                      onClick={() => setDistrict(isSelected ? "All" : d.district)}
                      className={`w-full flex items-center justify-between text-xs px-2 py-1.5 rounded-lg transition-colors ${
                        isSelected
                          ? "bg-blue-50 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 font-semibold"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <span className="truncate font-medium">{d.district}</span>
                      <span className="flex items-center gap-1.5 shrink-0 tabular-nums">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {matrixSort === "pct" ? `${distHighPct}%` : d.high}
                        </span>
                        {idx === 0 && d.high > 0 && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300">
                            Top
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

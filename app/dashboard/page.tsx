"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Users,
  CheckCircle2,
  Zap,
  TrendingDown,
  Activity,
  Shield,
  MapPin,
  ArrowUpRight,
} from "lucide-react";
import {
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { DEFICIENCIES } from "@/lib/constants";
import { fetchOverviewMetrics } from "@/lib/supabase-data";
import { computeLocalForecastPreview, getForecast } from "@/lib/ml-api";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { DashboardSkeleton, ErrorBanner } from "@/components/dashboard/Skeletons";

const ChartTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl bg-slate-950/95 border border-slate-700/80 px-3.5 py-2.5 text-xs shadow-xl">
      <div className="font-semibold text-white mb-1.5">{label}</div>
      {payload.map((p: any) => (
        <div key={p.name} className="flex items-center gap-2 mb-0.5 tabular-nums">
          <span className="w-2 h-2 rounded-full" style={{ background: p.color }} />
          <span className="text-slate-400">{p.name}:</span>
          <span className="text-white font-semibold">{p.value}</span>
        </div>
      ))}
    </div>
  );
};

export default function DashboardPage() {
  const router = useRouter();
  const { district, setDistrict, ageBand } = useDashboardContext();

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

  const summary = data?.summary;
  const { data: fcData } = useQuery({
    queryKey: ["overview-forecast", summary?.high ?? 66, summary?.medium ?? 721],
    queryFn: () => getForecast(summary?.high ?? 66, summary?.medium ?? 721, 6),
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
  const vacPct = total ? ((summary.vaccinated / total) * 100).toFixed(1) : "0.0";
  const bfPct = total ? ((summary.breastfed / total) * 100).toFixed(1) : "0.0";
  const lowPct = total ? ((summary.low / total) * 100).toFixed(1) : "0.0";

  const riskPie = [
    { name: "Low", value: total ? +((summary.low / total) * 100).toFixed(1) : 0, color: "#14b8a6" },
    { name: "Medium", value: total ? +((summary.medium / total) * 100).toFixed(1) : 0, color: "#f59e0b" },
    { name: "High", value: total ? +((summary.high / total) * 100).toFixed(1) : 0, color: "#ef4444" },
  ];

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
    name: d.short,
    value: +(((countLookup[d.key] ?? 0) / n) * 100).toFixed(1),
    count: countLookup[d.key] ?? 0,
    color: d.color,
  }));
  const maxInd = Math.max(...indicators.map((i) => i.value), 1);

  const distChart = (data?.districts ?? []).map((d) => ({
    ...d,
    shortName: d.district === "Bengaluru Urban" ? "Bengaluru" : d.district,
  }));

  const forecastSeries = fcData?.forecast ?? [];

  return (
    <div className="p-4 md:p-6 space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            Executive Overview
          </h1>
          <p className="text-xs text-slate-400 mt-1 tabular-nums">
            {district === "All" ? "Karnataka Statewide" : district} ·{" "}
            {ageBand === "All" ? "0–60 months" : ageBand} ·{" "}
            {total.toLocaleString()} live records
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px] font-mono font-semibold bg-teal-500/10 border border-teal-500/25 text-teal-300">
            <span className="w-2 h-2 rounded-full bg-teal-400 live-dot" />
            {data?.source === "rpc" ? "LIVE RPC ENGINE" : "LIVE DATABASE"}
          </span>
        </div>
      </div>

      {/* Priority Intervention Banner */}
      {summary.high > 0 && (
        <div className="rounded-2xl border border-red-500/25 bg-red-500/5 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs md:text-sm text-slate-300">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>
              <strong className="text-red-400 tabular-nums">{summary.high} children</strong>{" "}
              classified as High Risk require immediate intervention ·{" "}
              <strong className="text-amber-300 tabular-nums">
                {(total - summary.vaccinated).toLocaleString()}
              </strong>{" "}
              partial or unvaccinated.
            </span>
          </div>
          <button
            type="button"
            onClick={() => router.push("/dashboard/forecast")}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-300 hover:text-red-200 shrink-0"
          >
            Open Triage Queue <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            label: "Total Children",
            value: total.toLocaleString(),
            sub: district === "All" ? "Registered statewide" : `Registered in ${district}`,
            icon: Users,
            color: "#60a5fa",
          },
          {
            label: "High Risk",
            value: summary.high.toLocaleString(),
            sub: "Immediate NRC / intervention",
            icon: AlertTriangle,
            color: "#ef4444",
          },
          {
            label: "Medium Risk",
            value: summary.medium.toLocaleString(),
            sub: "Bi-weekly monitoring queue",
            icon: Zap,
            color: "#f59e0b",
          },
          {
            label: "Low Risk (Healthy)",
            value: summary.low.toLocaleString(),
            sub: `${lowPct}% of cohort`,
            icon: CheckCircle2,
            color: "#34d399",
          },
        ].map(({ label, value, sub, icon: Icon, color }) => (
          <div
            key={label}
            className="surface-card stat-card p-5 relative overflow-hidden"
            style={{ borderLeft: `3px solid ${color}` }}
          >
            <div
              className="absolute top-4 right-4 w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ background: `${color}18` }}
            >
              <Icon size={18} color={color} />
            </div>
            <div className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider mb-2">
              {label}
            </div>
            <div className="text-3xl font-extrabold tabular-nums mb-1" style={{ color }}>
              {value}
            </div>
            <div className="text-xs text-slate-400">{sub}</div>
          </div>
        ))}
      </div>

      {/* Secondary Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="surface-card p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-500/10 flex items-center justify-center shrink-0">
            <Shield size={20} color="#60a5fa" />
          </div>
          <div>
            <div className="text-xl font-bold text-blue-400 tabular-nums">{vacPct}%</div>
            <div className="text-xs text-slate-300 font-medium">Full Vaccination Coverage</div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {summary.vaccinated.toLocaleString()} complete ·{" "}
              {(total - summary.vaccinated).toLocaleString()} partial/none
            </div>
          </div>
        </div>

        <div className="surface-card p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-pink-500/10 flex items-center justify-center shrink-0">
            <Activity size={20} color="#ec4899" />
          </div>
          <div>
            <div className="text-xl font-bold text-pink-400 tabular-nums">{bfPct}%</div>
            <div className="text-xs text-slate-300 font-medium">Breastfeeding Rate</div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {summary.breastfed.toLocaleString()} children breastfed
            </div>
          </div>
        </div>

        <div className="surface-card p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/10 flex items-center justify-center shrink-0">
            <MapPin size={20} color="#34d399" />
          </div>
          <div>
            <div className="text-xl font-bold text-emerald-400 tabular-nums">
              {summary.districts_covered}
            </div>
            <div className="text-xs text-slate-300 font-medium">Districts Active</div>
            <div className="text-[11px] text-slate-500">Click any district tile below to filter</div>
          </div>
        </div>
      </div>

      {/* Interactive District Tiles */}
      {district === "All" && (data?.districts?.length ?? 0) > 0 && (
        <div className="surface-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Karnataka District Matrix</h2>
              <p className="text-xs text-slate-400">
                Sorted by High Risk concentration — click a tile to scope the entire portal
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {data!.districts.map((d) => {
              const highPct = d.total ? ((d.high / d.total) * 100).toFixed(1) : "0.0";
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
                      {highPct}%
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

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="surface-card p-5 lg:col-span-2">
          <h3 className="text-sm font-semibold text-white">District-wise Risk Distribution</h3>
          <p className="text-xs text-slate-400 mb-4">Aggregated live from Supabase</p>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={distChart}>
              <XAxis dataKey="shortName" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="low" name="Low" fill="#14b8a6" stackId="a" />
              <Bar dataKey="medium" name="Medium" fill="#f59e0b" stackId="a" />
              <Bar dataKey="high" name="High" fill="#ef4444" stackId="a" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="surface-card p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Risk Composition</h3>
            <p className="text-xs text-slate-400 mb-3">Percentage breakdown</p>
          </div>
          <div className="flex flex-col items-center gap-4">
            <ResponsiveContainer width={170} height={170}>
              <PieChart>
                <Pie
                  data={riskPie}
                  cx="50%"
                  cy="50%"
                  innerRadius={48}
                  outerRadius={74}
                  dataKey="value"
                  stroke="none"
                >
                  {riskPie.map((e) => (
                    <Cell key={e.name} fill={e.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v: number) => `${v}%`}
                  contentStyle={{
                    background: "#0b1220",
                    border: "1px solid #334155",
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="w-full space-y-2">
              {riskPie.map(({ name, value, color }) => (
                <div key={name} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-slate-300">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ background: color }} />
                    {name} Risk
                  </span>
                  <span className="font-mono font-bold tabular-nums" style={{ color }}>
                    {value}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="surface-card p-5">
          <h3 className="text-sm font-semibold text-white">Malnutrition Indicators</h3>
          <p className="text-xs text-slate-400 mb-4">Prevalence across active cohort</p>
          <div className="space-y-3">
            {indicators.map(({ name, value, count, color }) => (
              <div key={name}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-300">{name}</span>
                  <span className="font-mono font-bold tabular-nums" style={{ color }}>
                    {count.toLocaleString()} ({value}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{
                      width: `${(value / maxInd) * 100}%`,
                      background: `linear-gradient(90deg, ${color}88, ${color})`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="surface-card p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">
              6-Month Cohort-Anchored Forecast
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Live FastAPI projection anchored to current High ({summary.high}) &amp; Medium ({summary.medium})
            </p>
          </div>
          {forecastSeries.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={forecastSeries}>
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area
                  type="monotone"
                  dataKey="high_predicted"
                  name="High Risk"
                  stroke="#ef4444"
                  fill="#ef444425"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="medium_predicted"
                  name="Medium Risk"
                  stroke="#f59e0b"
                  fill="#f59e0b20"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-48 flex items-center justify-center text-xs text-slate-500">
              Waking ML forecast engine...
            </div>
          )}
          <div className="mt-3 px-3.5 py-2 rounded-xl bg-emerald-500/5 border border-emerald-500/15 flex items-center justify-between text-xs text-emerald-300">
            <span className="flex items-center gap-2">
              <TrendingDown className="w-4 h-4" />
              {forecastSeries[5]
                ? `Projected Month 6 High Risk: ${forecastSeries[5].high_predicted} (${forecastSeries[5].high_lower}–${forecastSeries[5].high_upper})`
                : "6-month horizon tracking"}
            </span>
            <button
              type="button"
              onClick={() => router.push("/dashboard/forecast")}
              className="font-semibold underline hover:text-emerald-200"
            >
              Simulate
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

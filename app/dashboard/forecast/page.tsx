"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ComposedChart,
  Area,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { TrendingDown, AlertTriangle, Search, Sliders } from "lucide-react";
import {
  fetchChildRecords,
  fetchMonthlyRiskSeries,
  fetchOverviewMetrics,
} from "@/lib/supabase-data";
import {
  computeLocalForecastPreview,
  getForecast,
  simulateForecast,
} from "@/lib/ml-api";
import { DEFICIENCIES, isTruthyFlag } from "@/lib/constants";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { DashboardSkeleton } from "@/components/dashboard/Skeletons";

const PAGE_SIZE = 50;

const ChartTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl bg-[#231812] border border-[#3B2A20] px-3.5 py-2.5 text-xs shadow-xl preserve-white">
      <div className="font-semibold text-[#FBF8F3] mb-1">{label}</div>
      {payload.map((p: any) => (
        <div key={p.name} className="flex items-center gap-2 tabular-nums">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ background: p.color && p.color !== "none" ? p.color : "#C89B62" }}
          />
          <span className="text-[#D9CCBD]">{p.name}:</span>
          <span className="text-[#FBF8F3] font-semibold">
            {Array.isArray(p.value) ? `${p.value[0]}–${p.value[1]}` : p.value}
          </span>
        </div>
      ))}
    </div>
  );
};

export default function ForecastPage() {
  const { district, ageBand, districts, openChildDrawer } = useDashboardContext();
  const [tab, setTab] = useState<"High" | "Medium">("High");
  const [chartMetric, setChartMetric] = useState<"high" | "medium">("high");
  const [localDist, setLocalDist] = useState("UseGlobal");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);

  const [poshanBoost, setPoshanBoost] = useState(20);
  const [ironBoost, setIronBoost] = useState(15);

  const effectiveDist = localDist === "UseGlobal" ? district : localDist;

  const { data: overview, isLoading: overLoading } = useQuery({
    queryKey: ["overview", effectiveDist, ageBand],
    queryFn: () => fetchOverviewMetrics(effectiveDist, ageBand),
  });

  const { data: monthlySeries = [] } = useQuery({
    queryKey: ["monthly-risk-series", effectiveDist, ageBand],
    queryFn: () => fetchMonthlyRiskSeries(effectiveDist, ageBand),
    staleTime: 5 * 60 * 1000,
  });

  const currentHigh = overview?.summary?.high ?? 66;
  const currentMed = overview?.summary?.medium ?? 721;
  const obsHigh = monthlySeries.map((r) => r.high_count);
  const obsMed = monthlySeries.map((r) => r.medium_count);

  const { data: fcRes } = useQuery({
    queryKey: ["forecast-base", currentHigh, currentMed, obsHigh.length],
    queryFn: async () => {
      if (obsHigh.length >= 3) {
        const res = await simulateForecast({
          current_high: currentHigh,
          current_medium: currentMed,
          poshan_boost_pct: 0,
          iron_boost_pct: 0,
          steps: 6,
          observed_high_series: obsHigh,
          observed_medium_series: obsMed,
        });
        return {
          forecast: res.baseline,
          model: "EmpiricalCohortTrend",
          source: "growth_visits_calibrated",
          confidence: 91,
        };
      }
      return getForecast(currentHigh, currentMed, 6);
    },
    enabled: Boolean(overview),
    retry: 3,
    retryDelay: 5000,
    placeholderData: () => ({
      forecast: computeLocalForecastPreview(currentHigh, currentMed),
      model: "LocalCohortPreview",
      source: "client_preview_while_ml_wakes",
      confidence: 89,
    }),
  });

  const { data: simRes } = useQuery({
    queryKey: ["forecast-sim", currentHigh, currentMed, poshanBoost, ironBoost, obsHigh.length],
    queryFn: () =>
      simulateForecast({
        current_high: currentHigh,
        current_medium: currentMed,
        poshan_boost_pct: poshanBoost,
        iron_boost_pct: ironBoost,
        steps: 6,
        observed_high_series: obsHigh.length >= 3 ? obsHigh : undefined,
        observed_medium_series: obsMed.length >= 3 ? obsMed : undefined,
      }),
    enabled: Boolean(overview),
    retry: 3,
    retryDelay: 5000,
    placeholderData: () => {
      const base = computeLocalForecastPreview(currentHigh, currentMed);
      const sim = computeLocalForecastPreview(currentHigh, currentMed, poshanBoost, ironBoost);
      return {
        baseline: base,
        simulated: sim,
        high_risk_avoided: Math.max(0, base[5].high_predicted - sim[5].high_predicted),
        medium_risk_avoided: Math.max(0, base[5].medium_predicted - sim[5].medium_predicted),
      };
    },
  });

  const { data: queueData, isLoading: queueLoading } = useQuery({
    queryKey: ["triage-queue", tab, effectiveDist, ageBand, search, page],
    queryFn: () =>
      fetchChildRecords({
        district: effectiveDist,
        age_band: ageBand,
        risk_label: tab,
        search,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      }),
  });

  if (overLoading) return <DashboardSkeleton />;

  const baselineSeries = simRes?.baseline ?? fcRes?.forecast ?? [];
  const simulatedSeries = simRes?.simulated ?? [];

  const mergedChart = baselineSeries.map((pt: any, i: number) => ({
    month: pt.month,
    high_baseline: pt.high_predicted,
    high_simulated: simulatedSeries[i]?.high_predicted ?? pt.high_predicted,
    high_range: [pt.high_lower ?? pt.high_predicted, pt.high_upper ?? pt.high_predicted],
    medium_baseline: pt.medium_predicted,
    medium_simulated: simulatedSeries[i]?.medium_predicted ?? pt.medium_predicted,
    medium_range: [pt.medium_lower ?? pt.medium_predicted, pt.medium_upper ?? pt.medium_predicted],
  }));

  const rows = queueData?.data ?? [];
  const queueTotal = queueData?.count ?? 0;
  const totalPages = Math.ceil(queueTotal / PAGE_SIZE);

  function defList(r: any) {
    return DEFICIENCIES.filter((d) => isTruthyFlag(r[d.key])).map((d) => d.short);
  }

  return (
    <div className="p-4 md:p-6 space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-white">Forecast &amp; Intervention Simulator</h1>
        <p className="text-xs text-slate-400 mt-1">
          Live cohort-anchored 6-month projection + server-paginated High/Medium triage queue ({effectiveDist === "All" ? "Statewide" : effectiveDist})
        </p>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="surface-card p-5">
          <div className="text-[11px] text-slate-400 uppercase font-semibold">Current High Risk</div>
          <div className="text-3xl font-extrabold text-[#A8432E] dark:text-[#D97762] tabular-nums mt-1">
            {currentHigh.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1">Live anchor in active cohort</div>
        </div>
        <div className="surface-card p-5">
          <div className="text-[11px] text-slate-400 uppercase font-semibold">
            Month 6 Baseline vs Intervention
          </div>
          <div className="text-3xl font-extrabold text-[#845E2C] dark:text-[#C89B62] tabular-nums mt-1">
            {baselineSeries[5]?.high_predicted ?? "—"} → {simulatedSeries[5]?.high_predicted ?? "—"}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            80% CI: {baselineSeries[5]?.high_lower ?? "—"}–{baselineSeries[5]?.high_upper ?? "—"}
          </div>
        </div>
        <div className="surface-card p-5">
          <div className="text-[11px] text-slate-400 uppercase font-semibold">
            Estimated Cases Averted
          </div>
          <div className="text-3xl font-extrabold text-[#226048] dark:text-[#52A480] tabular-nums mt-1">
            {simRes ? `${simRes.high_risk_avoided + simRes.medium_risk_avoided}` : "—"}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {simRes?.high_risk_avoided ?? 0} High · {simRes?.medium_risk_avoided ?? 0} Medium over 6m
          </div>
        </div>
      </div>

      {/* What-If Simulator Controls + Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="surface-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-teal-400" />
            <h3 className="text-sm font-semibold text-white">Policy What-If Simulator</h3>
          </div>
          <p className="text-xs text-slate-400">
            Adjust Anganwadi &amp; supplementation scale-up to model projected 6-month risk reduction.
          </p>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="sim-poshan-boost" className="text-slate-300">
                  POSHAN Abhiyaan Outreach Boost
                </label>
                <span className="font-mono font-bold text-teal-300 tabular-nums">+{poshanBoost}%</span>
              </div>
              <input
                id="sim-poshan-boost"
                type="range"
                min={0}
                max={60}
                step={5}
                value={poshanBoost}
                onChange={(e) => setPoshanBoost(parseInt(e.target.value, 10))}
                className="atelier-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="sim-iron-boost" className="text-slate-300">
                  Iron &amp; Vit-A Supplementation Boost
                </label>
                <span className="font-mono font-bold text-amber-300 tabular-nums">+{ironBoost}%</span>
              </div>
              <input
                id="sim-iron-boost"
                type="range"
                min={0}
                max={60}
                step={5}
                value={ironBoost}
                onChange={(e) => setIronBoost(parseInt(e.target.value, 10))}
                className="atelier-slider"
              />
            </div>
          </div>

          <div className="rounded-xl bg-emerald-500/5 border border-emerald-500/15 p-3 text-xs text-emerald-300 flex items-start gap-2">
            <TrendingDown className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Anchored to current live cohort ({currentHigh} High / {currentMed} Medium). Forecast via FastAPI /forecast/simulate.
            </span>
          </div>
        </div>

        <div className="surface-card p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-white">
                {chartMetric === "high" ? "High Risk" : "Medium Risk"} Trajectory: Baseline vs Simulated Policy
              </h3>
              <p className="text-xs text-slate-400">Shaded upper/lower band represents forecast uncertainty</p>
            </div>
            <div className="flex rounded-full border border-[#DFD2C0] dark:border-[#C89B62]/25 bg-[#FAF6EE] dark:bg-[#1B1512] p-0.5 text-[11px]">
              {(["high", "medium"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setChartMetric(m)}
                  className={`px-3 py-1 rounded-full font-medium capitalize transition-colors ${
                    chartMetric === m
                      ? "bg-[#231812] text-[#FBF8F3] dark:bg-[#C89B62] dark:text-[#16110E] preserve-white"
                      : "text-[#6E6055] hover:text-[#231812] dark:text-[#B5A594] dark:hover:text-[#F7F1E7]"
                  }`}
                >
                  {m} Risk
                </button>
              ))}
            </div>
          </div>
          {mergedChart.length > 0 ? (
            <ResponsiveContainer width="100%" height={245}>
              <ComposedChart data={mergedChart} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4DACB" strokeOpacity={0.55} vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
                {chartMetric === "high" ? (
                  <>
                    <Area
                      type="monotone"
                      dataKey="high_range"
                      name="80% Uncertainty Band"
                      legendType="rect"
                      stroke="none"
                      fill="#A67B44"
                      fillOpacity={0.18}
                    />
                    <Line
                      type="monotone"
                      dataKey="high_baseline"
                      name="High Baseline"
                      stroke="#75675C"
                      strokeDasharray="5 4"
                      strokeWidth={2.2}
                      dot={{ r: 2.5, fill: "#75675C" }}
                    />
                    <Line
                      type="monotone"
                      dataKey="high_simulated"
                      name="High w/ Intervention"
                      stroke="#A67B44"
                      strokeWidth={2.8}
                      dot={{ r: 3.5, fill: "#A67B44", stroke: "#FFFFFF", strokeWidth: 1.5 }}
                    />
                  </>
                ) : (
                  <>
                    <Area
                      type="monotone"
                      dataKey="medium_range"
                      name="80% Uncertainty Band"
                      legendType="rect"
                      stroke="none"
                      fill="#A67B44"
                      fillOpacity={0.18}
                    />
                    <Line
                      type="monotone"
                      dataKey="medium_baseline"
                      name="Medium Baseline"
                      stroke="#75675C"
                      strokeDasharray="5 4"
                      strokeWidth={2.2}
                      dot={{ r: 2.5, fill: "#75675C" }}
                    />
                    <Line
                      type="monotone"
                      dataKey="medium_simulated"
                      name="Medium w/ Intervention"
                      stroke="#A67B44"
                      strokeWidth={2.8}
                      dot={{ r: 3.5, fill: "#A67B44", stroke: "#FFFFFF", strokeWidth: 1.5 }}
                    />
                  </>
                )}
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500">
              Loading forecast series from ML engine...
            </div>
          )}
        </div>
      </div>

      {/* Full Paginated Triage Queue (Never truncated at 200!) */}
      <div className="surface-card overflow-hidden">
        <div className="p-5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">
                At-Risk Triage Queue (Full Server Pagination)
              </h3>
              <p className="text-xs text-slate-400">
                Click any child to inspect WHO Z-scores, local SHAP drivers &amp; enroll in schemes
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            {(["High", "Medium"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTab(t);
                  setPage(0);
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  tab === t
                    ? t === "High"
                      ? "bg-[#A8432E] border-[#A8432E] text-[#FBF8F3] dark:bg-[#D97762] dark:border-[#D97762] dark:text-[#16110E] preserve-white"
                      : "bg-[#845E2C] border-[#845E2C] text-[#FBF8F3] dark:bg-[#C89B62] dark:border-[#C89B62] dark:text-[#16110E] preserve-white"
                    : "bg-[#FAF6EE] dark:bg-[#1B1512] border-[#DFD2C0] dark:border-[#C89B62]/20 text-[#54463C] dark:text-[#B5A594]"
                }`}
              >
                {t} Risk ({t === "High" ? currentHigh : currentMed})
              </button>
            ))}
          </div>
        </div>

        <div className="px-5 py-3 border-b border-slate-800/80 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="forecast-triage-search"
              aria-label="Search triage queue by Child ID"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search Child ID..."
              className="input-field w-full rounded-lg pl-8 pr-3 py-1.5 text-xs"
            />
          </div>
          <select
            id="forecast-triage-district"
            aria-label="Filter triage queue by district"
            value={localDist}
            onChange={(e) => {
              setLocalDist(e.target.value);
              setPage(0);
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
          <span className="text-xs text-slate-400 tabular-nums">
            {queueTotal.toLocaleString()} total in queue
          </span>
        </div>

        <div className="overflow-x-auto max-h-[480px]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-950 border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-2.5 px-4">Child ID</th>
                <th className="py-2.5 px-4">Age / Sex</th>
                <th className="py-2.5 px-4">District</th>
                <th className="py-2.5 px-4">Risk</th>
                <th className="py-2.5 px-4">Deficiencies</th>
                <th className="py-2.5 px-4">WHO Z (H/W)</th>
                <th className="py-2.5 px-4">Vaccination</th>
              </tr>
            </thead>
            <tbody>
              {queueLoading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Loading queue...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No children match current filters.
                  </td>
                </tr>
              ) : (
                rows.map((c: any) => {
                  const defs = defList(c);
                  return (
                    <tr
                      key={c.child_id}
                      onClick={() => openChildDrawer(c)}
                      className="table-row-hover border-b border-slate-800/40 cursor-pointer"
                    >
                      <td className="py-2.5 px-4 font-mono font-semibold text-teal-300">
                        {c.child_id}
                      </td>
                      <td className="py-2.5 px-4 text-slate-300 tabular-nums">
                        {c.age_months}m · {c.gender}
                      </td>
                      <td className="py-2.5 px-4 text-slate-300">{c.district}</td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            tab === "High" ? "risk-high" : "risk-medium"
                          }`}
                        >
                          {c.risk_label}
                        </span>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex flex-wrap gap-1">
                          {defs.length === 0 ? (
                            <span className="text-slate-500">None</span>
                          ) : (
                            defs.map((d) => (
                              <span
                                key={d}
                                className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]"
                              >
                                {d}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-300 tabular-nums">
                        {Number(c.haz ?? 0).toFixed(1)} / {Number(c.waz ?? 0).toFixed(1)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-300">{c.vaccination_status || "None"}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Queue Pagination */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-between text-xs">
          <span className="text-slate-400 tabular-nums">
            Page {page + 1} of {Math.max(totalPages, 1)}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="px-3 py-1 rounded-lg bg-slate-800 text-slate-300 disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded-lg bg-slate-800 text-slate-300 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

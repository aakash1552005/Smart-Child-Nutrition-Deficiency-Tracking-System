"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ArrowRight, Download, Plus } from "lucide-react";
import { DEFICIENCIES, escapeCsvCell } from "@/lib/constants";
import { fetchMonthlyRiskSeries, fetchOverviewMetrics } from "@/lib/supabase-data";
import {
  computeLocalForecastPreview,
  getForecast,
  simulateForecast,
} from "@/lib/ml-api";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { ImpactForecastChart, type ForecastSplinePoint } from "@/components/dashboard/ImpactForecastChart";
import { DashboardSkeleton, ErrorBanner } from "@/components/dashboard/Skeletons";

export default function DashboardPage() {
  const router = useRouter();
  const { district, setDistrict, ageBand } = useDashboardContext();

  const [reachPct, setReachPct] = useState<number>(75);
  const [matrixSort, setMatrixSort] = useState<"pct" | "count">("pct");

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
  const currentHigh = summary?.high ?? 66;
  const currentMedium = summary?.medium ?? 721;
  const obsHighSeries = monthlySeries.map((r) => r.high_count);
  const obsMedSeries = monthlySeries.map((r) => r.medium_count);

  const poshanBoost = Math.round(reachPct * 0.6);
  const ironBoost = Math.round(reachPct * 0.45);

  const { data: fcSim } = useQuery({
    queryKey: [
      "overview-spline-sim",
      currentHigh,
      currentMedium,
      poshanBoost,
      ironBoost,
      obsHighSeries.length,
    ],
    queryFn: async () => {
      if (obsHighSeries.length >= 3 || reachPct > 0) {
        return simulateForecast({
          current_high: currentHigh,
          current_medium: currentMedium,
          poshan_boost_pct: poshanBoost,
          iron_boost_pct: ironBoost,
          steps: 6,
          observed_high_series: obsHighSeries.length >= 3 ? obsHighSeries : undefined,
          observed_medium_series: obsMedSeries.length >= 3 ? obsMedSeries : undefined,
        });
      }
      const baseOnly = await getForecast(currentHigh, currentMedium, 6);
      return { baseline: baseOnly.forecast, simulated: baseOnly.forecast };
    },
    enabled: Boolean(summary),
    retry: 2,
    retryDelay: 4000,
    placeholderData: () => ({
      baseline: computeLocalForecastPreview(currentHigh, currentMedium, 0, 0, 6),
      simulated: computeLocalForecastPreview(
        currentHigh,
        currentMedium,
        poshanBoost,
        ironBoost,
        6
      ),
    }),
  });

  const forecastPoints = useMemo<ForecastSplinePoint[]>(() => {
    const base =
      fcSim?.baseline ?? computeLocalForecastPreview(currentHigh, currentMedium, 0, 0, 6);
    const sim =
      fcSim?.simulated ??
      computeLocalForecastPreview(currentHigh, currentMedium, poshanBoost, ironBoost, 6);

    return base.map((pt: any, idx: number) => {
      const simPt = sim[idx] ?? pt;
      const simVal = Number(simPt.high_predicted ?? pt.high_predicted);
      const margin = Math.max(
        2,
        Math.round(
          (Number(pt.high_upper ?? pt.high_predicted) -
            Number(pt.high_lower ?? pt.high_predicted)) /
            2
        )
      );
      return {
        month: String(pt.month).split(" ")[0] ?? pt.month,
        baseline: Number(pt.high_predicted),
        simulated: simVal,
        lower: Math.max(0, simVal - margin),
        upper: simVal + margin,
      };
    });
  }, [fcSim, currentHigh, currentMedium, poshanBoost, ironBoost]);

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
  })).sort((a, b) => b.value - a.value);

  const defScaleMax = Math.max(20, Math.ceil((indicators[0]?.value ?? 16) / 5) * 5);

  const rawDistricts = data?.districts ?? [];
  const sortedMatrix = [...rawDistricts].sort((a, b) => {
    if (matrixSort === "pct") {
      const rateA = a.total ? (a.high + a.medium) / a.total : 0;
      const rateB = b.total ? (b.high + b.medium) / b.total : 0;
      return rateB - rateA || b.high - a.high;
    }
    return b.high + b.medium - (a.high + a.medium) || b.high - a.high;
  });

  const maxDistCount = Math.max(1, ...sortedMatrix.map((d) => d.high + d.medium));
  const maxDistPct = Math.max(
    1,
    ...sortedMatrix.map((d) => (d.total ? ((d.high + d.medium) / d.total) * 100 : 0))
  );

  function exportSummaryCSV() {
    const header = "District,Total,Low,Medium,High,At_Risk_Pct";
    const rows = sortedMatrix.map((d) => {
      const pct = d.total ? (((d.high + d.medium) / d.total) * 100).toFixed(2) : "0.00";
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

  const scopeMonth = new Date().toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8 space-y-5 animate-fade-in">
      {/* Concept 3 Editorial Hero + Open Hairline KPI Strip */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#E4DACB] dark:border-[#C89B62]/20 pb-5 lg:flex-row lg:items-end">
        <div className="space-y-1.5">
          <p className="editorial-eyebrow">
            Integrated Child Development Services · {scopeMonth} ·{" "}
            {district === "All" ? "Karnataka Statewide" : district}
            {ageBand !== "All" ? ` · Ages ${ageBand}` : ""}
          </p>
          <h1 className="font-display text-3xl sm:text-[42px] font-normal leading-[1.06] text-[#231812] dark:text-[#F7F1E7]">
            Every child in care,{" "}
            <span className="italic text-[#845E2C] dark:text-[#C89B62]">
              zero blind spots
            </span>
          </h1>
        </div>

        {/* Right Open-Grid KPI Metrics Separated by Fine Hairlines */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 sm:flex-nowrap">
          <button
            type="button"
            onClick={() => router.push("/dashboard/records")}
            className="text-left group"
          >
            <div className="font-body text-2xl sm:text-3xl font-normal tabular-nums text-[#231812] dark:text-[#F7F1E7] group-hover:text-[#845E2C] transition-colors">
              {total.toLocaleString()}
            </div>
            <div className="text-[11px] text-[#6E6055] dark:text-[#B5A594]">
              Total Tracked
            </div>
          </button>

          <div className="hidden sm:block h-10 w-px bg-[#E4DACB] dark:bg-[#C89B62]/20" />

          <button
            type="button"
            onClick={() => router.push("/dashboard/schemes")}
            className="text-left group"
          >
            <div
              className={`font-body text-2xl sm:text-3xl font-normal tabular-nums transition-colors ${
                intervenedPct >= 75
                  ? "text-[#226048] dark:text-[#52A480]"
                  : "text-[#A8432E] dark:text-[#D97762]"
              }`}
            >
              {intervenedPct}%
            </div>
            <div className="text-[11px] text-[#6E6055] dark:text-[#B5A594]">
              Urgent Care ({highIntervened}/{summary.high})
            </div>
          </button>

          <div className="hidden sm:block h-10 w-px bg-[#E4DACB] dark:bg-[#C89B62]/20" />

          <button
            type="button"
            onClick={() => router.push("/dashboard/records?risk=High")}
            className="text-left group"
          >
            <div className="font-body text-2xl sm:text-3xl font-normal tabular-nums text-[#231812] dark:text-[#F7F1E7] group-hover:text-[#A8432E] transition-colors">
              {highAwaiting.toLocaleString()}
            </div>
            <div className="text-[11px] text-[#6E6055] dark:text-[#B5A594]">
              Awaiting NRC
            </div>
          </button>

          <div className="hidden sm:block h-10 w-px bg-[#E4DACB] dark:bg-[#C89B62]/20" />

          <button
            type="button"
            onClick={() => router.push("/dashboard/records?vaccination=incomplete")}
            className="text-left group"
          >
            <div className="font-body text-2xl sm:text-3xl font-normal tabular-nums text-[#231812] dark:text-[#F7F1E7] group-hover:text-[#845E2C] transition-colors">
              {unvacCount.toLocaleString()}
            </div>
            <div className="text-[11px] text-[#6E6055] dark:text-[#B5A594]">
              Vaccine Gap ({unvacPct}%)
            </div>
          </button>

          <button
            type="button"
            onClick={exportSummaryCSV}
            title="Export Statewide Summary CSV"
            className="ml-auto sm:ml-2 inline-flex items-center gap-1.5 rounded-full border border-[#E4DACB] dark:border-[#C89B62]/25 bg-white dark:bg-[#201915] px-3 py-1.5 text-xs font-medium text-[#231812] dark:text-[#F7F1E7] hover:border-[#A67B44] transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#845E2C] dark:text-[#C89B62]" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Centerpiece 2-Panel Concept 3 Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        {/* Left Crisp Ivory Smooth Spline Forecast Panel */}
        <section className="rounded-2xl border border-[#E4DACB] dark:border-[#C89B62]/20 bg-white dark:bg-[#201915] p-6 shadow-sm lg:col-span-7">
          <ImpactForecastChart
            currentHigh={currentHigh}
            points={forecastPoints}
            reachPct={reachPct}
            onChangeReachPct={setReachPct}
          />
        </section>

        {/* Right Oatmeal Cream Priority & Deficiency Panel */}
        <aside className="rounded-2xl border border-[#E4DACB] dark:border-[#C89B62]/20 bg-[#F4EFE6] dark:bg-[#241C17] p-6 flex flex-col justify-between gap-5 lg:col-span-5">
          {/* Top: District Priority Matrix */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-medium text-[#231812] dark:text-[#F7F1E7]">
                District Priority Matrix
              </h2>
              <div className="flex rounded-full border border-[#DFD2C0] dark:border-[#C89B62]/25 bg-[#FAF6EE] dark:bg-[#1B1512] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMatrixSort("pct")}
                  className={`px-2.5 py-0.5 rounded-full font-medium transition-colors ${
                    matrixSort === "pct"
                      ? "bg-[#231812] text-[#FBF8F3] dark:bg-[#C89B62] dark:text-[#16110E]"
                      : "text-[#6E6055] dark:text-[#B5A594]"
                  }`}
                >
                  % At-Risk
                </button>
                <button
                  type="button"
                  onClick={() => setMatrixSort("count")}
                  className={`px-2.5 py-0.5 rounded-full font-medium transition-colors ${
                    matrixSort === "count"
                      ? "bg-[#231812] text-[#FBF8F3] dark:bg-[#C89B62] dark:text-[#16110E]"
                      : "text-[#6E6055] dark:text-[#B5A594]"
                  }`}
                >
                  Count
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-[168px] overflow-y-auto pr-1">
              {sortedMatrix.map((d) => {
                const atRiskCount = d.high + d.medium;
                const atRiskPct = d.total ? +((atRiskCount / d.total) * 100).toFixed(1) : 0;
                const highShare = atRiskCount > 0 ? (d.high / atRiskCount) * 100 : 0;
                const trackFillPct =
                  matrixSort === "pct"
                    ? Math.max(8, (atRiskPct / maxDistPct) * 100)
                    : Math.max(8, (atRiskCount / maxDistCount) * 100);
                const isSelected = district === d.district;

                return (
                  <button
                    key={d.district}
                    type="button"
                    onClick={() => setDistrict(isSelected ? "All" : d.district)}
                    title={`${d.district}: ${d.high} Urgent, ${d.medium} Watch out of ${d.total}`}
                    className={`w-full grid grid-cols-12 items-center gap-2.5 rounded-lg px-2 py-1 text-left transition-colors ${
                      isSelected
                        ? "bg-[#E9DEC9] dark:bg-[#332721]"
                        : "hover:bg-[#EAE1D2]/70 dark:hover:bg-[#2A201B]"
                    }`}
                  >
                    <span className="col-span-4 truncate text-xs font-medium text-[#231812] dark:text-[#F7F1E7]">
                      {d.district}
                    </span>
                    <div className="col-span-6 h-2.5 rounded-full bg-[#E5DDD0] dark:bg-[#1B1512] overflow-hidden">
                      <div
                        className="h-full rounded-full flex overflow-hidden transition-all duration-500"
                        style={{ width: `${Math.min(100, trackFillPct)}%` }}
                      >
                        <div
                          className="h-full bg-[#231812] dark:bg-[#F7F1E7]"
                          style={{ width: `${Math.max(12, highShare)}%` }}
                        />
                        <div
                          className="h-full bg-[#A8432E] dark:bg-[#D97762] flex-1"
                        />
                      </div>
                    </div>
                    <span className="col-span-2 text-right text-xs font-medium tabular-nums text-[#231812] dark:text-[#F7F1E7]">
                      {matrixSort === "pct" ? `${atRiskPct}%` : atRiskCount}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between text-[10.5px] text-[#75675C] dark:text-[#A69584]">
              <span className="inline-flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#231812] dark:bg-[#F7F1E7]" />
                  Urgent ({summary.high})
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#A8432E] dark:bg-[#D97762]" />
                  Watch ({summary.medium})
                </span>
              </span>
              <span>Click district to filter</span>
            </div>
          </div>

          <div className="border-t border-[#E4DACB] dark:border-[#C89B62]/20" />

          {/* Bottom: Common Deficiencies Prevalence (0-20% Explicit Scale) */}
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-medium text-[#231812] dark:text-[#F7F1E7]">
                Common Deficiencies Prevalence
              </h2>
              <span className="text-[11px] text-[#75675C] dark:text-[#A69584] tabular-nums">
                0–{defScaleMax}% Scale
              </span>
            </div>

            <div className="space-y-2">
              {indicators.map(({ key, name, value, count }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => router.push(`/dashboard/records?deficiency=${key}`)}
                  className="w-full grid grid-cols-12 items-center gap-2 text-left group rounded px-1 py-0.5 hover:bg-[#EAE1D2]/60 dark:hover:bg-[#2A201B] transition-colors"
                >
                  <span className="col-span-4 truncate text-xs text-[#54463C] dark:text-[#D9CCBD] group-hover:text-[#231812]">
                    {name}
                  </span>
                  <div className="col-span-5 h-2 rounded-full bg-[#E5DDD0] dark:bg-[#1B1512] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#B88940] group-hover:bg-[#845E2C] transition-all duration-500"
                      style={{
                        width: `${Math.min(100, Math.max(value > 0 ? 3 : 0, (value / defScaleMax) * 100))}%`,
                      }}
                    />
                  </div>
                  <span className="col-span-3 text-right text-[11px] tabular-nums text-[#231812] dark:text-[#F7F1E7]">
                    <strong>{value}%</strong>{" "}
                    <span className="text-[#75675C] dark:text-[#A69584]">· {count}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => router.push("/dashboard/records?risk=High")}
            className="btn-primary flex w-full items-center justify-center gap-2 rounded-lg py-3 text-xs uppercase tracking-[0.16em]"
          >
            Inspect Priority Records
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </aside>
      </div>

      {/* Subtle Secondary Operational Strip (Clinical & Immunization Coverage) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[#E4DACB] dark:border-[#C89B62]/20 bg-white dark:bg-[#201915] px-5 py-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium uppercase tracking-[0.12em] text-[#75675C] dark:text-[#A69584]">
              Cohort Risk Split
            </span>
            <span className="tabular-nums text-[#231812] dark:text-[#F7F1E7] font-medium">
              {total.toLocaleString()} total
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#EFEAE2] dark:bg-[#1B1512] overflow-hidden flex">
            <div className="h-full bg-[#226048]" style={{ width: `${lowPct}%` }} />
            <div className="h-full bg-[#B88940]" style={{ width: `${medPct}%` }} />
            <div className="h-full bg-[#A8432E]" style={{ width: `${highPct}%` }} />
          </div>
          <div className="flex flex-wrap items-center justify-between text-[11px] text-[#54463C] dark:text-[#D9CCBD] tabular-nums">
            <span>Healthy {lowPct}% ({summary.low.toLocaleString()})</span>
            <span>Watch {medPct}%</span>
            <span className="font-semibold text-[#A8432E] dark:text-[#D97762]">
              Urgent {highPct}%
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-[#E4DACB] dark:border-[#C89B62]/20 bg-white dark:bg-[#201915] px-5 py-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium uppercase tracking-[0.12em] text-[#75675C] dark:text-[#A69584]">
              Immunization &amp; Schemes
            </span>
            <span className="font-semibold text-[#231812] dark:text-[#F7F1E7] tabular-nums">
              {vacPct}% Immunized
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#EFEAE2] dark:bg-[#1B1512] overflow-hidden flex">
            <div className="h-full bg-[#845E2C]" style={{ width: `${vacPct}%` }} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#54463C] dark:text-[#D9CCBD] tabular-nums">
            <span>Breastfeeding {bfPct}%</span>
            <span>POSHAN {poshanPct}%</span>
            <button
              type="button"
              onClick={() => router.push("/dashboard/records?vaccination=incomplete")}
              className="font-medium text-[#845E2C] dark:text-[#C89B62] hover:underline"
            >
              Follow-up {unvacCount.toLocaleString()} →
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[#E4DACB] dark:border-[#C89B62]/20 bg-[#F4EFE6] dark:bg-[#241C17] px-5 py-4 flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium uppercase tracking-[0.12em] text-[#75675C] dark:text-[#A69584]">
              Clinical Field Entry
            </div>
            <div className="text-sm font-medium text-[#231812] dark:text-[#F7F1E7] tabular-nums">
              {highIntervened} in NRC/ICDS ·{" "}
              <span className="text-[#A8432E] dark:text-[#D97762]">
                {highAwaiting} awaiting care
              </span>
            </div>
            <div className="text-[11px] text-[#6E6055] dark:text-[#B5A594]">
              Offline-ready WHO LMS + MUAC assessment
            </div>
          </div>
          <button
            type="button"
            onClick={() => router.push("/dashboard/risk")}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-[#231812] dark:border-[#C89B62] bg-white dark:bg-[#201915] px-3 py-2 text-xs font-medium text-[#231812] dark:text-[#F7F1E7] hover:bg-[#EDE3D4] dark:hover:bg-[#2A201B] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            New Check
          </button>
        </div>
      </div>
    </div>
  );
}

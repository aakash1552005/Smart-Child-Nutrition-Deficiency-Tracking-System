"use client";

import { useQuery } from "@tanstack/react-query";
import { Brain, TrendingUp, AlertTriangle, Activity, CheckCircle2, Layers } from "lucide-react";
import { getInsights } from "@/lib/ml-api";
import { fetchDeficiencyMatrix, fetchOverviewMetrics, fetchSchemeCoverage } from "@/lib/supabase-data";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { DEFICIENCIES } from "@/lib/constants";
import { DashboardSkeleton, ErrorBanner } from "@/components/dashboard/Skeletons";

export default function InsightsPage() {
  const { district, ageBand } = useDashboardContext();

  const {
    data: ml,
    isLoading: mlLoading,
    isError: mlError,
    error: mlErrObj,
    refetch: refetchMl,
  } = useQuery({
    queryKey: ["ml-insights"],
    queryFn: getInsights,
    retry: 0,
  });

  const { data: overview } = useQuery({
    queryKey: ["overview", district, ageBand],
    queryFn: () => fetchOverviewMetrics(district, ageBand),
  });

  const { data: defMatrix } = useQuery({
    queryKey: ["deficiency-matrix", district, ageBand],
    queryFn: () => fetchDeficiencyMatrix(district, ageBand),
  });

  const { data: schemes } = useQuery({
    queryKey: ["schemes", district],
    queryFn: () => fetchSchemeCoverage(district),
  });

  if (mlLoading) return <DashboardSkeleton />;

  const acc = ml?.model_accuracy;
  const det = ml?.detector_details ?? {};
  const shap = ml?.shap_top_features ?? [];
  const maxShap = Math.max(...shap.map((s: any) => Number(s.importance || 0)), 0.01);

  const summary = overview?.summary;
  const topDistricts = (overview?.districts ?? []).slice(0, 3);
  const totalChildren = summary?.total ?? 0;

  const topDef = DEFICIENCIES.map((d) => ({
    label: d.label,
    count: Number(defMatrix?.counts?.[d.key] ?? 0),
  })).sort((a, b) => b.count - a.count)[0];

  const modelRows = [
    {
      key: "risk_classifier",
      label: "Risk Ensemble (XGBoost + LightGBM + RF)",
      val: acc?.risk_classifier,
      sub: `Macro-F1: ${ml?.risk_metrics?.macro_f1 ?? "—"}% · ROC-AUC: ${ml?.risk_metrics?.roc_auc ?? "—"}%`,
      color: "#226048",
    },
    {
      key: "stunting_detector",
      label: "Stunting Detector (WHO HAZ)",
      val: acc?.stunting_detector,
      sub: det.stunting_detector ? `F1: ${det.stunting_detector.f1}% · AUC: ${det.stunting_detector.roc_auc}%` : "",
      color: "#A8432E",
    },
    {
      key: "wasting_detector",
      label: "Wasting Detector (WHO WHZ)",
      val: acc?.wasting_detector,
      sub: det.wasting_detector ? `F1: ${det.wasting_detector.f1}% · AUC: ${det.wasting_detector.roc_auc}%` : "",
      color: "#B95D3A",
    },
    {
      key: "underweight_detector",
      label: "Underweight Detector (WHO WAZ)",
      val: acc?.underweight_detector,
      sub: det.underweight_detector ? `F1: ${det.underweight_detector.f1}% · AUC: ${det.underweight_detector.roc_auc}%` : "",
      color: "#54463C",
    },
    {
      key: "protein_detector",
      label: "Protein Deficiency Screener",
      val: acc?.protein_detector,
      sub: det.protein_detector ? `F1: ${det.protein_detector.f1}% · AUC: ${det.protein_detector.roc_auc}%` : "",
      color: "#9A6D38",
    },
    {
      key: "zinc_detector",
      label: "Zinc Deficiency Screener",
      val: acc?.zinc_detector,
      sub: det.zinc_detector ? `F1: ${det.zinc_detector.f1}% · AUC: ${det.zinc_detector.roc_auc}%` : "",
      color: "#75675C",
    },
    {
      key: "vitamin_a_detector",
      label: "Vitamin A Deficiency Screener",
      val: acc?.vitamin_a_detector,
      sub: det.vitamin_a_detector ? `F1: ${det.vitamin_a_detector.f1}% · AUC: ${det.vitamin_a_detector.roc_auc}%` : "",
      color: "#A67B44",
    },
    {
      key: "iron_detector",
      label: "Iron Deficiency Screener",
      val: acc?.iron_detector,
      sub: det.iron_detector ? `F1: ${det.iron_detector.f1}% · AUC: ${det.iron_detector.roc_auc}%` : "",
      color: "#845E2C",
    },
  ];

  const dynamicNarratives = [
    {
      title: "Highest High-Risk District Burden",
      color: "#ef4444",
      icon: AlertTriangle,
      desc: topDistricts.length
        ? `${summary?.high ?? 0} High-Risk cases across ${totalChildren.toLocaleString()} records. Top priority districts: ${topDistricts
            .map((d) => `${d.district} (${d.high})`)
            .join(", ")}.`
        : "No high-risk concentration data available for the active filter.",
    },
    {
      title: "Most Prevalent Clinical Condition",
      color: "#ec4899",
      icon: Activity,
      desc: topDef
        ? `${topDef.label} is currently the #1 condition (${topDef.count.toLocaleString()} affected children, ${
            totalChildren ? ((topDef.count / totalChildren) * 100).toFixed(1) : 0
          }% prevalence). ${defMatrix?.totals?.three_plus_def ?? 0} children show 3+ concurrent deficiencies.`
        : "Awaiting live deficiency matrix.",
    },
    {
      title: "Live Welfare Scheme Coverage Gap",
      color: "#f59e0b",
      icon: Layers,
      desc: schemes
        ? `${schemes.unenrolled_all.toLocaleString()} of ${schemes.total.toLocaleString()} children (${
            schemes.total ? ((schemes.unenrolled_all / schemes.total) * 100).toFixed(1) : 0
          }%) are currently unenrolled in POSHAN, ICDS, and Mid-Day Meal combined.`
        : "Awaiting live scheme coverage RPC.",
    },
    {
      title: "Top Global TreeSHAP Risk Driver",
      color: "#14b8a6",
      icon: Brain,
      desc: shap[0]
        ? `Holdout TreeSHAP analysis ranks "${String(shap[0].feature).replace(/_/g, " ")}" as the #1 driver (mean |SHAP| ${shap[0].importance}), followed by "${String(
            shap[1]?.feature ?? "income"
          ).replace(/_/g, " ")}".`
        : "Evaluating global SHAP attribution.",
    },
  ];

  return (
    <div className="p-4 md:p-6 space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">AI Insights &amp; Model Telemetry</h1>
          <p className="text-xs text-slate-400 mt-1">
            Calibrated holdout evaluation ({ml?.holdout_rows ?? 1000} unseen test records) + live Supabase synthesis
          </p>
        </div>
        {!mlError && ml ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-emerald-500/10 border border-emerald-500/25 text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5" /> FastAPI Telemetry Live
          </span>
        ) : null}
      </div>

      {mlError && (
        <ErrorBanner
          title="ML Engine Waking / Unreachable"
          message={(mlErrObj as Error)?.message || "Could not reach /insights on Render."}
          onRetry={() => refetchMl()}
        />
      )}

      {/* Top KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          {
            label: "Active Models",
            value: ml?.models_active ?? 8,
            icon: Brain,
            color: "#226048",
            sub: "Calibrated XGB+LGBM+RF + 7 Detectors",
          },
          {
            label: "Risk Ensemble Accuracy",
            value: acc?.risk_classifier ? `${acc.risk_classifier}%` : "—",
            icon: Activity,
            color: "#845E2C",
            sub: `Weighted F1: ${ml?.risk_metrics?.weighted_f1 ?? "—"}%`,
          },
          {
            label: "Mean Suite Accuracy",
            value: acc?.average ? `${acc.average}%` : "—",
            icon: TrendingUp,
            color: "#A67B44",
            sub: "Across all 8 trained models",
          },
        ].map(({ label, value, icon: Icon, color, sub }) => (
          <div key={label} className="surface-card p-5 space-y-2">
            <div className="flex items-center gap-2.5">
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center"
                style={{ background: `${color}20` }}
              >
                <Icon size={17} color={color} />
              </div>
              <span className="text-xs text-slate-400 font-medium">{label}</span>
            </div>
            <div className="text-3xl font-extrabold tabular-nums" style={{ color }}>
              {value}
            </div>
            <div className="text-[11px] text-slate-400">{sub}</div>
          </div>
        ))}
      </div>

      {/* All 8 Models Transparency Breakdown */}
      <div className="surface-card p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-white">
            Full 8-Model Holdout Evaluation Breakdown
          </h3>
          <p className="text-xs text-slate-400">
            Includes Accuracy, F1, and ROC-AUC on unseen test split (anthropometry vs blood-screened micronutrients)
          </p>
        </div>
        <div className="space-y-3">
          {modelRows.map((m) => (
            <div key={m.key}>
              <div className="flex flex-wrap justify-between items-center gap-2 text-xs mb-1">
                <span className="text-slate-200 font-medium">{m.label}</span>
                <div className="flex items-center gap-3">
                  {m.sub && <span className="text-[11px] text-slate-400 font-mono">{m.sub}</span>}
                  <span className="font-bold tabular-nums" style={{ color: m.color }}>
                    {typeof m.val === "number" ? `${m.val}%` : "—"}
                  </span>
                </div>
              </div>
              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{ width: `${m.val ?? 0}%`, background: m.color }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Global TreeSHAP Features */}
      {shap.length > 0 && (
        <div className="surface-card p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Global Feature Attribution (TreeSHAP Mean |Impact|)
            </h3>
            <p className="text-xs text-slate-400">
              Computed across 1,000 unseen holdout samples by XGBoost TreeSHAP
            </p>
          </div>
          <div className="space-y-2.5">
            {shap.map((f: any, idx: number) => (
              <div key={f.feature}>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span className="text-slate-300 capitalize">
                    <span className="font-mono text-slate-500 mr-2">#{idx + 1}</span>
                    {String(f.feature).replace(/_/g, " ")}
                  </span>
                  <span className="font-mono font-semibold text-teal-300 tabular-nums">
                    {f.importance}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-teal-600 to-teal-400"
                    style={{ width: `${Math.min(100, (f.importance / maxShap) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Computed Intelligence Narrative Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {dynamicNarratives.map(({ title, color, icon: Icon, desc }) => (
          <div
            key={title}
            className="surface-card p-5 flex items-start gap-3.5"
            style={{ borderLeft: `3px solid ${color}` }}
          >
            <div
              className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
              style={{ background: `${color}1f` }}
            >
              <Icon size={17} color={color} />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-white mb-1">{title}</h4>
              <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

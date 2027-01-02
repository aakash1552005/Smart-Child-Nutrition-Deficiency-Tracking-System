"use client";

import { useQuery } from "@tanstack/react-query";
import {
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  Radar,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
} from "recharts";
import { Microscope, AlertTriangle, Trophy, Layers } from "lucide-react";
import { DEFICIENCIES } from "@/lib/constants";
import { fetchDeficiencyMatrix } from "@/lib/supabase-data";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { DashboardSkeleton, ErrorBanner } from "@/components/dashboard/Skeletons";

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl bg-slate-950/95 border border-slate-700/80 px-3 py-2 text-xs shadow-xl">
      <div className="text-white font-semibold mb-1">{label}</div>
      {payload.map((p: any) => (
        <div key={p.name} className="text-slate-300 tabular-nums">
          {p.name}: <span className="text-white font-bold">{p.value}%</span>
        </div>
      ))}
    </div>
  );
};

export default function DeficiencyPage() {
  const { district, ageBand, setDistrict } = useDashboardContext();

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["deficiency-matrix", district, ageBand],
    queryFn: () => fetchDeficiencyMatrix(district, ageBand),
  });

  if (isLoading) return <DashboardSkeleton />;
  if (isError || !data) {
    return (
      <ErrorBanner
        message={(error as Error)?.message || "Could not load deficiency analytics."}
        onRetry={() => refetch()}
      />
    );
  }

  const total = data.totals.total_children || 0;
  const n = total || 1;

  const ranked = DEFICIENCIES.map((def) => {
    const count = Number(data.counts[def.key] ?? 0);
    const pct = +((count / n) * 100).toFixed(1);
    const hotspots = data.hotspots[def.key] ?? [];
    return {
      ...def,
      count,
      pct,
      hotspots,
    };
  })
    .sort((a, b) => b.count - a.count)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));

  const maxCount = Math.max(...ranked.map((d) => d.count), 1);
  const totalCases = ranked.reduce((sum, d) => sum + d.count, 0);
  const radarData = ranked.map((d) => ({ subject: d.short, value: d.pct }));
  const barData = ranked.map((d) => ({ subject: d.short, value: d.pct }));
  const maxPct = Math.max(...ranked.map((d) => d.pct), 5);

  return (
    <div className="p-4 md:p-6 space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-white">Deficiency Detection Matrix</h1>
          <p className="text-xs text-slate-400 mt-1 tabular-nums">
            Live clinical &amp; micronutrient prevalence across {total.toLocaleString()} children (
            {district === "All" ? "Statewide" : district} · {ageBand})
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800/80 border border-slate-700 text-[11px] font-mono text-slate-300 self-start">
          Baseline Snapshot · Real Hotspots
        </span>
      </div>

      {/* Co-Morbidity Burden Strip */}
      <div className="surface-card p-5">
        <div className="flex items-center gap-2 mb-3">
          <Layers className="w-4 h-4 text-teal-400" />
          <h2 className="text-sm font-semibold text-white">
            Multi-Deficiency Co-Morbidity Overlap
          </h2>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              label: "Zero Deficiencies",
              val: data.totals.zero_def,
              color: "#226048",
              sub: "Routine ICDS follow-up",
            },
            {
              label: "Single Deficiency",
              val: data.totals.one_def,
              color: "#845E2C",
              sub: "Targeted supplementation",
            },
            {
              label: "Dual Co-Morbidity (2)",
              val: data.totals.two_def,
              color: "#A67B44",
              sub: "Priority diet + IFA plan",
            },
            {
              label: "Severe Cluster (3+)",
              val: data.totals.three_plus_def,
              color: "#A8432E",
              sub: "Immediate medical review",
            },
          ].map((c) => (
            <div
              key={c.label}
              className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5"
            >
              <div className="text-[11px] text-slate-400">{c.label}</div>
              <div className="text-2xl font-extrabold tabular-nums mt-1" style={{ color: c.color }}>
                {c.val.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {total ? `${((c.val / total) * 100).toFixed(1)}% · ${c.sub}` : c.sub}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="surface-card p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Deficiency Radar</h3>
          <ResponsiveContainer width="100%" height={260}>
            <RadarChart data={radarData}>
              <PolarGrid stroke="rgba(132,94,44,0.18)" />
              <PolarAngleAxis dataKey="subject" tick={{ fontSize: 11, fill: "#75675C" }} />
              <Radar
                name="Prevalence %"
                dataKey="value"
                stroke="#A67B44"
                fill="#A67B44"
                fillOpacity={0.2}
                strokeWidth={2.2}
              />
              <Tooltip
                formatter={(v: number) => `${v}%`}
                contentStyle={{
                  background: "var(--bg-surface, #ffffff)",
                  border: "1px solid var(--border-subtle, #e4dacb)",
                  borderRadius: 10,
                  fontSize: 12,
                  color: "var(--text-primary, #231812)",
                }}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>

        <div className="surface-card p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Prevalence Breakdown</h3>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={barData} layout="vertical">
              <XAxis type="number" tick={{ fontSize: 10 }} domain={[0, maxPct + 2]} />
              <YAxis type="category" dataKey="subject" tick={{ fontSize: 11 }} width={85} />
              <Tooltip content={<CustomTooltip />} />
              <Bar dataKey="value" name="Prevalence" fill="#A67B44" radius={[0, 5, 5, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Top 4 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {ranked.slice(0, 4).map((d) => (
          <div
            key={d.key}
            className="surface-card p-4"
            style={{ borderLeft: `3px solid ${d.color}` }}
          >
            <div className="flex items-center justify-between mb-2">
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                style={{ background: `${d.color}20` }}
              >
                <Microscope size={15} color={d.color} />
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-medium capitalize">
                {d.category}
              </span>
            </div>
            <div className="text-2xl font-bold tabular-nums" style={{ color: d.color }}>
              {d.count.toLocaleString()}
            </div>
            <div className="text-xs text-slate-300 mt-0.5 mb-2">{d.label}</div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden mb-1.5">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.max(d.pct > 0 ? 2 : 0, Math.min(100, d.pct))}%`, background: d.color }}
              />
            </div>
            <div className="text-[11px] text-slate-400 tabular-nums">{d.pct}% prevalence</div>
          </div>
        ))}
      </div>

      {/* Ranked Priority Matrix */}
      <div className="surface-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-base font-bold text-white">Deficiency Priority Ranking</h2>
              <p className="text-xs text-slate-400">
                Top hotspots computed dynamically from live Supabase records (click any hotspot to filter)
              </p>
            </div>
          </div>
          <span className="text-xs text-slate-400 tabular-nums">
            {totalCases.toLocaleString()} total condition flags
          </span>
        </div>

        <div className="space-y-3">
          {ranked.map((d) => (
            <div
              key={d.key}
              className="rounded-xl bg-slate-900/60 border border-slate-800 p-4 space-y-3"
              style={{ borderLeft: `3px solid ${d.color}` }}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 font-extrabold text-sm tabular-nums"
                    style={{
                      background: `${d.color}18`,
                      border: `1px solid ${d.color}40`,
                      color: d.color,
                    }}
                  >
                    #{d.rank}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white">{d.label}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 capitalize">
                        {d.category}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {d.hotspots.length > 0 ? (
                        d.hotspots.map((hs) => (
                          <button
                            key={hs.district}
                            type="button"
                            onClick={() => setDistrict(hs.district)}
                            className="text-[11px] text-slate-300 bg-slate-800/80 hover:bg-teal-500/20 hover:text-teal-200 px-2.5 py-0.5 rounded-md tabular-nums"
                          >
                            {hs.district} ({hs.count})
                          </button>
                        ))
                      ) : (
                        <span className="text-xs text-slate-500">No district hotspots in filter</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="sm:text-right shrink-0 min-w-[130px]">
                  <div className="text-2xl font-extrabold tabular-nums" style={{ color: d.color }}>
                    {d.count.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums mb-1.5">
                    children ({d.pct}%)
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${(d.count / maxCount) * 100}%`,
                        background: d.color,
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2.5 border-t border-slate-800/80 flex items-center gap-2 text-xs text-slate-400">
                <AlertTriangle size={13} color={d.color} className="shrink-0" />
                <span>
                  <strong style={{ color: d.color }}>Recommended protocol:</strong> {d.action}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

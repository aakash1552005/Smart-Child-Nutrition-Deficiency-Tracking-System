"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Table as TableIcon } from "lucide-react";

export interface ForecastSplinePoint {
  month: string;
  baseline: number;
  simulated: number;
  lower: number;
  upper: number;
}

interface ImpactForecastChartProps {
  currentHigh: number;
  points: ForecastSplinePoint[];
  reachPct: number;
  onChangeReachPct: (val: number) => void;
}

function buildNiceTicks(rawMin: number, rawMax: number): {
  ticks: number[];
  yMin: number;
  yMax: number;
} {
  const safeMin = Math.max(0, rawMin);
  const safeMax = Math.max(safeMin + 12, rawMax);
  const span = safeMax - safeMin;
  const roughStep = Math.max(2, span / 4);
  const step = roughStep <= 5 ? 5 : roughStep <= 10 ? 10 : roughStep <= 20 ? 20 : Math.ceil(roughStep / 10) * 10;

  const yMin = Math.max(0, Math.floor(safeMin / step) * step - step);
  const yMax = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  for (let v = yMin; v <= yMax + 0.1; v += step) {
    ticks.push(Math.round(v));
  }
  return { ticks, yMin, yMax };
}

function buildSplineCommands(coords: Array<{ x: number; y: number }>): string {
  if (coords.length < 2) return "";
  let d = "";
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function smoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return "";
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}${buildSplineCommands(coords)}`;
}

function buildSmoothBandPath(
  upperCoords: Array<{ x: number; y: number }>,
  lowerCoords: Array<{ x: number; y: number }>
): string {
  if (upperCoords.length === 0 || lowerCoords.length === 0) return "";
  const upperCmds = buildSplineCommands(upperCoords);
  const lowerReversed = [...lowerCoords].reverse();
  const lowerCmds = buildSplineCommands(lowerReversed);
  const uStart = upperCoords[0];
  const lStart = lowerReversed[0];
  return `M ${uStart.x.toFixed(1)} ${uStart.y.toFixed(1)}${upperCmds} L ${lStart.x.toFixed(1)} ${lStart.y.toFixed(1)}${lowerCmds} Z`;
}

export function ImpactForecastChart({
  currentHigh,
  points,
  reachPct,
  onChangeReachPct,
}: ImpactForecastChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showBand, setShowBand] = useState(true);
  const [showTable, setShowTable] = useState(false);

  const series = useMemo<ForecastSplinePoint[]>(() => {
    const startPoint: ForecastSplinePoint = {
      month: "Now",
      baseline: currentHigh,
      simulated: currentHigh,
      lower: currentHigh,
      upper: currentHigh,
    };
    return [startPoint, ...points];
  }, [currentHigh, points]);

  const chart = useMemo(() => {
    const width = 660;
    const height = 278;
    const padL = 42;
    const padR = 24;
    const padT = 30;
    const padB = 34;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    const allVals = series.flatMap((p) =>
      showBand ? [p.baseline, p.simulated, p.lower, p.upper] : [p.baseline, p.simulated]
    );
    const { ticks, yMin, yMax } = buildNiceTicks(Math.min(...allVals), Math.max(...allVals));

    const toX = (idx: number) =>
      padL + (idx / Math.max(1, series.length - 1)) * innerW;
    const toY = (val: number) =>
      padT + ((yMax - val) / Math.max(1, yMax - yMin)) * innerH;

    const simCoords = series.map((p, i) => ({ x: toX(i), y: toY(p.simulated) }));
    const baseCoords = series.map((p, i) => ({ x: toX(i), y: toY(p.baseline) }));
    const upperCoords = series.map((p, i) => ({ x: toX(i), y: toY(p.upper) }));
    const lowerCoords = series.map((p, i) => ({ x: toX(i), y: toY(p.lower) }));

    const activeIdx =
      hoveredIdx !== null && hoveredIdx < series.length ? hoveredIdx : series.length - 1;
    const activePt = series[activeIdx];
    const lastPt = series[series.length - 1];
    const reductionPct =
      currentHigh > 0
        ? Math.round(((currentHigh - activePt.simulated) / currentHigh) * 100)
        : 0;

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      gridTicks: ticks.map((v) => ({ val: v, y: toY(v) })),
      simPath: smoothPath(simCoords),
      basePath: smoothPath(baseCoords),
      bandPath: buildSmoothBandPath(upperCoords, lowerCoords),
      coords: series.map((p, i) => ({
        ...p,
        idx: i,
        x: toX(i),
        ySim: toY(p.simulated),
        yBase: toY(p.baseline),
      })),
      activeIdx,
      activePt,
      lastPt,
      reductionPct,
      innerW,
    };
  }, [series, hoveredIdx, showBand, currentHigh]);

  const activeCoord = chart.coords[chart.activeIdx];
  const tooltipText =
    chart.activeIdx === series.length - 1 && reachPct > 0
      ? `Peak Reduction · ${chart.reductionPct > 0 ? `-${chart.reductionPct}%` : "0%"} Urgent (${chart.activePt.simulated})`
      : `${chart.activePt.month} · ${chart.activePt.simulated} Urgent (vs ${chart.activePt.baseline})`;

  const boxW = Math.max(176, Math.round(tooltipText.length * 6.4 + 26));
  const tipX = activeCoord
    ? Math.min(chart.width - boxW - 4, Math.max(chart.padL + 4, activeCoord.x - boxW / 2))
    : chart.padL;
  const tipY = activeCoord
    ? Math.min(chart.height - chart.padB - 32, Math.max(4, activeCoord.ySim - 34))
    : 8;

  return (
    <div className="flex flex-col justify-between h-full space-y-4">
      {/* Header + Interactive Reach Slider (Concept 3 style) */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-medium tracking-tight text-[#231812] dark:text-[#F7F1E7]">
            6-Month POSHAN &amp; IFA Impact Forecast
          </h2>
          <p className="text-xs text-[#6E6055] dark:text-[#B5A594] mt-0.5">
            Projected urgent cases under scaled Anganwadi nutrition reach vs. status quo baseline.
          </p>
        </div>

        <div className="sm:w-60 shrink-0 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="overview-reach-slider"
              className="font-medium text-[#54463C] dark:text-[#D9CCBD]"
            >
              Simulate IFA &amp; POSHAN Reach:
            </label>
            <span className="font-semibold tabular-nums text-[#231812] dark:text-[#C89B62]">
              {reachPct}%
            </span>
          </div>
          <input
            id="overview-reach-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={reachPct}
            onChange={(e) => onChangeReachPct(Number(e.target.value))}
            className="atelier-slider"
          />
        </div>
      </div>

      {/* Smooth Bezier Spline Canvas */}
      <div className="relative">
        <svg
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          className="h-auto w-full overflow-visible select-none"
          role="img"
          aria-label={`6-month urgent cases spline forecast showing reduction from ${currentHigh} to ${chart.lastPt?.simulated ?? currentHigh} under ${reachPct}% POSHAN and Iron supplementation reach`}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Subtle Horizontal Gridlines */}
          {chart.gridTicks.map((t) => (
            <g key={t.val}>
              <line
                x1={chart.padL}
                x2={chart.width - chart.padR}
                y1={t.y}
                y2={t.y}
                stroke="#EFEAE2"
                strokeOpacity={0.85}
                strokeWidth={1}
              />
              <text
                x={chart.padL - 8}
                y={t.y + 4}
                textAnchor="end"
                className="fill-[#75675C] dark:fill-[#B5A594] font-sans text-[11px] tabular-nums"
              >
                {t.val}
              </text>
            </g>
          ))}

          {/* Shaded Honey-Cream 80% CI Band */}
          {showBand && <path d={chart.bandPath} fill="#B88940" fillOpacity={0.14} />}

          {/* Dashed Chestnut Baseline */}
          <path
            d={chart.basePath}
            fill="none"
            stroke="#75675C"
            strokeWidth={2}
            strokeDasharray="5 4"
          />

          {/* Primary Caramel-Brass Intervention Curve */}
          <path
            d={chart.simPath}
            fill="none"
            stroke="#A67B44"
            strokeWidth={2.75}
            strokeLinecap="round"
          />

          {/* Clean Inline Curve Labels (avoid clutter, match Concept 3) */}
          {chart.coords.length > 3 && (
            <>
              <text
                x={chart.coords[chart.coords.length - 1].x - 4}
                y={Math.max(chart.padT + 10, chart.coords[chart.coords.length - 1].yBase - 10)}
                textAnchor="end"
                className="fill-[#75675C] dark:fill-[#B5A594] font-sans text-[10.5px] font-medium"
              >
                Status Quo Baseline
              </text>
              {showBand && (
                <text
                  x={chart.coords[Math.floor(chart.coords.length * 0.65)].x}
                  y={chart.coords[Math.floor(chart.coords.length * 0.65)].ySim - 22}
                  textAnchor="middle"
                  className="fill-[#845E2C] dark:fill-[#C89B62] font-sans text-[10px] font-medium opacity-80"
                >
                  80% CI
                </text>
              )}
              <text
                x={chart.coords[Math.floor(chart.coords.length * 0.48)].x - 10}
                y={Math.min(
                  chart.height - chart.padB - 10,
                  chart.coords[Math.floor(chart.coords.length * 0.48)].ySim + 24
                )}
                textAnchor="middle"
                className="fill-[#845E2C] dark:fill-[#C89B62] font-sans text-[10.5px] font-medium"
              >
                With POSHAN + Iron Intervention
              </text>
            </>
          )}

          {/* Hover Vertical Guide */}
          {activeCoord && (
            <line
              x1={activeCoord.x}
              x2={activeCoord.x}
              y1={chart.padT}
              y2={chart.height - chart.padB}
              stroke="#845E2C"
              strokeWidth={1.25}
              strokeDasharray="3 3"
              opacity={0.55}
            />
          )}

          {/* Interactive Hit Regions + Active Tooltip */}
          {chart.coords.map((pt) => (
            <g
              key={pt.month}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(pt.idx)}
            >
              <rect
                x={pt.x - chart.innerW / Math.max(2, series.length * 2)}
                y={chart.padT}
                width={chart.innerW / Math.max(1, series.length)}
                height={chart.height - chart.padT - chart.padB}
                fill="transparent"
              />
              {pt.idx === chart.activeIdx && (
                <circle
                  cx={pt.x}
                  cy={pt.ySim}
                  r={5.5}
                  fill="#A67B44"
                  stroke="#FFFFFF"
                  strokeWidth={2.5}
                />
              )}
            </g>
          ))}

          {/* Floating Dark Espresso Callout Pill */}
          {activeCoord && (
            <g transform={`translate(${tipX}, ${tipY})`}>
              <rect width={boxW} height={24} rx={5} fill="#231812" />
              <text
                x={boxW / 2}
                y={15.5}
                textAnchor="middle"
                className="fill-[#FBF8F3] font-sans text-[11px] font-medium tabular-nums"
              >
                {tooltipText}
              </text>
            </g>
          )}

          {/* X-Axis Month Labels */}
          {chart.coords.map((pt) => (
            <text
              key={pt.month}
              x={pt.x}
              y={chart.height - 9}
              textAnchor="middle"
              className={`font-sans text-[11px] tabular-nums ${
                pt.idx === chart.activeIdx
                  ? "fill-[#231812] dark:fill-[#F7F1E7] font-semibold"
                  : "fill-[#75675C] dark:fill-[#B5A594]"
              }`}
            >
              {pt.month}
            </text>
          ))}
        </svg>
      </div>

      {/* Subtle Bottom Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE2] dark:border-[#C89B62]/15 pt-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBand((b) => !b)}
            aria-pressed={showBand}
            className={`px-2.5 py-1 rounded border text-[11px] font-medium transition-colors ${
              showBand
                ? "border-[#A67B44]/60 bg-[#F4EFE6] dark:bg-[#2A201B] text-[#231812] dark:text-[#F7F1E7]"
                : "border-[#E4DACB] dark:border-[#C89B62]/20 text-[#75675C] dark:text-[#A69584]"
            }`}
          >
            80% CI Band
          </button>
          <button
            type="button"
            onClick={() => setShowTable((t) => !t)}
            aria-expanded={showTable}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4DACB] dark:border-[#C89B62]/20 text-[11px] font-medium text-[#54463C] dark:text-[#D9CCBD] hover:bg-[#F4EFE6] dark:hover:bg-[#2A201B] transition-colors"
          >
            <TableIcon className="w-3 h-3" />
            {showTable ? "Hide Table" : "Data Table"}
          </button>
        </div>

        <Link
          href="/dashboard/forecast"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#845E2C] dark:text-[#C89B62] hover:underline"
        >
          Open Policy Simulator &amp; Triage Queue
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {showTable && (
        <div className="rounded-lg border border-[#E4DACB] dark:border-[#C89B62]/20 bg-[#FBF8F3] dark:bg-[#1B1512] p-3 overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b border-[#E4DACB] dark:border-[#C89B62]/20 text-[#75675C] dark:text-[#A69584]">
                <th className="py-1.5 pr-3 font-medium">Month</th>
                <th className="py-1.5 pr-3 font-medium">Status Quo</th>
                <th className="py-1.5 pr-3 font-medium">Intervention</th>
                <th className="py-1.5 font-medium">80% Band</th>
              </tr>
            </thead>
            <tbody>
              {points.map((pt) => (
                <tr
                  key={pt.month}
                  className="border-b border-[#E4DACB]/60 dark:border-[#C89B62]/10"
                >
                  <td className="py-1.5 pr-3 font-medium text-[#231812] dark:text-[#F7F1E7]">
                    {pt.month}
                  </td>
                  <td className="py-1.5 pr-3 text-[#6E6055] dark:text-[#B5A594]">{pt.baseline}</td>
                  <td className="py-1.5 pr-3 font-semibold text-[#226048] dark:text-[#52A480]">
                    {pt.simulated}
                  </td>
                  <td className="py-1.5 text-[#75675C] dark:text-[#A69584]">
                    {pt.lower}–{pt.upper}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

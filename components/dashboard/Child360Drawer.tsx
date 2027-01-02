"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  X,
  Brain,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  PlusCircle,
  ClipboardList,
  Activity,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { DEFICIENCIES, WELFARE_SCHEMES, isTruthyFlag } from "@/lib/constants";
import { predictFull } from "@/lib/ml-api";
import { enqueueOfflineCapture } from "@/lib/offline-queue";
import {
  enrollChildInScheme,
  fetchChildInterventions,
  fetchChildVisits,
  fetchSystemSettings,
  recordGrowthVisit,
  recordIntervention,
} from "@/lib/supabase-data";

function ZScoreGauge({ label, value }: { label: string; value: number }) {
  const clamped = Math.max(-4, Math.min(4, Number(value || 0)));
  const pct = ((clamped + 4) / 8) * 100;
  const color =
    clamped < -3 ? "#A8432E" : clamped < -2 ? "#A67B44" : "#226048";
  const status =
    clamped < -3 ? "Severe (<-3 SD)" : clamped < -2 ? "Moderate (<-2 SD)" : "Normal";

  return (
    <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
      <div className="flex items-center justify-between text-xs mb-1.5">
        <span className="font-semibold text-slate-300">{label}</span>
        <span className="tabular-nums font-bold" style={{ color }}>
          {clamped > 0 ? `+${clamped.toFixed(2)}` : clamped.toFixed(2)} SD · {status}
        </span>
      </div>
      <div className="relative h-2 rounded-full bg-slate-800 overflow-hidden">
        <div
          className="absolute top-0 bottom-0 left-[12.5%] w-px bg-red-500/60"
          title="-3 SD"
        />
        <div
          className="absolute top-0 bottom-0 left-[25%] w-px bg-amber-500/60"
          title="-2 SD"
        />
        <div
          className="absolute top-0 bottom-0 w-2.5 h-2.5 -mt-0.25 rounded-full shadow"
          style={{ left: `calc(${pct}% - 5px)`, background: color }}
        />
      </div>
    </div>
  );
}

export function Child360Drawer() {
  const { selectedChild, closeChildDrawer, openChildDrawer } = useDashboardContext();
  const queryClient = useQueryClient();

  const [mlData, setMlData] = useState<any>(null);
  const [mlLoading, setMlLoading] = useState(false);
  const [mlError, setMlError] = useState("");
  const [note, setNote] = useState("");
  const [actionType, setActionType] = useState("NRC Referral");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState("");

  // Follow-up growth visit form state
  const [vAge, setVAge] = useState("24");
  const [vWeight, setVWeight] = useState("10.0");
  const [vHeight, setVHeight] = useState("82.0");
  const [vMuac, setVMuac] = useState("");
  const [vHb, setVHb] = useState("");
  const [vNotes, setVNotes] = useState("");

  const { data: settingsRes } = useQuery({
    queryKey: ["system-settings"],
    queryFn: fetchSystemSettings,
    retry: 0,
  });

  const { data: visits = [], refetch: refetchVisits } = useQuery({
    queryKey: ["child-visits", selectedChild?.child_id],
    queryFn: () => fetchChildVisits(selectedChild!.child_id),
    enabled: Boolean(selectedChild?.child_id),
  });

  const { data: interventions = [], refetch: refetchInterventions } = useQuery({
    queryKey: ["child-interventions", selectedChild?.child_id],
    queryFn: () => fetchChildInterventions(selectedChild!.child_id),
    enabled: Boolean(selectedChild?.child_id),
  });

  useEffect(() => {
    setMlData(null);
    setMlError("");
    setToast("");
    if (!selectedChild) return;

    setVAge(String(selectedChild.age_months ?? 24));
    setVWeight(String(selectedChild.weight_kg ?? 10));
    setVHeight(String(selectedChild.height_cm ?? 82));
    setVMuac(selectedChild.muac_cm ? String(selectedChild.muac_cm) : "");
    setVHb(selectedChild.hemoglobin_g_dl ? String(selectedChild.hemoglobin_g_dl) : "");
    setVNotes("");

    const clampZ = (z: unknown) =>
      typeof z === "number" && Number.isFinite(z)
        ? Math.max(-8, Math.min(8, z))
        : undefined;

    let cancelled = false;
    setMlLoading(true);
    predictFull({
      age_months: Number(selectedChild.age_months || 24),
      weight_kg: Math.max(1.5, Math.min(40, Number(selectedChild.weight_kg || 10))),
      height_cm: Math.max(40, Math.min(150, Number(selectedChild.height_cm || 82))),
      muac_cm: selectedChild.muac_cm ? Number(selectedChild.muac_cm) : undefined,
      hemoglobin_g_dl: selectedChild.hemoglobin_g_dl
        ? Number(selectedChild.hemoglobin_g_dl)
        : undefined,
      gender: selectedChild.gender || "Female",
      district: selectedChild.district || "Kalaburagi",
      vaccination_status: selectedChild.vaccination_status || "None",
      family_income: selectedChild.family_income || "Low",
      mother_education: selectedChild.mother_education || "Primary",
      household_size: Number(selectedChild.household_size || 4),
      poshan_abhiyaan: isTruthyFlag(selectedChild.poshan_abhiyaan) ? 1 : 0,
      icds_enrolled: isTruthyFlag(selectedChild.icds_enrolled) ? 1 : 0,
      mid_day_meal: isTruthyFlag(selectedChild.mid_day_meal) ? 1 : 0,
      iron: isTruthyFlag(selectedChild.iron_deficiency) ? 1 : 0,
      vitamin_a: isTruthyFlag(selectedChild.vitamin_a_deficiency) ? 1 : 0,
      protein_deficiency: isTruthyFlag(selectedChild.protein_deficiency) ? 1 : 0,
      zinc_deficiency: isTruthyFlag(selectedChild.zinc_deficiency) ? 1 : 0,
      stunting: isTruthyFlag(selectedChild.stunting) ? 1 : 0,
      wasting: isTruthyFlag(selectedChild.wasting) ? 1 : 0,
      underweight: isTruthyFlag(selectedChild.underweight) ? 1 : 0,
      waz: clampZ(selectedChild.waz),
      haz: clampZ(selectedChild.haz),
      whz: clampZ(selectedChild.whz),
    })
      .then((res) => {
        if (!cancelled) setMlData(res);
      })
      .catch((err) => {
        if (!cancelled) setMlError(err?.message || "ML Engine warming up");
      })
      .finally(() => {
        if (!cancelled) setMlLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedChild]);

  if (!selectedChild) return null;

  async function handleEnroll(schemeKey: "poshan_abhiyaan" | "icds_enrolled" | "mid_day_meal") {
    if (!selectedChild) return;
    setBusyKey(schemeKey);
    try {
      await enrollChildInScheme(selectedChild.child_id, selectedChild.district, schemeKey);
      openChildDrawer({ ...selectedChild, [schemeKey]: 1 });
      setToast(`Enrolled ${selectedChild.child_id} cleanly.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["overview"] }),
        queryClient.invalidateQueries({ queryKey: ["schemes"] }),
        queryClient.invalidateQueries({ queryKey: ["records"] }),
        refetchInterventions(),
      ]);
    } catch (e: any) {
      setToast(e?.message || "Could not update Supabase record.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleLogIntervention(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedChild) return;
    setBusyKey("intervention");
    try {
      await recordIntervention({
        child_id: selectedChild.child_id,
        district: selectedChild.district,
        action_type: actionType,
        status: "referred",
        notes: note.trim(),
      });
      setNote("");
      setToast("Field intervention logged.");
      await refetchInterventions();
    } catch (err: any) {
      setToast(err?.message || "Apply SQL migrations to persist interventions.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleLogVisit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedChild) return;
    const ageNum = parseInt(vAge, 10);
    const wtNum = parseFloat(vWeight);
    const htNum = parseFloat(vHeight);
    const muacNum = vMuac.trim() ? parseFloat(vMuac) : null;
    const hbNum = vHb.trim() ? parseFloat(vHb) : null;

    if (Number.isNaN(ageNum) || ageNum < 0 || ageNum > 60) {
      setToast("Age must be 0–60 months.");
      return;
    }
    if (Number.isNaN(wtNum) || wtNum < 1.5 || wtNum > 40) {
      setToast("Weight must be 1.5–40 kg.");
      return;
    }
    if (Number.isNaN(htNum) || htNum < 40 || htNum > 150) {
      setToast("Height must be 40–150 cm.");
      return;
    }

    const visitPayload = {
      child_id: selectedChild.child_id,
      district: selectedChild.district,
      gender: selectedChild.gender || "Female",
      age_months: ageNum,
      weight_kg: wtNum,
      height_cm: htNum,
      muac_cm: muacNum,
      hemoglobin_g_dl: hbNum,
      notes: vNotes.trim(),
      high_risk_threshold: settingsRes?.data?.high_risk_threshold
        ? Number(settingsRes.data.high_risk_threshold)
        : undefined,
      medium_risk_threshold: settingsRes?.data?.medium_risk_threshold
        ? Number(settingsRes.data.medium_risk_threshold)
        : undefined,
      alert_email: settingsRes?.data?.alert_email,
    };

    setBusyKey("visit");
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      try {
        await enqueueOfflineCapture({ kind: "growth_visit", payload: visitPayload });
        setToast("Device offline — visit queued in IndexedDB & will auto-sync.");
      } catch (queueErr) {
        setToast(
          queueErr instanceof Error
            ? queueErr.message
            : "Offline storage unavailable — follow-up could not be saved."
        );
      } finally {
        setBusyKey(null);
      }
      return;
    }

    try {
      const res = await recordGrowthVisit(visitPayload);
      setVNotes("");
      openChildDrawer({
        ...selectedChild,
        age_months: ageNum,
        weight_kg: wtNum,
        height_cm: htNum,
        muac_cm: muacNum,
        hemoglobin_g_dl: hbNum,
        haz: res.haz,
        waz: res.waz,
        whz: res.whz,
        risk_label: res.risk_label,
      });
      setToast(`Visit logged & reassessed as ${res.risk_label}.`);
      await Promise.all([
        refetchVisits(),
        queryClient.invalidateQueries({ queryKey: ["overview"] }),
        queryClient.invalidateQueries({ queryKey: ["records"] }),
      ]);
    } catch {
      try {
        await enqueueOfflineCapture({ kind: "growth_visit", payload: visitPayload });
        setToast("Network/migration unavailable — follow-up queued locally in IndexedDB.");
      } catch (queueErr) {
        setToast(
          queueErr instanceof Error
            ? queueErr.message
            : "Save failed and offline storage is unavailable."
        );
      }
    } finally {
      setBusyKey(null);
    }
  }

  const riskLabel = String(selectedChild.risk_label || "Low");
  const riskColor = riskLabel.toLowerCase().includes("high")
    ? "risk-high"
    : riskLabel.toLowerCase().includes("med")
      ? "risk-medium"
      : "risk-low";

  const zScores = mlData?.z_scores ?? {
    haz: Number(selectedChild.haz ?? 0),
    waz: Number(selectedChild.waz ?? 0),
    whz: Number(selectedChild.whz ?? 0),
  };

  const muacVal = selectedChild.muac_cm ? Number(selectedChild.muac_cm) : null;
  const hbVal = selectedChild.hemoglobin_g_dl ? Number(selectedChild.hemoglobin_g_dl) : null;

  const longitudinalPoints =
    visits.length > 0
      ? visits.map((v) => ({
          label: new Date(v.visit_date).toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
          }),
          waz: Number(v.waz ?? 0),
          haz: Number(v.haz ?? 0),
          whz: Number(v.whz ?? 0),
        }))
      : [
          {
            label: "Baseline",
            waz: Number(zScores.waz ?? 0),
            haz: Number(zScores.haz ?? 0),
            whz: Number(zScores.whz ?? 0),
          },
        ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm animate-fade-in">
      <div className="fixed inset-0" onClick={closeChildDrawer} />
      <aside className="relative z-10 w-full max-w-xl h-full overflow-y-auto bg-[#0d1628] border-l border-slate-800 p-6 shadow-2xl space-y-6">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-lg font-bold text-white tabular-nums">
                {selectedChild.child_id}
              </span>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${riskColor}`}>
                {riskLabel}
              </span>
              {muacVal !== null && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold border ${
                    muacVal < 11.5
                      ? "border-red-500/40 bg-red-500/15 text-red-300"
                      : muacVal < 12.5
                        ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                        : "border-teal-500/40 bg-teal-500/15 text-teal-300"
                  }`}
                >
                  MUAC {muacVal.toFixed(1)} cm
                </span>
              )}
              {hbVal !== null && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold border ${
                    hbVal < 11.0
                      ? "border-red-500/40 bg-red-500/15 text-red-300"
                      : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  }`}
                >
                  Hb {hbVal.toFixed(1)} g/dL
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {selectedChild.age_months} months · {selectedChild.gender} · {selectedChild.district}
            </p>
          </div>
          <button
            type="button"
            onClick={closeChildDrawer}
            aria-label="Close Child 360 drawer"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {toast && (
          <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-2.5 text-xs text-teal-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
            {toast}
          </div>
        )}

        {/* Anthropometry & WHO Z-scores */}
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            WHO Anthropometric Profile
          </h3>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">Weight</div>
              <div className="text-base font-bold text-white tabular-nums">
                {selectedChild.weight_kg} kg
              </div>
            </div>
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">Height</div>
              <div className="text-base font-bold text-white tabular-nums">
                {selectedChild.height_cm} cm
              </div>
            </div>
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">Socioeconomic</div>
              <div className="text-xs font-semibold text-slate-200 mt-0.5 truncate">
                {selectedChild.family_income || "Low"} · {selectedChild.mother_education || "Primary"}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <ZScoreGauge label="HAZ (Height-for-Age)" value={zScores.haz} />
            <ZScoreGauge label="WAZ (Weight-for-Age)" value={zScores.waz} />
            <ZScoreGauge label="WHZ / BAZ (Acute Wasting)" value={zScores.whz} />
          </div>
        </section>

        {/* Longitudinal Growth Trajectory & Follow-Up Capture */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-teal-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Longitudinal Growth Trajectory ({visits.length || 1} visit{visits.length > 1 ? "s" : ""})
              </h3>
            </div>
          </div>

          <ResponsiveContainer width="100%" height={150}>
            <LineChart data={longitudinalPoints}>
              <XAxis dataKey="label" tick={{ fontSize: 10 }} />
              <YAxis domain={[-4, 2]} tick={{ fontSize: 10 }} />
              <Tooltip
                contentStyle={{
                  background: "var(--card-bg, #ffffff)",
                  border: "1px solid var(--card-border, #e2e8f0)",
                  borderRadius: 10,
                  fontSize: 11,
                  color: "#0f172a",
                }}
              />
              <ReferenceLine y={-2} stroke="#A67B44" strokeDasharray="3 3" />
              <ReferenceLine y={-3} stroke="#A8432E" strokeDasharray="3 3" />
              <Line type="monotone" dataKey="haz" name="HAZ" stroke="#845E2C" strokeWidth={2} dot={{ r: 3 }} />
              <Line type="monotone" dataKey="waz" name="WAZ" stroke="#226048" strokeWidth={2} dot={{ r: 3 }} />
              <Line type="monotone" dataKey="whz" name="WHZ" stroke="#A8432E" strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>

          <form onSubmit={handleLogVisit} className="space-y-2.5 pt-2 border-t border-slate-800/80">
            <div className="text-[11px] font-semibold text-slate-300">
              Log Follow-Up Visit (Offline-Capable)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div>
                <label htmlFor="visit-age" className="block text-[10px] text-slate-400 mb-0.5">
                  Age (m)
                </label>
                <input
                  id="visit-age"
                  type="number"
                  min={0}
                  max={60}
                  value={vAge}
                  onChange={(e) => setVAge(e.target.value)}
                  className="input-field w-full rounded px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label htmlFor="visit-wt" className="block text-[10px] text-slate-400 mb-0.5">
                  Wt (kg)
                </label>
                <input
                  id="visit-wt"
                  type="number"
                  step="0.1"
                  value={vWeight}
                  onChange={(e) => setVWeight(e.target.value)}
                  className="input-field w-full rounded px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label htmlFor="visit-ht" className="block text-[10px] text-slate-400 mb-0.5">
                  Ht (cm)
                </label>
                <input
                  id="visit-ht"
                  type="number"
                  step="0.1"
                  value={vHeight}
                  onChange={(e) => setVHeight(e.target.value)}
                  className="input-field w-full rounded px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label htmlFor="visit-muac" className="block text-[10px] text-slate-400 mb-0.5">
                  MUAC
                </label>
                <input
                  id="visit-muac"
                  type="number"
                  step="0.1"
                  min={6}
                  max={26}
                  placeholder="cm"
                  value={vMuac}
                  onChange={(e) => setVMuac(e.target.value)}
                  className="input-field w-full rounded px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label htmlFor="visit-hb" className="block text-[10px] text-slate-400 mb-0.5">
                  Hb g/dL
                </label>
                <input
                  id="visit-hb"
                  type="number"
                  step="0.1"
                  min={2}
                  max={20}
                  placeholder="opt"
                  value={vHb}
                  onChange={(e) => setVHb(e.target.value)}
                  className="input-field w-full rounded px-2 py-1 text-xs"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <input
                id="visit-notes"
                aria-label="Follow-up visit clinical notes"
                value={vNotes}
                onChange={(e) => setVNotes(e.target.value)}
                placeholder="Visit notes (e.g. RUTF week 2)..."
                className="input-field flex-1 rounded-lg px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={busyKey === "visit"}
                className="btn-primary px-3.5 py-1.5 rounded-lg text-xs disabled:opacity-50"
              >
                {busyKey === "visit" ? "Saving..." : "Record Visit"}
              </button>
            </div>
          </form>
        </section>

        {/* Observed Deficiencies */}
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Recorded Clinical Flags
          </h3>
          <div className="flex flex-wrap gap-2">
            {DEFICIENCIES.filter((d) => isTruthyFlag((selectedChild as any)[d.key])).map((d) => (
              <span
                key={d.key}
                className="px-2.5 py-1 rounded-lg text-xs font-medium border"
                style={{
                  color: d.color,
                  borderColor: `${d.color}40`,
                  background: `${d.color}12`,
                }}
              >
                {d.short}
              </span>
            ))}
            {DEFICIENCIES.every((d) => !isTruthyFlag((selectedChild as any)[d.key])) && (
              <span className="text-xs text-slate-500">No deficiencies recorded in Supabase.</span>
            )}
          </div>
        </section>

        {/* Live FastAPI + TreeSHAP Evaluation */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-teal-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                ML Risk &amp; TreeSHAP Explainability
              </h3>
            </div>
            {mlLoading && <Loader2 className="w-4 h-4 text-teal-400 animate-spin" />}
          </div>

          {mlError && (
            <div className="text-xs text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5" /> {mlError}
            </div>
          )}

          {mlData?.risk && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Calibrated Ensemble Prediction:</span>
                <span className="font-bold text-white tabular-nums">
                  {mlData.risk.risk_level} Risk ({mlData.risk.confidence}% confidence)
                </span>
              </div>
              {Array.isArray(mlData.risk.top_drivers) && mlData.risk.top_drivers.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] text-slate-400">Top Local SHAP Drivers:</div>
                  {mlData.risk.top_drivers.map((drv: any) => (
                    <div
                      key={drv.feature}
                      className="flex items-center justify-between text-xs rounded-lg bg-slate-950/60 px-3 py-1.5"
                    >
                      <span className="text-slate-300">{drv.label}</span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          drv.direction === "increases_risk" ? "text-red-400" : "text-teal-400"
                        }`}
                      >
                        {drv.impact > 0 ? `+${drv.impact}` : drv.impact}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Welfare Schemes + 1-Click Enroll */}
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Welfare Schemes (1-Click Enrollment)
          </h3>
          <div className="space-y-2">
            {WELFARE_SCHEMES.map((s) => {
              const enrolled = isTruthyFlag((selectedChild as any)[s.key]);
              const eligible = Number(selectedChild.age_months ?? 0) >= s.minAgeMonths;
              return (
                <div
                  key={s.key}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5"
                >
                  <div>
                    <div className="text-xs font-semibold text-white">{s.name}</div>
                    <div className="text-[11px] text-slate-400">{s.eligibilityRule}</div>
                  </div>
                  {!eligible ? (
                    <span className="text-[11px] text-slate-500">Ineligible (&lt; {s.minAgeMonths}m)</span>
                  ) : enrolled ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Enrolled
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyKey === s.key}
                      onClick={() => handleEnroll(s.key)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/30 hover:bg-teal-500/25 disabled:opacity-50"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      {busyKey === s.key ? "Saving..." : "Enroll Now"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Field Intervention Log */}
        <section className="space-y-3 border-t border-slate-800 pt-4">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-slate-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Field Intervention Log
            </h3>
          </div>
          <form onSubmit={handleLogIntervention} className="space-y-2.5">
            <div className="flex gap-2">
              <select
                id="drawer-action-type"
                aria-label="Intervention action type"
                value={actionType}
                onChange={(e) => setActionType(e.target.value)}
                className="input-field rounded-lg px-3 py-2 text-xs flex-1"
              >
                <option>NRC Referral</option>
                <option>Anganwadi Home Visit</option>
                <option>IFA &amp; Vitamin A Kit Issued</option>
                <option>Dietary Counselling</option>
              </select>
              <button
                type="submit"
                disabled={busyKey === "intervention"}
                className="btn-primary rounded-lg px-4 py-2 text-xs disabled:opacity-50"
              >
                {busyKey === "intervention" ? "Saving..." : "Log Action"}
              </button>
            </div>
            <input
              id="drawer-intervention-note"
              aria-label="Supervisor or AWW clinical note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional supervisor / AWW clinical note..."
              className="input-field w-full rounded-lg px-3 py-2 text-xs"
            />
          </form>

          {interventions.length > 0 && (
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {interventions.map((iv: any) => (
                <div
                  key={iv.id}
                  className="rounded-lg bg-slate-900/70 border border-slate-800/80 px-3 py-2 text-xs"
                >
                  <div className="flex justify-between font-medium text-slate-200">
                    <span>{iv.action_type}</span>
                    <span className="text-[11px] text-slate-500">
                      {new Date(iv.created_at).toLocaleDateString("en-IN")}
                    </span>
                  </div>
                  {iv.notes && <div className="text-[11px] text-slate-400 mt-0.5">{iv.notes}</div>}
                </div>
              ))}
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}

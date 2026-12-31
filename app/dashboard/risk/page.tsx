"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Zap,
  Loader2,
  Brain,
  Stethoscope,
} from "lucide-react";
import { predictFull } from "@/lib/ml-api";
import { fetchSystemSettings } from "@/lib/supabase-data";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { KARNATAKA_DISTRICTS } from "@/lib/constants";

const RC: Record<string, string> = {
  High: "#ef4444",
  Medium: "#f59e0b",
  Low: "#14b8a6",
};
const RI: Record<string, any> = {
  High: AlertTriangle,
  Medium: Zap,
  Low: CheckCircle2,
};

const RECS: Record<string, string[]> = {
  High: [
    "Immediate nutritional intervention required",
    "Enroll in POSHAN Abhiyaan & Therapeutic Feeding",
    "Schedule weekly Anganwadi health worker check",
    "Refer to Nutrition Rehabilitation Centre (NRC)",
  ],
  Medium: [
    "Monthly anthropometric growth monitoring recommended",
    "Provide Iron & Vitamin A supplementation",
    "Dietary diversity counselling for mother/caregiver",
  ],
  Low: [
    "Continue routine monthly ICDS growth monitoring",
    "Ensure immunization schedule stays up to date",
  ],
};

export default function RiskPage() {
  const { district: globalDist, districts } = useDashboardContext();
  const distOptions = districts.length > 0 ? districts : [...KARNATAKA_DISTRICTS];
  const { data: settingsRes } = useQuery({
    queryKey: ["system-settings"],
    queryFn: fetchSystemSettings,
    retry: 0,
    staleTime: 60_000,
  });
  const sysSettings = settingsRes?.data;

  const [age, setAge] = useState("24");
  const [weight, setWeight] = useState("9.2");
  const [height, setHeight] = useState("78.5");
  const [muac, setMuac] = useState("");
  const [hb, setHb] = useState("");
  const [gender, setGender] = useState("Female");
  const [district, setDistrict] = useState(
    globalDist !== "All" ? globalDist : "Kalaburagi"
  );
  const [motherEdu, setMotherEdu] = useState("Primary");
  const [income, setIncome] = useState("Below Poverty");
  const [vaccStatus, setVaccStatus] = useState("Partial");
  const [householdSize, setHouseholdSize] = useState("4");

  const [scheme, setScheme] = useState(false);
  const [vitA, setVitA] = useState(false);
  const [iron, setIron] = useState(false);
  const [protein, setProtein] = useState(false);
  const [zinc, setZinc] = useState(false);
  const [uw, setUw] = useState(false);
  const [wasting, setWasting] = useState(false);
  const [stunting, setStunting] = useState(false);

  const [fullResult, setFullResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [apiMode, setApiMode] = useState<"ml" | "fallback">("ml");
  const [formError, setFormError] = useState("");

  function fallbackPredict() {
    const wt = parseFloat(weight) || 9.2;
    const ht = parseFloat(height) || 78.5;
    const muacVal = muac.trim() ? parseFloat(muac) : null;
    const hbVal = hb.trim() ? parseFloat(hb) : null;
    const bmi = wt / (ht / 100) ** 2;
    let s = 0;
    if (bmi < 13.5) s += 6;
    else if (bmi < 15.0) s += 4;
    else if (bmi < 16.5) s += 2;
    if (muacVal !== null && muacVal < 11.5) s += 7;
    else if (muacVal !== null && muacVal < 12.5) s += 4;
    if (hbVal !== null && hbVal < 11.0) s += 2;
    if (income === "Below Poverty") s += 3;
    else if (income === "Low") s += 1;
    if (motherEdu === "No Education") s += 2;
    if (!scheme) s += 1;
    if (wasting) s += 3;
    if (stunting) s += 3;
    const level = s >= 7 ? "High" : s >= 3 ? "Medium" : "Low";
    const muacStatus =
      muacVal === null ? null : muacVal < 11.5 ? "SAM" : muacVal < 12.5 ? "MAM" : "Normal";
    return {
      risk: {
        risk_level: level,
        confidence: 70,
        probabilities: {
          Low: level === "Low" ? 70 : 18,
          Medium: level === "Medium" ? 70 : 20,
          High: level === "High" ? 70 : 10,
        },
      },
      bmi: +bmi.toFixed(1),
      muac_status: muacStatus,
      deficiencies: null,
      clinical_flags: [],
      recommendations: RECS[level],
    };
  }

  async function submit() {
    setFormError("");
    const ageNum = parseFloat(age);
    const wtNum = parseFloat(weight);
    const htNum = parseFloat(height);
    const hhNum = parseInt(householdSize, 10) || 4;
    const muacNum = muac.trim() ? parseFloat(muac) : null;
    const hbNum = hb.trim() ? parseFloat(hb) : null;

    if (Number.isNaN(ageNum) || ageNum < 0 || ageNum > 60) {
      setFormError("Age must be between 0 and 60 months.");
      return;
    }
    if (Number.isNaN(wtNum) || wtNum < 1.5 || wtNum > 40) {
      setFormError("Weight must be between 1.5 and 40.0 kg.");
      return;
    }
    if (Number.isNaN(htNum) || htNum < 40 || htNum > 150) {
      setFormError("Height must be between 40 and 150 cm.");
      return;
    }
    if (muacNum !== null && (Number.isNaN(muacNum) || muacNum < 6 || muacNum > 26)) {
      setFormError("MUAC must be between 6.0 and 26.0 cm.");
      return;
    }
    if (hbNum !== null && (Number.isNaN(hbNum) || hbNum < 2 || hbNum > 20)) {
      setFormError("Hemoglobin must be between 2.0 and 20.0 g/dL.");
      return;
    }

    setLoading(true);
    try {
      const res = await predictFull({
        age_months: ageNum,
        gender,
        district,
        mother_education: motherEdu,
        family_income: income,
        household_size: Math.max(1, Math.min(20, hhNum)),
        scheme_enrolled: scheme ? 1 : 0,
        vaccination_status: vaccStatus,
        weight_kg: wtNum,
        height_cm: htNum,
        muac_cm: muacNum,
        hemoglobin_g_dl: hbNum,
        lab_confirmed: hbNum !== null,
        vitamin_a: vitA ? 1 : 0,
        iron: iron ? 1 : 0,
        protein_deficiency: protein ? 1 : 0,
        zinc_deficiency: zinc ? 1 : 0,
        underweight: uw ? 1 : 0,
        wasting: wasting ? 1 : 0,
        stunting: stunting ? 1 : 0,
        high_risk_threshold: sysSettings?.high_risk_threshold
          ? Number(sysSettings.high_risk_threshold)
          : undefined,
        medium_risk_threshold: sysSettings?.medium_risk_threshold
          ? Number(sysSettings.medium_risk_threshold)
          : undefined,
      });
      setFullResult(res);
      setApiMode("ml");
    } catch {
      setFullResult(fallbackPredict());
      setApiMode("fallback");
    } finally {
      setLoading(false);
    }
  }

  const riskObj = fullResult?.risk;
  const defs = fullResult?.deficiencies;
  const zScores = fullResult?.z_scores;
  const clinicalFlags: string[] = fullResult?.clinical_flags ?? [];

  return (
    <div className="p-4 md:p-6 space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Risk &amp; WHO Clinical Assessment</h1>
          <p className="text-xs text-slate-400 mt-1">
            FastAPI WHO LMS anthropometry + calibrated XGBoost/LightGBM/RF ensemble + local TreeSHAP
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-xs font-medium border ${
            apiMode === "ml" && fullResult
              ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
              : fullResult
                ? "bg-amber-500/10 border-amber-500/25 text-amber-300"
                : "bg-slate-800 border-slate-700 text-slate-300"
          }`}
        >
          {apiMode === "ml" && fullResult
            ? "FastAPI WHO-LMS + Ensemble Live"
            : fullResult
              ? "Offline Heuristic Fallback (ML waking)"
              : "Ready for Clinical Input"}
        </span>
      </div>

      {formError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {formError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Form Card */}
        <div className="surface-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">Child Anthropometric &amp; Household Profile</h2>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="risk-age" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                Age (months)
              </label>
              <input
                id="risk-age"
                type="number"
                min={0}
                max={60}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="risk-gender" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                Sex
              </label>
              <select
                id="risk-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              >
                <option value="Female">Female</option>
                <option value="Male">Male</option>
              </select>
            </div>
            <div>
              <label htmlFor="risk-weight" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                Weight (kg)
              </label>
              <input
                id="risk-weight"
                type="number"
                step="0.1"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="risk-height" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                Height / Length (cm)
              </label>
              <input
                id="risk-height"
                type="number"
                step="0.1"
                value={height}
                onChange={(e) => setHeight(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="risk-muac" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                MUAC (cm · Optional)
              </label>
              <input
                id="risk-muac"
                type="number"
                step="0.1"
                min={6}
                max={26}
                placeholder="e.g. 12.2 (SAM <11.5)"
                value={muac}
                onChange={(e) => setMuac(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="risk-hb" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                Hemoglobin (g/dL · Lab)
              </label>
              <input
                id="risk-hb"
                type="number"
                step="0.1"
                min={2}
                max={20}
                placeholder="e.g. 10.5 (<11 anaemia)"
                value={hb}
                onChange={(e) => setHb(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="risk-district" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                District
              </label>
              <select
                id="risk-district"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              >
                {distOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="risk-vacc" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                Vaccination
              </label>
              <select
                id="risk-vacc"
                value={vaccStatus}
                onChange={(e) => setVaccStatus(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              >
                <option value="Complete">Complete</option>
                <option value="Partial">Partial</option>
                <option value="None">None</option>
              </select>
            </div>
            <div>
              <label htmlFor="risk-hh" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                Household Size
              </label>
              <input
                id="risk-hh"
                type="number"
                min={1}
                max={20}
                value={householdSize}
                onChange={(e) => setHouseholdSize(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="risk-edu" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                Mother Education
              </label>
              <select
                id="risk-edu"
                value={motherEdu}
                onChange={(e) => setMotherEdu(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              >
                <option value="No Education">No Education</option>
                <option value="Primary">Primary</option>
                <option value="Secondary">Secondary</option>
                <option value="Graduate">Graduate+</option>
              </select>
            </div>
            <div>
              <label htmlFor="risk-income" className="block text-[11px] text-slate-400 font-medium uppercase mb-1">
                Household Income
              </label>
              <select
                id="risk-income"
                value={income}
                onChange={(e) => setIncome(e.target.value)}
                className="input-field w-full rounded-lg px-3 py-2 text-xs"
              >
                <option value="Below Poverty">Below Poverty (BPL)</option>
                <option value="Low">Low Income</option>
                <option value="Middle">Middle Income</option>
                <option value="High">High Income</option>
              </select>
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-400 font-semibold uppercase mb-2">
              Observed Signs &amp; Programme Flags
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {([
                ["Vitamin A", vitA, setVitA],
                ["Iron", iron, setIron],
                ["Protein", protein, setProtein],
                ["Zinc", zinc, setZinc],
                ["Underweight", uw, setUw],
                ["Wasting", wasting, setWasting],
                ["Stunting", stunting, setStunting],
                ["Scheme Enrolled", scheme, setScheme],
              ] as [string, boolean, (v: boolean) => void][]).map(([label, checked, setter]) => (
                <label
                  key={label}
                  className={`flex items-center gap-2 cursor-pointer px-2.5 py-2 rounded-lg border text-[11px] ${
                    checked
                      ? "bg-teal-500/15 border-teal-500/35 text-teal-200"
                      : "bg-slate-900/60 border-slate-800 text-slate-400"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => setter(e.target.checked)}
                    className="accent-teal-500"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={submit}
            disabled={loading}
            className="btn-primary w-full py-3 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Running WHO LMS &amp; Ensemble...
              </>
            ) : (
              <>
                <Brain className="w-4 h-4" /> Assess Clinical Risk &amp; Explain
              </>
            )}
          </button>
        </div>

        {/* Results Column */}
        <div className="space-y-4">
          {fullResult && riskObj ? (
            <>
              <div
                className="surface-card p-5 space-y-4"
                style={{ borderTop: `3px solid ${RC[riskObj.risk_level] || "#14b8a6"}` }}
              >
                <div className="flex items-center gap-3.5">
                  {(() => {
                    const Icon = RI[riskObj.risk_level] || CheckCircle2;
                    const c = RC[riskObj.risk_level] || "#14b8a6";
                    return (
                      <div
                        className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
                        style={{ background: `${c}20` }}
                      >
                        <Icon size={24} color={c} />
                      </div>
                    );
                  })()}
                  <div>
                    <div
                      className="text-2xl font-extrabold"
                      style={{ color: RC[riskObj.risk_level] }}
                    >
                      {riskObj.risk_level} Risk
                    </div>
                    <div className="text-xs text-slate-400 tabular-nums">
                      Confidence: {riskObj.confidence}% · BMI: {fullResult.bmi}
                      {fullResult.muac_status && (
                        <span className="ml-2 inline-block px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] text-slate-200">
                          MUAC: {fullResult.muac_status}
                        </span>
                      )}
                      {riskObj.threshold_policy === "system_settings_override" && (
                        <span className="ml-2 inline-block px-2 py-0.5 rounded bg-teal-500/15 border border-teal-500/30 text-[10px] text-teal-300">
                          Settings Override ({sysSettings?.high_risk_threshold ?? 0.7}/
                          {sysSettings?.medium_risk_threshold ?? 0.4})
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* WHO Z-scores & Clinical Flags */}
                {zScores && (
                  <div className="grid grid-cols-3 gap-2 text-center">
                    {[
                      { k: "HAZ", v: zScores.haz },
                      { k: "WAZ", v: zScores.waz },
                      { k: "WHZ", v: zScores.whz },
                    ].map(({ k, v }) => (
                      <div
                        key={k}
                        className="rounded-lg bg-slate-900/70 border border-slate-800 py-2 px-3"
                      >
                        <div className="text-[10px] text-slate-400 font-semibold">WHO {k}</div>
                        <div
                          className={`text-sm font-bold tabular-nums ${
                            v < -3 ? "text-red-400" : v < -2 ? "text-amber-400" : "text-teal-300"
                          }`}
                        >
                          {v > 0 ? `+${v}` : v} SD
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {clinicalFlags.length > 0 && (
                  <div className="rounded-xl bg-red-500/10 border border-red-500/25 p-3 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-red-300">
                      <Stethoscope className="w-3.5 h-3.5" /> WHO Anthropometric Alerts
                    </div>
                    {clinicalFlags.map((flag) => (
                      <div key={flag} className="text-xs text-red-200">
                        • {flag}
                      </div>
                    ))}
                  </div>
                )}

                {/* Class Probabilities */}
                {riskObj.probabilities && (
                  <div className="space-y-2">
                    {Object.entries(riskObj.probabilities).map(([k, v]: any) => (
                      <div key={k}>
                        <div className="flex justify-between text-xs text-slate-400 mb-1 tabular-nums">
                          <span>{k} Risk Probability</span>
                          <span className="font-semibold text-white">{v}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{ width: `${v}%`, background: RC[k] }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Local TreeSHAP Drivers */}
                {Array.isArray(riskObj.top_drivers) && riskObj.top_drivers.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Top Local TreeSHAP Drivers
                    </div>
                    {riskObj.top_drivers.map((drv: any) => (
                      <div
                        key={drv.feature}
                        className="flex items-center justify-between text-xs rounded-lg bg-slate-900/70 px-3 py-1.5"
                      >
                        <span className="text-slate-300">{drv.label}</span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            drv.direction === "increases_risk" ? "text-red-400" : "text-teal-300"
                          }`}
                        >
                          {drv.impact > 0 ? `+${drv.impact}` : drv.impact}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Recommendations */}
                <div className="pt-2 border-t border-slate-800 space-y-1.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Clinical Action Plan
                  </div>
                  {(fullResult.recommendations ?? RECS[riskObj.risk_level] ?? RECS.Low).map(
                    (rec: string) => (
                      <div key={rec} className="flex items-start gap-2 text-xs text-slate-200">
                        <CheckCircle2 className="w-3.5 h-3.5 text-teal-400 shrink-0 mt-0.5" />
                        <span>{rec}</span>
                      </div>
                    )
                  )}
                </div>
              </div>

              {/* 7 Deficiency Screenings */}
              {defs && (
                <div className="surface-card p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-white">
                    Calibrated Deficiency Screening (7 Models)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {Object.entries(defs).map(([k, v]: any) => (
                      <div
                        key={k}
                        className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 flex items-center justify-between"
                      >
                        <div>
                          <div className="text-xs font-medium text-white capitalize">
                            {k.replace(/_/g, " ")}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {v.category === "anthropometric"
                              ? "WHO Anthropometry"
                              : "Micronutrient Screen"}
                          </div>
                        </div>
                        <div className="text-right">
                          <div
                            className={`text-sm font-bold tabular-nums ${
                              v.predicted ? "text-red-400" : "text-teal-300"
                            }`}
                          >
                            {v.probability}%
                          </div>
                          <div className="text-[10px] text-slate-500 tabular-nums">
                            {v.predicted ? "Flagged" : "Clear"}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="surface-card p-10 text-center space-y-2">
              <Brain className="w-10 h-10 text-teal-500/40 mx-auto" />
              <div className="text-sm font-semibold text-slate-300">
                Enter Child Measurements &amp; Assess
              </div>
              <p className="text-xs text-slate-500">
                Computes exact WHO LMS Z-scores, ensemble risk score, 7 deficiency flags, and TreeSHAP explanation.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

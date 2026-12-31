const ML_API =
  process.env.NEXT_PUBLIC_ML_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "https://cnit-ml-backend.onrender.com";

const DEFAULT_TIMEOUT_MS = 65000;

export interface RiskPredictPayload {
  age_months: number;
  gender: number | string;
  district: string;
  mother_edu?: number | string;
  mother_education?: string;
  income_level?: number | string;
  family_income?: string;
  household_size?: number;
  scheme_enrolled?: number;
  poshan_abhiyaan?: number;
  icds_enrolled?: number;
  mid_day_meal?: number;
  weight_kg: number;
  height_cm: number;
  vaccination_status?: string | number;
  vitamin_a?: number;
  iron?: number;
  underweight?: number;
  wasting?: number;
  stunting?: number;
  protein_deficiency?: number;
  zinc_deficiency?: number;
  waz?: number;
  haz?: number;
  whz?: number;
  muac_cm?: number | null;
  hemoglobin_g_dl?: number | null;
  lab_confirmed?: boolean;
  high_risk_threshold?: number;
  medium_risk_threshold?: number;
}

export interface ShapDriver {
  feature: string;
  label: string;
  impact: number;
  direction: "increases_risk" | "reduces_risk";
}

export interface RiskResult {
  risk_level: "Low" | "Medium" | "High";
  risk_code: number;
  threshold_policy?: "calibrated_argmax" | "system_settings_override";
  confidence: number;
  probabilities: Record<"Low" | "Medium" | "High", number>;
  top_drivers?: ShapDriver[];
  bmi: number;
  z_scores?: { waz: number; haz: number; whz: number };
  muac_status?: "SAM" | "MAM" | "Normal" | null;
  lab_confirmed?: boolean;
  clinical_flags?: string[];
  district_known?: boolean;
}

export interface ForecastPoint {
  month: string;
  step?: number;
  high_predicted: number;
  high_lower?: number;
  high_upper?: number;
  medium_predicted: number;
  medium_lower?: number;
  medium_upper?: number;
}

async function fetchWithTimeout(path: string, init?: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(`${ML_API}${path}`, {
      ...init,
      signal: controller.signal,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body?.message || body?.error || `HTTP ${res.status}`);
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export async function predictRisk(data: RiskPredictPayload): Promise<RiskResult> {
  return fetchWithTimeout("/predict/risk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function predictDeficiency(data: RiskPredictPayload) {
  return fetchWithTimeout("/predict/deficiency", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function predictFull(data: RiskPredictPayload) {
  return fetchWithTimeout("/predict/full", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function getForecast(currentHigh = 66, currentMedium = 721, steps = 6): Promise<{
  forecast: ForecastPoint[];
  model: string;
  source: string;
  anchored_to?: { high: number; medium: number };
  confidence: number;
}> {
  const params = new URLSearchParams({
    current_high: String(currentHigh),
    current_medium: String(currentMedium),
    steps: String(steps),
  });
  return fetchWithTimeout(`/forecast?${params.toString()}`);
}

export async function simulateForecast(payload: {
  current_high: number;
  current_medium: number;
  poshan_boost_pct: number;
  iron_boost_pct: number;
  steps?: number;
  observed_high_series?: number[];
  observed_medium_series?: number[];
}) {
  return fetchWithTimeout("/forecast/simulate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ steps: 6, ...payload }),
  });
}

export async function getInsights() {
  return fetchWithTimeout("/insights");
}

export async function checkHealth() {
  return fetchWithTimeout("/health");
}

const CALENDAR_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function forwardMonthLabel(step: number, refDate = new Date()): string {
  const zeroBasedMonth = refDate.getMonth() + step;
  const year = refDate.getFullYear() + Math.floor(zeroBasedMonth / 12);
  const mon = CALENDAR_MONTHS[zeroBasedMonth % 12];
  return `${mon} ${String(year).slice(-2)}`;
}

export function computeLocalForecastPreview(
  currentHigh: number,
  currentMedium: number,
  poshanBoostPct = 0,
  ironBoostPct = 0,
  steps = 6
): ForecastPoint[] {
  const highRate = Math.max(-0.22, -0.055 - 0.0012 * poshanBoostPct - 0.0006 * ironBoostPct);
  const medRate = Math.max(-0.14, -0.025 - 0.0008 * poshanBoostPct - 0.0007 * ironBoostPct);
  const now = new Date();

  return Array.from({ length: steps }, (_, idx) => {
    const step = idx + 1;
    const hPred = Math.round(Math.max(0, currentHigh * (1 + highRate) ** step));
    const mPred = Math.round(Math.max(0, currentMedium * (1 + medRate) ** step));
    const hMargin = Math.max(2, Math.round(hPred * 0.06 * Math.sqrt(step)));
    const mMargin = Math.max(8, Math.round(mPred * 0.03 * Math.sqrt(step)));
    return {
      month: forwardMonthLabel(step, now),
      step,
      high_predicted: hPred,
      high_lower: Math.max(0, hPred - hMargin),
      high_upper: hPred + hMargin,
      medium_predicted: mPred,
      medium_lower: Math.max(0, mPred - mMargin),
      medium_upper: mPred + mMargin,
    };
  });
}

const ML_API =
  process.env.NEXT_PUBLIC_ML_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "https://cnit-ml-backend.onrender.com";

const DEFAULT_TIMEOUT_MS = 25000;

export interface RiskPredictPayload {
  age_months: number;
  gender: number | string;
  district: string;
  mother_edu?: number;
  income_level?: number;
  scheme_enrolled?: number;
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

export async function predictRisk(data: RiskPredictPayload) {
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

export async function getForecast() {
  return fetchWithTimeout("/forecast");
}

export async function getInsights() {
  return fetchWithTimeout("/insights");
}

export async function checkHealth() {
  return fetchWithTimeout("/health");
}

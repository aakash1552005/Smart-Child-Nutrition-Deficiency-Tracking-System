// Deterministic offline/demo dataset & session flag when Supabase is paused or offline.

export const DEMO_MODE_KEY = "cnit_demo_mode";

export function isDemoMode(): boolean {
  if (typeof window === "undefined") return false;
  return window.sessionStorage.getItem(DEMO_MODE_KEY) === "1";
}

export function setDemoMode(enabled: boolean): void {
  if (typeof window === "undefined") return;
  if (enabled) {
    window.sessionStorage.setItem(DEMO_MODE_KEY, "1");
  } else {
    window.sessionStorage.removeItem(DEMO_MODE_KEY);
  }
}

export const KARNATAKA_DISTRICTS = [
  "Kalaburagi",
  "Bidar",
  "Vijayapura",
  "Raichur",
  "Yadgir",
  "Koppal",
  "Gadag",
  "Dharwad",
  "Haveri",
  "Bagalkot",
] as const;

export interface DemoChildRecord {
  child_id: string;
  age_months: number;
  gender: "Male" | "Female";
  district: string;
  height_cm: number;
  weight_kg: number;
  bmi: number;
  haz: number;
  waz: number;
  whz: number;
  risk_label: "Low" | "Medium" | "High";
  family_income: string;
  mother_education: string;
  household_size: number;
  vaccination_status: "Complete" | "Partial";
  breastfeeding: "Yes" | "No";
  mid_day_meal: number;
  icds_enrolled: number;
  poshan_abhiyaan: number;
  iron_deficiency: number;
  vitamin_a_deficiency: number;
  protein_deficiency: number;
  zinc_deficiency: number;
  stunting: number;
  wasting: number;
  underweight: number;
}

let cachedRecords: DemoChildRecord[] | null = null;

// Deterministic LCG PRNG so SSR/CSR & repeated visits produce identical counts.
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export function getDemoRecords(): DemoChildRecord[] {
  if (cachedRecords) return cachedRecords;
  const rng = createRng(20260717);
  const incomes = ["Below Poverty", "Low Income", "Middle+"];
  const edus = ["No Education", "Primary", "Secondary", "Graduate+"];

  const records: DemoChildRecord[] = [];
  for (let i = 0; i < 5000; i++) {
    // Match IEEE ICACT 2026 class distribution: 4215 Low (84.3%), 719 Medium (14.4%), 66 High (1.3%)
    const risk_label: "Low" | "Medium" | "High" =
      i < 66 ? "High" : i < 66 + 719 ? "Medium" : "Low";

    const age_months = 6 + Math.floor(rng() * 54);
    const gender: "Male" | "Female" = rng() < 0.5 ? "Male" : "Female";
    const district = KARNATAKA_DISTRICTS[i % KARNATAKA_DISTRICTS.length];

    const severityShift = risk_label === "High" ? -2.2 : risk_label === "Medium" ? -1.0 : 0.2;
    const baseHeight = 60 + age_months * 0.65 + (rng() - 0.5) * 6;
    const baseWeight = 5.4 + age_months * 0.17 + severityShift + (rng() - 0.5) * 1.4;
    const height_cm = +Math.max(52, baseHeight).toFixed(1);
    const weight_kg = +Math.max(4.0, baseWeight).toFixed(1);
    const bmi = +(weight_kg / ((height_cm / 100) ** 2)).toFixed(1);
    const waz = +((weight_kg - (5 + age_months * 0.15)) / 1.2).toFixed(2);
    const haz = +((height_cm - (60 + age_months * 0.3)) / 2.5).toFixed(2);
    const whz = +(bmi - 15.5).toFixed(2);

    const iron_deficiency = rng() < (risk_label === "High" ? 0.62 : 0.152) ? 1 : 0;
    const vitamin_a_deficiency = rng() < (risk_label === "High" ? 0.55 : 0.143) ? 1 : 0;
    const protein_deficiency = rng() < (risk_label === "High" ? 0.52 : 0.092) ? 1 : 0;
    const zinc_deficiency = rng() < (risk_label === "High" ? 0.45 : 0.111) ? 1 : 0;
    const stunting = haz < -2 ? 1 : 0;
    const wasting = whz < -2 ? 1 : 0;
    const underweight = waz < -2 ? 1 : 0;

    records.push({
      child_id: `KA${String(i + 1).padStart(5, "0")}`,
      age_months,
      gender,
      district,
      height_cm,
      weight_kg,
      bmi,
      haz,
      waz,
      whz,
      risk_label,
      family_income: incomes[Math.floor(rng() * incomes.length)],
      mother_education: edus[Math.floor(rng() * edus.length)],
      household_size: 3 + Math.floor(rng() * 5),
      vaccination_status: rng() < 0.78 ? "Complete" : "Partial",
      breastfeeding: age_months <= 24 || rng() < 0.6 ? "Yes" : "No",
      mid_day_meal: age_months >= 36 && rng() < 0.78 ? 1 : 0,
      icds_enrolled: rng() < 0.62 ? 1 : 0,
      poshan_abhiyaan: rng() < 0.57 ? 1 : 0,
      iron_deficiency,
      vitamin_a_deficiency,
      protein_deficiency,
      zinc_deficiency,
      stunting,
      wasting,
      underweight,
    });
  }

  cachedRecords = records;
  return records;
}

export const KARNATAKA_DISTRICTS = [
  "Ballari",
  "Belagavi",
  "Bengaluru Urban",
  "Dharwad",
  "Kalaburagi",
  "Mysuru",
  "Raichur",
  "Shivamogga",
  "Tumakuru",
  "Vijayapura",
] as const;

export const AGE_COHORTS = ["All", "0-6m", "6-24m", "24-60m"] as const;
export type AgeCohort = (typeof AGE_COHORTS)[number];

export interface DeficiencyMeta {
  key:
    | "iron_deficiency"
    | "vitamin_a_deficiency"
    | "protein_deficiency"
    | "zinc_deficiency"
    | "stunting"
    | "wasting"
    | "underweight";
  label: string;
  short: string;
  color: string;
  category: "anthropometric" | "micronutrient";
  action: string;
}

export const DEFICIENCIES: DeficiencyMeta[] = [
  {
    key: "iron_deficiency",
    label: "Iron Deficiency",
    short: "Iron",
    color: "#845E2C",
    category: "micronutrient",
    action: "Iron-folic acid supplementation and dietary counselling for mothers",
  },
  {
    key: "vitamin_a_deficiency",
    label: "Vitamin A Deficiency",
    short: "Vitamin A",
    color: "#A67B44",
    category: "micronutrient",
    action: "Distribute Vitamin A supplements via Anganwadi centres immediately",
  },
  {
    key: "protein_deficiency",
    label: "Protein Deficiency",
    short: "Protein",
    color: "#9A6D38",
    category: "micronutrient",
    action: "Protein-rich supplementary nutrition through ICDS and POSHAN programmes",
  },
  {
    key: "zinc_deficiency",
    label: "Zinc Deficiency",
    short: "Zinc",
    color: "#75675C",
    category: "micronutrient",
    action: "Zinc supplementation during diarrhoea episodes and routine ICDS care",
  },
  {
    key: "stunting",
    label: "Stunting (HAZ < -2 SD)",
    short: "Stunting",
    color: "#A8432E",
    category: "anthropometric",
    action: "Long-term dietary diversity programme and monthly height-for-age tracking",
  },
  {
    key: "wasting",
    label: "Wasting (WHZ < -2 SD)",
    short: "Wasting",
    color: "#B95D3A",
    category: "anthropometric",
    action: "Urgent NRC therapeutic feeding referral and weekly Anganwadi home visits",
  },
  {
    key: "underweight",
    label: "Underweight (WAZ < -2 SD)",
    short: "Underweight",
    color: "#54463C",
    category: "anthropometric",
    action: "Enroll in POSHAN Abhiyaan supplementary nutrition and monitor bi-weekly",
  },
];

export const WELFARE_SCHEMES = [
  {
    key: "poshan_abhiyaan" as const,
    name: "POSHAN Abhiyaan",
    color: "#A67B44",
    eligibilityRule: "All children 0–60 months",
    minAgeMonths: 0,
    desc: "Supplementary nutrition, anaemia control & growth monitoring",
  },
  {
    key: "icds_enrolled" as const,
    name: "ICDS Programme",
    color: "#226048",
    eligibilityRule: "All children 0–60 months",
    minAgeMonths: 0,
    desc: "Integrated Child Development Services via Anganwadi centres",
  },
  {
    key: "mid_day_meal" as const,
    name: "Mid-Day Meal / Balavatika",
    color: "#845E2C",
    eligibilityRule: "Pre-school cohort 36–60 months",
    minAgeMonths: 36,
    desc: "Hot cooked pre-school nutrition meal (ages 3–5 years)",
  },
] as const;

export function matchesAgeBand(ageMonths: number, ageBand: string): boolean {
  if (!ageBand || ageBand === "All") return true;
  if (ageBand === "0-6m") return ageMonths < 6;
  if (ageBand === "6-24m") return ageMonths >= 6 && ageMonths < 24;
  if (ageBand === "24-60m") return ageMonths >= 24;
  return true;
}

export function isTruthyFlag(val: unknown): boolean {
  return val === 1 || val === true || val === "true" || val === "Yes" || val === "yes";
}

/** Escape a CSV cell against RFC 4180 delimiters and spreadsheet formula injection (=, +, -, @, tab, CR). */
export function escapeCsvCell(val: unknown): string {
  const raw = val === null || val === undefined ? "" : String(val);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

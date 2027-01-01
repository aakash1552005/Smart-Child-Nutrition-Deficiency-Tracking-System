import { createClient } from "@/lib/supabase";
import {
  DEFICIENCIES,
  KARNATAKA_DISTRICTS,
  isTruthyFlag,
  matchesAgeBand,
} from "@/lib/constants";
import { predictFull } from "@/lib/ml-api";
import {
  listOfflineCaptures,
  removeOfflineCapture,
  updateOfflineCapture,
  type OfflineChildPayload,
  type OfflineVisitPayload,
} from "@/lib/offline-queue";

export interface OverviewSummary {
  total: number;
  high: number;
  medium: number;
  low: number;
  vaccinated: number;
  breastfed: number;
  districts_covered: number;
  iron_count: number;
  vitamin_a_count: number;
  protein_count: number;
  zinc_count: number;
  stunting_count: number;
  wasting_count: number;
  underweight_count: number;
  poshan_count: number;
  icds_count: number;
  mdm_count: number;
  high_risk_intervened?: number;
  pending_referrals?: number;
  muac_sam_count?: number;
  lab_confirmed_count?: number;
  mom_high_delta?: number | null;
}

export interface GrowthVisitRecord {
  id: string;
  child_id: string;
  district: string;
  visit_date: string;
  age_months: number;
  weight_kg: number;
  height_cm: number;
  muac_cm: number | null;
  hemoglobin_g_dl: number | null;
  haz: number | null;
  waz: number | null;
  whz: number | null;
  risk_label: string;
  notes: string;
  recorded_by: string | null;
  created_at: string;
}

export interface DistrictStat {
  district: string;
  total: number;
  low: number;
  medium: number;
  high: number;
}

export interface OverviewMetricsResponse {
  summary: OverviewSummary;
  districts: DistrictStat[];
  source: "rpc" | "fallback_query";
}

export interface DeficiencyHotspot {
  district: string;
  count: number;
}

export interface DeficiencyMatrixResponse {
  totals: {
    total_children: number;
    zero_def: number;
    one_def: number;
    two_def: number;
    three_plus_def: number;
  };
  hotspots: Record<string, DeficiencyHotspot[]>;
  counts: Record<string, number>;
  source: "rpc" | "fallback_query";
}

export interface SchemeCoverageResponse {
  total: number;
  unenrolled_all: number;
  poshan_abhiyaan: { enrolled: number; eligible: number };
  icds_enrolled: { enrolled: number; eligible: number };
  mid_day_meal: { enrolled: number; eligible: number };
  by_district: { district: string; total: number; unenrolled_all: number }[];
  source: "rpc" | "fallback_query";
}

export interface SystemSettingsRecord {
  id: number;
  high_risk_threshold: number;
  medium_risk_threshold: number;
  alert_email: string;
  sync_interval_hours: number;
  last_sync_at: string | null;
  updated_by: string | null;
  updated_at: string | null;
}

async function fetchAllFilteredRecords(columns: string, district?: string, ageBand?: string) {
  const supabase = createClient();
  let all: Record<string, unknown>[] = [];
  let from = 0;
  const batchSize = 1000;
  while (true) {
    let query = supabase.from("child_records").select(columns).range(from, from + batchSize - 1);
    if (district && district !== "All") {
      query = query.eq("district", district);
    }
    const { data, error } = await query;
    if (error) throw error;
    if (!data || data.length === 0) break;
    all = all.concat(data as unknown as Record<string, unknown>[]);
    if (data.length < batchSize) break;
    from += batchSize;
  }
  if (ageBand && ageBand !== "All") {
    return all.filter((r) => matchesAgeBand(Number(r.age_months ?? 0), ageBand));
  }
  return all;
}

export async function fetchDistricts(): Promise<string[]> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase.rpc("get_districts");
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((r: { district: string }) => r.district).filter(Boolean);
    }
  } catch {
    // Graceful fallback if RPC migration has not been run yet
  }
  return [...KARNATAKA_DISTRICTS];
}

export async function fetchOverviewMetrics(
  district = "All",
  ageBand = "All"
): Promise<OverviewMetricsResponse> {
  const supabase = createClient();
  try {
    const { data, error } = await supabase.rpc("get_overview_metrics", {
      p_district: district === "All" ? null : district,
      p_age_band: ageBand === "All" ? null : ageBand,
    });
    if (!error && data && data.summary) {
      return {
        summary: data.summary,
        districts: data.districts ?? [],
        source: "rpc",
      };
    }
  } catch {
    // Fallback to paginated table scan if RPC is unavailable
  }

  const rows = await fetchAllFilteredRecords(
    "risk_label,district,age_months,iron_deficiency,vitamin_a_deficiency,protein_deficiency,zinc_deficiency,stunting,wasting,underweight,vaccination_status,breastfeeding,poshan_abhiyaan,icds_enrolled,mid_day_meal",
    district,
    ageBand
  );

  const isHigh = (v: unknown) => String(v ?? "").toLowerCase().includes("high");
  const isMed = (v: unknown) => {
    const s = String(v ?? "").toLowerCase();
    return s.includes("medium") || s.includes("mod");
  };
  const isLow = (v: unknown) => String(v ?? "").toLowerCase().includes("low");

  const dmap: Record<string, DistrictStat> = {};
  const summary: OverviewSummary = {
    total: rows.length,
    high: 0,
    medium: 0,
    low: 0,
    vaccinated: 0,
    breastfed: 0,
    districts_covered: 0,
    iron_count: 0,
    vitamin_a_count: 0,
    protein_count: 0,
    zinc_count: 0,
    stunting_count: 0,
    wasting_count: 0,
    underweight_count: 0,
    poshan_count: 0,
    icds_count: 0,
    mdm_count: 0,
  };

  for (const r of rows) {
    const d = String(r.district ?? "");
    if (d) {
      if (!dmap[d]) dmap[d] = { district: d, total: 0, low: 0, medium: 0, high: 0 };
      dmap[d].total++;
      if (isHigh(r.risk_label)) dmap[d].high++;
      else if (isMed(r.risk_label)) dmap[d].medium++;
      else dmap[d].low++;
    }
    if (isHigh(r.risk_label)) {
      summary.high++;
      if (isTruthyFlag(r.poshan_abhiyaan)) {
        summary.high_risk_intervened = (summary.high_risk_intervened ?? 0) + 1;
      }
    } else if (isMed(r.risk_label)) summary.medium++;
    else if (isLow(r.risk_label)) summary.low++;

    if (r.vaccination_status === "Complete") summary.vaccinated++;
    if (r.breastfeeding === "Yes") summary.breastfed++;
    if (isTruthyFlag(r.iron_deficiency)) summary.iron_count++;
    if (isTruthyFlag(r.vitamin_a_deficiency)) summary.vitamin_a_count++;
    if (isTruthyFlag(r.protein_deficiency)) summary.protein_count++;
    if (isTruthyFlag(r.zinc_deficiency)) summary.zinc_count++;
    if (isTruthyFlag(r.stunting)) summary.stunting_count++;
    if (isTruthyFlag(r.wasting)) summary.wasting_count++;
    if (isTruthyFlag(r.underweight)) summary.underweight_count++;
    if (isTruthyFlag(r.poshan_abhiyaan)) summary.poshan_count++;
    if (isTruthyFlag(r.icds_enrolled)) summary.icds_count++;
    if (isTruthyFlag(r.mid_day_meal)) summary.mdm_count++;
  }

  const districts = Object.values(dmap).sort(
    (a, b) => (b.total ? b.high / b.total : 0) - (a.total ? a.high / a.total : 0) || b.high - a.high
  );
  summary.districts_covered = districts.length;
  return { summary, districts, source: "fallback_query" };
}

export async function fetchDeficiencyMatrix(
  district = "All",
  ageBand = "All"
): Promise<DeficiencyMatrixResponse> {
  const supabase = createClient();
  try {
    const { data, error } = await supabase.rpc("get_deficiency_matrix", {
      p_district: district === "All" ? null : district,
      p_age_band: ageBand === "All" ? null : ageBand,
    });
    if (!error && data && data.totals) {
      return {
        totals: data.totals,
        hotspots: data.hotspots ?? {},
        counts: data.counts ?? {},
        source: "rpc",
      };
    }
  } catch {
    // Fallback below
  }

  const rows = await fetchAllFilteredRecords(
    "district,age_months,iron_deficiency,vitamin_a_deficiency,protein_deficiency,zinc_deficiency,stunting,wasting,underweight",
    district,
    ageBand
  );
  const counts: Record<string, number> = {};
  const hotspotMap: Record<string, Record<string, number>> = {};
  for (const def of DEFICIENCIES) {
    counts[def.key] = 0;
    hotspotMap[def.key] = {};
  }

  let zeroDef = 0;
  let oneDef = 0;
  let twoDef = 0;
  let threePlusDef = 0;

  for (const r of rows) {
    let rowSum = 0;
    const dist = String(r.district ?? "Unknown");
    for (const def of DEFICIENCIES) {
      if (isTruthyFlag(r[def.key])) {
        rowSum++;
        counts[def.key]++;
        hotspotMap[def.key][dist] = (hotspotMap[def.key][dist] ?? 0) + 1;
      }
    }
    if (rowSum === 0) zeroDef++;
    else if (rowSum === 1) oneDef++;
    else if (rowSum === 2) twoDef++;
    else threePlusDef++;
  }

  const hotspots: Record<string, DeficiencyHotspot[]> = {};
  for (const def of DEFICIENCIES) {
    hotspots[def.key] = Object.entries(hotspotMap[def.key])
      .map(([d, c]) => ({ district: d, count: c }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);
  }

  return {
    totals: {
      total_children: rows.length,
      zero_def: zeroDef,
      one_def: oneDef,
      two_def: twoDef,
      three_plus_def: threePlusDef,
    },
    hotspots,
    counts,
    source: "fallback_query",
  };
}

export async function fetchSchemeCoverage(district = "All"): Promise<SchemeCoverageResponse> {
  const supabase = createClient();
  try {
    const { data, error } = await supabase.rpc("get_scheme_coverage", {
      p_district: district === "All" ? null : district,
    });
    if (!error && data && typeof data.total === "number") {
      const mdm = data.mid_day_meal;
      if (!mdm || mdm.enrolled <= mdm.eligible) {
        return { ...data, source: "rpc" };
      }
    }
  } catch {
    // Fallback below
  }

  const rows = await fetchAllFilteredRecords(
    "district,age_months,poshan_abhiyaan,icds_enrolled,mid_day_meal",
    district
  );
  let poshan = 0;
  let icds = 0;
  let mdm = 0;
  let mdmEligible = 0;
  let unenrolledAll = 0;
  const distGap: Record<string, { district: string; total: number; unenrolled_all: number }> = {};

  for (const r of rows) {
    const d = String(r.district ?? "Unknown");
    if (!distGap[d]) distGap[d] = { district: d, total: 0, unenrolled_all: 0 };
    distGap[d].total++;

    const p = isTruthyFlag(r.poshan_abhiyaan);
    const i = isTruthyFlag(r.icds_enrolled);
    const m = isTruthyFlag(r.mid_day_meal);
    const isMdmEligible = Number(r.age_months ?? 0) >= 36;
    if (p) poshan++;
    if (i) icds++;
    if (isMdmEligible) {
      mdmEligible++;
      if (m) mdm++;
    }
    if (!p && !i && !m) {
      unenrolledAll++;
      distGap[d].unenrolled_all++;
    }
  }

  return {
    total: rows.length,
    unenrolled_all: unenrolledAll,
    poshan_abhiyaan: { enrolled: poshan, eligible: rows.length },
    icds_enrolled: { enrolled: icds, eligible: rows.length },
    mid_day_meal: { enrolled: mdm, eligible: mdmEligible },
    by_district: Object.values(distGap).sort((a, b) => b.unenrolled_all - a.unenrolled_all),
    source: "fallback_query",
  };
}

export async function fetchChildRecords(filters?: {
  district?: string;
  risk_label?: string;
  age_band?: string;
  min_age_months?: number;
  search?: string;
  limit?: number;
  offset?: number;
  scheme_unenrolled?: string;
  deficiency?: string;
  vaccination_incomplete?: boolean;
}) {
  const supabase = createClient();
  let query = supabase.from("child_records").select("*", { count: "exact" });

  if (filters?.district && filters.district !== "All") {
    query = query.eq("district", filters.district);
  }
  if (filters?.risk_label && filters.risk_label !== "All") {
    query = query.ilike("risk_label", `%${filters.risk_label}%`);
  }
  if (filters?.age_band === "0-6m") {
    query = query.lt("age_months", 6);
  } else if (filters?.age_band === "6-24m") {
    query = query.gte("age_months", 6).lt("age_months", 24);
  } else if (filters?.age_band === "24-60m") {
    query = query.gte("age_months", 24);
  }
  if (typeof filters?.min_age_months === "number" && filters.min_age_months > 0) {
    query = query.gte("age_months", filters.min_age_months);
  }
  if (filters?.search) {
    query = query.ilike("child_id", `%${filters.search}%`);
  }
  if (filters?.scheme_unenrolled) {
    query = query.eq(filters.scheme_unenrolled, 0);
  }
  if (filters?.deficiency && DEFICIENCIES.some((d) => d.key === filters.deficiency)) {
    query = query.eq(filters.deficiency, 1);
  }
  if (filters?.vaccination_incomplete) {
    query = query.neq("vaccination_status", "Complete");
  }

  query = query
    .order("child_id", { ascending: true })
    .range(filters?.offset ?? 0, (filters?.offset ?? 0) + (filters?.limit ?? 50) - 1);

  const { data, error, count } = await query;
  return { data: data ?? [], error, count: count ?? 0 };
}

export async function logAudit(
  module: string,
  action: string,
  targetId?: string,
  metadata: Record<string, unknown> = {}
) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    await supabase.from("audit_logs").insert([
      {
        actor_user_id: user?.id ?? null,
        actor_email: user?.email ?? "unknown@cnit.local",
        module,
        action,
        target_id: targetId ?? null,
        metadata,
      },
    ]);
  } catch {
    // Do not block UI mutations if audit_logs table is not yet migrated
  }
}

export async function enrollChildInScheme(
  childId: string,
  district: string,
  schemeKey: "poshan_abhiyaan" | "icds_enrolled" | "mid_day_meal",
  notes = ""
) {
  const supabase = createClient();
  const { error: updErr } = await supabase
    .from("child_records")
    .update({ [schemeKey]: 1 })
    .eq("child_id", childId);
  if (updErr) throw updErr;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  await supabase
    .from("interventions")
    .insert([
      {
        child_id: childId,
        district,
        action_type: `Enrolled in ${schemeKey}`,
        scheme_key: schemeKey,
        status: "enrolled",
        notes,
        created_by: user?.email ?? null,
      },
    ])
    .then(() => {}, () => {});

  await logAudit("Schemes", `Enrolled ${childId} in ${schemeKey}`, childId, { district });
}

export async function recordIntervention(payload: {
  child_id: string;
  district: string;
  action_type: string;
  status: "pending" | "referred" | "enrolled" | "resolved";
  notes: string;
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from("interventions")
    .insert([{ ...payload, created_by: user?.email ?? null }])
    .select()
    .single();
  if (error) throw error;
  await logAudit("Interventions", `${payload.action_type} (${payload.status})`, payload.child_id, {
    district: payload.district,
  });
  return data;
}

export async function fetchChildInterventions(childId: string) {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("interventions")
      .select("*")
      .eq("child_id", childId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) return [];
    return data ?? [];
  } catch {
    return [];
  }
}

export async function fetchAuditLogs(limit = 50) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("audit_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  return { data: data ?? [], error };
}

export async function fetchSystemSettings(): Promise<{
  data: SystemSettingsRecord | null;
  error: unknown;
}> {
  const supabase = createClient();
  const { data, error } = await supabase.from("system_settings").select("*").eq("id", 1).maybeSingle();
  return { data: data as SystemSettingsRecord | null, error };
}

export async function updateSystemSettings(patch: Partial<SystemSettingsRecord>) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from("system_settings")
    .upsert(
      [
        {
          id: 1,
          ...patch,
          updated_by: user?.email ?? null,
          updated_at: new Date().toISOString(),
        },
      ],
      { onConflict: "id" }
    )
    .select()
    .single();
  if (!error) {
    await logAudit("Settings", "Updated risk thresholds and system configuration", "system_settings", patch);
  }
  return { data, error };
}

export async function fetchProfiles() {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .order("created_at", { ascending: false });
  return { data: data ?? [], error };
}

export type StaffRole = "state_admin" | "district_officer" | "analyst" | "viewer";

export type AdminUsersPayload =
  | {
      action: "invite";
      email: string;
      full_name: string;
      role: StaffRole;
      district?: string | null;
    }
  | {
      action: "update_role";
      user_id: string;
      role: StaffRole;
      district?: string | null;
    }
  | {
      action: "toggle_active";
      user_id: string;
      active: boolean;
    };

async function extractEdgeError(error: unknown, fallback: string): Promise<string> {
  if (!error || typeof error !== "object") return fallback;
  const errObj = error as { message?: string; context?: Response };
  if (errObj.context && typeof errObj.context.json === "function") {
    try {
      const body = await errObj.context.clone().json();
      if (body?.error) return String(body.error);
    } catch {
      // Ignore parse failures and fall back to message
    }
  }
  return errObj.message || fallback;
}

export async function invokeAdminUsers(payload: AdminUsersPayload): Promise<{
  ok: boolean;
  user_id?: string;
  error?: string;
}> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke("admin-users", {
    body: payload,
  });
  if (error) {
    return { ok: false, error: await extractEdgeError(error, "Failed to invoke admin-users Edge Function.") };
  }
  if (data?.error) {
    return { ok: false, error: String(data.error) };
  }
  return { ok: true, user_id: data?.user_id };
}

export async function triggerHighRiskAlert(payload: {
  child_id?: string;
  district?: string;
  risk_label?: string;
  alert_email?: string;
  test?: boolean;
}): Promise<{
  ok: boolean;
  target_email?: string;
  delivery?: string;
  error?: string;
}> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke("high-risk-alert", {
    body: payload,
  });
  if (error) {
    return { ok: false, error: await extractEdgeError(error, "Failed to invoke high-risk-alert Edge Function.") };
  }
  if (data?.error) {
    return { ok: false, error: String(data.error) };
  }
  return {
    ok: true,
    target_email: data?.target_email,
    delivery: data?.delivery,
  };
}

export async function fetchChildVisits(childId: string): Promise<GrowthVisitRecord[]> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("growth_visits")
      .select("*")
      .eq("child_id", childId)
      .order("visit_date", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(50);
    if (error) return [];
    return (data as GrowthVisitRecord[]) ?? [];
  } catch {
    return [];
  }
}

export async function fetchMonthlyRiskSeries(
  district = "All",
  ageBand = "All"
): Promise<{ month: string; high_count: number; medium_count: number; low_count: number }[]> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase.rpc("get_monthly_risk_series", {
      p_district: district === "All" ? null : district,
      p_age_band: ageBand === "All" ? null : ageBand,
    });
    if (error && ageBand === "All") {
      // Compatibility fallback if 2-arg RPC is not yet deployed
      const retry = await supabase.rpc("get_monthly_risk_series", {
        p_district: district === "All" ? null : district,
      });
      if (!retry.error && Array.isArray(retry.data)) return retry.data;
    }
    if (error || !Array.isArray(data)) return [];
    return data;
  } catch {
    return [];
  }
}

export async function registerChildRecord(payload: OfflineChildPayload): Promise<{
  child_id: string;
  risk_label: string;
  alertNote: string;
}> {
  const supabase = createClient();
  const wt = payload.weight_kg;
  const ht = payload.height_cm;
  let bmi = +(wt / (ht / 100) ** 2).toFixed(1);
  let waz = 0;
  let haz = 0;
  let whz = 0;
  let riskLabel =
    payload.wasting === 1 ||
    payload.stunting === 1 ||
    (payload.muac_cm !== null && payload.muac_cm !== undefined && payload.muac_cm < 11.5)
      ? "High Risk"
      : payload.underweight === 1 ||
          payload.vitamin_a_deficiency === 1 ||
          payload.iron_deficiency === 1 ||
          (payload.muac_cm !== null && payload.muac_cm !== undefined && payload.muac_cm < 12.5)
        ? "Medium Risk"
        : "Low Risk";

  let mlScored = false;
  try {
    const ml = await predictFull({
      age_months: payload.age_months,
      gender: payload.gender,
      district: payload.district,
      weight_kg: wt,
      height_cm: ht,
      muac_cm: payload.muac_cm ?? undefined,
      hemoglobin_g_dl: payload.hemoglobin_g_dl ?? undefined,
      lab_confirmed: payload.lab_confirmed,
      family_income: payload.family_income,
      mother_education: payload.mother_education,
      household_size: payload.household_size,
      vaccination_status: payload.vaccination_status,
      poshan_abhiyaan: payload.poshan_abhiyaan,
      vitamin_a: payload.vitamin_a_deficiency,
      iron: payload.iron_deficiency,
      protein_deficiency: payload.protein_deficiency,
      zinc_deficiency: payload.zinc_deficiency,
      underweight: payload.underweight,
      wasting: payload.wasting,
      stunting: payload.stunting,
      high_risk_threshold: payload.high_risk_threshold,
      medium_risk_threshold: payload.medium_risk_threshold,
    });
    bmi = ml.bmi ?? bmi;
    waz = ml.z_scores?.waz ?? 0;
    haz = ml.z_scores?.haz ?? 0;
    whz = ml.z_scores?.whz ?? 0;
    riskLabel = `${ml.risk.risk_level} Risk`;
    mlScored = true;
  } catch {
    // Graceful heuristic fallback if ML API is sleeping — preserve user-entered flags
  }

  const child_id = payload.child_id || `KA${Math.floor(10000 + Math.random() * 89999)}`;
  if (payload.child_id) {
    const { data: existing } = await supabase
      .from("child_records")
      .select("child_id, risk_label")
      .eq("child_id", payload.child_id)
      .maybeSingle();
    if (existing) {
      return {
        child_id: existing.child_id,
        risk_label: existing.risk_label || riskLabel,
        alertNote: "",
      };
    }
  }

  const row: Record<string, unknown> = {
    child_id,
    age_months: payload.age_months,
    gender: payload.gender,
    district: payload.district,
    weight_kg: wt,
    height_cm: ht,
    bmi,
    waz,
    haz,
    whz,
    risk_label: riskLabel,
    vaccination_status: payload.vaccination_status,
    breastfeeding: payload.breastfeeding,
    poshan_abhiyaan: payload.poshan_abhiyaan,
    icds_enrolled: 0,
    mid_day_meal: 0,
    vitamin_a_deficiency: payload.vitamin_a_deficiency,
    iron_deficiency:
      payload.iron_deficiency ||
      (payload.hemoglobin_g_dl !== null &&
        payload.hemoglobin_g_dl !== undefined &&
        payload.hemoglobin_g_dl < 11.0)
        ? 1
        : 0,
    protein_deficiency: payload.protein_deficiency,
    zinc_deficiency: payload.zinc_deficiency,
    underweight: payload.underweight || (mlScored && waz < -2 ? 1 : 0),
    wasting:
      payload.wasting ||
      (mlScored && whz < -2) ||
      (payload.muac_cm !== null && payload.muac_cm !== undefined && payload.muac_cm < 12.5)
        ? 1
        : 0,
    stunting: payload.stunting || (mlScored && haz < -2 ? 1 : 0),
    family_income: payload.family_income,
    mother_education: payload.mother_education,
    household_size: payload.household_size,
  };

  if (payload.muac_cm !== undefined && payload.muac_cm !== null) {
    row.muac_cm = payload.muac_cm;
  }
  if (payload.hemoglobin_g_dl !== undefined && payload.hemoglobin_g_dl !== null) {
    row.hemoglobin_g_dl = payload.hemoglobin_g_dl;
    row.lab_confirmed = true;
  } else if (payload.lab_confirmed !== undefined) {
    row.lab_confirmed = payload.lab_confirmed;
  }

  let { error } = await supabase.from("child_records").insert([row]);
  if (error && String(error.message || "").includes("column")) {
    // Graceful compatibility if 20270101 columns are not yet applied in SQL Editor
    delete row.muac_cm;
    delete row.hemoglobin_g_dl;
    delete row.lab_confirmed;
    const retry = await supabase.from("child_records").insert([row]);
    error = retry.error;
  }
  if (error) throw error;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  await supabase
    .from("growth_visits")
    .insert([
      {
        child_id,
        district: payload.district,
        age_months: payload.age_months,
        weight_kg: wt,
        height_cm: ht,
        muac_cm: payload.muac_cm ?? null,
        hemoglobin_g_dl: payload.hemoglobin_g_dl ?? null,
        haz,
        waz,
        whz,
        risk_label: riskLabel,
        notes: "Initial registration intake",
        recorded_by: user?.email ?? null,
      },
    ])
    .then(() => {}, () => {});

  await logAudit("Add Child", `Registered ${child_id} (${riskLabel}) in ${payload.district}`, child_id);

  let alertNote = "";
  const isCritical =
    riskLabel === "High Risk" ||
    (payload.muac_cm !== null && payload.muac_cm !== undefined && payload.muac_cm < 11.5);
  if (isCritical) {
    const alertRes = await triggerHighRiskAlert({
      child_id,
      district: payload.district,
      risk_label: riskLabel,
      alert_email: payload.alert_email,
    });
    if (alertRes.ok) {
      alertNote = ` · Alert logged for ${alertRes.target_email ?? "admin"}`;
    }
  }

  return { child_id, risk_label: riskLabel, alertNote };
}

export async function recordGrowthVisit(payload: OfflineVisitPayload): Promise<{
  risk_label: string;
  haz: number;
  waz: number;
  whz: number;
}> {
  const supabase = createClient();
  let waz = 0;
  let haz = 0;
  let whz = 0;
  let mlScored = false;
  let riskLabel =
    payload.muac_cm !== null && payload.muac_cm !== undefined && payload.muac_cm < 11.5
      ? "High Risk"
      : payload.muac_cm !== null && payload.muac_cm !== undefined && payload.muac_cm < 12.5
        ? "Medium Risk"
        : "Low Risk";

  try {
    const ml = await predictFull({
      age_months: payload.age_months,
      gender: payload.gender || "Female",
      district: payload.district,
      weight_kg: payload.weight_kg,
      height_cm: payload.height_cm,
      muac_cm: payload.muac_cm ?? undefined,
      hemoglobin_g_dl: payload.hemoglobin_g_dl ?? undefined,
      high_risk_threshold: payload.high_risk_threshold,
      medium_risk_threshold: payload.medium_risk_threshold,
    });
    waz = ml.z_scores?.waz ?? 0;
    haz = ml.z_scores?.haz ?? 0;
    whz = ml.z_scores?.whz ?? 0;
    riskLabel = `${ml.risk.risk_level} Risk`;
    mlScored = true;
  } catch {
    // Preserve existing child_records Z-scores & flags when ML API is offline
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error: visitErr } = await supabase.from("growth_visits").insert([
    {
      child_id: payload.child_id,
      district: payload.district,
      age_months: payload.age_months,
      weight_kg: payload.weight_kg,
      height_cm: payload.height_cm,
      muac_cm: payload.muac_cm ?? null,
      hemoglobin_g_dl: payload.hemoglobin_g_dl ?? null,
      haz: mlScored ? haz : null,
      waz: mlScored ? waz : null,
      whz: mlScored ? whz : null,
      risk_label: riskLabel,
      notes: payload.notes?.trim() || "Follow-up growth monitoring visit",
      recorded_by: user?.email ?? null,
    },
  ]);
  if (visitErr) throw visitErr;

  const snapPatch: Record<string, unknown> = {
    age_months: payload.age_months,
    weight_kg: payload.weight_kg,
    height_cm: payload.height_cm,
    bmi: +(payload.weight_kg / (payload.height_cm / 100) ** 2).toFixed(1),
  };
  if (mlScored) {
    snapPatch.haz = haz;
    snapPatch.waz = waz;
    snapPatch.whz = whz;
    snapPatch.risk_label = riskLabel;
    snapPatch.wasting =
      whz < -2 || (payload.muac_cm !== null && payload.muac_cm !== undefined && payload.muac_cm < 12.5)
        ? 1
        : 0;
    snapPatch.stunting = haz < -2 ? 1 : 0;
    snapPatch.underweight = waz < -2 ? 1 : 0;
  } else {
    // Only escalate wasting/risk when MUAC confirms SAM/MAM; never wipe existing flags to 0
    if (payload.muac_cm !== null && payload.muac_cm !== undefined && payload.muac_cm < 12.5) {
      snapPatch.wasting = 1;
      if (payload.muac_cm < 11.5) snapPatch.risk_label = "High Risk";
    }
  }
  if (payload.muac_cm !== undefined && payload.muac_cm !== null) snapPatch.muac_cm = payload.muac_cm;
  if (payload.hemoglobin_g_dl !== undefined && payload.hemoglobin_g_dl !== null) {
    snapPatch.hemoglobin_g_dl = payload.hemoglobin_g_dl;
    snapPatch.lab_confirmed = true;
    if (payload.hemoglobin_g_dl < 11.0) snapPatch.iron_deficiency = 1;
  }

  const { error: snapErr } = await supabase
    .from("child_records")
    .update(snapPatch)
    .eq("child_id", payload.child_id);
  if (snapErr) throw snapErr;
  await logAudit(
    "Growth Visit",
    `Follow-up recorded for ${payload.child_id} (${riskLabel}${payload.muac_cm ? `, MUAC ${payload.muac_cm}cm` : ""})`,
    payload.child_id
  );

  if (
    riskLabel === "High Risk" ||
    (payload.muac_cm !== null && payload.muac_cm !== undefined && payload.muac_cm < 11.5)
  ) {
    await triggerHighRiskAlert({
      child_id: payload.child_id,
      district: payload.district,
      risk_label: riskLabel,
      alert_email: payload.alert_email,
    });
  }

  return { risk_label: riskLabel, haz, waz, whz };
}

let activeSyncPromise: Promise<{ synced: number; failed: number }> | null = null;

async function runOfflineSync(): Promise<{ synced: number; failed: number }> {
  const pending = await listOfflineCaptures();
  let synced = 0;
  let failed = 0;
  for (const item of pending) {
    if ((item.attempts ?? 0) >= 5) {
      failed++;
      continue;
    }
    try {
      if (item.kind === "add_child") {
        await registerChildRecord(item.payload);
      } else {
        await recordGrowthVisit(item.payload);
      }
      await removeOfflineCapture(item.id);
      synced++;
    } catch (err) {
      await updateOfflineCapture({
        ...item,
        attempts: (item.attempts ?? 0) + 1,
        lastError: err instanceof Error ? err.message : "Sync failed",
      }).catch(() => {});
      failed++;
    }
  }
  return { synced, failed };
}

export async function syncOfflineCaptures(): Promise<{ synced: number; failed: number }> {
  if (activeSyncPromise) return activeSyncPromise;
  const run = async () => {
    if (typeof navigator !== "undefined" && navigator.locks?.request) {
      return navigator.locks.request("cnit-offline-sync", () => runOfflineSync());
    }
    return runOfflineSync();
  };
  activeSyncPromise = run().finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

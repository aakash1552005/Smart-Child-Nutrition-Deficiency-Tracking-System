import { createClient } from "@/lib/supabase";

const DEFICIENCY_KEYS = [
  "iron_deficiency",
  "vitamin_a_deficiency",
  "protein_deficiency",
  "zinc_deficiency",
  "stunting",
  "wasting",
  "underweight",
] as const;

const DEFICIENCY_LABELS: Record<(typeof DEFICIENCY_KEYS)[number], string> = {
  iron_deficiency: "Iron Deficiency",
  vitamin_a_deficiency: "Vitamin A Deficiency",
  protein_deficiency: "Protein Deficiency",
  zinc_deficiency: "Zinc Deficiency",
  stunting: "Stunting",
  wasting: "Wasting",
  underweight: "Underweight",
};

const DEFICIENCY_COLORS: Record<(typeof DEFICIENCY_KEYS)[number], string> = {
  iron_deficiency: "#8b5cf6",
  vitamin_a_deficiency: "#ec4899",
  protein_deficiency: "#f59e0b",
  zinc_deficiency: "#60a5fa",
  stunting: "#ef4444",
  wasting: "#f97316",
  underweight: "#3b82f6",
};

export async function fetchChildRecords(filters?: {
  district?: string;
  risk_label?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  const supabase = createClient();
  let query = supabase.from("child_records").select("*", { count: "exact" });

  if (filters?.district && filters.district !== "All") {
    query = query.eq("district", filters.district);
  }
  if (filters?.risk_label && filters.risk_label !== "All") {
    query = query.ilike("risk_label", `%${filters.risk_label}%`);
  }
  if (filters?.search) {
    query = query.ilike("child_id", `%${filters.search}%`);
  }

  query = query
    .order("child_id", { ascending: true })
    .range(filters?.offset ?? 0, (filters?.offset ?? 0) + (filters?.limit ?? 50) - 1);

  const { data, error, count } = await query;
  return { data: data ?? [], error, count: count ?? 0 };
}

export async function fetchDashboardStats() {
  const supabase = createClient();
  const [totalRes, highRes, medRes, lowRes, poshanRes] = await Promise.all([
    supabase.from("child_records").select("*", { count: "exact", head: true }),
    supabase.from("child_records").select("*", { count: "exact", head: true }).ilike("risk_label", "%high%"),
    supabase.from("child_records").select("*", { count: "exact", head: true }).ilike("risk_label", "%medium%"),
    supabase.from("child_records").select("*", { count: "exact", head: true }).ilike("risk_label", "%low%"),
    supabase.from("child_records").select("*", { count: "exact", head: true }).eq("poshan_abhiyaan", 1),
  ]);

  const total = totalRes.count ?? 0;
  return {
    total,
    high: highRes.count ?? 0,
    medium: medRes.count ?? 0,
    low: lowRes.count ?? 0,
    healthy: lowRes.count ?? 0,
    coverage: total ? Math.round(((poshanRes.count ?? 0) / total) * 1000) / 10 : 0,
    error: totalRes.error,
  };
}

export async function fetchDeficiencyStats() {
  const supabase = createClient();
  const { count: total, error } = await supabase
    .from("child_records")
    .select("*", { count: "exact", head: true });
  if (error || !total) return [];

  const counts = await Promise.all(
    DEFICIENCY_KEYS.map((k) =>
      supabase.from("child_records").select("*", { count: "exact", head: true }).eq(k, 1)
    )
  );

  return DEFICIENCY_KEYS.map((k, i) => ({
    name: DEFICIENCY_LABELS[k],
    value: Math.round(((counts[i].count ?? 0) / total) * 1000) / 10,
    color: DEFICIENCY_COLORS[k],
  }));
}

"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Search, Download, RefreshCw, Eye, X } from "lucide-react";
import { DEFICIENCIES, escapeCsvCell } from "@/lib/constants";
import { fetchChildRecords, logAudit } from "@/lib/supabase-data";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { ErrorBanner } from "@/components/dashboard/Skeletons";

const BOOL_COLS = new Set([
  "vaccination_status",
  "breastfeeding",
  "mid_day_meal",
  "icds_enrolled",
  "poshan_abhiyaan",
  "iron_deficiency",
  "vitamin_a_deficiency",
  "protein_deficiency",
  "zinc_deficiency",
  "stunting",
  "wasting",
  "underweight",
]);

const DISPLAY_COLS = [
  "child_id",
  "age_months",
  "gender",
  "district",
  "height_cm",
  "weight_kg",
  "muac_cm",
  "bmi",
  "haz",
  "waz",
  "whz",
  "risk_label",
  "family_income",
  "mother_education",
  "household_size",
  "vaccination_status",
  "breastfeeding",
  "mid_day_meal",
  "icds_enrolled",
  "poshan_abhiyaan",
  "iron_deficiency",
  "vitamin_a_deficiency",
  "protein_deficiency",
  "zinc_deficiency",
  "stunting",
  "wasting",
  "underweight",
];

const COL_LABELS: Record<string, string> = {
  child_id: "Child ID",
  age_months: "Age",
  gender: "Gender",
  district: "District",
  height_cm: "Height",
  weight_kg: "Weight",
  muac_cm: "MUAC",
  bmi: "BMI",
  haz: "HAZ",
  waz: "WAZ",
  whz: "WHZ",
  risk_label: "Risk",
  family_income: "Income",
  mother_education: "Mother Edu",
  household_size: "HH Size",
  vaccination_status: "Vaccinated",
  breastfeeding: "Breastfed",
  mid_day_meal: "Mid-Day Meal",
  icds_enrolled: "ICDS",
  poshan_abhiyaan: "POSHAN",
  iron_deficiency: "Iron Def.",
  vitamin_a_deficiency: "Vit-A Def.",
  protein_deficiency: "Protein Def.",
  zinc_deficiency: "Zinc Def.",
  stunting: "Stunting",
  wasting: "Wasting",
  underweight: "Underweight",
};

const PAGE_SIZE = 50;

function RecordsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { district, ageBand, districts, openChildDrawer } = useDashboardContext();

  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [localDist, setLocalDist] = useState("UseGlobal");
  const [risk, setRisk] = useState("All");
  const [deficiency, setDeficiency] = useState("All");
  const [vacIncomplete, setVacIncomplete] = useState(false);

  useEffect(() => {
    const qRisk = searchParams.get("risk");
    const qDef = searchParams.get("deficiency");
    const qVac = searchParams.get("vaccination");
    if (qRisk && ["All", "High", "Medium", "Low"].includes(qRisk)) {
      setRisk(qRisk);
    }
    if (qDef && DEFICIENCIES.some((d) => d.key === qDef)) {
      setDeficiency(qDef);
    }
    if (qVac === "incomplete") {
      setVacIncomplete(true);
    }
    setPage(0);
  }, [searchParams]);

  const effectiveDistrict = localDist === "UseGlobal" ? district : localDist;

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: [
      "records",
      effectiveDistrict,
      ageBand,
      risk,
      deficiency,
      vacIncomplete,
      search,
      page,
    ],
    queryFn: () =>
      fetchChildRecords({
        district: effectiveDistrict,
        age_band: ageBand,
        risk_label: risk,
        deficiency: deficiency === "All" ? undefined : deficiency,
        vaccination_incomplete: vacIncomplete,
        search,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      }),
  });

  const records = data?.data ?? [];
  const total = data?.count ?? 0;
  const totalPages = Math.ceil(total / PAGE_SIZE);

  function clearSpecialFilters() {
    setRisk("All");
    setDeficiency("All");
    setVacIncomplete(false);
    setPage(0);
    router.replace("/dashboard/records");
  }

  function exportCSV() {
    if (!records.length) return;
    const rows = records.map((r: any) =>
      DISPLAY_COLS.map((c) => escapeCsvCell(r[c])).join(",")
    );
    const blob = new Blob([[DISPLAY_COLS.join(","), ...rows].join("\n")], {
      type: "text/csv",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `child_records_p${page + 1}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    logAudit("Records", `Exported ${records.length} rows on page ${page + 1}`);
  }

  function renderVal(col: string, val: any) {
    if (val === null || val === undefined) return <span className="text-slate-600">—</span>;
    if (col === "risk_label") {
      const s = String(val).toLowerCase();
      const cls = s.includes("high") ? "risk-high" : s.includes("med") ? "risk-medium" : "risk-low";
      return (
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${cls}`}>
          {val}
        </span>
      );
    }
    if (col === "muac_cm") {
      const num = parseFloat(val);
      if (Number.isNaN(num)) return <span className="text-slate-600">—</span>;
      const cls = num < 11.5 ? "text-red-400 font-bold" : num < 12.5 ? "text-amber-400 font-semibold" : "text-teal-300";
      return <span className={`tabular-nums ${cls}`}>{num.toFixed(1)} cm</span>;
    }
    if (BOOL_COLS.has(col)) {
      const pos =
        val === true || val === "Yes" || val === "Complete" || val === 1 || val === "1";
      const isDef = col.includes("deficiency") || ["stunting", "wasting", "underweight"].includes(col);
      const color = isDef ? (pos ? "#f87171" : "#64748b") : pos ? "#34d399" : "#94a3b8";
      return (
        <span className="text-[11px] font-medium" style={{ color }}>
          {typeof val === "boolean" || typeof val === "number" ? (pos ? "Yes" : "No") : String(val)}
        </span>
      );
    }
    if (["haz", "waz", "whz", "bmi"].includes(col)) {
      const num = parseFloat(val);
      if (Number.isNaN(num)) return String(val);
      const isNeg = ["haz", "waz", "whz"].includes(col) && num < -2;
      return (
        <span className={`tabular-nums font-medium ${isNeg ? "text-red-400" : "text-slate-300"}`}>
          {num.toFixed(2)}
        </span>
      );
    }
    return <span className="text-slate-300 tabular-nums">{String(val)}</span>;
  }

  const defMeta = DEFICIENCIES.find((d) => d.key === deficiency);

  return (
    <div className="p-4 md:p-6 space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Child Health Records</h1>
          <p className="text-xs text-slate-400 mt-1 tabular-nums">
            {total.toLocaleString()} matching records · Click any row to open the longitudinal Child 360° drawer
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={exportCSV}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs"
          >
            <Download className="w-3.5 h-3.5" />
            Export Page CSV
          </button>
        </div>
      </div>

      {isError && (
        <ErrorBanner
          message={(error as Error)?.message || "Failed to query child_records."}
          onRetry={() => refetch()}
        />
      )}

      {/* Filter Bar */}
      <div className="surface-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="records-search"
              aria-label="Search Child ID"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search by Child ID (e.g. KA00012)..."
              className="input-field w-full rounded-lg pl-8 pr-3 py-2 text-xs"
            />
          </div>
          <select
            id="records-district"
            aria-label="Filter records by district"
            value={localDist}
            onChange={(e) => {
              setLocalDist(e.target.value);
              setPage(0);
            }}
            className="input-field rounded-lg px-3 py-2 text-xs"
          >
            <option value="UseGlobal">Global ({district})</option>
            <option value="All">All Districts</option>
            {districts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            id="records-deficiency"
            aria-label="Filter records by deficiency"
            value={deficiency}
            onChange={(e) => {
              setDeficiency(e.target.value);
              setPage(0);
            }}
            className="input-field rounded-lg px-3 py-2 text-xs"
          >
            <option value="All">All Deficiencies</option>
            {DEFICIENCIES.map((d) => (
              <option key={d.key} value={d.key}>
                {d.short} Positive
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1.5">
            {["All", "High", "Medium", "Low"].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setRisk(r);
                  setPage(0);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  risk === r
                    ? "bg-teal-500/15 border-teal-500/40 text-teal-300"
                    : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {(defMeta || vacIncomplete || risk !== "All") && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-slate-400">Active filters:</span>
            {risk !== "All" && (
              <button
                type="button"
                onClick={() => setRisk("All")}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-500/15 text-red-200 border border-red-500/30"
              >
                Risk: {risk} <X className="w-3 h-3" />
              </button>
            )}
            {defMeta && (
              <button
                type="button"
                onClick={() => setDeficiency("All")}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-teal-500/15 text-teal-200 border border-teal-500/30"
              >
                Condition: {defMeta.short} <X className="w-3 h-3" />
              </button>
            )}
            {vacIncomplete && (
              <button
                type="button"
                onClick={() => setVacIncomplete(false)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/30"
              >
                Vaccination: Partial / None <X className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={clearSpecialFilters}
              className="text-slate-400 hover:text-white underline ml-1"
            >
              Reset all
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="surface-card overflow-hidden">
        <div className="overflow-x-auto max-h-[calc(100vh-300px)]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-950 z-10 border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-3 px-3 sticky left-0 z-20 bg-slate-950">360°</th>
                {DISPLAY_COLS.map((c) => (
                  <th key={c} className="py-3 px-3 whitespace-nowrap">
                    {COL_LABELS[c] ?? c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={DISPLAY_COLS.length + 1} className="py-12 text-center text-slate-500">
                    Loading records from Supabase...
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={DISPLAY_COLS.length + 1} className="py-12 text-center text-slate-500">
                    No records match your current filters.
                  </td>
                </tr>
              ) : (
                records.map((rec: any, i: number) => (
                  <tr
                    key={rec.child_id ?? i}
                    onClick={() => openChildDrawer(rec)}
                    className="table-row-hover border-b border-slate-800/40 cursor-pointer"
                  >
                    <td className="py-2.5 px-3 sticky left-0 z-10 bg-white dark:bg-[#111a2e]">
                      <Eye className="w-3.5 h-3.5 text-teal-400" />
                    </td>
                    {DISPLAY_COLS.map((col) => (
                      <td
                        key={col}
                        className={`py-2.5 px-3 whitespace-nowrap ${
                          col === "child_id" ? "font-mono text-teal-300 font-semibold" : ""
                        }`}
                      >
                        {renderVal(col, rec[col])}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-400 tabular-nums">
            Showing {total === 0 ? 0 : page * PAGE_SIZE + 1}–
            {Math.min((page + 1) * PAGE_SIZE, total)} of {total.toLocaleString()}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 disabled:opacity-40"
            >
              Prev
            </button>
            <span className="text-slate-400 tabular-nums">
              Page {page + 1} / {Math.max(totalPages, 1)}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => (p + 1 < totalPages ? p + 1 : p))}
              disabled={page + 1 >= totalPages}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RecordsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-xs text-slate-400">Loading child health records...</div>
      }
    >
      <RecordsContent />
    </Suspense>
  );
}

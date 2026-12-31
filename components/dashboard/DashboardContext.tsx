"use client";

import { createContext, useContext, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchDistricts } from "@/lib/supabase-data";
import type { AgeCohort } from "@/lib/constants";

export interface ChildRecordRow {
  child_id: string;
  age_months: number;
  gender: string;
  district: string;
  height_cm: number;
  weight_kg: number;
  muac_cm?: number | null;
  hemoglobin_g_dl?: number | null;
  lab_confirmed?: boolean;
  bmi: number;
  haz: number;
  waz: number;
  whz: number;
  risk_label: string;
  family_income?: string;
  mother_education?: string;
  household_size?: number;
  vaccination_status?: string;
  breastfeeding?: string;
  mid_day_meal?: number | boolean | string;
  icds_enrolled?: number | boolean | string;
  poshan_abhiyaan?: number | boolean | string;
  iron_deficiency?: number | boolean | string;
  vitamin_a_deficiency?: number | boolean | string;
  protein_deficiency?: number | boolean | string;
  zinc_deficiency?: number | boolean | string;
  stunting?: number | boolean | string;
  wasting?: number | boolean | string;
  underweight?: number | boolean | string;
}

interface DashboardContextValue {
  district: string;
  setDistrict: (d: string) => void;
  ageBand: AgeCohort;
  setAgeBand: (a: AgeCohort) => void;
  districts: string[];
  selectedChild: ChildRecordRow | null;
  openChildDrawer: (child: ChildRecordRow) => void;
  closeChildDrawer: () => void;
  cmdOpen: boolean;
  setCmdOpen: (open: boolean) => void;
}

const DashboardContext = createContext<DashboardContextValue | null>(null);

export function DashboardProvider({ children }: { children: React.ReactNode }) {
  const [district, setDistrict] = useState("All");
  const [ageBand, setAgeBand] = useState<AgeCohort>("All");
  const [selectedChild, setSelectedChild] = useState<ChildRecordRow | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);

  const { data: districts = [] } = useQuery({
    queryKey: ["districts"],
    queryFn: fetchDistricts,
  });

  return (
    <DashboardContext.Provider
      value={{
        district,
        setDistrict,
        ageBand,
        setAgeBand,
        districts,
        selectedChild,
        openChildDrawer: setSelectedChild,
        closeChildDrawer: () => setSelectedChild(null),
        cmdOpen,
        setCmdOpen,
      }}
    >
      {children}
    </DashboardContext.Provider>
  );
}

export function useDashboardContext() {
  const ctx = useContext(DashboardContext);
  if (!ctx) {
    throw new Error("useDashboardContext must be used inside DashboardProvider");
  }
  return ctx;
}

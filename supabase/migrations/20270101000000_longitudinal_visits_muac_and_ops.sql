-- ============================================================================
-- CNIT Longitudinal Growth Tracking, MUAC Screening & Closed-Loop Automation
-- Run cleanly (idempotent) in Supabase SQL Editor after 20261231 migration.
-- ============================================================================

-- 1. Extend child_records with MUAC, Lab Hemoglobin, Maternal/Sanitation context
ALTER TABLE public.child_records
  ADD COLUMN IF NOT EXISTS muac_cm numeric(4,1),
  ADD COLUMN IF NOT EXISTS hemoglobin_g_dl numeric(4,1),
  ADD COLUMN IF NOT EXISTS lab_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS maternal_anemia boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sanitation_access text NOT NULL DEFAULT 'Improved',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_child_records_muac
  ON public.child_records (muac_cm)
  WHERE muac_cm IS NOT NULL;

-- 2. Longitudinal Child Visits Table (Follow-Up Anthropometry & Trajectory)
CREATE TABLE IF NOT EXISTS public.growth_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id text NOT NULL,
  district text NOT NULL DEFAULT '',
  visit_date date NOT NULL DEFAULT CURRENT_DATE,
  age_months integer NOT NULL,
  weight_kg numeric(5,2) NOT NULL,
  height_cm numeric(5,1) NOT NULL,
  muac_cm numeric(4,1),
  hemoglobin_g_dl numeric(4,1),
  haz numeric(5,2),
  waz numeric(5,2),
  whz numeric(5,2),
  risk_label text NOT NULL DEFAULT 'Low Risk',
  notes text NOT NULL DEFAULT '',
  recorded_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_growth_visits_child_date
  ON public.growth_visits (child_id, visit_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_growth_visits_district_date
  ON public.growth_visits (district, visit_date DESC);

-- District-scoped Row-Level Security on growth_visits
ALTER TABLE public.growth_visits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "District-scoped access for growth_visits" ON public.growth_visits;
CREATE POLICY "District-scoped access for growth_visits"
  ON public.growth_visits
  FOR ALL
  TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin'
    OR district = (auth.jwt() -> 'app_metadata' ->> 'district')
  )
  WITH CHECK (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin'
    OR district = (auth.jwt() -> 'app_metadata' ->> 'district')
  );

-- Seed initial baseline visit per existing child cleanly (idempotent)
INSERT INTO public.growth_visits (
  child_id,
  district,
  visit_date,
  age_months,
  weight_kg,
  height_cm,
  muac_cm,
  hemoglobin_g_dl,
  haz,
  waz,
  whz,
  risk_label,
  notes,
  recorded_by
)
SELECT
  cr.child_id,
  COALESCE(cr.district, ''),
  COALESCE(cr.created_at::date, CURRENT_DATE),
  COALESCE(cr.age_months, 24),
  COALESCE(cr.weight_kg, 10.0),
  COALESCE(cr.height_cm, 82.0),
  cr.muac_cm,
  cr.hemoglobin_g_dl,
  cr.haz,
  cr.waz,
  cr.whz,
  COALESCE(cr.risk_label, 'Low Risk'),
  'Baseline cohort intake',
  'system_seed'
FROM public.child_records cr
WHERE NOT EXISTS (
  SELECT 1
  FROM public.growth_visits gv
  WHERE gv.child_id = cr.child_id
);

-- 3. Upgrade get_overview_metrics RPC with Intervention, MUAC & Longitudinal Deltas
CREATE OR REPLACE FUNCTION public.get_overview_metrics(
  p_district text DEFAULT NULL,
  p_age_band text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
WITH filtered AS (
  SELECT *
  FROM public.child_records
  WHERE (p_district IS NULL OR p_district = 'All' OR district = p_district)
    AND (
      p_age_band IS NULL OR p_age_band = 'All'
      OR (p_age_band = '0-6m' AND age_months < 6)
      OR (p_age_band = '6-24m' AND age_months >= 6 AND age_months < 24)
      OR (p_age_band = '24-60m' AND age_months >= 24)
    )
),
prev_visits AS (
  SELECT COUNT(DISTINCT child_id) FILTER (WHERE risk_label ILIKE '%high%')::int AS prev_high
  FROM public.growth_visits
  WHERE visit_date < (CURRENT_DATE - INTERVAL '28 days')
    AND (p_district IS NULL OR p_district = 'All' OR district = p_district)
),
summary AS (
  SELECT
    COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE risk_label ILIKE '%high%')::int AS high,
    COUNT(*) FILTER (WHERE risk_label ILIKE '%medium%' OR risk_label ILIKE '%mod%')::int AS medium,
    COUNT(*) FILTER (WHERE risk_label ILIKE '%low%')::int AS low,
    COUNT(*) FILTER (WHERE vaccination_status = 'Complete')::int AS vaccinated,
    COUNT(*) FILTER (WHERE breastfeeding = 'Yes')::int AS breastfed,
    COUNT(DISTINCT district)::int AS districts_covered,
    COUNT(*) FILTER (WHERE iron_deficiency = 1)::int AS iron_count,
    COUNT(*) FILTER (WHERE vitamin_a_deficiency = 1)::int AS vitamin_a_count,
    COUNT(*) FILTER (WHERE protein_deficiency = 1)::int AS protein_count,
    COUNT(*) FILTER (WHERE zinc_deficiency = 1)::int AS zinc_count,
    COUNT(*) FILTER (WHERE stunting = 1)::int AS stunting_count,
    COUNT(*) FILTER (WHERE wasting = 1)::int AS wasting_count,
    COUNT(*) FILTER (WHERE underweight = 1)::int AS underweight_count,
    COUNT(*) FILTER (WHERE poshan_abhiyaan = 1)::int AS poshan_count,
    COUNT(*) FILTER (WHERE icds_enrolled = 1)::int AS icds_count,
    COUNT(*) FILTER (WHERE mid_day_meal = 1)::int AS mdm_count,
    COUNT(*) FILTER (WHERE muac_cm IS NOT NULL AND muac_cm < 11.5)::int AS muac_sam_count,
    COUNT(*) FILTER (WHERE COALESCE(lab_confirmed, false) = true OR hemoglobin_g_dl IS NOT NULL)::int AS lab_confirmed_count,
    COUNT(*) FILTER (
      WHERE risk_label ILIKE '%high%'
        AND (
          poshan_abhiyaan = 1
          OR EXISTS (
            SELECT 1 FROM public.interventions iv
            WHERE iv.child_id = filtered.child_id
          )
        )
    )::int AS high_risk_intervened,
    (
      SELECT COUNT(*)::int FROM public.interventions iv
      WHERE iv.status IN ('pending', 'referred')
        AND (p_district IS NULL OR p_district = 'All' OR iv.district = p_district)
    ) AS pending_referrals,
    CASE
      WHEN (SELECT prev_high FROM prev_visits) > 0
        THEN (COUNT(*) FILTER (WHERE risk_label ILIKE '%high%')::int - (SELECT prev_high FROM prev_visits))
      ELSE NULL
    END AS mom_high_delta
  FROM filtered
),
by_district AS (
  SELECT
    district,
    COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE risk_label ILIKE '%low%')::int AS low,
    COUNT(*) FILTER (WHERE risk_label ILIKE '%medium%' OR risk_label ILIKE '%mod%')::int AS medium,
    COUNT(*) FILTER (WHERE risk_label ILIKE '%high%')::int AS high
  FROM filtered
  WHERE district IS NOT NULL
  GROUP BY district
  ORDER BY (COUNT(*) FILTER (WHERE risk_label ILIKE '%high%')::float / GREATEST(COUNT(*), 1)) DESC, high DESC, district ASC
)
SELECT jsonb_build_object(
  'summary', (SELECT row_to_json(summary) FROM summary),
  'districts', COALESCE((SELECT jsonb_agg(row_to_json(by_district)) FROM by_district), '[]'::jsonb)
);
$$;

-- 4. Longitudinal Monthly Risk Series RPC for Time-Series Anchored Forecasting
CREATE OR REPLACE FUNCTION public.get_monthly_risk_series(
  p_district text DEFAULT NULL
)
RETURNS TABLE(month text, high_count int, medium_count int, low_count int)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    to_char(date_trunc('month', visit_date), 'Mon YY') AS month,
    COUNT(DISTINCT child_id) FILTER (WHERE risk_label ILIKE '%high%')::int AS high_count,
    COUNT(DISTINCT child_id) FILTER (WHERE risk_label ILIKE '%medium%' OR risk_label ILIKE '%mod%')::int AS medium_count,
    COUNT(DISTINCT child_id) FILTER (WHERE risk_label ILIKE '%low%')::int AS low_count
  FROM public.growth_visits
  WHERE p_district IS NULL OR p_district = 'All' OR district = p_district
  GROUP BY date_trunc('month', visit_date)
  ORDER BY date_trunc('month', visit_date) ASC
  LIMIT 12;
$$;

-- ============================================================================
-- Optional Closed-Loop Supabase Database Webhook Setup:
-- In Supabase Dashboard -> Database -> Webhooks -> Create Webhook:
--   Table: child_records (and/or growth_visits)
--   Events: Insert, Update
--   Edge Function: high-risk-alert
--   Headers: Authorization: Bearer <SUPABASE_ANON_OR_WEBHOOK_SECRET>
-- `high-risk-alert` automatically handles webhook payloads ({ type, table, record })
-- and only dispatches alerts when risk_label contains 'High' or muac_cm < 11.5.
-- ============================================================================

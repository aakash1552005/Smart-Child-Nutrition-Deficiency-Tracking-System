-- ============================================================================
-- CNIT Startup-Grade Schema, Indexes, Operational Tables & Analytical RPCs
-- Target: Karnataka Child Nutrition Intelligence & Tracking System
-- Safe to re-run (idempotent) in Supabase SQL Editor.
-- ============================================================================

-- 1. Performance Indexes on child_records
CREATE INDEX IF NOT EXISTS idx_child_records_district_risk
  ON public.child_records (district, risk_label);

CREATE INDEX IF NOT EXISTS idx_child_records_age_months
  ON public.child_records (age_months);

CREATE INDEX IF NOT EXISTS idx_child_records_child_id
  ON public.child_records (child_id);

-- 2. Operational Tables
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  full_name text NOT NULL DEFAULT 'Portal User',
  role text NOT NULL DEFAULT 'district_officer',
  district text,
  active boolean NOT NULL DEFAULT true,
  last_login timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure columns exist even if an older public.profiles table predated this migration
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS full_name text NOT NULL DEFAULT 'Portal User',
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'district_officer',
  ADD COLUMN IF NOT EXISTS district text,
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_login timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.interventions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id text NOT NULL,
  district text NOT NULL DEFAULT '',
  action_type text NOT NULL,
  scheme_key text,
  status text NOT NULL DEFAULT 'enrolled'
    CHECK (status IN ('pending', 'referred', 'enrolled', 'resolved')),
  notes text NOT NULL DEFAULT '',
  assigned_to text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interventions_child_id
  ON public.interventions (child_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid,
  actor_email text NOT NULL DEFAULT 'system',
  module text NOT NULL,
  action text NOT NULL,
  target_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON public.audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS public.system_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  high_risk_threshold numeric(4,2) NOT NULL DEFAULT 0.70,
  medium_risk_threshold numeric(4,2) NOT NULL DEFAULT 0.40,
  alert_email text NOT NULL DEFAULT 'admin@wcd.karnataka.gov.in',
  sync_interval_hours integer NOT NULL DEFAULT 24,
  last_sync_at timestamptz,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.system_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 3. Row-Level Security on Operational Tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interventions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own profile or state_admin reads all" ON public.profiles;
CREATE POLICY "Users read own profile or state_admin reads all"
  ON public.profiles FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin'
  );

DROP POLICY IF EXISTS "State admin manages profiles" ON public.profiles;
CREATE POLICY "State admin manages profiles"
  ON public.profiles FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin');

DROP POLICY IF EXISTS "District-scoped interventions" ON public.interventions;
CREATE POLICY "District-scoped interventions"
  ON public.interventions FOR ALL TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin'
    OR district = (auth.jwt() -> 'app_metadata' ->> 'district')
  )
  WITH CHECK (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin'
    OR district = (auth.jwt() -> 'app_metadata' ->> 'district')
  );

DROP POLICY IF EXISTS "Authenticated users read audit_logs" ON public.audit_logs;
CREATE POLICY "Authenticated users read audit_logs"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users insert own audit_logs" ON public.audit_logs;
CREATE POLICY "Authenticated users insert own audit_logs"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (actor_user_id IS NULL OR actor_user_id = auth.uid());

DROP POLICY IF EXISTS "Authenticated users read system_settings" ON public.system_settings;
CREATE POLICY "Authenticated users read system_settings"
  ON public.system_settings FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "State admin updates system_settings" ON public.system_settings;
CREATE POLICY "State admin updates system_settings"
  ON public.system_settings FOR UPDATE TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin');

-- 4. Server-Side Analytical RPCs (SECURITY INVOKER preserves district RLS)
CREATE OR REPLACE FUNCTION public.get_districts()
RETURNS TABLE(district text)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT DISTINCT district
  FROM public.child_records
  WHERE district IS NOT NULL AND district <> ''
  ORDER BY district;
$$;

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
    COUNT(*) FILTER (WHERE mid_day_meal = 1)::int AS mdm_count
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
  ORDER BY high DESC, medium DESC, district ASC
)
SELECT jsonb_build_object(
  'summary', (SELECT row_to_json(summary) FROM summary),
  'districts', COALESCE((SELECT jsonb_agg(row_to_json(by_district)) FROM by_district), '[]'::jsonb)
);
$$;

CREATE OR REPLACE FUNCTION public.get_deficiency_matrix(
  p_district text DEFAULT NULL,
  p_age_band text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
WITH filtered AS (
  SELECT *,
    (COALESCE(iron_deficiency,0) + COALESCE(vitamin_a_deficiency,0) + COALESCE(protein_deficiency,0)
     + COALESCE(zinc_deficiency,0) + COALESCE(stunting,0) + COALESCE(wasting,0) + COALESCE(underweight,0))::int AS def_sum
  FROM public.child_records
  WHERE (p_district IS NULL OR p_district = 'All' OR district = p_district)
    AND (
      p_age_band IS NULL OR p_age_band = 'All'
      OR (p_age_band = '0-6m' AND age_months < 6)
      OR (p_age_band = '6-24m' AND age_months >= 6 AND age_months < 24)
      OR (p_age_band = '24-60m' AND age_months >= 24)
    )
),
unpivoted AS (
  SELECT district, 'iron_deficiency'::text AS key, iron_deficiency AS flag FROM filtered
  UNION ALL SELECT district, 'vitamin_a_deficiency', vitamin_a_deficiency FROM filtered
  UNION ALL SELECT district, 'protein_deficiency', protein_deficiency FROM filtered
  UNION ALL SELECT district, 'zinc_deficiency', zinc_deficiency FROM filtered
  UNION ALL SELECT district, 'stunting', stunting FROM filtered
  UNION ALL SELECT district, 'wasting', wasting FROM filtered
  UNION ALL SELECT district, 'underweight', underweight FROM filtered
),
dist_counts AS (
  SELECT key, district, COUNT(*) FILTER (WHERE flag = 1)::int AS cnt
  FROM unpivoted
  GROUP BY key, district
),
top_hotspots AS (
  SELECT
    key,
    jsonb_agg(
      jsonb_build_object('district', district, 'count', cnt)
      ORDER BY cnt DESC, district ASC
    ) FILTER (WHERE cnt > 0) AS districts
  FROM (
    SELECT key, district, cnt, ROW_NUMBER() OVER (PARTITION BY key ORDER BY cnt DESC, district ASC) AS rn
    FROM dist_counts
  ) ranked
  WHERE rn <= 4
  GROUP BY key
),
totals AS (
  SELECT
    COUNT(*)::int AS total_children,
    COUNT(*) FILTER (WHERE def_sum = 0)::int AS zero_def,
    COUNT(*) FILTER (WHERE def_sum = 1)::int AS one_def,
    COUNT(*) FILTER (WHERE def_sum = 2)::int AS two_def,
    COUNT(*) FILTER (WHERE def_sum >= 3)::int AS three_plus_def
  FROM filtered
)
SELECT jsonb_build_object(
  'totals', (SELECT row_to_json(totals) FROM totals),
  'hotspots', COALESCE((SELECT jsonb_object_agg(key, COALESCE(districts, '[]'::jsonb)) FROM top_hotspots), '{}'::jsonb),
  'counts', jsonb_build_object(
    'iron_deficiency', COALESCE((SELECT SUM(cnt) FROM dist_counts WHERE key = 'iron_deficiency'), 0),
    'vitamin_a_deficiency', COALESCE((SELECT SUM(cnt) FROM dist_counts WHERE key = 'vitamin_a_deficiency'), 0),
    'protein_deficiency', COALESCE((SELECT SUM(cnt) FROM dist_counts WHERE key = 'protein_deficiency'), 0),
    'zinc_deficiency', COALESCE((SELECT SUM(cnt) FROM dist_counts WHERE key = 'zinc_deficiency'), 0),
    'stunting', COALESCE((SELECT SUM(cnt) FROM dist_counts WHERE key = 'stunting'), 0),
    'wasting', COALESCE((SELECT SUM(cnt) FROM dist_counts WHERE key = 'wasting'), 0),
    'underweight', COALESCE((SELECT SUM(cnt) FROM dist_counts WHERE key = 'underweight'), 0)
  )
);
$$;

CREATE OR REPLACE FUNCTION public.get_scheme_coverage(
  p_district text DEFAULT NULL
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
),
gap_districts AS (
  SELECT
    district,
    COUNT(*)::int AS total,
    COUNT(*) FILTER (
      WHERE COALESCE(poshan_abhiyaan,0) = 0
        AND COALESCE(icds_enrolled,0) = 0
        AND COALESCE(mid_day_meal,0) = 0
    )::int AS unenrolled_all
  FROM filtered
  GROUP BY district
  ORDER BY unenrolled_all DESC
)
SELECT jsonb_build_object(
  'total', (SELECT COUNT(*)::int FROM filtered),
  'unenrolled_all', (
    SELECT COUNT(*)::int FROM filtered
    WHERE COALESCE(poshan_abhiyaan,0) = 0
      AND COALESCE(icds_enrolled,0) = 0
      AND COALESCE(mid_day_meal,0) = 0
  ),
  'poshan_abhiyaan', jsonb_build_object(
    'enrolled', (SELECT COUNT(*)::int FROM filtered WHERE poshan_abhiyaan = 1),
    'eligible', (SELECT COUNT(*)::int FROM filtered)
  ),
  'icds_enrolled', jsonb_build_object(
    'enrolled', (SELECT COUNT(*)::int FROM filtered WHERE icds_enrolled = 1),
    'eligible', (SELECT COUNT(*)::int FROM filtered)
  ),
  'mid_day_meal', jsonb_build_object(
    'enrolled', (SELECT COUNT(*)::int FROM filtered WHERE mid_day_meal = 1 AND age_months >= 36),
    'eligible', (SELECT COUNT(*)::int FROM filtered WHERE age_months >= 36)
  ),
  'by_district', COALESCE((SELECT jsonb_agg(row_to_json(gap_districts)) FROM gap_districts), '[]'::jsonb)
);
$$;

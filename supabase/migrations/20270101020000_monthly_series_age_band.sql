-- CNIT Portal: Add p_age_band filter to get_monthly_risk_series RPC
-- Ensures Overview and Forecast pages anchor to age-filtered historical cohorts cleanly.

CREATE OR REPLACE FUNCTION public.get_monthly_risk_series(
  p_district text DEFAULT NULL,
  p_age_band text DEFAULT NULL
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
  WHERE (p_district IS NULL OR p_district = 'All' OR district = p_district)
    AND (
      p_age_band IS NULL
      OR p_age_band = 'All'
      OR (p_age_band = '0-6m' AND age_months < 6)
      OR (p_age_band = '6-24m' AND age_months >= 6 AND age_months < 24)
      OR (p_age_band = '24-60m' AND age_months >= 24)
    )
  GROUP BY date_trunc('month', visit_date)
  ORDER BY date_trunc('month', visit_date) ASC
  LIMIT 12;
$$;

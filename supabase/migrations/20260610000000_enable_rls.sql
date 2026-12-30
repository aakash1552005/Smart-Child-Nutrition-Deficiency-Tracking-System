-- ====================================================================
-- SUPABASE ROW LEVEL SECURITY (RLS) POLICY MIGRATION
-- Karnataka Child Nutrition Intelligence & Tracking System (CNIT)
-- ====================================================================

-- 1. Enable Row Level Security (RLS) on child_records table
ALTER TABLE IF EXISTS public.child_records ENABLE ROW LEVEL SECURITY;

-- 2. Drop legacy overly-permissive or conflicting policies
DROP POLICY IF EXISTS "Allow authenticated read access" ON public.child_records;
DROP POLICY IF EXISTS "Allow authenticated insert access" ON public.child_records;
DROP POLICY IF EXISTS "Allow authenticated update access" ON public.child_records;
DROP POLICY IF EXISTS "Allow authenticated delete access" ON public.child_records;
DROP POLICY IF EXISTS "Allow anon select only" ON public.child_records;
DROP POLICY IF EXISTS "Allow authenticated users full access" ON public.child_records;
DROP POLICY IF EXISTS "Allow authenticated read access only" ON public.child_records;
DROP POLICY IF EXISTS "District-scoped access for authenticated staff" ON public.child_records;

-- 3. District-scoped access for authenticated ICDS/WCD users:
--    - State admins (`app_metadata.role = 'state_admin'`) can view/manage all districts.
--    - District officers (`app_metadata.district = <district>`) only access their assigned district.
CREATE POLICY "District-scoped access for authenticated staff"
  ON public.child_records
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

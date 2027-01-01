-- CNIT Portal: P0 RLS & Policy Hardening
-- 1. Restrict audit_logs SELECT to state_admin, own actor_user_id, or matching district metadata
-- 2. Prevent audit_logs INSERT spoofing (require actor_user_id = auth.uid())
-- 3. Allow state_admin INSERT on system_settings so .upsert() works cleanly under RLS

DROP POLICY IF EXISTS "Authenticated users read audit_logs" ON public.audit_logs;
CREATE POLICY "Authenticated users read audit_logs"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin'
    OR actor_user_id = auth.uid()
    OR (
      (auth.jwt() -> 'app_metadata' ->> 'district') IS NOT NULL
      AND (metadata ->> 'district') = (auth.jwt() -> 'app_metadata' ->> 'district')
    )
  );

DROP POLICY IF EXISTS "Authenticated users insert own audit_logs" ON public.audit_logs;
CREATE POLICY "Authenticated users insert own audit_logs"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (actor_user_id = auth.uid());

DROP POLICY IF EXISTS "State admin inserts system_settings" ON public.system_settings;
CREATE POLICY "State admin inserts system_settings"
  ON public.system_settings FOR INSERT TO authenticated
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'state_admin');

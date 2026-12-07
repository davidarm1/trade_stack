-- Fresh-database replay fix (no effect on a database that already has it).
--
-- 20261107120000_job_materials_write_rls.sql and the stock/support migrations
-- call public.current_user_membership_id(), but the only definitions live in
-- 20261116090000_support_sessions.sql (later) and, before this repair, in an
-- edited copy of 20260205120000. This creates a baseline version ONLY when the
-- function does not exist yet, so a live database that already has the
-- support-session-aware version (expires_at aware) is never regressed.

DO $$
BEGIN
  IF to_regprocedure('public.current_user_membership_id()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION public.current_user_membership_id()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public
      AS $body$
        SELECT m.id
        FROM public.memberships m
        WHERE m.user_id = auth.uid()
          AND m.status = 'active'
        ORDER BY m.updated_at DESC, m.created_at DESC
        LIMIT 1;
      $body$
    $fn$;
    REVOKE ALL ON FUNCTION public.current_user_membership_id() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.current_user_membership_id() TO authenticated;
    GRANT EXECUTE ON FUNCTION public.current_user_membership_id() TO service_role;
  END IF;
END
$$;

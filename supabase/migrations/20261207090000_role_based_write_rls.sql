-- P1 #2: role-based write authorisation (+ P1 #1 compatibility for the mobile app).
--
-- Rules enforced here (mirrored by requireTenantRole() in the server actions):
--   * owner    : everything - bank details / company settings (tenants, settings),
--                wages, staff & roles (users), deleting jobs/invoices, plus all
--                of the office permissions below.
--   * office   : clients, quotes, jobs (create, edit, assign engineers),
--                invoices & payments (jobs, job_materials, job_invoice_versions),
--                stock items, van stock, timesheet approval.
--                NOT: bank details, company settings, wages, staff/roles,
--                deleting (soft-deleting) jobs/invoices.
--   * engineer : mobile only. UPDATE only their assigned jobs (completion
--                columns only), own job_completions / job_images, own pending
--                timesheets, van_stock quantities, store-room quantity (via the
--                stock RPC). No web office access (enforced in the web app).
--   * viewer   : read-only.
--   * service_role / SQL editor (auth.uid() IS NULL) : unrestricted, as before.
--
-- public.users: a trigger trg_prevent_user_privilege_change already exists in
-- production (blocks role / tenant / is_active changes except by owners). This
-- migration deliberately does NOT create or replace any trigger on public.users;
-- it only sets the row-level UPDATE policy (own row, or owner within the tenant).
--
-- Idempotent: safe to run more than once. Does NOT drop any column.
-- Works whether or not the legacy actor columns (assigned_engineer_id,
-- engineer_id, uploaded_by_id, user_id) still exist, so it is safe to apply
-- before AND after the deferred cleanup (supabase/deferred/).
--
-- Pre-flight, backup and rollback: see review/fix-p1-security.md.

-- =============================================================================
-- 1. Role / tenant helpers (membership first, legacy users row as fallback)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.current_user_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT m.company_id FROM public.memberships m
      WHERE m.id = public.current_user_membership_id()),
    (SELECT u.tenant_id FROM public.users u WHERE u.id = auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT m.role::text FROM public.memberships m
      WHERE m.id = public.current_user_membership_id()),
    (SELECT u.role::text FROM public.users u WHERE u.id = auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_owner_role()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'owner', false);
$$;

CREATE OR REPLACE FUNCTION public.is_office_role()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() IN ('owner', 'office'), false);
$$;

CREATE OR REPLACE FUNCTION public.is_field_role()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() IN ('owner', 'office', 'engineer'), false);
$$;

REVOKE ALL ON FUNCTION public.current_user_tenant_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_owner_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_office_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_field_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_tenant_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_owner_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_office_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_field_role() TO authenticated, service_role;

-- =============================================================================
-- 2. Legacy -> membership compatibility (keeps the shipped mobile app working)
--    The mobile app still writes engineer_id / uploaded_by_id / user_id.
--    This fills the membership_* column from the legacy one on write, so the
--    membership-based policies below accept both old and new clients.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.fill_actor_membership_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  j jsonb := to_jsonb(NEW);
  o jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END;
  i int;
  legacy text;
  member text;
  need boolean;
BEGIN
  FOR i IN 0 .. (TG_NARGS / 2 - 1) LOOP
    legacy := TG_ARGV[2 * i];
    member := TG_ARGV[2 * i + 1];
    IF NOT (j ? legacy) OR NOT (j ? member) OR (j ->> legacy) IS NULL THEN
      CONTINUE;
    END IF;
    need := (j ->> member) IS NULL;
    IF NOT need AND o IS NOT NULL THEN
      need := (j ->> legacy) IS DISTINCT FROM (o ->> legacy)
          AND (j ->> member) IS NOT DISTINCT FROM (o ->> member);
    END IF;
    IF need THEN
      NEW := jsonb_populate_record(
        NEW,
        jsonb_build_object(
          member,
          public.membership_id_for_company_user((j ->> legacy)::uuid, NEW.tenant_id)
        )
      );
      j := to_jsonb(NEW);
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  spec record;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('jobs', 'assigned_engineer_id,assigned_engineer_membership_id,created_by_id,created_by_membership_id,approved_by_id,approved_by_membership_id'),
      ('job_completions', 'engineer_id,engineer_membership_id'),
      ('job_images', 'uploaded_by_id,uploaded_by_membership_id'),
      ('timesheets', 'user_id,membership_id,approved_by_id,approved_by_membership_id'),
      ('wages', 'user_id,membership_id,approved_by_id,approved_by_membership_id'),
      ('receipts', 'uploaded_by_id,uploaded_by_membership_id')
    ) AS t(tbl, cols)
  LOOP
    IF to_regclass('public.' || spec.tbl) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS aa_fill_actor_membership ON public.%I', spec.tbl);
    EXECUTE format(
      'CREATE TRIGGER aa_fill_actor_membership BEFORE INSERT OR UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.fill_actor_membership_columns(%s)',
      spec.tbl,
      (SELECT string_agg(quote_literal(c), ',') FROM unnest(string_to_array(spec.cols, ',')) AS c)
    );
  END LOOP;
END
$$;

-- One-off re-backfill for rows written by legacy clients since the last backfill.
DO $$
DECLARE
  spec record;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('jobs', 'assigned_engineer_id', 'assigned_engineer_membership_id'),
      ('jobs', 'created_by_id', 'created_by_membership_id'),
      ('jobs', 'approved_by_id', 'approved_by_membership_id'),
      ('job_completions', 'engineer_id', 'engineer_membership_id'),
      ('job_images', 'uploaded_by_id', 'uploaded_by_membership_id'),
      ('timesheets', 'user_id', 'membership_id'),
      ('timesheets', 'approved_by_id', 'approved_by_membership_id'),
      ('wages', 'user_id', 'membership_id'),
      ('wages', 'approved_by_id', 'approved_by_membership_id'),
      ('receipts', 'uploaded_by_id', 'uploaded_by_membership_id')
    ) AS t(tbl, legacy, member)
  LOOP
    IF to_regclass('public.' || spec.tbl) IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = spec.tbl AND column_name = spec.legacy
    ) OR NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = spec.tbl AND column_name = spec.member
    ) THEN
      CONTINUE;
    END IF;
    EXECUTE format(
      'UPDATE public.%1$I t SET %3$I = public.membership_id_for_company_user(t.%2$I, t.tenant_id) '
      'WHERE t.%3$I IS NULL AND t.%2$I IS NOT NULL',
      spec.tbl, spec.legacy, spec.member
    );
  END LOOP;
END
$$;

-- =============================================================================
-- 3. Column guards: what an engineer's JWT may change on shared rows
-- =============================================================================

-- TG_ARGV: [0] 'allow' (only listed columns may change) or 'deny' (listed columns
-- may not change); [1] the role the limit applies to; [2..] column names.
CREATE OR REPLACE FUNCTION public.enforce_role_column_limits()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  cols text[] := TG_ARGV[2:TG_NARGS - 1];
  changed boolean;
BEGIN
  -- service_role, SQL editor and migrations have no JWT subject: unrestricted.
  IF auth.uid() IS NULL OR public.current_user_role() IS DISTINCT FROM TG_ARGV[1] THEN
    RETURN NEW;
  END IF;

  IF TG_ARGV[0] = 'allow' THEN
    changed := (to_jsonb(NEW) - cols) IS DISTINCT FROM (to_jsonb(OLD) - cols);
  ELSE
    changed := EXISTS (
      SELECT 1 FROM unnest(cols) AS c
      WHERE (to_jsonb(NEW) -> c) IS DISTINCT FROM (to_jsonb(OLD) -> c)
    );
  END IF;

  IF changed THEN
    RAISE EXCEPTION 'The % role may not change these fields on %', TG_ARGV[1], TG_TABLE_NAME
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS zz_engineer_column_limits ON public.jobs;
CREATE TRIGGER zz_engineer_column_limits BEFORE UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_role_column_limits(
    'allow', 'engineer', 'received_from_engineer_at', 'signature_url', 'signed_at', 'jobsheet_url', 'updated_at');

-- Office may edit and invoice jobs but not delete them (soft delete = deleted_at).
DROP TRIGGER IF EXISTS zz_office_column_limits ON public.jobs;
CREATE TRIGGER zz_office_column_limits BEFORE UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_role_column_limits('deny', 'office', 'deleted_at');

DROP TRIGGER IF EXISTS zz_engineer_column_limits ON public.stock_items;
CREATE TRIGGER zz_engineer_column_limits BEFORE UPDATE ON public.stock_items
  FOR EACH ROW EXECUTE FUNCTION public.enforce_role_column_limits(
    'allow', 'engineer', 'current_qty', 'updated_at');

DROP TRIGGER IF EXISTS zz_engineer_column_limits ON public.van_stock;
CREATE TRIGGER zz_engineer_column_limits BEFORE UPDATE ON public.van_stock
  FOR EACH ROW EXECUTE FUNCTION public.enforce_role_column_limits(
    'allow', 'engineer', 'quantity', 'last_checked_at', 'last_checked_by_id', 'last_checked_by_membership_id', 'updated_at');

DROP TRIGGER IF EXISTS zz_engineer_column_limits ON public.timesheets;
CREATE TRIGGER zz_engineer_column_limits BEFORE UPDATE ON public.timesheets
  FOR EACH ROW EXECUTE FUNCTION public.enforce_role_column_limits(
    'deny', 'engineer', 'tenant_id', 'user_id', 'membership_id', 'status',
    'approved_at', 'approved_by_id', 'approved_by_membership_id');

-- public.users: no trigger here. Production already has
-- trg_prevent_user_privilege_change; do not duplicate it.

-- =============================================================================
-- 4. Replace every write policy on the covered tables
--    (policy names in production may differ from git, and permissive policies
--     OR together, so drop by catalogue rather than by remembered name)
-- =============================================================================

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'tenants', 'settings', 'quotes', 'clients', 'jobs', 'job_invoice_versions',
        'job_completions', 'job_images', 'timesheets', 'wages',
        'stock_items', 'van_stock', 'stock_movements', 'users'
      )
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END
$$;

-- Known permissive SELECT policies that would defeat the role-scoped ones below.
DROP POLICY IF EXISTS "jobs_select_same_tenant" ON public.jobs;
DROP POLICY IF EXISTS "jobs_select_by_role" ON public.jobs;
DROP POLICY IF EXISTS "job_completions_select_by_role" ON public.job_completions;
DROP POLICY IF EXISTS "job_images_select_by_role" ON public.job_images;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'tenants', 'settings', 'quotes', 'clients', 'jobs', 'job_invoice_versions',
    'job_completions', 'job_images', 'timesheets', 'wages',
    'stock_items', 'van_stock', 'stock_movements', 'users'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END
$$;

-- ---- tenants (company settings + bank details: owner only) ------------------------------
CREATE POLICY "tenants_update_owner"
  ON public.tenants FOR UPDATE TO authenticated
  USING (id = public.current_user_tenant_id() AND public.is_owner_role())
  WITH CHECK (id = public.current_user_tenant_id() AND public.is_owner_role());

-- ---- settings ---------------------------------------------------------------
CREATE POLICY "settings_insert_owner"
  ON public.settings FOR INSERT TO authenticated
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_owner_role());
CREATE POLICY "settings_update_owner"
  ON public.settings FOR UPDATE TO authenticated
  USING (tenant_id = public.current_user_tenant_id() AND public.is_owner_role())
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_owner_role());
CREATE POLICY "settings_delete_owner"
  ON public.settings FOR DELETE TO authenticated
  USING (tenant_id = public.current_user_tenant_id() AND public.is_owner_role());

-- ---- quotes -----------------------------------------------------------------
CREATE POLICY "quotes_insert_office"
  ON public.quotes FOR INSERT TO authenticated
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role());
CREATE POLICY "quotes_update_office"
  ON public.quotes FOR UPDATE TO authenticated
  USING (tenant_id = public.current_user_tenant_id() AND public.is_office_role())
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role());

-- ---- clients ----------------------------------------------------------------
CREATE POLICY "clients_insert_office"
  ON public.clients FOR INSERT TO authenticated
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role());
CREATE POLICY "clients_update_office"
  ON public.clients FOR UPDATE TO authenticated
  USING (tenant_id = public.current_user_tenant_id() AND public.is_office_role())
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role());

-- ---- jobs (invoice fields live on jobs) ---------------------------------------
CREATE POLICY "jobs_select_by_role"
  ON public.jobs FOR SELECT TO authenticated
  USING (
    tenant_id IS NOT NULL
    AND tenant_id = public.current_user_tenant_id()
    AND (
      public.current_user_role() IN ('owner', 'office', 'viewer')
      OR (
        public.current_user_role() = 'engineer'
        AND assigned_engineer_membership_id = public.current_user_membership_id()
      )
    )
  );
CREATE POLICY "jobs_insert_office"
  ON public.jobs FOR INSERT TO authenticated
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role());
CREATE POLICY "jobs_update_by_role"
  ON public.jobs FOR UPDATE TO authenticated
  USING (
    tenant_id = public.current_user_tenant_id()
    AND (
      public.is_office_role()
      OR (
        public.current_user_role() = 'engineer'
        AND assigned_engineer_membership_id = public.current_user_membership_id()
      )
    )
  )
  WITH CHECK (
    tenant_id = public.current_user_tenant_id()
    AND (
      public.is_office_role()
      OR (
        public.current_user_role() = 'engineer'
        AND assigned_engineer_membership_id = public.current_user_membership_id()
      )
    )
  );

-- ---- invoice versions ---------------------------------------------------------
CREATE POLICY "job_invoice_versions_insert_office"
  ON public.job_invoice_versions FOR INSERT TO authenticated
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role());
CREATE POLICY "job_invoice_versions_update_office"
  ON public.job_invoice_versions FOR UPDATE TO authenticated
  USING (tenant_id = public.current_user_tenant_id() AND public.is_office_role())
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role());

-- ---- job_completions ----------------------------------------------------------
CREATE POLICY "job_completions_select_by_role"
  ON public.job_completions FOR SELECT TO authenticated
  USING (
    tenant_id = public.current_user_tenant_id()
    AND (
      public.current_user_role() IN ('owner', 'office', 'viewer')
      OR (
        public.current_user_role() = 'engineer'
        AND EXISTS (
          SELECT 1 FROM public.jobs j
          WHERE j.id = job_completions.job_id
            AND j.tenant_id = job_completions.tenant_id
            AND j.assigned_engineer_membership_id = public.current_user_membership_id()
            AND j.deleted_at IS NULL
        )
      )
    )
  );
CREATE POLICY "job_completions_insert_by_role"
  ON public.job_completions FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = public.current_user_tenant_id()
    AND (
      public.is_office_role()
      OR (
        public.current_user_role() = 'engineer'
        AND engineer_membership_id = public.current_user_membership_id()
        AND EXISTS (
          SELECT 1 FROM public.jobs j
          WHERE j.id = job_completions.job_id
            AND j.tenant_id = job_completions.tenant_id
            AND j.assigned_engineer_membership_id = public.current_user_membership_id()
            AND j.deleted_at IS NULL
        )
      )
    )
  );
CREATE POLICY "job_completions_update_by_role"
  ON public.job_completions FOR UPDATE TO authenticated
  USING (
    tenant_id = public.current_user_tenant_id()
    AND (
      public.is_office_role()
      OR (
        public.current_user_role() = 'engineer'
        AND engineer_membership_id = public.current_user_membership_id()
        AND EXISTS (
          SELECT 1 FROM public.jobs j
          WHERE j.id = job_completions.job_id
            AND j.tenant_id = job_completions.tenant_id
            AND j.assigned_engineer_membership_id = public.current_user_membership_id()
            AND j.deleted_at IS NULL
        )
      )
    )
  )
  WITH CHECK (
    tenant_id = public.current_user_tenant_id()
    AND (
      public.is_office_role()
      OR (
        public.current_user_role() = 'engineer'
        AND engineer_membership_id = public.current_user_membership_id()
        AND EXISTS (
          SELECT 1 FROM public.jobs j
          WHERE j.id = job_completions.job_id
            AND j.tenant_id = job_completions.tenant_id
            AND j.assigned_engineer_membership_id = public.current_user_membership_id()
            AND j.deleted_at IS NULL
        )
      )
    )
  );

-- ---- job_images ---------------------------------------------------------------
CREATE POLICY "job_images_select_by_role"
  ON public.job_images FOR SELECT TO authenticated
  USING (
    tenant_id = public.current_user_tenant_id()
    AND (
      public.current_user_role() IN ('owner', 'office', 'viewer')
      OR (
        public.current_user_role() = 'engineer'
        AND EXISTS (
          SELECT 1 FROM public.jobs j
          WHERE j.id = job_images.job_id
            AND j.tenant_id = job_images.tenant_id
            AND j.assigned_engineer_membership_id = public.current_user_membership_id()
            AND j.deleted_at IS NULL
        )
      )
    )
  );
CREATE POLICY "job_images_insert_by_role"
  ON public.job_images FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = public.current_user_tenant_id()
    AND (
      public.is_office_role()
      OR (
        public.current_user_role() = 'engineer'
        AND uploaded_by_membership_id = public.current_user_membership_id()
        AND EXISTS (
          SELECT 1 FROM public.jobs j
          WHERE j.id = job_images.job_id
            AND j.tenant_id = job_images.tenant_id
            AND j.assigned_engineer_membership_id = public.current_user_membership_id()
            AND j.deleted_at IS NULL
        )
      )
    )
  );
CREATE POLICY "job_images_update_office"
  ON public.job_images FOR UPDATE TO authenticated
  USING (tenant_id = public.current_user_tenant_id() AND public.is_office_role())
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role());

-- ---- timesheets ---------------------------------------------------------------
CREATE POLICY "timesheets_insert_own_or_office"
  ON public.timesheets FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id IS NOT NULL
    AND tenant_id = public.current_user_tenant_id()
    AND (
      public.is_office_role()
      OR (
        public.current_user_role() = 'engineer'
        AND membership_id = public.current_user_membership_id()
      )
    )
  );
CREATE POLICY "timesheets_update_by_role"
  ON public.timesheets FOR UPDATE TO authenticated
  USING (
    tenant_id = public.current_user_tenant_id()
    AND (
      public.is_office_role()
      OR (
        public.current_user_role() = 'engineer'
        AND membership_id = public.current_user_membership_id()
        AND status = 'pending'
      )
    )
  )
  WITH CHECK (
    tenant_id = public.current_user_tenant_id()
    AND (
      public.is_office_role()
      OR (
        public.current_user_role() = 'engineer'
        AND membership_id = public.current_user_membership_id()
        AND status = 'pending'
      )
    )
  );

-- ---- wages (owner only) ------------------------------------------------------
CREATE POLICY "wages_insert_owner"
  ON public.wages FOR INSERT TO authenticated
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_owner_role());
CREATE POLICY "wages_update_owner"
  ON public.wages FOR UPDATE TO authenticated
  USING (tenant_id = public.current_user_tenant_id() AND public.is_owner_role())
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_owner_role());
CREATE POLICY "wages_delete_owner"
  ON public.wages FOR DELETE TO authenticated
  USING (tenant_id = public.current_user_tenant_id() AND public.is_owner_role());

-- ---- stock --------------------------------------------------------------------
CREATE POLICY "stock_items_insert_office"
  ON public.stock_items FOR INSERT TO authenticated
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role());
-- Engineers need UPDATE because book_stock_movement (SECURITY INVOKER) adjusts
-- current_qty; the trigger above limits them to current_qty/updated_at.
CREATE POLICY "stock_items_update_field"
  ON public.stock_items FOR UPDATE TO authenticated
  USING (tenant_id = public.current_user_tenant_id() AND public.is_field_role())
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_field_role());

CREATE POLICY "van_stock_insert_field"
  ON public.van_stock FOR INSERT TO authenticated
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_field_role());
CREATE POLICY "van_stock_update_field"
  ON public.van_stock FOR UPDATE TO authenticated
  USING (tenant_id = public.current_user_tenant_id() AND public.is_field_role())
  WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_field_role());

CREATE POLICY "stock_movements_insert_field"
  ON public.stock_movements FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = public.current_user_tenant_id()
    AND public.is_field_role()
    AND membership_id = public.current_user_membership_id()
  );

-- ---- users: own row, or owner within the tenant (privileged columns are guarded
--      by the existing production trigger trg_prevent_user_privilege_change) -----
CREATE POLICY "users_update_self_or_owner"
  ON public.users FOR UPDATE TO authenticated
  USING (
    id = auth.uid()
    OR (tenant_id IS NOT NULL AND tenant_id = public.current_user_tenant_id() AND public.is_owner_role())
  )
  WITH CHECK (
    id = auth.uid()
    OR (tenant_id IS NOT NULL AND tenant_id = public.current_user_tenant_id() AND public.is_owner_role())
  );

-- ---- tenant_files: insert only for staff / the assigned engineer ----------------
DROP POLICY IF EXISTS "tenant_files_insert_by_job_access" ON public.tenant_files;
CREATE POLICY "tenant_files_insert_by_job_access"
  ON public.tenant_files FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = public.current_user_tenant_id()
    AND (
      job_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = tenant_files.job_id
          AND j.tenant_id = tenant_files.tenant_id
          AND j.deleted_at IS NULL
          AND (
            public.is_office_role()
            OR (
              public.current_user_role() = 'engineer'
              AND j.assigned_engineer_membership_id = public.current_user_membership_id()
            )
          )
      )
    )
  );

-- =============================================================================
-- 5. Make sure every covered table still has a SELECT policy
--    (an old FOR ALL policy may have been the only one; it was dropped above)
-- =============================================================================

DO $$
DECLARE
  t text;
  tenant_col text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'tenants', 'settings', 'quotes', 'clients', 'job_invoice_versions',
    'timesheets', 'wages', 'stock_items', 'van_stock', 'stock_movements'
  ] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t AND cmd IN ('SELECT', 'ALL')
    ) THEN
      CONTINUE;
    END IF;
    tenant_col := CASE WHEN t = 'tenants' THEN 'id' ELSE 'tenant_id' END;
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (%I = public.current_user_tenant_id())',
      t || '_select_same_tenant', t, tenant_col
    );
  END LOOP;
END
$$;

-- =============================================================================
-- 6. Viewer is read-only everywhere: close the remaining "same tenant" write
--    policies (vehicles, onboarding, email marketing, follow-ups, receipts).
--    Office keeps these; engineers keep own receipts and maintenance log entries.
-- =============================================================================

DO $$
DECLARE
  t text;
  r record;
BEGIN
  -- Office/owner-only writes.
  FOREACH t IN ARRAY ARRAY[
    'vehicles', 'onboarding_documents', 'contact_log',
    'email_templates', 'email_campaigns', 'email_sends',
    'trade_stack_email_templates', 'trade_stack_email_campaigns', 'trade_stack_email_sends'
  ] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    FOR r IN SELECT policyname FROM pg_policies
             WHERE schemaname = 'public' AND tablename = t AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL') LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, t);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role())',
      t || '_insert_office', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (tenant_id = public.current_user_tenant_id() AND public.is_office_role()) WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_office_role())',
      t || '_update_office', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND cmd IN ('SELECT', 'ALL')) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (tenant_id = public.current_user_tenant_id())',
        t || '_select_same_tenant', t);
    END IF;
  END LOOP;
END
$$;

-- Maintenance log: owner/office/engineer may add entries (mobile fleet ops).
DO $$
DECLARE r record;
BEGIN
  IF to_regclass('public.vehicle_maintenance_log') IS NOT NULL THEN
    FOR r IN SELECT policyname FROM pg_policies
             WHERE schemaname = 'public' AND tablename = 'vehicle_maintenance_log' AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL') LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.vehicle_maintenance_log', r.policyname);
    END LOOP;
    CREATE POLICY "vehicle_maintenance_log_insert_field"
      ON public.vehicle_maintenance_log FOR INSERT TO authenticated
      WITH CHECK (tenant_id = public.current_user_tenant_id() AND public.is_field_role());
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vehicle_maintenance_log' AND cmd IN ('SELECT', 'ALL')) THEN
      CREATE POLICY "vehicle_maintenance_log_select_same_tenant"
        ON public.vehicle_maintenance_log FOR SELECT TO authenticated
        USING (tenant_id = public.current_user_tenant_id());
    END IF;
  END IF;
END
$$;

-- Receipts: owner/office any; engineer only their own; viewer none.
DO $$
DECLARE r record;
BEGIN
  IF to_regclass('public.receipts') IS NOT NULL THEN
    FOR r IN SELECT policyname FROM pg_policies
             WHERE schemaname = 'public' AND tablename = 'receipts' AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL') LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.receipts', r.policyname);
    END LOOP;
    CREATE POLICY "receipts_insert_by_role"
      ON public.receipts FOR INSERT TO authenticated
      WITH CHECK (
        tenant_id = public.current_user_tenant_id()
        AND (public.is_office_role()
             OR (public.current_user_role() = 'engineer'
                 AND uploaded_by_membership_id = public.current_user_membership_id()))
      );
    CREATE POLICY "receipts_update_by_role"
      ON public.receipts FOR UPDATE TO authenticated
      USING (
        tenant_id = public.current_user_tenant_id()
        AND (public.is_office_role()
             OR (public.current_user_role() = 'engineer'
                 AND uploaded_by_membership_id = public.current_user_membership_id()))
      )
      WITH CHECK (
        tenant_id = public.current_user_tenant_id()
        AND (public.is_office_role()
             OR (public.current_user_role() = 'engineer'
                 AND uploaded_by_membership_id = public.current_user_membership_id()))
      );
    CREATE POLICY "receipts_delete_by_role"
      ON public.receipts FOR DELETE TO authenticated
      USING (
        tenant_id = public.current_user_tenant_id()
        AND (public.is_office_role()
             OR (public.current_user_role() = 'engineer'
                 AND uploaded_by_membership_id = public.current_user_membership_id()))
      );
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'receipts' AND cmd IN ('SELECT', 'ALL')) THEN
      CREATE POLICY "receipts_select_same_tenant"
        ON public.receipts FOR SELECT TO authenticated
        USING (tenant_id = public.current_user_tenant_id());
    END IF;
  END IF;
END
$$;

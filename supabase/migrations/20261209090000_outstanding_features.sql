-- Manual and part payments, quote sent date, stock unit cost.
-- Idempotent. Apply AFTER the role-based write security script.

ALTER TABLE public.job_payments ALTER COLUMN stripe_checkout_session_id DROP NOT NULL;
ALTER TABLE public.job_payments
  ADD COLUMN IF NOT EXISTS method text,
  ADD COLUMN IF NOT EXISTS recorded_by_membership_id uuid REFERENCES public.memberships(id) ON DELETE SET NULL;

GRANT INSERT, DELETE ON TABLE public.job_payments TO authenticated;

-- Office may add or remove only hand-entered payments, never Stripe ones.
DROP POLICY IF EXISTS "job_payments_insert_manual" ON public.job_payments;
CREATE POLICY "job_payments_insert_manual"
  ON public.job_payments FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = public.current_user_tenant_id()
    AND public.current_user_role() IN ('owner', 'office')
    AND stripe_checkout_session_id IS NULL
    AND EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = job_id AND j.tenant_id = job_payments.tenant_id)
  );

DROP POLICY IF EXISTS "job_payments_delete_manual" ON public.job_payments;
CREATE POLICY "job_payments_delete_manual"
  ON public.job_payments FOR DELETE TO authenticated
  USING (
    tenant_id = public.current_user_tenant_id()
    AND public.current_user_role() IN ('owner', 'office')
    AND stripe_checkout_session_id IS NULL
  );

ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE public.stock_items ADD COLUMN IF NOT EXISTS unit_cost numeric;

-- Support tickets raised from inside Trade Stack (web dashboard or mobile app).
-- There is deliberately no public form: a ticket can only be created by the
-- server after it has identified a signed-in user (or a short-lived signed link
-- the mobile app asked for while signed in), so anonymous bots can't submit.
-- Idempotent.

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number bigint GENERATED ALWAYS AS IDENTITY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  membership_id uuid REFERENCES public.memberships(id) ON DELETE SET NULL,
  source text NOT NULL CHECK (source IN ('web', 'mobile')),
  contact_name text NOT NULL,
  contact_email text NOT NULL,
  category text NOT NULL DEFAULT 'question'
    CHECK (category IN ('question', 'problem', 'account_access', 'billing', 'feature_request', 'other')),
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 3 AND 150),
  message text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 5000),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed')),
  user_agent text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS support_tickets_number_idx ON public.support_tickets (ticket_number);
CREATE INDEX IF NOT EXISTS support_tickets_tenant_idx ON public.support_tickets (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_user_idx ON public.support_tickets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON public.support_tickets (status, created_at DESC);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.support_tickets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.support_tickets TO authenticated;
GRANT ALL ON TABLE public.support_tickets TO service_role;

-- Read only: you see tickets you raised; owners/office also see their company's.
-- No INSERT/UPDATE/DELETE policies: the web server writes with the service role
-- after checking who is asking and rate limiting them.
DROP POLICY IF EXISTS "support_tickets_select" ON public.support_tickets;
CREATE POLICY "support_tickets_select"
  ON public.support_tickets FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      tenant_id = public.current_user_tenant_id()
      AND public.current_user_role() IN ('owner', 'office')
    )
  );

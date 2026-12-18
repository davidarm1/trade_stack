-- Phone push tokens, so an engineer's app can alert them to a new job.
-- Idempotent. Apply after the role-based write security script.

CREATE TABLE IF NOT EXISTS public.push_tokens (
  token text PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL REFERENCES public.memberships(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_tokens_membership_idx ON public.push_tokens (membership_id);

-- No policies: apps use the two functions below, the web server uses the service role.
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.push_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.push_tokens TO service_role;

-- A phone belongs to whoever signed in on it last.
CREATE OR REPLACE FUNCTION public.register_push_token(p_token text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_membership uuid := public.current_user_membership_id();
  v_tenant uuid := public.current_user_tenant_id();
BEGIN
  IF v_membership IS NULL OR v_tenant IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a company';
  END IF;
  INSERT INTO public.push_tokens (token, tenant_id, membership_id)
  VALUES (p_token, v_tenant, v_membership)
  ON CONFLICT (token) DO UPDATE
    SET tenant_id = EXCLUDED.tenant_id, membership_id = EXCLUDED.membership_id, updated_at = now();
END $$;

CREATE OR REPLACE FUNCTION public.remove_push_token(p_token text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM public.push_tokens
   WHERE token = p_token AND membership_id = public.current_user_membership_id();
$$;

REVOKE ALL ON FUNCTION public.register_push_token(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_push_token(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_push_token(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_push_token(text) TO authenticated;

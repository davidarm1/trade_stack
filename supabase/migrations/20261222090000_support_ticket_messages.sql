-- Replies and internal notes on a support ticket (the customer's original
-- message stays on support_tickets.message). Idempotent.
--   kind = 'reply' : written by Trade Stack support, emailed to the customer
--                    and visible to them on their Support page.
--   kind = 'note'  : internal only, never visible to customers.

CREATE TABLE IF NOT EXISTS public.support_ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('reply', 'note')),
  author_user_id uuid,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket_idx
  ON public.support_ticket_messages (ticket_id, created_at);

ALTER TABLE public.support_ticket_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.support_ticket_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.support_ticket_messages TO authenticated;
GRANT ALL ON TABLE public.support_ticket_messages TO service_role;

-- Customers see replies on tickets they can already see (the subquery is
-- subject to support_tickets' own RLS). Notes are never exposed.
DROP POLICY IF EXISTS "support_ticket_messages_select" ON public.support_ticket_messages;
CREATE POLICY "support_ticket_messages_select"
  ON public.support_ticket_messages FOR SELECT TO authenticated
  USING (
    kind = 'reply'
    AND EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.id = ticket_id)
  );

-- Customers can reply on their own tickets from the Support page. Idempotent.
-- New message kind 'customer'; customers can read replies and their own side
-- of the conversation, never internal notes.

ALTER TABLE public.support_ticket_messages
  DROP CONSTRAINT IF EXISTS support_ticket_messages_kind_check;
ALTER TABLE public.support_ticket_messages
  ADD CONSTRAINT support_ticket_messages_kind_check
  CHECK (kind IN ('reply', 'note', 'customer'));

DROP POLICY IF EXISTS "support_ticket_messages_select" ON public.support_ticket_messages;
CREATE POLICY "support_ticket_messages_select"
  ON public.support_ticket_messages FOR SELECT TO authenticated
  USING (
    kind IN ('reply', 'customer')
    AND EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.id = ticket_id)
  );

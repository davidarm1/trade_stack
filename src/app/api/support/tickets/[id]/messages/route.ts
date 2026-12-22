import { NextResponse } from "next/server";
import { getSessionTenantOrError } from "@/lib/api-auth";
import { logAuditEvent } from "@/lib/audit";
import { sendSupportCustomerReplyEmail } from "@/lib/email";
import { formatTicketReference } from "@/lib/support-tickets";
import { createServiceRoleClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const MAX_REPLIES_PER_USER_PER_HOUR = 20;

/**
 * A signed-in customer adds a reply to a ticket they can see (their own, or any
 * in their company if they're owner/office). Replying to a resolved/closed
 * ticket reopens it. No anonymous path.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSessionTenantOrError();
  if (!session.ok) return session.response;
  const { id } = await params;

  let body: { message?: unknown };
  try {
    body = (await request.json()) as { message?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (message.length < 1 || message.length > 5000) {
    return NextResponse.json({ error: "Write a message (up to 5000 characters)." }, { status: 400 });
  }

  const admin = createServiceRoleClient();
  const { data: ticket } = await admin
    .from("support_tickets")
    .select("id, tenant_id, user_id, ticket_number, subject, status, contact_name, contact_email")
    .eq("id", id)
    .maybeSingle();

  const manager = session.role === "owner" || session.role === "office";
  const allowed =
    ticket &&
    ticket.tenant_id === session.tenantId &&
    (ticket.user_id === session.userId || manager);
  if (!ticket || !allowed) {
    return NextResponse.json({ error: "Ticket not found." }, { status: 404 });
  }

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await admin
    .from("support_ticket_messages")
    .select("id", { count: "exact", head: true })
    .eq("author_user_id", session.userId)
    .eq("kind", "customer")
    .gte("created_at", since);
  if ((count ?? 0) >= MAX_REPLIES_PER_USER_PER_HOUR) {
    return NextResponse.json({ error: "Too many messages in the last hour. Please wait a while." }, { status: 429 });
  }

  const { error } = await admin.from("support_ticket_messages").insert({
    ticket_id: ticket.id,
    kind: "customer",
    author_user_id: session.userId,
    body: message,
  });
  if (error) {
    console.error("[support/messages] insert failed", error);
    return NextResponse.json({ error: "Could not send your message. Please try again." }, { status: 500 });
  }

  // A customer reply puts the ticket back in your queue.
  const now = new Date().toISOString();
  await admin
    .from("support_tickets")
    .update({
      status: ["resolved", "closed", "waiting_on_customer"].includes(String(ticket.status))
        ? "open"
        : ticket.status,
      resolved_at: null,
      updated_at: now,
    })
    .eq("id", ticket.id);

  const reference = formatTicketReference(ticket.ticket_number as number);
  const { data: me } = await admin.from("users").select("name, email").eq("id", session.userId).maybeSingle();
  await sendSupportCustomerReplyEmail({
    reference,
    subject: String(ticket.subject),
    fromName: String(me?.name ?? ticket.contact_name),
    fromEmail: String(me?.email ?? ticket.contact_email),
    message,
  });
  await logAuditEvent({
    event: "support_ticket_customer_reply",
    tenant_id: session.tenantId,
    membership_id: session.membershipId,
    user_id: session.userId,
    metadata: { ticket_id: ticket.id, reference },
  });

  return NextResponse.json({ ok: true });
}

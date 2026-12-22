"use server";

import { revalidatePath } from "next/cache";
import { sendSupportReplyEmail } from "@/lib/email";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { TICKET_STATUSES, formatTicketReference } from "@/lib/support-tickets";

export async function setTicketStatus(
  id: string,
  status: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { admin } = await requirePlatformAdmin();
  if (!id || !TICKET_STATUSES.some((s) => s.value === status)) {
    return { ok: false, error: "Invalid ticket or status." };
  }
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from("support_tickets")
    .update({
      status,
      updated_at: now,
      resolved_at: status === "resolved" || status === "closed" ? now : null,
    })
    .eq("id", id)
    .select("id");
  if (error) {
    console.error("[admin/support] status update failed", error);
    return { ok: false, error: error.message };
  }
  if (!data?.length) return { ok: false, error: "Ticket not found." };
  revalidatePath("/admin/support");
  return { ok: true };
}

/** Adds a reply (emailed to the customer, shown on their Support page) or an internal note. */
export async function addTicketMessage(
  ticketId: string,
  body: string,
  internal: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { admin, userId } = await requirePlatformAdmin();
  const text = body.trim();
  if (!ticketId || text.length < 1 || text.length > 10000) {
    return { ok: false, error: "Write a message (up to 10,000 characters)." };
  }
  const { data: ticket, error: tErr } = await admin
    .from("support_tickets")
    .select("ticket_number, subject, contact_email")
    .eq("id", ticketId)
    .maybeSingle();
  if (tErr || !ticket) return { ok: false, error: tErr?.message ?? "Ticket not found." };

  const { error } = await admin.from("support_ticket_messages").insert({
    ticket_id: ticketId,
    kind: internal ? "note" : "reply",
    author_user_id: userId,
    body: text,
  });
  if (error) {
    console.error("[admin/support] message insert failed", error);
    return { ok: false, error: error.message };
  }

  if (!internal) {
    await sendSupportReplyEmail({
      to: String(ticket.contact_email),
      reference: formatTicketReference(ticket.ticket_number as number),
      subject: String(ticket.subject),
      body: text,
    });
  }
  revalidatePath("/admin/support");
  return { ok: true };
}

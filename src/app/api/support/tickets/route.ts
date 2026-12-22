import { NextResponse } from "next/server";
import { getSessionTenantOrError } from "@/lib/api-auth";
import { logAuditEvent } from "@/lib/audit";
import { sendSupportTicketEmail } from "@/lib/email";
import { checkTicketRateLimit, hasActiveMembership } from "@/lib/support-ticket-server";
import {
  formatTicketReference,
  getSupportLinkSecret,
  parseTicketInput,
  ticketCategoryLabel,
  verifySupportLinkToken,
} from "@/lib/support-tickets";
import { createServiceRoleClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * Create a support ticket. Two ways to prove who you are:
 *  - signed in (browser cookies or mobile Bearer token), or
 *  - `token`: the signed link the mobile app obtained from /api/support/link.
 * There is no anonymous path.
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const parsed = parseTicketInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const admin = createServiceRoleClient();

  let userId: string;
  let tenantId: string;
  let membershipId: string | null;
  let source: "web" | "mobile";

  const token = typeof body.token === "string" ? body.token : "";
  if (token) {
    const secret = getSupportLinkSecret();
    const payload = secret ? verifySupportLinkToken(token, secret) : null;
    const expired = {
      error: "This support link has expired. Open Support from the app again.",
    };
    if (!payload) return NextResponse.json(expired, { status: 401 });
    if (!(await hasActiveMembership(admin, { userId: payload.u, tenantId: payload.t, membershipId: payload.m }))) {
      return NextResponse.json(expired, { status: 401 });
    }
    userId = payload.u;
    tenantId = payload.t;
    membershipId = payload.m;
    source = "mobile";
  } else {
    const session = await getSessionTenantOrError();
    if (!session.ok) return session.response;
    userId = session.userId;
    tenantId = session.tenantId;
    membershipId = session.membershipId;
    source = request.headers.get("authorization") ? "mobile" : "web";
  }

  const limited = await checkTicketRateLimit(admin, { userId, tenantId });
  if (limited) return NextResponse.json({ error: limited }, { status: 429 });

  const userAgent = request.headers.get("user-agent")?.slice(0, 300) ?? null;
  const { data: ticket, error } = await admin
    .from("support_tickets")
    .insert({
      tenant_id: tenantId,
      user_id: userId,
      membership_id: membershipId,
      source,
      contact_name: parsed.value.contactName,
      contact_email: parsed.value.contactEmail,
      category: parsed.value.category,
      subject: parsed.value.subject,
      message: parsed.value.message,
      user_agent: userAgent,
    })
    .select("id, ticket_number")
    .single();
  if (error || !ticket) {
    console.error("[support/tickets] insert failed", error);
    return NextResponse.json({ error: "Could not save your ticket. Please try again." }, { status: 500 });
  }

  const reference = formatTicketReference(ticket.ticket_number as number);
  const { data: tenant } = await admin.from("tenants").select("name").eq("id", tenantId).maybeSingle();

  await sendSupportTicketEmail({
    reference,
    companyName: String(tenant?.name ?? tenantId),
    contactName: parsed.value.contactName,
    contactEmail: parsed.value.contactEmail,
    category: ticketCategoryLabel(parsed.value.category),
    subject: parsed.value.subject,
    message: parsed.value.message,
    source,
  });
  await logAuditEvent({
    event: "support_ticket_created",
    tenant_id: tenantId,
    membership_id: membershipId,
    user_id: userId,
    ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    user_agent: userAgent,
    metadata: { ticket_id: ticket.id, reference, source },
  });

  return NextResponse.json({ reference });
}

import { NextResponse } from "next/server";
import { getSessionTenantOrError } from "@/lib/api-auth";
import { logAuditEvent } from "@/lib/audit";
import { isDemoTenant } from "@/lib/demo-tenant";
import { sendOwnerDeletionRequestEmail } from "@/lib/email";
import { createServiceRoleClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * In-app "Delete my account" (App Store guideline 5.1.1(v)).
 *
 * - Company owners can't be removed automatically (it would orphan the
 *   company), so for them this emails a request to support and says so.
 * - Everyone else is removed straight away: tokens revoked, company access
 *   ended, personal details blanked, and the login deleted. Jobs, signatures
 *   and invoices stay with the company as its business records.
 */
export async function POST(request: Request) {
  const session = await getSessionTenantOrError();
  if (!session.ok) return session.response;
  const { userId, tenantId } = session;

  if (isDemoTenant(tenantId)) {
    return NextResponse.json(
      { error: "This is a demo account and can't be deleted." },
      { status: 403 },
    );
  }

  const admin = createServiceRoleClient();
  const now = new Date().toISOString();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const userAgent = request.headers.get("user-agent");

  const { data: memberships, error: memErr } = await admin
    .from("memberships")
    .select("id, company_id, role, status")
    .eq("user_id", userId);
  if (memErr) return NextResponse.json({ error: memErr.message }, { status: 500 });

  const { data: profile } = await admin
    .from("users")
    .select("email")
    .eq("id", userId)
    .maybeSingle();
  const email = (profile?.email as string | null | undefined) ?? null;

  const isOwner =
    session.role === "owner" ||
    (memberships ?? []).some((m) => m.status === "active" && m.role === "owner");

  if (isOwner) {
    await sendOwnerDeletionRequestEmail({
      userEmail: email,
      userId,
      companyIds: (memberships ?? []).map((m) => String(m.company_id)),
    });
    await logAuditEvent({
      event: "account_deletion_requested",
      tenant_id: tenantId,
      user_id: userId,
      ip,
      user_agent: userAgent,
      metadata: { owner: true },
    });
    return NextResponse.json({ status: "requested" });
  }

  // 1. No more mobile access.
  await admin
    .from("mobile_access_tokens")
    .update({ revoked_at: now })
    .eq("user_id", userId)
    .is("revoked_at", null);

  // 2. Leave every company (same state the team screen uses for leavers).
  for (const m of memberships ?? []) {
    const { error: mErr } = await admin
      .from("memberships")
      .update({ status: "leaver", updated_at: now })
      .eq("id", m.id);
    if (mErr) return NextResponse.json({ error: mErr.message }, { status: 500 });
    await admin
      .from("membership_spells")
      .update({ left_at: now, updated_at: now })
      .eq("membership_id", m.id)
      .is("left_at", null);
  }

  // 3. Blank personal details (jobs keep a reference to this row, so the row
  //    stays but no longer identifies anyone).
  const anonEmail = `deleted-${userId}@deleted.invalid`;
  const { error: profErr } = await admin
    .from("users")
    .update({ name: "Deleted user", email: anonEmail, is_active: false })
    .eq("id", userId);
  if (profErr) return NextResponse.json({ error: profErr.message }, { status: 500 });

  // 4. Remove the login. If the database won't let the auth row go (rows still
  //    point at it), make it unusable and anonymous instead.
  const { error: delErr } = await admin.auth.admin.deleteUser(userId);
  if (delErr) {
    const { error: banErr } = await admin.auth.admin.updateUserById(userId, {
      email: anonEmail,
      ban_duration: "876000h",
    });
    if (banErr) {
      return NextResponse.json(
        { error: "Could not complete deletion. Please contact support." },
        { status: 500 },
      );
    }
  }

  await logAuditEvent({
    event: "account_deleted",
    tenant_id: tenantId,
    user_id: userId,
    ip,
    user_agent: userAgent,
    metadata: { auth_row_removed: !delErr },
  });

  return NextResponse.json({ status: "deleted" });
}

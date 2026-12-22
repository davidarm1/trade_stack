import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MAX_TICKETS_PER_TENANT_PER_HOUR,
  MAX_TICKETS_PER_USER_PER_HOUR,
} from "@/lib/support-tickets";

/**
 * A support link only works while its holder still has live access to that
 * company — revoking someone in Team (or their access code) kills the link too.
 */
export async function hasActiveMembership(
  admin: SupabaseClient,
  args: { userId: string; tenantId: string; membershipId: string | null },
): Promise<boolean> {
  if (!args.membershipId) return false;
  const { data } = await admin
    .from("memberships")
    .select("id, status, expires_at")
    .eq("id", args.membershipId)
    .eq("user_id", args.userId)
    .eq("company_id", args.tenantId)
    .maybeSingle();
  if (!data || data.status !== "active") return false;
  const exp = data.expires_at as string | null;
  return !exp || new Date(exp).getTime() > Date.now();
}

/** Returns an error message if this person/company has raised too many tickets in the last hour. */
export async function checkTicketRateLimit(
  admin: SupabaseClient,
  args: { userId: string; tenantId: string },
): Promise<string | null> {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const [byUser, byTenant] = await Promise.all([
    admin
      .from("support_tickets")
      .select("id", { count: "exact", head: true })
      .eq("user_id", args.userId)
      .gte("created_at", since),
    admin
      .from("support_tickets")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", args.tenantId)
      .gte("created_at", since),
  ]);
  if ((byUser.count ?? 0) >= MAX_TICKETS_PER_USER_PER_HOUR) {
    return "You've sent several tickets in the last hour. Please wait a while, or add to an existing ticket by replying to our email.";
  }
  if ((byTenant.count ?? 0) >= MAX_TICKETS_PER_TENANT_PER_HOUR) {
    return "Your company has sent a lot of tickets in the last hour. Please try again later.";
  }
  return null;
}

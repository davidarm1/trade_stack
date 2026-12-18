import { createClient } from "@/lib/supabase/server";
import type { UserRole } from "@/types/database";

export type TenantContext =
  | {
      success: true;
      userId: string;
      tenantId: string;
      membershipId: string | null;
      /** Role at the active company (membership first, users row as fallback). */
      role: UserRole | null;
    }
  | { success: false; error: string };

export async function getTenantContext(): Promise<TenantContext> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { success: false, error: "Not authenticated" };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("memberships")
    .select("id, company_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    // Support sessions expire: ignore a membership whose expires_at has passed.
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (membershipError) {
    return { success: false, error: membershipError.message };
  }

  if (membership?.company_id) {
    return {
      success: true,
      userId: user.id,
      tenantId: membership.company_id,
      membershipId: membership.id,
      role: (membership.role as UserRole | null) ?? null,
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("tenant_id, is_active, role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    return { success: false, error: profileError.message };
  }

  if (!profile?.tenant_id || profile.is_active !== true) {
    return {
      success: false,
      error: "No active company access. Create or join a company to continue.",
    };
  }

  return {
    success: true,
    userId: user.id,
    tenantId: profile.tenant_id,
    membershipId: null,
    role: (profile.role as UserRole | null) ?? null,
  };
}

/** Owner only: bank details, company settings, wages, staff/roles, deleting jobs/invoices. */
export const OWNER_ROLES: readonly UserRole[] = ["owner"];

/** Owner + office: clients, quotes, jobs, invoices and payments, stock items, van stock. */
export const OFFICE_ROLES: readonly UserRole[] = ["owner", "office"];

/** Roles that may book stock and van stock (engineers do this from the van). */
export const FIELD_ROLES: readonly UserRole[] = ["owner", "office", "engineer"];

export type RoleGuardResult =
  | Extract<TenantContext, { success: true }>
  | { success: false; error: string };

/**
 * Tenant context that additionally requires one of `allowed` roles. Use at the
 * top of every server action that writes company data; RLS enforces the same
 * rule in the database (migration 20261207090000), this gives a clear error
 * instead of a silent zero-row update.
 */
export async function requireTenantRole(
  allowed: readonly UserRole[] = OFFICE_ROLES,
): Promise<RoleGuardResult> {
  const ctx = await getTenantContext();
  if (!ctx.success) return ctx;
  if (!ctx.role || !allowed.includes(ctx.role)) {
    return {
      success: false,
      error: "You don't have permission to do that. Ask an owner or office user.",
    };
  }
  return ctx;
}

/**
 * Current user's tenant role, or null if unauthenticated/no profile. Added
 * for the onboarding-documents and email-marketing manager checks — note
 * there may be a similar/overlapping helper (and a role-gated
 * `requireApproverContext`) in your in-progress uncommitted wages/timesheets
 * work on `main`; reconcile on merge rather than assuming this is the only
 * version.
 */
export async function getCurrentUserRole(): Promise<UserRole | null> {
  const ctx = await getTenantContext();
  if (!ctx.success) return null;
  return ctx.role;
}

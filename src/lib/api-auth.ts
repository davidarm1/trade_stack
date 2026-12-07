import { createClient as createSupabaseJsClient, type SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { UserRole } from "@/types/database";

export type SessionTenantResult =
  | {
      ok: true;
      supabase: SupabaseClient;
      userId: string;
      membershipId: string | null;
      tenantId: string;
      role: UserRole | null;
    }
  | { ok: false; response: NextResponse };

/**
 * Same company the dashboard uses: the latest live membership, not the
 * legacy users.tenant_id / users.role columns. Those can point at a different
 * company after a membership or support session, which made file downloads
 * return Forbidden for files the page itself could list.
 */
async function resolveActiveAccess(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ id: string; company_id: string; role: string | null } | null> {
  const { data } = await supabase
    .from("memberships")
    .select("id, company_id, role")
    .eq("user_id", userId)
    .eq("status", "active")
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data?.company_id) return null;
  return {
    id: data.id as string,
    company_id: data.company_id as string,
    role: (data.role as string | null) ?? null,
  };
}

/**
 * Resolves the signed-in user + tenant for API routes.
 * - Prefer `Authorization: Bearer <supabase_access_token>` (mobile / non-cookie clients).
 * - Otherwise uses the cookie-backed server Supabase client (web browser).
 */
export async function getSessionTenantOrError(): Promise<SessionTenantResult> {
  const headerList = await headers();
  const rawAuth = headerList.get("authorization") ?? headerList.get("Authorization");
  const bearer = rawAuth?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Server misconfigured" }, { status: 500 }),
    };
  }

  if (bearer) {
    const supabase = createSupabaseJsClient(url, anon, {
      global: {
        headers: { Authorization: `Bearer ${bearer}` },
      },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      };
    }

    const { data: profile, error: profileError } = await supabase
      .from("users")
      .select("tenant_id, is_active, role")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError || !profile?.tenant_id) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "No tenant profile for this user" },
          { status: 403 },
        ),
      };
    }

    const membership = await resolveActiveAccess(supabase, user.id);
    return {
      ok: true,
      supabase,
      userId: user.id,
      membershipId: membership?.id ?? null,
      tenantId: membership?.company_id ?? profile.tenant_id,
      role: (membership?.role as UserRole | null) ?? (profile.role as UserRole | null) ?? null,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("tenant_id, is_active, role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile?.tenant_id) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "No tenant profile for this user" },
        { status: 403 },
      ),
    };
  }
  const membership = await resolveActiveAccess(supabase, user.id);
  return {
    ok: true,
    supabase,
    userId: user.id,
    membershipId: membership?.id ?? null,
    tenantId: membership?.company_id ?? profile.tenant_id,
    role: (membership?.role as UserRole | null) ?? (profile.role as UserRole | null) ?? null,
  };
}

export function rejectForeignTenantId(
  bodyTenantId: string | undefined,
  sessionTenantId: string,
): NextResponse | null {
  if (bodyTenantId != null && bodyTenantId !== sessionTenantId) {
    return NextResponse.json(
      { error: "tenantId does not match signed-in tenant" },
      { status: 403 },
    );
  }
  return null;
}

/**
 * 403 unless the session role is one of `allowed`. Use on API routes that write
 * (viewers are read-only; RLS enforces the same rule underneath).
 */
export function rejectUnlessRole(
  role: UserRole | null,
  allowed: readonly UserRole[],
): NextResponse | null {
  if (role && allowed.includes(role)) return null;
  return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
}

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DashboardShell } from "@/components/dashboard-shell";
import {
  BRANDING_SHOW_COMPANY_NAME_KEY,
  BRANDING_SHOW_LOGO_KEY,
  BRANDING_USE_LOGO_LEGACY_KEY,
  resolveBrandingFromSettings,
} from "@/lib/branding-settings";
import { getOutstandingDocuments } from "@/actions/onboarding";
import { SupportBanner } from "@/components/support-banner";
import type { UserRole } from "@/types/database";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: membership } = await supabase
    .from("memberships")
    .select("company_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    // Support sessions expire: ignore a membership whose expires_at has passed.
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: profile } = await supabase
    .from("users")
    .select("name, role, tenant_id, is_active")
    .eq("id", user.id)
    .maybeSingle();

  const tenantId = membership?.company_id ?? profile?.tenant_id ?? null;
  if (!tenantId || profile?.is_active !== true) {
    redirect("/register?step=4");
  }

  let companyName: string | null = null;
  let logoUrl: string | null = null;
  let brandingShowLogo = false;
  let brandingShowCompanyName = true;
  const { data: tenant } = await supabase
    .from("tenants")
    .select("name, logo_url")
    .eq("id", tenantId)
    .maybeSingle();
  companyName = tenant?.name ?? null;
  logoUrl = tenant?.logo_url ?? null;
  const { data: brandingRows } = await supabase
    .from("settings")
    .select("field_key, field_value")
    .eq("tenant_id", tenantId)
    .in("field_key", [
      BRANDING_SHOW_LOGO_KEY,
      BRANDING_SHOW_COMPANY_NAME_KEY,
      BRANDING_USE_LOGO_LEGACY_KEY,
    ]);
  const brandingMap = Object.fromEntries(
    (brandingRows ?? []).map((r) => [String(r.field_key), String(r.field_value ?? "")]),
  );
  const resolved = resolveBrandingFromSettings(brandingMap);
  brandingShowLogo = resolved.showLogo;
  brandingShowCompanyName = resolved.showName;

  const userRole =
    ((membership?.role as UserRole | null) ?? (profile?.role as UserRole | null)) ?? null;

  // Engineers work in the mobile app only; no web office access.
  if (userRole === "engineer") {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 p-6 text-center">
        <h1 className="text-xl font-semibold">Use the Trade Stack mobile app</h1>
        <p className="text-sm text-gray-600">
          Engineer accounts work in the mobile app. Ask your office or owner if you need web access.
        </p>
      </main>
    );
  }

  // Soft nudge only — not a hard gate. A real block-until-accepted flow
  // belongs in src/middleware.ts alongside the existing auth/session
  // routing, which is deliberately left untouched here (see
  // Trade Stack - Onboarding.md open questions).
  const { data: outstandingDocs } = await getOutstandingDocuments();
  const outstandingCount = outstandingDocs?.length ?? 0;

  return (
    <DashboardShell
      companyName={companyName}
      logoUrl={logoUrl}
      brandingShowLogo={brandingShowLogo}
      brandingShowCompanyName={brandingShowCompanyName}
      userName={profile?.name ?? user.email ?? null}
      userRole={userRole}
      outstandingOnboardingCount={outstandingCount}
    >
      <SupportBanner />
      {children}
    </DashboardShell>
  );
}

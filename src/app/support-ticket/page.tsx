import { SupportTicketForm } from "@/components/support-ticket-form";
import { hasActiveMembership } from "@/lib/support-ticket-server";
import { getSupportLinkSecret, verifySupportLinkToken } from "@/lib/support-tickets";
import { createServiceRoleClient } from "@/lib/supabase/admin";

export const metadata = { title: "Trade Stack support" };
export const dynamic = "force-dynamic";

/**
 * Opened from the mobile app's Support menu with a short-lived signed link
 * (`?t=`). The link says which user/company the ticket belongs to; without a
 * valid one this page shows nothing but an explanation.
 */
export default async function SupportTicketPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  const secret = getSupportLinkSecret();
  const payload = t && secret ? verifySupportLinkToken(t, secret) : null;

  const admin = payload ? createServiceRoleClient() : null;
  const allowed =
    payload && admin
      ? await hasActiveMembership(admin, {
          userId: payload.u,
          tenantId: payload.t,
          membershipId: payload.m,
        })
      : false;

  let name = "";
  let email = "";
  if (allowed && payload && admin) {
    const { data } = await admin.from("users").select("name, email").eq("id", payload.u).maybeSingle();
    name = String(data?.name ?? "");
    email = String(data?.email ?? "");
  }

  return (
    <div className="flex min-h-screen justify-center bg-slate-50 px-6 py-10">
      <div className="w-full max-w-2xl rounded-lg border border-slate-200 bg-white p-6 text-slate-800 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Trade Stack</p>
        <h1 className="text-2xl font-semibold text-slate-900">Contact support</h1>
        {allowed ? (
          <>
            <p className="mt-1 text-sm text-slate-600">
              Tell us what&apos;s wrong and we&apos;ll reply by email. This page was opened from the app
              and works for 30 minutes.
            </p>
            <SupportTicketForm initialName={name} initialEmail={email} token={t} />
          </>
        ) : (
          <p className="mt-3 text-sm text-slate-700">
            This support link is invalid or has expired. Open the Trade Stack app, go to Menu →
            Support, and try again. Support tickets can only be raised from inside the app or the
            Trade Stack web app.
          </p>
        )}
      </div>
    </div>
  );
}

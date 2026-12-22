import { NextResponse } from "next/server";
import { getSessionTenantOrError } from "@/lib/api-auth";
import { createSupportLinkToken, getSupportLinkSecret } from "@/lib/support-tickets";

export const runtime = "nodejs";

/**
 * Mobile app → "Support". Returns a short-lived signed URL to the ticket form
 * on the web app. Only a signed-in user (Bearer token) can get one, so the form
 * is unreachable for anyone who doesn't hold the app.
 */
export async function POST() {
  const session = await getSessionTenantOrError();
  if (!session.ok) return session.response;

  const secret = getSupportLinkSecret();
  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  if (!secret || !origin) {
    console.error("[support/link] SUPPORT_LINK_SECRET (32+ chars) or NEXT_PUBLIC_APP_URL is not set");
    return NextResponse.json({ error: "Support is not available right now." }, { status: 503 });
  }
  if (!session.membershipId) {
    return NextResponse.json({ error: "No active company access." }, { status: 403 });
  }

  const token = createSupportLinkToken(
    { u: session.userId, t: session.tenantId, m: session.membershipId },
    secret,
  );
  return NextResponse.json({ url: `${origin}/support-ticket?t=${encodeURIComponent(token)}` });
}

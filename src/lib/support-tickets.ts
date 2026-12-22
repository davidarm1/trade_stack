import { createHmac, timingSafeEqual } from "crypto";

export const TICKET_CATEGORIES = [
  { value: "question", label: "Question / how do I…?" },
  { value: "problem", label: "Something isn't working" },
  { value: "account_access", label: "Account or access (e.g. app access code)" },
  { value: "billing", label: "Billing" },
  { value: "feature_request", label: "Feature request" },
  { value: "other", label: "Other" },
] as const;

export type TicketCategory = (typeof TICKET_CATEGORIES)[number]["value"];

export const TICKET_STATUSES = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "waiting_on_customer", label: "Waiting on customer" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number]["value"];

export function ticketStatusLabel(status: string): string {
  return TICKET_STATUSES.find((s) => s.value === status)?.label ?? status;
}

export function ticketCategoryLabel(category: string): string {
  return TICKET_CATEGORIES.find((c) => c.value === category)?.label ?? category;
}

export function formatTicketReference(ticketNumber: number | string): string {
  return `TS-${String(ticketNumber).padStart(5, "0")}`;
}

/** Tickets one person may raise per rolling hour, and one company per hour. */
export const MAX_TICKETS_PER_USER_PER_HOUR = 5;
export const MAX_TICKETS_PER_TENANT_PER_HOUR = 20;

export type TicketInput = {
  contactName: string;
  contactEmail: string;
  category: TicketCategory;
  subject: string;
  message: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseTicketInput(
  body: unknown,
): { ok: true; value: TicketInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const contactName = text(b.contactName);
  const contactEmail = text(b.contactEmail).toLowerCase();
  const category = text(b.category) || "question";
  const subject = text(b.subject);
  const message = text(b.message);

  if (!contactName || contactName.length > 120) return { ok: false, error: "Enter your name." };
  if (!EMAIL_RE.test(contactEmail) || contactEmail.length > 200) {
    return { ok: false, error: "Enter a valid email address so we can reply." };
  }
  if (!TICKET_CATEGORIES.some((c) => c.value === category)) {
    return { ok: false, error: "Choose a category." };
  }
  if (subject.length < 3 || subject.length > 150) {
    return { ok: false, error: "Subject must be 3–150 characters." };
  }
  if (message.length < 10 || message.length > 5000) {
    return { ok: false, error: "Message must be 10–5000 characters." };
  }
  return {
    ok: true,
    value: { contactName, contactEmail, category: category as TicketCategory, subject, message },
  };
}

// ---------------------------------------------------------------------------
// Short-lived signed link: the mobile app (signed in) asks the server for a URL
// that opens the ticket form in the phone's browser. The link identifies the
// user, company and membership, so the browser needs no login and the form
// can't be used by anyone who doesn't hold the app.
// ---------------------------------------------------------------------------

export const SUPPORT_LINK_TTL_SECONDS = 30 * 60;

export type SupportLinkPayload = {
  /** user id */
  u: string;
  /** tenant (company) id */
  t: string;
  /** membership id */
  m: string | null;
  /** expiry, unix seconds */
  exp: number;
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function sign(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function createSupportLinkToken(
  payload: Omit<SupportLinkPayload, "exp">,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const full: SupportLinkPayload = { ...payload, exp: nowSeconds + SUPPORT_LINK_TTL_SECONDS };
  const body = b64url(JSON.stringify(full));
  return `${body}.${sign(body, secret)}`;
}

export function verifySupportLinkToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): SupportLinkPayload | null {
  const [body, sig, ...rest] = token.split(".");
  if (!body || !sig || rest.length) return null;
  const expected = sign(body, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SupportLinkPayload;
    if (typeof p.u !== "string" || typeof p.t !== "string" || typeof p.exp !== "number") return null;
    if (p.exp < nowSeconds) return null;
    return { u: p.u, t: p.t, m: typeof p.m === "string" ? p.m : null, exp: p.exp };
  } catch {
    return null;
  }
}

export function getSupportLinkSecret(): string | null {
  const s = process.env.SUPPORT_LINK_SECRET?.trim();
  return s && s.length >= 32 ? s : null;
}

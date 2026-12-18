/** URL / filter value for jobs tabs. */
export type PayTab = "work" | "todo" | "outstanding" | "overdue";

export type JobPayFields = {
  invoice_sent_at?: string | null;
  invoice_paid_at?: string | null;
  status?: string | null;
  payment_status?: string | null;
  payment_terms_days?: number | null;
  total_inc_vat?: number | null;
  subtotal?: number | null;
};
type BillingBucket = "todo" | "outstanding" | "overdue" | null;

export function isPaid(j: JobPayFields): boolean {
  return j.invoice_paid_at != null && String(j.invoice_paid_at).trim() !== "";
}

export function jobAmount(j: JobPayFields): number {
  const n = j.total_inc_vat ?? j.subtotal;
  if (n == null || Number.isNaN(Number(n))) return 0;
  return Number(n);
}

export function parsePayTab(v: string | undefined): PayTab {
  if (v === "work") return "work";
  if (v === "outstanding" || v === "overdue") return v;
  if (v === "todo") return "todo";
  // Legacy ?pay=all or missing → default to work queue
  return "work";
}

/** Jobs still in billing pipeline (excludes paid). */
export function inTodoBucket(
  j: JobPayFields,
  tenantDefaultTermsDays: number | null = null,
): boolean {
  return classifyBillingBucket(j, tenantDefaultTermsDays) === "todo";
}

export function inOverdueBucket(
  j: JobPayFields,
  tenantDefaultTermsDays: number | null = null,
): boolean {
  return classifyBillingBucket(j, tenantDefaultTermsDays) === "overdue";
}

function classifyBillingBucket(
  j: JobPayFields,
  tenantDefaultTermsDays: number | null = null,
): BillingBucket {
  if (isPaid(j)) return null;
  if ((j.status ?? "").toLowerCase() === "cancelled") return null;
  const payment = (j.payment_status ?? "").toLowerCase();
  const sentAtRaw = String(j.invoice_sent_at ?? "").trim();
  if (!sentAtRaw) {
    // An invoice that was never sent can never be Awaiting Payment. Only an
    // explicit 'overdue' payment_status or a completed job (to-invoice queue)
    // is classified; everything else (e.g. a new job) is null.
    if (payment === "overdue") return "overdue";
    return (j.status ?? "").toLowerCase() === "completed" ? "todo" : null;
  }
  if (payment === "overdue") return "overdue";

  const sentAtMs = Date.parse(sentAtRaw);
  if (!Number.isFinite(sentAtMs)) return "outstanding";

  const terms = paymentTermsDaysOrDefault(j, tenantDefaultTermsDays);
  // No terms means no due date, so it can never be overdue.
  if (terms == null) return "outstanding";

  const dueMs = invoiceDueMsFromSentAt(sentAtMs, terms);
  return Date.now() > dueMs ? "overdue" : "outstanding";
}

/** Statuses that count as active (unfinished) work. */
export const ACTIVE_WORK_STATUSES: ReadonlySet<string> = new Set([
  "open",
  "in_progress",
  "scheduled",
]);

export function isActiveWorkStatus(status: string | null | undefined): boolean {
  return ACTIVE_WORK_STATUSES.has(String(status ?? "").trim().toLowerCase());
}

/** Past due: active work status only, and date_onsite strictly before today. */
export function isPastDueJob(
  j: { status?: string | null; date_onsite?: string | null },
  todayKey: string,
): boolean {
  if (!isActiveWorkStatus(j.status)) return false;
  const raw = String(j.date_onsite ?? "").split("T")[0] ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  return raw < todayKey;
}

export function inOutstandingBucket(
  j: JobPayFields,
  tenantDefaultTermsDays: number | null = null,
): boolean {
  return classifyBillingBucket(j, tenantDefaultTermsDays) === "outstanding";
}

export function matchesPayTab(
  j: JobPayFields,
  pay: PayTab,
  tenantDefaultTermsDays: number | null = null,
): boolean {
  if (pay === "work") return false;
  if (pay === "todo") return inTodoBucket(j, tenantDefaultTermsDays);
  if (pay === "overdue") return inOverdueBucket(j, tenantDefaultTermsDays);
  return inOutstandingBucket(j, tenantDefaultTermsDays);
}

export function sumJobAmounts(jobs: JobPayFields[]): number {
  return jobs.reduce((s, j) => s + jobAmount(j), 0);
}

/**
 * Effective terms: job terms, then tenant default, then null (no terms).
 * 0 is a valid value; only null/undefined/NaN fall through.
 */
export function paymentTermsDaysOrDefault(
  j: JobPayFields,
  tenantDefaultTermsDays: number | null = null,
): number | null {
  for (const v of [j.payment_terms_days, tenantDefaultTermsDays]) {
    if (v == null) continue;
    const n = Number(v);
    if (!Number.isNaN(n)) return n;
  }
  return null;
}

/**
 * Whole calendar days from the invoice-sent date to today (local midnight),
 * floored at zero.
 */
export function daysFromInvoiceSent(
  invoiceSentAt: string | null | undefined,
): number | null {
  const raw = String(invoiceSentAt ?? "").trim();
  if (!raw) return null;
  const sent = new Date(raw);
  if (Number.isNaN(sent.getTime())) return null;
  const today = new Date();
  const sentDay = new Date(sent.getFullYear(), sent.getMonth(), sent.getDate());
  const todayDay = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  const diff = Math.round(
    (todayDay.getTime() - sentDay.getTime()) / (24 * 60 * 60 * 1000),
  );
  return Math.max(0, diff);
}

/** Due instant: sent-at + N×24h, aligned with `classifyBillingBucket`. */
export function invoiceDueMsFromSentAt(
  sentAtMs: number,
  paymentTermsDays: number,
): number {
  return sentAtMs + paymentTermsDays * 24 * 60 * 60 * 1000;
}

/**
 * Due instant from stored invoice-sent ISO string and agreed terms, or null if
 * sent time is missing or invalid.
 */
export function invoiceDueMs(
  invoiceSentAt: string | null | undefined,
  paymentTermsDays: number | null,
): number | null {
  if (paymentTermsDays == null) return null;
  const raw = String(invoiceSentAt ?? "").trim();
  if (!raw) return null;
  const sentAtMs = Date.parse(raw);
  if (!Number.isFinite(sentAtMs)) return null;
  return invoiceDueMsFromSentAt(sentAtMs, paymentTermsDays);
}

/**
 * Calendar days from today (local) to the due date (local calendar day of the
 * due instant). Negative when overdue.
 */
export function calendarDaysToInvoiceDue(dueMs: number): number {
  const due = new Date(dueMs);
  const today = new Date();
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const todayDay = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  return Math.round(
    (dueDay.getTime() - todayDay.getTime()) / (24 * 60 * 60 * 1000),
  );
}

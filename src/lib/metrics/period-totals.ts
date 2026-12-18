import { balanceDue } from "@/lib/payment-balance";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  inOutstandingBucket,
  isPastDueJob,
  isActiveWorkStatus,
  inOverdueBucket,
  inTodoBucket,
  jobAmount,
  sumJobAmounts,
  type JobPayFields,
} from "@/lib/jobs-payment-buckets";

const TZ = "Europe/London";
export const TAX_RESERVE_RATE = 0.2;

type ComputedMetrics = {
  // Cash flow (cash basis)
  incomeReceived: number;
  outgoings: number;
  wagesPaid: number;
  netProfit: number;

  // Accrual view (for tax)
  invoicedAccrued: number;
  taxReserve: number; // 20% of invoicedAccrued
  spendableThisMonth: number; // netProfit - taxReserve, floor 0
  vatLiabilityEstimate: number;

  // Work queue
  jobsToday: number;
  jobsTodayValue: number;
  jobsThisWeek: number;
  jobsThisWeekValue: number;
  upcomingJobs: number;
  upcomingJobsValue: number;
  overdueCount: number;
  overdueValue: number;
  readyToInvoice: number;
  readyToInvoiceValue: number;
  awaitingPayment: number;
  awaitingPaymentValue: number;
  pendingQuotes: number;
  pendingQuotesValue: number;
  quotesAwaitingResponse: number;
  quotesAwaitingResponseValue: number;
  leadQuotes: number;
  leadQuotesValue: number;
  quotesSentThisMonth: number;
  quotesSentThisMonthValue: number;
  quotesWonThisMonth: number;
  quotesWonThisMonthValue: number;
  quoteConversionRate: number;
  invoicedThisMonthCount: number;
  invoicedThisMonthValue: number;
  paidThisMonthCount: number;
  paidThisMonthValue: number;

  // Scheduling: past due (date_onsite < today, status not completed/cancelled)
  // Always relative to `now`, independent of the month param.
  pastDueJobs: number;
  pastDueJobsValue: number;

  // Contact log breakdown of overdue
  overdueNeedsFirstContact: { count: number; value: number };
  overduePromisedThisWeek: { count: number; value: number };
  overdueAwaitingReply: { count: number; value: number };
  overdueEscalated: { count: number; value: number };
};

export type PeriodMetrics = ComputedMetrics & {
  currencyCode: string | null;
  defaultPaymentTermsDays: number | null;
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Convert a Europe/London local datetime to a UTC Date.
 * Handles both GMT (UTC+0) and BST (UTC+1) correctly.
 */
export function londonLocalToUtc(
  year: number,
  month: number,
  day: number,
  h = 0,
  m = 0,
  s = 0,
): Date {
  const iso = `${year}-${pad2(month)}-${pad2(day)}T${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  const naiveMs = new Date(iso + "Z").getTime();
  // Format that naive-UTC instant as London local time, then compute the offset
  const londonRepr = new Intl.DateTimeFormat("sv", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
    .format(new Date(naiveMs))
    .replace(" ", "T");
  const offset = naiveMs - new Date(londonRepr + "Z").getTime();
  return new Date(naiveMs + offset);
}

export function londonPartsOf(d: Date): {
  year: number;
  month: number;
  day: number;
  dow: number;
} {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      weekday: "short",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const dowMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    dow: dowMap[parts.weekday ?? ""] ?? 0,
  };
}

export function londonMonthBounds(
  year: number,
  month: number,
): { start: Date; end: Date } {
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: londonLocalToUtc(year, month, 1, 0, 0, 0),
    end: londonLocalToUtc(year, month, lastDay, 23, 59, 59),
  };
}

/** Returns YYYY-MM-DD keys for Monday and Sunday of the week containing `now` (London TZ). */
export function londonWeekDateKeys(now: Date): {
  weekStartKey: string;
  weekEndKey: string;
} {
  const { year, month, day, dow } = londonPartsOf(now);
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  // Use Date.UTC with potentially out-of-range day values — JS normalises correctly
  const monDate = new Date(Date.UTC(year, month - 1, day + diffToMon));
  const sunDate = new Date(Date.UTC(year, month - 1, day + diffToMon + 6));
  const toKey = (d: Date) =>
    `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  return { weekStartKey: toKey(monDate), weekEndKey: toKey(sunDate) };
}

// ── internal helpers ─────────────────────────────────────────────────────────

type JobRow = JobPayFields & {
  id: string;
  date_onsite?: string | null;
  vat_amount?: number | null;
};

type QuoteRow = {
  id: string;
  price?: number | null;
  status?: string | null;
  quote_date?: string | null;
  created_at?: string | null;
};

type FollowupRow = {
  job_id: string;
  status: string | null;
  next_action_date: string | null;
};

function tsInRange(iso: string | null | undefined, start: Date, end: Date): boolean {
  const raw = String(iso ?? "").trim();
  if (!raw) return false;
  const t = new Date(raw).getTime();
  if (!Number.isFinite(t)) return false;
  return t >= start.getTime() && t <= end.getTime();
}

function dateKeyInRange(
  v: string | null | undefined,
  startKey: string,
  endKey: string,
): boolean {
  const raw = String(v ?? "").split("T")[0] ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  return raw >= startKey && raw <= endKey;
}

function dateKeyForQuote(q: QuoteRow): string | null {
  const raw = String(q.quote_date ?? q.created_at ?? "").split("T")[0] ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

function quoteStatus(q: QuoteRow): string {
  return (q.status ?? "").trim().toLowerCase();
}

// ── pure computation (exported so tests can drive it directly) ───────────────

export type ComputeInput = {
  payments?: PaymentRow[];
  jobs: JobRow[];
  receiptsTotal: number;
  wagesPaid: number;
  receiptsVatTotal: number;
  quotesRows: QuoteRow[];
  followups: FollowupRow[];
  year: number;
  month: number;
  now: Date;
  tenantDefaultTermsDays?: number | null;
};

export type PaymentRow = { job_id: string; amount_minor: number; paid_at: string };

// A quote that was accepted, declined or booked was sent first.
const SENT_QUOTE_STATUSES: ReadonlySet<string> = new Set(["sent", "accepted", "declined", "booked"]);

export function computePeriodMetrics({
  jobs,
  receiptsTotal,
  wagesPaid,
  receiptsVatTotal,
  quotesRows,
  followups,
  year,
  month,
  now,
  tenantDefaultTermsDays = null,
  payments = [],
}: ComputeInput): ComputedMetrics {
  const { start: monthStart, end: monthEnd } = londonMonthBounds(year, month);
  const { weekStartKey, weekEndKey } = londonWeekDateKeys(now);

  const { year: todayYear, month: todayMonth, day: todayDay } = londonPartsOf(now);
  const todayKey = `${todayYear}-${pad2(todayMonth)}-${pad2(todayDay)}`;

  const workQueue = jobs.filter((j) => isActiveWorkStatus(j.status as string | null));

  const pastDueItems = jobs.filter((j) => isPastDueJob(j, todayKey));

  // Undated jobs are excluded from time-based buckets
  const weekJobs = workQueue.filter((j) =>
    dateKeyInRange(j.date_onsite, weekStartKey, weekEndKey),
  );
  const futureJobs = workQueue.filter((j) => {
    const raw = String(j.date_onsite ?? "").split("T")[0] ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
    return raw > weekEndKey;
  });

  const todayJobs = workQueue.filter((j) => dateKeyInRange(j.date_onsite, todayKey, todayKey));

  const todoJobs = jobs.filter((j) => inTodoBucket(j, tenantDefaultTermsDays));
  const outstandingJobs = jobs.filter((j) => inOutstandingBucket(j, tenantDefaultTermsDays));
  const overdueJobs = jobs.filter((j) => inOverdueBucket(j, tenantDefaultTermsDays));

  const invoicedThisMonth = jobs.filter((j) =>
    tsInRange(j.invoice_sent_at, monthStart, monthEnd),
  );
  const paidThisMonth = jobs.filter((j) =>
    tsInRange(j.invoice_paid_at, monthStart, monthEnd),
  );

  // Jobs with recorded payments count each payment in the month it arrived;
  // the rest count the whole invoice when marked paid.
  const jobsWithPayments = new Set(payments.map((p) => p.job_id));
  const incomeReceived =
    sumJobAmounts(paidThisMonth.filter((j) => !jobsWithPayments.has(j.id))) +
    payments
      .filter((p) => tsInRange(p.paid_at, monthStart, monthEnd))
      .reduce((s, p) => s + Number(p.amount_minor) / 100, 0);
  // What is still owed on an invoice, after any part payments.
  const owed = (j: JobRow) =>
    balanceDue(jobAmount(j), payments.filter((p) => p.job_id === j.id).map((p) => Number(p.amount_minor) / 100));
  const sumOwed = (rows: JobRow[]) => rows.reduce((s, j) => s + owed(j), 0);
  const invoicedAccrued = sumJobAmounts(invoicedThisMonth);
  const netProfit = incomeReceived - receiptsTotal - wagesPaid;
  const taxReserve = invoicedAccrued > 0 ? invoicedAccrued * TAX_RESERVE_RATE : 0;
  const vatOnInvoicesThisMonth = invoicedThisMonth.reduce(
    (s, j) => s + Number(j.vat_amount ?? 0),
    0,
  );
  const vatLiabilityEstimate = vatOnInvoicesThisMonth - receiptsVatTotal;
  // VAT owed is not spendable, and a shortfall is shown rather than hidden.
  const spendableThisMonth = netProfit - taxReserve - Math.max(0, vatLiabilityEstimate);

  const quotesAwaitingResponseRows = quotesRows.filter((q) => {
    const status = quoteStatus(q);
    return status === "pending" || status === "sent";
  });
  const openQuoteRows = quotesRows.filter((q) => {
    const status = quoteStatus(q);
    return status === "draft" || status === "pending" || status === "quoted" || status === "sent";
  });
  const monthStartKey = `${year}-${pad2(month)}-01`;
  const monthEndKey = new Date(year, month, 0).toISOString().slice(0, 10);
  const sentQuotesThisMonthRows = quotesRows.filter((q) => {
    const quoteDay = dateKeyForQuote(q);
    return !!quoteDay && quoteDay >= monthStartKey && quoteDay <= monthEndKey && SENT_QUOTE_STATUSES.has(quoteStatus(q));
  });
  const wonQuotesThisMonthRows = quotesRows.filter((q) => {
    const quoteDay = dateKeyForQuote(q);
    const status = quoteStatus(q);
    return !!quoteDay && quoteDay >= monthStartKey && quoteDay <= monthEndKey && (status === "accepted" || status === "booked");
  });

  const leadQuotesRows = quotesRows.filter((q) => {
    const status = quoteStatus(q);
    return status === "draft" || status === "pending";
  });
  const leadQuotes = leadQuotesRows.length;
  const leadQuotesValue = leadQuotesRows.reduce((s, r) => s + Number(r.price ?? 0), 0);

  const pendingQuotes = openQuoteRows.length;
  const pendingQuotesValue = openQuoteRows.reduce(
    (s, r) => s + Number(r.price ?? 0),
    0,
  );
  const quotesAwaitingResponse = quotesAwaitingResponseRows.length;
  const quotesAwaitingResponseValue = quotesAwaitingResponseRows.reduce(
    (s, r) => s + Number(r.price ?? 0),
    0,
  );
  const quotesSentThisMonth = sentQuotesThisMonthRows.length;
  const quotesSentThisMonthValue = sentQuotesThisMonthRows.reduce(
    (s, r) => s + Number(r.price ?? 0),
    0,
  );
  const quotesWonThisMonth = wonQuotesThisMonthRows.length;
  const quotesWonThisMonthValue = wonQuotesThisMonthRows.reduce(
    (s, r) => s + Number(r.price ?? 0),
    0,
  );
  const quoteConversionRate = quotesSentThisMonth > 0 ? (quotesWonThisMonth / quotesSentThisMonth) * 100 : 0;

  // Overdue sub-buckets
  const followupMap = new Map<string, FollowupRow>();
  for (const f of followups) followupMap.set(f.job_id, f);

  const overdueNeedsFirstContact = { count: 0, value: 0 };
  const overduePromisedThisWeek = { count: 0, value: 0 };
  const overdueAwaitingReply = { count: 0, value: 0 };
  const overdueEscalated = { count: 0, value: 0 };

  for (const j of overdueJobs) {
    const f = followupMap.get(j.id) ?? null;
    const amt = owed(j);

    if (!f) {
      overdueNeedsFirstContact.count++;
      overdueNeedsFirstContact.value += amt;
      continue;
    }

    const status = f.status ?? "chased";
    if (
      status === "promised_payment" &&
      f.next_action_date &&
      f.next_action_date >= weekStartKey &&
      f.next_action_date <= weekEndKey
    ) {
      overduePromisedThisWeek.count++;
      overduePromisedThisWeek.value += amt;
    } else if (status === "awaiting_reply") {
      overdueAwaitingReply.count++;
      overdueAwaitingReply.value += amt;
    } else if (status === "escalated") {
      overdueEscalated.count++;
      overdueEscalated.value += amt;
    }
    // "chased" / promised with out-of-range date → counted in total but not in sub-buckets
  }

  return {
    incomeReceived,
    outgoings: receiptsTotal,
    wagesPaid,
    netProfit,
    invoicedAccrued,
    taxReserve,
    spendableThisMonth,
    vatLiabilityEstimate,
    jobsToday: todayJobs.length,
    jobsTodayValue: sumJobAmounts(todayJobs),
    pastDueJobs: pastDueItems.length,
    pastDueJobsValue: sumJobAmounts(pastDueItems),
    jobsThisWeek: weekJobs.length,
    jobsThisWeekValue: sumJobAmounts(weekJobs),
    upcomingJobs: futureJobs.length,
    upcomingJobsValue: sumJobAmounts(futureJobs),
    overdueCount: overdueJobs.length,
    overdueValue: sumOwed(overdueJobs),
    readyToInvoice: todoJobs.length,
    readyToInvoiceValue: sumJobAmounts(todoJobs),
    awaitingPayment: outstandingJobs.length,
    awaitingPaymentValue: sumOwed(outstandingJobs),
    pendingQuotes,
    pendingQuotesValue,
    quotesAwaitingResponse,
    quotesAwaitingResponseValue,
    leadQuotes,
    leadQuotesValue,
    quotesSentThisMonth,
    quotesSentThisMonthValue,
    quotesWonThisMonth,
    quotesWonThisMonthValue,
    quoteConversionRate,
    invoicedThisMonthCount: invoicedThisMonth.length,
    invoicedThisMonthValue: invoicedAccrued,
    paidThisMonthCount: paidThisMonth.length,
    paidThisMonthValue: incomeReceived,
    overdueNeedsFirstContact,
    overduePromisedThisWeek,
    overdueAwaitingReply,
    overdueEscalated,
  };
}

// ── async fetcher ─────────────────────────────────────────────────────────────

const JOB_SELECT =
  "id,status,payment_status,payment_terms_days,subtotal,total_inc_vat,vat_amount,invoice_sent_at,invoice_paid_at,date_onsite,deleted_at";

export async function getPeriodMetrics(
  supabase: SupabaseClient,
  tenantId: string,
  { year, month }: { year: number; month: number },
  now = new Date(),
): Promise<PeriodMetrics> {
  const { start: monthStart, end: monthEnd } = londonMonthBounds(year, month);
  const monthStartDate = `${year}-${pad2(month)}-01`;
  const monthEndDate = new Date(year, month, 0).toISOString().slice(0, 10);

  const [jobsRes, receiptsRes, receiptsVatRes, quotesRes, wagesRes, followupsRes, tenantRes] = await Promise.all([
    fetchAllRows((from, to) =>
      supabase
        .from("jobs")
        .select(JOB_SELECT)
        .eq("tenant_id", tenantId)
        .is("deleted_at", null)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("receipts")
      .select("amount_total, payment_status")
      .eq("tenant_id", tenantId)
      .is("parent_receipt_id", null)
      .eq("payment_status", "paid")
      .gte("invoice_date", monthStartDate)
      .lte("invoice_date", monthEndDate),
    supabase
      .from("receipts")
      .select("amount_tax, invoice_date")
      .eq("tenant_id", tenantId)
      .is("parent_receipt_id", null)
      .gte("invoice_date", monthStartDate)
      .lte("invoice_date", monthEndDate),
    supabase
      .from("quotes")
      .select("id, price, status, quote_date, created_at")
      .eq("tenant_id", tenantId)
      .is("deleted_at", null)
      .in("status", ["draft", "sent", "pending", "quoted", "accepted", "declined", "booked"]),
    supabase
      .from("wages")
      .select("total_wage")
      .eq("tenant_id", tenantId)
      .eq("approval_status", "approved")
      .gte("period_date", monthStartDate)
      .lte("period_date", monthEndDate),
    supabase
      .from("job_latest_followup")
      .select("job_id, status, next_action_date")
      .eq("tenant_id", tenantId),
    supabase.from("tenants").select("currency, default_payment_terms_days").eq("id", tenantId).maybeSingle(),
  ]);

  const paymentsRes = await fetchAllRows((from, to) =>
    supabase.from("job_payments").select("job_id, amount_minor, paid_at")
      .eq("tenant_id", tenantId).order("id").range(from, to),
  );
  const payments = (paymentsRes.data ?? []) as PaymentRow[];
  const jobs = (jobsRes.data ?? []) as JobRow[];
  const receiptsTotal = (receiptsRes.data ?? []).reduce(
    (s, r) => s + Number((r as { amount_total?: number | null }).amount_total ?? 0),
    0,
  );
  const receiptsVatTotal = (receiptsVatRes.data ?? []).reduce(
    (s, r) => s + Number((r as { amount_tax?: number | null }).amount_tax ?? 0),
    0,
  );
  const wagesPaid = (wagesRes.data ?? []).reduce(
    (s, r) => s + Number((r as { total_wage?: number | null }).total_wage ?? 0),
    0,
  );
  const quotesRows = (quotesRes.data ?? []) as QuoteRow[];
  const followups = (followupsRes.data ?? []) as FollowupRow[];
  const currencyCode = (tenantRes.data?.currency as string | null) ?? null;

  const rawTerms = (tenantRes.data as { default_payment_terms_days?: number | null } | null)
    ?.default_payment_terms_days;
  const defaultPaymentTermsDays =
    rawTerms == null || Number.isNaN(Number(rawTerms)) ? null : Number(rawTerms);

  return {
    currencyCode,
    defaultPaymentTermsDays,
    ...computePeriodMetrics({ jobs, receiptsTotal, receiptsVatTotal, wagesPaid, quotesRows, followups, year, month, now, tenantDefaultTermsDays: defaultPaymentTermsDays, payments }),
  };
}

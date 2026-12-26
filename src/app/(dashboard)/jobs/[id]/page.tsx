import { RecordPayment } from "./record-payment";
import { balanceDue } from "@/lib/payment-balance";
import { fetchJobMargins } from "@/lib/job-margins-fetch";
import { createClient } from "@/lib/supabase/server";
import { formatTimeOnsite } from "@/lib/time-onsite";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getJob, getJobInvoiceVersions } from "@/actions/jobs";
import { getJobStockMovements } from "@/actions/stock";
import { getAssignableEngineers } from "@/actions/team";
import { getCurrentTenantLabourLabel } from "@/actions/settings";
import { getDashboardUserRole } from "@/lib/dashboard-role";
import { formatCurrency } from "@/lib/format-currency";
import { getPaymentTermsOptions, getTenantCurrencyCode, getTenantDefaultPaymentTermsDays } from "@/lib/tenant-currency";
import {
  formatJobRefFormal,
  jobInvoiceEmailSubject,
} from "@/lib/job-number";
import { b2DownloadPathFromStoredValue } from "@/lib/b2-links";
import { JobDetailActions } from "./job-detail-actions";
import { ClientNameEditor } from "./client-name-editor";
import { InvoicePreviewPanel } from "./invoice-preview-panel";
import { JobDetailsEditor } from "./job-details-editor";
import { PayLinkCopy } from "./pay-link-copy";
import { getJobPaymentInfo } from "@/actions/payments";
import { formatMinor } from "@/lib/payments";

const CURRENCY_TO_LOCALE: Record<string, string> = {
  GBP: "en-GB",
  EUR: "en-IE",
  USD: "en-US",
  CAD: "en-CA",
  AUD: "en-AU",
  NZD: "en-NZ",
};

function localeFromCurrency(currencyCode: string): string {
  const code = String(currencyCode || "").trim().toUpperCase();
  return CURRENCY_TO_LOCALE[code] ?? "en-GB";
}

function formatDateOnly(value: unknown, locale: string): string {
  if (!value) return "—";
  const dt = new Date(String(value));
  if (Number.isNaN(dt.getTime())) return String(value);
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
}

function formatDateTime(value: unknown, locale: string): string {
  if (!value) return "—";
  const dt = new Date(String(value));
  if (Number.isNaN(dt.getTime())) return String(value);
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { data, error } = await getJob(id);
  if (error || !data) return { title: "Job" };
  const j = data.job as { title?: string | null; job_number?: number | null };
  const ref = formatJobRefFormal(j.job_number) || "Job";
  const titleBit = (j.title ?? "Job").slice(0, 80);
  return { title: `${ref} · ${titleBit}` };
}

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [
    { data, error },
    engineerRes,
    invoiceVersionsRes,
    labourLabel,
    jobMovementsRes,
  ] = await Promise.all([
    getJob(id),
    getAssignableEngineers(),
    getJobInvoiceVersions(id),
    getCurrentTenantLabourLabel(),
    getJobStockMovements(id),
  ]);
  const invoiceVersions = invoiceVersionsRes.data ?? [];
  const currentInvoiceVersion = invoiceVersions.find((v) => v.is_current) ?? null;
  const stockMovements = jobMovementsRes.data ?? [];

  if (error || !data) {
    notFound();
  }

  const currencyCode = await getTenantCurrencyCode();
  const [paymentTermsOptions, defaultPaymentTermsDays] = await Promise.all([
    getPaymentTermsOptions(),
    getTenantDefaultPaymentTermsDays(),
  ]);
  // Owner/office can complete a job without a client signature; engineers
  // still must wait for one.
  const userRole = await getDashboardUserRole();
  const canCompleteWithoutSignature = userRole === "owner" || userRole === "office";
  const { job, materials, completion, images, receipts } = data;

  const moneyJob = job as {
    id: string; tenant_id: string;
    subtotal?: number | null; total_inc_vat?: number | null;
  };
  const supabaseForMoney = await createClient();
  const { data: paymentRows } = await supabaseForMoney
    .from("job_payments")
    .select("amount_minor")
    .eq("job_id", moneyJob.id);
  const balance = balanceDue(
    moneyJob.total_inc_vat ?? moneyJob.subtotal,
    (paymentRows ?? []).map((p) => Number(p.amount_minor) / 100),
  );
  const margin = canCompleteWithoutSignature
    ? await fetchJobMargins(supabaseForMoney, moneyJob.tenant_id, [moneyJob])
        .then((m) => m.get(moneyJob.id))
        .catch(() => undefined)
    : undefined;
  const j = job as Record<string, unknown> & {
    id: string;
    client_id?: string | null;
    job_number?: number | null;
    legacy_ref?: string | null;
    parent_job_id?: string | null;
    parent_job_number?: number | null;
    custom_po_number?: string | null;
    title?: string | null;
    status?: string | null;
    payment_status?: string | null;
    signature_required?: boolean | null;
    description?: string | null;
    site_address1?: string | null;
    site_address2?: string | null;
    site_town?: string | null;
    site_postcode?: string | null;
    labour_charge?: number | null;
    vat_rate?: number | null;
    total_materials?: number | null;
    subtotal?: number | null;
    vat_amount?: number | null;
    total_inc_vat?: number | null;
    payment_terms_days?: number | null;
    invoice_sent_to_email?: string | null;
    invoice_scheduled_for?: string | null;
    invoice_schedule_status?: string | null;
    invoice_schedule_error?: string | null;
    invoice_scheduled_recipients?: string | null;
    custom_invoice_number?: string | null;
    client_order_number?: string | null;
    date_onsite?: string | null;
    time_onsite?: string | null;
    sent_to_engineer_at?: string | null;
    received_from_engineer_at?: string | null;
    approved_at?: string | null;
    invoice_sent_at?: string | null;
    invoice_paid_at?: string | null;
    jobsheet_url?: string | null;
    signature_url?: string | null;
    signed_at?: string | null;
    engineer?: { name?: string | null; email?: string | null } | null;
    clients?: Record<string, unknown> | null;
  };

  const jobNo = j.job_number ?? null;
  const legacy = String(j.legacy_ref ?? "").trim();
  const titleStr = String(j.title ?? "Job");
  const paymentInfo = await getJobPaymentInfo(j.id);
  const jobRef = formatJobRefFormal(jobNo) || "—";
  const plainJobNo = jobNo == null ? "—" : String(jobNo);
  const clientName =
    j.clients && typeof j.clients === "object" && "company_name" in j.clients
      ? String((j.clients as { company_name?: string }).company_name ?? "—")
      : "—";
  const initialInvoiceRecipients = (() => {
    const fromJob = String(j.invoice_sent_to_email ?? "").trim();
    if (fromJob) return fromJob;
    const fromClient =
      j.clients &&
      typeof j.clients === "object" &&
      "contact_email" in j.clients
        ? String((j.clients as { contact_email?: string | null }).contact_email ?? "").trim()
        : "";
    return fromClient;
  })();
  const engineers =
    engineerRes.error || !engineerRes.data
      ? []
      : engineerRes.data;
  const billingAddress =
    [j.clients?.address1, j.clients?.address2, j.clients?.town, j.clients?.postcode]
      .filter(Boolean)
      .join(", ") || "—";
  const siteAddress =
    [j.site_address1, j.site_address2, j.site_town, j.site_postcode]
      .filter(Boolean)
      .join(", ") || "—";
  const addressInitial = {
    billing_address1: String(j.clients?.address1 ?? ""),
    billing_address2: String(j.clients?.address2 ?? ""),
    billing_town: String(j.clients?.town ?? ""),
    billing_postcode: String(j.clients?.postcode ?? ""),
    site_address1: String(j.site_address1 ?? j.clients?.site_address1 ?? j.clients?.address1 ?? ""),
    site_address2: String(j.site_address2 ?? j.clients?.site_address2 ?? j.clients?.address2 ?? ""),
    site_town: String(j.site_town ?? j.clients?.site_town ?? j.clients?.town ?? ""),
    site_postcode: String(j.site_postcode ?? j.clients?.site_postcode ?? j.clients?.postcode ?? ""),
  };

  const money = (n: unknown) =>
    typeof n === "number" && Number.isFinite(n)
      ? formatCurrency(n, currencyCode)
      : "—";
  const locale = localeFromCurrency(currencyCode);
  const signatureUrl =
    b2DownloadPathFromStoredValue(j.signature_url) ??
    b2DownloadPathFromStoredValue(
      (completion as { client_signature_url?: string | null } | null)?.client_signature_url ?? null,
    );

  return (
    <div>
      <Link
        href="/jobs"
        className="text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        ← Back to jobs
      </Link>
      <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="font-mono text-sm font-medium text-slate-600">
            {legacy ? (
              <span
                className="inline-flex rounded bg-amber-100 px-2 py-0.5 text-amber-800"
                title="Legacy Job Number"
              >
                Legacy {legacy}
              </span>
            ) : null}
          </p>
          <p className="mt-2 font-mono text-sm font-medium text-slate-700">
            {jobRef}
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">
            {titleStr}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Status: {String(j.status ?? "—")} · Payment:{" "}
            {String(j.payment_status ?? "—")}
          </p>
        </div>
        <JobDetailActions
          jobId={j.id}
          jobNumber={jobNo}
          jobTitle={titleStr}
          currentJobSheetUrl={b2DownloadPathFromStoredValue(j.jobsheet_url)}
          assignedEngineerMembershipId={
            typeof j.assigned_engineer_membership_id === "string"
              ? j.assigned_engineer_membership_id
              : null
          }
          sentToEngineerAt={j.sent_to_engineer_at ?? null}
          receivedFromEngineerAt={
            typeof j.received_from_engineer_at === "string"
              ? j.received_from_engineer_at
              : null
          }
          signedAt={typeof j.signed_at === "string" ? j.signed_at : null}
          approvedAt={j.approved_at ?? null}
          invoiceSentAt={j.invoice_sent_at ?? null}
          signatureRequired={j.signature_required ?? true}
          canCompleteWithoutSignature={canCompleteWithoutSignature}
          invoiceVersionCount={invoiceVersions.length}
          initialInvoiceRecipients={initialInvoiceRecipients}
          scheduledFor={j.invoice_scheduled_for ?? null}
          scheduleStatus={j.invoice_schedule_status ?? null}
          scheduleError={j.invoice_schedule_error ?? null}
          isPaid={String(j.payment_status ?? "").toLowerCase() === "paid"}
          engineers={engineers}
        />
      </div>

      {canCompleteWithoutSignature && j.invoice_sent_at && !j.invoice_paid_at && balance > 0 ? (
        <RecordPayment jobId={j.id} balance={balance} />
      ) : null}
      {margin ? (
        <section className="mt-4 rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <h2 className="font-semibold text-slate-900">Margin (before VAT)</h2>
          <p className="mt-1 text-slate-700">
            Charged {formatCurrency(Number(j.subtotal ?? 0), currencyCode)} · Materials{" "}
            {formatCurrency(margin.materials, currencyCode)} · Labour {formatCurrency(margin.labour, currencyCode)} ·
            Stock {formatCurrency(margin.stock, currencyCode)} ·{" "}
            <strong>
              Margin {formatCurrency(margin.margin, currencyCode)}
              {margin.percent != null ? ` (${margin.percent.toFixed(0)}%)` : ""}
            </strong>
          </p>
          {margin.missing > 0 ? (
            <p className="mt-1 text-xs text-amber-700">
              {margin.missing} cost{margin.missing === 1 ? "" : "s"} left out: no hourly rate or stock unit cost set.
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">Job</h2>
            <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Job number</dt>
                <dd className="font-mono text-slate-900">{plainJobNo}</dd>
              </div>
              {j.parent_job_id ? (
                <div>
                  <dt className="text-slate-500">Duplicated from</dt>
                  <dd className="text-slate-900">
                    {j.parent_job_number != null ? (
                      <Link
                        href={`/jobs/${j.parent_job_id}`}
                        className="font-mono text-slate-700 underline hover:text-slate-900"
                      >
                        {formatJobRefFormal(j.parent_job_number)}
                      </Link>
                    ) : (
                      <Link
                        href={`/jobs/${j.parent_job_id}`}
                        className="underline hover:text-slate-900"
                      >
                        Original job
                      </Link>
                    )}
                  </dd>
                </div>
              ) : null}
              {legacy ? (
                <div>
                  <dt className="text-slate-500">Legacy ref</dt>
                  <dd
                    className="font-mono text-amber-700"
                    title="Legacy Job Number"
                  >
                    {legacy}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt className="text-slate-500">Status</dt>
                <dd className="text-slate-900">{String(j.status ?? "—")}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Payment status</dt>
                <dd className="text-slate-900">
                  {String(j.payment_status ?? "—")}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Date onsite</dt>
                <dd className="text-slate-900">
                  {formatDateOnly(j.date_onsite, locale)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Time onsite</dt>
                <dd className="text-slate-900">
                  {formatTimeOnsite(j.time_onsite) || "—"}
                </dd>
              </div>
              {paymentInfo.payUrl || paymentInfo.payments.length > 0 ? (
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Online payment</dt>
                  <dd className="mt-1 space-y-2 text-slate-900">
                    {paymentInfo.payUrl ? <PayLinkCopy url={paymentInfo.payUrl} /> : null}
                    {paymentInfo.payments.map((p) => (
                      <div key={p.id} className="text-xs text-emerald-700">
                        Paid {formatMinor(p.amount_minor, p.currency)} online on{" "}
                        {new Date(p.paid_at).toLocaleString("en-GB", { timeZone: "Europe/London" })}
                      </div>
                    ))}
                  </dd>
                </div>
              ) : null}
            </dl>
            <p className="mt-3 text-sm text-slate-700 whitespace-pre-wrap">
              {String(j.description ?? "")}
            </p>
            <div className="mt-3">
              <Link
                href={`/jobs/${j.id}/edit`}
                className="mb-2 inline-block text-xs font-medium text-slate-600 underline hover:text-slate-900"
              >
                All job settings (status, site address, signature, PO…)
              </Link>
              <JobDetailsEditor
                jobId={j.id}
                initial={{
                  title: titleStr,
                  description: String(j.description ?? ""),
                  date_onsite:
                    typeof j.date_onsite === "string" ? j.date_onsite : "",
                  time_onsite: formatTimeOnsite(j.time_onsite),
                }}
              />
            </div>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">
              Client & Site
            </h2>
            <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Client</dt>
                <dd className="text-slate-900">
                  <ClientNameEditor clientId={j.client_id ?? null} clientName={clientName} />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Client phone</dt>
                <dd className="text-slate-900">
                  {String(j.clients?.contact_number ?? "").trim() || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Engineer</dt>
                <dd className="text-slate-900">
                  {j.engineer?.name ?? "—"}{" "}
                  {j.engineer?.email ? (
                    <span className="text-slate-500">({j.engineer.email})</span>
                  ) : null}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-slate-500">Billing address</dt>
                <dd className="text-slate-900">{billingAddress}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-slate-500">Site</dt>
                <dd className="text-slate-900">{siteAddress}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">Financial</h2>
            <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">PO number</dt>
                <dd className="text-slate-900">
                  {j.custom_po_number?.trim()
                    ? String(j.custom_po_number)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Client order number</dt>
                <dd className="text-slate-900">
                  {j.client_order_number?.trim()
                    ? String(j.client_order_number)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{labourLabel} charge</dt>
                <dd className="text-slate-900">{money(j.labour_charge)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Total materials</dt>
                <dd className="text-slate-900">{money(j.total_materials)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Subtotal</dt>
                <dd className="text-slate-900">{money(j.subtotal)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">VAT amount</dt>
                <dd className="text-slate-900">{money(j.vat_amount)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Total inc VAT</dt>
                <dd className="text-slate-900">{money(j.total_inc_vat)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Payment terms (days)</dt>
                <dd className="text-slate-900">
                  {String(j.payment_terms_days ?? "—")}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">
              Invoice & Workflow
            </h2>
            <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Custom invoice number</dt>
                <dd className="text-slate-900">
                  {j.custom_invoice_number?.trim()
                    ? String(j.custom_invoice_number)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Invoice sent to</dt>
                <dd className="text-slate-900">
                  {j.invoice_sent_to_email?.trim()
                    ? String(j.invoice_sent_to_email)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Invoice sent at</dt>
                <dd className="text-slate-900">
                  {formatDateTime(j.invoice_sent_at, locale)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Invoice paid at</dt>
                <dd className="text-slate-900">
                  {formatDateTime(j.invoice_paid_at, locale)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Sent to engineer</dt>
                <dd className="text-slate-900">
                  {formatDateTime(j.sent_to_engineer_at, locale)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Received from engineer</dt>
                <dd className="text-slate-900">
                  {formatDateTime(j.received_from_engineer_at, locale)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Approved at</dt>
                <dd className="text-slate-900">
                  {formatDateTime(j.approved_at, locale)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-slate-500">Suggested email subject</dt>
                <dd className="text-slate-900">
                  {jobInvoiceEmailSubject({
                    jobNumber: jobNo,
                    title: titleStr,
                  })}
                </dd>
              </div>
            </dl>
          </section>
        </div>

        <InvoicePreviewPanel
          jobId={j.id}
          labourLabel={labourLabel}
          paymentTermsOptions={paymentTermsOptions}
          defaultPaymentTermsDays={defaultPaymentTermsDays}
          currentInvoiceUrl={b2DownloadPathFromStoredValue(currentInvoiceVersion?.public_url)}
          currentJobSheetUrl={b2DownloadPathFromStoredValue(j.jobsheet_url)}
          invoiceVersions={invoiceVersions}
          clientId={j.client_id ?? null}
          clientName={clientName}
          addressInitial={addressInitial}
          initial={{
            custom_invoice_number: j.custom_invoice_number ?? null,
            custom_po_number: j.custom_po_number ?? null,
            client_order_number: j.client_order_number ?? null,
            payment_terms_days:
              typeof j.payment_terms_days === "number"
                ? j.payment_terms_days
                : null,
            labour_charge:
              typeof j.labour_charge === "number" ? j.labour_charge : null,
            vat_rate:
              typeof j.vat_rate === "number" ? j.vat_rate : null,
            materials: materials.map(
              (m: {
                description?: string | null;
                quantity?: number | null;
                unit_price?: number | null;
              }) => ({
                description: String(m.description ?? ""),
                quantity:
                  typeof m.quantity === "number" && Number.isFinite(m.quantity)
                    ? m.quantity
                    : 1,
                unit_price:
                  typeof m.unit_price === "number" &&
                  Number.isFinite(m.unit_price)
                    ? m.unit_price
                    : 0,
              }),
            ),
          }}
          jobSheetInitial={{
            work_carried_out: String(
              (completion as { work_carried_out?: string | null } | null)
                ?.work_carried_out ?? "",
            ),
            parts_used: String(
              (completion as { parts_used?: string | null } | null)?.parts_used ??
                "",
            ),
            recommendations: String(
              (completion as { recommendations?: string | null } | null)
                ?.recommendations ?? "",
            ),
          }}
        />
      </div>

      <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">Materials</h2>
        {materials.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No line items yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {materials.map(
              (m: {
                id: string;
                description?: string | null;
                quantity?: number | null;
                total_price?: number | null;
              }) => (
                <li key={m.id} className="py-2 flex justify-between gap-4">
                  <span>{m.description ?? "Item"}</span>
                  <span className="tabular-nums text-slate-600">
                    {m.quantity ?? 0} ×{" "}
                    {typeof m.total_price === "number" &&
                    Number.isFinite(m.total_price)
                      ? formatCurrency(m.total_price, currencyCode)
                      : "—"}
                  </span>
                </li>
              ),
            )}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">Stock booked for this job</h2>
        {stockMovements.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            No stock movements linked to this job yet.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {stockMovements.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-4 py-2">
                <div>
                  <span
                    className={
                      m.direction === "in"
                        ? "font-medium text-emerald-700"
                        : "font-medium text-slate-900"
                    }
                  >
                    {m.direction === "in" ? "Booked in" : "Booked out"}
                  </span>
                  <span className="ml-2 tabular-nums text-slate-700">
                    {m.quantity}
                  </span>
                  <span className="ml-2 text-slate-700">
                    {m.stock_item?.name ?? "Stock item"}
                    {m.vehicle_id ? " (van)" : ""}
                  </span>
                  {m.notes ? (
                    <p className="text-xs text-slate-500">{m.notes}</p>
                  ) : null}
                </div>
                <span className="text-xs text-slate-500">
                  {new Date(m.moved_at).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">
          Linked receipts / materials costs
        </h2>
        {receipts.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            No receipts have been scanned from this job sheet yet.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {receipts.map(
              (receipt: {
                id: string;
                receipt_url?: string | null;
                supplier_name?: string | null;
                invoice_date?: string | null;
                amount_total?: number | null;
                currency?: string | null;
                uploaded_by_id?: string | null;
                created_at?: string | null;
              }) => {
                const amount =
                  typeof receipt.amount_total === "number" &&
                  Number.isFinite(receipt.amount_total)
                    ? formatCurrency(
                        receipt.amount_total,
                        receipt.currency ?? currencyCode,
                      )
                    : "Pending OCR";
                const label = receipt.supplier_name?.trim() || "Receipt";
                const detail = [
                  formatDateOnly(receipt.invoice_date, locale),
                  amount,
                  receipt.created_at
                    ? `scanned ${formatDateTime(receipt.created_at, locale)}`
                    : null,
                ]
                  .filter((part) => part && part !== "—")
                  .join(" · ");

                return (
                  <li key={receipt.id} className="py-2">
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="font-medium text-slate-900">{label}</p>
                        {detail ? (
                          <p className="text-slate-500">{detail}</p>
                        ) : null}
                      </div>
                      {receipt.receipt_url ? (
                        <a
                          href={b2DownloadPathFromStoredValue(receipt.receipt_url) ?? "#"}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-slate-700 underline"
                        >
                          View receipt
                        </a>
                      ) : null}
                    </div>
                  </li>
                );
              },
            )}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">Completion</h2>
        {!completion ? (
          signatureUrl ? null : (
            <p className="mt-2 text-sm text-slate-500">
              No completion submitted.
            </p>
          )
        ) : (
          <div className="mt-2 text-sm text-slate-700 space-y-3">
            {(() => {
              const c = completion as {
                work_carried_out?: string | null;
                parts_used?: string | null;
                recommendations?: string | null;
                start_time?: string | null;
                finish_time?: string | null;
                client_print_name?: string | null;
              };
              return (
                <>
                  {(c.start_time || c.finish_time) ? (
                    <p className="text-slate-500">
                      Time on site:{" "}
                      {[c.start_time, c.finish_time].filter(Boolean).join(" – ")}
                    </p>
                  ) : null}
                  {c.work_carried_out ? (
                    <div>
                      <p className="font-medium text-slate-900">Work carried out</p>
                      <p className="mt-1 whitespace-pre-wrap">{c.work_carried_out}</p>
                    </div>
                  ) : null}
                  {c.parts_used ? (
                    <div>
                      <p className="font-medium text-slate-900">Parts used</p>
                      <p className="mt-1 whitespace-pre-wrap">{c.parts_used}</p>
                    </div>
                  ) : null}
                  {c.recommendations ? (
                    <div>
                      <p className="font-medium text-slate-900">Recommendations</p>
                      <p className="mt-1 whitespace-pre-wrap">{c.recommendations}</p>
                    </div>
                  ) : null}
                  {c.client_print_name ? (
                    <p className="text-slate-500">
                      Signed by: {c.client_print_name}
                    </p>
                  ) : null}
                </>
              );
            })()}
          </div>
        )}
        {signatureUrl ? (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <p className="text-sm font-medium text-slate-900">
              Client signature
            </p>
            <a href={signatureUrl} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={signatureUrl}
                alt="Client signature"
                className="mt-2 max-h-32 w-auto rounded border border-slate-200 bg-white p-2"
              />
            </a>
            {j.signed_at ? (
              <p className="mt-2 text-xs text-slate-500">
                Signed {formatDateTime(j.signed_at, locale)}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">Work photos</h2>
        {images.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            No engineer photos uploaded.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-500">
              Engineer-uploaded photos from the job. Click any thumbnail to view
              the full-size image.
            </p>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {images.map(
                (im: {
                  id: string;
                  image_url: string;
                  image_name?: string | null;
                }) => (
                  <li key={im.id}>
                    <a
                      href={im.image_url}
                      target="_blank"
                      rel="noreferrer"
                      className="group block overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={im.image_url}
                        alt={im.image_name ?? "Engineer job photo"}
                        loading="lazy"
                        decoding="async"
                        className="aspect-video w-full object-cover transition group-hover:scale-[1.02]"
                      />
                      <span className="block truncate bg-white px-3 py-2 text-sm font-medium text-slate-700 group-hover:underline">
                        {im.image_name ?? "View full-size photo"}
                      </span>
                    </a>
                  </li>
                ),
              )}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

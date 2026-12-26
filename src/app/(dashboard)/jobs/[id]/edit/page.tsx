import { formatTimeOnsite } from "@/lib/time-onsite";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getJob } from "@/actions/jobs";
import { getAssignableEngineers } from "@/actions/team";
import { getCurrentTenantLabourLabel } from "@/actions/settings";
import { EditJobForm } from "./edit-job-form";

export default async function EditJobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [jobRes, engineerRes, labourLabel] = await Promise.all([
    getJob(id),
    getAssignableEngineers(),
    getCurrentTenantLabourLabel(),
  ]);

  if (jobRes.error || !jobRes.data) notFound();
  if (engineerRes.error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
        {engineerRes.error}
      </div>
    );
  }

  const engineers = engineerRes.data ?? [];

  const job = jobRes.data.job as {
    id: string;
    title: string | null;
    description: string | null;
    notes: string | null;
    status: string | null;
    assigned_engineer_membership_id: string | null;
    date_onsite: string | null;
    time_onsite: string | null;
    site_address1: string | null;
    site_address2: string | null;
    site_town: string | null;
    site_postcode: string | null;
    labour_charge: number | null;
    payment_terms_days: number | null;
    custom_po_number: string | null;
    custom_invoice_number: string | null;
    client_order_number: string | null;
    vat_rate: number | null;
    legacy_ref: string | null;
    job_number: number | null;
    invoice_sent_at: string | null;
    signature_required: boolean | null;
  };

  return (
    <div>
      <Link
        href={`/jobs/${job.id}`}
        className="text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        ← Back to job
      </Link>
      <h1 className="mt-4 text-2xl font-semibold text-slate-900">
        Edit job {job.job_number != null ? `#${job.job_number}` : ""}
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        Everything on the job page&rsquo;s left-hand cards, in one form. Billing address and client name are edited from the Client &amp; Site card.
      </p>

      <EditJobForm
        initial={{
          id: job.id,
          title: job.title,
          description: job.description,
          notes: job.notes,
          status: job.status,
          assigned_engineer_membership_id: job.assigned_engineer_membership_id,
          date_onsite: job.date_onsite,
          time_onsite: formatTimeOnsite(job.time_onsite) || null,
          site_address1: job.site_address1,
          site_address2: job.site_address2,
          site_town: job.site_town,
          site_postcode: job.site_postcode,
          labour_charge: job.labour_charge,
          payment_terms_days: job.payment_terms_days,
          custom_po_number: job.custom_po_number,
          custom_invoice_number: job.custom_invoice_number,
          client_order_number: job.client_order_number,
          vat_rate: job.vat_rate,
          legacy_ref: job.legacy_ref,
          invoice_sent_at: job.invoice_sent_at,
          signature_required: job.signature_required,
        }}
        engineers={engineers}
        labourLabel={labourLabel}
      />
    </div>
  );
}

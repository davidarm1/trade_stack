import { formatJobRefFormal } from "@/lib/job-number";

/** One numbering rule for the preview and the sent invoice. */
export function invoiceNumberFor(
  job: { id?: unknown; job_number?: unknown; custom_invoice_number?: unknown },
  versionNo = 1,
): string {
  const custom = String(job.custom_invoice_number ?? "").trim();
  if (custom) return custom;
  const ref =
    formatJobRefFormal(job.job_number as number | null | undefined) ||
    `JOB-${String(job.id ?? "").slice(0, 8)}`;
  return versionNo > 1 ? `${ref}-INV-v${versionNo}` : `${ref}-INV`;
}

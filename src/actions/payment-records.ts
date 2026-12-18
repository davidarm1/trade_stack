"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireTenantRole } from "@/lib/tenant";
import { balanceDue } from "@/lib/payment-balance";

/** Record a full or part payment received outside Stripe. */
export async function recordPayment(args: {
  jobId: string;
  amount: number;
  paidOn: string;
  method: string;
}): Promise<{ balance: number | null; error: string | null }> {
  const ctx = await requireTenantRole();
  if (!ctx.success) return { balance: null, error: ctx.error };
  if (!Number.isFinite(args.amount) || args.amount <= 0) {
    return { balance: null, error: "Enter an amount greater than zero." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.paidOn)) {
    return { balance: null, error: "Enter the date the money arrived." };
  }
  const supabase = await createClient();

  const { data: job, error: jobErr } = await supabase
    .from("jobs")
    .select("total_inc_vat, subtotal, invoice_sent_at, invoice_paid_at")
    .eq("id", args.jobId)
    .eq("tenant_id", ctx.tenantId)
    .maybeSingle();
  if (jobErr || !job) return { balance: null, error: jobErr?.message ?? "Job not found." };
  if (!job.invoice_sent_at) return { balance: null, error: "Send the invoice first." };
  if (job.invoice_paid_at) return { balance: null, error: "This invoice is already paid." };

  const paidAt = `${args.paidOn}T12:00:00.000Z`;
  const { error: insErr } = await supabase.from("job_payments").insert({
    tenant_id: ctx.tenantId,
    job_id: args.jobId,
    amount_minor: Math.round(args.amount * 100),
    currency: "gbp",
    status: "paid",
    method: args.method.trim() || null,
    paid_at: paidAt,
    recorded_by_membership_id: ctx.membershipId ?? null,
  });
  if (insErr) return { balance: null, error: insErr.message };

  const { data: rows, error: sumErr } = await supabase
    .from("job_payments")
    .select("amount_minor")
    .eq("job_id", args.jobId)
    .eq("tenant_id", ctx.tenantId);
  if (sumErr) return { balance: null, error: sumErr.message };
  const balance = balanceDue(
    job.total_inc_vat ?? job.subtotal,
    (rows ?? []).map((r) => Number(r.amount_minor) / 100),
  );

  if (balance === 0) {
    const { error } = await supabase
      .from("jobs")
      .update({ invoice_paid_at: paidAt, payment_status: "paid", updated_at: new Date().toISOString() })
      .eq("id", args.jobId)
      .eq("tenant_id", ctx.tenantId);
    if (error) return { balance, error: error.message };
  }
  revalidatePath(`/jobs/${args.jobId}`);
  revalidatePath("/dashboard");
  return { balance, error: null };
}

/** Remove hand-entered payments and reopen the invoice. */
export async function undoPayments(jobId: string): Promise<{ error: string | null }> {
  const ctx = await requireTenantRole();
  if (!ctx.success) return { error: ctx.error };
  const supabase = await createClient();

  const { error: delErr } = await supabase
    .from("job_payments")
    .delete()
    .eq("job_id", jobId)
    .eq("tenant_id", ctx.tenantId)
    .is("stripe_checkout_session_id", null);
  // Before the payments migration is applied there is nothing to delete.
  if (delErr && delErr.code !== "42501") return { error: delErr.message };

  const { error } = await supabase
    .from("jobs")
    .update({ invoice_paid_at: null, payment_status: "unpaid", updated_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("tenant_id", ctx.tenantId);
  if (error) return { error: error.message };
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/dashboard");
  return { error: null };
}

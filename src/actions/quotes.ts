"use server";

import { createClient as createClientRecord } from "@/actions/clients";
import { createClient } from "@/lib/supabase/server";
import { createJob } from "@/actions/jobs";
import { getTenantContext, requireTenantRole } from "@/lib/tenant";
import { revalidatePath } from "next/cache";
import type { Quote } from "@/types/database";

type QuoteInsert = Partial<
  Omit<Quote, "id" | "tenant_id" | "created_at" | "updated_at" | "deleted_at">
>;

export async function createQuote(data: QuoteInsert) {
  const ctx = await requireTenantRole();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const envStatus = process.env.QUOTE_INSERT_STATUS?.trim();
  const insertPayload: Record<string, unknown> = {
    ...data,
    tenant_id: ctx.tenantId,
    created_by_id: ctx.userId,
    created_by_membership_id: ctx.membershipId ?? null,
  };

  if (envStatus) {
    insertPayload.status = envStatus;
  } else if (
    insertPayload.status === undefined ||
    insertPayload.status === null ||
    insertPayload.status === ""
  ) {
    delete insertPayload.status;
  }

  const { data: row, error } = await supabase
    .from("quotes")
    .insert(insertPayload as never)
    .select()
    .single();

  if (error) return { data: null, error: error.message };
  revalidatePath("/quotes");
  return { data: row, error: null };
}

export async function convertQuoteToJob(quoteId: string) {
  const ctx = await requireTenantRole();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const { data: quote, error: qErr } = await supabase
    .from("quotes")
    .select("*")
    .eq("id", quoteId)
    .eq("tenant_id", ctx.tenantId)
    .maybeSingle();

  if (qErr) return { data: null, error: qErr.message };
  if (!quote) return { data: null, error: "Quote not found" };
  if (quote.status === "booked") {
    return { data: null, error: "This quote is already converted to a job." };
  }

  const q = quote as Quote;
  let clientId = q.client_id;

  if (!clientId) {
    const nameTrim = String(q.customer_name ?? "").trim();
    const titleTrim = String(q.title ?? "").trim();
    const company = (nameTrim || titleTrim || "Customer").slice(0, 200);

    const { data: match } = await supabase
      .from("clients")
      .select("id")
      .eq("tenant_id", ctx.tenantId)
      .is("deleted_at", null)
      .ilike("company_name", company.replace(/[\\%_]/g, "\\$&"))
      .limit(1);
    // Reuse a client of the same name rather than creating a duplicate.
    const existing = match?.[0]
      ? { data: match[0], error: null }
      : null;

    const ins = existing ?? await createClientRecord({
      company_name: company,
      contact_name: nameTrim || null,
      contact_email: String(q.customer_email ?? "").trim() || null,
      contact_number: String(q.customer_phone ?? "").trim() || null,
      address1: String(q.address1 ?? "").trim() || null,
      address2: String(q.address2 ?? "").trim() || null,
      town: String(q.town ?? "").trim() || null,
      postcode: String(q.postcode ?? "").trim() || null,
      site_address1: String(q.address1 ?? "").trim() || null,
      site_address2: String(q.address2 ?? "").trim() || null,
      site_town: String(q.town ?? "").trim() || null,
      site_postcode: String(q.postcode ?? "").trim() || null,
      is_active: true,
    });

    if (ins.error || !ins.data) {
      return {
        data: null,
        error:
          ins.error ??
          "Could not create a client from this quote. Match a client on the quote or add one in Clients, then try again.",
      };
    }

    clientId = ins.data.id;

    await supabase
      .from("quotes")
      .update({
        client_id: clientId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", quoteId)
      .eq("tenant_id", ctx.tenantId);
  }

  // Claim the quote in one conditional update, so a double click or a second
  // tab cannot create a second job.
  const { data: claimed, error: claimErr } = await supabase
    .from("quotes")
    .update({ status: "booked", updated_at: new Date().toISOString() })
    .eq("id", quoteId)
    .eq("tenant_id", ctx.tenantId)
    .is("booked_job_id", null)
    .or("status.is.null,status.neq.booked")
    .select("id");
  if (claimErr) return { data: null, error: claimErr.message };
  if (!claimed?.length) {
    return { data: null, error: "This quote is already converted to a job." };
  }

  // createJob handles job number, VAT rate, engineer columns and totals.
  // The quoted price is carried over as the labour charge (before VAT).
  const { data: job, error: jErr } = await createJob({
    client_id: clientId,
    title: q.title,
    description: q.description,
    status: "open",
    source_quote_id: quoteId,
    labour_charge: q.price ?? 0,
    assigned_engineer_membership_id: q.assigned_engineer_membership_id ?? null,
    site_address1: q.address1 ?? null,
    site_address2: q.address2 ?? null,
    site_town: q.town ?? null,
    site_postcode: q.postcode ?? null,
  });

  if (jErr || !job) {
    // Release the claim so the quote can be converted again.
    await supabase
      .from("quotes")
      .update({ status: q.status })
      .eq("id", quoteId)
      .eq("tenant_id", ctx.tenantId);
    return { data: null, error: jErr ?? "Could not create the job" };
  }

  const { error: linkErr } = await supabase
    .from("quotes")
    .update({
      booked_job_id: job.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", quoteId)
    .eq("tenant_id", ctx.tenantId);
  if (linkErr) return { data: null, error: `Job created, but the quote was not linked: ${linkErr.message}` };

  revalidatePath("/quotes");
  revalidatePath("/jobs");
  return { data: job, error: null };
}

export async function getQuotes() {
  const ctx = await getTenantContext();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("quotes")
    .select("*")
    .eq("tenant_id", ctx.tenantId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (error) return { data: null, error: error.message };
  const activeQuotes = (data ?? []).filter(
    (q: { status?: string | null; booked_job_id?: string | null }) =>
      (q.status ?? "").toLowerCase() !== "booked" && !q.booked_job_id,
  );
  return { data: activeQuotes, error: null };
}

export async function getQuote(quoteId: string) {
  const ctx = await getTenantContext();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("quotes")
    .select("*")
    .eq("id", quoteId)
    .eq("tenant_id", ctx.tenantId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) return { data: null, error: error.message };
  return { data, error: null };
}

export async function updateQuote(quoteId: string, data: QuoteInsert) {
  const ctx = await requireTenantRole();
  if (!ctx.success) return { error: ctx.error };
  const supabase = await createClient();

  const { error } = await supabase
    .from("quotes")
    .update({
      ...data,
      updated_at: new Date().toISOString(),
    })
    .eq("id", quoteId)
    .eq("tenant_id", ctx.tenantId);

  if (error) return { error: error.message };
  revalidatePath("/quotes");
  revalidatePath(`/quotes/${quoteId}`);
  return { error: null };
}

export async function softDeleteQuote(quoteId: string) {
  const ctx = await requireTenantRole();
  if (!ctx.success) return { error: ctx.error };
  const supabase = await createClient();

  const { error } = await supabase
    .from("quotes")
    .update({
      deleted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", quoteId)
    .eq("tenant_id", ctx.tenantId);

  if (error) return { error: error.message };
  revalidatePath("/quotes");
  return { error: null };
}

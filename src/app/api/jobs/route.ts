import { NextResponse } from "next/server";
import { getSessionTenantOrError, rejectUnlessRole } from "@/lib/api-auth";
import { DEFAULT_JOB_TYPE } from "@/lib/job-type-options";
import { notifyAssigned } from "@/lib/notify";
import { parseNewJobInput } from "@/lib/new-job-input";

export const runtime = "nodejs";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Create a job from the mobile app (owner/office, including one-person
 * companies where the owner assigns work to themself). Mirrors the web's
 * createJob server action: client (existing or new) -> job number -> default
 * VAT -> legacy engineer id -> insert -> line items -> totals -> push alert.
 */
export async function POST(request: Request) {
  const session = await getSessionTenantOrError();
  if (!session.ok) return session.response;
  const denied = rejectUnlessRole(session.role, ["owner", "office"]);
  if (denied) return denied;
  const { supabase, tenantId, userId, membershipId } = session;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = parseNewJobInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const input = parsed.value;

  // 1. Client
  let clientId = input.clientId;
  let clientDefaults: { payment_terms_days: number | null } = { payment_terms_days: null };
  if (clientId) {
    const { data: existing, error } = await supabase
      .from("clients")
      .select("id, payment_terms_days")
      .eq("id", clientId)
      .eq("tenant_id", tenantId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!existing) return NextResponse.json({ error: "Client not found." }, { status: 404 });
    clientDefaults = { payment_terms_days: (existing.payment_terms_days as number | null) ?? null };
  } else if (input.newClient) {
    const nc = input.newClient;
    const { data: created, error } = await supabase
      .from("clients")
      .insert({
        tenant_id: tenantId,
        company_name: nc.company_name,
        contact_name: nc.contact_name,
        contact_email: nc.contact_email,
        contact_number: nc.contact_number,
        address1: nc.address1,
        address2: nc.address2,
        town: nc.town,
        postcode: nc.postcode,
        // The job's site doubles as the client's default site (same as the web form).
        site_address1: input.site_address1 ?? nc.address1,
        site_address2: input.site_address2 ?? nc.address2,
        site_town: input.site_town ?? nc.town,
        site_postcode: input.site_postcode ?? nc.postcode,
        payment_terms_days: nc.payment_terms_days ?? input.payment_terms_days,
        is_active: true,
      })
      .select("id, payment_terms_days")
      .single();
    if (error || !created) {
      return NextResponse.json({ error: error?.message ?? "Could not create the customer." }, { status: 500 });
    }
    clientId = created.id as string;
    clientDefaults = { payment_terms_days: (created.payment_terms_days as number | null) ?? null };
  }

  // 2. Engineer (membership -> legacy user id the phone's SELECT policy filters on)
  let legacyEngineerUserId: string | null = null;
  if (input.assigned_engineer_membership_id) {
    const { data: m, error } = await supabase
      .from("memberships")
      .select("user_id")
      .eq("id", input.assigned_engineer_membership_id)
      .eq("company_id", tenantId)
      .eq("status", "active")
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!m?.user_id) {
      return NextResponse.json({ error: "Could not find that team member." }, { status: 400 });
    }
    legacyEngineerUserId = m.user_id as string;
  }

  // 3. Job number + default VAT
  const { data: jobNumber, error: numErr } = await supabase.rpc("next_job_number", {
    tenant_id: tenantId,
  });
  if (numErr || jobNumber == null) {
    return NextResponse.json({ error: numErr?.message ?? "Could not allocate a job number." }, { status: 500 });
  }
  const { data: tenantRow } = await supabase
    .from("tenants")
    .select("vat_number, default_vat_rate")
    .eq("id", tenantId)
    .maybeSingle();
  const vatRegistered = Boolean(String(tenantRow?.vat_number ?? "").trim());
  const vatRate = vatRegistered ? Number(tenantRow?.default_vat_rate ?? 0) || 0 : 0;

  const labour = input.labour_charge ?? 0;
  const materialsTotal = round2(
    input.materials.reduce((s, m) => s + m.quantity * m.unit_price, 0),
  );
  const subtotal = round2(labour + materialsTotal);
  const vatAmount = round2(subtotal * (vatRate / 100));

  // 4. Insert the job
  const { data: job, error: jobErr } = await supabase
    .from("jobs")
    .insert({
      tenant_id: tenantId,
      client_id: clientId,
      job_number: jobNumber,
      title: input.title,
      description: input.description,
      job_type: DEFAULT_JOB_TYPE,
      status: "open",
      assigned_engineer_membership_id: input.assigned_engineer_membership_id,
      assigned_engineer_id: legacyEngineerUserId,
      date_onsite: input.date_onsite,
      time_onsite: input.time_onsite,
      site_address1: input.site_address1,
      site_address2: input.site_address2,
      site_town: input.site_town,
      site_postcode: input.site_postcode,
      labour_charge: labour,
      vat_rate: vatRate,
      payment_terms_days: input.payment_terms_days ?? clientDefaults.payment_terms_days,
      custom_po_number: input.custom_po_number,
      total_materials: materialsTotal,
      subtotal,
      vat_amount: vatAmount,
      total_inc_vat: round2(subtotal + vatAmount),
      created_by_id: userId,
      created_by_membership_id: membershipId ?? null,
    })
    .select("id, job_number, title")
    .single();
  if (jobErr || !job) {
    return NextResponse.json({ error: jobErr?.message ?? "Could not create the job." }, { status: 500 });
  }

  // 5. Line items (total_price is generated by the database)
  if (input.materials.length > 0) {
    const { error: matErr } = await supabase.from("job_materials").insert(
      input.materials.map((m, idx) => ({
        tenant_id: tenantId,
        job_id: job.id,
        description: m.description,
        quantity: m.quantity,
        unit_price: m.unit_price,
        sort_order: idx,
      })),
    );
    if (matErr) console.error("[api/jobs] could not save line items", matErr);
  }

  // 6. Let the engineer's phone know (never fails the request)
  if (input.assigned_engineer_membership_id) {
    await notifyAssigned(
      tenantId,
      input.assigned_engineer_membership_id,
      job.id as string,
      String(job.title ?? "New job"),
    );
  }

  return NextResponse.json({ job: { id: job.id, job_number: job.job_number } });
}

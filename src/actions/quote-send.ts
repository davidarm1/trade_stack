"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireTenantRole } from "@/lib/tenant";
import { buildQuotePdf } from "@/lib/quote-pdf";
import { sendInvoiceEmail } from "@/lib/resend";
import { formatCurrency } from "@/lib/format-currency";

/** Email the quote as a PDF to the customer and mark it sent. */
export async function sendQuote(quoteId: string): Promise<{ error: string | null }> {
  const ctx = await requireTenantRole();
  if (!ctx.success) return { error: ctx.error };
  const supabase = await createClient();

  const [{ data: quote }, { data: tenant }] = await Promise.all([
    supabase.from("quotes").select("*").eq("id", quoteId).eq("tenant_id", ctx.tenantId).maybeSingle(),
    supabase.from("tenants").select("name, email, currency, vat_number").eq("id", ctx.tenantId).maybeSingle(),
  ]);
  if (!quote) return { error: "Quote not found." };
  const to = String(quote.customer_email ?? "").trim();
  if (!to) return { error: "Add the customer's email and save the quote first." };
  if (quote.price == null) return { error: "Add a price and save the quote first." };

  const company = String(tenant?.name ?? "").trim() || "Your supplier";
  const title = String(quote.title ?? "Quote");
  const vat = String(tenant?.vat_number ?? "").trim() ? " plus VAT" : "";
  const priceLine = `Price: ${formatCurrency(Number(quote.price), String(tenant?.currency ?? "GBP"))}${vat}`;

  try {
    const pdf = await buildQuotePdf({
      company,
      customer: [quote.customer_name, quote.address1, quote.address2, quote.town, quote.postcode]
        .map((v) => String(v ?? "").trim())
        .filter(Boolean),
      title,
      description: String(quote.description ?? ""),
      priceLine,
      validUntil: quote.expires_at ? new Date(quote.expires_at).toLocaleDateString("en-GB") : null,
    });
    const body = `Please find our quote for "${title}" attached. Reply to this email to accept or ask a question.`;
    await sendInvoiceEmail({
      tenantId: ctx.tenantId,
      to: [to],
      subject: `${company}: quote for ${title}`,
      text: `${body}\n\n${company}`,
      html: `<p>${body.replace(/[<>&]/g, " ")}</p><p>${company.replace(/[<>&]/g, " ")}</p>`,
      fromName: company,
      replyTo: String(tenant?.email ?? "").trim() || undefined,
      attachments: [{ filename: "quote.pdf", content: pdf, contentType: "application/pdf" }],
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not send the quote." };
  }

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("quotes")
    .update({ status: "sent", quote_date: now.slice(0, 10), updated_at: now })
    .eq("id", quoteId)
    .eq("tenant_id", ctx.tenantId);
  if (error) return { error: `Quote emailed, but not marked as sent: ${error.message}` };
  // Best effort: the column arrives with the 20261209 migration.
  await supabase.from("quotes").update({ sent_at: now }).eq("id", quoteId).eq("tenant_id", ctx.tenantId);

  revalidatePath("/quotes");
  revalidatePath(`/quotes/${quoteId}`);
  return { error: null };
}

import type { SupabaseClient } from "@supabase/supabase-js";
import { balanceDue } from "@/lib/payment-balance";

/** Invoice total less any payments already received. */
export async function amountDue(
  supabase: SupabaseClient,
  jobId: string,
  total: number | null | undefined,
): Promise<number> {
  const { data, error } = await supabase.from("job_payments").select("amount_minor").eq("job_id", jobId);
  // Never fall back to the full total: that could charge a customer twice.
  if (error) throw new Error(error.message);
  return balanceDue(total, (data ?? []).map((p) => Number(p.amount_minor) / 100));
}

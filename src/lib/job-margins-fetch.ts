import type { SupabaseClient } from "@supabase/supabase-js";
import { jobMargin } from "@/lib/job-margin";

/** Margins for up to a few hundred jobs, keyed by job id. */
export async function fetchJobMargins(
  supabase: SupabaseClient,
  tenantId: string,
  jobs: { id: string; subtotal?: number | null }[],
) {
  const result = new Map<string, ReturnType<typeof jobMargin>>();
  for (let i = 0; i < jobs.length; i += 100) {
    const batch = jobs.slice(i, i + 100);
    const ids = batch.map((j) => j.id);
    const [receipts, shifts, moves] = await Promise.all([
      supabase.from("receipts").select("job_id, amount_net, amount_total")
        .eq("tenant_id", tenantId).is("parent_receipt_id", null).in("job_id", ids),
      supabase.from("timesheets").select("job_id, membership_id, duration_minutes")
        .eq("tenant_id", tenantId).in("job_id", ids),
      // select("*") on the item so this still works before unit_cost exists.
      supabase.from("stock_movements").select("job_id, direction, quantity, stock_items(*)")
        .eq("tenant_id", tenantId).in("job_id", ids),
    ]);
    const error = receipts.error ?? shifts.error ?? moves.error;
    if (error) throw new Error(error.message);

    const memberIds = [...new Set((shifts.data ?? []).map((s) => s.membership_id).filter(Boolean))];
    const rates = new Map<string, number | null>();
    if (memberIds.length) {
      const { data: members } = await supabase.from("memberships").select("id, user_id")
        .eq("company_id", tenantId).in("id", memberIds);
      const { data: users } = await supabase.from("users").select("id, hourly_rate")
        .in("id", (members ?? []).map((m) => m.user_id));
      for (const m of members ?? []) {
        const rate = users?.find((u) => u.id === m.user_id)?.hourly_rate;
        rates.set(m.id, rate == null ? null : Number(rate));
      }
    }

    for (const job of batch) {
      result.set(job.id, jobMargin({
        revenueNet: Number(job.subtotal ?? 0),
        receipts: (receipts.data ?? []).filter((r) => r.job_id === job.id),
        shifts: (shifts.data ?? []).filter((s) => s.job_id === job.id).map((s) => ({
          minutes: Number(s.duration_minutes ?? 0),
          hourlyRate: rates.get(s.membership_id) ?? null,
        })),
        stock: (moves.data ?? []).filter((m) => m.job_id === job.id).map((m) => {
          const item = (Array.isArray(m.stock_items) ? m.stock_items[0] : m.stock_items) as
            { unit_cost?: number | null } | null;
          return {
            direction: String(m.direction),
            quantity: Number(m.quantity),
            unitCost: item?.unit_cost == null ? null : Number(item.unit_cost),
          };
        }),
      }));
    }
  }
  return result;
}

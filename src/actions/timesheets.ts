"use server";

import { createClient } from "@/lib/supabase/server";
import { getTenantContext, getCurrentUserRole } from "@/lib/tenant";
import { revalidatePath } from "next/cache";

export async function getTimesheets(filters?: {
  userId?: string;
  from?: string;
  to?: string;
}) {
  const ctx = await getTenantContext();
  if (!ctx.success) return { data: null, error: ctx.error };
  const supabase = await createClient();

  let q = supabase
    .from("timesheets")
    .select("*")
    .eq("tenant_id", ctx.tenantId)
    .order("shift_date", { ascending: false });

  if (filters?.userId) {
    q = q.eq("membership_id", filters.userId);
  }
  if (filters?.from) {
    q = q.gte("shift_date", filters.from);
  }
  if (filters?.to) {
    q = q.lte("shift_date", filters.to);
  }

  const { data, error } = await q;

  if (error) return { data: null, error: error.message };

  // Engineers only see their own shifts; owner/office see the whole team.
  const role = await getCurrentUserRole();
  if (role !== "owner" && role !== "office") {
    if (!ctx.membershipId) return { data: [], error: null };
    return {
      data: (data ?? []).filter((t) => t.membership_id === ctx.membershipId),
      error: null,
    };
  }
  return { data, error: null };
}

export async function approveTimesheet(id: string) {
  const ctx = await getTenantContext();
  if (!ctx.success) return { data: null, error: ctx.error };
  const role = await getCurrentUserRole();
  if (role !== "owner" && role !== "office") {
    return {
      data: null,
      error: "Only owners and office staff can approve timesheets.",
    };
  }
  const supabase = await createClient();

  const { data: row, error } = await supabase
    .from("timesheets")
    .update({
      status: "approved",
      approved_by_membership_id: ctx.membershipId,
      approved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("tenant_id", ctx.tenantId)
    .select()
    .single();

  if (error) return { data: null, error: error.message };
  revalidatePath("/timesheets");
  return { data: row, error: null };
}

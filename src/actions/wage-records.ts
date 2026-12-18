"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { OWNER_ROLES, requireTenantRole } from "@/lib/tenant";

/** Create a pending wage record. Travel pay is added from the row afterwards. */
export async function createWageRecord(args: {
  membershipId: string;
  periodDate: string;
  hourlyRate: number;
  baseHours: number;
  overtimeHours: number;
  overtimeRate: number;
}): Promise<{ error: string | null }> {
  const ctx = await requireTenantRole(OWNER_ROLES);
  if (!ctx.success) return { error: "Only owners can create wage records." };
  const numbers = [args.hourlyRate, args.baseHours, args.overtimeHours, args.overtimeRate];
  if (!args.membershipId || !args.periodDate || numbers.some((n) => !Number.isFinite(n) || n < 0)) {
    return { error: "Choose a person and date, and enter hours and rates of zero or more." };
  }
  const supabase = await createClient();
  const { data: member } = await supabase
    .from("memberships")
    .select("user_id")
    .eq("id", args.membershipId)
    .eq("company_id", ctx.tenantId)
    .maybeSingle();
  if (!member) return { error: "That person is not in your company." };

  const round = (n: number) => Math.round(n * 100) / 100;
  const baseWage = round(args.baseHours * args.hourlyRate);
  const overtimeWage = round(args.overtimeHours * args.overtimeRate);
  const { error } = await supabase.from("wages").insert({
    tenant_id: ctx.tenantId,
    membership_id: args.membershipId,
    user_id: member.user_id,
    period_date: args.periodDate,
    hourly_rate: args.hourlyRate,
    base_hours: args.baseHours,
    overtime_hours: args.overtimeHours,
    overtime_rate: args.overtimeRate,
    base_wage: baseWage,
    overtime_wage: overtimeWage,
    total_wage: round(baseWage + overtimeWage),
    approval_status: "pending",
  });
  if (error) return { error: error.message };
  revalidatePath("/wages");
  return { error: null };
}

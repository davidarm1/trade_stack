"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { TICKET_STATUSES } from "@/lib/support-tickets";

export async function setTicketStatus(formData: FormData) {
  const { admin } = await requirePlatformAdmin();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!id || !TICKET_STATUSES.some((s) => s.value === status)) return;
  const now = new Date().toISOString();
  await admin
    .from("support_tickets")
    .update({
      status,
      updated_at: now,
      resolved_at: status === "resolved" || status === "closed" ? now : null,
    })
    .eq("id", id);
  revalidatePath("/admin/support");
}

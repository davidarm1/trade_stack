import { createServiceRoleClient } from "@/lib/supabase/admin";

/**
 * Push a "new job" alert to every phone the engineer is signed in on, via the
 * Expo push service. Never throws: assigning a job must not fail because of it.
 */
export async function notifyAssigned(
  tenantId: string,
  membershipId: string,
  jobId: string,
  title: string,
) {
  try {
    const admin = createServiceRoleClient();
    const { data, error } = await admin
      .from("push_tokens")
      .select("token")
      .eq("tenant_id", tenantId)
      .eq("membership_id", membershipId);
    if (error) throw new Error(error.message);
    if (!data?.length) return;

    const response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Don't leave the office waiting on a slow push service.
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify(
        data.map((row) => ({
          to: row.token,
          title: "New job",
          body: title,
          sound: "default",
          priority: "high",
          channelId: "jobs",
          data: { jobId },
        })),
      ),
    });
    if (!response.ok) throw new Error(`Expo push returned ${response.status}`);

    // Forget phones that have uninstalled the app.
    const result = (await response.json()) as { data?: { details?: { error?: string } }[] };
    const dead = data
      .filter((_, i) => result.data?.[i]?.details?.error === "DeviceNotRegistered")
      .map((row) => row.token);
    if (dead.length) await admin.from("push_tokens").delete().in("token", dead);
  } catch (error) {
    console.error("[notify] push failed", error);
  }
}

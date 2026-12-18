/**
 * The demo company used for Apple / Google store review (and sales demos).
 *
 * Set DEMO_TENANT_ID (comma-separate for several) to the demo company's id.
 * Data in that company is sandboxed from real customers by normal tenant
 * isolation; this flag additionally makes it safe to hand out publicly:
 *   - its mobile access token can be reused (the reviewer may reinstall),
 *   - it can never email a real person, and
 *   - its users can't delete their own accounts.
 */
export function isDemoTenant(tenantId: string | null | undefined): boolean {
  if (!tenantId) return false;
  const ids = (process.env.DEMO_TENANT_ID ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return ids.includes(tenantId.trim().toLowerCase());
}

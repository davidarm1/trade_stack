/**
 * Creates the sandboxed demo company used for App Store review (see ../APPLE_REVIEW.md).
 *
 *   node --env-file=.env.local scripts/seed-demo-company.mjs
 *
 * Mirrors what the app's own sign-up, invite and "new job" code writes. Refuses
 * to run if the demo company already exists. Writes the owner login and the
 * engineer's mobile access token to .demo-credentials.local (git-ignored) —
 * nothing secret is printed.
 */
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Missing Supabase env. Run with --env-file=.env.local");
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const COMPANY = "Demo Trades Ltd";
const SLUG = "demo-trades-ltd";
const OWNER_EMAIL = "demo-owner@example.com";
const ENGINEER_EMAIL = "demo-engineer@example.com";
const now = new Date().toISOString();
const created = { users: [], tenant: null };
const must = (label, { data, error }) => {
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
};
const round2 = (n) => Math.round(n * 100) / 100;
const iso = (d) => d.toISOString().slice(0, 10);
const inDays = (n) => iso(new Date(Date.now() + n * 86400000));

async function cleanup() {
  console.error("Rolling back partial demo data…");
  if (created.tenant) {
    for (const t of ["mobile_access_tokens", "job_materials", "jobs", "clients"]) {
      await admin.from(t).delete().eq("tenant_id", created.tenant);
    }
    const { data: ms } = await admin.from("memberships").select("id").eq("company_id", created.tenant);
    for (const m of ms ?? []) await admin.from("membership_spells").delete().eq("membership_id", m.id);
    await admin.from("memberships").delete().eq("company_id", created.tenant);
    await admin.from("users").delete().eq("tenant_id", created.tenant);
    await admin.from("tenants").delete().eq("id", created.tenant);
  }
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
}

async function main() {
  const { data: existing } = await admin.from("tenants").select("id").eq("slug", SLUG).maybeSingle();
  if (existing) {
    console.log(`Demo company already exists (id ${existing.id}). Nothing changed.`);
    return;
  }
  for (const email of [OWNER_EMAIL, ENGINEER_EMAIL]) {
    const { data } = await admin.from("users").select("id").eq("email", email).maybeSingle();
    if (data) throw new Error(`${email} already has a profile; remove it first.`);
  }

  // Tenant
  const tenant = must(
    "tenant",
    await admin.from("tenants").insert({ name: COMPANY, slug: SLUG, plan: "core_monthly", is_active: true }).select("id").single(),
  );
  created.tenant = tenant.id;
  const tenantId = tenant.id;

  // Auth users (never emailed; example.com is a reserved non-deliverable domain)
  const ownerPassword = randomBytes(18).toString("base64url");
  const engineerPassword = randomBytes(18).toString("base64url");
  const mkUser = async (email, password, name) => {
    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { name, company_name: COMPANY },
    });
    if (error || !data.user) throw new Error(`auth user ${email}: ${error?.message}`);
    created.users.push(data.user.id);
    return data.user.id;
  };
  const ownerId = await mkUser(OWNER_EMAIL, ownerPassword, "Demo Owner");
  const engineerId = await mkUser(ENGINEER_EMAIL, engineerPassword, "Demo Engineer");

  // Profiles + memberships (same shape sign-up / invite write)
  const membershipIds = {};
  for (const [id, name, email, role] of [
    [ownerId, "Demo Owner", OWNER_EMAIL, "owner"],
    [engineerId, "Demo Engineer", ENGINEER_EMAIL, "engineer"],
  ]) {
    must("user " + role, await admin.from("users").upsert(
      { id, tenant_id: tenantId, name, email, role, is_active: true, leaver_at: null, updated_at: now },
      { onConflict: "id" },
    ).select("id"));
    const m = must("membership " + role, await admin.from("memberships").insert({
      user_id: id, company_id: tenantId, role, status: "active", display_name: name,
      job_title: null, employee_ref: null, work_phone: null, concurrent_allowed: false,
    }).select("id").single());
    membershipIds[role] = m.id;
    must("spell " + role, await admin.from("membership_spells").insert({
      membership_id: m.id, joined_at: now, left_at: null, created_at: now, updated_at: now,
    }).select("id"));
  }

  // Clients (fictional)
  const clientSeed = [
    ["Mrs Example", "Jean Example", "07700 900101", "12 Sample Street", "Glasgow", "G1 1AA"],
    ["Riverside Cafe (demo)", "Sam Demo", "07700 900102", "4 Mill Road", "Falkirk", "FK1 1AA"],
    ["Highland Properties (demo)", "Alex Sample", "07700 900103", "88 Castle Wynd", "Stirling", "FK8 1AA"],
    ["Mr Test", "Chris Test", "07700 900104", "3 Garden Place", "Paisley", "PA1 1AA"],
  ];
  const clients = [];
  for (const [company, contact, phone, a1, town, pc] of clientSeed) {
    clients.push(must("client", await admin.from("clients").insert({
      tenant_id: tenantId, company_name: company, contact_name: contact,
      contact_email: `${contact.split(" ")[0].toLowerCase()}@example.com`, contact_number: phone,
      address1: a1, town, postcode: pc, site_address1: a1, site_town: town, site_postcode: pc,
      payment_terms_days: 30, is_active: true,
    }).select("id, site_address1, site_town, site_postcode").single()));
  }

  // Jobs — all assigned to the demo engineer (unassigned jobs are invisible on phones)
  const jobSeed = [
    ["Blocked drain at rear of property", "Water backing up in the rear yard gully. Access via side gate. Customer home all day.", 0, "09:00:00", "open", 120],
    ["CCTV drainage survey", "Pre-purchase survey of foul and surface water drains. Report needed same day.", 0, "13:30:00", "scheduled", 180],
    ["Toilet repeatedly blocking", "Second visit this month. Suspected root ingress in the main run.", 1, "10:00:00", "scheduled", 95],
    ["Grease trap clean and inspection", "Quarterly service. Kitchen closes at 3pm, work after that.", 2, "15:30:00", "scheduled", 240],
    ["Manhole cover replacement", "Cracked cover in the car park, replacement already on the van.", 4, "08:30:00", "open", 160],
    ["Jetting - surface water drain", "Drain overflowing in heavy rain. Please bring the high-pressure jetter.", 6, "11:00:00", "in_progress", 210],
  ];
  const vatRate = 20;
  let n = 0;
  for (const [title, description, dayOffset, time, status, labour] of jobSeed) {
    const c = clients[n % clients.length];
    n += 1;
    const jobNumber = must("job number", await admin.rpc("next_job_number", { tenant_id: tenantId }));
    const subtotal = round2(labour);
    const vatAmount = round2(subtotal * (vatRate / 100));
    must("job", await admin.from("jobs").insert({
      tenant_id: tenantId, client_id: c.id, title, description, job_type: "standard", status,
      assigned_engineer_membership_id: membershipIds.engineer, assigned_engineer_id: engineerId,
      date_onsite: inDays(dayOffset), time_onsite: time,
      site_address1: c.site_address1, site_town: c.site_town, site_postcode: c.site_postcode,
      labour_charge: labour, vat_rate: vatRate, payment_terms_days: 30,
      total_materials: 0, subtotal, vat_amount: vatAmount, total_inc_vat: round2(subtotal + vatAmount),
      created_by_id: ownerId, created_by_membership_id: membershipIds.owner, job_number: Number(jobNumber),
    }).select("id").single());
  }

  // Engineer's mobile access token: never expires (demo company only), reusable
  const prefix = tenantId.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 4).padEnd(4, "X");
  const body = randomBytes(10).toString("base64url").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12).padEnd(12, "X");
  const token = `${prefix}-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
  must("token", await admin.from("mobile_access_tokens").insert({
    tenant_id: tenantId, membership_id: membershipIds.engineer, user_id: engineerId,
    token_hash: createHash("sha256").update(`${tenantId}:${token}`).digest("hex"),
    token_hint: token.slice(-4), created_by_membership_id: membershipIds.owner,
    expires_at: new Date(Date.now() + 10 * 365 * 86400000).toISOString(),
  }).select("id").single());

  writeFileSync(
    ".demo-credentials.local",
    [
      "# Demo company for App Store review — DO NOT COMMIT",
      `DEMO_TENANT_ID=${tenantId}`,
      `ENGINEER_MOBILE_ACCESS_TOKEN=${token}`,
      `OWNER_WEB_LOGIN=${OWNER_EMAIL} / ${ownerPassword}`,
      `ENGINEER_WEB_LOGIN=${ENGINEER_EMAIL} / ${engineerPassword}`,
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  console.log(`Created "${COMPANY}" (id ${tenantId}) with 2 users, ${clients.length} clients, ${jobSeed.length} jobs and a mobile token.`);
  console.log("Credentials written to .demo-credentials.local");
}

main().catch(async (e) => {
  console.error("FAILED:", e.message);
  await cleanup();
  process.exit(1);
});

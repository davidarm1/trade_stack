import { normalizeTimeOnsite } from "@/lib/time-onsite";

export type NewJobMaterial = { description: string; quantity: number; unit_price: number };

export type NewJobInput = {
  clientId: string | null;
  newClient: {
    company_name: string;
    contact_name: string | null;
    contact_email: string | null;
    contact_number: string | null;
    address1: string | null;
    address2: string | null;
    town: string | null;
    postcode: string | null;
    payment_terms_days: number | null;
  } | null;
  title: string;
  description: string | null;
  site_address1: string | null;
  site_address2: string | null;
  site_town: string | null;
  site_postcode: string | null;
  date_onsite: string | null;
  time_onsite: string | null;
  assigned_engineer_membership_id: string | null;
  labour_charge: number | null;
  payment_terms_days: number | null;
  custom_po_number: string | null;
  materials: NewJobMaterial[];
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, max);
  return t === "" ? null : t;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** Validates the JSON the phone app sends to create a job. */
export function parseNewJobInput(
  body: unknown,
): { ok: true; value: NewJobInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;

  const title = text(b.title, 200);
  if (!title) return { ok: false, error: "Enter a job title." };

  const clientId = text(b.client_id, 64);
  if (clientId && !UUID_RE.test(clientId)) return { ok: false, error: "Invalid client." };

  let newClient: NewJobInput["newClient"] = null;
  if (!clientId) {
    const nc = (b.new_client && typeof b.new_client === "object" ? b.new_client : {}) as Record<string, unknown>;
    const company = text(nc.company_name, 200);
    if (!company) return { ok: false, error: "Pick a client or enter a new customer name." };
    const email = text(nc.contact_email, 200);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: "That customer email doesn't look right." };
    }
    newClient = {
      company_name: company,
      contact_name: text(nc.contact_name, 200),
      contact_email: email,
      contact_number: text(nc.contact_number, 60),
      address1: text(nc.address1, 200),
      address2: text(nc.address2, 200),
      town: text(nc.town, 120),
      postcode: text(nc.postcode, 20),
      payment_terms_days: num(nc.payment_terms_days),
    };
  }

  const date = text(b.date_onsite, 10);
  if (date && !DATE_RE.test(date)) return { ok: false, error: "Date must look like 2026-12-31." };

  const time = normalizeTimeOnsite(text(b.time_onsite, 30));
  if (time.error) return { ok: false, error: time.error };

  const engineer = text(b.assigned_engineer_membership_id, 64);
  if (engineer && !UUID_RE.test(engineer)) return { ok: false, error: "Invalid engineer." };

  const labour = num(b.labour_charge);
  if (labour != null && (labour < 0 || labour > 10_000_000)) {
    return { ok: false, error: "Charge must be zero or more." };
  }

  const materials: NewJobMaterial[] = [];
  if (Array.isArray(b.materials)) {
    for (const raw of b.materials.slice(0, 100)) {
      const m = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const description = text(m.description, 300);
      if (!description) continue;
      const quantity = num(m.quantity) ?? 1;
      const unit = num(m.unit_price) ?? 0;
      if (quantity < 0 || unit < 0) return { ok: false, error: "Line item amounts can't be negative." };
      materials.push({ description, quantity, unit_price: unit });
    }
  }

  return {
    ok: true,
    value: {
      clientId,
      newClient,
      title,
      description: text(b.description, 5000),
      site_address1: text(b.site_address1, 200),
      site_address2: text(b.site_address2, 200),
      site_town: text(b.site_town, 120),
      site_postcode: text(b.site_postcode, 20),
      date_onsite: date,
      time_onsite: time.value,
      assigned_engineer_membership_id: engineer,
      labour_charge: labour,
      payment_terms_days: num(b.payment_terms_days),
      custom_po_number: text(b.custom_po_number, 100),
      materials,
    },
  };
}

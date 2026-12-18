"use client";

import { normalizeTimeOnsite } from "@/lib/time-onsite";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient, searchClients } from "@/actions/clients";
import { createJob, replaceJobInvoiceMaterials } from "@/actions/jobs";
import type { Client } from "@/types/database";
import type { JobAiPrefill } from "@/types/job-ai-prefill";
import { DEFAULT_JOB_TYPE } from "@/lib/job-type-options";

type UserOpt = { id: string; name: string | null };

function siteSnapshotFromClient(c: Client) {
  return {
    site_address1: c.site_address1 ?? c.address1 ?? "",
    site_address2: c.site_address2 ?? c.address2 ?? "",
    site_town: c.site_town ?? c.town ?? "",
    site_postcode: c.site_postcode ?? c.postcode ?? "",
    payment_terms_days:
      c.payment_terms_days != null ? String(c.payment_terms_days) : "",
  };
}

function matchEngineerId(
  engineers: UserOpt[],
  name: string | null | undefined,
): string {
  if (!name?.trim()) return "";
  const q = name.trim().toLowerCase();
  const exact = engineers.find(
    (u) => (u.name ?? "").trim().toLowerCase() === q,
  );
  if (exact) return exact.id;
  const partial = engineers.find((u) =>
    (u.name ?? "").toLowerCase().includes(q),
  );
  if (partial) return partial.id;
  const byFirst = engineers.find((u) => {
    const parts = (u.name ?? "").trim().toLowerCase().split(/\s+/u);
    return parts[0] === q;
  });
  return byFirst?.id ?? "";
}

export function NewJobForm({
  engineers,
  prefill = null,
  labourLabel,
}: {
  engineers: UserOpt[];
  prefill?: JobAiPrefill | null;
  labourLabel: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [engineerId, setEngineerId] = useState(
    () => matchEngineerId(engineers, prefill?.assigned_engineer_name),
  );

  const hintNew = Boolean(prefill?.new_company_name?.trim());

  const [clientQuery, setClientQuery] = useState(
    () => prefill?.new_company_name?.trim() ?? "",
  );
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Client[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [isNewClient, setIsNewClient] = useState(() => hintNew);

  const [siteAddress1, setSiteAddress1] = useState(
    () => prefill?.site_address1 ?? "",
  );
  const [siteAddress2, setSiteAddress2] = useState(
    () => prefill?.site_address2 ?? "",
  );
  const [siteTown, setSiteTown] = useState(() => prefill?.site_town ?? "");
  const [sitePostcode, setSitePostcode] = useState(
    () => prefill?.site_postcode ?? "",
  );
  const [paymentTermsDays, setPaymentTermsDays] = useState(() =>
    prefill?.payment_terms_days != null
      ? String(prefill.payment_terms_days)
      : "",
  );
  const [materials, setMaterials] = useState(() =>
    (prefill?.materials ?? []).map((m) => ({
      description: m.description,
      quantity: String(m.quantity ?? 1),
      // Blank (not "0") when the AI couldn't tell the price — makes it
      // visually obvious which lines still need pricing, rather than
      // looking like a genuine £0.00 item.
      unit_price: m.unit_price != null ? String(m.unit_price) : "",
    })),
  );

  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(clientQuery), 300);
    return () => clearTimeout(t);
  }, [clientQuery]);

  useEffect(() => {
    if (isNewClient || debouncedQuery.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears stale client-search results when the query is too short
      setSuggestions([]);
      setSuggestionsLoading(false);
      return;
    }
    let cancelled = false;
    setSuggestionsLoading(true);
    searchClients(debouncedQuery).then((res) => {
      if (cancelled) return;
      setSuggestionsLoading(false);
      if (res.error || !res.data) {
        setSuggestions([]);
        return;
      }
      setSuggestions(res.data);
      setDropdownOpen(true);
    });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, isNewClient]);

  useEffect(() => {
    function handlePointerDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  const selectExistingClient = useCallback((c: Client) => {
    setSelectedClientId(c.id);
    setIsNewClient(false);
    setClientQuery(c.company_name);
    const snap = siteSnapshotFromClient(c);
    setSiteAddress1(snap.site_address1);
    setSiteAddress2(snap.site_address2);
    setSiteTown(snap.site_town);
    setSitePostcode(snap.site_postcode);
    setPaymentTermsDays(snap.payment_terms_days);
    setDropdownOpen(false);
    setSuggestions([]);
  }, []);

  const startNewClient = useCallback(() => {
    setSelectedClientId(null);
    setIsNewClient(true);
    setDropdownOpen(false);
    setSuggestions([]);
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPending(true);

    const form = new FormData(e.currentTarget);
    const title = String(form.get("title") || "");
    const description = String(form.get("description") || "");
    // job_type isn't surfaced anywhere in the app (no filtering, pricing, or
    // reporting reads it) — nothing for the office to decide, so it's not a
    // form field. Always save the DB's own default explicitly.
    const job_type = DEFAULT_JOB_TYPE;
    const assigned = String(form.get("assigned_engineer_membership_id") || "");
    const date_onsite = String(form.get("date_onsite") || "") || null;
    const time_onsite = String(form.get("time_onsite") || "").trim() || null;
    const labour = form.get("labour_charge");
    const labour_charge =
      labour != null && String(labour) !== "" ? Number(labour) : null;
    const vatRateRaw = form.get("vat_rate");
    const vat_rate =
      vatRateRaw != null && String(vatRateRaw) !== "" ? Number(vatRateRaw) : null;

    let site1 = siteAddress1.trim() || null;
    let site2 = siteAddress2.trim() || null;
    let town = siteTown.trim() || null;
    let postcode = sitePostcode.trim() || null;
    let pt =
      paymentTermsDays.trim() !== ""
        ? Number(paymentTermsDays)
        : null;

    let clientId = selectedClientId;

    if (isNewClient) {
      const company_name = String(form.get("new_company_name") || "").trim();
      if (!company_name) {
        setPending(false);
        setError("Enter a company name for the new client.");
        return;
      }

      const { data: newRow, error: createErr } = await createClient({
        company_name,
        address1: String(form.get("new_address1") ?? "").trim() || null,
        address2: String(form.get("new_address2") ?? "").trim() || null,
        town: String(form.get("new_town") ?? "").trim() || null,
        postcode: String(form.get("new_postcode") ?? "").trim() || null,
        contact_name: String(form.get("new_contact_name") ?? "").trim() || null,
        contact_email: String(form.get("new_contact_email") ?? "").trim() || null,
        contact_number: String(form.get("new_contact_number") ?? "").trim() || null,
        // The job's site address doubles as the client's default site, so
        // the office only types it once (see "Where and when").
        site_address1: site1 ?? prefill?.new_site_address1?.trim() ?? null,
        site_address2: site2 ?? prefill?.new_site_address2?.trim() ?? null,
        site_town: town ?? prefill?.new_site_town?.trim() ?? null,
        site_postcode: postcode ?? prefill?.new_site_postcode?.trim() ?? null,
        payment_terms_days: form.get("new_payment_terms_days")
          ? Number(form.get("new_payment_terms_days"))
          : pt,
        default_vat_exempt: form.get("new_default_vat_exempt") === "on",
        notes: String(form.get("new_notes") ?? "").trim() || null,
        is_active: true,
      });

      if (createErr || !newRow) {
        setPending(false);
        setError(createErr ?? "Could not create client");
        return;
      }
      clientId = newRow.id;
      if (!site1) site1 = newRow.site_address1 ?? newRow.address1 ?? null;
      if (!site2) site2 = newRow.site_address2 ?? newRow.address2 ?? null;
      if (!town) town = newRow.site_town ?? newRow.town ?? null;
      if (!postcode) postcode = newRow.site_postcode ?? newRow.postcode ?? null;
      if (pt == null && newRow.payment_terms_days != null) {
        pt = newRow.payment_terms_days;
      }
    } else if (!clientId && clientQuery.trim()) {
      const customerName = clientQuery.trim();
      const { data: newRow, error: createErr } = await createClient({
        company_name: customerName,
        contact_name: customerName,
        address1: site1,
        address2: site2,
        town,
        postcode,
        site_address1: site1,
        site_address2: site2,
        site_town: town,
        site_postcode: postcode,
        payment_terms_days: pt,
        is_active: true,
      });

      if (createErr || !newRow) {
        setPending(false);
        setError(createErr ?? "Could not create customer");
        return;
      }

      clientId = newRow.id;
    }

    if (!clientId) {
      setPending(false);
      setError("Enter a customer name, select a saved client, or add a new one.");
      return;
    }

    const po = String(form.get("custom_po_number") ?? "").trim() || null;
    const legacyRef = String(form.get("legacy_ref") ?? "").trim() || null;

    const { data, error: err } = await createJob({
      client_id: clientId,
      title,
      description,
      job_type,
      assigned_engineer_membership_id: assigned || null,
      date_onsite,
      time_onsite,
      site_address1: site1,
      site_address2: site2,
      site_town: town,
      site_postcode: postcode,
      labour_charge,
      vat_rate,
      payment_terms_days: pt,
      status: "open",
      custom_po_number: po,
      legacy_ref: legacyRef,
    });

    if (err || !data) {
      setPending(false);
      setError(err ?? "Could not create job");
      return;
    }

    const materialRows = materials
      .map((m) => ({
        description: m.description.trim(),
        quantity: m.quantity.trim() === "" ? 1 : Number(m.quantity),
        unit_price: m.unit_price.trim() === "" ? 0 : Number(m.unit_price),
      }))
      .filter((m) => m.description);
    if (materialRows.length > 0) {
      const { error: materialsErr } = await replaceJobInvoiceMaterials(
        data.id,
        materialRows,
      );
      if (materialsErr) {
        // The job itself was created fine — don't block navigation over
        // this, but leave a trail since the office won't otherwise know
        // the line items didn't save.
        console.error("Could not save job line items:", materialsErr);
      }
    }

    // Leave `pending` true on success: the button stays on "Creating job…"
    // until the navigation lands, so a slow route change can't look like a
    // no-op (and invite a second click that would duplicate the job/client).
    // createJob already revalidates /jobs, so no router.refresh() is needed.
    router.push(`/jobs/${data.id}`);
  }

  const hasExtraClientDetail = Boolean(
    prefill?.new_contact_name ||
      prefill?.new_address1 ||
      prefill?.new_town ||
      prefill?.new_postcode ||
      prefill?.new_notes,
  );
  const hasPricingPrefill = Boolean(
    prefill?.labour_charge != null ||
      prefill?.vat_rate != null ||
      (prefill?.materials?.length ?? 0) > 0,
  );
  const hasReferencePrefill = Boolean(
    prefill?.custom_po_number || prefill?.legacy_ref,
  );

  return (
    <form onSubmit={handleSubmit} className="mt-8 max-w-2xl space-y-6">
      {/* 1 — Client */}
      <Step number={1} title="Who is the job for?">
        <div ref={wrapRef} className="relative">
          <input
            type="text"
            autoComplete="off"
            aria-label="Client"
            value={clientQuery}
            disabled={isNewClient}
            onChange={(e) => {
              setClientQuery(e.target.value);
              setSelectedClientId(null);
              setDropdownOpen(e.target.value.trim().length >= 2);
            }}
            onFocus={() => {
              if (!isNewClient && clientQuery.trim().length >= 2) {
                setDropdownOpen(true);
              }
            }}
            className={`${inputCls} disabled:bg-slate-100`}
            placeholder="Start typing a client or customer name…"
          />
          {suggestionsLoading && !isNewClient && (
            <p className="mt-1 text-xs text-slate-500">Searching…</p>
          )}
          {dropdownOpen && !isNewClient && suggestions.length > 0 && (
            <ul
              className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg"
              role="listbox"
            >
              {suggestions.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="w-full px-3 py-2 text-left hover:bg-slate-50"
                    onMouseDown={(ev) => ev.preventDefault()}
                    onClick={() => selectExistingClient(c)}
                  >
                    <span className="font-medium text-slate-900">
                      {c.company_name}
                    </span>
                    {c.contact_name ? (
                      <span className="ml-2 text-slate-500">
                        · {c.contact_name}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!isNewClient && (
            <p className="mt-1.5 text-xs text-slate-500">
              {selectedClientId
                ? "✓ Existing client selected — their site address has been filled in below."
                : "Pick a saved client from the list. If they aren’t listed, just keep typing their name (a homeowner is fine) and they’ll be saved with this job."}
            </p>
          )}
          <div className="mt-2">
            {isNewClient ? (
              <button
                type="button"
                className="text-sm font-medium text-slate-600 underline-offset-2 hover:underline"
                onClick={() => {
                  setIsNewClient(false);
                  setClientQuery("");
                }}
              >
                ← Search saved clients instead
              </button>
            ) : (
              <button
                type="button"
                className="text-sm font-medium text-slate-600 underline-offset-2 hover:underline"
                onClick={() => {
                  startNewClient();
                  setClientQuery("");
                }}
              >
                + Add a new client with full details
              </button>
            )}
          </div>
        </div>

        {isNewClient && (
          <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/80 p-4">
            <Field label="Company or customer name" required>
              <input
                name="new_company_name"
                required
                defaultValue={prefill?.new_company_name?.trim() ?? clientQuery}
                className={inputCls}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Phone">
                <input
                  name="new_contact_number"
                  type="tel"
                  defaultValue={prefill?.new_contact_number ?? ""}
                  className={inputCls}
                />
              </Field>
              <Field label="Email">
                <input
                  name="new_contact_email"
                  type="email"
                  defaultValue={prefill?.new_contact_email ?? ""}
                  className={inputCls}
                />
              </Field>
            </div>
            <Collapsible
              title="More client details"
              hint="contact name, billing address, payment terms, notes"
              defaultOpen={hasExtraClientDetail}
            >
              <div className="space-y-4">
                <Field label="Contact name">
                  <input
                    name="new_contact_name"
                    defaultValue={prefill?.new_contact_name ?? ""}
                    className={inputCls}
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Billing address line 1">
                    <input
                      name="new_address1"
                      defaultValue={prefill?.new_address1 ?? ""}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Billing address line 2">
                    <input
                      name="new_address2"
                      defaultValue={prefill?.new_address2 ?? ""}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Town">
                    <input
                      name="new_town"
                      defaultValue={prefill?.new_town ?? ""}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Postcode">
                    <input
                      name="new_postcode"
                      defaultValue={prefill?.new_postcode ?? ""}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Payment terms (days)">
                    <input
                      name="new_payment_terms_days"
                      type="number"
                      min={0}
                      defaultValue={
                        prefill?.new_payment_terms_days != null
                          ? String(prefill.new_payment_terms_days)
                          : ""
                      }
                      className={inputCls}
                    />
                  </Field>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="new_default_vat_exempt"
                    name="new_default_vat_exempt"
                    type="checkbox"
                    className="rounded border-slate-300"
                  />
                  <label
                    htmlFor="new_default_vat_exempt"
                    className="text-sm text-slate-700"
                  >
                    VAT exempt by default
                  </label>
                </div>
                <Field label="Notes">
                  <textarea
                    name="new_notes"
                    rows={2}
                    defaultValue={prefill?.new_notes ?? ""}
                    className={inputCls}
                  />
                </Field>
              </div>
            </Collapsible>
          </div>
        )}
      </Step>

      {/* 2 — What */}
      <Step number={2} title="What needs doing?">
        <Field label="Job title" required>
          <input
            name="title"
            required
            placeholder="e.g. Blocked drain at rear of property"
            defaultValue={prefill?.title ?? ""}
            className={inputCls}
          />
        </Field>
        <Field
          label="Details"
          hint="Anything the engineer should know before arriving — access, problem reported, contact on site."
        >
          <textarea
            name="description"
            rows={4}
            defaultValue={prefill?.description ?? ""}
            className={inputCls}
          />
        </Field>
      </Step>

      {/* 3 — Where / when / who */}
      <Step number={3} title="Where, when and who?">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Site address line 1">
            <input
              name="site_address1"
              value={siteAddress1}
              onChange={(e) => setSiteAddress1(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Site address line 2">
            <input
              name="site_address2"
              value={siteAddress2}
              onChange={(e) => setSiteAddress2(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Town">
            <input
              name="site_town"
              value={siteTown}
              onChange={(e) => setSiteTown(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Postcode">
            <input
              name="site_postcode"
              value={sitePostcode}
              onChange={(e) => setSitePostcode(e.target.value)}
              className={inputCls}
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date">
            <input
              name="date_onsite"
              type="date"
              defaultValue={prefill?.date_onsite ?? ""}
              className={inputCls}
            />
          </Field>
          <Field label="Time">
            <input
              name="time_onsite"
              type="time"
              defaultValue={normalizeTimeOnsite(prefill?.time_onsite).value ?? ""}
              className={inputCls}
            />
          </Field>
        </div>
        <Field label="Assign to engineer">
          <select
            name="assigned_engineer_membership_id"
            value={engineerId}
            onChange={(e) => setEngineerId(e.target.value)}
            className={inputCls}
          >
            <option value="">Not assigned yet</option>
            {engineers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name ?? u.id}
              </option>
            ))}
          </select>
        </Field>
        {engineerId ? (
          <p className="text-xs text-slate-500">
            The job will appear on this engineer’s phone app as soon as it’s
            created.
          </p>
        ) : (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
            Engineers only see jobs assigned to them in the mobile app. Until
            you assign someone, this job won’t appear on any phone.
          </p>
        )}
      </Step>

      {/* 4 — Optional bits */}
      <Step number={4} title="Pricing and references" optional>
        <Collapsible
          title="Add pricing now"
          hint="optional — you can price the job later, once the work is done"
          defaultOpen={hasPricingPrefill}
        >
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={`${labourLabel} charge (£)`}>
                <input
                  name="labour_charge"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Leave blank if not priced yet"
                  defaultValue={
                    prefill?.labour_charge != null
                      ? String(prefill.labour_charge)
                      : ""
                  }
                  className={inputCls}
                />
              </Field>
              <Field label="VAT rate (%)">
                <input
                  name="vat_rate"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Blank = your default rate"
                  defaultValue={
                    prefill?.vat_rate != null ? String(prefill.vat_rate) : ""
                  }
                  className={inputCls}
                />
              </Field>
              <Field label="Payment terms (days)">
                <input
                  name="payment_terms_days"
                  type="number"
                  min="0"
                  value={paymentTermsDays}
                  onChange={(e) => setPaymentTermsDays(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>
            <div>
              <p className="text-sm font-medium text-slate-700">
                Itemised lines
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Only if the job is made up of separate priced items. Leave
                the unit price blank for anything you still need to price.
              </p>
              <div className="mt-2 space-y-2">
                {materials.map((m, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2">
                    <input
                      className="col-span-6 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                      placeholder="Item"
                      aria-label="Item"
                      value={m.description}
                      onChange={(e) =>
                        setMaterials((list) =>
                          list.map((row, i) =>
                            i === idx
                              ? { ...row, description: e.target.value }
                              : row,
                          ),
                        )
                      }
                    />
                    <input
                      className="col-span-2 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                      placeholder="Qty"
                      aria-label="Quantity"
                      type="number"
                      min="0"
                      step="0.01"
                      value={m.quantity}
                      onChange={(e) =>
                        setMaterials((list) =>
                          list.map((row, i) =>
                            i === idx
                              ? { ...row, quantity: e.target.value }
                              : row,
                          ),
                        )
                      }
                    />
                    <input
                      className="col-span-3 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                      placeholder="Unit price"
                      aria-label="Unit price"
                      type="number"
                      min="0"
                      step="0.01"
                      value={m.unit_price}
                      onChange={(e) =>
                        setMaterials((list) =>
                          list.map((row, i) =>
                            i === idx
                              ? { ...row, unit_price: e.target.value }
                              : row,
                          ),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="col-span-1 rounded-md border border-red-200 bg-white px-2 text-red-700 hover:bg-red-50"
                      onClick={() =>
                        setMaterials((list) => list.filter((_, i) => i !== idx))
                      }
                      title="Remove line"
                      aria-label="Remove line"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="mt-2 rounded-md border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100"
                onClick={() =>
                  setMaterials((list) => [
                    ...list,
                    { description: "", quantity: "1", unit_price: "" },
                  ])
                }
              >
                + Add line
              </button>
            </div>
          </div>
        </Collapsible>

        <Collapsible
          title="Client PO number / old job number"
          hint="optional"
          defaultOpen={hasReferencePrefill}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Client PO number">
              <input
                name="custom_po_number"
                autoComplete="off"
                placeholder="Client purchase order"
                defaultValue={prefill?.custom_po_number ?? ""}
                className={inputCls}
              />
            </Field>
            <Field
              label="Old system job number"
              hint="Only for jobs moved over from another system. A new job number is always assigned automatically."
            >
              <input
                name="legacy_ref"
                autoComplete="off"
                defaultValue={prefill?.legacy_ref ?? ""}
                className={inputCls}
              />
            </Field>
          </div>
        </Collapsible>
      </Step>

      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {pending ? "Creating job…" : "Create job"}
        </button>
      </div>
    </form>
  );
}

const inputCls =
  "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm";

function Step({
  number,
  title,
  optional = false,
  children,
}: {
  number: number;
  title: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4">
      <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
          {number}
        </span>
        {title}
        {optional ? (
          <span className="text-xs font-normal text-slate-500">(optional)</span>
        ) : null}
      </h2>
      <div className="space-y-4 pl-8">{children}</div>
    </section>
  );
}

function Field({
  label,
  hint,
  required = false,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-700">
        {label}
        {required ? <span className="text-red-600"> *</span> : null}
      </label>
      {hint ? <p className="mt-0.5 text-xs text-slate-500">{hint}</p> : null}
      {children}
    </div>
  );
}

function Collapsible({
  title,
  hint,
  defaultOpen,
  children,
}: {
  title: string;
  hint?: string;
  defaultOpen: boolean;
  children: React.ReactNode;
}) {
  // Closed <details> content stays in the DOM, so these inputs still submit.
  return (
    <details
      open={defaultOpen}
      className="rounded-lg border border-slate-200 bg-white px-4 py-3"
    >
      <summary className="cursor-pointer text-sm font-medium text-slate-800">
        {title}
        {hint ? (
          <span className="ml-2 text-xs font-normal text-slate-500">{hint}</span>
        ) : null}
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

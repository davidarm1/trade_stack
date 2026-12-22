import { requirePlatformAdmin } from "@/lib/platform-admin";
import {
  TICKET_STATUSES,
  formatTicketReference,
  ticketCategoryLabel,
} from "@/lib/support-tickets";
import { TicketReplyForm } from "./ticket-reply-form";
import { TicketStatusForm } from "./ticket-status-form";

export const dynamic = "force-dynamic";

export default async function AdminSupportPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { admin } = await requirePlatformAdmin();
  const { status } = await searchParams;
  const filter = TICKET_STATUSES.some((s) => s.value === status) ? status : "";

  let query = admin
    .from("support_tickets")
    .select(
      "id, ticket_number, source, contact_name, contact_email, category, subject, message, status, created_at, tenants(name)",
    )
    .order("created_at", { ascending: false })
    .limit(100);
  if (filter) query = query.eq("status", filter);
  const { data: tickets, error } = await query;

  // Replies and internal notes (empty if the messages table isn't created yet).
  const ids = (tickets ?? []).map((t) => t.id as string);
  const { data: allMessages } = ids.length
    ? await admin
        .from("support_ticket_messages")
        .select("id, ticket_id, kind, body, created_at")
        .in("ticket_id", ids)
        .order("created_at", { ascending: true })
    : { data: [] };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Support tickets</h2>
        <p className="mt-1 text-sm text-slate-600">
          Raised from inside the web app or mobile app. Reply by email to the contact address.
        </p>
      </div>
      <form className="flex gap-2" method="GET">
        <select
          name="status"
          defaultValue={filter}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All statuses</option>
          {TICKET_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        <button type="submit" className="rounded-md border border-slate-300 px-3 py-2 text-sm">
          Filter
        </button>
      </form>
      {error ? <p className="text-sm text-red-600">{error.message}</p> : null}
      <div className="space-y-3">
        {(tickets ?? []).map((t) => {
          const tenant = t.tenants as unknown as { name?: string } | null;
          const ref = formatTicketReference(t.ticket_number as number);
          return (
            <div key={t.id as string} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">
                    {ref} · {String(t.subject)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {String(tenant?.name ?? "—")} · {String(t.contact_name)} ·{" "}
                    <a className="underline" href={`mailto:${String(t.contact_email)}?subject=${encodeURIComponent(`Re: [${ref}] ${String(t.subject)}`)}`}>
                      {String(t.contact_email)}
                    </a>{" "}
                    · {ticketCategoryLabel(String(t.category))} · {String(t.source)} ·{" "}
                    {new Date(String(t.created_at)).toLocaleString("en-GB")}
                  </p>
                </div>
                <TicketStatusForm id={t.id as string} status={String(t.status)} />
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{String(t.message)}</p>
              {(allMessages ?? [])
                .filter((m) => m.ticket_id === t.id)
                .map((m) => (
                  <div
                    key={m.id as string}
                    className={`mt-3 rounded-md border px-3 py-2 text-sm ${
                      m.kind === "note"
                        ? "border-amber-200 bg-amber-50 text-amber-900"
                        : m.kind === "customer"
                          ? "border-slate-200 bg-slate-50 text-slate-800"
                          : "border-sky-200 bg-sky-50 text-sky-900"
                    }`}
                  >
                    <p className="text-xs font-medium">
                      {m.kind === "note" ? "Internal note" : m.kind === "customer" ? "Customer reply" : "Reply sent"} ·{" "}
                      {new Date(String(m.created_at)).toLocaleString("en-GB")}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap">{String(m.body)}</p>
                  </div>
                ))}
              <TicketReplyForm ticketId={t.id as string} />
            </div>
          );
        })}
        {(tickets ?? []).length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            No tickets.
          </p>
        ) : null}
      </div>
    </div>
  );
}

import { redirect } from "next/navigation";
import { SupportTicketForm } from "@/components/support-ticket-form";
import { SupportTicketReplyForm } from "@/components/support-ticket-reply-form";
import { createClient } from "@/lib/supabase/server";
import {
  formatTicketReference,
  ticketCategoryLabel,
  ticketStatusLabel,
} from "@/lib/support-tickets";

export const dynamic = "force-dynamic";

export default async function SupportPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("users")
    .select("name, email")
    .eq("id", user.id)
    .maybeSingle();

  // RLS: your own tickets, plus the whole company's if you're an owner/office.
  const { data: tickets } = await supabase
    .from("support_tickets")
    .select("id, ticket_number, contact_name, category, subject, message, status, created_at")
    .order("created_at", { ascending: false })
    .limit(50);

  // RLS only returns replies (never internal notes) on tickets you can see.
  const ticketIds = (tickets ?? []).map((t) => t.id as string);
  const { data: replies } = ticketIds.length
    ? await supabase
        .from("support_ticket_messages")
        .select("id, ticket_id, kind, author_user_id, body, created_at")
        .in("ticket_id", ticketIds)
        .order("created_at", { ascending: true })
    : { data: [] };

  return (
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">Support</h1>
      <p className="mt-1 text-sm text-slate-600">
        Raise a ticket and we&apos;ll reply by email. Tickets can only be sent from inside Trade Stack.
      </p>

      <SupportTicketForm
        initialName={String(profile?.name ?? "")}
        initialEmail={String(profile?.email ?? user.email ?? "")}
      />

      <h2 className="mt-10 text-lg font-semibold text-slate-900">Your tickets</h2>
      <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-slate-700">Ref</th>
              <th className="px-4 py-3 text-left font-medium text-slate-700">Subject</th>
              <th className="px-4 py-3 text-left font-medium text-slate-700">Raised by</th>
              <th className="px-4 py-3 text-left font-medium text-slate-700">Status</th>
              <th className="px-4 py-3 text-left font-medium text-slate-700">Sent</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(tickets ?? []).length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No tickets yet.
                </td>
              </tr>
            ) : (
              (tickets ?? []).map((t) => (
                <tr key={t.id as string}>
                  <td className="px-4 py-3 tabular-nums text-slate-700">
                    {formatTicketReference(t.ticket_number as number)}
                  </td>
                  <td className="px-4 py-3 text-slate-900">
                    <details>
                      <summary className="cursor-pointer">
                        {String(t.subject)}
                        {(replies ?? []).some((r) => r.ticket_id === t.id && r.kind === "reply") ? (
                          <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-xs text-sky-800">
                            Reply from support
                          </span>
                        ) : null}
                      </summary>
                      <p className="mt-2 whitespace-pre-wrap text-slate-700">{String(t.message)}</p>
                      {(replies ?? [])
                        .filter((r) => r.ticket_id === t.id)
                        .map((r) => {
                          const fromSupport = r.kind === "reply";
                          const mine = r.author_user_id === user.id;
                          return (
                            <div
                              key={r.id as string}
                              className={`mt-2 rounded-md border px-3 py-2 ${
                                fromSupport
                                  ? "border-sky-200 bg-sky-50 text-sky-900"
                                  : "border-slate-200 bg-slate-50 text-slate-800"
                              }`}
                            >
                              <p className="text-xs font-medium">
                                {fromSupport ? "Trade Stack support" : mine ? "You" : "A colleague"} ·{" "}
                                {new Date(String(r.created_at)).toLocaleString("en-GB")}
                              </p>
                              <p className="mt-1 whitespace-pre-wrap">{String(r.body)}</p>
                            </div>
                          );
                        })}
                      <SupportTicketReplyForm ticketId={t.id as string} />
                    </details>
                    <span className="block text-xs text-slate-500">
                      {ticketCategoryLabel(String(t.category))}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{String(t.contact_name)}</td>
                  <td className="px-4 py-3 text-slate-700">{ticketStatusLabel(String(t.status))}</td>
                  <td className="px-4 py-3 text-slate-700">
                    {new Date(String(t.created_at)).toLocaleDateString("en-GB")}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

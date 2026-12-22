import { redirect } from "next/navigation";
import { SupportTicketForm } from "@/components/support-ticket-form";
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
    .select("id, ticket_number, contact_name, category, subject, status, created_at")
    .order("created_at", { ascending: false })
    .limit(50);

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
                    {String(t.subject)}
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

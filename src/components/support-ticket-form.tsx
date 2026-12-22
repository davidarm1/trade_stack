"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { TICKET_CATEGORIES } from "@/lib/support-tickets";

const inputClass =
  "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm";

/** Ticket form shared by the dashboard (cookie session) and the mobile hand-off page (`token`). */
export function SupportTicketForm({
  initialName,
  initialEmail,
  token,
}: {
  initialName: string;
  initialEmail: string;
  token?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [reference, setReference] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(e.currentTarget);
    try {
      const res = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          contactName: form.get("contactName"),
          contactEmail: form.get("contactEmail"),
          category: form.get("category"),
          subject: form.get("subject"),
          message: form.get("message"),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { reference?: string; error?: string };
      if (!res.ok || !json.reference) {
        setError(json.error ?? "Could not send your ticket. Please try again.");
        return;
      }
      setReference(json.reference);
      router.refresh();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  if (reference) {
    return (
      <div className="mt-6 max-w-2xl rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
        <p className="font-semibold">Ticket {reference} sent.</p>
        <p className="mt-1">
          We&apos;ll reply by email to the address you gave. Quote {reference} if you need to chase it.
        </p>
        <button
          type="button"
          onClick={() => setReference(null)}
          className="mt-3 text-sm font-medium underline"
        >
          Raise another ticket
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 max-w-2xl space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-slate-700" htmlFor="st-name">Your name</label>
          <input id="st-name" name="contactName" required defaultValue={initialName} className={inputClass} />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700" htmlFor="st-email">Reply-to email</label>
          <input id="st-email" name="contactEmail" type="email" required defaultValue={initialEmail} className={inputClass} />
        </div>
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700" htmlFor="st-category">What is it about?</label>
        <select id="st-category" name="category" defaultValue="question" className={`${inputClass} bg-white`}>
          {TICKET_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700" htmlFor="st-subject">Subject</label>
        <input id="st-subject" name="subject" required minLength={3} maxLength={150} className={inputClass} />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700" htmlFor="st-message">Details</label>
        <textarea
          id="st-message"
          name="message"
          required
          minLength={10}
          maxLength={5000}
          rows={6}
          placeholder="What were you doing, and what happened? Include the job or client name if relevant."
          className={inputClass}
        />
      </div>
      {error && (
        <p className="text-sm text-red-600" role="alert">{error}</p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
      >
        {pending ? "Sending…" : "Send ticket"}
      </button>
    </form>
  );
}

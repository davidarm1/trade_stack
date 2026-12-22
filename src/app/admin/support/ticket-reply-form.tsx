"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addTicketMessage } from "./actions";

export function TicketReplyForm({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function send() {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await addTicketMessage(ticketId, body, internal);
        if (res.ok) {
          setBody("");
          setMessage({ text: internal ? "Note added." : "Reply sent by email.", ok: true });
          router.refresh();
        } else {
          setMessage({ text: res.error, ok: false });
        }
      } catch {
        setMessage({ text: "Could not send. Reload the page and try again.", ok: false });
      }
    });
  }

  return (
    <div className="mt-3 space-y-2">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={3}
        placeholder={internal ? "Internal note (customer never sees this)" : "Reply to the customer (sent by email)"}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={send}
          disabled={pending || !body.trim()}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {pending ? "Sending…" : internal ? "Add note" : "Send reply"}
        </button>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
          Internal note only
        </label>
        {message && (
          <span className={`text-xs ${message.ok ? "text-emerald-700" : "text-red-600"}`} role="status">
            {message.text}
          </span>
        )}
      </div>
    </div>
  );
}

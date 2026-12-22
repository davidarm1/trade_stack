"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { TICKET_STATUSES, ticketStatusLabel } from "@/lib/support-tickets";
import { setTicketStatus } from "./actions";

export function TicketStatusForm({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [value, setValue] = useState(status);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await setTicketStatus(id, value);
        if (res.ok) {
          setMessage({ text: `Saved: ${ticketStatusLabel(value)}`, ok: true });
          router.refresh();
        } else {
          setMessage({ text: res.error, ok: false });
        }
      } catch {
        setMessage({ text: "Could not save. Reload the page and try again.", ok: false });
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <select
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
        >
          {TICKET_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={save}
          disabled={pending || value === status}
          className="rounded-md border border-slate-300 px-2 py-1 text-sm disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
      {message && (
        <p className={`text-xs ${message.ok ? "text-emerald-700" : "text-red-600"}`} role="status">
          {message.text}
        </p>
      )}
    </div>
  );
}

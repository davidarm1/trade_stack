"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendQuote } from "@/actions/quote-send";

export function SendQuote({ quoteId, email }: { quoteId: string; email: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function send() {
    if (!window.confirm(`Email the saved quote to ${email}?`)) return;
    setBusy(true);
    setMsg(null);
    const { error } = await sendQuote(quoteId);
    setBusy(false);
    setMsg(error ?? "Quote sent.");
    router.refresh();
  }

  return (
    <div className="mt-4">
      <button type="button" disabled={busy || !email} onClick={() => void send()} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {busy ? "Sending..." : "Email quote to customer"}
      </button>
      {!email ? <p className="mt-1 text-xs text-slate-500">Add a customer email and save to enable.</p> : null}
      {msg ? <p className="mt-1 text-sm text-slate-700">{msg}</p> : null}
    </div>
  );
}

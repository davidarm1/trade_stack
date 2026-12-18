"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { recordPayment } from "@/actions/payment-records";

export function RecordPayment({ jobId, balance }: { jobId: string; balance: number }) {
  const router = useRouter();
  const [amount, setAmount] = useState(balance.toFixed(2));
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState("Bank transfer");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const field = "mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm";

  async function save() {
    setBusy(true);
    setMsg(null);
    const res = await recordPayment({ jobId, amount: Number(amount), paidOn, method });
    setBusy(false);
    if (res.error) return setMsg(res.error);
    setMsg(res.balance ? `Part payment saved. ${res.balance.toFixed(2)} still to pay.` : "Paid in full.");
    if (res.balance) setAmount(res.balance.toFixed(2));
    router.refresh();
  }

  return (
    <section className="mt-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-slate-900">Record a payment</h2>
      <p className="text-xs text-slate-500">Outstanding: {balance.toFixed(2)}</p>
      <div className="mt-2 flex flex-wrap items-end gap-3 text-xs text-slate-600">
        <label>Amount<input className={field} type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label>Date received<input className={field} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></label>
        <label>Method
          <select className={field} value={method} onChange={(e) => setMethod(e.target.value)}>
            {["Bank transfer", "Cash", "Card", "Cheque", "Other"].map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <button type="button" disabled={busy} onClick={() => void save()} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
          {busy ? "Saving..." : "Save payment"}
        </button>
      </div>
      {msg ? <p className="mt-2 text-sm text-slate-700">{msg}</p> : null}
    </section>
  );
}

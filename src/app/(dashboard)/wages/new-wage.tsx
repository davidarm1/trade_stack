"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createWageRecord } from "@/actions/wage-records";

export function NewWage({ people }: { people: { id: string; name: string | null }[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = "mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const num = (k: string) => Number(form.get(k) || 0);
    setBusy(true);
    const { error } = await createWageRecord({
      membershipId: String(form.get("person") ?? ""),
      periodDate: String(form.get("date") ?? ""),
      hourlyRate: num("rate"),
      baseHours: num("hours"),
      overtimeHours: num("otHours"),
      overtimeRate: num("otRate"),
    });
    setBusy(false);
    setMsg(error ?? "Wage record created.");
    if (!error) {
      formEl.reset();
      router.refresh();
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-600">
      <label>Person
        <select name="person" required className={field}>
          <option value="">Choose</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name ?? p.id}</option>)}
        </select>
      </label>
      <label>Period date<input name="date" type="date" required className={field} /></label>
      <label>Hours<input name="hours" type="number" step="0.01" min="0" required className={field} /></label>
      <label>Rate<input name="rate" type="number" step="0.01" min="0" required className={field} /></label>
      <label>Overtime hours<input name="otHours" type="number" step="0.01" min="0" className={field} /></label>
      <label>Overtime rate<input name="otRate" type="number" step="0.01" min="0" className={field} /></label>
      <button disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
        {busy ? "Saving..." : "Add wage record"}
      </button>
      {msg ? <p className="w-full text-sm text-slate-700">{msg}</p> : null}
    </form>
  );
}

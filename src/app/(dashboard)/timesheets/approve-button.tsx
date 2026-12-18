"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { approveTimesheet } from "@/actions/timesheets";

export function ApproveTimesheetButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function approve() {
    setBusy(true);
    setError(null);
    const { error: err } = await approveTimesheet(id);
    setBusy(false);
    if (err) setError(err);
    else router.refresh();
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void approve()}
        disabled={busy}
        className="rounded-md border border-slate-300 px-3 py-1 text-sm font-medium text-slate-700 disabled:opacity-50"
      >
        {busy ? "Approving..." : "Approve"}
      </button>
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

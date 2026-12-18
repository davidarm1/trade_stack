"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
// Server action (not a React hook) — aliased so the hooks lint rule ignores it.
import { useStockOnVanStock as takeStockOffVan } from "@/actions/van-stock";
import type { StockItem } from "@/types/database";

type JobOption = {
  id: string;
  job_number?: number | null;
  title?: string | null;
  client_name?: string | null;
};

export function UseOnJobForm({
  vehicleId,
  vanStock,
  jobs,
}: {
  vehicleId: string;
  vanStock: Array<{ id: string; quantity: number; stock_item: StockItem | null }>;
  jobs: JobOption[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const rows = vanStock.filter((row) => row.stock_item !== null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(e.currentTarget);

    const { error: err } = await takeStockOffVan({
      vehicleId,
      stockItemId: String(form.get("stock_item_id") ?? ""),
      quantity: Number(form.get("quantity") ?? 0),
      jobId: String(form.get("job_id") ?? ""),
    });

    setPending(false);
    if (err) {
      setError(err);
      return;
    }
    (e.target as HTMLFormElement).reset();
    router.refresh();
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-slate-900">Use on job</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">
          Nothing on this van yet — allocate stock from the store room first.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          <div>
            <label className="block text-sm font-medium text-slate-700">
              Item on van
            </label>
            <select
              name="stock_item_id"
              required
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {rows.map((row) => (
                <option key={row.id} value={row.stock_item!.id}>
                  {row.stock_item!.name} ({row.quantity}{" "}
                  {row.stock_item!.unit ?? "each"} on van)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">
              Quantity
            </label>
            <input
              name="quantity"
              type="number"
              min="0.01"
              step="any"
              required
              className="mt-1 w-full max-w-xs rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">
              Job
            </label>
            <select
              name="job_id"
              required
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.job_number != null ? `#${job.job_number} ` : ""}
                  {job.title ?? "Job"}
                  {job.client_name ? ` — ${job.client_name}` : ""}
                </option>
              ))}
            </select>
          </div>
          {error && (
            <p className="text-sm text-red-600" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {pending ? "Recording…" : "Use on job"}
          </button>
        </form>
      )}
    </div>
  );
}

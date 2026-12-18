"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  applyTravelPayToWage,
  approveWage,
  rejectWage,
  getApprovedTravelHours,
} from "@/actions/wages";
import { formatCurrency } from "@/lib/format-currency";
import { ApprovalBadge } from "./wages-filters";

type WageRowData = {
  id: string;
  period_date?: string | null;
  membership_id?: string | null;
  total_wage?: number | null;
  travel_wage?: number | null;
  approval_status?: string | null;
};

export function WageRow({
  wage,
  userName,
  currencyCode,
}: {
  wage: WageRowData;
  userName: string;
  currencyCode: string;
}) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const [preview, setPreview] = useState<{
    totalHours: number;
    undeterminedCount: number;
    distanceRuleActive: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);

  async function decide(decision: "approve" | "reject") {
    const reason = decision === "reject" ? window.prompt("Reason for rejecting?")?.trim() : "";
    if (decision === "reject" && !reason) return;
    setNotice(null);
    const { error: err } =
      decision === "approve" ? await approveWage(wage.id) : await rejectWage(wage.id, reason!);
    if (err) setNotice(err);
    else router.refresh();
  }

  async function checkHours() {
    if (!wage.membership_id || !periodFrom || !periodTo) return;
    setChecking(true);
    setError(null);
    setPreview(null);
    const { data, error: err } = await getApprovedTravelHours(
      wage.membership_id,
      periodFrom,
      periodTo,
    );
    setChecking(false);
    if (err || data == null) {
      setError(err ?? "Could not total travel hours");
      return;
    }
    setPreview(data);
  }

  async function apply() {
    if (!periodFrom || !periodTo) return;
    setApplying(true);
    setError(null);
    setNotice(null);
    const { data, error: err } = await applyTravelPayToWage(
      wage.id,
      periodFrom,
      periodTo,
    );
    setApplying(false);
    if (err || !data) {
      setError(err ?? "Could not apply travel pay");
      return;
    }
    if (data.undeterminedCount > 0) {
      setNotice(
        `Applied, but ${data.undeterminedCount} visit(s) had a job site postcode that couldn't be located — those hours were included anyway rather than risk underpaying. Worth a manual check.`,
      );
    }
    setExpanded(false);
    setPreview(null);
    router.refresh();
  }

  return (
    <>
      <tr className="hover:bg-slate-50">
        <td className="px-4 py-3 text-slate-700">
          {wage.period_date
            ? new Date(wage.period_date).toLocaleDateString()
            : "—"}
        </td>
        <td className="px-4 py-3 text-slate-700">{userName}</td>
        <td className="px-4 py-3 tabular-nums text-slate-700">
          {wage.total_wage != null
            ? formatCurrency(wage.total_wage, currencyCode)
            : "—"}
        </td>
        <td className="px-4 py-3">
          <ApprovalBadge status={wage.approval_status} />
          {wage.approval_status !== "approved" ? (
            <button type="button" onClick={() => void decide("approve")} className="ml-3 text-sm font-medium text-emerald-700 underline">
              Approve
            </button>
          ) : null}
          {wage.approval_status !== "approved" && wage.approval_status !== "rejected" ? (
            <button type="button" onClick={() => void decide("reject")} className="ml-3 text-sm font-medium text-red-700 underline">
              Reject
            </button>
          ) : null}
        </td>
        <td className="px-4 py-3">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-sm font-medium text-slate-700 underline"
          >
            {expanded ? "Close" : "Travel pay"}
          </button>
        </td>
      </tr>
      {notice && !expanded && (
        <tr>
          <td colSpan={5} className="bg-amber-50 px-4 py-2 text-xs text-amber-900">
            {notice}
          </td>
        </tr>
      )}
      {expanded && (
        <tr>
          <td colSpan={5} className="bg-slate-50 px-4 py-4">
            <div className="max-w-md space-y-3">
              <p className="text-xs text-slate-600">
                Sums <strong>approved</strong> timesheets&apos; travel hours
                for this user in the range below, at their travel_rate, and
                tops up this wage record&apos;s travel_wage + total_wage.
                Current travel pay on this record:{" "}
                {wage.travel_wage != null
                  ? formatCurrency(wage.travel_wage, currencyCode)
                  : "none yet"}
                .
              </p>
              <div className="flex gap-3">
                <div>
                  <label className="block text-xs text-slate-500">From</label>
                  <input
                    type="date"
                    value={periodFrom}
                    onChange={(e) => setPeriodFrom(e.target.value)}
                    className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500">To</label>
                  <input
                    type="date"
                    value={periodTo}
                    onChange={(e) => setPeriodTo(e.target.value)}
                    className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void checkHours()}
                  disabled={!periodFrom || !periodTo || checking}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 disabled:opacity-50"
                >
                  {checking ? "Checking…" : "Preview hours"}
                </button>
                {preview != null && (
                  <span className="text-sm text-slate-700">
                    {preview.totalHours} approved travel hour
                    {preview.totalHours === 1 ? "" : "s"}
                    {preview.distanceRuleActive
                      ? " (distance rule applied)"
                      : " (no distance rule configured — all approved travel hours count)"}
                  </span>
                )}
              </div>
              {preview != null && preview.undeterminedCount > 0 && (
                <p className="text-xs text-amber-700">
                  {preview.undeterminedCount} visit(s) had a job site
                  postcode that couldn&apos;t be located for the distance
                  check — included anyway rather than risk underpaying.
                </p>
              )}
              {error && <p className="text-sm text-red-600">{error}</p>}
              <button
                type="button"
                onClick={() => void apply()}
                disabled={!periodFrom || !periodTo || applying}
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {applying ? "Applying…" : "Apply travel pay to this record"}
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

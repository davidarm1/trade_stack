import { redirect } from "next/navigation";
import { getCurrentUserRole as getRoleForOwnerGate } from "@/lib/tenant";
import { Suspense } from "react";
import { getWages } from "@/actions/wages";
import { getTeamMembersWithMembershipIds } from "@/actions/team";
import { getTenantCurrencyCode } from "@/lib/tenant-currency";
import { WagesFilters } from "./wages-filters";
import { WageRow } from "./wage-row";
import { NewWage } from "./new-wage";

export default async function WagesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | undefined }>;
}) {
  // Owner only (bank details, company settings, wages, staff & roles).
  if ((await getRoleForOwnerGate()) !== "owner") redirect("/dashboard");
  const params = await searchParams;
  const currencyCode = await getTenantCurrencyCode();
  // wages rows are keyed by membership_id, not user id — options must be
  // membership ids too or the filter/name-match below silently miss.
  const team = await getTeamMembersWithMembershipIds();
  const { data: rows, error } = await getWages({
    userId: params.userId,
    periodFrom: params.from,
    periodTo: params.to,
  });

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
        {error}
      </div>
    );
  }

  const userOptions = team.data ?? [];

  return (
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">Wages</h1>
      <p className="mt-1 text-sm text-slate-600">
        Payroll periods and approval workflow.
      </p>

      <Suspense
        fallback={
          <div className="mt-6 h-16 animate-pulse rounded-md bg-slate-100" />
        }
      >
        <WagesFilters userOptions={userOptions} />
      </Suspense>

      <NewWage people={userOptions} />

      <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-slate-700">
                Period
              </th>
              <th className="px-4 py-3 text-left font-medium text-slate-700">
                User
              </th>
              <th className="px-4 py-3 text-left font-medium text-slate-700">
                Total wage
              </th>
              <th className="px-4 py-3 text-left font-medium text-slate-700">
                Approval
              </th>
              <th className="px-4 py-3 text-left font-medium text-slate-700">
                Travel pay
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(rows ?? []).length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-8 text-center text-slate-500"
                >
                  No wage records.
                </td>
              </tr>
            ) : (
              (rows ?? []).map(
                (w: {
                  id: string;
                  period_date?: string | null;
                  membership_id?: string | null;
                  total_wage?: number | null;
                  travel_wage?: number | null;
                  approval_status?: string | null;
                }) => (
                  <WageRow
                    key={w.id}
                    wage={w}
                    userName={
                      userOptions.find((u) => u.id === w.membership_id)?.name ??
                      w.membership_id ??
                      "—"
                    }
                    currencyCode={currencyCode}
                  />
                ),
              )
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

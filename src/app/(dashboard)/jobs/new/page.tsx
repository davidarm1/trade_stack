import Link from "next/link";
import { getAssignableEngineers } from "@/actions/team";
import { getCurrentTenantLabourLabel } from "@/actions/settings";
import { NewJobEntry } from "./new-job-entry";

export default async function NewJobPage() {
  const [engineerRes, labourLabel] = await Promise.all([
    getAssignableEngineers(),
    getCurrentTenantLabourLabel(),
  ]);

  if (engineerRes.error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
        {engineerRes.error}
      </div>
    );
  }

  const engineers = engineerRes.data ?? [];

  return (
    <div>
      <Link
        href="/jobs"
        className="text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        ← Back to jobs
      </Link>
      <h1 className="mt-4 text-2xl font-semibold text-slate-900">New job</h1>
      <p className="mt-1 text-sm text-slate-600">
        Fill in the steps below. Only the client and a job title are needed —
        everything else can be added or changed later.
      </p>
      <NewJobEntry engineers={engineers} labourLabel={labourLabel} />
    </div>
  );
}

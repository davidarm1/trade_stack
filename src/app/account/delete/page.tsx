import Link from "next/link";

export const metadata = {
  title: "Delete your Trade Stack account",
};

const MAILTO =
  "mailto:support@tradestackcloud.co.uk?subject=" +
  encodeURIComponent("Account deletion request");

export default function DeleteAccountPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-10">
      <div className="max-w-2xl rounded-lg border border-slate-200 bg-white p-6 text-slate-800 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">
          Request account and data deletion
        </h1>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
          Trade Stack
        </p>

        <h2 className="mt-4 text-lg font-semibold text-slate-900">How to request deletion</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
          <li>
            Email{" "}
            <a href={MAILTO} className="text-blue-700 underline underline-offset-4">
              support@tradestackcloud.co.uk
            </a>{" "}
            (the link pre-fills the subject &ldquo;Account deletion request&rdquo;).
          </li>
          <li>
            Include the email address of the account you want deleted, and send from that
            address if you can, so we can verify the request.
          </li>
          <li>We will confirm by email once deletion is complete.</li>
        </ol>

        <h2 className="mt-4 text-lg font-semibold text-slate-900">What is deleted</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          <li>Your account (login, name, email address and role).</li>
          <li>
            Your company, if you are its only owner, along with everything in it:
          </li>
          <li className="ml-5 list-[circle]">Jobs, job sheets and completion records</li>
          <li className="ml-5 list-[circle]">Photos, receipts and uploaded files</li>
          <li className="ml-5 list-[circle]">Invoices and quotes</li>
          <li className="ml-5 list-[circle]">Stock, van and vehicle records</li>
        </ul>
        <p className="text-sm text-slate-600">
          Live data is removed within 30 days of the request; copies in backups expire
          within the Supabase backup window.
        </p>

        <h2 className="mt-4 text-lg font-semibold text-slate-900">What is kept</h2>
        <p className="text-sm text-slate-600">
          Nothing of yours is kept once deletion is complete. Other companies&apos; data is
          not affected. If your company has other users, deleting your own account does not
          delete their accounts or the company&apos;s data.
        </p>

        <h2 className="mt-4 text-lg font-semibold text-slate-900">Before you delete</h2>
        <p className="text-sm text-slate-600">
          UK businesses must keep invoice records for 6 years. Export your invoices
          (PDFs) before requesting deletion, because they cannot be recovered afterwards.
        </p>

        <p className="mt-4 text-sm text-slate-600">
          See our{" "}
          <Link href="/privacy" className="text-blue-700 underline underline-offset-4">
            Privacy Policy
          </Link>{" "}
          for more detail.
        </p>
      </div>
    </div>
  );
}

import Link from "next/link";

export default function Privacy() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
      <div className="max-w-2xl rounded-lg border border-slate-200 bg-white p-6 text-slate-800 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">Privacy Policy</h1>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
          Trade Stack — last updated 7 December 2026
        </p>

        <p className="text-sm text-slate-600">
          Trade Stack is a private, subscription-based tool for trade and construction
          companies: it stores your jobs, invoices, stock and staff records. This policy
          describes exactly what data the Trade Stack web app and mobile app collect,
          store, and transmit. We do not sell your data and we do not use it for
          advertising.
        </p>

        <h2 className="text-lg font-semibold text-slate-900">Data we collect</h2>
        <p className="text-sm text-slate-600">
          Trade Stack only stores the data you deliberately enter into the app. The
          categories below are complete — there is no hidden collection, no tracking
          pixels, and no third-party analytics.
        </p>
        <ul className="text-sm text-slate-700">
          <li>
            <strong>Account and identity data</strong> — your name and email address, used
            to create and manage your account and to identify your role (owner, office
            staff, engineer) within a company. Stored in our Supabase database
            (<code>users</code> and <code>memberships</code> records).
          </li>
          <li>
            <strong>Photos you choose to take or upload</strong> — receipt photos (scanned
            with your camera or picked from your photo library) and job-completion photos.
            These are stored on your device temporarily and then uploaded to our server
            (Supabase Storage / <code>job_images</code> and receipt records) so they can
            appear on job sheets and invoices. The app requests camera and photo-library
            access only for this purpose.
          </li>
          <li>
            <strong>Work and company data you enter</strong> — job titles, site addresses,
            client names and contact details, engineer assignments, timesheets, wages,
            stock/van inventory movements, vehicle maintenance notes, quotes, receipts and
            onboarding documents. This data exists only because you typed it in; it is
            stored in the Supabase database for your company (tables such as{" "}
            <code>jobs</code>, <code>job_completions</code>, <code>clients</code>,{" "}
            <code>receipts</code>, <code>timesheets</code>, <code>wages</code>,{" "}
            <code>stock_movements</code>, <code>van_stock</code>,{" "}
            <code>vehicle_maintenance_log</code>).
          </li>
          <li>
            <strong>Authenticator data</strong> — login session tokens, kept in your
            browser cookies and (on mobile) in on-device storage, used only to keep you
            signed in.
          </li>
        </ul>

        <h2 className="text-lg font-semibold text-slate-900">Data we do not collect</h2>
        <ul className="text-sm text-slate-700">
          <li>No precise or coarse location data — site addresses are text you enter; the app never reads GPS coordinates.</li>
          <li>No contacts or friend lists — the app never reads your device&apos;s contact list.</li>
          <li>No device identifiers, browsing history, or usage-for-analytics data.</li>
          <li>No crash-reporting or analytics SDKs; no third-party trackers, advertising, or cookies beyond login session cookies.</li>
        </ul>

        <h2 className="text-lg font-semibold text-slate-900">Where your data lives and how it is shared</h2>
        <p className="text-sm text-slate-600">
          Your data is stored in our own Supabase project and served only to members of
          your company who have the relevant role. Photos and files are served over
          authenticated, signed download links. Data is never shared with third parties
          and is not used for marketing, personalisation, or analytics. Invoice emails
          are sent from our server to the recipients you choose.
        </p>

        <h2 className="text-lg font-semibold text-slate-900">Deleting your data</h2>
        <p className="text-sm text-slate-600">
          You can delete jobs, photos, and records from within the app, and you can ask
          us to delete your account and its data entirely.
        </p>

        <h2 className="text-lg font-semibold text-slate-900">Contact</h2>
        <p className="text-sm text-slate-600">
          Questions about this policy: contact Trade Stack support at{" "}
          <Link href="mailto:support@tradestackcloud.co.uk" className="text-sm text-blue-700 underline underline-offset-4">
            support@tradestackcloud.co.uk
          </Link>
          .
        </p>

        <Link href="/dashboard" className="mt-4 inline-block text-sm font-medium text-slate-700 underline underline-offset-4">
          Back to dashboard
        </Link>
      </div>
    </div>
  );
}

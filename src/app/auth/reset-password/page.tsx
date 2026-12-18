"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const PENDING_PASSWORD_KEY = "tradestack.pendingResetPassword";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "/dashboard";
  const [checking, setChecking] = useState(true);
  const [canReset, setCanReset] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const timeoutRef = useRef<number | null>(null);
  const autoResumeAttemptedRef = useRef(false);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    let settled = false;

    function applySession(hasSession: boolean) {
      if (cancelled || settled) return;
      settled = true;
      if (timeoutRef.current != null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      setCanReset(hasSession);
      setChecking(false);
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) applySession(true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) applySession(true);
    });

    timeoutRef.current = window.setTimeout(() => {
      if (!cancelled && !settled) applySession(false);
    }, 10000);

    return () => {
      cancelled = true;
      if (timeoutRef.current != null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      subscription.unsubscribe();
    };
  }, []);

  async function updatePassword(password: string) {
    setPending(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        const message = error.message || "Could not update password.";
        if (
          /AAL2 session is required to update email or password when MFA is enabled/i.test(
            message,
          )
        ) {
          window.sessionStorage.setItem(PENDING_PASSWORD_KEY, password);
          router.replace(`/auth/mfa-challenge?next=${encodeURIComponent(next)}`);
          router.refresh();
          return;
        }
        window.sessionStorage.removeItem(PENDING_PASSWORD_KEY);
        setFormError(message);
        return;
      }

      window.sessionStorage.removeItem(PENDING_PASSWORD_KEY);
      router.replace(next);
      router.refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    if (checking || !canReset || pending || autoResumeAttemptedRef.current) {
      return;
    }

    const pendingPassword = window.sessionStorage.getItem(PENDING_PASSWORD_KEY);
    if (!pendingPassword) {
      return;
    }

    autoResumeAttemptedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the error before resuming the pending password update
    setFormError(null);
    void updatePassword(pendingPassword);
  }, [checking, canReset, pending]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const form = new FormData(e.currentTarget);
    const password = String(form.get("password") ?? "");
    const confirm = String(form.get("confirm") ?? "");
    if (password.length < 8) {
      setFormError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setFormError("Passwords do not match.");
      return;
    }

    await updatePassword(password);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">New password</h1>
        <p className="mt-1 text-sm text-slate-600">
          Choose a password for your account.
        </p>

        {checking ? (
          <p className="mt-8 text-sm text-slate-600">Verifying link…</p>
        ) : !canReset ? (
          <div className="mt-8 space-y-4">
            <p className="text-sm text-slate-700" role="alert">
              This link is invalid or has expired. Request a new reset email.
            </p>
            <Link
              href="/forgot-password"
              className="inline-block text-sm font-medium text-slate-900 underline"
            >
              Forgot password
            </Link>
          </div>
        ) : pending ? (
          <p className="mt-8 text-sm text-slate-600">Saving your new password…</p>
        ) : (
          <form
            method="post"
            onSubmit={handleSubmit}
            className="mt-8 space-y-4"
          >
            <div>
              <label
                htmlFor="password"
                className="block text-sm font-medium text-slate-700"
              >
                New password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="confirm"
                className="block text-sm font-medium text-slate-700"
              >
                Confirm password
              </label>
              <input
                id="confirm"
                name="confirm"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>
            {formError && (
              <p className="text-sm text-red-600" role="alert">
                {formError}
              </p>
            )}
            <button
              type="submit"
              disabled={pending}
              className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {pending ? "Saving…" : "Update password"}
            </button>
          </form>
        )}

        <p className="mt-8 text-center text-sm text-slate-600">
          <Link href="/login" className="font-medium text-slate-900 underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
          <p className="text-sm text-slate-600">Loading…</p>
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}

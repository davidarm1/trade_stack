"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { parsePayTab, type PayTab } from "@/lib/jobs-payment-buckets";

type Props = {
  todayCount: number;
  todayTotal: string;
  pastDueCount: number;
  pastDueValue: string;
  weekCount: number;
  weekTotal: string;
  futureCount: number;
  futureTotal: string;
  todoCount: number;
  todoTotal: string;
  outstandingCount: number;
  outstandingTotal: string;
  overdueCount: number;
  overdueTotal: string;
};

function buildHref(
  status: string,
  range: "today" | "week" | "future" | "pastdue",
  pay: PayTab,
  q: string,
) {
  const p = new URLSearchParams();
  p.set("range", range);
  p.set("pay", pay);
  if (status) p.set("status", status);
  if (q.trim()) p.set("q", q.trim());
  return `/jobs?${p.toString()}`;
}

function labelWithTotal(label: string, count: number, total: string) {
  return `${label} (${count})${count > 0 ? ` ${total}` : ""}`;
}

export function JobsTableTabs({
  todayCount,
  todayTotal,
  pastDueCount,
  pastDueValue,
  weekCount,
  weekTotal,
  futureCount,
  futureTotal,
  todoCount,
  todoTotal,
  outstandingCount,
  outstandingTotal,
  overdueCount,
  overdueTotal,
}: Props) {
  const searchParams = useSearchParams();
  const status = searchParams.get("status") ?? "";
  const rawRange = searchParams.get("range");
  const range: "today" | "week" | "future" | "pastdue" =
    rawRange === "today"
      ? "today"
      : rawRange === "future"
        ? "future"
        : rawRange === "pastdue"
          ? "pastdue"
          : "week";
  const pay = parsePayTab(searchParams.get("pay") ?? undefined);
  const q = searchParams.get("q") ?? "";

  const segment = "inline-flex flex-wrap rounded-lg bg-slate-200/80 p-0.5";
  const base = "rounded-md px-2.5 py-1.5 text-sm transition-colors";
  // One look for "this is the selected tab"; colour only hints at urgency when it isn't.
  const selected = "bg-white font-semibold text-slate-900 shadow-sm ring-1 ring-slate-300";
  const idle = "font-medium text-slate-600 hover:bg-white/60 hover:text-slate-900";

  return (
    <div className="space-y-2 border-b border-slate-200 bg-slate-50 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-20 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Schedule
        </span>
        <div className={segment} role="group" aria-label="Job date range">
          <Link
            href={buildHref(status, "today", "work", q)}
            aria-current={range === "today" && pay === "work" ? "page" : undefined}
            className={`${base} ${range === "today" && pay === "work" ? selected : idle}`}
          >
            {labelWithTotal("Today", todayCount, todayTotal)}
          </Link>
          <Link
            href={buildHref(status, "week", "work", q)}
            aria-current={range === "week" && pay === "work" ? "page" : undefined}
            className={`${base} ${range === "week" && pay === "work" ? selected : idle}`}
          >
            {labelWithTotal("This week", weekCount, weekTotal)}
          </Link>
          <Link
            href={buildHref(status, "pastdue", "work", q)}
            aria-current={range === "pastdue" && pay === "work" ? "page" : undefined}
            className={`${base} ${
              range === "pastdue" && pay === "work"
                ? selected
                : pastDueCount > 0
                  ? "font-medium text-red-600 hover:bg-white/60 hover:text-red-800"
                  : idle
            }`}
          >
            {labelWithTotal("Past due", pastDueCount, pastDueValue)}
          </Link>
          <Link
            href={buildHref(status, "future", "work", q)}
            aria-current={range === "future" && pay === "work" ? "page" : undefined}
            className={`${base} ${range === "future" && pay === "work" ? selected : idle}`}
          >
            {labelWithTotal("Upcoming", futureCount, futureTotal)}
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="w-20 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Payments
        </span>
        <div className={segment} role="group" aria-label="Invoicing and payments">
          <Link
            href={buildHref(status, range, "todo", q)}
            aria-current={pay === "todo" ? "page" : undefined}
            className={`${base} ${pay === "todo" ? selected : idle}`}
          >
            {labelWithTotal("Ready to invoice", todoCount, todoTotal)}
          </Link>
          <Link
            href={buildHref(status, range, "outstanding", q)}
            aria-current={pay === "outstanding" ? "page" : undefined}
            className={`${base} ${pay === "outstanding" ? selected : idle}`}
          >
            {labelWithTotal("Awaiting payment", outstandingCount, outstandingTotal)}
          </Link>
          <Link
            href={buildHref(status, range, "overdue", q)}
            aria-current={pay === "overdue" ? "page" : undefined}
            className={`${base} ${
              pay === "overdue"
                ? selected
                : overdueCount > 0
                  ? "font-medium text-red-600 hover:bg-white/60 hover:text-red-800"
                  : idle
            }`}
          >
            {labelWithTotal("Overdue", overdueCount, overdueTotal)}
          </Link>
        </div>
      </div>
    </div>
  );
}

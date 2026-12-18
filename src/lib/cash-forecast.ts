export type ForecastInvoice = { amountDue: number; dueMs: number | null };
export type ForecastBill = { amount: number; dueDate: string | null };

/** Next-30-days view: what should come in and what has to go out. */
export function cashForecast(args: {
  invoices: ForecastInvoice[];
  bills: ForecastBill[];
  pendingWages: number;
  now: Date;
  days?: number;
}) {
  const nowMs = args.now.getTime();
  const endMs = nowMs + (args.days ?? 30) * 86_400_000;
  const endKey = new Date(endMs).toISOString().slice(0, 10);
  let dueIn = 0;
  let overdueIn = 0;
  let undatedIn = 0;
  for (const i of args.invoices) {
    if (i.dueMs == null) undatedIn += i.amountDue;
    else if (i.dueMs < nowMs) overdueIn += i.amountDue;
    else if (i.dueMs <= endMs) dueIn += i.amountDue;
  }
  // Unpaid bills with no due date are treated as due now.
  const billsOut = args.bills
    .filter((b) => !b.dueDate || b.dueDate.slice(0, 10) <= endKey)
    .reduce((s, b) => s + b.amount, 0);
  const out = billsOut + args.pendingWages;
  return { dueIn, overdueIn, undatedIn, billsOut, wagesOut: args.pendingWages, out, net: dueIn - out };
}

import { describe, expect, it } from "vitest";
import { cashForecast } from "./cash-forecast";
import { jobMargin } from "./job-margin";
import { balanceDue } from "./payment-balance";

describe("balanceDue", () => {
  it("subtracts part payments without float drift and never goes negative", () => {
    expect(balanceDue(100.3, [0.1, 0.2])).toBe(100);
    expect(balanceDue(50, [60])).toBe(0);
  });
});

describe("cashForecast", () => {
  it("separates due, overdue and later money", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    const day = 86_400_000;
    const f = cashForecast({
      now,
      invoices: [
        { amountDue: 100, dueMs: now.getTime() + 5 * day },
        { amountDue: 40, dueMs: now.getTime() - day },
        { amountDue: 900, dueMs: now.getTime() + 90 * day },
      ],
      bills: [{ amount: 30, dueDate: "2026-12-20" }, { amount: 500, dueDate: "2027-06-01" }],
      pendingWages: 20,
    });
    expect(f).toMatchObject({ dueIn: 100, overdueIn: 40, out: 50, net: 50 });
  });
});

describe("jobMargin", () => {
  it("costs materials, labour and stock, and counts what it cannot price", () => {
    const m = jobMargin({
      revenueNet: 500,
      receipts: [{ amount_net: 100, amount_total: 120 }],
      shifts: [{ minutes: 120, hourlyRate: 20 }, { minutes: 60, hourlyRate: null }],
      stock: [{ direction: "out", quantity: 3, unitCost: 10 }, { direction: "in", quantity: 1, unitCost: 10 }],
    });
    expect(m).toMatchObject({ costs: 160, margin: 340, percent: 68, missing: 1 });
  });
});

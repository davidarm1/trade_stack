import { describe, expect, it } from "vitest";
import {
  inOutstandingBucket,
  inOverdueBucket,
  inTodoBucket,
  isPastDueJob,
} from "./jobs-payment-buckets";

describe("unsent invoices", () => {
  const fresh = { status: "open", payment_status: "unpaid", invoice_sent_at: null };
  it("new job is in no billing bucket", () => {
    expect(inOutstandingBucket(fresh, 7)).toBe(false);
    expect(inOverdueBucket(fresh, 7)).toBe(false);
    expect(inTodoBucket(fresh, 7)).toBe(false);
  });
  it("completed unsent job is todo, never outstanding", () => {
    const j = { ...fresh, status: "completed" };
    expect(inTodoBucket(j)).toBe(true);
    expect(inOutstandingBucket(j)).toBe(false);
  });
});

describe("isPastDueJob", () => {
  it("requires a date strictly before today", () => {
    expect(isPastDueJob({ status: "open", date_onsite: null }, "2026-12-06")).toBe(false);
    expect(isPastDueJob({ status: "open", date_onsite: "2026-12-06" }, "2026-12-06")).toBe(false);
    expect(isPastDueJob({ status: "open", date_onsite: "2026-12-05" }, "2026-12-06")).toBe(true);
    expect(isPastDueJob({ status: "completed", date_onsite: "2026-12-05" }, "2026-12-06")).toBe(false);
  });
  it("invoiced, cancelled and unknown statuses are never past due", () => {
    const d = "2026-12-05";
    expect(isPastDueJob({ status: "invoiced", date_onsite: d }, "2026-12-06")).toBe(false);
    expect(isPastDueJob({ status: "cancelled", date_onsite: d }, "2026-12-06")).toBe(false);
    expect(isPastDueJob({ status: null, date_onsite: d }, "2026-12-06")).toBe(false);
    expect(isPastDueJob({ status: "in_progress", date_onsite: d }, "2026-12-06")).toBe(true);
    expect(isPastDueJob({ status: "scheduled", date_onsite: d }, "2026-12-06")).toBe(true);
  });
});

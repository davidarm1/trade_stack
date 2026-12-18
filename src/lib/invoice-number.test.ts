import { describe, expect, it } from "vitest";
import { invoiceNumberFor } from "./invoice-number";

describe("invoiceNumberFor", () => {
  it("prefers the number typed by the office", () => {
    expect(invoiceNumberFor({ job_number: 7, custom_invoice_number: " A-1 " }, 3)).toBe("A-1");
  });
  it("is the same for preview and first send, and marks later versions", () => {
    const job = { id: "abc", job_number: 7 };
    expect(invoiceNumberFor(job)).toBe(invoiceNumberFor(job, 1));
    expect(invoiceNumberFor(job, 2)).toBe(`${invoiceNumberFor(job)}-v2`);
  });
});

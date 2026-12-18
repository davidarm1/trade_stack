import { afterEach, describe, expect, it } from "vitest";
import { isDemoTenant } from "./demo-tenant";

describe("isDemoTenant", () => {
  const original = process.env.DEMO_TENANT_ID;
  afterEach(() => {
    if (original === undefined) delete process.env.DEMO_TENANT_ID;
    else process.env.DEMO_TENANT_ID = original;
  });

  it("is false for everyone when no demo company is configured", () => {
    delete process.env.DEMO_TENANT_ID;
    expect(isDemoTenant("abc")).toBe(false);
  });

  it("matches the configured id, ignoring case and spaces", () => {
    process.env.DEMO_TENANT_ID = " ABC-123 , other ";
    expect(isDemoTenant("abc-123")).toBe(true);
    expect(isDemoTenant("OTHER")).toBe(true);
    expect(isDemoTenant("real-company")).toBe(false);
  });

  it("is false for empty ids", () => {
    process.env.DEMO_TENANT_ID = "abc";
    expect(isDemoTenant(null)).toBe(false);
    expect(isDemoTenant("")).toBe(false);
  });
});

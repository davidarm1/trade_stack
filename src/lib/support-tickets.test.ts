import { describe, expect, it } from "vitest";
import {
  SUPPORT_LINK_TTL_SECONDS,
  createSupportLinkToken,
  formatTicketReference,
  parseTicketInput,
  verifySupportLinkToken,
} from "./support-tickets";

const SECRET = "x".repeat(40);
const ids = { u: "user-1", t: "tenant-1", m: "mem-1" };

describe("support link token", () => {
  it("round-trips identity", () => {
    const token = createSupportLinkToken(ids, SECRET, 1000);
    expect(verifySupportLinkToken(token, SECRET, 1001)).toEqual({
      ...ids,
      exp: 1000 + SUPPORT_LINK_TTL_SECONDS,
    });
  });

  it("rejects expired, tampered and wrong-secret tokens", () => {
    const token = createSupportLinkToken(ids, SECRET, 1000);
    expect(verifySupportLinkToken(token, SECRET, 1000 + SUPPORT_LINK_TTL_SECONDS + 1)).toBeNull();
    expect(verifySupportLinkToken(token, "y".repeat(40), 1001)).toBeNull();
    const [body, sig] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ ...ids, t: "other-tenant", exp: 9_999_999_999 }),
    ).toString("base64url");
    expect(verifySupportLinkToken(`${forged}.${sig}`, SECRET, 1001)).toBeNull();
    expect(verifySupportLinkToken(`${body}.`, SECRET, 1001)).toBeNull();
    expect(verifySupportLinkToken("garbage", SECRET, 1001)).toBeNull();
  });
});

describe("parseTicketInput", () => {
  const good = {
    contactName: "Sam",
    contactEmail: "Sam@Example.com",
    category: "problem",
    subject: "Cannot upload receipt",
    message: "The receipt upload spins forever.",
  };

  it("accepts a valid ticket and normalises the email", () => {
    const r = parseTicketInput(good);
    expect(r.ok && r.value.contactEmail).toBe("sam@example.com");
  });

  it("rejects bad input", () => {
    expect(parseTicketInput({ ...good, contactEmail: "nope" }).ok).toBe(false);
    expect(parseTicketInput({ ...good, category: "spam" }).ok).toBe(false);
    expect(parseTicketInput({ ...good, subject: "hi" }).ok).toBe(false);
    expect(parseTicketInput({ ...good, message: "short" }).ok).toBe(false);
    expect(parseTicketInput({ ...good, message: "x".repeat(5001) }).ok).toBe(false);
    expect(parseTicketInput(null).ok).toBe(false);
  });
});

describe("formatTicketReference", () => {
  it("pads the number", () => {
    expect(formatTicketReference(42)).toBe("TS-00042");
  });
});

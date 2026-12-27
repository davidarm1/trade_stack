import { describe, expect, it } from "vitest";
import { parseNewJobInput } from "./new-job-input";

const CLIENT = "123e4567-e89b-12d3-a456-426614174000";

describe("parseNewJobInput", () => {
  it("accepts an existing client with a title", () => {
    const r = parseNewJobInput({ title: " Fix boiler ", client_id: CLIENT, time_onsite: "2pm" });
    expect(r.ok && r.value.title).toBe("Fix boiler");
    expect(r.ok && r.value.time_onsite).toBe("14:00");
  });

  it("needs a title and either a client or a new customer name", () => {
    expect(parseNewJobInput({ client_id: CLIENT }).ok).toBe(false);
    expect(parseNewJobInput({ title: "x" }).ok).toBe(false);
    expect(parseNewJobInput({ title: "x", new_client: { company_name: "Acme" } }).ok).toBe(true);
  });

  it("rejects bad ids, dates, emails and negative money", () => {
    expect(parseNewJobInput({ title: "x", client_id: "nope" }).ok).toBe(false);
    expect(parseNewJobInput({ title: "x", client_id: CLIENT, date_onsite: "31/12/2026" }).ok).toBe(false);
    expect(
      parseNewJobInput({ title: "x", new_client: { company_name: "A", contact_email: "bad" } }).ok,
    ).toBe(false);
    expect(parseNewJobInput({ title: "x", client_id: CLIENT, labour_charge: -5 }).ok).toBe(false);
    expect(parseNewJobInput({ title: "x", client_id: CLIENT, assigned_engineer_membership_id: "x" }).ok).toBe(false);
  });

  it("keeps only named line items", () => {
    const r = parseNewJobInput({
      title: "x",
      client_id: CLIENT,
      materials: [{ description: "Pipe", quantity: 2, unit_price: "3.5" }, { description: "  " }],
    });
    expect(r.ok && r.value.materials).toEqual([{ description: "Pipe", quantity: 2, unit_price: 3.5 }]);
  });
});

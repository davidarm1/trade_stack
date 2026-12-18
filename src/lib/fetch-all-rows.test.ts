import { describe, expect, it } from "vitest";
import { fetchAllRows } from "./fetch-all-rows";

describe("fetchAllRows", () => {
  it("reads past the server's per-request cap, even a cap below the page size", async () => {
    const all = Array.from({ length: 1200 }, (_, i) => i);
    const res = await fetchAllRows(async (from, to) => ({
      data: all.slice(from, Math.min(to + 1, from + 500)),
      error: null,
    }));
    expect(res.data).toEqual(all);
  });
});

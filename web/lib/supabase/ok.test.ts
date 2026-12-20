import { describe, expect, it, vi } from "vitest";
import { allOk, ok, QueryError } from "./ok";

describe("ok", () => {
  it("returns data when there is no error", () => {
    expect(ok({ data: [1, 2], error: null })).toEqual([1, 2]);
    expect(ok({ data: null, error: null })).toBeNull(); // maybeSingle() with no row is not an error
  });

  it("throws instead of returning empty data on error", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => ok({ data: null, error: { message: "permission denied for table x", code: "42501" } })).toThrow(QueryError);
    try {
      ok({ data: null, error: { message: "secret detail", code: "42501" } });
    } catch (e) {
      // the user-facing message never carries the database's own detail
      expect((e as Error).message).toBe("Database query failed (42501)");
    }
    spy.mockRestore();
  });

  it("allOk unwraps a tuple of queries and throws if any failed", async () => {
    const [a, b] = await allOk([Promise.resolve({ data: "x", error: null }), Promise.resolve({ data: 3, error: null })]);
    expect([a, b]).toEqual(["x", 3]);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(allOk([Promise.resolve({ data: 1, error: null }), Promise.resolve({ data: null, error: { message: "boom" } })])).rejects.toThrow(QueryError);
    spy.mockRestore();
  });

  it("doesn't log the fetch Next.js cancels when a prerender finishes", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => ok({ data: null, error: { message: "Error: During prerendering, fetch() rejects when the prerender is complete." } })).toThrow(QueryError);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});


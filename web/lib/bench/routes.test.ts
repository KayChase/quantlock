import { describe, expect, it } from "vitest";
import { allowedRoute, auditAction, safeQuery } from "@/lib/bench/routes";

const ID = "20261129-060729-31e9d0";

describe("bench proxy allowlist", () => {
  it("allows only the dashboard's routes, by method", () => {
    for (const p of ["status", "tests", `tests/${ID}`, `tests/${ID}/snapshots.csv`, "pqc", `pqc/${ID}`, "report.html"]) {
      expect(allowedRoute("GET", p)).toBe(true);
    }
    for (const p of ["tests", `tests/${ID}/stop`, "emergency-stop", "pqc", `pqc/${ID}/stop`]) {
      expect(allowedRoute("POST", p)).toBe(true);
    }
  });

  it("refuses everything else, including traversal and other methods", () => {
    for (const p of ["livez", "docs", "openapi.json", `tests/${ID}/../../etc`, "tests/../status", "tests/abc", "emergency-stop/x", ""]) {
      expect(allowedRoute("GET", p)).toBe(false);
    }
    expect(allowedRoute("POST", "status")).toBe(false);
    expect(allowedRoute("DELETE", "tests")).toBe(false);
    expect(allowedRoute("GET", "emergency-stop")).toBe(false);
  });

  it("passes only known, plain query parameters", () => {
    expect(safeQuery(new URLSearchParams("since=12&test=" + ID + "&evil=1"))).toBe(`?since=12&test=${ID}`);
    expect(safeQuery(new URLSearchParams("pqc=../x"))).toBe("");
    expect(safeQuery(new URLSearchParams(""))).toBe("");
  });

  it("audit-logs every state change and no reads", () => {
    expect(auditAction("POST", "tests")).toBe("bench.test_started");
    expect(auditAction("POST", "emergency-stop")).toBe("bench.emergency_stop");
    expect(auditAction("POST", `pqc/${ID}/stop`)).toBe("bench.pqc_stopped");
    expect(auditAction("GET", "tests")).toBeNull();
  });
});

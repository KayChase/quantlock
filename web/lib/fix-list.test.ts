import { describe, expect, it } from "vitest";
import { findings } from "@/lib/findings";
import { fixListText, mailtoBody } from "@/lib/fix-list";
import { makeResult } from "@/lib/free-check/fixtures";

const url = "https://app.example.com/check/abc";

describe("fix list", () => {
  const issues = findings(makeResult({ legacy: true, hsts: null, ssl3: true })).issues;
  const text = fixListText({ hostname: "example.org", checkedAt: "2026-11-28T00:00:00Z", issues, resultUrl: url, siteName: "QuantLock" });

  it("lists every fix, numbered, worst first, addressed to the person doing the work", () => {
    expect(text).toContain("found 3 things to fix");
    expect(text).toMatch(/1\. \[HIGH\] The obsolete SSL 3.0 protocol/);
    expect(text).toContain("What to do: Turn off SSL 3.0 completely.");
    expect(text).not.toContain("Ask whoever manages your website");
    expect(text).toContain(url);
  });

  it("keeps the email link within the size email apps accept", () => {
    const body = mailtoBody(text, url);
    expect(encodeURIComponent(body).length).toBeLessThanOrEqual(1800);
    expect(body).toContain("1. [HIGH]");
  });

  it("trims long lists to fit an email link but always keeps the link to the full results", () => {
    const long = text + "\n" + "x".repeat(5000);
    const body = mailtoBody(long, url);
    expect(encodeURIComponent(body).length).toBeLessThanOrEqual(1800);
    expect(body).not.toContain("xxxx");
    expect(body).toContain(url);
  });
});

import { describe, expect, it } from "vitest";
import { MAX_BULK_DOMAINS, parseDomainList } from "./domains";

describe("parseDomainList", () => {
  it("handles a pasted list with mixed separators and URLs", () => {
    const r = parseDomainList("district.org\nhttps://www.District.org/about, portal.district.org; mail.district.org\tx.org");
    expect(r.valid).toEqual(["district.org", "www.district.org", "portal.district.org", "mail.district.org", "x.org"]);
    expect(r.invalid).toEqual([]);
  });

  it("parses CSV with a header row and quoted cells", () => {
    const r = parseDomainList('domain,notes\n"district.org",main\n"hr.district.org",payroll');
    expect(r.valid).toEqual(["district.org", "hr.district.org"]);
    expect(r.invalid).toEqual(["notes", "main", "payroll"]);
  });

  it("dedupes case-insensitively and counts duplicates", () => {
    const r = parseDomainList("a.org A.ORG a.org.");
    expect(r.valid).toEqual(["a.org"]);
    expect(r.duplicates).toBe(2);
  });

  it("rejects IPs, ports, localhost and junk", () => {
    const r = parseDomainList("10.0.0.1 localhost example.com:8443 not_a_domain");
    expect(r.valid).toEqual([]);
    expect(r.invalid).toHaveLength(4);
  });

  it("caps very large lists", () => {
    const many = Array.from({ length: MAX_BULK_DOMAINS + 5 }, (_, i) => `h${i}.org`).join("\n");
    const r = parseDomainList(many);
    expect(r.valid).toHaveLength(MAX_BULK_DOMAINS);
    expect(r.truncated).toBe(true);
  });
});

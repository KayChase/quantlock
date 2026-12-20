import { describe, expect, it } from "vitest";
import { auditRequestSchema, fieldErrors, notificationEmail } from "@/lib/audit-request";

const valid = {
  orgName: "Springfield Schools", sector: "school", website: "HTTPS://WWW.Springfield.k12.us/about",
  contactName: "Pat Lee", contactEmail: "Pat@Springfield.k12.us", role: "", message: "",
};

describe("audit request", () => {
  it("accepts a valid request and normalizes it", () => {
    const r = auditRequestSchema.parse(valid);
    expect(r.website).toBe("www.springfield.k12.us");
    expect(r.contactEmail).toBe("pat@springfield.k12.us");
    expect(r.role).toBeNull();
    expect(r.message).toBeNull();
  });

  it("website is optional, but must be a real hostname if given", () => {
    expect(auditRequestSchema.parse({ ...valid, website: "" }).website).toBeNull();
    const bad = auditRequestSchema.safeParse({ ...valid, website: "not a site" });
    expect(bad.success).toBe(false);
    expect(fieldErrors(bad.error!).website).toMatch(/yourschool\.org/);
  });

  it("rejects private addresses as the website", () => {
    expect(auditRequestSchema.safeParse({ ...valid, website: "192.168.1.1" }).success).toBe(false);
  });

  it("reports each bad field once, by name", () => {
    const res = auditRequestSchema.safeParse({ ...valid, orgName: "", contactEmail: "nope", sector: "spaceships" });
    expect(Object.keys(fieldErrors(res.error!)).sort()).toEqual(["contactEmail", "orgName", "sector"]);
  });

  it("escapes visitor input in the notification and keeps the subject on one line", () => {
    const r = auditRequestSchema.parse({ ...valid, orgName: "Evil <script>x</script>\r\nBcc: a@b.c", message: "<img src=x onerror=alert(1)>" });
    const mail = notificationEmail(r, "https://app.example.com/admin/requests");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).not.toContain("<img");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.text).toContain("https://app.example.com/admin/requests");
  });
});

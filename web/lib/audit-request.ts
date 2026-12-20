// "Request a free audit": validation and the notification email. Pure functions so
// they can be tested without a database or mail server.
import { z } from "zod";
import { normalizeHostname } from "@/lib/hostname";
import { escapeHtml } from "@/lib/report/html";

export const SECTORS = {
  school: "School or district",
  local_government: "Town, city or county",
  healthcare: "Medical or dental practice",
  legal: "Law firm",
  financial: "Credit union or financial",
  other: "Something else",
} as const;
export type Sector = keyof typeof SECTORS;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s));

export const auditRequestSchema = z.object({
  orgName: z.string().trim().min(1, "Enter your organization's name.").max(200),
  sector: z.enum(Object.keys(SECTORS) as [Sector, ...Sector[]], { message: "Choose what kind of organization you are." }),
  website: z
    .string()
    .trim()
    .max(300)
    .transform((s, ctx) => {
      if (s === "") return null;
      const host = normalizeHostname(s);
      if (!host) {
        ctx.addIssue({ code: "custom", message: "Enter a website like yourschool.org, or leave it blank." });
        return z.NEVER;
      }
      return host;
    }),
  contactName: z.string().trim().min(1, "Enter your name.").max(120),
  contactEmail: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
  role: optionalText(120),
  message: optionalText(2000),
});
export type AuditRequest = z.infer<typeof auditRequestSchema>;

/** Field name -> first error message, for showing next to each field. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

/** Email to the consultant. Every visitor-supplied value is escaped in the HTML. */
export function notificationEmail(r: AuditRequest, adminUrl: string): { subject: string; text: string; html: string } {
  const rows: [string, string | null][] = [
    ["Organization", r.orgName],
    ["Type", SECTORS[r.sector]],
    ["Website", r.website],
    ["Contact", r.contactName],
    ["Email", r.contactEmail],
    ["Role", r.role],
    ["Message", r.message],
  ];
  const present = rows.filter((row): row is [string, string] => row[1] !== null);
  return {
    // Subject is plain text; strip line breaks so it can't inject headers.
    subject: `New free audit request: ${r.orgName.replace(/[\r\n]+/g, " ").slice(0, 120)}`,
    text: [...present.map(([k, v]) => `${k}: ${v}`), "", `Review it: ${adminUrl}`].join("\n"),
    html: `<p>Someone requested a free audit.</p><table cellpadding="4">${present
      .map(([k, v]) => `<tr><td><strong>${escapeHtml(k)}</strong></td><td>${escapeHtml(v).replace(/\n/g, "<br>")}</td></tr>`)
      .join("")}</table><p><a href="${escapeHtml(adminUrl)}">Open the request inbox</a></p>`,
  };
}

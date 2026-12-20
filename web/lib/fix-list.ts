// "Send to my IT person": every fix from a check as one plain-text request that a
// non-technical visitor can forward to whoever manages their website.
import type { Finding } from "@/lib/findings";

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
// Email apps and browsers cap mailto: links at a few thousand characters.
const MAILTO_BODY_LIMIT = 1800;

export function fixListText(opts: { hostname: string; checkedAt: string; issues: Finding[]; resultUrl: string; siteName: string }): string {
  const { hostname, checkedAt, issues, resultUrl, siteName } = opts;
  const lines = [
    `Hi,`,
    ``,
    `We ran a free security check on ${hostname} (${siteName}, ${dateFmt.format(new Date(checkedAt))}). It found ${issues.length} ${issues.length === 1 ? "thing" : "things"} to fix in how the site sets up secure connections. Could you take a look?`,
    ``,
    ...issues.map((i, n) => `${n + 1}. [${i.severity.toUpperCase()}] ${i.title}\n   What to do: ${stripWho(i.fix)}\n   Evidence: ${i.evidence}`),
    ``,
    `Full results, with explanations and technical details: ${resultUrl}`,
    `(The link works for 30 days.)`,
    ``,
    `Thanks!`,
  ];
  return lines.join("\n");
}

// Measured after URL-encoding, which is what the link length limit applies to.
const fits = (s: string) => encodeURIComponent(s).length <= MAILTO_BODY_LIMIT;

/** A body that fits in a mailto: link: drop the evidence lines first, then cut. */
export function mailtoBody(full: string, resultUrl: string): string {
  if (fits(full)) return full;
  const short = full.split("\n").filter((l) => !l.trimStart().startsWith("Evidence:")).join("\n");
  if (fits(short)) return short;
  const tail = `\n…\n\nThe full list is here: ${resultUrl}`;
  let cut = short;
  while (cut.length && !fits(cut + tail)) cut = cut.slice(0, Math.floor(cut.length * 0.9));
  return cut.slice(0, cut.lastIndexOf("\n") > 0 ? cut.lastIndexOf("\n") : cut.length) + tail;
}

/** The fixes are written to the visitor ("Ask X to turn off..."); the IT person is X. */
function stripWho(fix: string): string {
  const m = fix.match(/^Ask [^:]+? to ([\s\S]+)$/);
  if (!m) return fix;
  const rest = m[1];
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

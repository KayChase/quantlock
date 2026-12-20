// Turn a scan into plain English for non-technical readers. No jargon in the
// headline text; technical names only appear in the "details" strings.
import type { ScanResult } from "@/lib/types/scan";

export type Tone = "good" | "warn" | "bad" | "unknown";
export type Bullet = { tone: Tone; text: string };
const dateFmt = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
});

function pqBullet(r: ScanResult): Bullet {
  if (r.pq.supported === true)
    return {
      tone: "good",
      text: "Your website already uses quantum-safe encryption for modern browsers.",
    };
  if (r.pq.supported === false)
    return {
      tone: "bad",
      text: "Your website doesn't use quantum-safe encryption yet. Traffic recorded today could be unlocked by a future quantum computer.",
    };
  return {
    tone: "unknown",
    text: "We couldn't confirm whether your website uses quantum-safe encryption.",
  };
}

function protocolBullet(r: ScanResult): Bullet {
  const tls13 = r.tls_versions.results.find(
    (v) => v.version === "TLSv1.3",
  )?.supported;
  const legacy = r.tls_versions.legacy_enabled;
  if (tls13 === true && legacy === false)
    return {
      tone: "good",
      text: "It uses the current security standard and has old, weak versions turned off.",
    };
  if (tls13 === true && legacy === true)
    return {
      tone: "warn",
      text: "It supports the current security standard, but old, weak versions are still turned on.",
    };
  if (tls13 === false)
    return {
      tone: "bad",
      text: "It doesn't support the current security standard (TLS 1.3), which quantum-safe encryption requires.",
    };
  return {
    tone: "unknown",
    text: "We couldn't confirm which security standards it supports.",
  };
}

function certBullet(r: ScanResult): Bullet {
  const c = r.certificate;
  if (c.state !== "completed" || !c.leaf)
    return {
      tone: "unknown",
      text: "We couldn't read the website's security certificate.",
    };
  if (c.trusted === false || c.hostname_match === false)
    return {
      tone: "bad",
      text: "Its security certificate has a problem that browsers warn visitors about.",
    };
  const days = c.leaf.days_until_expiry;
  if (days < 30)
    return {
      tone: "warn",
      text: `Its security certificate expires in ${days} days. Make sure it renews automatically.`,
    };
  return {
    tone: "good",
    text: `Its security certificate is valid until ${dateFmt.format(new Date(c.leaf.not_after))}.`,
  };
}

/** The three bullets shown before the email gate. */
export function headlineBullets(r: ScanResult): Bullet[] {
  return [pqBullet(r), protocolBullet(r), certBullet(r)];
}

/** Who controls the site's encryption settings, from hosting evidence. */
export function hostingNote(r: ScanResult): { body: string; details?: string } {
  const provider = r.hosting.provider;
  // Header/CNAME evidence means a managed platform terminates TLS and controls
  // these settings. Reverse DNS alone only says whose data center the server is
  // in; whoever manages that server controls TLS, not the cloud company.
  const managed = provider !== null && r.hosting.signals.some((s) => s.provider === provider && s.source !== "ptr");
  return {
    body: managed
      ? `Your site appears to be served by ${provider}. That's who controls these settings.`
      : provider
        ? `Your site appears to run on a server in ${provider}'s data centers. Whoever manages that server (your IT staff or web developer) controls these settings.`
        : "We couldn't tell who hosts your website from public information. Whoever manages your website controls these settings.",
    details: r.hosting.signals.map((s) => `${s.source}: ${s.detail}`).join("; ") || undefined,
  };
}

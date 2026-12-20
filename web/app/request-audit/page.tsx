import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditRequestForm } from "@/components/audit-request/request-form";
import { normalizeHostname } from "@/lib/hostname";

export const metadata: Metadata = {
  title: "Request a free audit",
  description: "A free post-quantum readiness audit of every website, mail server and vendor your organization relies on.",
};

const included = [
  "Every website, subdomain and mail server you run, including the ones you forgot about",
  "A ten-minute questionnaire for what scanning can't see: VPN, backups, vendors",
  "A plain-English report and a prioritized plan, with the exact questions to ask each vendor",
  "Ongoing monitoring with alerts once you verify your domain",
];

export default function RequestAuditPage({ searchParams }: PageProps<"/request-audit">) {
  // The booking link is optional; offered after submitting if configured.
  const bookingUrl = process.env.NEXT_PUBLIC_BOOKING_URL || undefined;
  return (
    <main className="mx-auto grid w-full max-w-5xl gap-12 px-4 py-12 lg:grid-cols-[1fr_1.3fr]">
      <section>
        <h1 className="text-3xl font-semibold tracking-tight">Request a free audit</h1>
        <p className="mt-3 text-lg text-muted-foreground">
          The free check covers one website. A full audit looks at everything your organization
          relies on. It&apos;s free, with no catch.
        </p>
        <h2 className="mt-8 font-medium">What&apos;s included</h2>
        <ul className="mt-3 space-y-2 text-muted-foreground">
          {included.map((i) => (
            <li key={i} className="ml-5 list-disc">{i}</li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-muted-foreground">
          We only scan systems after someone at your organization confirms you&apos;re allowed to
          request it.
        </p>
      </section>
      <section aria-label="Audit request form" className="rounded-xl border bg-card/60 p-6">
        <Suspense fallback={<AuditRequestForm bookingUrl={bookingUrl} />}>
          {searchParams.then((sp) => {
            const raw = typeof sp.site === "string" ? sp.site : "";
            return <AuditRequestForm site={normalizeHostname(raw) ?? undefined} bookingUrl={bookingUrl} />;
          })}
        </Suspense>
      </section>
    </main>
  );
}

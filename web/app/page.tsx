import { Building2, ClipboardList, FileText, GraduationCap, HeartPulse, Radar, ShieldAlert } from "lucide-react";
import { FreeCheckForm } from "@/components/free-check/check-form";
import { buttonVariants } from "@/components/ui/button";
import { site } from "@/config/site";
import { cn } from "@/lib/utils";
import { TrackedLink } from "@/components/site/tracked-link";

// The free check runs inside the form's server action; allow time for slow sites.
export const maxDuration = 60;

const sectors = [
  {
    icon: GraduationCap,
    id: "schools",
    title: "School districts",
    body: "Student records have to stay private for decades. Encrypted data recorded today could be read once quantum computers arrive, long before those students' records stop mattering.",
    points: ["Student information systems and learning platforms", "FERPA-protected records", "Small IT teams with big vendor lists"],
  },
  {
    icon: Building2,
    id: "local-government",
    title: "Towns and local government",
    body: "Resident data, public-safety systems and state contracts increasingly come with security requirements, and federal guidance is already setting dates for moving to quantum-safe encryption.",
    points: ["Resident and permitting portals", "CJIS and state-contract requirements", "Email and VPN for remote staff"],
  },
  {
    icon: HeartPulse,
    id: "healthcare",
    title: "Medical and dental practices",
    body: "Health records stay sensitive for a patient's whole life. Most of your exposure sits with vendors (EHR, imaging, billing), so knowing what to ask them is half the work.",
    points: ["Patient portals and EHR vendors", "HIPAA-covered data", "Email, backups and remote access"],
  },
];

const deliverables = [
  { icon: Radar, title: "Audit of your whole footprint", body: "Every domain, subdomain and mail server, including the ones you forgot about." },
  { icon: ClipboardList, title: "A short questionnaire", body: "Ten-minute, no-jargon questions about what scanning can't see: VPN, vendors, backups." },
  { icon: FileText, title: "A plain-English report", body: "What's at risk, what to fix first, and exactly what to ask each vendor. Readable by a school board." },
  { icon: ShieldAlert, title: "Ongoing monitoring", body: "Weekly rescans and alerts when something improves, slips, or a certificate is about to expire." },
];

export default function Home() {
  return (
    <main>
      <section className="border-b bg-muted/40">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-16 sm:py-24">
          <p className="text-sm font-medium text-muted-foreground">{site.tagline}</p>
          <h1 className="max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">
            Is your organization ready for quantum-safe encryption?
          </h1>
          <p className="max-w-2xl text-lg text-muted-foreground">
            Check your website free in seconds. Then get a free, plain-English audit of everything you
            run, and a plan your IT people and vendors can follow.
          </p>
          <FreeCheckForm />
        </div>
      </section>

      <section className="mx-auto w-full max-w-5xl px-4 py-16">
        <h2 className="text-2xl font-semibold tracking-tight">Why this matters now</h2>
        <div className="mt-8 grid gap-8 sm:grid-cols-3">
          <div>
            <h3 className="font-medium">Harvest now, decrypt later</h3>
            <p className="mt-2 text-muted-foreground">
              Attackers can record encrypted traffic today and store it until a quantum computer
              can unlock it. Anything that must stay private for years is already exposed.
            </p>
          </div>
          <div>
            <h3 className="font-medium">The replacement standards are final</h3>
            <p className="mt-2 text-muted-foreground">
              NIST has published quantum-safe encryption standards. Browsers and big cloud
              providers already use them. Many smaller sites and vendors don&apos;t yet.
            </p>
          </div>
          <div>
            <h3 className="font-medium">Deadlines are being set</h3>
            <p className="mt-2 text-muted-foreground">
              Federal guidance is pushing organizations to inventory their encryption and plan
              the move. Starting early makes it a routine upgrade instead of a scramble.
            </p>
          </div>
        </div>
      </section>

      <section className="border-y bg-muted/40">
        <div className="mx-auto w-full max-w-5xl px-4 py-16">
          <h2 className="text-2xl font-semibold tracking-tight">Built for organizations like yours</h2>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            Free checkers tell you one fact about one website. Enterprise tools assume a security
            team. We sit in between: a clear answer and a plan.
          </p>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {sectors.map((s) => (
              <article key={s.id} id={s.id} className="rounded-xl border bg-background p-6">
                <s.icon aria-hidden className="size-6 text-muted-foreground" />
                <h3 className="mt-4 font-medium">{s.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{s.body}</p>
                <ul className="mt-4 space-y-1 text-sm">
                  {s.points.map((p) => (
                    <li key={p} className="flex gap-2">
                      <span aria-hidden className="text-muted-foreground">•</span>
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-5xl px-4 py-16">
        <h2 className="text-2xl font-semibold tracking-tight">What a free readiness audit includes</h2>
        <div className="mt-8 grid gap-8 sm:grid-cols-2">
          {deliverables.map((d) => (
            <div key={d.title} className="flex gap-4">
              <d.icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <div>
                <h3 className="font-medium">{d.title}</h3>
                <p className="mt-1 text-muted-foreground">{d.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto mb-16 w-full max-w-5xl px-4">
        <div className="flex flex-col items-start gap-4 rounded-xl bg-primary p-8 text-primary-foreground sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold">The free check covers one website.</h2>
            <p className="mt-1 opacity-80">Most organizations have 10 to 50. We&apos;ll look at all of them, free.</p>
          </div>
          <TrackedLink event="book_audit_clicked" source="home" href="/request-audit" className={cn(buttonVariants({ variant: "secondary" }), "h-10 px-5")}>
            Get a free audit
          </TrackedLink>
        </div>
      </section>
    </main>
  );
}

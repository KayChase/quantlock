"use client";

import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { type AuditRequestState, requestAudit } from "@/app/actions/audit-request";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SECTORS } from "@/lib/audit-request";
import { track } from "@/lib/analytics";

const fieldCls =
  "w-full rounded-lg border border-input bg-input/30 px-2.5 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm";

export function AuditRequestForm({ site, bookingUrl }: { site?: string; bookingUrl?: string }) {
  const [state, action, pending] = useActionState<AuditRequestState, FormData>(requestAudit, {});
  const f = state.fields ?? {};
  // React clears a form after each submit; refill it with what the visitor typed.
  const v = (name: string, fallback = "") => state.values?.[name] ?? fallback;

  if (state.ok) {
    return (
      <div role="status" className="space-y-3 rounded-xl border p-6">
        <div className="flex items-center gap-3">
          <CircleCheck aria-hidden className="size-6 text-emerald-400" />
          <h2 className="text-xl font-semibold">Request received</h2>
        </div>
        <p className="text-muted-foreground">
          Thanks. We&apos;ll email you to set up a short call and confirm
          which sites and systems to include. There&apos;s no cost and nothing to sign up for.
        </p>
        {bookingUrl && (
          <p>
            Want to pick a time now? <a className="underline" href={bookingUrl}>Book a call</a>.
          </p>
        )}
        <Link href="/" className="text-sm underline">Back to the home page</Link>
      </div>
    );
  }

  const err = (name: string) =>
    f[name] ? (
      <p id={`${name}-error`} className="text-sm text-red-400">
        {f[name]}
      </p>
    ) : null;
  const a11y = (name: string) => ({
    "aria-invalid": f[name] ? true : undefined,
    "aria-describedby": f[name] ? `${name}-error` : undefined,
  });

  return (
    <form key={state.attempt ?? 0} action={action} onSubmit={() => track("audit_request_submitted")} className="space-y-5" noValidate>
      {/* Honeypot: hidden from people and assistive tech; bots fill it in. */}
      <input type="text" name="company_website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="orgName">Organization name</Label>
          <Input id="orgName" name="orgName" defaultValue={v("orgName")} required autoComplete="organization" className="h-10" placeholder="Springfield School District" {...a11y("orgName")} />
          {err("orgName")}
        </div>
        <div className="space-y-2">
          <Label htmlFor="sector">Type of organization</Label>
          <select id="sector" name="sector" required defaultValue={v("sector")} className={`${fieldCls} h-10`} {...a11y("sector")}>
            <option value="" disabled>Choose one</option>
            {Object.entries(SECTORS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          {err("sector")}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="website">Main website <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Input id="website" name="website" defaultValue={v("website", site ?? "")} inputMode="url" autoCapitalize="none" spellCheck={false} className="h-10" placeholder="yourschool.org" {...a11y("website")} />
        {err("website")}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="contactName">Your name</Label>
          <Input id="contactName" name="contactName" defaultValue={v("contactName")} required autoComplete="name" className="h-10" {...a11y("contactName")} />
          {err("contactName")}
        </div>
        <div className="space-y-2">
          <Label htmlFor="contactEmail">Work email</Label>
          <Input id="contactEmail" name="contactEmail" defaultValue={v("contactEmail")} type="email" required autoComplete="email" className="h-10" placeholder="you@yourschool.org" {...a11y("contactEmail")} />
          {err("contactEmail")}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="role">Your role <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Input id="role" name="role" defaultValue={v("role")} autoComplete="organization-title" className="h-10" placeholder="IT coordinator, office manager, clerk…" {...a11y("role")} />
        {err("role")}
      </div>

      <div className="space-y-2">
        <Label htmlFor="message">Anything we should know? <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <textarea id="message" name="message" defaultValue={v("message")} rows={4} maxLength={2000} className={fieldCls} placeholder="Other websites, who manages your IT, any deadlines…" {...a11y("message")} />
        {err("message")}
      </div>

      {state.error && (
        <p role="alert" className="text-sm font-medium text-red-400">{state.error}</p>
      )}
      <div className="space-y-2">
        <Button type="submit" disabled={pending} className="h-11 px-6 text-base">
          {pending ? "Sending…" : "Request my free audit"}
        </Button>
        <p className="text-xs text-muted-foreground">
          We only use these details to contact you about your audit. See our{" "}
          <Link href="/privacy" className="underline">privacy policy</Link>.
        </p>
      </div>
    </form>
  );
}

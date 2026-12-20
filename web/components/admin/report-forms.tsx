"use client";

import { useActionState } from "react";
import { type ReportState, createReportDraft, publishReport, saveReport, sendReport } from "@/app/admin/reports/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function Msg({ s }: { s: ReportState }) {
  if (s.error) return <p role="alert" className="text-sm font-medium text-destructive">{s.error}</p>;
  if (s.message) return <p role="status" className="text-sm text-emerald-400">{s.message}</p>;
  return null;
}

export function NewDraftButton({ orgId }: { orgId: string }) {
  const [s, action, pending] = useActionState<ReportState, FormData>(createReportDraft, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="orgId" value={orgId} />
      <Button type="submit" disabled={pending}>{pending ? "Building draft…" : "New report draft"}</Button>
      <Msg s={s} />
    </form>
  );
}

export function ReportTextForm({ id, title, execSummary, notes }: { id: string; title: string; execSummary: string; notes: string }) {
  const [s, action, pending] = useActionState<ReportState, FormData>(saveReport, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      <div className="space-y-1">
        <Label htmlFor="title">Title</Label>
        <Input id="title" name="title" defaultValue={title} maxLength={150} required />
      </div>
      <div className="space-y-1">
        <Label htmlFor="execSummary">Executive summary</Label>
        <p className="text-xs text-muted-foreground">Auto-drafted from the data. Keep it jargon-free: it&apos;s written for a school board or practice owner. Blank lines start new paragraphs.</p>
        <textarea id="execSummary" name="execSummary" defaultValue={execSummary} rows={14} required maxLength={8000}
          className="w-full rounded-lg border bg-background p-3 text-sm leading-relaxed" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="notes">Notes from you (optional)</Label>
        <textarea id="notes" name="notes" defaultValue={notes} rows={5} maxLength={8000}
          placeholder="Anything specific to this client: context from your call, what you'll do next…"
          className="w-full rounded-lg border bg-background p-3 text-sm leading-relaxed" />
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save draft"}</Button>
        <Msg s={s} />
      </div>
    </form>
  );
}

export function PublishButton({ id }: { id: string }) {
  const [s, action, pending] = useActionState<ReportState, FormData>(publishReport, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="reviewed" required className="mt-0.5 size-4" />
        <span>I&apos;ve saved my edits and reviewed the preview. Publishing freezes the report and makes it visible to the client; to change it later, I&apos;ll create a new draft.</span>
      </label>
      <Button type="submit" disabled={pending}>{pending ? "Generating PDF…" : "Publish & generate PDF"}</Button>
      <Msg s={s} />
    </form>
  );
}

export function SendForm({ id, members }: { id: string; members: { email: string; role: string }[] }) {
  const [s, action, pending] = useActionState<ReportState, FormData>(sendReport, {});
  if (!members.length) return <p className="text-sm text-muted-foreground">Invite someone from this organization first.</p>;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Send to</legend>
        {members.map((m) => (
          <label key={m.email} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="to" value={m.email} defaultChecked={m.role === "client_owner"} className="size-4" />
            {m.email} <span className="text-muted-foreground">({m.role === "client_owner" ? "owner" : "viewer"})</span>
          </label>
        ))}
      </fieldset>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="attach" className="mt-0.5 size-4" />
        <span>Attach the PDF to the email. <span className="text-muted-foreground">Off by default: a sign-in link keeps a map of the client&apos;s weaknesses out of inboxes and forwards.</span></span>
      </label>
      <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Send to client"}</Button>
      <Msg s={s} />
    </form>
  );
}

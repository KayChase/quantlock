"use client";

import { addDomains, consultantVerifyDomain, createOrg, inviteUser, queueDiscovery, queueFullScan, setApproval } from "@/app/admin/actions";
import { ActionForm } from "@/components/admin/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const selectCls = "h-9 rounded-lg border bg-background px-2 text-sm";

export function CreateOrgForm() {
  return (
    <ActionForm action={createOrg} className="max-w-md space-y-4">
      {(pending) => (
        <>
          <div className="space-y-2">
            <Label htmlFor="name">Organization name</Label>
            <Input id="name" name="name" required maxLength={200} placeholder="Springfield School District" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sector">Sector</Label>
            <select id="sector" name="sector" required className={selectCls} defaultValue="school">
              <option value="school">School / district</option>
              <option value="local_government">Local government</option>
              <option value="healthcare">Healthcare</option>
              <option value="legal">Legal</option>
              <option value="financial">Financial / credit union</option>
              <option value="other">Other</option>
            </select>
          </div>
          <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create organization"}</Button>
        </>
      )}
    </ActionForm>
  );
}

export function AddDomainsForm({ orgId }: { orgId: string }) {
  return (
    <ActionForm action={addDomains} className="space-y-3">
      {(pending) => (
        <>
          <input type="hidden" name="orgId" value={orgId} />
          <Label htmlFor="domains">Paste domains (one per line, or comma separated)</Label>
          <textarea id="domains" name="domains" rows={4} placeholder={"springfield.k12.us\nportal.springfield.k12.us"}
            className="w-full rounded-lg border bg-background p-2 font-mono text-sm" />
          <div className="flex flex-wrap items-center gap-3">
            <Label htmlFor="file" className="text-sm text-muted-foreground">…or upload a CSV</Label>
            <input id="file" name="file" type="file" accept=".csv,.txt,text/csv,text/plain" className="text-sm" />
            <Button type="submit" disabled={pending} className="ml-auto">{pending ? "Adding…" : "Add domains"}</Button>
          </div>
        </>
      )}
    </ActionForm>
  );
}

export function PendingDomainsForm({ orgId, domains }: { orgId: string; domains: { id: string; hostname: string; parent: string | null }[] }) {
  return (
    <ActionForm action={setApproval} className="space-y-3">
      {(pending) => (
        <>
          <input type="hidden" name="orgId" value={orgId} />
          <ul className="max-h-80 divide-y overflow-auto rounded-lg border">
            {domains.map((d) => (
              <li key={d.id}>
                <label className="flex items-center gap-3 px-3 py-2 text-sm">
                  <input type="checkbox" name="ids" value={d.id} className="size-4" />
                  <span className="font-mono">{d.hostname}</span>
                  {d.parent && <span className="ml-auto text-xs text-muted-foreground">found under {d.parent}</span>}
                </label>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button type="submit" name="approval" value="approved" disabled={pending}>Approve selected</Button>
            <Button type="submit" name="approval" value="rejected" variant="outline" disabled={pending}>Reject selected</Button>
          </div>
        </>
      )}
    </ActionForm>
  );
}

export function InviteForm({ orgId }: { orgId: string }) {
  return (
    <ActionForm action={inviteUser} className="flex flex-wrap items-end gap-2">
      {(pending) => (
        <>
          <input type="hidden" name="orgId" value={orgId} />
          <div className="space-y-1">
            <Label htmlFor="invite-email">Email</Label>
            <Input id="invite-email" name="email" type="email" required className="w-64" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="invite-role">Role</Label>
            <select id="invite-role" name="role" className={selectCls} defaultValue="client_owner">
              <option value="client_owner">Owner (can authorize scans)</option>
              <option value="client_viewer">Viewer</option>
            </select>
          </div>
          <Button type="submit" disabled={pending}>{pending ? "Inviting…" : "Send invitation"}</Button>
        </>
      )}
    </ActionForm>
  );
}

export function JobButton({ orgId, kind, label, disabled }: { orgId: string; kind: "discovery" | "full"; label: string; disabled?: boolean }) {
  return (
    <ActionForm action={kind === "discovery" ? queueDiscovery : queueFullScan}>
      {(pending) => (
        <>
          <input type="hidden" name="orgId" value={orgId} />
          <Button type="submit" variant={kind === "full" ? "default" : "outline"} disabled={pending || disabled}>
            {pending ? "Queuing…" : label}
          </Button>
        </>
      )}
    </ActionForm>
  );
}

export function ConsultantVerifyForm({ orgId, domainId }: { orgId: string; domainId: string }) {
  return (
    <ActionForm action={consultantVerifyDomain} className="flex flex-wrap items-center gap-2">
      {(pending) => (
        <>
          <input type="hidden" name="orgId" value={orgId} /><input type="hidden" name="domainId" value={domainId} />
          <Input name="note" placeholder="How was ownership confirmed?" className="h-8 w-72" required minLength={5} maxLength={300} />
          <Button type="submit" size="sm" variant="outline" disabled={pending}>Mark verified</Button>
        </>
      )}
    </ActionForm>
  );
}

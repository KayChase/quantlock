"use client";

import { useActionState } from "react";
import { type SettingsState, checkVerification, savePrefs, startVerification } from "@/app/portal/settings-actions";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/portal/copy-button";

function Msg({ s }: { s: SettingsState }) {
  if (s.error) return <p role="alert" className="text-sm font-medium text-destructive">{s.error}</p>;
  if (s.message) return <p role="status" className="text-sm text-emerald-400">{s.message}</p>;
  return null;
}

export function PrefsForm({ orgId, alerts, digest }: { orgId: string; alerts: boolean; digest: string }) {
  const [s, action, pending] = useActionState<SettingsState, FormData>(savePrefs, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="orgId" value={orgId} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="alerts" defaultChecked={alerts} className="size-4" />
        Email me right away when something changes
      </label>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Summary email:
        <select name="digest" defaultValue={digest} className="h-9 rounded-lg border bg-background px-2">
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
          <option value="off">Off</option>
        </select>
      </label>
      <div className="flex items-center gap-3"><Button type="submit" variant="outline" disabled={pending}>Save</Button><Msg s={s} /></div>
    </form>
  );
}

export function VerifyDomain({ id, hostname, token, verifiedAt, method, lastError, canEdit }: {
  id: string; hostname: string; token: string | null; verifiedAt: string | null; method: string | null; lastError: string | null; canEdit: boolean;
}) {
  const [s1, start, p1] = useActionState<SettingsState, FormData>(startVerification, {});
  const [s2, check, p2] = useActionState<SettingsState, FormData>(checkVerification, {});
  const value = token ? `pqc-readiness-verification=${token}` : "";
  return (
    <li className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono">{hostname}</span>
        {verifiedAt ? (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">
            Verified{method === "consultant" ? " by your consultant" : method === "dns_txt" ? " (DNS)" : " (website file)"}
          </span>
        ) : <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-800">Not verified</span>}
      </div>
      {!verifiedAt && canEdit && !token && (
        <form action={start}><input type="hidden" name="domainId" value={id} /><Button type="submit" variant="outline" disabled={p1}>Verify this domain</Button><Msg s={s1} /></form>
      )}
      {!verifiedAt && token && (
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">Ask whoever manages your domain to do <strong>one</strong> of these, then click Check:</p>
          <div className="space-y-1">
            <p><strong>Option 1 (DNS):</strong> add a TXT record</p>
            <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1 rounded-lg bg-muted p-3 font-mono text-xs break-all">
              <dt className="text-muted-foreground">Name</dt><dd>_pqc-readiness.{hostname}</dd>
              <dt className="text-muted-foreground">Type</dt><dd>TXT</dd>
              <dt className="text-muted-foreground">Value</dt><dd>{value}</dd>
            </dl>
            <CopyButton text={value} label="Copy value" />
          </div>
          <div className="space-y-1">
            <p><strong>Option 2 (website):</strong> publish a file at <span className="font-mono break-all">https://{hostname}/.well-known/pqc-readiness.txt</span> containing the same value.</p>
          </div>
          {lastError && <p className="text-xs text-muted-foreground">Last check: {lastError}</p>}
          {canEdit && <form action={check} className="flex items-center gap-3"><input type="hidden" name="domainId" value={id} /><Button type="submit" disabled={p2}>{p2 ? "Checking…" : "Check now"}</Button><Msg s={s2} /></form>}
        </div>
      )}
    </li>
  );
}

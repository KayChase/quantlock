"use client";

import { useActionState } from "react";
import { attest, type PortalState } from "@/app/portal/actions";
import { Button } from "@/components/ui/button";

export function AttestForm({ orgId, statement }: { orgId: string; statement: string }) {
  const [state, action, pending] = useActionState<PortalState, FormData>(attest, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="orgId" value={orgId} />
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="confirm" required className="mt-0.5 size-4" />
        <span>{statement}</span>
      </label>
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Confirm"}</Button>
      {state.error && <p role="alert" className="text-sm font-medium text-destructive">{state.error}</p>}
      {state.message && <p role="status" className="text-sm text-emerald-400">{state.message}</p>}
    </form>
  );
}

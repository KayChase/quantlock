"use client";

import { useActionState } from "react";
import { startFreeCheck, type FormState } from "@/app/actions/free-check";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { track } from "@/lib/analytics";

export function FreeCheckForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(startFreeCheck, {});
  return (
    <form action={action} onSubmit={() => track("free_check_submitted")} className="w-full max-w-xl space-y-3" aria-describedby="check-help">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="domain" className="sr-only">
          Your website address
        </label>
        <Input
          id="domain"
          name="domain"
          required
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="yourschool.org"
          disabled={pending}
          aria-invalid={state.error ? true : undefined}
          className="h-11 text-base"
        />
        {/* Honeypot: hidden from people and assistive tech; bots fill it in. */}
        <input
          type="text"
          name="company_website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="hidden"
        />
        <Button type="submit" disabled={pending} className="h-11 px-5 text-base">
          {pending ? "Checking…" : "Check my website"}
        </Button>
      </div>
      <p id="check-help" className="text-sm text-muted-foreground" aria-live="polite">
        {pending
          ? "Connecting to your site the same way a browser does. This usually takes 5–15 seconds."
          : "Free. No signup. We only do what a web browser does: open a secure connection and read what your server offers."}
      </p>
      {state.error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}

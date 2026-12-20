"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { site } from "@/config/site";

/**
 * Shared body for error.tsx boundaries. In production, server errors arrive with
 * a generic message plus a digest, so we show the digest (it matches server logs)
 * and never the raw message.
 */
export function ErrorPanel({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as { digest?: unknown }).digest ?? "") : "";
  return (
    <div role="alert" className="mx-auto max-w-xl space-y-4 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="text-muted-foreground">
        This page didn&apos;t load. It&apos;s usually temporary, so please try again. If it keeps
        happening, email <a className="underline" href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>
        {digest ? <> and mention reference <code className="font-mono text-sm">{digest}</code></> : null}.
      </p>
      <Button onClick={() => retry()}>Try again</Button>
    </div>
  );
}

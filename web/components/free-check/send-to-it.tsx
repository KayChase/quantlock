"use client";

import { Check, Copy, Mail } from "lucide-react";
import { useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";

/** Copy or email the whole fix list, so a visitor can hand it to whoever runs their site. */
export function SendToIt({ text, mailBody, subject, count }: { text: string; mailBody: string; subject: string; count: number }) {
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  const preview = useRef<HTMLDetailsElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("done");
    } catch {
      setCopied("failed"); // e.g. clipboard blocked: open the preview so the text can be selected
      if (preview.current) preview.current.open = true;
    }
    setTimeout(() => setCopied("idle"), 2500);
  }
  return (
    <section aria-labelledby="send-heading" className="space-y-3 rounded-xl border bg-card/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="send-heading" className="font-medium">Send this to whoever runs your website</h2>
          <p className="text-sm text-muted-foreground">
            {count} {count === 1 ? "fix" : "fixes"}, written as a request they can act on.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={copy}>
            {copied === "done" ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
            {copied === "done" ? "Copied" : "Copy fix list"}
          </Button>
          <a
            className={buttonVariants({ variant: "outline" })}
            href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(mailBody)}`}
          >
            <Mail aria-hidden className="size-4" />
            Email it
          </a>
        </div>
      </div>
      <p aria-live="polite" className="sr-only">{copied === "done" ? "Fix list copied" : copied === "failed" ? "Couldn't copy. Select the text below instead." : ""}</p>
      {copied === "failed" && <p className="text-sm text-amber-400">Your browser blocked copying. Select the text below and copy it.</p>}
      <details ref={preview} className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Preview the message</summary>
        <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-muted/60 p-3 font-mono text-xs whitespace-pre-wrap">{text}</pre>
      </details>
    </section>
  );
}

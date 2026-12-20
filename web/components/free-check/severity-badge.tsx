import type { Severity } from "@/lib/findings";
import { cn } from "@/lib/utils";

// Text label plus color, so severity never depends on color alone.
const styles: Record<Severity, { label: string; cls: string }> = {
  high: { label: "High", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200" },
  medium: { label: "Medium", cls: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  low: { label: "Low", cls: "bg-muted text-foreground" },
};

export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  const s = styles[severity];
  return (
    <span className={cn("inline-flex h-6 w-16 shrink-0 items-center justify-center rounded-full text-xs font-semibold", s.cls, className)}>
      {s.label}
    </span>
  );
}

import type { Grade } from "@/config/grading";
import { cn } from "@/lib/utils";

// Each pair meets WCAG AA contrast for large text (3:1) or better.
const styles: Record<Grade, string> = {
  A: "bg-emerald-700 text-white",
  B: "bg-emerald-200 text-emerald-950",
  C: "bg-amber-300 text-amber-950",
  D: "bg-orange-700 text-white",
  F: "bg-red-700 text-white",
};

export function GradeBadge({ grade, className }: { grade: Grade; className?: string }) {
  return (
    <div
      className={cn(
        "flex size-24 shrink-0 items-center justify-center rounded-2xl text-5xl font-semibold",
        styles[grade],
        className,
      )}
      role="img"
      aria-label={`Grade ${grade}`}
    >
      {grade}
    </div>
  );
}

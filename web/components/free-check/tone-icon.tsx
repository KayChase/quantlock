import { CircleAlert, CircleCheck, CircleHelp, CircleX } from "lucide-react";
import type { Tone } from "@/lib/free-check/summary";

const map = {
  good: { Icon: CircleCheck, cls: "text-emerald-400", label: "Good" },
  warn: { Icon: CircleAlert, cls: "text-amber-400", label: "Needs attention" },
  bad: { Icon: CircleX, cls: "text-red-400", label: "Problem" },
  unknown: { Icon: CircleHelp, cls: "text-muted-foreground", label: "Unknown" },
} as const;

export function ToneIcon({ tone }: { tone: Tone }) {
  const { Icon, cls, label } = map[tone];
  return <Icon className={`mt-0.5 size-5 shrink-0 ${cls}`} aria-label={label} role="img" />;
}

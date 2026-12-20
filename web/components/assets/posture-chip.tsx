import { cn } from "@/lib/utils";

export type Posture = "pq_ready" | "tls13_no_pq" | "legacy" | "unreachable" | "not_checked";

// Client-facing labels from the spec. Colors meet WCAG AA for small text.
export const postureMeta: Record<Posture, { label: string; cls: string; help: string }> = {
  pq_ready: { label: "PQ-ready", cls: "bg-emerald-100 text-emerald-900", help: "Uses quantum-safe encryption" },
  tls13_no_pq: { label: "TLS 1.3 only", cls: "bg-amber-100 text-amber-900", help: "Modern, but not quantum-safe yet" },
  legacy: { label: "Legacy", cls: "bg-red-100 text-red-900", help: "Doesn't support the current standard" },
  unreachable: { label: "Unreachable", cls: "bg-zinc-200 text-zinc-800", help: "We couldn't connect" },
  not_checked: { label: "Not checked", cls: "bg-zinc-100 text-zinc-700", help: "No result yet" },
};

export function toPosture(value: string | null | undefined): Posture {
  return value && value in postureMeta ? (value as Posture) : "not_checked";
}

export function PostureChip({ posture }: { posture: Posture }) {
  const m = postureMeta[posture];
  return (
    <span title={m.help} className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", m.cls)}>
      {m.label}
    </span>
  );
}

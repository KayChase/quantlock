import { setRoadmapStatus } from "@/app/portal/assessment-actions";
import { type Effort, type Owner, type Priority, effortLabels, ownerLabels, priorityLabels } from "@/lib/assessment/roadmap";
import { cn } from "@/lib/utils";

export type RoadmapRow = {
  id: string; title: string; why: string; owner: Owner; effort: Effort; priority: Priority;
  technical_detail: string | null; status: "not_started" | "in_progress" | "done"; active: boolean; resolved_at: string | null;
};

const priorityCls: Record<Priority, string> = {
  fix_now: "bg-red-100 text-red-900", plan_this_year: "bg-amber-100 text-amber-900",
  ask_vendor: "bg-sky-100 text-sky-900", monitor: "bg-zinc-100 text-zinc-800",
};
const statusLabels = { not_started: "Not started", in_progress: "In progress", done: "Done" } as const;

export function RoadmapList({ items, editable }: { items: RoadmapRow[]; editable: boolean }) {
  return (
    <ol className="space-y-4">
      {items.map((it, i) => (
        <li key={it.id} className="rounded-xl border p-5">
          <div className="flex flex-wrap items-start gap-3">
            <span className="mt-0.5 text-sm text-muted-foreground tabular-nums">{i + 1}.</span>
            <div className="min-w-0 flex-1 space-y-2">
              <h3 className="font-medium">{it.title}</h3>
              <p className="text-sm text-muted-foreground">{it.why}</p>
              <p className="flex flex-wrap gap-2 text-xs">
                <span className={cn("rounded-full px-2 py-0.5 font-medium", priorityCls[it.priority])}>{priorityLabels[it.priority]}</span>
                <span className="rounded-full bg-muted px-2 py-0.5">Who: {ownerLabels[it.owner]}</span>
                <span className="rounded-full bg-muted px-2 py-0.5">Effort: {effortLabels[it.effort]}</span>
              </p>
              {it.technical_detail && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground">Technical detail for IT staff</summary>
                  <pre className="mt-2 rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap break-words">{it.technical_detail}</pre>
                </details>
              )}
            </div>
            {editable ? (
              // keyed on status so the select re-reads its value after a save refreshes the page
              <form key={`${it.id}-${it.status}`} action={setRoadmapStatus} className="flex items-center gap-2">
                <input type="hidden" name="id" value={it.id} />
                <label className="sr-only" htmlFor={`status-${it.id}`}>Status</label>
                <select id={`status-${it.id}`} name="status" defaultValue={it.status} className="h-9 rounded-lg border bg-background px-2 text-sm">
                  {Object.entries(statusLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <button className="h-9 rounded-lg border px-3 text-sm hover:bg-muted">Update</button>
              </form>
            ) : (
              <span className="text-sm text-muted-foreground">{statusLabels[it.status]}</span>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

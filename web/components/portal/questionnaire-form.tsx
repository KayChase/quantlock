"use client";

import { useActionState, useMemo, useState } from "react";
import { type SaveState, saveQuestionnaire } from "@/app/portal/assessment-actions";
import { type Answers, IDK, type Question, type VendorEntry, questions } from "@/config/questionnaire";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Raw form state: what the user has picked, before server-side validation.
type Raw = Record<string, string | string[] | VendorEntry[] | undefined>;

function toAnswers(raw: Raw): Answers {
  const a: Answers = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) continue;
    a[k] = v === IDK || (Array.isArray(v) && (v as string[]).includes(IDK)) ? { value: null, unknown: true } : { value: v, unknown: false };
  }
  return a;
}

export function QuestionnaireForm({ orgId, initial, readOnly }: { orgId: string; initial: Raw; readOnly?: boolean }) {
  const [raw, setRaw] = useState<Raw>(initial);
  const [state, action, pending] = useActionState<SaveState, FormData>(saveQuestionnaire, {});
  const answers = useMemo(() => toAnswers(raw), [raw]);
  const visible = questions.filter((q) => !q.showIf || q.showIf(answers));
  const answered = visible.filter((q) => answers[q.key]).length;
  const set = (key: string, v: Raw[string]) => setRaw((r) => ({ ...r, [key]: v }));

  return (
    <form action={action} className="space-y-8">
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="payload" value={JSON.stringify(Object.fromEntries(visible.map((q) => [q.key, raw[q.key] ?? null])))} />
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {answered} of {visible.length} answered. You can save part-way and come back.
      </p>
      {visible.map((q, i) => (
        <fieldset key={q.key} disabled={readOnly || pending} className="space-y-3 rounded-xl border p-5">
          <legend className="px-1 font-medium">{i + 1}. {q.label}</legend>
          {q.help && <p className="text-sm text-muted-foreground">{q.help}</p>}
          <Field q={q} value={raw[q.key]} onChange={(v) => set(q.key, v)} />
          {state.fieldErrors?.[q.key] && <p role="alert" className="text-sm text-destructive">{state.fieldErrors[q.key]}</p>}
        </fieldset>
      ))}
      {!readOnly && (
        <div className="sticky bottom-0 flex items-center gap-4 border-t bg-background py-4">
          <Button type="submit" disabled={pending} className="h-10 px-5">{pending ? "Saving…" : "Save answers"}</Button>
          {state.error && <p role="alert" className="text-sm font-medium text-destructive">{state.error}</p>}
          {state.message && <p role="status" className="text-sm text-emerald-400">{state.message}</p>}
        </div>
      )}
    </form>
  );
}

function IdkOption({ checked, onChange, name, type = "radio" }: { checked: boolean; onChange: () => void; name: string; type?: "radio" | "checkbox" }) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      <input type={type} name={name} checked={checked} onChange={onChange} className="size-4" />
      I don&apos;t know
    </label>
  );
}

function Field({ q, value, onChange }: { q: Question; value: Raw[string]; onChange: (v: Raw[string]) => void }) {
  const isIdk = value === IDK || (Array.isArray(value) && (value as string[]).includes(IDK));
  switch (q.type) {
    case "single":
      return (
        <div className="space-y-2">
          {q.options.map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-sm">
              <input type="radio" name={q.key} checked={value === o.value} onChange={() => onChange(o.value)} className="size-4" />
              {o.label}
            </label>
          ))}
          <IdkOption name={q.key} checked={isIdk} onChange={() => onChange(IDK)} />
        </div>
      );
    case "multi": {
      const sel = Array.isArray(value) ? (value as string[]) : [];
      const toggle = (v: string) => {
        if (q.exclusive?.includes(v)) return onChange(sel.includes(v) ? [] : [v]);
        const base = sel.filter((x) => x !== IDK && !q.exclusive?.includes(x));
        onChange(base.includes(v) ? base.filter((x) => x !== v) : [...base, v]);
      };
      return (
        <div className="space-y-2">
          {q.options.map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={sel.includes(o.value)} onChange={() => toggle(o.value)} className="size-4" />
              {o.label}
            </label>
          ))}
          <IdkOption type="checkbox" name={`${q.key}-idk`} checked={isIdk} onChange={() => onChange(isIdk ? [] : [IDK])} />
        </div>
      );
    }
    case "text":
      return (
        <div className="space-y-2">
          <Input aria-label={q.label} value={isIdk || typeof value !== "string" ? "" : value} placeholder={q.placeholder}
            maxLength={q.maxLength ?? 200} disabled={isIdk} onChange={(e) => onChange(e.target.value)} className="max-w-md" />
          <IdkOption type="checkbox" name={`${q.key}-idk`} checked={isIdk} onChange={() => onChange(isIdk ? "" : IDK)} />
        </div>
      );
    case "vendors": {
      const list = isIdk || !Array.isArray(value) ? [] : (value as VendorEntry[]);
      const rows = [...list, ...Array(Math.max(0, Math.min(q.max, list.length + 1) - list.length)).fill({ name: "", category: "other" })].slice(0, q.max);
      const update = (i: number, patch: Partial<VendorEntry>) => {
        const next = rows.map((r, j) => (j === i ? { ...r, ...patch } : r)).filter((r) => r.name.trim() || r === rows[i]);
        onChange(next.filter((r) => r.name.trim()));
      };
      return (
        <div className="space-y-2">
          {!isIdk && rows.map((r, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <Input aria-label={`Vendor ${i + 1} name`} placeholder="Company or product name" value={r.name}
                onChange={(e) => update(i, { name: e.target.value })} className="w-64" maxLength={120} />
              <select aria-label={`Vendor ${i + 1} type`} value={r.category} onChange={(e) => update(i, { category: e.target.value })}
                className="h-9 rounded-lg border bg-background px-2 text-sm">
                {q.categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
          ))}
          <IdkOption type="checkbox" name={`${q.key}-idk`} checked={isIdk} onChange={() => onChange(isIdk ? [] : (IDK as unknown as VendorEntry[]))} />
        </div>
      );
    }
  }
}

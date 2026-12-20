import { type Answers, type AnswerValue, IDK, type Question, type VendorEntry, questions } from "@/config/questionnaire";

export function visibleQuestions(answers: Answers): Question[] {
  return questions.filter((q) => !q.showIf || q.showIf(answers));
}

export type Sanitized = { value: AnswerValue | null; unknown: boolean } | { error: string };

const clean = (s: string, max = 200) => s.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

/** Validate raw form input against the question definition. Never trust option values from the browser. */
export function sanitizeAnswer(q: Question, raw: unknown): Sanitized {
  if (raw === IDK || (Array.isArray(raw) && raw.includes(IDK))) return { value: null, unknown: true };
  switch (q.type) {
    case "single": {
      if (typeof raw !== "string" || !q.options.some((o) => o.value === raw)) return { error: "Choose an option." };
      return { value: raw, unknown: false };
    }
    case "multi": {
      const vals = (Array.isArray(raw) ? raw : [raw]).filter((v): v is string => typeof v === "string");
      const allowed = vals.filter((v) => q.options.some((o) => o.value === v));
      const unique = [...new Set(allowed)];
      if (!unique.length) return { error: "Choose at least one option." };
      const exclusive = unique.find((v) => q.exclusive?.includes(v));
      if (exclusive && unique.length > 1) return { error: `"${q.options.find((o) => o.value === exclusive)?.label}" can't be combined with other choices.` };
      return { value: unique, unknown: false };
    }
    case "text": {
      if (typeof raw !== "string" || !clean(raw)) return { error: "Enter an answer, or choose \"I don't know\"." };
      return { value: clean(raw, q.maxLength ?? 200), unknown: false };
    }
    case "vendors": {
      const list = (Array.isArray(raw) ? raw : []) as Partial<VendorEntry>[];
      const out: VendorEntry[] = [];
      for (const v of list) {
        const name = typeof v?.name === "string" ? clean(v.name, 120) : "";
        if (!name) continue;
        const category = q.categories.some((c) => c.value === v.category) ? (v.category as string) : "other";
        if (!out.some((o) => o.name.toLowerCase() === name.toLowerCase())) out.push({ name, category });
      }
      if (!out.length) return { error: "Add at least one vendor, or choose \"I don't know\"." };
      return { value: out.slice(0, q.max), unknown: false };
    }
  }
}

export type Progress = { answered: number; unknown: number; total: number; complete: boolean };

export function progress(answers: Answers): Progress {
  const visible = visibleQuestions(answers);
  let answered = 0;
  let unknown = 0;
  for (const q of visible) {
    const a = answers[q.key];
    if (!a) continue;
    if (a.unknown) unknown++;
    else answered++;
  }
  return { answered, unknown, total: visible.length, complete: answered + unknown === visible.length };
}

export type VendorRow = { name: string; category: string; source_question: string };

/** Vendors to write to the email list, derived from answers. */
export function vendorsFromAnswers(answers: Answers): VendorRow[] {
  const out: VendorRow[] = [];
  const add = (name: string, category: string, source: string) => {
    if (name && !out.some((o) => o.name.toLowerCase() === name.toLowerCase() && o.category === category)) {
      out.push({ name, category, source_question: source });
    }
  };
  for (const q of visibleQuestions(answers)) {
    const a = answers[q.key];
    if (!a || a.unknown || a.value === null) continue;
    if (q.type === "vendors") {
      for (const v of a.value as VendorEntry[]) add(v.name, v.category, q.key);
    } else if (q.vendorCategory && q.type === "text") {
      add(a.value as string, q.vendorCategory, q.key);
    } else if (q.vendorCategory && (q.type === "single" || q.type === "multi")) {
      const values = Array.isArray(a.value) ? (a.value as string[]) : [a.value as string];
      for (const v of values) {
        // "Our own server" / "Someone else" / "none" aren't companies to email.
        if (["self", "other", "none"].includes(v)) continue;
        const label = q.options.find((o) => o.value === v)?.label.replace(/ \(.*\)$/, "");
        if (label) add(label, q.vendorCategory, q.key);
      }
    }
  }
  return out;
}

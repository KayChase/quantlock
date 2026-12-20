// Tiny safe HTML builder. Every interpolated value is escaped unless it's a SafeHtml
// produced by this same helper. That's the property React gave us, without react-dom/server
// (which Next.js doesn't allow in app code).

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

export class SafeHtml {
  constructor(readonly value: string) {}
  toString() {
    return this.value;
  }
}

type Part = SafeHtml | string | number | null | undefined | false | Part[];

function emit(v: Part): string {
  if (v === null || v === undefined || v === false) return "";
  if (Array.isArray(v)) return v.map(emit).join("");
  if (v instanceof SafeHtml) return v.value;
  return escapeHtml(String(v));
}

/** html`<p>${userText}</p>`: userText is escaped. Nest html`` results freely. */
export function html(strings: TemplateStringsArray, ...values: Part[]): SafeHtml {
  let out = strings[0];
  values.forEach((v, i) => (out += emit(v) + strings[i + 1]));
  return new SafeHtml(out);
}

/** Only for constant markup/CSS written in this codebase, never for data. */
export const trusted = (s: string) => new SafeHtml(s);

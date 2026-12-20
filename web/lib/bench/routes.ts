// Pure helpers for the admin bench proxy (no server-only import, so they can be tested).

const ID = String.raw`\d{8}-\d{6}-[0-9a-f]{6}`;
// Every bench API route the dashboard may reach, by method. Anything else is refused.
const ROUTES: Record<"GET" | "POST", RegExp[]> = {
  GET: [/^status$/, /^tests$/, new RegExp(`^tests/${ID}$`), new RegExp(`^tests/${ID}/snapshots\\.csv$`),
        /^pqc$/, new RegExp(`^pqc/${ID}$`), /^report\.html$/],
  POST: [/^tests$/, new RegExp(`^tests/${ID}/stop$`), /^emergency-stop$/, /^pqc$/, new RegExp(`^pqc/${ID}/stop$`)],
};
const QUERY_KEYS = new Set(["since", "test", "pqc"]);

export function allowedRoute(method: string, path: string): boolean {
  return (method === "GET" || method === "POST") && ROUTES[method].some((r) => r.test(path));
}

export function safeQuery(params: URLSearchParams): string {
  const out = new URLSearchParams();
  for (const [k, v] of params) if (QUERY_KEYS.has(k) && /^[\w-]{1,40}$/.test(v)) out.set(k, v);
  const s = out.toString();
  return s ? `?${s}` : "";
}

/** Audit-log name for a state-changing call, or null for reads. */
export function auditAction(method: string, path: string): string | null {
  if (method !== "POST") return null;
  if (path === "tests") return "bench.test_started";
  if (path === "pqc") return "bench.pqc_started";
  if (path === "emergency-stop") return "bench.emergency_stop";
  if (path.startsWith("tests/")) return "bench.test_stopped";
  if (path.startsWith("pqc/")) return "bench.pqc_stopped";
  return null;
}

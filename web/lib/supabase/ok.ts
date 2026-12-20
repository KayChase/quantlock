/**
 * Unwrap a Supabase query result, throwing on error.
 *
 * Why: supabase-js returns errors instead of throwing, and `const { data } = ...`
 * silently drops them. A failed query then renders as "No reports yet" or an
 * empty dashboard, which is fake data. Throwing sends the user to the error
 * boundary instead. Only the error code goes in the message; details stay in
 * server logs (and Next replaces server error messages in production anyway).
 */
type Result = { data: unknown; error: { message: string; code?: string } | null };

export class QueryError extends Error {
  constructor(public readonly code: string | undefined, detail: string) {
    super(`Database query failed${code ? ` (${code})` : ""}`);
    this.name = "QueryError";
    // When Next.js finishes a prerender early it cancels pending fetches on purpose;
    // React handles that, so it isn't worth an error line in the logs.
    if (!detail.includes("During prerendering")) console.error("Supabase query failed:", code, detail);
  }
}

export function ok<R extends Result>(res: R): R["data"] {
  if (res.error) throw new QueryError(res.error.code, res.error.message);
  return res.data;
}

// Takes the queries (not their awaited results) so TypeScript keeps the tuple
// types; `allOk(await Promise.all([...]))` loses them to contextual typing.
type DataOf<P> = Awaited<P> extends { data: infer D } ? D : never;

export async function allOk<const Q extends readonly unknown[]>(
  queries: Q,
): Promise<{ -readonly [K in keyof Q]: DataOf<Q[K]> }> {
  const results = (await Promise.all(queries)) as Result[];
  return results.map(ok) as { -readonly [K in keyof Q]: DataOf<Q[K]> };
}

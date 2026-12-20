import "server-only";

/** The benchmark lab is on only where BENCH_URL is set (local development). */
export function benchConfig(): { url: string; token: string } | null {
  const url = process.env.BENCH_URL;
  const token = process.env.BENCH_API_TOKEN;
  if (!url || !token || token.length < 32) return null;
  return { url: url.replace(/\/+$/, ""), token };
}

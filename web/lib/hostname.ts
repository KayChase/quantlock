// Light client/server-side normalization so cache keys and rate-limit buckets
// are consistent. The scanner's guard is the authority on what may be scanned.
export function normalizeHostname(raw: string): string | null {
  let value = raw.trim();
  if (!value || value.length > 300) return null;
  if (!value.includes("://")) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  // URL() lowercases and converts internationalized names to punycode.
  const host = url.hostname.replace(/\.$/, "");
  if (!host.includes(".") || host.startsWith("[")) return null;
  if (/^[\d.]+$/.test(host)) return null; // IPv4 literal
  if (!/^[a-z0-9.-]+$/.test(host)) return null;
  return host;
}

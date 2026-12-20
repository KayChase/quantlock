import { normalizeHostname } from "@/lib/hostname";

export const MAX_BULK_DOMAINS = 500;

export type ParsedDomains = { valid: string[]; invalid: string[]; duplicates: number; truncated: boolean };

/**
 * Accepts a pasted list or CSV text: one per line, or separated by commas,
 * semicolons, tabs or spaces. Pasted URLs are reduced to their hostname. A CSV
 * header row ("domain", "hostname", "website"...) is skipped automatically.
 */
export function parseDomainList(text: string): ParsedDomains {
  const tokens = text
    .split(/[\s,;]+/)
    .map((t) => t.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  for (const token of tokens) {
    if (/^(domain|domains|hostname|host|website|url|site|name)s?$/i.test(token)) continue;
    const host = normalizeHostname(token);
    if (!host) {
      if (invalid.length < 50) invalid.push(token.slice(0, 100));
      continue;
    }
    if (seen.has(host)) {
      duplicates++;
      continue;
    }
    seen.add(host);
    valid.push(host);
  }
  return {
    valid: valid.slice(0, MAX_BULK_DOMAINS),
    invalid,
    duplicates,
    truncated: valid.length > MAX_BULK_DOMAINS,
  };
}

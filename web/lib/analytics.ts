/**
 * Analytics hook. Off unless NEXT_PUBLIC_PLAUSIBLE_DOMAIN is set.
 *
 * Why Plausible-style: no cookies and no personal data, so there's no consent
 * banner and nothing to explain to a school's privacy officer. Events are a
 * fixed list with no free-text properties, so a hostname, email or org name can
 * never end up in analytics by accident (a checked hostname reveals who is
 * worried about their security). Result pages carry a private link in their URL,
 * so nothing is ever sent from them (see the exclusions in components/site/analytics.tsx).
 */
export type AnalyticsEvent =
  | "free_check_submitted"
  | "book_audit_clicked"
  | "audit_request_submitted";

type Plausible = (event: string, options?: { props?: Record<string, string> }) => void;

export const analyticsDomain = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN || "";
export const analyticsScript = process.env.NEXT_PUBLIC_PLAUSIBLE_SCRIPT || "https://plausible.io/js/script.js";

export type EventSource = "header" | "home";

export function track(event: AnalyticsEvent, props?: { source?: EventSource }): void {
  if (typeof window === "undefined") return;
  const p = (window as unknown as { plausible?: Plausible }).plausible;
  if (p) p(event, props ? { props } : undefined);
  else if (process.env.NODE_ENV === "development") console.debug("[analytics]", event, props ?? {});
}

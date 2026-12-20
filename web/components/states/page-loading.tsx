/**
 * Suspense fallback for pages. role="status" makes screen readers announce it;
 * the skeleton bars keep the layout from jumping when content arrives.
 */
export function PageLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="h-7 w-1/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div aria-hidden className="h-4 w-2/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div aria-hidden className="h-32 w-full animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
    </div>
  );
}

import Script from "next/script";
import { analyticsDomain, analyticsScript } from "@/lib/analytics";

/** Loads the analytics script only when configured. Pages under /admin, /portal,
 *  /check and /reports are excluded so client areas are never tracked. */
export function Analytics() {
  if (!analyticsDomain) return null;
  return (
    <Script
      defer
      data-domain={analyticsDomain}
      data-exclude="/admin/**, /portal/**, /check/**, /reports/**, /auth/**"
      src={analyticsScript}
      strategy="afterInteractive"
    />
  );
}

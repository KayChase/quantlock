"use client";

import { usePathname } from "next/navigation";
import { Suspense } from "react";

/** Signed-in pages (admin, client portal, reports) use the full width, so the big
 *  glowing shield would sit behind buttons and tables there. Fade it right back on
 *  those pages; keep it bright on the public marketing pages. */
const APP_PAGES = /^\/(admin|portal|reports|auth)(\/|$)/;

function Fader({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  return <div className={APP_PAGES.test(pathname) ? "opacity-20" : undefined}>{children}</div>;
}

// usePathname() is request data on dynamic routes, so it must sit inside Suspense
// for prerendering. The fallback draws the shield unfaded until the path is known.
export function ShieldLayer({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div>{children}</div>}>
      <Fader>{children}</Fader>
    </Suspense>
  );
}

"use client";

import Link from "next/link";

/** Small-screen menu. <details> works without JavaScript and is keyboard and
 *  screen-reader accessible out of the box. Closes itself when a link is chosen
 *  (the header stays mounted across client-side navigations). The account link
 *  (log in, Admin or My portal) is passed in as children from the server. */
export function MobileNav({ items, children }: { items: { href: string; label: string }[]; children?: React.ReactNode }) {
  return (
    <details className="group relative sm:hidden">
      <summary className="flex h-9 cursor-pointer list-none items-center rounded-md px-2 text-sm text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        Menu
      </summary>
      <nav aria-label="Main" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) e.currentTarget.closest("details")?.removeAttribute("open"); }} className="absolute right-0 z-40 mt-2 flex w-48 flex-col rounded-lg border bg-background p-2 shadow-md">
        {items.map((n) => (
          <Link key={n.href} href={n.href} className="rounded px-3 py-2 text-sm hover:bg-muted">
            {n.label}
          </Link>
        ))}
        {children}
      </nav>
    </details>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { cn } from "@/lib/utils";

type Props = { href: string; exact?: boolean; className?: string; children: React.ReactNode };

const base = "text-muted-foreground hover:text-foreground";

/**
 * Nav link that marks the current page for screen readers (aria-current) and
 * visually. The pathname is only known at request time on dynamic routes, so the
 * prerendered shell has a plain link and the highlighted one streams in.
 */
export function NavLink(props: Props) {
  return (
    <Suspense fallback={<Link href={props.href} className={cn(base, props.className)}>{props.children}</Link>}>
      <ActiveLink {...props} />
    </Suspense>
  );
}

function ActiveLink({ href, exact = false, className, children }: Props) {
  const path = usePathname();
  const active = exact ? path === href : path === href || path.startsWith(`${href}/`);
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cn(base, active && "font-medium text-foreground", className)}>
      {children}
    </Link>
  );
}

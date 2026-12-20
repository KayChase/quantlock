import Link from "next/link";
import { Suspense } from "react";
import { accountTarget, SIGNED_OUT, type AccountTarget } from "@/components/site/account-link";
import { NavLink } from "@/components/site/nav-link";
import { MobileNav } from "@/components/site/mobile-nav";
import { TrackedLink } from "@/components/site/tracked-link";
import { buttonVariants } from "@/components/ui/button";
import { site } from "@/config/site";

const nav = [
  { href: "/how-we-score", label: "How we score" },
  { href: "/about", label: "About" },
];

export function SiteHeader() {
  return (
    <header className="border-b">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-3 px-4 sm:gap-6">
        <Link href="/" className="truncate font-semibold tracking-tight">
          {site.name}
        </Link>
        <nav aria-label="Main" className="hidden gap-5 text-sm text-muted-foreground sm:flex">
          {nav.map((n) => (
            <NavLink key={n.href} href={n.href}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <Suspense fallback={<DesktopAccount target={SIGNED_OUT} />}>
          <DesktopAccountLoader />
        </Suspense>
        <div className="ml-auto flex items-center gap-2 sm:ml-0">
          <MobileNav items={nav}>
            <Suspense fallback={<MobileAccount target={SIGNED_OUT} />}>
              <MobileAccountLoader />
            </Suspense>
          </MobileNav>
          <TrackedLink event="book_audit_clicked" source="header" href="/request-audit" className={buttonVariants({ size: "sm" })}>
            Get a free audit
          </TrackedLink>
        </div>
      </div>
    </header>
  );
}

const desktopCls = "ml-auto hidden text-sm text-muted-foreground hover:text-foreground sm:inline";

function DesktopAccount({ target }: { target: AccountTarget }) {
  return <Link href={target.href} className={desktopCls}>{target.label}</Link>;
}

async function DesktopAccountLoader() {
  return <DesktopAccount target={await accountTarget()} />;
}

function MobileAccount({ target }: { target: AccountTarget }) {
  return <Link href={target.href} className="rounded px-3 py-2 text-sm hover:bg-muted">{target.label}</Link>;
}

async function MobileAccountLoader() {
  return <MobileAccount target={await accountTarget()} />;
}

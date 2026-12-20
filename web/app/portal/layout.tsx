import type { Metadata } from "next";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { NavLink } from "@/components/site/nav-link";

export const metadata: Metadata = { title: { default: "Your portal", template: "%s · Portal" }, robots: { index: false } };

const nav = [
  { href: "/portal", label: "Dashboard" },
  { href: "/portal/roadmap", label: "Roadmap" },
  { href: "/portal/vendors", label: "Vendor questions" },
  { href: "/portal/reports", label: "Reports" },
  { href: "/portal/questionnaire", label: "Questionnaire" },
  { href: "/portal/settings", label: "Settings" },
];

export default function PortalLayout({ children }: LayoutProps<"/portal">) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="border-b bg-muted/40">
        <nav aria-label="Portal" className="mx-auto flex min-h-11 w-full max-w-5xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 text-sm">
          {nav.map((n) => (
            <NavLink key={n.href} href={n.href} exact={n.href === "/portal"}>{n.label}</NavLink>
          ))}
          <div className="ml-auto"><SignOutButton /></div>
        </nav>
      </div>
      <main className="mx-auto w-full max-w-5xl px-4 py-8">{children}</main>
    </div>
  );
}

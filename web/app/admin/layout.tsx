import type { Metadata } from "next";
import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { NavLink } from "@/components/site/nav-link";
import { PageLoading } from "@/components/states/page-loading";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin" }, robots: { index: false } };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="border-b bg-muted/40">
        <nav aria-label="Admin" className="mx-auto flex min-h-11 w-full max-w-6xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 text-sm">
          <span className="font-medium">Consultant admin</span>
          <NavLink href="/admin" exact>Clients</NavLink>
          <NavLink href="/admin/requests">Requests</NavLink>
          <NavLink href="/admin/bench">Benchmark lab</NavLink>
          <NavLink href="/admin/audit">Audit log</NavLink>
          <div className="ml-auto">
            <SignOutButton />
          </div>
        </nav>
      </div>
      <Suspense fallback={<div className="mx-auto w-full max-w-6xl px-4 py-8"><PageLoading /></div>}>
        <AdminGate>{children}</AdminGate>
      </Suspense>
    </div>
  );
}

async function AdminGate({ children }: { children: React.ReactNode }) {
  await requireAdmin(); // RLS still enforces this on every query
  return <main className="mx-auto w-full max-w-6xl px-4 py-8">{children}</main>;
}

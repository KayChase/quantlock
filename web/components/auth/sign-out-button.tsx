"use client";

import { useTransition } from "react";
import { signOut } from "@/app/actions/auth";

/**
 * Signs out, then does a FULL page load. A client-side navigation would keep
 * recently visited pages mounted (hidden) in the browser, leaving client data in
 * memory on shared office computers.
 */
export function SignOutButton() {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await signOut();
          window.location.replace("/login");
        })
      }
      className="text-muted-foreground hover:text-foreground"
    >
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}

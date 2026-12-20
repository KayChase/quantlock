import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { SetPasswordForm } from "@/components/auth/forms";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Choose a password", robots: { index: false } };

export default function SetPasswordPage() {
  return (
    <AuthCard title="Choose a password">
      <Suspense fallback={null}>
        <Gate />
      </Suspense>
    </AuthCard>
  );
}

async function Gate() {
  const user = await requireUser(); // the invite/reset link signed them in
  return (
    <>
      <p className="mb-6 text-sm text-muted-foreground">Signed in as {user.email}.</p>
      <SetPasswordForm />
    </>
  );
}

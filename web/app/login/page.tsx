import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/forms";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthCard title="Sign in" intro="For clients and consultants. Accounts are by invitation.">
      <Suspense fallback={<LoginForm linkError={false} />}>
        {searchParams.then((sp) => (
          <LoginForm linkError={sp.error === "link"} />
        ))}
      </Suspense>
    </AuthCard>
  );
}

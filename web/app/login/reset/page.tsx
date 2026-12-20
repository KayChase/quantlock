import type { Metadata } from "next";
import { AuthCard } from "@/components/auth/auth-card";
import { ResetForm } from "@/components/auth/forms";

export const metadata: Metadata = { title: "Reset password", robots: { index: false } };

export default function ResetPage() {
  return (
    <AuthCard title="Reset your password" intro="We'll email you a link to choose a new one.">
      <ResetForm />
    </AuthCard>
  );
}

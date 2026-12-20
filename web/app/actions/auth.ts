"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hit } from "@/lib/rate-limit";
import { clientIp, hmac } from "@/lib/security";
import { createClient } from "@/lib/supabase/server";

export type AuthState = { error?: string; message?: string };

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

export async function signIn(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = loginSchema.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: "Enter your email and password." };

  // Our own limit on top of Supabase's, keyed by IP and by account.
  const ipHash = hmac("ip", clientIp(await headers()));
  if (!(await hit(`login:ip:${ipHash}`, 900, 20)) ||
      !(await hit(`login:acct:${hmac("email", parsed.data.email)}`, 900, 10))) {
    return { error: "Too many sign-in attempts. Please wait 15 minutes and try again." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  // Same message for unknown email and wrong password, so accounts can't be enumerated.
  if (error) return { error: "That email and password don't match." };
  redirect("/portal");
}

export async function requestPasswordReset(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = z.string().trim().toLowerCase().email().safeParse(form.get("email"));
  if (!email.success) return { error: "Enter your email address." };
  const ipHash = hmac("ip", clientIp(await headers()));
  if (await hit(`reset:ip:${ipHash}`, 3600, 5)) {
    await (await createClient()).auth.resetPasswordForEmail(email.data);
  }
  // Always the same answer, whether or not the account exists.
  return { message: "If that email has an account, we've sent a link to reset the password." };
}

const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(200)
  .regex(/[a-z]/, "Include a lowercase letter.")
  .regex(/[A-Z]/, "Include an uppercase letter.")
  .regex(/\d/, "Include a number.");

export async function setPassword(_prev: AuthState, form: FormData): Promise<AuthState> {
  const pw = passwordSchema.safeParse(form.get("password"));
  if (!pw.success) return { error: pw.error.issues[0]?.message ?? "Choose a stronger password." };
  if (form.get("password") !== form.get("confirm")) return { error: "The passwords don't match." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: pw.data });
  if (error) return { error: "Your link has expired. Ask for a new invitation or reset link." };
  redirect("/portal");
}

export async function signOut(): Promise<void> {
  // No redirect here: the client does a full page load afterwards (see SignOutButton).
  await (await createClient()).auth.signOut();
}

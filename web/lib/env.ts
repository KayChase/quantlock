import "server-only";
import { z } from "zod";

// Validate env lazily per subsystem, so a missing variable fails loudly with a
// clear message, and the scanner path doesn't depend on Supabase keys.
function lazy<T extends z.ZodTypeAny>(schema: T): () => z.infer<T> {
  let cached: z.infer<T> | undefined;
  return () => (cached ??= schema.parse(process.env));
}

export const scannerEnv = lazy(
  z.object({
    SCANNER_URL: z.string().url(),
    SCANNER_API_TOKEN: z.string().min(32, "SCANNER_API_TOKEN must be at least 32 chars"),
  }),
);

export const supabaseEnv = lazy(
  z.object({
    NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  }),
);

export const appEnv = lazy(
  z.object({
    // HMAC key for hashing visitor IP addresses (rate limits) without storing them.
    APP_SECRET: z.string().min(32, "APP_SECRET must be at least 32 chars"),
  }),
);

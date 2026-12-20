// Provider-specific guidance. Only state what we've verified against the source, with the date; for
// anything else we give a generic, still-useful question to ask the provider.
export type ProviderGuidance = { advice: string; source?: string; lastVerified?: string };

export const providerGuidance: Record<string, ProviderGuidance> = {
  Cloudflare: {
    advice:
      "Cloudflare supports quantum-safe key exchange (X25519MLKEM768) for visitor connections. If it isn't showing up, check that traffic is actually proxied through Cloudflare (orange cloud) for this hostname.",
    source: "https://developers.cloudflare.com/ssl/post-quantum-cryptography/",
    lastVerified: "2026-11-17",
  },
};

export function guidanceFor(provider: string | null): ProviderGuidance {
  if (provider && providerGuidance[provider]) return providerGuidance[provider];
  const who = provider ?? "your website host";
  return {
    advice: `Ask ${who}: "Do you support hybrid post-quantum key exchange (X25519MLKEM768) for our site, and how do we turn it on?"`,
  };
}

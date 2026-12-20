// Kept out of the "use server" actions file: exports there become callable endpoints.
// Bump the version whenever the wording changes; both are stored with each attestation.
export const STATEMENT_VERSION = "2026-11-17";

export function attestationStatement(orgName: string): string {
  return `I confirm that I am authorized by ${orgName} to request a passive security assessment of the domains listed above and of the mail servers they use.`;
}

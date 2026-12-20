import { categoryLabels } from "@/config/questionnaire";

// Ready-to-send questions for each vendor. Written for the vendor's technical or
// account staff; the client just copies, fills in their name, and sends.

const extra: Record<string, string> = {
  email: "Does your mail service use hybrid ML-KEM key exchange for TLS on our mailboxes and for SMTP between mail servers today? If not, when?",
  website_hosting: "Can you enable hybrid ML-KEM key exchange (X25519MLKEM768) on TLS 1.3 for our website now? Is it a setting we can turn on ourselves?",
  it_support: "Can you give us an inventory of where we use encryption (VPN, Wi-Fi, servers, backups, remote access) and which of those support post-quantum key exchange today?",
  vpn: "Does our VPN support hybrid post-quantum key exchange (for example IKEv2 with RFC 9370, or TLS 1.3 hybrid groups)? Which version adds it, and is our license eligible?",
  cloud_storage: "Do connections to your service and your encryption of our stored data use post-quantum algorithms today? What is your timeline for the rest?",
  payments: "Do your payment pages and APIs support hybrid ML-KEM key exchange? How does your post-quantum plan line up with PCI DSS requirements?",
};

export type VendorEmail = { subject: string; body: string };

/** "Email" -> "email", but "VPN / remote access" stays as is. */
const midSentence = (label: string) => (/^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label);

export function vendorEmail(vendorName: string, category: string | null, orgName: string): VendorEmail {
  const what = category ? categoryLabels[category] ?? "software" : "software";
  const lines = [
    `Hello ${vendorName} team,`,
    "",
    `${orgName} is reviewing how our vendors are preparing for post-quantum cryptography, following NIST's new standards (FIPS 203, 204 and 205). As our ${midSentence(what)} provider, could you answer the following?`,
    "",
    "1. What is your post-quantum cryptography roadmap, and is it published anywhere?",
    "2. Do you support hybrid ML-KEM key exchange (such as X25519MLKEM768) for connections to your service today?",
    "3. When will you support ML-DSA (post-quantum) certificates and signatures?",
    "4. Can you provide a cryptographic bill of materials (CBOM) listing the algorithms your product uses?",
  ];
  if (category && extra[category]) lines.push(`5. ${extra[category]}`);
  lines.push("", "A short reply, or a link to your documentation, is fine. Thank you.", "", "[Your name]", orgName);
  return { subject: `Post-quantum cryptography plans: questions from ${orgName}`, body: lines.join("\n") };
}

import type { Metadata } from "next";
import { ProsePage } from "@/components/site/prose-page";
import { site } from "@/config/site";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function Privacy() {
  return (
    <ProsePage title="Privacy Policy" draft>
      <h2>What we collect from the free check</h2>
      <ul>
        <li>The website address you check, and the technical results.</li>
        <li>
          A one-way hash of your IP address, used only for rate limiting. Your raw IP address is
          kept with the scan log for abuse investigation.
        </li>
      </ul>
      <p>The free check doesn&apos;t ask for your name or email address.</p>
      <h2>If you request a free audit</h2>
      <ul>
        <li>
          Your organization&apos;s name and type, its website, your name, work email and role, and
          anything you write in the message box.
        </li>
        <li>We use these only to contact you about the audit, and never add you to a mailing list.</li>
        <li>A one-way hash of your IP address, used only to stop abuse of the form.</li>
      </ul>
      <h2>How we use free check data</h2>
      <ul>
        <li>To show you your result.</li>
        <li>To prevent abuse of the checker.</li>
      </ul>
      <h2>How long we keep it</h2>
      <p>Free check results expire after 30 days.</p>
      <h2>Sharing</h2>
      <p>We don&apos;t sell your information. We use service providers (hosting, database, email) to run the service. All of our services are free; we don&apos;t take payments or store payment details.</p>
      <h2>Contact</h2>
      <p>Questions or deletion requests: {site.contactEmail}</p>
    </ProsePage>
  );
}

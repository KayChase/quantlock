import type { Metadata } from "next";
import { ProsePage } from "@/components/site/prose-page";
import { site } from "@/config/site";

export const metadata: Metadata = { title: "About" };

export default function About() {
  return (
    <ProsePage
      title={`About ${site.name}`}
      intro="We help small organizations get ready for quantum-safe encryption, without needing a security team."
    >
      <p>
        Schools, towns, medical and dental practices, law firms and credit unions hold data that
        has to stay private for years. Free tools can tell you one fact about one website, and
        enterprise platforms assume you have security staff. We give you a clear answer and a
        plan: what&apos;s at risk, what to fix first, and exactly what to ask your vendors.
      </p>
      <h2>How we work</h2>
      <ul>
        <li>We only use passive checks, the same connections any web browser or mail server makes.</li>
        <li>We scan your full footprint only after you confirm you&apos;re authorized to request it.</li>
        <li>Every finding links back to the raw evidence, so your IT staff can verify it.</li>
      </ul>
      <p>
        Questions? Email <a className="underline" href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>.
      </p>
    </ProsePage>
  );
}

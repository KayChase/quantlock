import type { Metadata } from "next";
import { ProsePage } from "@/components/site/prose-page";
import { site } from "@/config/site";

export const metadata: Metadata = { title: "Terms of Service" };

export default function Terms() {
  return (
    <ProsePage title="Terms of Service" draft>
      <h2>The service</h2>
      <p>
        {site.name} provides informational assessments of how websites and related services use
        encryption. All of it is free: there are no paid plans, and we never ask for payment details. {site.disclaimer}
      </p>
      <h2>Acceptable use</h2>
      <ul>
        <li>The free check may only be used on websites you own or are allowed to assess.</li>
        <li>Don&apos;t use automated tools to submit checks or try to get around rate limits.</li>
        <li>Full audits and monitoring require you to confirm you&apos;re authorized to request them.</li>
      </ul>
      <h2>Our checks</h2>
      <p>
        We only make the same kinds of connections a web browser or mail server makes. We don&apos;t
        attempt logins, exploit vulnerabilities or scan IP ranges.
      </p>
      <h2>No warranty</h2>
      <p>
        Results reflect what was observable at the time of the check and may change. They are not
        a guarantee of security or of compliance with any regulation.
      </p>
      <h2>Contact</h2>
      <p>{site.contactEmail}</p>
    </ProsePage>
  );
}

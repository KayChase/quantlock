// Single place for branding and contact details.
const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "hello@example.com";

export const site = {
  name: process.env.NEXT_PUBLIC_PRODUCT_NAME || "QuantLock",
  tagline: "Post-quantum readiness for schools, local government and healthcare",
  contactEmail,
  disclaimer: "This assessment is informational and does not guarantee security.",
} as const;

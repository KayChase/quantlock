// The client questionnaire. Plain words only: the reader may be an office manager
// or a school superintendent. Every question allows "I don't know", which is
// recorded as a finding ("ask your IT provider"), never skipped silently.

export type Option = { value: string; label: string };
export type VendorEntry = { name: string; category: string };

type Base = {
  key: string;
  label: string;
  help?: string;
  /** Show only when this returns true for the current answers (skip logic). */
  showIf?: (a: Answers) => boolean;
  /** Vendor category this answer feeds into the vendor-email list, if any. */
  vendorCategory?: string;
};
export type Question =
  | (Base & { type: "single"; options: Option[] })
  | (Base & { type: "multi"; options: Option[]; exclusive?: string[] })
  | (Base & { type: "text"; placeholder?: string; maxLength?: number })
  | (Base & { type: "vendors"; max: number; categories: Option[] });

export type AnswerValue = string | string[] | VendorEntry[];
export type Answers = Record<string, { value: AnswerValue | null; unknown: boolean } | undefined>;

export const IDK = "idk";
export const QUESTIONNAIRE_VERSION = "2026-11-17";

const has = (a: Answers, key: string, v: string) => {
  const x = a[key]?.value;
  return Array.isArray(x) ? (x as string[]).includes(v) : x === v;
};

export const questions: Question[] = [
  {
    key: "sensitive_data",
    type: "multi",
    label: "What kinds of sensitive information does your organization keep?",
    help: "Pick everything that applies, including information your software vendors store for you.",
    options: [
      { value: "health", label: "Health or medical records" },
      { value: "student", label: "Student records" },
      { value: "financial", label: "Financial or payment information" },
      { value: "legal", label: "Legal or case files" },
      { value: "government", label: "Government or law-enforcement information" },
      { value: "personal", label: "Other personal details (SSNs, addresses, dates of birth)" },
      { value: "none", label: "None of these" },
    ],
    exclusive: ["none"],
  },
  {
    key: "confidentiality_years",
    type: "single",
    label: "How long must that information stay private?",
    help: "Think about the longest-lived records, like a student's file or a patient's history.",
    showIf: (a) => !has(a, "sensitive_data", "none"),
    options: [
      { value: "lt2", label: "Less than 2 years" },
      { value: "2to10", label: "2 to 10 years" },
      { value: "gt10", label: "More than 10 years" },
    ],
  },
  {
    key: "email_provider",
    type: "single",
    label: "Who provides your email?",
    vendorCategory: "email",
    options: [
      { value: "google", label: "Google (Gmail / Google Workspace)" },
      { value: "microsoft", label: "Microsoft (Outlook / Microsoft 365)" },
      { value: "self", label: "Our own email server" },
      { value: "other", label: "Someone else" },
    ],
  },
  { key: "email_provider_other", type: "text", label: "Which email company?", showIf: (a) => has(a, "email_provider", "other"), vendorCategory: "email" },
  { key: "web_host", type: "text", label: "Who hosts your website?", help: "For example: Squarespace, GoDaddy, your district's web company.", placeholder: "Company name", vendorCategory: "website_hosting" },
  {
    key: "it_support",
    type: "single",
    label: "Who handles your IT?",
    options: [
      { value: "in_house", label: "Our own staff" },
      { value: "outside", label: "An outside IT company" },
      { value: "both", label: "Both" },
      { value: "nobody", label: "Nobody in particular" },
    ],
  },
  { key: "it_company", type: "text", label: "What's the name of your IT company?", showIf: (a) => has(a, "it_support", "outside") || has(a, "it_support", "both"), vendorCategory: "it_support" },
  {
    key: "vpn",
    type: "single",
    label: "Do staff connect to your network from home or on the road (a VPN)?",
    options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
  },
  { key: "vpn_product", type: "text", label: "Which VPN product?", help: "For example: Cisco AnyConnect, FortiClient, Palo Alto GlobalProtect.", showIf: (a) => has(a, "vpn", "yes"), vendorCategory: "vpn" },
  {
    key: "cloud_storage",
    type: "multi",
    label: "Where do you store files or backups in the cloud?",
    vendorCategory: "cloud_storage",
    options: [
      { value: "google_drive", label: "Google Drive" },
      { value: "onedrive", label: "OneDrive / SharePoint" },
      { value: "dropbox", label: "Dropbox" },
      { value: "box", label: "Box" },
      { value: "backup_service", label: "A backup service (e.g. Backblaze, Datto, Veeam)" },
      { value: "none", label: "We don't use cloud storage" },
    ],
    exclusive: ["none"],
  },
  {
    key: "payments",
    type: "single",
    label: "Do you take payments online?",
    options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
  },
  { key: "payment_processor", type: "text", label: "Which payment company?", help: "For example: Stripe, Square, PayPal, your bank.", showIf: (a) => has(a, "payments", "yes"), vendorCategory: "payments" },
  {
    key: "vendors",
    type: "vendors",
    label: "List your most important software vendors (up to 5).",
    help: "The companies that hold your key information: student information system, electronic health records, accounting, case management…",
    max: 5,
    categories: [
      { value: "student_information", label: "Student information" },
      { value: "health_records", label: "Health records" },
      { value: "accounting", label: "Accounting / finance" },
      { value: "case_management", label: "Case or matter management" },
      { value: "hr_payroll", label: "HR / payroll" },
      { value: "other", label: "Other" },
    ],
  },
  {
    key: "regulations",
    type: "multi",
    label: "Which rules or contracts apply to you?",
    options: [
      { value: "hipaa", label: "HIPAA (health information)" },
      { value: "ferpa", label: "FERPA (student records)" },
      { value: "pci", label: "PCI DSS (card payments)" },
      { value: "cjis", label: "CJIS (criminal justice information)" },
      { value: "glba", label: "GLBA (financial institutions)" },
      { value: "gov_contracts", label: "State or federal contracts with security requirements" },
      { value: "none", label: "None that we know of" },
    ],
    exclusive: ["none"],
  },
];

export const categoryLabels: Record<string, string> = {
  email: "Email",
  website_hosting: "Website hosting",
  it_support: "IT support",
  vpn: "VPN / remote access",
  cloud_storage: "Cloud storage",
  payments: "Payments",
  student_information: "Student information",
  health_records: "Health records",
  accounting: "Accounting / finance",
  case_management: "Case management",
  hr_payroll: "HR / payroll",
  other: "Software",
};

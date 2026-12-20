import { type ReportText, reportHtml } from "@/lib/report/document";
import type { ReportSnapshot } from "@/lib/report/types";

/** Full HTML document for the preview and the PDF. Every data value is escaped. */
export function renderReportHtml(s: ReportSnapshot, text: ReportText): string {
  return reportHtml(s, text);
}

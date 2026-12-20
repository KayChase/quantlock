import { ImageResponse } from "next/og";
import { site } from "@/config/site";

export const alt = "Post-quantum readiness checks for schools, local government and healthcare";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#0b1220", color: "#fff" }}>
        <div style={{ fontSize: 34, color: "#93a4c3" }}>{site.name}</div>
        <div style={{ fontSize: 68, fontWeight: 700, marginTop: 24, lineHeight: 1.1 }}>Is your organization ready for quantum-safe encryption?</div>
        <div style={{ fontSize: 32, color: "#c7d2e5", marginTop: 32 }}>Free website check · plain-English audits · monitoring</div>
      </div>
    ),
    size,
  );
}

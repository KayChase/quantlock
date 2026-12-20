import { describe, expect, it } from "vitest";
import { type Answers, IDK, questions } from "@/config/questionnaire";
import { progress, sanitizeAnswer, vendorsFromAnswers, visibleQuestions } from "./questionnaire";

const q = (key: string) => questions.find((x) => x.key === key)!;

describe("questionnaire config", () => {
  it("has 10 to 15 questions visible in a typical flow", () => {
    const typical: Answers = {
      sensitive_data: { value: ["student"], unknown: false },
      it_support: { value: "outside", unknown: false },
      vpn: { value: "yes", unknown: false },
      payments: { value: "yes", unknown: false },
    };
    const n = visibleQuestions(typical).length;
    expect(n).toBeGreaterThanOrEqual(10);
    expect(n).toBeLessThanOrEqual(15);
  });

  it("has unique keys", () => {
    expect(new Set(questions.map((x) => x.key)).size).toBe(questions.length);
  });
});

describe("skip logic", () => {
  it("hides the retention question when no sensitive data is held", () => {
    const keys = visibleQuestions({ sensitive_data: { value: ["none"], unknown: false } }).map((x) => x.key);
    expect(keys).not.toContain("confidentiality_years");
  });

  it("asks retention when sensitive data is unknown (unknown is not 'none')", () => {
    expect(visibleQuestions({ sensitive_data: { value: null, unknown: true } }).map((x) => x.key)).toContain("confidentiality_years");
  });

  it("only asks for the VPN product when there is a VPN", () => {
    expect(visibleQuestions({ vpn: { value: "no", unknown: false } }).map((x) => x.key)).not.toContain("vpn_product");
    expect(visibleQuestions({ vpn: { value: "yes", unknown: false } }).map((x) => x.key)).toContain("vpn_product");
  });
});

describe("sanitizeAnswer", () => {
  it("accepts I don't know for every question", () => {
    for (const question of questions) expect(sanitizeAnswer(question, IDK)).toEqual({ value: null, unknown: true });
  });

  it("rejects option values that aren't in the config", () => {
    expect(sanitizeAnswer(q("vpn"), "maybe")).toHaveProperty("error");
    expect(sanitizeAnswer(q("sensitive_data"), ["health", "<script>"])).toEqual({ value: ["health"], unknown: false });
  });

  it("refuses 'none' combined with other choices", () => {
    expect(sanitizeAnswer(q("sensitive_data"), ["none", "health"])).toHaveProperty("error");
  });

  it("cleans and caps free text", () => {
    expect(sanitizeAnswer(q("web_host"), "  Squarespace\n ")).toEqual({ value: "Squarespace", unknown: false });
    expect(sanitizeAnswer(q("web_host"), "   ")).toHaveProperty("error");
  });

  it("dedupes vendors, caps at 5 and forces known categories", () => {
    const r = sanitizeAnswer(q("vendors"), [
      { name: "PowerSchool", category: "student_information" }, { name: "powerschool", category: "other" },
      { name: "QuickBooks", category: "evil" }, { name: "A" }, { name: "B" }, { name: "C" }, { name: "D" },
    ]);
    expect(r).not.toHaveProperty("error");
    const v = (r as { value: { name: string; category: string }[] }).value;
    expect(v).toHaveLength(5);
    expect(v[1]).toEqual({ name: "QuickBooks", category: "other" });
  });
});

describe("progress", () => {
  it("counts I don't know as answered-but-unknown", () => {
    const p = progress({ sensitive_data: { value: null, unknown: true } });
    expect(p.unknown).toBe(1);
    expect(p.complete).toBe(false);
  });
});

describe("vendorsFromAnswers", () => {
  it("collects vendors from text answers, choices and the vendor list, without non-companies", () => {
    const v = vendorsFromAnswers({
      email_provider: { value: "google", unknown: false },
      web_host: { value: "Squarespace", unknown: false },
      vpn: { value: "yes", unknown: false },
      vpn_product: { value: "FortiClient", unknown: false },
      cloud_storage: { value: ["onedrive", "none"], unknown: false },
      it_support: { value: "in_house", unknown: false },
      vendors: { value: [{ name: "PowerSchool", category: "student_information" }], unknown: false },
    });
    expect(v.map((x) => `${x.category}:${x.name}`)).toEqual([
      "email:Google", "website_hosting:Squarespace", "vpn:FortiClient", "cloud_storage:OneDrive / SharePoint",
      "student_information:PowerSchool",
    ]);
  });

  it("ignores answers to questions that are now hidden", () => {
    const v = vendorsFromAnswers({ vpn: { value: "no", unknown: false }, vpn_product: { value: "FortiClient", unknown: false } });
    expect(v).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import type { TargetInput } from "./types";
import { fullAnswersNoSensitive, target, withSensitive } from "./fixtures";
import { generateRoadmap, planMerge, priorityOrder } from "./roadmap";
import { vendorEmail } from "./vendor-email";

const cloudflare = (o: Parameters<typeof target>[0] = {}): TargetInput => {
  const t = target({ ...o, provider: "Cloudflare" });
  t.result!.hosting = { state: "completed", error: null, provider: "Cloudflare", signals: [{ source: "header", detail: "cf-ray", provider: "Cloudflare" }] };
  return t;
};
const gen = (targets: TargetInput[], answers = fullAnswersNoSensitive) => generateRoadmap({ orgName: "Springfield", targets, answers });
const keys = (items: ReturnType<typeof gen>) => items.map((i) => i.rule_key);

describe("generateRoadmap", () => {
  it("a fully quantum-safe estate only gets the long-term certificate item", () => {
    expect(keys(gen([target(), target()]))).toEqual(["cert_signatures"]);
  });

  it("groups sites by who must act", () => {
    const items = gen([cloudflare({ pq: false }), cloudflare({ pq: false }), target({ pq: false })]);
    const pq = items.filter((i) => i.rule_key.startsWith("pq_off"));
    expect(pq.map((i) => [i.rule_key, i.affected.length])).toEqual([["pq_off:host:Cloudflare", 2], ["pq_off:self", 1]]);
    const cf = pq.find((i) => i.rule_key === "pq_off:host:Cloudflare")!;
    expect(cf.title).toMatch(/^Ask Cloudflare/);
    expect(cf.owner).toBe("hosting_provider");
    expect(cf.effort).toBe("easy_toggle");
    expect(cf.technical_detail).toContain("developers.cloudflare.com");
  });

  it("doesn't blame a cloud company identified only by reverse DNS", () => {
    const t = target({ pq: false });
    t.result!.hosting = { state: "completed", error: null, provider: "AWS", signals: [{ source: "ptr", detail: "ec2.amazonaws.com", provider: "AWS" }] };
    const item = gen([t]).find((i) => i.rule_key.startsWith("pq_off"))!;
    expect(item.owner).toBe("you");
    expect(item.title).not.toContain("AWS");
  });

  it("long-lived sensitive data raises quantum-safe items to Fix now", () => {
    const plan = gen([target({ pq: false })]).find((i) => i.rule_key.startsWith("pq_off"))!;
    const urgent = gen([target({ pq: false })], withSensitive("gt10")).find((i) => i.rule_key.startsWith("pq_off"))!;
    expect(plan.priority).toBe("plan_this_year");
    expect(urgent.priority).toBe("fix_now");
    expect(urgent.why).toMatch(/many years/);
  });

  it("broken certificates come first", () => {
    const items = gen([target({ pq: false, legacy: true }), target({ trusted: false })]);
    expect(items[0].rule_key).toMatch(/^cert_invalid/);
    expect(items[0].priority).toBe("fix_now");
  });

  it("is sorted by priority", () => {
    const items = gen([target({ pq: false, legacy: true }), target({ trusted: false }), target({ status: "unreachable" })],
      { ...fullAnswersNoSensitive, vpn: { value: "yes", unknown: false } });
    const order = items.map((i) => priorityOrder.indexOf(i.priority));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("I don't know answers become one 'find out' item listing the questions", () => {
    const items = gen([target()], { ...fullAnswersNoSensitive, vpn: { value: null, unknown: true }, web_host: { value: null, unknown: true } });
    const open = items.find((i) => i.rule_key === "open_questions")!;
    expect(open.title).toBe("Find out 2 things we couldn't answer");
    expect(open.technical_detail).toContain("VPN");
    expect(open.priority).toBe("ask_vendor");
  });

  it("asks the email provider by name, and treats unknown mail hosting as ours to fix", () => {
    const g = target({ protocol: "smtp", pq: false, provider: "Google Workspace" });
    const self = target({ protocol: "smtp", pq: false });
    const items = gen([target(), g, self]);
    expect(items.find((i) => i.rule_key === "mail_pq_off:Google Workspace")!.title).toBe("Ask Google Workspace when your email will be quantum-safe");
    expect(items.find((i) => i.rule_key === "mail_pq_off:self")!.priority).toBe("plan_this_year");
  });

  it("unreachable and unchecked systems are separate, low-priority items", () => {
    const items = gen([target(), target({ status: "unreachable" }), target({ never: true })]);
    expect(items.find((i) => i.rule_key === "unreachable")!.priority).toBe("monitor");
    expect(items.find((i) => i.rule_key === "not_checked")!.affected).toHaveLength(1);
  });

  it("every item has plain-English title and why, and an owner", () => {
    const items = gen([target({ pq: false, legacy: true }), target({ trusted: false }), target({ status: "unreachable" })]);
    for (const i of items) {
      expect(i.title.length).toBeGreaterThan(10);
      expect(i.why.length).toBeGreaterThan(20);
      expect(i.title).not.toMatch(/ML-KEM|X25519|cipher/);
    }
  });
});

describe("planMerge", () => {
  const draft = gen([target({ pq: false })]);

  it("keeps the client's status on items that still apply", () => {
    const plan = planMerge([{ id: "1", rule_key: draft[0].rule_key, status: "in_progress", active: true, affected: draft[0].affected }], draft);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0]).not.toHaveProperty("status");
    expect(plan.inserts.filter((i) => i.rule_key === draft[0].rule_key)).toEqual([]);
    expect(plan.resolve).toEqual([]);
  });

  it("marks items that no longer apply as resolved", () => {
    const plan = planMerge([{ id: "9", rule_key: "legacy_tls:self", status: "in_progress", active: true, affected: ["gone.example.org"] }], draft);
    expect(plan.resolve).toEqual(["9"]);
  });

  it("resets status if a fixed problem comes back", () => {
    const plan = planMerge([{ id: "1", rule_key: draft[0].rule_key, status: "done", active: false, affected: draft[0].affected }], draft);
    expect(plan.inserts.find((i) => i.rule_key === draft[0].rule_key)?.status).toBe("not_started");
  });
});

it("new and existing items never share a batch (mixed batches write NULL status)", () => {
  const drafts = gen([target({ pq: false, legacy: true }), target({ status: "unreachable" })]);
  const plan = planMerge([{ id: "1", rule_key: drafts[0].rule_key, status: "in_progress", active: true, affected: drafts[0].affected }], drafts);
  expect(plan.inserts.every((r) => r.status === "not_started")).toBe(true);
  expect(plan.updates.every((r) => !("status" in r))).toBe(true);
  expect(plan.inserts.length + plan.updates.length).toBe(drafts.length);
});

it("a regrouped item (owner changed) is never reported as fixed, and keeps its progress", () => {
  const t = target({ pq: false });
  const before = gen([t]).find((i) => i.rule_key.startsWith("pq_off"))!;           // pq_off:self
  const after = gen([t], { ...fullAnswersNoSensitive, it_support: { value: "outside", unknown: false } });
  const regrouped = after.find((i) => i.rule_key.startsWith("pq_off"))!;           // pq_off:it
  expect(regrouped.rule_key).not.toBe(before.rule_key);
  const plan = planMerge([{ id: "old", rule_key: before.rule_key, status: "in_progress", active: true, affected: before.affected }], after);
  expect(plan.resolve).toEqual([]);
  expect(plan.supersede).toEqual(["old"]);
  expect(plan.inserts.find((i) => i.rule_key === regrouped.rule_key)!.status).toBe("in_progress");
});

it("an item whose hosts are all fixed IS reported as resolved", () => {
  const plan = planMerge([{ id: "x", rule_key: "pq_off:self", status: "in_progress", active: true, affected: ["fixed.example.org"] }], gen([target()]));
  expect(plan.resolve).toEqual(["x"]);
  expect(plan.supersede).toEqual([]);
});

describe("vendorEmail", () => {
  it("asks the four core questions plus a category-specific one, with the org's name", () => {
    const e = vendorEmail("FortiNet", "vpn", "Springfield Schools");
    expect(e.subject).toContain("Springfield Schools");
    for (const s of ["roadmap", "ML-KEM", "ML-DSA", "bill of materials", "RFC 9370"]) expect(e.body).toContain(s);
    expect(e.body).toContain("As our VPN / remote access provider");
    expect(vendorEmail("Google", "email", "Org").body).toContain("As our email provider");
  });

  it("works for vendors without a known category", () => {
    expect(vendorEmail("Acme", null, "Org").body).toContain("4. Can you provide");
  });
});

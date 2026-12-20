import { describe, expect, it } from "vitest";
import { normalizeHostname } from "./hostname";

describe("normalizeHostname", () => {
  it.each([
    ["Example.COM", "example.com"],
    ["https://www.example.com/path?x=1", "www.example.com"],
    ["example.com.", "example.com"],
    ["bücher.de", "xn--bcher-kva.de"],
  ])("%s -> %s", (input, out) => expect(normalizeHostname(input)).toBe(out));

  it.each(["", "localhost", "10.0.0.1", "[::1]", "example.com:8443", "user@example.com", "a b.com"])(
    "rejects %j",
    (input) => expect(normalizeHostname(input)).toBeNull(),
  );
});

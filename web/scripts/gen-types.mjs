// Generate lib/types/scan.ts from the scanner's JSON Schema so the web app
// and scanner can never disagree about payload shapes. CI runs this and
// fails if the committed file changes.
import { readFile, writeFile } from "node:fs/promises";
import { compile } from "json-schema-to-typescript";

const schemaPath = new URL("../../shared/schema/scanner.schema.json", import.meta.url);
const outPath = new URL("../lib/types/scan.ts", import.meta.url);

const schema = JSON.parse(await readFile(schemaPath, "utf8"));

// Property-level "title"s make the generator emit one alias per field
// (Error1, Error2, ...). Drop them; model-level titles stay as interface names.
function stripPropertyTitles(node) {
  if (Array.isArray(node)) return node.forEach(stripPropertyTitles);
  if (!node || typeof node !== "object") return;
  if (node.properties) {
    for (const prop of Object.values(node.properties)) {
      delete prop.title;
      // A $ref with a sibling "default" makes the generator clone the whole interface.
      if (prop.$ref) delete prop.default;
      for (const k of ["anyOf", "oneOf", "allOf"]) prop[k]?.forEach((s) => delete s.title);
    }
  }
  Object.values(node).forEach(stripPropertyTitles);
}
stripPropertyTitles(schema);

const ts = await compile(schema, "ScannerSchema", {
  bannerComment:
    "/* AUTO-GENERATED from shared/schema/scanner.schema.json. Do not edit. Run `npm run gen:types`. */",
  additionalProperties: false,
  unreachableDefinitions: true,
});
await writeFile(outPath, ts);
console.log("wrote lib/types/scan.ts");

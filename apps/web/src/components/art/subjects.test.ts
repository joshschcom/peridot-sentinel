import assert from "node:assert/strict";
import test from "node:test";
import { FAMILIES, FOUNDATION, PRODUCTS, artworkSource, type ArtName } from "./subjects.ts";

test("foundation keeps its theme SVG and a delivered theme render supersedes it", () => {
  const available = new Set(["automation-dark.svg", "automation-light.svg", "automation-light.webp", "candidates/automation.webp"]);
  assert.deepEqual(artworkSource("automation", "dark", (file) => available.has(file)), {kind:"fallback",src:"/art/automation-dark.svg"});
  assert.deepEqual(artworkSource("automation", "light", (file) => available.has(file)), {kind:"render",src:"/art/automation-light.webp"});
});

test("families and products support independent theme originals, then transparent candidates, then type", () => {
  const available = new Set(["everyday-savings-light.png", "candidates/savings.webp"]);
  const exists = (file: string) => available.has(file);
  assert.deepEqual(artworkSource("everyday-savings", "light", exists), {kind:"render",src:"/art/everyday-savings-light.png"});
  assert.deepEqual(artworkSource("everyday-savings", "dark", exists), {kind:"candidate",src:"/art/candidates/savings.webp"});
  assert.deepEqual(artworkSource("product-savings", "light", exists), {kind:"candidate",src:"/art/candidates/savings.webp"});
  assert.deepEqual(artworkSource("monthly-investor", "dark", exists), {kind:"type",label:"Monthly"});
});

test("each strategy family has its own identity without borrowing an unrelated sculpture", () => {
  const names = Object.keys(FAMILIES) as ArtName[];
  const result = names.map((name) => artworkSource(name, "light", (file) => file.startsWith("candidates/")));
  const identities = result.map((r) => "src" in r ? r.src : r.label);
  assert.equal(names.length, 14);
  assert.equal(new Set(identities).size, names.length);
  assert.equal(Object.keys(PRODUCTS).some(key => (FOUNDATION as readonly string[]).includes(key)), false);
});

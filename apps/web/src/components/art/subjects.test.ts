import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { FAMILIES, FOUNDATION, PRODUCTS, artworkSource } from "./subjects.ts";

const assets = new URL("../../../public/art/", import.meta.url);
const shipped = (file: string) => existsSync(new URL(file, assets));

test("a dedicated theme original has priority, followed by approved artwork, the foundation illustration and type", () => {
  const available = new Set(["automation-dark.svg", "automation-light.webp", "candidates/automation.webp"]);
  const exists = (file: string) => available.has(file);
  assert.deepEqual(artworkSource("automation", "light", exists), { kind: "render", src: "/art/automation-light.webp" });
  assert.deepEqual(artworkSource("automation", "dark", exists), { kind: "approved", src: "/art/candidates/automation.webp" });
  available.delete("candidates/automation.webp");
  assert.deepEqual(artworkSource("automation", "dark", exists), { kind: "fallback", src: "/art/automation-dark.svg" });
  assert.deepEqual(artworkSource("automation", "light", () => false), { kind: "type", label: "Automation" });
});

test("families and products can receive independent originals", () => {
  const available = new Set(["everyday-savings-light.png", "candidates/savings.webp"]);
  const exists = (file: string) => available.has(file);
  assert.deepEqual(artworkSource("everyday-savings", "light", exists), { kind: "render", src: "/art/everyday-savings-light.png" });
  assert.deepEqual(artworkSource("everyday-savings", "dark", exists), { kind: "approved", src: "/art/candidates/savings.webp" });
  assert.deepEqual(artworkSource("product-savings", "light", exists), { kind: "approved", src: "/art/candidates/savings.webp" });
  assert.deepEqual(artworkSource("monthly-investor", "dark", exists), { kind: "type", label: "Monthly" });
});

test("the release ships distinct images for all 14 families in both themes", () => {
  for (const theme of ["light", "dark"] as const) {
    const sources = Object.keys(FAMILIES).map(name => artworkSource(name as keyof typeof FAMILIES, theme, shipped));
    for (const source of sources) assert.ok(source.kind === "approved" || source.kind === "render");
    assert.equal(new Set(sources.map(source => "src" in source ? source.src : null)).size, 14);
  }
  assert.equal(Object.keys(PRODUCTS).some(key => (FOUNDATION as readonly string[]).includes(key)), false);
});

test("foundation and product placements use approved assets wherever a matching subject ships", () => {
  const products = Object.keys(PRODUCTS) as (keyof typeof PRODUCTS)[];
  for (const theme of ["light", "dark"] as const) {
    const landing = ["automation", "strategies", "studio", "protection"] as const;
    const sources = landing.map(name => artworkSource(name, theme, shipped));
    assert.equal(new Set(sources.map(source => "src" in source ? source.src : null)).size, landing.length);
    for (const name of [...FOUNDATION, ...products]) {
      const source = artworkSource(name, theme, shipped);
      if (name === "multichain") {
        assert.deepEqual(source, { kind: "fallback", src: `/art/multichain-${theme}.svg` });
      } else if (name === "product-docs" || name === "product-evidence") {
        assert.equal(source.kind, "type");
      } else {
        assert.ok(source.kind === "approved" || source.kind === "render", name);
      }
    }
  }
});

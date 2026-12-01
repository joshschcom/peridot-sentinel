/**
 * The one place artwork is rendered (run 10). Server component.
 *
 * Each subject of the Sentinel collection lives in public/art as a light and a dark variant with a stable name:
 *   public/art/<name>-light.<ext>   public/art/<name>-dark.<ext>
 * Today those are the SVGs written by scripts/build-art.mjs. To replace one with a raster render, drop
 * <name>-light.avif or .webp (and the dark one) next to it and rebuild: the best format present wins, AVIF first,
 * then WebP, PNG and SVG. No code changes. Briefs for the renders: evidence/fable/run10/ART_BRIEF.md.
 *
 * Static files cannot read the page's theme, so both variants are in the document and CSS shows the matching one
 * (.only-light / .only-dark in globals.css follow the manual theme choice and the system preference).
 * A client component cannot import this file; its server page passes <Art /> in as a prop or as children.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";

export const ART = ["automation", "strategies", "protection", "liquidity", "vaults", "studio", "connect", "multichain"] as const;
export type ArtName = (typeof ART)[number];

const FORMATS = ["avif", "webp", "png", "svg"] as const;
const ART_DIR = join(process.cwd(), "public", "art");

function source(name: ArtName, theme: "light" | "dark"): string {
  const format = FORMATS.find((ext) => existsSync(join(ART_DIR, `${name}-${theme}.${ext}`))) ?? "svg";
  return `/art/${name}-${theme}.${format}`;
}

/**
 * `tile` puts the object on the studio tile (the default). Without it the image is bare, for a caller that brings
 * its own surface. Decorative by default; pass `alt` only where the picture carries meaning the text does not.
 */
export function Art({ name, alt = "", tile = true, eager = false, className = "" }: { name: ArtName; alt?: string; tile?: boolean; eager?: boolean; className?: string }) {
  const image = (theme: "light" | "dark") => <img src={source(name, theme)} alt={alt} width={960} height={800} loading={eager ? "eager" : "lazy"} decoding="async" className={`only-${theme} aspect-[6/5] h-auto w-full object-contain`} />;
  return (
    <div className={`${tile ? "overflow-hidden rounded-tile bg-subtle" : ""} ${className}`} aria-hidden={alt ? undefined : "true"} data-art={name}>
      {image("light")}
      {image("dark")}
    </div>
  );
}

import { existsSync } from "node:fs";
import { join } from "node:path";
import { artworkSource, type ArtName, type ArtSource } from "./subjects";

export { ART, FOUNDATION, PRODUCTS, FAMILIES, type ArtName } from "./subjects";

const localDir = join(process.cwd(), "public", "art");
const artDir = existsSync(localDir) ? localDir : join(process.cwd(), "apps", "web", "public", "art");
const exists = (file: string) => existsSync(join(artDir, file));

/**
 * The server resolves dedicated theme renders, approved transparent artwork, or the slot's documented fallback.
 * Every source occupies the same six-by-five frame. Theme-specific reflection and contrast stay in the image.
 */
export function Art({ name, alt = "", tile = true, eager = false, className = "" }: { name: ArtName; alt?: string; tile?: boolean; eager?: boolean; className?: string }) {
  const light = artworkSource(name, "light", exists);
  const dark = artworkSource(name, "dark", exists);
  const singleSource = "src" in light && "src" in dark ? light.src === dark.src : light.kind === "type" && dark.kind === "type";
  function content(source: ArtSource, themeClass = "") {
    if (source.kind === "type") {
      return <div className={`${themeClass} aspect-[6/5] w-full content-center px-[8%] text-center [container-type:inline-size]`} data-art-source="type" role={alt ? "img" : undefined} aria-label={alt || undefined}>
        <span className="block font-serif text-[clamp(0.7rem,18cqw,5.25rem)] leading-none tracking-[-0.06em] text-fg italic">{source.label}</span>
      </div>;
    }
    return <img src={source.src} alt={alt} width={source.kind === "render" ? 1920 : 960} height={source.kind === "render" ? 1600 : 800} loading={eager ? "eager" : "lazy"} decoding="async" data-art-source={source.kind} className={`${themeClass || "block"} aspect-[6/5] h-auto w-full object-contain`} />;
  }
  return (
    <div className={`${tile ? "overflow-hidden rounded-tile bg-subtle" : ""} ${className}`} aria-hidden={alt ? undefined : "true"} data-art={name}>
      {singleSource ? content(light) : <>{content(light, "only-light")}{content(dark, "only-dark")}</>}
    </div>
  );
}

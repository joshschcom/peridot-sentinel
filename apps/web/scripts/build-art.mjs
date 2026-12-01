// Generates the Sentinel art collection (run 10; founder-approved art direction): eight sculptural monochrome
// objects in polished chrome, brushed silver, translucent glass and matte black, lit from the upper left.
//   node scripts/build-art.mjs
// Original artwork, drawn here from primitives. Each subject is written twice, tuned for a light and for a dark
// studio, to public/art/<name>-<light|dark>.svg. Backgrounds are transparent, so there is no halo on either theme;
// the page puts each one on a studio tile (src/components/art/art.tsx). A raster render at the same name
// (<name>-light.webp / .avif) replaces the SVG without a code change: see evidence/fable/run10/ART_BRIEF.md.
// Gradients here are material shading only. No external asset, font or image is referenced.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../public/art");
mkdirSync(OUT, { recursive: true });
const W = 960;
const H = 800;

const THEMES = {
  light: {
    shadow: 0.2,
    contact: 0.3,
    pool: 0,
    matte: ["#6e6e6e", "#242424", "#070707"],
    matteRim: 0,
    metal: ["#ffffff", "#e6e6e6", "#9a9a9a", "#4a4a4a", "#b0b0b0"],
    band: ["#5a5a5a", "#f6f6f6", "#b4b4b4", "#ffffff", "#8a8a8a", "#525252"],
    cap: ["#ffffff", "#cdcdcd"],
    faces: { metal: [["#ffffff", "#dedede"], ["#d6d6d6", "#8f8f8f"], ["#909090", "#4c4c4c"]], matte: [["#565656", "#2c2c2c"], ["#262626", "#111111"], ["#101010", "#040404"]] },
    glass: 0.42,
    glassTint: "#ffffff",
    glassShade: "#8c8c8c",
    glassEdge: 0.95,
    glassOutline: 0.3,
    wire: 0.5,
    wireColor: "#2e2e2e",
  },
  dark: {
    shadow: 0.6,
    contact: 0.7,
    pool: 0.07,
    matte: ["#7c7c7c", "#2a2a2a", "#060606"],
    matteRim: 0.26,
    metal: ["#ffffff", "#d8d8d8", "#868686", "#2c2c2c", "#909090"],
    band: ["#3a3a3a", "#e4e4e4", "#8c8c8c", "#f4f4f4", "#666666", "#2a2a2a"],
    cap: ["#f2f2f2", "#a4a4a4"],
    faces: { metal: [["#f6f6f6", "#c4c4c4"], ["#bdbdbd", "#6e6e6e"], ["#6c6c6c", "#2c2c2c"]], matte: [["#626262", "#343434"], ["#2c2c2c", "#161616"], ["#161616", "#060606"]] },
    glass: 0.12,
    glassTint: "#ffffff",
    glassShade: "#000000",
    glassEdge: 0.7,
    glassOutline: 0,
    wire: 0.6,
    wireColor: "#ffffff",
  },
};

const stops = (colors, offsets) => colors.map((color, index) => `<stop offset="${offsets[index]}" stop-color="${color}"/>`).join("");

/** Shared definitions: every subject uses the same materials and the same light. */
function defs(t) {
  const face = (id, pair, x2, y2) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops(pair, [0, 1])}</linearGradient>`;
  return `<defs>
<radialGradient id="matte" cx="0.34" cy="0.26" r="0.86">${stops(t.matte, [0, 0.46, 1])}</radialGradient>
<radialGradient id="metal" cx="0.33" cy="0.24" r="0.92">${stops(t.metal, [0, 0.22, 0.56, 0.86, 1])}</radialGradient>
<linearGradient id="band" x1="0" y1="0" x2="1" y2="0">${stops(t.band, [0, 0.2, 0.42, 0.58, 0.84, 1])}</linearGradient>
<linearGradient id="bandV" x1="0" y1="0" x2="0.35" y2="1">${stops(t.band, [0, 0.2, 0.42, 0.58, 0.84, 1])}</linearGradient>
<linearGradient id="bandDark" x1="0" y1="0" x2="1" y2="0">${stops(["#0c0c0c", "#525252", "#1c1c1c", "#333333", "#050505"], [0, 0.22, 0.5, 0.8, 1])}</linearGradient>
<linearGradient id="cap" x1="0" y1="0" x2="1" y2="1">${stops(t.cap, [0, 1])}</linearGradient>
<linearGradient id="capDark" x1="0" y1="0" x2="1" y2="1">${stops(["#606060", "#1e1e1e"], [0, 1])}</linearGradient>
${face("metalTop", t.faces.metal[0], 1, 1)}${face("metalLeft", t.faces.metal[1], 0, 1)}${face("metalRight", t.faces.metal[2], 0, 1)}
${face("matteTop", t.faces.matte[0], 1, 1)}${face("matteLeft", t.faces.matte[1], 0, 1)}${face("matteRight", t.faces.matte[2], 0, 1)}
<radialGradient id="glass" cx="0.32" cy="0.22" r="0.95"><stop offset="0" stop-color="${t.glassTint}" stop-opacity="${Math.min(1, t.glass * 2.1)}"/><stop offset="0.52" stop-color="${t.glassTint}" stop-opacity="${t.glass * 0.5}"/><stop offset="1" stop-color="${t.glassShade}" stop-opacity="${t.glass * 0.8}"/></radialGradient>
<linearGradient id="glassBody" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.glassShade}" stop-opacity="${t.glass * 0.6}"/><stop offset="0.24" stop-color="${t.glassTint}" stop-opacity="${Math.min(1, t.glass * 1.9)}"/><stop offset="0.5" stop-color="${t.glassTint}" stop-opacity="${t.glass * 0.4}"/><stop offset="0.86" stop-color="${t.glassTint}" stop-opacity="${t.glass * 1.1}"/><stop offset="1" stop-color="${t.glassShade}" stop-opacity="${t.glass * 0.7}"/></linearGradient>
<linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="shieldL" x1="0" y1="0" x2="1" y2="1">${stops(["#ffffff", "#d9d9d9", "#8b8b8b", "#c9c9c9"], [0, 0.35, 0.8, 1])}</linearGradient>
<linearGradient id="shieldR" x1="0" y1="0" x2="1" y2="1">${stops(["#b9b9b9", "#6c6c6c", "#2e2e2e", "#6a6a6a"], [0, 0.4, 0.85, 1])}</linearGradient>
<filter id="soft" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="24"/></filter>
<filter id="tight" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="7"/></filter>
<filter id="glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5"/></filter>
</defs>`;
}

/** What an object stands on: a soft shadow in a light studio; in a dark one a faint pool of floor light and a contact shadow. */
const ground = (t, cx, cy, rx, ry = rx * 0.16) =>
  `${t.pool > 0 ? `<ellipse cx="${cx}" cy="${cy}" rx="${rx * 1.25}" ry="${ry * 1.5}" fill="#fff" opacity="${t.pool}" filter="url(#soft)"/>` : ""}<ellipse cx="${cx + rx * 0.1}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#000" opacity="${t.shadow}" filter="url(#soft)"/><ellipse cx="${cx}" cy="${cy}" rx="${rx * 0.6}" ry="${ry * 0.4}" fill="#000" opacity="${t.contact}" filter="url(#tight)"/>`;

function sphere(t, cx, cy, r, material = "matte") {
  const hx = cx - r * 0.35;
  const hy = cy - r * 0.47;
  const highlight = material === "metal" ? `<ellipse cx="${hx}" cy="${hy}" rx="${r * 0.24}" ry="${r * 0.13}" fill="#fff" opacity="0.95" filter="url(#glow)" transform="rotate(-28 ${hx} ${hy})"/>` : `<ellipse cx="${hx}" cy="${hy}" rx="${r * 0.3}" ry="${r * 0.16}" fill="#fff" opacity="0.2" filter="url(#tight)" transform="rotate(-28 ${hx} ${hy})"/>`;
  const rim = material === "matte" && t.matteRim > 0 ? `<circle cx="${cx}" cy="${cy}" r="${r - 1}" fill="none" stroke="#fff" stroke-opacity="${t.matteRim}" stroke-width="1.5"/>` : "";
  const bounce = material === "metal" ? `<path d="M ${cx - r * 0.72} ${cy + r * 0.52} A ${r} ${r} 0 0 0 ${cx + r * 0.72} ${cy + r * 0.52}" fill="none" stroke="#fff" stroke-opacity="0.35" stroke-width="${Math.max(2, r * 0.05)}" filter="url(#glow)"/>` : "";
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${material})"/>${bounce}${highlight}${rim}`;
}

function glassSphere(t, cx, cy, r) {
  return `${t.glassOutline > 0 ? `<circle cx="${cx}" cy="${cy}" r="${r + 1}" fill="none" stroke="#000" stroke-opacity="${t.glassOutline}" stroke-width="1.5"/>` : ""}<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#glass)" stroke="#fff" stroke-opacity="${t.glassEdge}" stroke-width="2"/>
<path d="M ${cx - r * 0.7} ${cy - r * 0.22} A ${r * 0.78} ${r * 0.78} 0 0 1 ${cx - r * 0.12} ${cy - r * 0.76}" fill="none" stroke="#fff" stroke-opacity="0.9" stroke-width="${Math.max(3, r * 0.06)}" stroke-linecap="round"/>
<path d="M ${cx + r * 0.3} ${cy + r * 0.78} A ${r * 0.84} ${r * 0.84} 0 0 0 ${cx + r * 0.8} ${cy + r * 0.22}" fill="none" stroke="#fff" stroke-opacity="0.45" stroke-width="${Math.max(2, r * 0.035)}" stroke-linecap="round"/>`;
}

/** An upright cylinder (a disc when it is low) standing on `baseY`. `kind`: "metal", "matte" or "glass". */
function cylinder(t, cx, baseY, rx, height, kind = "metal") {
  const ry = rx * 0.26;
  const top = baseY - height;
  const body = `M ${cx - rx} ${top} L ${cx - rx} ${baseY} A ${rx} ${ry} 0 0 0 ${cx + rx} ${baseY} L ${cx + rx} ${top} Z`;
  if (kind === "glass") {
    return `${t.glassOutline > 0 ? `<path d="${body}" fill="none" stroke="#000" stroke-opacity="${t.glassOutline}" stroke-width="3"/>` : ""}<path d="${body}" fill="url(#glassBody)" stroke="#fff" stroke-opacity="${t.glassEdge * 0.8}" stroke-width="1.5"/>
<ellipse cx="${cx}" cy="${top}" rx="${rx}" ry="${ry}" fill="${t.glassTint}" fill-opacity="${t.glass * 0.9}" stroke="#fff" stroke-opacity="${t.glassEdge}" stroke-width="1.5"/>
${height > 60 ? `<rect x="${cx - rx * 0.62}" y="${top + ry}" width="${rx * 0.14}" height="${height - ry * 1.4}" rx="${rx * 0.07}" fill="url(#sheen)" opacity="0.8"/>` : ""}`;
  }
  const fill = kind === "matte" ? "bandDark" : "band";
  const cap = kind === "matte" ? "capDark" : "cap";
  return `<path d="${body}" fill="url(#${fill})"/><ellipse cx="${cx}" cy="${top}" rx="${rx}" ry="${ry}" fill="url(#${cap})"/><ellipse cx="${cx}" cy="${top}" rx="${rx - 1}" ry="${ry - 1}" fill="none" stroke="#fff" stroke-opacity="${kind === "matte" ? Math.max(0.12, t.matteRim) : 0.7}" stroke-width="1.2"/>`;
}

/** A ring seen in perspective, split into the half behind an object and the half in front of it. */
function ring(cx, cy, rx, ry, width, rotate) {
  const arc = (sweep) => `M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 ${sweep} ${cx + rx} ${cy}`;
  const half = (sweep) =>
    `<g transform="rotate(${rotate} ${cx} ${cy})"><path d="${arc(sweep)}" fill="none" stroke="url(#band)" stroke-width="${width}" stroke-linecap="round"/><path d="${arc(sweep)}" fill="none" stroke="#fff" stroke-opacity="0.6" stroke-width="${Math.max(1.2, width * 0.12)}" transform="translate(0 ${-width * 0.3})"/><path d="${arc(sweep)}" fill="none" stroke="#000" stroke-opacity="0.22" stroke-width="${Math.max(1.2, width * 0.14)}" transform="translate(0 ${width * 0.32})"/></g>`;
  return { back: half(1), front: half(0) };
}

/**
 * An isometric box. `f` is its nearest bottom corner; `a` runs back to the right, `b` back to the left, `h` up.
 * Three faces are visible: top (lightest), left, right (darkest).
 */
function box(t, fx, fy, a, b, h, kind = "metal") {
  const X = [0.866, -0.5];
  const Y = [-0.866, -0.5];
  const p = (i, j, k) => `${(fx + i * a * X[0] + j * b * Y[0]).toFixed(1)},${(fy + i * a * X[1] + j * b * Y[1] - k * h).toFixed(1)}`;
  const top = `${p(0, 0, 1)} ${p(1, 0, 1)} ${p(1, 1, 1)} ${p(0, 1, 1)}`;
  const left = `${p(0, 0, 0)} ${p(0, 1, 0)} ${p(0, 1, 1)} ${p(0, 0, 1)}`;
  const right = `${p(0, 0, 0)} ${p(1, 0, 0)} ${p(1, 0, 1)} ${p(0, 0, 1)}`;
  if (kind === "glass") {
    const edge = `stroke="#fff" stroke-opacity="${t.glassEdge}" stroke-width="1.5" stroke-linejoin="round"`;
    const outline = t.glassOutline > 0 ? `<polygon points="${p(0, 0, 0)} ${p(1, 0, 0)} ${p(1, 0, 1)} ${p(1, 1, 1)} ${p(0, 1, 1)} ${p(0, 1, 0)}" fill="none" stroke="#000" stroke-opacity="${t.glassOutline}" stroke-width="3" stroke-linejoin="round"/>` : "";
    return `${outline}<polygon points="${left}" fill="${t.glassTint}" fill-opacity="${t.glass * 0.75}" ${edge}/><polygon points="${right}" fill="${t.glassShade}" fill-opacity="${t.glass * 0.55}" ${edge}/><polygon points="${top}" fill="${t.glassTint}" fill-opacity="${Math.min(1, t.glass * 1.5)}" ${edge}/><line x1="${p(0, 0.82, 0.12).split(",")[0]}" y1="${p(0, 0.82, 0.12).split(",")[1]}" x2="${p(0, 0.82, 0.88).split(",")[0]}" y2="${p(0, 0.82, 0.88).split(",")[1]}" stroke="#fff" stroke-opacity="0.8" stroke-width="4" stroke-linecap="round"/>`;
  }
  const hair = `stroke="#fff" stroke-opacity="${kind === "matte" ? Math.max(0.1, t.matteRim) : 0.65}" stroke-width="1.2" stroke-linejoin="round"`;
  return `<polygon points="${left}" fill="url(#${kind}Left)"/><polygon points="${right}" fill="url(#${kind}Right)"/><polygon points="${top}" fill="url(#${kind}Top)" ${hair}/>`;
}

/** A polished tube between two points: body, underside and a specular line. */
function rod(x1, y1, x2, y2, width = 18) {
  const line = (extra) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-linecap="round" ${extra}/>`;
  return `${line(`stroke="#4e4e4e" stroke-width="${width}"`)}${line(`stroke="#c4c4c4" stroke-width="${width * 0.66}" transform="translate(-1 -${width * 0.12})"`)}${line(`stroke="#fff" stroke-opacity="0.95" stroke-width="${width * 0.16}" transform="translate(-2 -${width * 0.28})"`)}`;
}

const SCENES = {
  /** Automation: interconnected orbital rings around a heavy core. */
  automation(t) {
    const cx = 480;
    const cy = 380;
    const rings = [ring(cx, cy, 340, 104, 16, -18), ring(cx, cy, 300, 118, 12, 38), ring(cx, cy, 236, 64, 6, -52)];
    return `${ground(t, cx, 668, 250, 34)}${rings.map((r) => r.back).join("")}${sphere(t, cx, cy, 132, "matte")}${rings.map((r) => r.front).join("")}${sphere(t, 800, 292, 40, "metal")}${sphere(t, 236, 222, 22, "metal")}${sphere(t, 262, 566, 14, "matte")}`;
  },
  /** Strategies: modular glass and metal building blocks, assembled. */
  strategies(t) {
    const a = 128;
    const cx = 480;
    const cy = 706;
    // Grid cells (i back-right, j back-left, k up). Painted far to near, low to high, so nearer blocks cover farther ones.
    const cells = [
      [1, 1, 0, "matte"],
      [1, 1, 1, "metal"],
      [1, 1, 2, "glass"],
      [0, 1, 0, "glass"],
      [0, 1, 1, "matte"],
      [1, 0, 0, "metal"],
      [0, 0, 0, "metal"],
    ];
    const at = (i, j, k) => [cx + (i - j) * a * 0.866, cy - (i + j) * a * 0.5 - k * a];
    const blocks = cells.map(([i, j, k, kind]) => box(t, ...at(i, j, k), a, a, a, kind)).join("");
    const [sx, sy] = at(1, 0, 1);
    return `${ground(t, cx, 716, 300, 36)}${blocks}${sphere(t, sx, sy - a * 0.5 - 44, 46, "metal")}`;
  },
  /** Protection: a sculptural metal shield, faceted down the middle, on a matte plinth. */
  protection(t) {
    const cx = 480;
    const top = 120;
    const left = `M ${cx} ${top} L ${cx - 214} ${top + 74} L ${cx - 214} ${top + 290} C ${cx - 214} ${top + 420} ${cx - 120} ${top + 492} ${cx} ${top + 540} Z`;
    const right = `M ${cx} ${top} L ${cx + 214} ${top + 74} L ${cx + 214} ${top + 290} C ${cx + 214} ${top + 420} ${cx + 120} ${top + 492} ${cx} ${top + 540} Z`;
    const inner = (sign) => `M ${cx} ${top + 54} L ${cx + sign * 168} ${top + 110} L ${cx + sign * 168} ${top + 288} C ${cx + sign * 168} ${top + 388} ${cx + sign * 96} ${top + 446} ${cx} ${top + 486} Z`;
    return `${ground(t, cx, 716, 300, 34)}${cylinder(t, cx, 716, 250, 40, "matte")}
<ellipse cx="${cx}" cy="676" rx="120" ry="20" fill="#000" opacity="${t.contact}" filter="url(#tight)"/>
<path d="${left}" fill="url(#shieldL)"/><path d="${right}" fill="url(#shieldR)"/>
<path d="${inner(-1)}" fill="#fff" fill-opacity="0.34"/><path d="${inner(1)}" fill="#000" fill-opacity="0.2"/>
<path d="M ${cx} ${top} L ${cx - 214} ${top + 74} L ${cx - 214} ${top + 290}" fill="none" stroke="#fff" stroke-opacity="0.95" stroke-width="3" stroke-linejoin="round"/>
<path d="M ${cx} ${top + 4} L ${cx} ${top + 536}" stroke="#fff" stroke-opacity="0.8" stroke-width="2"/>
<path d="M ${cx - 150} ${top + 150} L ${cx - 150} ${top + 300}" stroke="#fff" stroke-opacity="0.9" stroke-width="9" stroke-linecap="round" filter="url(#glow)"/>
${glassSphere(t, 760, 618, 58)}${sphere(t, 200, 652, 26, "matte")}`;
  },
  /** Trading and liquidity: a ribbon of liquid silver, with the drops it throws. */
  liquidity(t) {
    const flow = "M 96 520 C 250 300 350 300 480 420 S 720 560 870 260";
    const stroke = (extra) => `<path d="${flow}" fill="none" stroke-linecap="round" ${extra}/>`;
    return `${ground(t, 470, 690, 340, 30)}
${stroke(`stroke="#000" stroke-opacity="${t.shadow * 0.9}" stroke-width="120" transform="translate(10 26)" filter="url(#tight)"`)}
${stroke(`stroke="url(#bandV)" stroke-width="128"`)}
${stroke(`stroke="#000" stroke-opacity="0.3" stroke-width="22" transform="translate(4 44)" filter="url(#tight)"`)}
${stroke(`stroke="#fff" stroke-opacity="0.95" stroke-width="16" transform="translate(-6 -36)" filter="url(#glow)"`)}
${stroke(`stroke="#fff" stroke-opacity="0.5" stroke-width="5" transform="translate(-2 8)"`)}
${sphere(t, 196, 250, 44, "metal")}${sphere(t, 296, 170, 22, "metal")}${sphere(t, 720, 640, 34, "metal")}${sphere(t, 806, 588, 16, "metal")}${sphere(t, 640, 214, 12, "metal")}`;
  },
  /** Yield and vaults: stacked metal discs. */
  vaults(t) {
    const cx = 440;
    const discs = [
      [0, "matte"],
      [-10, "metal"],
      [8, "metal"],
      [-6, "glass"],
      [12, "metal"],
      [0, "matte"],
      [-8, "metal"],
    ];
    let y = 664;
    let stack = "";
    for (const [dx, kind] of discs) {
      stack += cylinder(t, cx + dx, y, 190, 38, kind);
      y -= 46;
    }
    return `${ground(t, 480, 676, 340, 36)}${stack}${cylinder(t, 742, 690, 96, 30, "metal")}${cylinder(t, 746, 654, 96, 30, "matte")}${cylinder(t, 738, 618, 96, 30, "metal")}${sphere(t, 742, 540, 44, "metal")}`;
  },
  /** Studio: modular architectural structures, a small skyline of forms. */
  studio(t) {
    return `${ground(t, 480, 690, 360, 38)}
${box(t, 480, 690, 330, 330, 34, "matte")}
${box(t, 392, 574, 120, 120, 300, "metal")}${box(t, 560, 600, 110, 150, 150, "glass")}${box(t, 480, 656, 230, 96, 70, "metal")}
${box(t, 600, 520, 80, 80, 210, "matte")}${cylinder(t, 332, 640, 40, 170, "metal")}${sphere(t, 392, 198, 46, "metal")}`;
  },
  /** Connect: metal objects joined into one structure. */
  connect(t) {
    const nodes = [
      [300, 300, 92, "metal"],
      [660, 250, 70, "matte"],
      [540, 520, 104, "metal"],
      [230, 560, 54, "matte"],
      [790, 500, 46, "metal"],
    ];
    const links = [
      [0, 1],
      [0, 2],
      [1, 2],
      [0, 3],
      [2, 3],
      [1, 4],
      [2, 4],
    ];
    return `${ground(t, 500, 706, 330, 30)}${links.map(([a, b]) => rod(nodes[a][0], nodes[a][1], nodes[b][0], nodes[b][1], 20)).join("")}${nodes.map(([x, y, r, m]) => sphere(t, x, y, r, m)).join("")}`;
  },
  /** Multichain: a transparent globe, its meridians, and rings in orbit. */
  multichain(t) {
    const cx = 480;
    const cy = 384;
    const r = 220;
    const orbit = ring(cx, cy, 372, 92, 13, -14);
    const wire = (extra) => `fill="none" stroke="${t.wireColor}" stroke-opacity="${t.wire}" stroke-width="1.6" ${extra}`;
    const shade = () => "";
    const lines = [`cx="${cx}" cy="${cy}" rx="${r}" ry="${r * 0.3}"`, `cx="${cx}" cy="${cy - r * 0.5}" rx="${r * 0.86}" ry="${r * 0.24}"`, `cx="${cx}" cy="${cy + r * 0.5}" rx="${r * 0.86}" ry="${r * 0.24}"`, `cx="${cx}" cy="${cy}" rx="${r * 0.36}" ry="${r}"`, `cx="${cx}" cy="${cy}" rx="${r * 0.76}" ry="${r}"`];
    return `${ground(t, cx, 690, 250, 30)}${orbit.back}${glassSphere(t, cx, cy, r)}${lines.map((d) => `${shade(d)}<ellipse ${d} ${wire("")}/>`).join("")}${sphere(t, cx, cy, 44, "matte")}${orbit.front}${sphere(t, 824, 300, 36, "metal")}${sphere(t, 150, 478, 20, "metal")}`;
  },
};

let count = 0;
for (const [name, scene] of Object.entries(SCENES)) {
  for (const [theme, t] of Object.entries(THEMES)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${defs(t)}${scene(t)}</svg>\n`;
    writeFileSync(join(OUT, `${name}-${theme}.svg`), svg.replace(/\n(?!$)/g, ""));
    count++;
  }
}
console.log(`build-art: wrote ${count} files to public/art (${Object.keys(SCENES).join(", ")})`);

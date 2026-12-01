# Sentinel art collection: brief for external renders

Author: Fable 5.2 (claude-fable-5-2), run 10, 2026-11-30. For Gemini or ChatGPT image generation. I called no image service.

## What exists today

Eight original SVG objects, written by `apps/web/scripts/build-art.mjs` and stored in `apps/web/public/art/` as `<name>-light.svg` and `<name>-dark.svg`. They are good enough to ship. A real 3D render would beat them on three points: true reflections in chrome, refraction and caustics in glass, and soft contact shadows. This brief describes those renders.

## How a render replaces an SVG

Save the render next to the SVG with the same name and a raster extension, then rebuild. No code changes.

- `apps/web/public/art/<name>-light.avif` (or `.webp`) and `apps/web/public/art/<name>-dark.avif` (or `.webp`).
- The component `apps/web/src/components/art/art.tsx` picks the best format present, in this order: AVIF, WebP, PNG, SVG.
- Always deliver both themes of a subject together. A light render next to a dark SVG looks like two different sets.

## Format, for every asset

| Property | Value |
|---|---|
| Aspect ratio | 6:5 (landscape) |
| Master size | 2400 × 2000 px |
| Delivered size | 1920 × 1600 px, AVIF or WebP, under 220 KB each |
| Background | Transparent (alpha), with the contact shadow baked into the alpha |
| If alpha is not possible | Solid `#f6f6f6` for light and solid `#111111` for dark. These are the tile colours the page puts behind the art. |
| Safe area | The object and its shadow sit inside the central 80% of the frame. The page rounds the tile corners to 32 px. |
| Colour | Greyscale only. No hue anywhere, including reflections. |

## Shared style preamble (paste before every prompt)

> Studio product render of a single abstract sculptural object, photographed like an industrial design piece for a premium consumer fintech brand. Strictly monochrome: polished chrome, brushed silver, translucent clear glass and matte black only. No colour, no hue in reflections, no neon, no purple or blue gradients, no coins, no currency symbols, no logos, no text, no circuit patterns, no people. One large soft key light from the upper left, a weak fill from the right, a thin rim light on the right edge. Soft contact shadow directly under the object, slightly offset to the lower right. Camera at a three-quarter view, about 20 degrees above the horizon, 85 mm lens, shallow perspective, everything in focus. The object is centred with generous empty space around it, at least 20% margin on every side. Clean, precise geometry with slightly bevelled edges. Physically based materials, high-quality global illumination, no noise, no depth-of-field blur, no lens flare, no vignette. 6:5 landscape, 2400 × 2000 px.

Add one of these two lines at the end of every prompt:

- **Light version:** "Seamless white studio, background pure light grey `#f6f6f6` or transparent, soft grey shadow. Reflections show a bright white studio."
- **Dark version:** "Seamless black studio, background near-black `#111111` or transparent, the object lit by the same key light so chrome keeps bright highlights, a faint pool of light on the floor under the object, no glow or bloom. Reflections show a dark studio with one bright softbox."

## The eight subjects

Each entry gives the prompt body, the files it replaces and where the page uses it.

### 1. Automation: interconnected orbital rings

- **Prompt:** "Three thin polished chrome rings of different diameters, interlocked like orbits and tilted at different angles around a matte black sphere at the centre. The rings do not touch the sphere. One small polished chrome sphere rides on the largest ring at the upper right, and a much smaller one on the upper left. The whole object floats a few centimetres above the floor."
- **Composition:** core sphere dead centre, rings extend to about 70% of the frame width.
- **Files:** `apps/web/public/art/automation-light.avif`, `apps/web/public/art/automation-dark.avif`.
- **Slot:** landing page, section A "Let your AI do the work.", left tile. Planned: Strategies, the "Bring your own AI" choice.

### 2. Strategies: modular glass and metal building blocks

- **Prompt:** "A compact stepped stack of seven equal cubes, like modular building blocks, seen from a corner. Three cubes are brushed silver, two are matte black, two are clear glass with visible refraction of the cubes behind them. One polished chrome sphere rests on the middle step. Edges slightly bevelled, the stack stands on the floor."
- **Composition:** stack centred, three levels high, roughly as wide as it is tall.
- **Files:** `apps/web/public/art/strategies-light.avif`, `apps/web/public/art/strategies-dark.avif`.
- **Slot:** landing page, section B "Find your strategy.", right tile. Planned: Discover page header and strategy cards.

### 3. Protection: sculptural metallic shield

- **Prompt:** "A thick sculptural shield in polished chrome, standing upright on a low matte black cylindrical plinth. The shield has a classic heater shape with a single sharp vertical ridge down the middle, so the left half catches the key light and the right half falls into shadow. A recessed inner panel follows the outline. Beside the plinth, one small clear glass sphere on the right and one small matte black sphere on the left."
- **Composition:** shield centred, about 65% of the frame height, front on with a slight turn to the left.
- **Files:** `apps/web/public/art/protection-light.avif`, `apps/web/public/art/protection-dark.avif`.
- **Slot:** landing page, section D "Always your rules.", right tile. Planned: Strategies, the emergency-stop and permissions area.

### 4. Trading and liquidity: flowing liquid silver

- **Prompt:** "A single thick ribbon of liquid silver, like mercury, frozen in a smooth S-shaped wave that runs from the lower left to the upper right. Mirror-polished surface with long clean highlights along the top and a dark reflection underneath. Five separate droplets of the same liquid metal, of different sizes, hang in the air near the two ends of the wave. The ribbon floats above the floor."
- **Composition:** the wave spans about 80% of the frame width, the droplets stay inside the safe area.
- **Files:** `apps/web/public/art/liquidity-light.avif`, `apps/web/public/art/liquidity-dark.avif`.
- **Slot:** not used in milestone 1, because the Trade widget carries no artwork. Planned: the Trading category on Discover and a marketing section about swaps.

### 5. Yield and vaults: stacked metallic discs

- **Prompt:** "A tall neat stack of seven thick round discs with slightly offset centres, like machined metal plates. From the bottom: matte black, brushed silver, brushed silver, clear glass, brushed silver, matte black, polished chrome on top. Beside it on the right, a shorter stack of three smaller discs with one polished chrome sphere on top. Each disc has a fine bevel and a brushed side."
- **Composition:** tall stack left of centre, short stack to its right, both standing on the floor.
- **Files:** `apps/web/public/art/vaults-light.avif`, `apps/web/public/art/vaults-dark.avif`.
- **Slot:** not used in milestone 1. Planned: the Yield and Vaults categories on Discover and the Earn page header. Vaults stay labelled as planned wherever this is shown.

### 6. Studio: modular architectural structures

- **Prompt:** "A small architectural model on a square matte black base plate: one tall brushed silver tower, one lower matte black tower behind it, one clear glass block, one long low silver slab in front and one polished chrome column. A polished chrome sphere rests on top of the tall tower. Looks like a minimal maquette of a city block, precise right angles, no windows or details."
- **Composition:** base plate seen from a corner, the model fills about 60% of the frame.
- **Files:** `apps/web/public/art/studio-light.avif`, `apps/web/public/art/studio-dark.avif`.
- **Slot:** landing page, section C "Build something of your own.", left tile. Planned: Studio page header and its four creation choices.

### 7. Connect: interconnected metallic objects

- **Prompt:** "Five spheres of different sizes joined by straight polished chrome rods into one rigid structure, like a molecular model. Three spheres are polished chrome and two are matte black. The largest chrome sphere sits low in the centre. The structure floats above the floor and is turned slightly so the rods cross at different depths."
- **Composition:** structure centred, about 70% of the frame width.
- **Files:** `apps/web/public/art/connect-light.avif`, `apps/web/public/art/connect-dark.avif`.
- **Slot:** not used in milestone 1. Planned: Connect page header, "Connect your AI."

### 8. Multichain: transparent globe with orbital rings

- **Prompt:** "A large clear glass globe with fine engraved meridian and latitude lines, a small matte black sphere suspended at its exact centre. One polished chrome ring orbits the globe at a slight tilt, passing behind and in front of it. One small chrome sphere rides on the ring at the upper right and a smaller one at the lower left. The globe floats above the floor."
- **Composition:** globe centred, about 55% of the frame height, the ring extends to about 78% of the frame width.
- **Files:** `apps/web/public/art/multichain-light.avif`, `apps/web/public/art/multichain-dark.avif`.
- **Slot:** not used in milestone 1. Planned: a marketing section about networks. Not for Portfolio, which carries no artwork.

## Optional ninth asset: the hero device

The hero phone is drawn in HTML and CSS today (`apps/web/src/components/landing/hero-preview.tsx`), so its screen follows the page theme and its figures stay labelled "Illustrative". A render could replace the frame only:

- **Prompt:** "A modern smartphone with a matte black frame and a blank, fully transparent screen area, standing upright, seen straight on, cropped at the bottom edge of the frame. No logos, no camera details beyond a plain pill-shaped cutout."
- **Size:** 1200 × 2000 px, transparent, with the screen area as an alpha hole.
- **File:** `apps/web/public/art/device-light.avif`, `apps/web/public/art/device-dark.avif`.
- **Note:** this one needs a small code change to use, because the screen content has to be placed inside the hole. Skip it unless the founder wants a photographed device.

## Acceptance check for delivered renders

1. Both themes of a subject are present and show the same object from the same camera.
2. No colour cast: sample any highlight and any shadow, and both are neutral grey.
3. On the dark version there is no halo or light fringe around the object when it is placed on `#111111`.
4. The object stays inside the safe area, so nothing is cut by the 32 px corner radius.
5. Each file is under 220 KB.

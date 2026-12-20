# Brand assets

Inventory, processing record and regeneration notes for the site's brand graphics. All artwork was generated with Gemini (2026-12-08) from the prompts below; the repo holds only the processed, web-ready derivatives — unprocessed masters live outside the repo (author's downloads / Gemini history), with one tracked exception: see **Sheep logo** below.

## Asset inventory

| File | Dimensions | Used by | Notes |
|---|---|---|---|
| `public/img/logo-mark.png` | 88×88 | Site headers | Sheep mark displayed at 44 CSS pixels |
| `public/img/favicon.png` | 64×64 | Worker-rendered shell — every page (`src/worker/lib/html.js`) | Downscaled from the cropped mark; replaces the retired hand-drawn `favicon.svg` |
| `public/img/apple-touch-icon.png` | 180×180 | Landing, village and shared page headers | iOS applies its own mask |
| `public/img/og-villagehub.png` | 1200×630 exactly | `og:image` / `twitter:image` on the Worker-rendered apex directory (`src/worker/routes/directory.js`) | Centre-cropped from a 1493×640 master; flat cream sky across the top leaves room for future text overlays |
| `public/img/hero-village.webp` | 1493×640 | Directory and village banner | 90,278 bytes. Encoded from the original PNG with Sharp, quality 85 and effort 6. |
| `public/img/placeholder-listing.png` | 1024×1024 | Nothing yet | Reserved for the Phase 5 listing-image fallback; committed ahead of need |

## Sheep logo

The master `docs/assets/sheep-sun-top-right.jpeg` stays outside the public assets. Use Sharp to extract the central 920×920 pixels (left and top 52), resize to 88, 64 and 180 pixels respectively for the header, favicon and Apple touch icon, and encode each as a palette PNG. Header corners follow the badge's rounded shape.

## Original processing record (2026-12-08)

Tooling: .NET `System.Drawing` via PowerShell — Windows dev-time only, no new npm dependencies. All resampling used HighQualityBicubic.

1. **Logo mark**: the generated master was 1024×1024 with *opaque white* corner cutouts around its rounded square (not transparency). Probing found margin `m=0` and corner radius `r≈171px`; cropping to the inscribed square (`side = W − 2·(m + r + inset)`, inset 3px) yields a full-bleed brand-green square — correct for favicons, apple-touch-icons and the header mark alike.
2. **OG image**: centre-cropped horizontally from 1493×640 to 1219×640 (target ratio 1200:630) then downscaled to exactly 1200×630, as social scrapers expect.
3. **Icons**: favicon (64²) and apple-touch-icon (180²) derived from the cropped mark; no background fill needed because the crop is already full-bleed green.

## Palette note (updated 2026-12-13)

Two palettes coexist by design: the apex landing renders its own warm & rural theme (`public/styles.css`, green `#2d5a3d` / honey `#e8a33d`) from the standalone document in `src/worker/routes/directory.js`; all app pages (village subdomains, `/manage`, auth) render through `layout()`'s embedded palette (green `#2d4a22` / honey `#e8b04b`, `src/worker/lib/html.js`). The Phase 6 note that the static theme was retired everywhere was wrong for the landing — it was restored on 2026-12-13 because the graphics-rich look (hero frieze, logo mark, badge pill, ribbon cards) is what users recognised. The generated artwork keeps its original `#2d5a3d` tint; re-tint only if a palette itself ever changes.

## Regeneration prompts (canonical going forward)

Shared style block to prepend to every prompt: *flat vector illustration, limited palette of deep forest green (#2d5a3d), cream (#faf6ec) and honey amber (#e8a33d), no text or lettering anywhere in the image, generous flat-colour negative space, crisp edges, 1970s picture-book simplicity*.

- **Logo mark (1:1)**: rounded-square badge, deep forest green background; cream silhouette of an English village — church with tall spire at centre, two cottages either side, dry-stone walls; honey amber sun disc rising behind the spire.
- **OG image (~2:1 wide)**: panoramic village scene across the bottom third — rolling green hills, honey-coloured fields, stone walls, sheep, cottages and a church with dark spire; flat cream sky filling the top two-thirds as negative space for overlay text.
- **Hero banner (~2.3:1 wide)**: same panorama in a more detailed stone-texture style — cottages with slate roofs, church on the left, bridge over a beck, hills and fields behind; flat cream band across the top.
- **Listing placeholder (1:1)**: centred honey amber map-pin glyph on flat cream, thin dark-green village skyline strip along the bottom edge.

Request aspect ratios in-prompt and generate at maximum size; crop/resize locally on import (Gemini will not hit exact hex values or pixel dimensions). Prefer a baked solid-colour background over relying on alpha — transparency is unreliable across icon contexts.

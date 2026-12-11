# Brand assets

Inventory, processing record and regeneration notes for the site's brand graphics. All artwork was generated with Gemini (2026-12-08) from the prompts below; the repo holds only the processed, web-ready derivatives — unprocessed masters live outside the repo (author's downloads / Gemini history), with one tracked exception: see **Staged for later** below.

## Asset inventory

| File | Dimensions | Used by | Notes |
|---|---|---|---|
| `public/img/logo-mark.png` | 676×676 | Landing header (`img.brand-mark`) | Cropped from the generated master to its inscribed full-bleed square (see processing record) so it works as an icon on any background |
| `public/img/favicon.png` | 64×64 | Landing + worker-rendered shell (`src/worker/lib/html.js`) | Downscaled from the cropped mark; replaces the retired hand-drawn `favicon.svg` |
| `public/img/apple-touch-icon.png` | 180×180 | iOS home screen | Opaque corners by design — iOS applies its own mask and renders transparency as black |
| `public/img/og-villagehub.png` | 1200×630 exactly | `og:image` / `twitter:image` on the landing page | Centre-cropped from a 1493×640 master; flat cream sky across the top leaves room for future text overlays |
| `public/img/hero-village.png` | 1493×640 | Landing hero frieze (`img.hero-art`) | Used as generated; its flat cream sky blends into the page background so no seam is visible. ~1.2 MB — a WebP/compression pass is a possible follow-up |
| `public/img/placeholder-listing.png` | 1024×1024 | Nothing yet | Reserved for the Phase 5 listing-image fallback; committed ahead of need |

## Staged for later (not deployed)

Kept in the repo but deliberately outside `public/` — wrangler only serves `./public` (see `wrangler.jsonc`), so nothing here ships until it earns a place:

| File | Dimensions | Notes |
|---|---|---|
| `docs/assets/sheep-sun-top-right.jpeg` | 1024×1024 (~297 KB) | Unprocessed Gemini master — sheep-themed alternative brand mark: cream-fleeced sheep with dark face on a rounded forest-green square, honey sun disc top-right, village vignette (church spire, cottages, dry-stone wall) along the bottom. Opaque white corners around the badge, same shape as the logo-mark master before cropping. Candidate uses: alternate icon set, listing-placeholder motif, error/404 art. Regenerate with the shared style block plus a prompt like: *rounded-square app icon, single cream-fleeced sheep with dark face centred, honey amber sun disc top-right, small village vignette along the bottom edge*. |

## Processing record (2026-12-08)

Tooling: .NET `System.Drawing` via PowerShell — Windows dev-time only, no new npm dependencies. All resampling used HighQualityBicubic.

1. **Logo mark**: the generated master was 1024×1024 with *opaque white* corner cutouts around its rounded square (not transparency). Probing found margin `m=0` and corner radius `r≈171px`; cropping to the inscribed square (`side = W − 2·(m + r + inset)`, inset 3px) yields a full-bleed brand-green square — correct for favicons, apple-touch-icons and the header mark alike.
2. **OG image**: centre-cropped horizontally from 1493×640 to 1219×640 (target ratio 1200:630) then downscaled to exactly 1200×630, as social scrapers expect.
3. **Icons**: favicon (64²) and apple-touch-icon (180²) derived from the cropped mark; no background fill needed because the crop is already full-bleed green.

## Palette note (open question)

The landing theme (`public/styles.css`) uses green `#2d5a3d` / honey `#e8a33d`; worker-rendered pages (`src/worker/lib/html.js`) still use `#2d4a22` / `#e8b04b`. Unifying the two is an open decision — if it lands, regenerate or re-tint these assets against whichever palette wins.

## Regeneration prompts (canonical going forward)

Shared style block to prepend to every prompt: *flat vector illustration, limited palette of deep forest green (#2d5a3d), cream (#faf6ec) and honey amber (#e8a33d), no text or lettering anywhere in the image, generous flat-colour negative space, crisp edges, 1970s picture-book simplicity*.

- **Logo mark (1:1)**: rounded-square badge, deep forest green background; cream silhouette of an English village — church with tall spire at centre, two cottages either side, dry-stone walls; honey amber sun disc rising behind the spire.
- **OG image (~2:1 wide)**: panoramic village scene across the bottom third — rolling green hills, honey-coloured fields, stone walls, sheep, cottages and a church with dark spire; flat cream sky filling the top two-thirds as negative space for overlay text.
- **Hero banner (~2.3:1 wide)**: same panorama in a more detailed stone-texture style — cottages with slate roofs, church on the left, bridge over a beck, hills and fields behind; flat cream band across the top.
- **Listing placeholder (1:1)**: centred honey amber map-pin glyph on flat cream, thin dark-green village skyline strip along the bottom edge.

Request aspect ratios in-prompt and generate at maximum size; crop/resize locally on import (Gemini will not hit exact hex values or pixel dimensions). Prefer a baked solid-colour background over relying on alpha — transparency is unreliable across icon contexts.
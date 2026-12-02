# Square photo + thumbnails-under — before/after (steps 1–2, 02.12B)

> ⚠ Captured on the **dev server** (`pnpm dev`), not a prod build: `pnpm build`
> OOM-kills the Turbopack compile in this environment (host kills it at ~4.7 GB
> even with swap; 4 attempts). The changes are static CSS and render identically
> in dev and prod — re-verify on a prod build on a larger machine.

Seeded data, real Prom photos, Playwright/chromium. `before` = reverted to
`3e04479` (pre-step-1); `after` = HEAD.

| file | surface | before → after |
|---|---|---|
| `pdp-manyV-*-1280` / `-390` | product, 10 photos, **vertical** main (960×1280) | 4:5 main + left thumb column → **square** main (full width) + thumbs **in a row underneath** |
| `pdp-manyH-after-1280` | product, 10 photos, **horizontal** main (1280×960) | horizontal photo fills the square, cropped sides, not squished |
| `pdp-oneH-*-1280` / `-390` | product, **one** photo (720×540) | square main, **no empty left column**, no thumb row |
| `pdp-none-*-1280` | product, **no** photo | square placeholder |
| `catalog-*-1280` | catalog grid | 4:5 cards → **square** cards |
| `quickview-*-1280` | quick view | already 1:1 (unchanged) |
| `stickybar-*-1280` | sticky buy bar | 48×48 square thumb (unchanged) |

Mega-menu renders no product photos (brand/car logos only) — nothing to change.
Lightbox (zoom) intentionally left 4:3 contain (whole photo).

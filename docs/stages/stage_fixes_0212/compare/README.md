# Обране — grid before/after (step 1, 02.12)

Prod build (`pnpm build` + `pnpm start`), seeded data, wishlist = 2 parts
(`FR06-0002`, `FR06-0004`), captured with Playwright/chromium at 1280 and 390.

| file | state | what it shows |
|---|---|---|
| `favorites-before-1280.png` | before | 2 bespoke `FavoriteCard`s in `dls-fav__grid` (`data-count=2`) stretch to ~½ width each — the «дві величезні картки» defect |
| `favorites-after-1280.png` | after | 2 shared `ProductCard`s in the catalog grid (`dls-cat-page__grid`, 4 cols) stay at catalog width, left-aligned |
| `favorites-before-390.png` / `favorites-after-390.png` | before/after | same at the 390 mobile width |

After the fix the «Обране» list is the catalog grid + the catalog `ProductCard`;
cards keep catalog width at any count (1/2/5). Removal is the card's heart (the
list drops it live via `useWishlistIds`).

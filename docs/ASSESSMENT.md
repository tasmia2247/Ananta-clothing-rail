# Phase 1 — Clothing Rail demo assessment

## What exists

| Item | State |
|---|---|
| `src/ProductRail.js` | A self-contained React component (compiled Framer code component, ~99 KB). Renders a physics-style clothing rail: hangers slide, a piece lifts and flips to show front/back/side, price tags, eyebrow/heading/caption, one call-to-action button, light/dark theme, autoplay. |
| Props it accepts | `items[]` (max 16) with `name`, `kind` (tee, knit, hoodie, shirt, jacket, coat), `color`, `tag`, `description`, `details[]`, `image`, `backImage`, `sideImage`; plus `eyebrow`, `heading`, `caption`, `buttonText`, `buttonLink`, `hanger` (none/wood/wire), `theme`, `background`, `labels`. |
| Images | With no images supplied it falls back to demo photos on `cdn.21st.dev`. It **does** accept our own image URLs per piece (front, back, side), at a 200:310 portrait ratio. |
| `src/framer-shim.js` | Stand-in for Framer's `addPropertyControls`/`ControlType`, so the component runs outside Framer. |
| `src/main.jsx` | Renders one hard-coded rail with 10 demo pieces. |
| Backend, data, auth, routing | None. The demo is one static page. |

## Design system to keep

- White / very light grey canvas, near-black text, one dark pill button.
- Small uppercase, letter-spaced eyebrow; large, tight, medium-weight heading; quiet grey caption.
- Product imagery is the focus; soft drop shadows, no gradients, very little chrome.

## Plan

- **Keep the rail working and unchanged.** It becomes the public home page hero and the "featured styles" strip on the buyer dashboard. It is fed from the database (featured products and their real front/back colour images), not hard-coded items.
- Everything else is new: an Express + SQLite API (Node's built-in `node:sqlite`), session auth with roles and permissions, image uploads, PDF generation (style sheets, collections, order summaries), a React Router buyer portal and an admin panel that use the rail's visual language (Midnight Navy, Denim Blue, Warm Beige, white, soft grey).
- Real per-colour images: every product colour has its own image files. Seed data ships with generated flat-sketch PNGs drawn in each colour (separate files per colour and view), so the colour-switching logic is exercised with real uploads, not CSS filters. Admins replace them with photography through the upload screens.

## Missing (to build)

All of sections 2–21 of the brief: categories and subcategories, fabric and colour master library, size sets, products with colour/fabric/size assignments, buyer accounts with approval, catalog search, product detail with colour-driven gallery, size × quantity matrix with MOQ, cart and drafts, order workflow and history snapshots, notifications, wishlist and collection boards with share links, style-sheet PDFs, content management, role management, activity logs.

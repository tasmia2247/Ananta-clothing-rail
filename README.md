# Ananta Buyer Portal

B2B garment catalogue and buyer ordering portal, built on top of the **Clothing Rail** demo
(`src/ProductRail.ts`, from the Framer marketplace component). The rail now shows featured
products from the database on the public home page. The original demo is still available at
`/demo/rail`.

- **Public website**: home page with the product rail, categories, about, sustainability, contact, and shared collection links.
- **Buyer portal** (`/portal`): dashboard, catalogue by category with search and filters, product detail with images per colour, colour, fabric and size configuration, cart, drafts, orders, wishlist, collection boards and style sheet PDFs.
- **Admin panel** (`/admin`): products, categories, Fabric and Colour Master libraries with assignment to many products, size sets, orders, buyers, buyer engagement, style sheet templates and PDF history, homepage content, staff users, roles and permissions, activity log and settings.

## Requirements

- Node.js **22.13 or newer**. The whole project is TypeScript: React + TypeScript in the browser, Node.js + Express + TypeScript on the server (run with `tsx`, no build step).
- **PostgreSQL 13 or newer** (tested with 18), running locally or on another server.
- npm

## Run it locally

```powershell
npm install
```

### Database (once)

Create the database and its login. The script asks for the password of the PostgreSQL `postgres`
superuser (set when PostgreSQL was installed), creates a login `ananta` with a random password and a
database `ananta`, and writes `DATABASE_URL` to `.env`. Git ignores `.env`; keep it private.

```powershell
npm run db:setup
```

To use a PostgreSQL server elsewhere, skip the script and put the connection string in `.env` yourself:
`DATABASE_URL=postgres://user:password@host:5432/ananta`.

If you have data in the old SQLite database (`data/ananta.db`), copy it across **before the first
start** (it refuses to run if PostgreSQL already holds data):

```powershell
npm run db:import
```

### Start

```powershell
npm run dev
```

This starts four servers:

| App | Address | Who uses it |
|---|---|---|
| Website | http://localhost:5173 | Public visitors |
| Buyer portal | http://localhost:5174 | Approved buyers: catalogue, orders, wishlist, collections |
| Admin panel | http://localhost:5175 | Ananta staff |
| API | http://localhost:4000 | Used by the three apps |

The admin panel has its own sign-in, separate from the buyer portal, so a buyer and a staff member can
be signed in at the same time in one browser. Staff accounts can only sign in on the admin panel and
buyer accounts only on the portal. To run one app alone, use `npm run dev:api` together with
`npm run dev:site`, `npm run dev:portal` or `npm run dev:admin`. Change the ports with `SITE_PORT`,
`PORTAL_PORT` and `ADMIN_PORT`.

The first start creates the tables and, if the database is empty, seeds the demo data, which takes about
a minute because it renders product images. Uploaded and generated files go to `data/uploads/`; the
database stores only their paths. To start over with fresh demo data (this deletes everything):

```powershell
npm run db:reset -- --yes
```

## Demo product images

The seed draws a lit, 3D-shaded render for every colourway (front, back, side and fabric close-up) in
`server/lib/garmentArt.ts`, so the catalogue has real per-colour images from the first run. A first seed
takes about two minutes because of this. Replace them with photography from **Admin → Products →
Colours & images**.

After changing the renderer, redraw only the generated images (uploaded photos are left alone):

```powershell
npx tsx server/scripts/list-generated-images.ts
npx tsx server/scripts/rerender-generated.ts
```

Run the first command *before* changing the renderer: it records which files are generated art.

## Tests

```powershell
npm test
```

This starts the API on a temporary, freshly seeded PostgreSQL schema (removed afterwards; needs `DATABASE_URL`) and covers these scenarios:
- Registration, verification, approval and suspension.
- Role and buyer isolation.
- Search and unique style numbers.
- Colour-specific fabric and size rules, quantity validation and MOQ checks.
- Submitting an order, and order snapshots staying the same after product and colour edits.
- Status notifications and PDFs.
- Wishlist, collection reordering and share links.
- Assigning one Fabric Master record to many products.

## Production

```powershell
npm run build
```

```powershell
$env:NODE_ENV="production"; npm start
```

`npm run build` builds the three apps into `dist/site`, `dist/portal` and `dist/admin`. `npm start` serves
each on its own port (`SITE_PORT`, `PORTAL_PORT`, `ADMIN_PORT`; default 5173, 5174 and 5175) with the API
on the same origin, plus the API alone on `PORT`. Put each behind HTTPS, for example
`www.example.com`, `buyers.example.com` and `admin.example.com`, and set `SITE_URL`, `PORTAL_URL` and
`ADMIN_URL` to those addresses before building, so links between the apps and in emails are right. Session cookies are marked `Secure` in production. Back up the database (`pg_dump ananta`) together with `data/uploads/`.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | 4000 | API port |
| `SITE_PORT`, `PORTAL_PORT`, `ADMIN_PORT` | 5173, 5174, 5175 | Ports of the website, buyer portal and admin panel |
| `SITE_URL`, `PORTAL_URL`, `ADMIN_URL` | http://localhost:&lt;port&gt; | Public addresses, used for links between the apps and in emails |
| `DATA_DIR` | `./data` | Database and uploads folder |
| `SEED_DEMO` | true | Seed demo data into an empty database |
| `MAX_UPLOAD_MB` | 10 | Image upload limit (JPEG/PNG only) |
| `TRUST_PROXY` | false | Set to `true` behind a reverse proxy |
| `COOKIE_SECURE` | true in production | Set to `false` only when testing production without HTTPS |
| `SMTP_*`, `MAIL_FROM` | — | Outgoing email |

## How it is built

The stack is **React 18 + TypeScript** (Vite) for the three web apps and **Node.js + Express + TypeScript**
for the API, with PostgreSQL. TypeScript runs in strict mode. Check all types with:

```powershell
npm run typecheck
```

`npm run build` runs the type check first and stops if it fails.

- `server/`: Express API (`server/tsconfig.json`).
  - `types.ts`: shared server types (database rows, the signed-in user, request fields).
  - `db.ts`: PostgreSQL connection, schema, transactions and settings.
  - `seed.ts`: roles, permissions and demo data.
  - `routes/`: public, auth, account, catalogue, buyer, PDF and admin modules.
  - `services/`: catalogue search, and order validation and submission.
  - `lib/`: authentication and role-based access, uploads, email and notifications, PDF generation, and the garment flat-sketch renderer used for demo images.
- `src/`: React app with React Router, built once per app (`vite --mode site | portal | admin`); `lib/apps.tsx` decides which pages each app serves and links across ports.
  - `public/`: website and sign-in pages.
  - `buyer/`: buyer portal.
  - `admin/catalog` and `admin/ops`: admin panel.
  - `components/`, `layouts/`, `lib/`, `types.ts`: shared UI, typed API client, auth context and shared types.
  - `ProductRail.ts`: the vendored, minified Framer component; it is the one file not type-checked, and is used through typed props.
  - `styles/global.css`: design tokens (midnight navy, denim blue, warm beige, white and soft grey).
- **Security.**
  - Passwords are hashed with scrypt.
  - Sessions are random tokens kept in an httpOnly cookie and stored hashed.
  - State-changing API calls require an `X-Requested-With` header, which blocks CSRF.
  - Sign-in and token endpoints are rate limited.
  - Every admin route checks its permission.
  - Every buyer query is scoped to the signed-in buyer.
  - Uploads are checked by file signature.
- **Orders.**
  - The cart is a draft order.
  - On submit, everything is checked again against the live catalogue inside a transaction: colour-specific fabrics and sizes, whole non-negative quantities, and MOQ per style and per colour.
  - Style, colour, fabric and size details are copied onto the order lines, so later edits or deletions in the catalogue never change submitted orders or their PDFs.
- **Colour images.** Every product colour has its own image set (front, back, side, detail, fabric). The demo images are generated flat sketches. Replace them with real photos in **Admin → Products → Colours**.

`docs/ASSESSMENT.md` contains the initial assessment of the Clothing Rail demo and the implementation plan.

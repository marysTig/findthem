# FindThem

Global B2B business prospecting platform: search businesses by country / region / city and
category, score and qualify every lead, organise them in a CRM-style workspace, and export CSV
or Excel.

Built with **Bun + SQLite (bun:sqlite)** on the server and **React + Vite** on the client, shipped
as a **native Electron desktop application** for Windows and macOS with an online backend.

- Desktop installers, signing and release: [`DESKTOP.md`](DESKTOP.md)
- Download page: `site/` (`bun run scripts/serve-downloads.js`)

## Run it

```bash
npm install
cp .env.example .env      # optional, sane defaults are built in
npm run dev:server        # API on http://127.0.0.1:8787
npm run dev:web           # UI on http://127.0.0.1:5173
```

Open http://127.0.0.1:5173, create an account and run a search.

Production build: `npm run build` then `npm run start` (the server serves `dist/` on port 8787).

## Desktop app

```bash
npm run icon          # app icons (PNG + ICO)
npm run desktop       # run the Electron app against the local server
npm run build:win     # Windows installer -> release/FindThem-Setup-1.0.0.exe
npm run build:mac     # macOS DMG (run on macOS) -> release/FindThem-1.0.0-*.dmg
npm run download-page # download page on http://127.0.0.1:4173
```

See [`DESKTOP.md`](DESKTOP.md) for the authentication model, server URL configuration, code
signing, notarization, updates and the release workflow.

## Data providers

`server/providers/` is the modular provider layer. A provider exposes `search({ country, region,
cities, categories, keyword, limit })` and returns normalised records; `server/providers/index.js`
selects one (`DATA_PROVIDER=auto|google_places|google_maps|demo`).

| Provider | Licence | Commercial export |
| --- | --- | --- |
| `google_places` — Google Places API (Text Search New) | Google Maps Platform Terms | yes |
| `google_maps` — Google Maps read in a headless browser | Google Maps page content | no |
| `demo` | FindThem-generated sample records | yes, but every row is labelled `DEMO SAMPLE — not a real business` |

With `DATA_PROVIDER=auto` the engines are tried in order — Google Places API first, then the Google
Maps browser engine — and the first one that returns records wins. Demo data is used only when no
live engine answers, and the search always explains which engines were tried.

**Engine 1 — Google Places API.** Used when `GOOGLE_PLACES_API_KEY` is set. The app calls
`https://places.googleapis.com/v1/places:searchText` and stores the name, address, phone, website,
rating and coordinates that Google returns.

**Engine 2 — Google Maps in a browser.** Used when no key is set. Playwright (`playwright-core`) opens
the Edge or Chrome browser already installed on the machine, loads Google Maps, scrolls the result
list and reads the visible cards. The first results are opened to read the phone and website Google
shows. Scraping is not covered by the Google Maps Platform terms, so these leads are marked as not
allowed for commercial export.

Every record stores its `source`, `source_url`, `verification_status` and `last_verified_at`.

Settings: `GOOGLE_PLACES_API_KEY`, `GOOGLE_MAPS_CHANNELS` (default `msedge,chrome`),
`GOOGLE_MAPS_HEADLESS=0` to watch the browser, `GOOGLE_MAPS_DETAIL_MAX` (default 8).
- `demo` records are prefixed `[Demo]`, carry no phone/email/website/address, and are labelled in
  the UI and in every exported row. They are FindThem sample data, never third-party records.
- Website accessibility is only claimed after a real HTTP check (`POST /api/businesses/:id/verify`).

## Quality score (0–100)

| Factor | Points |
| --- | --- |
| Category matches the selection | 25 |
| Location matches the selection | 25 |
| Website on file | 10 |
| Website accessible (verified by a check) | 10 |
| Public phone | 10 |
| Public email | 10 |
| Verified within 180 days | 10 |

The breakdown is returned with every lead and shown in the lead drawer. Missing fields score zero —
nothing is guessed.

## Feature map

- Auth: signup, login, logout, forgot/reset password, profile, password change, HttpOnly session cookies.
- Dashboard: leads discovered, saved, searches, credits, recent searches/exports, pipeline, plan.
- Discovery: country/region/city selectors (multi-city), 11 categories + custom category, free text,
  advanced filters (website/phone/email/score), result count, credits charged per live record.
- Results: sortable/filterable table, pagination, select all, save, remove duplicates, export,
  lead drawer with score explanation and website check.
- Lead management: saved leads, lists, statuses (new/contacted/interested/converted), private notes, delete.
- Exports: CSV + XLSX with history and attribution columns.
- Billing: Starter $19 / Growth $39 / Pro $79 with credit allowance and feature gating.

## Billing is pending configuration

Plan switching is refused with `503 pending_configuration` and **no payment is simulated**. To enable
checkout set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `APP_ORIGIN` on the server and implement
the checkout session + webhook handler in `server/index.js` (`POST /api/billing/checkout`).

## Email is pending configuration

Password reset tokens are generated and stored hashed. Without `SMTP_HOST` the reset link is displayed
in the UI (labelled "email delivery is pending configuration") instead of being mailed.

## Data model

`users`, `sessions`, `subscriptions`, `credit_ledger`, `searches`, `businesses`, `search_businesses`,
`saved_leads`, `lead_lists`, `lead_list_items`, `lead_notes`, `exports`, `providers`, `geo_cache` —
all user-owned rows are scoped by `user_id` in every query.

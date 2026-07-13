# YST Detailing — Staff Intake: Phone-First Lookup, Vehicle Picker & Inspection Sign-off (Design)

**Date:** 2026-07-13
**Status:** Approved design, pending implementation plan
**Supersedes where in conflict:** the customer self-serve parts of
`2026-07-12-yst-intake-crm-design.md` (see "Relationship to v1" below).

## Purpose

Turn the customer self-serve kiosk into a **staff-run front-desk intake** on the
shop tablet, and add three capabilities to it:

1. A **vehicle inspection** step — staff photograph the car to document existing
   defects before the job, add notes, then hand the tablet to the customer to
   **sign off** under a liability disclaimer.
2. A **phone-first customer lookup** — every intake starts with a phone number;
   if it matches the `customers` table the record is pulled up, otherwise it's a
   new customer.
3. A **make/model picker** for the vehicle, from a bundled offline list of common
   car makes and models, with an "Other" free-text fallback for anything not listed.

## Relationship to v1

The v1 app (2026-07-12) was a customer self-serve kiosk: tap-to-start, the
customer typed their own details, and it auto-reset after 15 seconds. The v1 spec
deliberately kept returning-customer matching **server-side only** so the kiosk
never displayed customer data (privacy).

This design **reverses that stance on purpose**, because the intake is now
operated by staff behind a login — showing "our records" to the person taking the
customer in is the whole point of request #2. Consequences:

- The intake moves **behind the existing admin login** (one shared admin account,
  as today). The tablet stays logged in for the session (~8h cookie).
- The **public "scan the QR to self-serve on your phone"** path is retired. There
  is now a single staff-run intake mode. (The startup QR/URL still works; it just
  lands on the login like the rest of the app.)
- The 15-second auto-reset is removed; staff advance and reset the flow manually.

## Scope

**In:**

- Phone-first intake flow, staff-operated, behind admin login.
- Returning-customer lookup by phone → prefill name, list saved vehicles + a
  membership indicator; new phone → new customer.
- Vehicle make/model picker from a bundled offline dataset + free-text "Other".
- Inspection step: guided-angle defect photos via the tablet camera + inspection
  notes; client-side image downscaling before upload.
- Sign-off step: bilingual liability disclaimer (editable in Settings, snapshotted
  per order) + on-screen signature capture.
- Photos and signatures stored as files on disk, referenced from the DB, served
  only through authenticated routes.
- Admin order detail shows the inspection photos, notes, signature, and the exact
  disclaimer text the customer signed, with a timestamp.
- Safe, idempotent DB migration for existing `yst.db` data.
- Bilingual (EN / 中文) strings for all new UI.

**Out (deliberately):**

- Editing/annotating photos, drawing on the car diagram, damage tagging beyond a
  free-text note.
- Emailing/printing the signed sign-off receipt (future).
- Any second staff account or per-user attribution.
- Appointment booking, payments, tax — unchanged from v1 out-of-scope.

## Architecture

- Stack unchanged: Node + Express + better-sqlite3; React (Vite) SPA served by
  Express; one process, one port.
- **Auth:** intake **write** and **lookup** endpoints move behind `requireAdmin`
  (shared session). `GET /api/config` stays public (shop name + default language,
  needed by the login screen). The intake SPA calls `GET /api/admin/me` on load
  and renders the existing `Login` component when not authenticated — the same
  session then authorizes both intake and `/admin`.
- **Uploads:** `POST /api/orders` becomes `multipart/form-data` (via `multer`,
  memory storage) so photo and signature files ride along with the order data.
  `express.json()`'s 100 kB limit stays for every other route.
- **File storage:** `data/uploads/orders/<orderId>/` holds `photo-1.jpg …` and
  `signature.png`. The DB stores relative paths, never blobs.
- **Serving files:** new `requireAdmin` routes stream files back to the admin
  panel; upload files are never publicly reachable.
- **Offline vehicle list:** committed JSON bundled into the client build; a
  regeneratable Node script produces it. No network needed at runtime or build.

## Data Model changes

Additive only; existing columns/tables untouched.

- **`vehicles`** — add `make TEXT`, `model TEXT` (nullable). `make_model` stays and
  is populated as `"<make> <model>"` so existing displays, matching, and the CRM
  keep working. Free-text "Other" entries fill `make_model` and leave `make`/`model`
  as typed.
- **`orders`** — add:
  - `inspection_notes TEXT`
  - `signature_path TEXT` (relative path under `data/uploads`)
  - `signed_at TEXT`
  - `disclaimer_text TEXT` — the exact disclaimer shown at signing, snapshotted so
    later edits to the Settings disclaimer never rewrite what a customer agreed to.
- **`order_photos`** (new):
  ```
  id INTEGER PK
  order_id INTEGER NOT NULL REFERENCES orders(id)
  file_path TEXT NOT NULL         -- relative to data/uploads
  label TEXT                      -- 'front' | 'rear' | 'left' | 'right' | 'other'
  sort_order INTEGER NOT NULL DEFAULT 0
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  ```
- **`settings`** — add `disclaimer_en`, `disclaimer_zh`, seeded with **placeholder**
  liability text (see "Disclaimer text" below).

### Migration

The app currently only runs `CREATE TABLE IF NOT EXISTS`, which will not add
columns to an existing `yst.db`. Add an idempotent `migrate(db)` run at startup
after `db.exec(SCHEMA)`:

- Use `PRAGMA user_version` as the schema version gate.
- For each needed column, check `PRAGMA table_info(...)` and `ALTER TABLE ADD
  COLUMN` if missing; `CREATE TABLE IF NOT EXISTS order_photos`; seed the two
  disclaimer settings if absent.
- Bump `user_version`. Safe to run repeatedly and on a fresh DB.

## Intake Flow (staff, on the tablet)

```
Login (if needed) → Phone → Customer → Vehicle → Services → Inspection → Sign-off → Done
```

1. **Phone** — first screen: shop name + language toggle in the header, one large
   phone field and **Look up**. Phone is normalized with the existing
   `normalizePhone` (10–11 digits).
   - **Match** → returning: show the customer's name, their saved vehicles (each a
     tappable card), and a membership badge if they have one. Staff taps a saved
     vehicle (prefilling the Vehicle step) or "Add another vehicle".
   - **No match** → new: a name field appears (email optional); phone already
     captured. Proceeds as a fresh customer.
2. **Vehicle** — **Make** then **Model** searchable dropdowns from the bundled list;
   each accepts a typed value not in the list, and an explicit **"Other"** option
   switches to free text. Size stays the three illustrated cards (Sedan / SUV /
   Truck-Van). Skipped/prefilled when a saved vehicle was chosen.
3. **Services** — unchanged kiosk menu (≥1 package required).
4. **Inspection** *(new)* — guided angle tiles **Front / Rear / Left / Right** plus
   **+ Add photo** for extras. Each tile uses `<input type="file" accept="image/*"
   capture="environment">` so the tablet camera opens directly; the captured image
   is **downscaled client-side** (longest edge ~1600 px, JPEG) before it's held for
   upload, and shown as a thumbnail (tap to remove/retake). One **inspection notes**
   text area. Photos are optional (staff may skip), notes optional.
5. **Sign-off** *(new)* — order summary + total (recomputed server-side on submit),
   then the **disclaimer** in the current language, then a **signature pad** (canvas,
   touch + mouse, Clear button). "Complete check-in" is disabled until signed.
   Submitting sends everything as one multipart request.
6. **Done** — bilingual "Checked in!" with the ticket number (order id) and a
   **New intake** button. No auto-reset.

### Submit → server (`POST /api/orders`, now multipart, `requireAdmin`)

Fields: the existing customer/vehicle/serviceIds/customerNotes JSON, plus
`inspectionNotes`, `disclaimerLang` (which language the customer signed under),
photo files (`photos[]` with matching `labels[]`), and `signature` (PNG file). The
disclaimer text itself is **not** sent by the client — the server snapshots its own
current `disclaimer_<lang>` setting (see step 2), so client-supplied text is never
trusted.

Server steps:
1. Validate as today (name, phone, make/model, size, ≥1 package; totals recomputed
   from the DB — client totals never trusted). Require a signature file.
2. In one transaction: upsert customer (by phone) and vehicle (now storing
   `make`/`model`/`make_model`), insert the order (with `inspection_notes`;
   `disclaimer_text` = the server's current `disclaimer_<disclaimerLang>` setting;
   `signed_at = now`) and its items.
3. Write photo + signature files to `data/uploads/orders/<orderId>/`, insert
   `order_photos` rows, and set `orders.signature_path`.
4. On a file-write failure after commit: best-effort clean up written files and
   the order row, log to `data/logs/`, return 500. (Local single-shop app —
   pragmatic cleanup, not distributed-transaction guarantees.)

### New endpoint — returning-customer lookup

`GET /api/customers/lookup?phone=` (`requireAdmin`). Normalizes the phone; returns
`{ found: false }` or `{ found: true, customer: { id, name, phone, email,
vehicles: [{id, make, model, makeModel, size}], hasMembership } }`. Reuses the
existing `customerJson`/`vehiclesFor` shape, plus a membership existence check.

## Vehicle list (offline dataset)

- **Source:** the public U.S. NHTSA vPIC database. A committed script
  `scripts/build-vehicle-list.js` pulls makes for vehicle types *car*, *truck*, and
  *MPV*, then models per make, filters to common consumer makes, de-dupes, sorts,
  and writes `client/src/data/vehicles.json`.
- **Format:** `[{ "make": "Toyota", "models": ["4Runner","Camry",…] }, …]`.
- **Runtime:** the Vehicle step imports the JSON (bundled at build time); the script
  is only re-run to refresh the list. Offline-safe. Every field also accepts a
  custom typed value, and an explicit **"Other"** entry drops to free text.

## Disclaimer text

- Stored as editable settings `disclaimer_en` / `disclaimer_zh`, surfaced in
  **admin → Settings** as two multi-line fields.
- Seeded with a **placeholder** (e.g. "YST Detailing is not responsible for
  pre-existing damage… By signing you confirm the vehicle's condition as shown in
  the photos above.") — this is a **placeholder only; the shop must replace it with
  wording reviewed by their own legal counsel.** The spec/app makes no claim the
  default text is legally sufficient.
- At submit the server snapshots its current `disclaimer_<lang>` setting into
  **`orders.disclaimer_text`** (using the language the customer signed under), so
  each order records exactly what that customer agreed to, independent of later edits.

## Admin panel changes

- **Order detail** — new **Inspection** panel: photo thumbnails in a grid (tap to
  view full-size via a simple lightbox), the inspection notes, the signature image,
  and the signed disclaimer text with its `signed_at` timestamp. Photos/signature
  load through `requireAdmin` file routes.
- **Settings** — add the two disclaimer text fields to the existing settings form
  and its `PATCH /api/admin/settings` allow-list.
- Customers/CRM: vehicle rows already render `makeModel`; no change required beyond
  the richer `make`/`model` now stored.

## Error handling

- All the v1 rules hold: server-side validation on every submit, totals recomputed
  server-side, single-transaction writes for customer+vehicle+order+items, errors
  logged to `data/logs/`.
- Photo/signature uploads: `multer` limits (per-file ~10 MB, ≤12 files); reject
  non-image types; a missing signature blocks submission (client and server).
- Lookup: invalid/short phone returns `{ found: false }` rather than an error, so
  the flow proceeds to new-customer entry.
- Migration failures surface at startup with a clear logged message.

## Testing

- Vitest + supertest:
  - `GET /api/customers/lookup` — match, no-match, bad phone, auth required.
  - `POST /api/orders` multipart — new + returning customer, with and without
    photos, signature required, `make`/`model` persisted, `disclaimer_text` and
    `signed_at` recorded, `order_photos` rows created, totals recomputed.
  - Settings disclaimer get/set round-trip and admin-only gating.
  - Auth gating on the now-protected intake write/lookup routes.
  - `migrate(db)` idempotency: runs clean on a fresh DB and on a v1-shaped DB.
- Demo seed extended with a sample photographed + signed order so `npm run dev`
  shows the new admin panels populated.
- Final manual verification on a real browser/tablet: full staff intake incl.
  camera capture and signature, then confirm it in the admin order detail.

## Backup / docs

- Photos now live outside `yst.db`. Update the README backup instructions from
  "copy `data/yst.db`" to **"copy the whole `data/` folder"** (DB + uploads).
- `.gitignore` must exclude `data/uploads/`.

## Delivery phases

Implemented and tested in three increments:

1. **Staff flow + auth + phone-first lookup** — gate intake behind login, phone-first
   Customer step, `GET /api/customers/lookup`, remove auto-reset.
2. **Vehicle make/model picker** — dataset script + bundled JSON, Make/Model combobox
   with "Other" fallback, `make`/`model` columns + migration.
3. **Inspection + sign-off** — photo capture + downscale, signature pad, disclaimer
   settings + snapshot, multipart order submit, file storage/serving, admin
   Inspection panel, backup/docs update.

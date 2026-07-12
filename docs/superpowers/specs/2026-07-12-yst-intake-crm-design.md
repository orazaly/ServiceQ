# YST Detailing — Customer Intake & CRM Web App (Design)

**Date:** 2026-07-12
**Status:** Approved design, pending implementation plan

## Purpose

A locally-run web app for YST Detailing (Burnhamthorpe) that lets walk-in customers
choose car wash / detailing services on a shop tablet or their own phone, creates a
work-order ticket for staff, and maintains a small CRM of customers, vehicles, and
service history. Staff manage everything from an admin panel behind a login.

## Scope (v1)

**In:**
- Customer intake form (kiosk tablet, customer phones via QR, staff at counter)
- Walk-in check-in → work-order queue (Waiting / In Progress / Done / Cancelled)
- Wash & detailing service menu only, priced by vehicle size, admin-editable
- CRM: customers + vehicles + service history, matched by phone number
- Single shared admin account (session login, changeable password)
- Fully bilingual UI: English and Chinese (中文), toggle in header, persisted choice
- Runs on a shop Windows PC; one-click start; SQLite storage

**Out (deliberately, for v1):**
- Appointment booking / calendar
- Wrap, PPF, tint pricing (stay quote-based, off the form)
- Memberships, payments, tax tracking, revenue reports
- Import of 2025 spreadsheet history
- Multiple staff accounts / roles

## Architecture

- **Stack:** Node.js + Express + better-sqlite3; React (Vite) frontend pre-built to
  static files and served by Express. One process, one port (default 3000).
- **URLs:** `/` = customer intake form (no login); `/admin` = staff panel (login).
- **Database:** single SQLite file `data/yst.db`. Schema auto-created on first run;
  service menu auto-seeded with the draft menu below. Backup = copy the file.
- **Auth:** express-session with SQLite session store. Single admin account:
  on first run the app creates username `admin` with password `admin123`, and the
  admin panel shows a persistent warning banner until the password is changed in
  Settings. Intake endpoints are public; all `/api/admin/*` endpoints require a
  session.
- **Startup:** `start.bat` launches the server and prints the LAN URL and a QR code
  in the terminal for pointing tablets/phones at the kiosk page.
- **Live updates:** admin queue polls every 5 seconds. No WebSockets.

## Data Model

- **customers** — id, name, phone (unique; matching key), email?, notes?, created_at
- **vehicles** — id, customer_id, make_model (free text), size (`sedan` | `suv` |
  `truck_van`), color?, plate?, created_at
- **services** — id, category (`package` | `addon`), name_en, name_zh,
  description_en?, description_zh?, price_sedan, price_suv, price_truck_van,
  sort_order, active
- **orders** — id, customer_id, vehicle_id, status (`waiting` | `in_progress` |
  `done` | `cancelled`), total (snapshot), customer_notes?, staff_notes?,
  created_at, completed_at?
- **order_items** — id, order_id, service_id, name_en/name_zh (snapshot),
  price (snapshot as charged)

Rules:
- Intake with a known phone reuses the customer; unknown phone creates one.
- Prices and service names are snapshotted onto order_items at submission, so
  editing the menu never rewrites history.
- Deactivating a service hides it from the form without breaking old orders.

## Customer Intake Flow (`/`)

Styled like a fast-food self-order kiosk: full-screen, big touch targets, bold
service cards with icons, and a persistent order bar — not a boring form.

1. **Attract screen** — full-screen welcome with the shop name and a large
   "Touch to Start / 轻触开始" prompt; tapping also picks the language (two big
   buttons: English / 中文). Language stays switchable from the header afterwards.
2. **Vehicle** — size as three large illustrated cards (Sedan/Coupe, SUV,
   Truck/Van) + make/model text field, e.g. "C300".
3. **Menu** — kiosk-style ordering screen: a category rail (Wash Packages /
   Add-ons) on the side (bottom tabs on phones), a grid of bilingual service cards
   with icon, name, short description, and the price for the chosen vehicle size.
   Tapping a card adds it to the order (tap again to remove); a persistent order
   bar shows item count + running total and a "View Order / 查看订单" button.
   At least one package is required; add-ons are optional extras (wax, leather,
   seat shampoo, etc.).
4. **Order review** — checkout-style summary: line items with remove buttons,
   total, then "Your info": name + phone (required, formatted while typing),
   optional email and notes. Returning customers matched by phone server-side
   only — the kiosk never displays existing customer data (privacy).
5. **Confirm** — "final price confirmed by staff" disclaimer → submit → bilingual
   "You're checked in!" screen with ticket number (the order id); kiosk
   auto-resets to the attract screen after 15 seconds.

## Admin Panel (`/admin`)

- **Job queue** (landing) — today's orders as cards in Waiting / In Progress / Done
  columns; open a card to change status, adjust items/prices, add staff notes,
  or cancel. Auto-refresh via polling.
- **Customers** — search by name/phone; detail shows contact info, vehicles, and
  full service history with totals; editable; "new customer" for phone-in intake.
- **Services** — edit menu: bilingual names/descriptions, category (package or
  add-on), three prices, reorder, activate/deactivate, add.
- **Settings** — change admin password, shop display name, default language.

## Seed Service Menu (draft — derived from 2025 logs, admin-editable)

Prices are (Sedan / SUV / Truck-Van), anchored on medians from ~570 logged jobs.

**Wash Packages** (at least one required per order):

| Service (EN) | 中文 | Sedan | SUV | Truck/Van |
|---|---|---|---|---|
| Exterior Wash | 外部清洗 | 40 | 50 | 60 |
| Interior Cleaning | 内饰清洁 | 60 | 70 | 80 |
| Interior + Exterior Wash (IO) | 内外清洗 | 100 | 120 | 140 |
| Full Detail (IOS) | 全车精洗 | 180 | 200 | 220 |
| Interior Steam Clean | 内饰蒸汽清洁 | 140 | 160 | 180 |
| Polish | 抛光 | 150 | 180 | 210 |

**Add-ons** (optional extras, fast-food style; combos from the logs like
"ios+leather" and "outside + wax" priced as package + add-on):

| Add-on (EN) | 中文 | Sedan | SUV | Truck/Van |
|---|---|---|---|---|
| Wax | 打蜡 | 30 | 35 | 40 |
| Leather Care | 皮革护理 | 50 | 60 | 70 |
| Seat Shampoo | 座椅清洗 | 40 | 50 | 60 |
| Quick Interior Steam | 快速蒸汽 | 25 | 30 | 35 |
| Pet Hair Removal | 宠物毛发清理 | 40 | 50 | 60 |
| Engine Bay Cleaning | 发动机舱清洁 | 40 | 40 | 40 |

## Bilingual Support

- UI strings in `en.json` / `zh.json`; toggle in both apps' headers; choice stored
  in localStorage; default language is an admin setting.
- Service names/descriptions are per-language DB fields, so menu content switches too.

## Error Handling

- Server-side validation on every submission: phone format, ≥1 package (add-ons
  alone are rejected), vehicle size valid. **Totals recomputed server-side from
  the DB — client totals never trusted.**
- Failed submit (Wi-Fi drop): form retains state, shows bilingual retry message.
- Customer + vehicle + order + items are written in a single SQLite transaction.
- Server errors logged to `data/logs/` with timestamps.

## Testing

- Vitest + supertest API tests: intake submission (new + returning customer),
  order status transitions, price snapshotting, admin auth gating, menu edits.
- Seeded demo mode (`npm run dev`) with fake data for demos.
- Final manual verification: full kiosk flow + admin queue in a real browser.

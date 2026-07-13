# YST Detailing — Intake Kiosk + CRM

A locally-run web app for YST Detailing: customers pick wash packages and
add-ons on a fast-food-style kiosk (tablet or phone), which creates work-order
tickets managed in a bilingual (EN/中文) admin panel with a small CRM.

## First-time setup

1. Install Node.js LTS (20+) from https://nodejs.org
2. Double-click `start.bat` (installs dependencies and builds on first run),
   or run `npm run setup` then `npm start`.

## Daily use

- Double-click `start.bat`. The terminal prints two URLs and a QR code:
  - **Kiosk** `http://<pc-ip>:3000/` — open on the front-desk tablet, or let
    customers scan the QR code on shop Wi-Fi.
  - **Admin** `http://<pc-ip>:3000/admin` — the staff panel.
- Default login: username `admin`, password `admin123`.
  **Change it in Settings on first use** (a warning banner reminds you).

## Demo mode

`npm run dev` starts with a separate throwaway database (`data/demo.db`)
pre-filled with sample customers and orders — safe for demos and testing.

## Backup

All data lives in the `data/` folder — the `yst.db` database plus the
`uploads/` folder of inspection photos and signatures. To back up, copy the
whole `data/` folder somewhere safe while the server is stopped.

## Development

- `npm test` — API test suite (Vitest + supertest).
- `npm --prefix client run dev` — client dev server with hot reload
  (proxies `/api` to `localhost:3000`; run `npm start` in another terminal).
- After changing client code, rebuild with `npm --prefix client run build`.

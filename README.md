# Barangay Parking Lot & Tight-Street Enforcement System

A zero-dependency web console built for Philippine barangays that operate a dedicated fee-based parking lot while enforcing tight-street illegal parking ordinances through wheel clamping, citations, and automatic gate holds.

**Live Demo (GitHub Pages):** https://ftrsftwdvlpr.github.io/barangay-parking-system/

## Key Features

- **Fixed-Capacity Zone Lot Map:** Real-time interactive slot map across Motorcycle (`M01`–`M15`), Tricycle / E-Bike (`T01`–`T08`), and Car / SUV / Van (`C01`–`C07`) zones. Click any open slot to prefill check-in or any occupied slot to settle exit.
- **Vehicle-Type Tariffs with Rate Grandfathering:** Base 1st-hour and additional hourly Philippine Peso (`₱`) fees per vehicle class, locked at check-in so Admin rate updates never retroactively change an already-parked vehicle's fee.
- **Same-Day & Overnight Stay Calculation:** Rejects invalid same-day exit orders and computes overnight wrap-around stays cleanly.
- **Tight-Street Violations, Clamping & Gate Holds:** Log narrow-street or fire-lane obstructions with wheel-clamp status and preset fines. Active unpaid holds automatically block that plate at the parking lot gate with a direct link to settle and release the clamp.
- **Staff-Only Role Controls (`Admin` / `Gate Attendant`):** Gate Attendants handle daily check-ins, exits, receipts, citations, fine settlements, and CSV exports; Admins additionally manage zone capacities (with occupied-slot shrink protection), tariff schedules, hold waivers (with required audit reason), JSON backup/restore, and demo resets.
- **Printable Receipts & Excel-Safe Exports:** Clean `@media print` receipts with copy-to-clipboard support, plus separate UTF-8 BOM CSV exports (7-Day Summary, Parking Log, Violations Log) with spreadsheet formula neutralization.

## Default Lot Capacity & Tariff Schedule

| Vehicle Type | Zone Slots | Base Fee (1st Hour) | Additional Hour |
| :--- | :--- | :--- | :--- |
| Motorcycle | `M01`–`M15` (15) | ₱15.00 | +₱5.00 / hr |
| Tricycle / E-Bike | `T01`–`T08` (8) | ₱20.00 | +₱5.00 / hr |
| Car / SUV / Van | `C01`–`C07` (7) | ₱30.00 | +₱10.00 / hr |

### Default Violation / Clamping Presets

- Tight-street / Sidewalk obstruction (no clamp): **₱300.00**
- Wheel-clamped illegal parking (Barangay Ordinance): **₱500.00**
- Fire lane / Emergency access blockage (Clamped): **₱1,000.00**

## Running Locally

No build step or package installation is required:

1. Open `index.html` directly in any modern browser, or serve the folder with any static HTTP server.
2. Data persists automatically in browser `localStorage` (`barangay_parking_state_v2`). Use **Admin -> Export JSON Backup** to archive records between shifts.

## Automated Tests

Requires Node.js 20+:

```bash
node --test tests/*.test.mjs
```

## Architecture

- `engine.js` — Pure UMD domain engine (slot allocation, fee math, rolling 7-day calendar ledger, clamping holds, Admin config validation, CSV/JSON serialization).
- `index.html` & `styles.css` — Accessible dark-first (plus light mode) 3-view interface (`Atkinson Hyperlegible` + `Fira Code`, 44px touch targets, ARIA live announcer, `@media print` receipts).
- `app.js` — Client-side controller wiring DOM events, SVG chart / accessible table view, interactive slot grid, modals, and `localStorage`.
- `tests/` — Unit tests (`engine.test.mjs`) and DOM/integrity smoke tests (`smoke.test.mjs`).

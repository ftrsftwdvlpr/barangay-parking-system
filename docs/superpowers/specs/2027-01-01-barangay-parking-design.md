# Design Doc: Barangay Parking & Tight-Street Enforcement System

**Date:** 2027-01-01  
**Source Prototype:** `C:\Users\63950\Downloads\SOFTENG\SOFTENG\barangay-dashboard`  
**Target Standalone Repo:** `C:\Users\63950\barangay-parking-system` → GitHub `ftrsftwdvlpr/barangay-parking-system` (Public + GitHub Pages) *(Builder call — user may override repo name/visibility)*

---

## 1. Intent & Why

Many Philippine barangays struggle with vehicles parked illegally along narrow residential streets, blocking emergency lanes, tricycles, and pedestrians. To solve this without relying solely on ad-hoc warnings, a barangay establishes a **dedicated managed parking lot with transparent fees** alongside **consistent clamping and violation fine enforcement** for repeat street parkers.

The existing `barangay-dashboard` prototype mixes Utility Billing, Resident Directory, and Parking into one generic civic demo. This project strips out Utility Billing, Resident Directory, and the Resident role completely, turning the console into a focused, zero-dependency **Barangay Parking Lot & Tight-Street Enforcement System** ready to publish on GitHub and demo live via GitHub Pages.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **One clear operational purpose:** Manage a fixed-capacity barangay parking lot and enforce tight-street parking violations from a single clean desk console.
- **Fixed slot capacity by vehicle zone:** Show real-time open vs. occupied slots across **Motorcycles**, **Tricycles / E-Bikes**, and **Cars / Vans**, blocking entry when a zone is full and allowing either auto-assignment or manual slot selection.
- **Vehicle-type fee schedule:** Apply distinct Philippine Peso (`₱`) base and hourly rates per vehicle class, with Admin-editable rates and slot capacities.
- **Tight-street clamping & violation fines:** Log illegal street parking (street/purok, vehicle type, offense type, clamped status, fine amount) with automatic gate blacklist holds; settling/unclamping records fine revenue and automatically clears the gate hold.
- **Gate accountability:** Generate clean, printable/copyable parking & clamping settlement receipts and export daily collections/logs to CSV.
- **Zero-build portability:** Keep pure HTML, CSS, and vanilla JS so any barangay office or GitHub Pages visitor can open it instantly with no install step.

### Non-Goals
- Utility billing (electricity/water), senior citizen utility discounts, and resident account CRUD (explicitly removed).
- Multi-device real-time cloud database sync or server-side authentication (deferred to a future phase if needed).
- Payment gateway integrations (GCash/Maya APIs) — cash/manual settlement logging only.

### Anti-Goals
- Cluttered AI-slop dashboards with decorative emojis, gradients, or competing widgets.
- Allowing a vehicle with an active unpaid clamp/violation hold to check into the parking lot without warning/block.
- Losing operator data on page refresh (must persist in `localStorage` with JSON backup/restore + reset-to-demo).

---

## 3. Approaches Considered

| Approach | Summary | Trade-Offs | Verdict |
| :--- | :--- | :--- | :--- |
| **A. Upgrade existing vanilla HTML/CSS/JS app** | Copy `barangay-dashboard` into a clean Git repo, strip Billing/Residents, rebuild into 3 focused parking views (`Overview`, `Parking Lot & Gate`, `Violations & Clamping`). | Zero dependencies, instant GitHub Pages deployment, preserves existing accessible design tokens; data is browser-local (`localStorage` + CSV/JSON export). | **Selected** (user choice) |
| **B. Rebuild in React + TypeScript + Tailwind** | Rewrite from scratch as a Vite SPA. | Better typed modular foundation for future backend work, but discards working vanilla codebase and adds build overhead. | Rejected |
| **C. Full-Stack Multi-Device App (DB + Auth)** | Shared backend (Supabase/SQLite) for live multi-device tanod + desk sync. | True multi-device sync, but requires external hosting/credentials and cannot run statically on GitHub Pages. | Rejected for v1 |

---

## 4. Functional Design

### 4.1 Roles & Access Control (Simplified Staff-Only RBAC)
*Builder call:* Replace the 3-role switcher (`Admin`, `Barangay Official`, `Resident`) with **2 operational roles** (stored in `localStorage`):
- **Barangay Official / Gate Attendant:** Full daily operations — check vehicles in/out, assign slots, print receipts, log tight-street violations/clamps, settle fines, and export CSV reports. Cannot edit tariff rates, slot capacities, waive unpaid holds, or restore/reset system data.
- **Admin:** Everything Gate Attendant can do, **plus** edit vehicle-type fee rates & zone slot capacities, waive/clear active unpaid holds without fee (with required reason), export/restore JSON backups, and reset demo data. *(Builder call: Settled tickets and settled/waived violations are immutable append-only audit records — no per-record deletion, only full Reset Demo Data.)*

### 4.2 Default Lot Capacity & Philippine Peso Tariff Schedule *(Builder calls — editable by Admin)*
| Vehicle Type | Zone Prefix | Default Slots | Base Fee (1st Hour) | Additional Hour | Overnight Stay Rule |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Motorcycle** | `M01`–`M15` | 15 | `₱15.00` | `+₱5.00 / hr` | Exact existing hour-wrap math (below) |
| **Tricycle / E-Bike** | `T01`–`T08` | 8 | `₱20.00` | `+₱5.00 / hr` | Exact existing hour-wrap math (below) |
| **Car / SUV / Van** | `C01`–`C07` | 7 | `₱30.00` | `+₱10.00 / hr` | Exact existing hour-wrap math (below) |

**Duration & Fee Calculation *(preserved from existing `app.js`)*:**
- Same-day (`overnight = false`): If `exitHour < entryHour`, block submission with a validation error prompting the attendant to check `Overnight stay`. Otherwise `stay = exitHour === entryHour ? 1 : exitHour - entryHour`.
- Overnight (`overnight = true`): `stay = exitHour <= entryHour ? (24 - entryHour + exitHour) : (24 + exitHour - entryHour)`.
- Fee: `stay <= 1 ? baseFee : baseFee + (stay - 1) * extraPerHour` (no separate overnight flat surcharge or cap in v1).
- *Builder call (Rate Grandfathering):* Each `activeVehicles` entry snapshots `{ baseFee, extraPerHour }` at check-in so Admin tariff edits apply only to new entries, not vehicles already parked.

**Total Default Capacity:** 30 slots (`15 + 8 + 7`).

**Default Violation / Clamping Fine Presets *(editable per citation)*:**
- Tight-street / Sidewalk obstruction (no clamp): `₱300.00`
- Wheel-clamped illegal parking (Barangay Ordinance): `₱500.00`
- Fire lane / Emergency access blockage (Clamped): `₱1,000.00`

### 4.3 Three Focused Views

#### View 1: Overview & Collections
- **4-Cell KPI Ledger Strip:**
  1. **Lot Occupancy:** `X / 30` occupied (`%` full + breakdown `M · T · C`)
  2. **Parking Fees (Today):** `₱X.XX` (`N` exits settled today)
  3. **Violation Fines (Today):** `₱X.XX` (`N` citations settled today) *(Builder call: matches "Today" scope of KPI 2 and today's 7-day ledger bucket)*
  4. **Active Holds / Clamps:** `N` plates currently blocked from gate entry
- **7-Day Revenue Ledger (Chart + Accessible Table toggle):** Grouped bar chart comparing daily **Parking Fees** (solid) vs. **Violation/Clamping Fines** (hatched) in `₱` across rolling calendar dates (`YYYY-MM-DD`, auto-rolling past midnight), plus separate clean CSV export buttons (**7-Day Summary CSV**, **Parking Log CSV**, **Violations CSV** — *Builder call*).
- **Recent Gate & Enforcement Events:** Chronological log of check-ins, exits, clamps, and settlements.
- **Admin Lot, Rates & Data Panel** (editable in Admin role; read-only tariff reference for Gate Attendant):
  - Adjust zone slot counts — *Builder call:* blocked below the **highest currently occupied slot number** in that zone (e.g., if `M14` is occupied, capacity cannot drop below `14` until `M14` checks out), keeping slot IDs immutable.
  - Adjust base/hourly fees per vehicle type.
  - Admin-only **Export JSON Backup** and **Restore JSON Backup** (validated full-state replacement with inline confirmation) + **Reset Demo Data** (inline confirmation). *(Builder call)*

#### View 2: Parking Lot & Gate (Primary Operational Screen)
- **Zone Availability Strip:** Clickable filter pills showing `All (X/30)`, `Motorcycle (X/15)`, `Tricycle (X/8)`, `Car / Van (X/7)` with a clear `FULL` indicator when a zone reaches capacity.
- **Left Panel — Gate Check-In & Exit Settlement (2 tabs: `Check In` | `Exit & Pay`):**
  - **Check In:**
    - Plate Number (auto-uppercased, validated), Vehicle Type selector, Slot selector (auto-picks first open slot in chosen zone, or user clicks any open slot on the grid), Entry Time (defaults to current hour `1–24` or editable integer hour `1–24`), optional driver contact/note.
    - **Automatic Enforcement Check:** Before admitting, checks active unpaid violations/clamps for that plate. If flagged, blocks entry with a clear alert showing the offense, street, clamp status, and unpaid fine — plus a one-click **"Open Violation & Settle"** link!
    - **Capacity Guard:** Blocks admission if the chosen vehicle zone has 0 open slots.
  - **Exit & Pay:**
    - Clicking any **Occupied** slot on the visual lot grid (or clicking `Settle` in the active list) switches to `Exit & Pay` and prefills Plate, Vehicle Type, Slot, and Entry Hour.
    - Exit Hour (defaults to current hour or editable `1–24`) + `Overnight stay` toggle.
    - Live Fee Preview showing duration, rate formula (`base + extra × additional hours`), and total `₱` due.
    - **Settle & Issue Receipt:** Frees the slot, logs revenue into today's collections, adds to Completed Parking Ledger, and opens a clean **Printable Receipt Modal** (with `Print` and `Copy Text` buttons).
- **Right Panel — Interactive Visual Slot Grid + Active Parked Table:**
  - Compact color+text-coded grid grouped by zone (`M01–M15`, `T01–T08`, `C01–C07`). Open slots show `Open` (click to prefill Check-In with that slot); Occupied slots show Plate + Entry Time (click to prefill Exit & Pay).
  - Below grid: Searchable **Active Vehicles Table** (Plate, Type, Slot, Entry Time, `Settle` button).

#### View 3: Street Violations & Clamping
- **Left Panel — Log Tight-Street Violation / Clamp Form:**
  - Plate Number (auto-uppercased), Vehicle Type, Street / Purok location (e.g., *Mabini St. Corner Purok 2*), Violation Type preset (auto-fills default fine, editable), Clamped checkbox (`Wheel Clamped`), and Notes.
  - Submitting adds an **Active Hold** record (immediately blocking that plate at the parking lot gate!).
- **Right Panel — Active Holds / Clamped Vehicles & Settled Citations:**
  - Filterable by plate/street and status (`Active Holds` | `Settled History`).
  - Each active hold displays Plate, Vehicle Type, Street/Purok, Offense, `Clamped` or `Citation` badge, Fine (`₱`), and actions:
    - **`Pay & Release`** (Gate Attendant & Admin): Marks paid, unclamps if clamped, lifts gate hold, adds fine to today's Violation Fines revenue, and opens a printable **Official Fine Settlement Receipt**.
    - **`Waive / Clear Hold`** (Admin only, requires confirmation): Clears hold without adding revenue and logs an audit activity.

---

## 5. Data Model & Persistence

- Storage key: `barangay_parking_state_v2` in `localStorage`.
- Schema:
  - `role`: `'Admin' | 'Gate Attendant'`
  - `theme`: `'dark' | 'light'` *(Builder call: default to `'dark'` matching user's recent preference, while keeping the accessible Light/Dark toggle intact unless user wants Light removed)*
  - `activeView`: `'overview' | 'parking' | 'violations'`
  - `config`: `{ barangayName, districtLabel, zones: { motorcycle: { label, prefix, slots, baseFee, extraPerHour }, tricycle: {...}, car: {...} } }`
  - `activeVehicles`: `Array<{ plate, vehicleType, slotId, entryHour, baseFee, extraPerHour, note, checkedInAt }>`
  - `completedTickets`: `Array<{ id, plate, vehicleType, slotId, entryHour, exitHour, overnight, hours, baseFee, extraPerHour, fee, settledAt }>`
  - `violations`: `Array<{ id, plate, vehicleType, location, offense, clamped, fine, status: 'active' | 'settled' | 'waived', waiveReason?, reportedAt, settledAt }>`
  - `dailyCollections`: rolling 7-day array `Array<{ dateKey: 'YYYY-MM-DD', label, parking, fines }>` (auto-advances across calendar midnight on load/settlement)
  - `activities`: chronological ledger items
- Backup & Export:
  - Separate clean **CSV exports** (7-Day Summary, Parking Log, Violations Log; UTF-8 BOM for Windows Excel `₱` support).
  - Admin-only **JSON Backup & Restore** (schema-validated full state replacement with inline confirmation) and **Reset Demo Data** (inline confirmation, no `window.confirm`).

---

## 6. Visual & Accessibility Direction

- Preserve the strong accessible foundation of `barangay-dashboard` (`Atkinson Hyperlegible` + `Fira Code`, 44px touch targets, `:focus-visible` rings, skip link, ARIA live announcer, focusable validation error summaries, high-contrast status badges paired with text labels, zero emojis).
- Keep the layout clean, calm, and scannable (single primary accent, clean hairline ledger strip, zero decorative AI clutter).
- Clean `@media print` styling so parking and clamping receipts print neatly on paper.

---

## 7. Repository & Delivery Plan

- Create standalone repo folder `C:\Users\63950\barangay-parking-system` containing:
  - `index.html`, `styles.css`, `app.js`
  - `README.md` (with features, tariff table, local run instructions, and GitHub Pages link)
  - `docs/superpowers/specs/2027-01-01-barangay-parking-design.md` (this approved design doc)
  - `.github/workflows/ci.yml` (Node script syntax/smoke check + HTML/CSS/JS integrity check)
- Keep the original Obsidian vault copy (`C:\Users\63950\Downloads\SOFTENG\SOFTENG\barangay-dashboard`) untouched (or optionally sync back if requested).
- Push to new GitHub repository **`ftrsftwdvlpr/barangay-parking-system`** (Public) and enable **GitHub Pages** from `main` root so anyone can open and test it live.

---

## 8. Left to the Builder

- Exact seed dataset (realistic Philippine plates, streets/puroks, 7-day parking & fine totals).
- Exact DOM structure, CSS class naming, and print-receipt layout details.
- Verification test script (`scripts/verify.mjs`) testing slot assignment, capacity blocking, vehicle-type fee calculations, overnight math, clamp hold blocking, and fine settlement.

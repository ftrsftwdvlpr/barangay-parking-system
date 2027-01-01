# Barangay Parking & Tight-Street Enforcement System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a zero-dependency vanilla HTML/CSS/JS Barangay Parking Lot & Tight-Street Violation Enforcement web app with fixed zone slot capacity, vehicle-type fees, clamping/fines linked to gate holds, printable receipts, CSV/JSON export, and GitHub Pages deployment.

**Architecture:** Split cleanly into a universal-module pure domain engine (`engine.js`, testable directly under `node --test` and loaded in the browser without CORS issues over `file://` or GitHub Pages), a semantic accessible 3-view shell (`index.html` + `styles.css`), and a thin DOM/storage controller (`app.js`). All persistence uses `localStorage` (`barangay_parking_state_v2`) with rolling calendar-date 7-day ledgers and Admin-only JSON backup/restore.

**Tech Stack:** Vanilla HTML5, CSS3 (custom properties, Atkinson Hyperlegible + Fira Code, `@media print`), Vanilla JavaScript (ES2020, UMD `engine.js`), Node.js built-in test runner (`node --test`), GitHub Actions CI, GitHub Pages.

**Spec:** `docs/superpowers/specs/2027-01-01-barangay-parking-design.md`

## Global Constraints

- Zero runtime dependencies and zero build step (`index.html`, `styles.css`, `engine.js`, `app.js` run directly over `file://` and GitHub Pages).
- Zero Utility Billing, Resident Directory, or Resident role code/copy anywhere in the app.
- Zero Unicode emojis anywhere in HTML, CSS, JS, or README.
- Two roles only: `'Admin'` and `'Gate Attendant'`.
- Default theme is `'dark'`; Light/Dark toggle remains accessible.
- Default zones & tariffs:
  - `motorcycle`: prefix `'M'`, `15` slots (`M01`–`M15`), `baseFee: 15`, `extraPerHour: 5`
  - `tricycle`: prefix `'T'`, `8` slots (`T01`–`T08`), `baseFee: 20`, `extraPerHour: 5`
  - `car`: prefix `'C'`, `7` slots (`C01`–`C07`), `baseFee: 30`, `extraPerHour: 10`
- Violation fine presets: Obstruction `₱300`, Wheel-clamped `₱500`, Fire lane clamped `₱1000`.
- Accessible markup: 44px touch targets, `:focus-visible` ring, skip link, `aria-live` announcer, focusable validation error summaries, inline confirmations (no `window.confirm` / `window.alert`).
- Storage key: `'barangay_parking_state_v2'`.

## Review Focus

1. **Corrupted or legacy `localStorage` / malformed JSON restore:** Must fail safely with a readable validation error and never wipe or corrupt the live state (tested in Task 1).
2. **Midnight calendar rollover across days:** Opening the app on a later date or settling a payment after midnight must advance the 7-day `dailyCollections` window without dropping prior days or writing into a stale `"Today"` slot (tested in Task 1).
3. **Capacity shrink while high-numbered slot is occupied:** Shrinking Motorcycle slots from `15` to `10` when only 1 bike is parked in `M14` must be rejected because `10 < 14` (tested in Task 1).
4. **Rate change while a vehicle is already parked:** Changing Car `baseFee`/`extraPerHour` must NOT alter the exit fee of a car already checked in (snapshotted rate applies) (tested in Task 1).
5. **CSV quoting & Excel `₱` encoding:** Plates/streets/reasons containing commas, quotes, newlines, or leading `=`, `+`, `-`, `@` must be properly escaped in CSV with a leading UTF-8 BOM `\uFEFF` (tested in Task 1).

---

### File Structure

| File | Responsibility |
| :--- | :--- |
| `engine.js` | Pure state factory, rolling 7-day calendar ledger, slot allocation, check-in/exit fee math, violation/clamping/waiver state transitions, Admin config validation, CSV serializers, and JSON backup validator (UMD export). |
| `index.html` | Semantic 3-view console (`Overview`, `Parking Lot & Gate`, `Street Violations & Clamping`), receipt modal, and inline confirmation modal. |
| `styles.css` | Accessible dark-first + light theme tokens, responsive 3-view layout, visual slot grid, grouped SVG bar chart styles, and `@media print` receipt rules. |
| `app.js` | DOM event bindings, `localStorage` load/save, RBAC UI gating, live previews, SVG chart & accessible table rendering, receipt printing/copying, CSV/JSON file actions. |
| `tests/engine.test.mjs` | Node built-in unit tests covering all domain rules and all 5 Review Focus failure modes. |
| `tests/smoke.test.mjs` | Verifies every DOM ID referenced by `app.js` exists in `index.html`, zero emojis, zero billing/resident leftovers, and valid syntax. |
| `README.md` | Usage, tariff table, role matrix, and GitHub Pages link. |
| `.github/workflows/ci.yml` | Runs `node --test` on push/PR to `main`. |

---

### Task 1: Core Parking & Enforcement Engine (`engine.js`) with TDD Unit Tests

**Files:**
- Create: `C:\Users\63950\barangay-parking-system\engine.js`
- Create: `C:\Users\63950\barangay-parking-system\tests\engine.test.mjs`

**Interfaces:**
- Consumes: None (pure JS, optional `now` Date argument for deterministic testing).
- Produces (exported via `module.exports` in Node and `window.BarangayParkingEngine` in browser):
  - `STORAGE_KEY`: `'barangay_parking_state_v2'`
  - `DEFAULT_ZONES`: `{ motorcycle, tricycle, car }`
  - `VIOLATION_PRESETS`: `Array<{ id, label, defaultFine, defaultClamped }>`
  - `createSeedState(now?: Date): State`
  - `getDateKey(date?: Date): string` (`YYYY-MM-DD`)
  - `ensureRollingCollections(state: State, now?: Date): State`
  - `getZoneSlotIds(zoneConfig): string[]` (e.g. `['M01', ..., 'M15']`)
  - `getZoneOccupancy(state: State, vehicleType: string): { occupied: number, capacity: number, openSlots: string[], highestOccupiedIndex: number }`
  - `normalizePlate(raw: string): string`
  - `computeParkingStay(inHour: number, outHour: number, isOvernight: boolean, baseFee: number, extraPerHour: number): { stay: number, fee: number } | { invalidOrder: true } | null`
  - `getActiveHoldForPlate(state: State, plate: string): Violation | null`
  - `getActiveHoldsForPlate(state: State, plate: string): Violation[]`
  - `checkInVehicle(state: State, input: { plate, vehicleType, slotId?, entryHour, note? }, now?: Date): { ok: true, state, vehicle } | { ok: false, code, message, hold?, holds? }`
  - `settleVehicleExit(state: State, input: { plate, exitHour, overnight? }, now?: Date): { ok: true, state, ticket } | { ok: false, code, message }`
  - `recordViolation(state: State, input: { plate, vehicleType, location, offense, clamped, fine, note? }, now?: Date): { ok: true, state, violation } | { ok: false, code, message }`
  - `settleViolation(state: State, violationId: string, now?: Date): { ok: true, state, violation } | { ok: false, code, message }`
  - `waiveViolation(state: State, violationId: string, reason: string, now?: Date): { ok: true, state, violation } | { ok: false, code, message }`
  - `updateZoneConfig(state: State, updates: Record<VehicleType, { slots, baseFee, extraPerHour }>): { ok: true, state } | { ok: false, errors: Array<{ fieldId, message }> }`
  - `validateImportedState(rawJson: string): { ok: true, state } | { ok: false, message }`
  - `serializeSummaryCsv(state: State): string`
  - `serializeParkingLogCsv(state: State): string`
  - `serializeViolationsCsv(state: State): string`

- [ ] **Step 1: Initialize repo & write failing unit tests (`tests/engine.test.mjs`)**

Run `git -C C:\Users\63950\barangay-parking-system init -b main` and write `tests/engine.test.mjs` covering:
1. Seed state validity (`30` total slots across `M`/`T`/`C`, `'dark'` default theme, `'Admin'` default role, 7 rolling dates ending today).
2. Slot allocation & zone fullness blocking (auto-assigns first open slot; rejects when zone is full; rejects already-occupied slot; rejects duplicate active plate).
3. Gate blacklist/clamp hold blocking (`checkInVehicle` rejects plate with active unpaid violation and returns `hold` object).
4. Overnight & same-day fee calculation for Motorcycle (`15 + 5/hr`), Tricycle (`20 + 5/hr`), Car (`30 + 10/hr`), rejecting `exit < entry` when `overnight = false`, and wrapping `22 -> 6` overnight = `8 hrs`.
5. **Review Focus #4 (Rate grandfathering):** Check in Car at `₱30 + ₱10/hr`, update Car tariff to `₱50 + ₱20/hr`, exit car after 3 hours -> billed `₱50` (`30 + 2*10`), not `₱90`.
6. **Review Focus #3 (Capacity shrink guard):** Park motorcycle in `M14`, attempt to shrink Motorcycle slots to `10` -> rejected with error citing `M14`; shrinking to `14` succeeds.
7. **Review Focus #2 (Midnight rollover):** Call `ensureRollingCollections` with `now = tomorrow` -> shifts 7-day window forward by 1 day, preserves prior 6 days, starts new today bucket at `{ parking: 0, fines: 0 }`.
8. Violation settlement (`settleViolation` adds fine to today's `fines`, clears gate hold so plate can now check in) and Admin waiver (`waiveViolation` requires non-empty reason, clears hold, adds `0` revenue).
9. **Review Focus #1 (Malformed JSON restore):** `validateImportedState` rejects invalid JSON, `null`, missing `config.zones`, or negative fees cleanly.
10. **Review Focus #5 (CSV escaping + UTF-8 BOM):** Starts with `\uFEFF`, escapes commas/quotes/newlines, neutralizes leading `=`, `+`, `-`, `@` cells.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test C:\Users\63950\barangay-parking-system\tests\engine.test.mjs`
Expected: FAIL (`Cannot find module '../engine.js'`).

- [ ] **Step 3: Implement `engine.js`**

Implement all exported functions in pure ES2020 with UMD export (`module.exports` / `window.BarangayParkingEngine`), immutable state updates (cloning before mutating so failed operations never partially mutate state), and clean seed dataset for Barangay San Isidro.

- [ ] **Step 4: Run test to verify all pass**

Run: `node --test C:\Users\63950\barangay-parking-system\tests\engine.test.mjs`
Expected: All unit tests PASS (exit code 0).

- [ ] **Step 5: Commit Task 1**

```powershell
git -C C:\Users\63950\barangay-parking-system add engine.js tests/engine.test.mjs docs/superpowers
git -C C:\Users\63950\barangay-parking-system commit -m "feat: add parking lot, tariff, clamping, and export engine with unit tests"
```

---

### Task 2: Accessible HTML Shell & Dark-First CSS (`index.html`, `styles.css`)

**Files:**
- Create: `C:\Users\63950\barangay-parking-system\index.html`
- Create: `C:\Users\63950\barangay-parking-system\styles.css`

**Interfaces:**
- Consumes: `engine.js`, `app.js` via `<script src="engine.js"></script><script src="app.js"></script>`.
- Produces: Stable semantic DOM IDs across 3 views (`view-overview`, `view-parking`, `view-violations`), modals (`receipt-modal-backdrop`, `waive-modal-backdrop`, `confirm-modal-backdrop`), sidebar nav (`data-view="overview|parking|violations"`), role switcher (`Admin` / `Gate Attendant`), visual slot grid container (`slot-grid-container`), and `@media print` receipt layout.

- [ ] **Step 1: Author `index.html`**

Build the 3-view layout with:
- `<html lang="en" data-theme="dark">`
- Skip link, mobile drawer backdrop, sidebar with `Overview`, `Parking Lot & Gate`, `Violations & Clamping`, 2-role switcher (`Admin` / `Gate Attendant`), and `Reset Demo Data` button (opening inline confirm modal).
- Topbar with page title, role badge, Light/Dark theme toggle, and quick `Check In Vehicle` CTA.
- View 1 (`view-overview`): 4-cell KPI strip (Lot Occupancy, Parking Fees Today, Violation Fines Today, Active Holds/Clamps), 7-Day Parking vs. Fines SVG chart + Table toggle + 3 CSV export buttons, Recent Events list, and Admin Lot/Rates/JSON Backup panel.
- View 2 (`view-parking`): Zone availability filter pills, left Check-In / Exit & Pay tabbed form (with hold-blocked alert banner + `"Open Violation & Settle"` action, live fee preview), right interactive visual slot grid (`M01–M15`, `T01–T08`, `C01–C07`) + searchable Active Parked Vehicles table.
- View 3 (`view-violations`): Left Log Tight-Street Violation / Clamp form (street/purok, vehicle type, violation preset auto-filling fine, wheel-clamped checkbox), right filterable Active Holds / Settled History table with `Pay & Release` and Admin-only `Waive Hold` actions.
- Modals: Official Printable Receipt Modal (`Print` + `Copy Receipt`), Admin Waive Hold Modal (reason input), and Generic Confirm Modal (for Reset Demo Data & JSON Restore).
- Zero emojis, zero Utility Billing or Resident Directory elements.

- [ ] **Step 2: Author `styles.css`**

Adapt the accessible design tokens from `barangay-dashboard/styles.css` (Atkinson Hyperlegible + Fira Code, dark-first high-contrast palette + light mode, 44px touch targets, `:focus-visible` ring, responsive grids for 375px–1440px), add clean visual slot grid styles (`.slot-zone-grid`, `.slot-tile`, `.slot-tile.is-occupied`, `.slot-tile.is-selected`), receipt paper modal styles, and `@media print` rules that hide chrome and print only `#receipt-print-area` cleanly on white paper.

- [ ] **Step 3: Commit Task 2**

```powershell
git -C C:\Users\63950\barangay-parking-system add index.html styles.css
git -C C:\Users\63950\barangay-parking-system commit -m "feat: add accessible 3-view parking operations HTML shell and dark-first stylesheet"
```

---

### Task 3: Interactive UI Controller (`app.js`)

**Files:**
- Create: `C:\Users\63950\barangay-parking-system\app.js`

**Interfaces:**
- Consumes: `window.BarangayParkingEngine` from `engine.js` and all DOM IDs from `index.html`.
- Produces: Complete client-side interactivity, `localStorage` persistence, live SVG chart & table rendering, interactive slot grid, receipt modal printing/copying, CSV/JSON download & upload, and keyboard/accessibility handling.

- [ ] **Step 1: Implement `app.js`**

Wire all interactions cleanly:
- Hydrate state from `localStorage.getItem(STORAGE_KEY)` via `validateImportedState` / fallback `createSeedState()`, immediately running `ensureRollingCollections(state)`.
- Render View 1: KPI strip, 7-day SVG grouped bar chart (Parking solid vs. Fines hatched) + accessible Table toggle, Recent Events, and Admin Lot & Tariff form (disabled/read-only for `Gate Attendant`, editable for `Admin` with focusable error summary on capacity shrink violations).
- Render View 2: Zone pills (`All`, `Motorcycle`, `Tricycle`, `Car / Van` with `FULL` badge), visual slot grid (clicking an open slot selects its vehicle type + slot ID in Check-In; clicking an occupied slot switches to `Exit & Pay` and prefills Plate/Slot/Entry Hour + live fee preview), Check-In form with hold-blocked alert & `"Open Violation & Settle"` jump straight to View 3 filtered to that plate, Exit & Pay form opening the Printable Receipt modal on settlement, and Active Parked table.
- Render View 3: Violation/Clamp form (preset dropdown auto-fills fine + clamped checkbox), Active Holds vs. Settled/Waived tab filter + search, `Pay & Release` opening the Fine Settlement Receipt modal, and Admin-only `Waive Hold` modal.
- Wire CSV downloads (7-Day Summary, Parking Log, Violations Log), Admin-only JSON Backup download + JSON Restore file input (validated with confirm modal before replacing state), Reset Demo Data confirm modal, Light/Dark toggle, mobile drawer, Escape key modal dismissal, and ARIA live announcements.

- [ ] **Step 2: Syntax-check `app.js`**

Run: `node --check C:\Users\63950\barangay-parking-system\app.js`
Expected: Exit code 0 with no output.

- [ ] **Step 3: Commit Task 3**

```powershell
git -C C:\Users\63950\barangay-parking-system add app.js
git -C C:\Users\63950\barangay-parking-system commit -m "feat: wire parking slot grid, gate receipts, clamping enforcement, and exports in app.js"
```

---

### Task 4: Automated Smoke Suite, README & GitHub Actions CI

**Files:**
- Create: `C:\Users\63950\barangay-parking-system\tests\smoke.test.mjs`
- Create: `C:\Users\63950\barangay-parking-system\README.md`
- Create: `C:\Users\63950\barangay-parking-system\.github\workflows\ci.yml`
- Create: `C:\Users\63950\barangay-parking-system\.gitignore`

**Interfaces:**
- Consumes: `index.html`, `styles.css`, `engine.js`, `app.js`.
- Produces: Executable smoke & integrity test suite runnable via `node --test`, project README, and CI workflow.

- [ ] **Step 1: Write `tests/smoke.test.mjs`**

Verify:
1. Every literal `document.getElementById('...')` call in `app.js` matches an actual `id="..."` in `index.html`.
2. Zero Unicode emojis in `index.html`, `styles.css`, `engine.js`, `app.js`.
3. Zero leftover Utility Billing or Resident Directory strings (`kWh`, `m³`, `billing-form`, `view-residents`, `Senior Discount`) in `index.html`, `engine.js`, `app.js`.
4. `app.js` and `engine.js` parse cleanly via `node --check`.

- [ ] **Step 2: Run full test suite (`engine.test.mjs` + `smoke.test.mjs`)**

Run: `node --test C:\Users\63950\barangay-parking-system\tests\*.test.mjs`
Expected: All tests PASS (exit code 0).

- [ ] **Step 3: Create `README.md`, `.gitignore`, and `.github/workflows/ci.yml`**

- `README.md`: Clear overview for Philippine barangays, tariff & fine table, role permissions, local usage (`index.html`), test command (`node --test`), and GitHub Pages link (`https://ftrsftwdvlpr.github.io/barangay-parking-system/`).
- `.github/workflows/ci.yml`: Uses `actions/checkout@v6` and `actions/setup-node@v6` (Node 22; verified against current GitHub Actions Node 24 runtime) to run `node --test tests/*.test.mjs`.

- [ ] **Step 4: Commit Task 4**

```powershell
git -C C:\Users\63950\barangay-parking-system add tests/smoke.test.mjs README.md .gitignore .github/workflows/ci.yml
git -C C:\Users\63950\barangay-parking-system commit -m "test: add DOM/integrity smoke suite, README, and GitHub Actions CI"
```

---

### Task 5: Publish to GitHub & Enable GitHub Pages

**Files:**
- Remote: `https://github.com/ftrsftwdvlpr/barangay-parking-system`

- [ ] **Step 1: Create Public GitHub repo & push `main`**

Run: `gh repo create ftrsftwdvlpr/barangay-parking-system --public --source=C:\Users\63950\barangay-parking-system --remote=origin --push --description "Barangay Parking Lot & Tight-Street Enforcement System with zone slots, vehicle-type fees, clamping holds, and printable receipts"`

- [ ] **Step 2: Enable GitHub Pages on `main` root**

Run: `gh api --method POST repos/ftrsftwdvlpr/barangay-parking-system/pages -f "source[branch]=main" -f "source[path]=/"`

- [ ] **Step 3: Watch GitHub Actions CI run until green**

Run: `gh run list -R ftrsftwdvlpr/barangay-parking-system --limit 3` and `gh run watch <id> -R ftrsftwdvlpr/barangay-parking-system --exit-status`
Expected: `CI` workflow passes with exit code 0 and GitHub Pages site builds cleanly.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const engine = require('../engine.js');

const FIXED_NOW = new Date('2027-01-01T14:30:00+08:00');
const NEXT_DAY = new Date('2027-01-02T08:15:00+08:00');

test('seed state uses dark theme, Admin role, 30 default slots, and 7 rolling dates ending today', () => {
  const state = engine.createSeedState(FIXED_NOW);

  assert.equal(engine.STORAGE_KEY, 'barangay_parking_state_v2');
  assert.equal(state.theme, 'dark');
  assert.equal(state.role, 'Admin');
  assert.equal(state.activeView, 'overview');

  assert.equal(state.config.zones.motorcycle.slots, 15);
  assert.equal(state.config.zones.motorcycle.baseFee, 15);
  assert.equal(state.config.zones.motorcycle.extraPerHour, 5);

  assert.equal(state.config.zones.tricycle.slots, 8);
  assert.equal(state.config.zones.tricycle.baseFee, 20);
  assert.equal(state.config.zones.tricycle.extraPerHour, 5);

  assert.equal(state.config.zones.car.slots, 7);
  assert.equal(state.config.zones.car.baseFee, 30);
  assert.equal(state.config.zones.car.extraPerHour, 10);

  assert.equal(state.dailyCollections.length, 7);
  assert.equal(state.dailyCollections[6].dateKey, '2027-01-01');
  assert.equal(state.dailyCollections[0].dateKey, '2026-12-26');
});

test('slot allocation assigns first open slot, blocks duplicate plate, occupied slot, and full zone', () => {
  let state = engine.createSeedState(FIXED_NOW);
  state.activeVehicles = [];
  state.violations = [];
  state.config.zones.car.slots = 2;

  const first = engine.checkInVehicle(
    state,
    { plate: 'nbc 1111', vehicleType: 'car', entryHour: 9, note: 'Visitor' },
    FIXED_NOW
  );
  assert.equal(first.ok, true);
  assert.equal(first.vehicle.plate, 'NBC-1111');
  assert.equal(first.vehicle.slotId, 'C01');
  state = first.state;

  const dupPlate = engine.checkInVehicle(
    state,
    { plate: 'NBC-1111', vehicleType: 'car', entryHour: 10 },
    FIXED_NOW
  );
  assert.equal(dupPlate.ok, false);
  assert.equal(dupPlate.code, 'ALREADY_PARKED');

  const occupiedSlot = engine.checkInVehicle(
    state,
    { plate: 'NBC-2222', vehicleType: 'car', slotId: 'C01', entryHour: 10 },
    FIXED_NOW
  );
  assert.equal(occupiedSlot.ok, false);
  assert.equal(occupiedSlot.code, 'SLOT_OCCUPIED');

  const second = engine.checkInVehicle(
    state,
    { plate: 'NBC-2222', vehicleType: 'car', slotId: 'C02', entryHour: 10 },
    FIXED_NOW
  );
  assert.equal(second.ok, true);
  assert.equal(second.vehicle.slotId, 'C02');
  state = second.state;

  const third = engine.checkInVehicle(
    state,
    { plate: 'NBC-3333', vehicleType: 'car', entryHour: 11 },
    FIXED_NOW
  );
  assert.equal(third.ok, false);
  assert.equal(third.code, 'ZONE_FULL');
});

test('gate check-in blocks vehicle with active unpaid clamp or violation hold and returns hold details', () => {
  let state = engine.createSeedState(FIXED_NOW);
  state.activeVehicles = [];
  state.violations = [];

  const rec = engine.recordViolation(
    state,
    {
      plate: 'xyz 909',
      vehicleType: 'motorcycle',
      location: 'Mabini St. Purok 2',
      offense: 'Wheel-clamped illegal parking (Barangay Ordinance)',
      clamped: true,
      fine: 500,
      note: 'Blocked alley'
    },
    FIXED_NOW
  );
  assert.equal(rec.ok, true);
  state = rec.state;

  const blocked = engine.checkInVehicle(
    state,
    { plate: 'XYZ-909', vehicleType: 'motorcycle', entryHour: 13 },
    FIXED_NOW
  );
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'ACTIVE_HOLD');
  assert.equal(blocked.hold.plate, 'XYZ-909');
  assert.equal(blocked.hold.fine, 500);
  assert.equal(blocked.hold.clamped, true);
  assert.equal(blocked.holds.length, 1);
});

test('same-day and overnight parking fee math matches vehicle-type tariffs exactly', () => {
  // Motorcycle: 15 base + 5/hr
  assert.deepEqual(engine.computeParkingStay(8, 8, false, 15, 5), { stay: 1, fee: 15 });
  assert.deepEqual(engine.computeParkingStay(8, 11, false, 15, 5), { stay: 3, fee: 25 });
  // Tricycle: 20 base + 5/hr
  assert.deepEqual(engine.computeParkingStay(9, 13, false, 20, 5), { stay: 4, fee: 35 });
  // Car: 30 base + 10/hr
  assert.deepEqual(engine.computeParkingStay(10, 12, false, 30, 10), { stay: 2, fee: 40 });
  // Invalid same-day order
  assert.deepEqual(engine.computeParkingStay(14, 10, false, 30, 10), { invalidOrder: true });
  // Overnight wrap: 22 -> 6 = 8 hrs; Car: 30 + 7*10 = 100
  assert.deepEqual(engine.computeParkingStay(22, 6, true, 30, 10), { stay: 8, fee: 100 });
  // Overnight >24h wrap: 8 -> 10 overnight = 26 hrs; Motorcycle: 15 + 25*5 = 140
  assert.deepEqual(engine.computeParkingStay(8, 10, true, 15, 5), { stay: 26, fee: 140 });
});

test('Review Focus #4: Admin tariff edit does not change fee of already-parked vehicle (rate grandfathering)', () => {
  let state = engine.createSeedState(FIXED_NOW);
  state.activeVehicles = [];
  state.violations = [];

  const checkIn = engine.checkInVehicle(
    state,
    { plate: 'CAR-404', vehicleType: 'car', entryHour: 9 },
    FIXED_NOW
  );
  assert.equal(checkIn.ok, true);
  state = checkIn.state;

  const updated = engine.updateZoneConfig(state, {
    motorcycle: { slots: 15, baseFee: 15, extraPerHour: 5 },
    tricycle: { slots: 8, baseFee: 20, extraPerHour: 5 },
    car: { slots: 7, baseFee: 50, extraPerHour: 20 }
  });
  assert.equal(updated.ok, true);
  state = updated.state;

  const exit = engine.settleVehicleExit(
    state,
    { plate: 'CAR-404', exitHour: 12, overnight: false },
    FIXED_NOW
  );
  assert.equal(exit.ok, true);
  assert.equal(exit.ticket.hours, 3);
  assert.equal(exit.ticket.baseFee, 30);
  assert.equal(exit.ticket.extraPerHour, 10);
  assert.equal(exit.ticket.fee, 50);
});

test('Review Focus #3: Admin cannot shrink zone capacity below highest currently occupied slot index', () => {
  let state = engine.createSeedState(FIXED_NOW);
  state.activeVehicles = [];
  state.violations = [];

  const checkIn = engine.checkInVehicle(
    state,
    { plate: 'MC-1414', vehicleType: 'motorcycle', slotId: 'M14', entryHour: 10 },
    FIXED_NOW
  );
  assert.equal(checkIn.ok, true);
  state = checkIn.state;

  const shrinkTooLow = engine.updateZoneConfig(state, {
    motorcycle: { slots: 10, baseFee: 15, extraPerHour: 5 },
    tricycle: { slots: 8, baseFee: 20, extraPerHour: 5 },
    car: { slots: 7, baseFee: 30, extraPerHour: 10 }
  });
  assert.equal(shrinkTooLow.ok, false);
  assert.ok(shrinkTooLow.errors.some((e) => e.message.includes('M14')));

  const shrinkSafe = engine.updateZoneConfig(state, {
    motorcycle: { slots: 14, baseFee: 15, extraPerHour: 5 },
    tricycle: { slots: 8, baseFee: 20, extraPerHour: 5 },
    car: { slots: 7, baseFee: 30, extraPerHour: 10 }
  });
  assert.equal(shrinkSafe.ok, true);
  assert.equal(shrinkSafe.state.config.zones.motorcycle.slots, 14);
});

test('Review Focus #2: midnight rollover shifts 7-day collections window without losing prior days', () => {
  const day1State = engine.createSeedState(FIXED_NOW);
  const priorToday = { ...day1State.dailyCollections[6] };
  const priorDay2 = { ...day1State.dailyCollections[1] };

  const rolled = engine.ensureRollingCollections(day1State, NEXT_DAY);
  assert.equal(rolled.dailyCollections.length, 7);
  assert.equal(rolled.dailyCollections[6].dateKey, '2027-01-02');
  assert.equal(rolled.dailyCollections[6].parking, 0);
  assert.equal(rolled.dailyCollections[6].fines, 0);
  assert.equal(rolled.dailyCollections[5].dateKey, priorToday.dateKey);
  assert.equal(rolled.dailyCollections[5].parking, priorToday.parking);
  assert.equal(rolled.dailyCollections[5].fines, priorToday.fines);
  assert.equal(rolled.dailyCollections[0].dateKey, priorDay2.dateKey);
});

test('settling a violation records fine revenue and clears gate hold; waiving requires reason and adds zero revenue', () => {
  let state = engine.createSeedState(FIXED_NOW);
  state.activeVehicles = [];
  state.violations = [];
  const startingFines = state.dailyCollections[6].fines;

  const v1 = engine.recordViolation(
    state,
    {
      plate: 'ABC-1234',
      vehicleType: 'car',
      location: 'Rizal St. Corner Purok 1',
      offense: 'Fire lane / Emergency access blockage (Clamped)',
      clamped: true,
      fine: 1000
    },
    FIXED_NOW
  );
  state = v1.state;

  const settled = engine.settleViolation(state, v1.violation.id, FIXED_NOW);
  assert.equal(settled.ok, true);
  assert.equal(settled.violation.status, 'settled');
  assert.equal(settled.violation.clamped, false);
  assert.equal(settled.state.dailyCollections[6].fines, startingFines + 1000);
  state = settled.state;

  // Plate can now check into the parking lot
  const admitted = engine.checkInVehicle(
    state,
    { plate: 'ABC-1234', vehicleType: 'car', entryHour: 15 },
    FIXED_NOW
  );
  assert.equal(admitted.ok, true);

  // Admin waiver flow
  const v2 = engine.recordViolation(
    state,
    {
      plate: 'DEF-5678',
      vehicleType: 'tricycle',
      location: 'Purok 4 Alley',
      offense: 'Tight-street / Sidewalk obstruction (no clamp)',
      clamped: false,
      fine: 300
    },
    FIXED_NOW
  );
  state = v2.state;

  const blankReason = engine.waiveViolation(state, v2.violation.id, '   ', FIXED_NOW);
  assert.equal(blankReason.ok, false);

  const waived = engine.waiveViolation(state, v2.violation.id, 'Medical emergency clearance by Punong Barangay', FIXED_NOW);
  assert.equal(waived.ok, true);
  assert.equal(waived.violation.status, 'waived');
  assert.equal(waived.state.dailyCollections[6].fines, startingFines + 1000);
  assert.equal(engine.getActiveHoldForPlate(waived.state, 'DEF-5678'), null);
});

test('Review Focus #1: malformed JSON or invalid state restore fails safely without throwing', () => {
  assert.equal(engine.validateImportedState('{bad json').ok, false);
  assert.equal(engine.validateImportedState('null').ok, false);
  assert.equal(engine.validateImportedState(JSON.stringify({ role: 'Resident' })).ok, false);

  const valid = engine.createSeedState(FIXED_NOW);
  valid.config.zones.car.baseFee = -10;
  assert.equal(engine.validateImportedState(JSON.stringify(valid)).ok, false);

  const clean = engine.createSeedState(FIXED_NOW);
  const okResult = engine.validateImportedState(JSON.stringify(clean));
  assert.equal(okResult.ok, true);
  assert.equal(okResult.state.config.zones.motorcycle.slots, 15);
});

test('Review Focus #5: CSV exports include UTF-8 BOM, escape quotes/commas/newlines, and neutralize formula prefixes', () => {
  let state = engine.createSeedState(FIXED_NOW);
  state.violations = [];
  const rec = engine.recordViolation(
    state,
    {
      plate: 'GMA-888',
      vehicleType: 'car',
      location: '=SUM(A1:A2), "Corner"\nPurok 3',
      offense: '+Clamp Test',
      clamped: true,
      fine: 500,
      note: '@formula'
    },
    FIXED_NOW
  );
  state = rec.state;

  const summaryCsv = engine.serializeSummaryCsv(state);
  const parkingCsv = engine.serializeParkingLogCsv(state);
  const violationsCsv = engine.serializeViolationsCsv(state);

  assert.ok(summaryCsv.startsWith('\uFEFF'));
  assert.ok(parkingCsv.startsWith('\uFEFF'));
  assert.ok(violationsCsv.startsWith('\uFEFF'));
  assert.ok(violationsCsv.includes(`"'=SUM(A1:A2), ""Corner""\nPurok 3"`));
  assert.ok(violationsCsv.includes(`"'+Clamp Test"`));
  assert.ok(violationsCsv.includes(`"'@formula"`));
});

test('Finding #2: hyphen and spacing plate variants match for gate holds, duplicate check-in, and exit lookup', () => {
  let state = engine.createSeedState(FIXED_NOW);
  state.activeVehicles = [];
  state.violations = [];

  const vio = engine.recordViolation(
    state,
    {
      plate: 'ABC7741',
      vehicleType: 'car',
      location: 'Mabini St.',
      offense: 'Wheel-clamped illegal parking',
      clamped: true,
      fine: 500
    },
    FIXED_NOW
  );
  assert.equal(vio.ok, true);
  state = vio.state;

  const blockedSpace = engine.checkInVehicle(
    state,
    { plate: 'ABC 7741', vehicleType: 'car', entryHour: 10 },
    FIXED_NOW
  );
  assert.equal(blockedSpace.ok, false);
  assert.equal(blockedSpace.code, 'ACTIVE_HOLD');

  const settled = engine.settleViolation(state, vio.violation.id, FIXED_NOW);
  state = settled.state;

  const admitted = engine.checkInVehicle(
    state,
    { plate: 'ABC-7741', vehicleType: 'car', entryHour: 10 },
    FIXED_NOW
  );
  assert.equal(admitted.ok, true);
  state = admitted.state;

  const dupNoHyphen = engine.checkInVehicle(
    state,
    { plate: 'ABC7741', vehicleType: 'car', entryHour: 11 },
    FIXED_NOW
  );
  assert.equal(dupNoHyphen.ok, false);
  assert.equal(dupNoHyphen.code, 'ALREADY_PARKED');

  const exitNoHyphen = engine.settleVehicleExit(
    state,
    { plate: 'ABC7741', exitHour: 12, overnight: false },
    FIXED_NOW
  );
  assert.equal(exitNoHyphen.ok, true);
  assert.equal(exitNoHyphen.ticket.fee, 40);
});

test('Finding #3: validateImportedState rejects XSS zone prefixes, null array elements, and malformed nested fields', () => {
  const base = engine.createSeedState(FIXED_NOW);

  const xssPrefix = structuredClone(base);
  xssPrefix.config.zones.motorcycle.prefix = 'M"><img src=x onerror=alert(1)>';
  assert.equal(engine.validateImportedState(JSON.stringify(xssPrefix)).ok, false);

  const nullActive = structuredClone(base);
  nullActive.activeVehicles = [null];
  assert.equal(engine.validateImportedState(JSON.stringify(nullActive)).ok, false);

  const badRate = structuredClone(base);
  badRate.activeVehicles[0].baseFee = 'bad';
  assert.equal(engine.validateImportedState(JSON.stringify(badRate)).ok, false);

  const negFine = structuredClone(base);
  negFine.violations[0].fine = -500;
  assert.equal(engine.validateImportedState(JSON.stringify(negFine)).ok, false);

  const negCollection = structuredClone(base);
  negCollection.dailyCollections[6].parking = -100;
  assert.equal(engine.validateImportedState(JSON.stringify(negCollection)).ok, false);

  const nullActivity = structuredClone(base);
  nullActivity.activities = [null];
  assert.equal(engine.validateImportedState(JSON.stringify(nullActivity)).ok, false);
});

test('Finding #6: updateZoneConfig rejects empty strings instead of coercing them to 0', () => {
  const state = engine.createSeedState(FIXED_NOW);
  const res = engine.updateZoneConfig(state, {
    motorcycle: { slots: 15, baseFee: '', extraPerHour: '' },
    tricycle: { slots: 8, baseFee: 20, extraPerHour: 5 },
    car: { slots: 7, baseFee: 30, extraPerHour: 10 }
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.fieldId === 'cfg-motorcycle-base'));
  assert.ok(res.errors.some((e) => e.fieldId === 'cfg-motorcycle-extra'));
});

test('vehicleModel and vehicleColor are preserved across check-in, exit ticket, violations, and CSV exports', () => {
  let state = engine.createSeedState(FIXED_NOW);
  state.activeVehicles = [];
  state.completedTickets = [];
  state.violations = [];

  const ci = engine.checkInVehicle(
    state,
    {
      plate: 'VSM-101',
      vehicleType: 'car',
      transportKind: 'Car',
      vehicleSubtype: 'Sedan',
      vehicleModel: 'Toyota Vios',
      vehicleColor: 'Pearl White',
      entryHour: 9
    },
    FIXED_NOW
  );
  assert.equal(ci.ok, true);
  assert.equal(ci.vehicle.transportKind, 'Car');
  assert.equal(ci.vehicle.vehicleSubtype, 'Sedan');
  assert.equal(ci.vehicle.vehicleModel, 'Toyota Vios');
  assert.equal(ci.vehicle.vehicleColor, 'Pearl White');
  state = ci.state;

  const ex = engine.settleVehicleExit(state, { plate: 'VSM-101', exitHour: 11, overnight: false }, FIXED_NOW);
  assert.equal(ex.ok, true);
  assert.equal(ex.ticket.transportKind, 'Car');
  assert.equal(ex.ticket.vehicleSubtype, 'Sedan');
  assert.equal(ex.ticket.vehicleModel, 'Toyota Vios');
  assert.equal(ex.ticket.vehicleColor, 'Pearl White');
  state = ex.state;

  const vio = engine.recordViolation(
    state,
    {
      plate: 'KLM-202',
      vehicleType: 'car',
      transportKind: 'SUV',
      vehicleSubtype: 'Midsize SUV',
      vehicleModel: 'Honda City',
      vehicleColor: 'Red',
      location: 'Rizal St.',
      offense: 'Wheel-clamped illegal parking',
      clamped: true,
      fine: 500
    },
    FIXED_NOW
  );
  assert.equal(vio.ok, true);
  assert.equal(vio.violation.transportKind, 'SUV');
  assert.equal(vio.violation.vehicleSubtype, 'Midsize SUV');
  assert.equal(vio.violation.vehicleModel, 'Honda City');
  assert.equal(vio.violation.vehicleColor, 'Red');
  state = vio.state;

  const parkingCsv = engine.serializeParkingLogCsv(state);
  const violationsCsv = engine.serializeViolationsCsv(state);
  assert.ok(parkingCsv.includes('Toyota Vios'));
  assert.ok(parkingCsv.includes('Pearl White'));
  assert.ok(violationsCsv.includes('Honda City'));
  assert.ok(violationsCsv.includes('Red'));
});

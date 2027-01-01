/* ==========================================================================
   Barangay Parking & Tight-Street Enforcement System — Pure Domain Engine
   Zero-dependency universal module (Node CommonJS + Browser global)
   ========================================================================== */

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.BarangayParkingEngine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'barangay_parking_state_v2';
  const VEHICLE_TYPES = ['motorcycle', 'tricycle', 'car'];
  const VALID_ROLES = ['Admin', 'Gate Attendant'];
  const VALID_THEMES = ['dark', 'light'];
  const VALID_VIEWS = ['overview', 'parking', 'violations', 'settings'];

  const DEFAULT_ZONES = {
    motorcycle: {
      label: 'Motorcycle',
      shortLabel: 'M',
      prefix: 'M',
      slots: 15,
      baseFee: 15,
      extraPerHour: 5
    },
    tricycle: {
      label: 'Tricycle / E-Bike',
      shortLabel: 'T',
      prefix: 'T',
      slots: 8,
      baseFee: 20,
      extraPerHour: 5
    },
    car: {
      label: 'Car / SUV / Van',
      shortLabel: 'C',
      prefix: 'C',
      slots: 7,
      baseFee: 30,
      extraPerHour: 10
    }
  };

  const TRANSPORT_SUBTYPES = {
    motorcycle: [
      { id: 'motorcycle-scooter', transportKind: 'Motorcycle', vehicleSubtype: 'Scooter' },
      { id: 'motorcycle-maxi-scooter', transportKind: 'Motorcycle', vehicleSubtype: 'Maxi Scooter' },
      { id: 'motorcycle-underbone', transportKind: 'Motorcycle', vehicleSubtype: 'Underbone' },
      { id: 'motorcycle-standard', transportKind: 'Motorcycle', vehicleSubtype: 'Standard Bike' },
      { id: 'motorcycle-bigbike', transportKind: 'Motorcycle', vehicleSubtype: 'Big Bike' }
    ],
    tricycle: [
      { id: 'tricycle-toda', transportKind: 'Tricycle', vehicleSubtype: 'TODA Tricycle' },
      { id: 'tricycle-tuktuk', transportKind: 'Tricycle', vehicleSubtype: '3-Wheel Auto-Rickshaw' },
      { id: 'ebike-3wheel', transportKind: 'E-Bike', vehicleSubtype: '3-Wheel E-Trike' },
      { id: 'ebike-2wheel', transportKind: 'E-Bike', vehicleSubtype: '2-Wheel E-Bike' }
    ],
    car: [
      { id: 'car-sedan', transportKind: 'Car', vehicleSubtype: 'Sedan' },
      { id: 'car-hatchback', transportKind: 'Car', vehicleSubtype: 'Hatchback' },
      { id: 'suv-midsize', transportKind: 'SUV', vehicleSubtype: 'Midsize SUV' },
      { id: 'mpv-7seater', transportKind: 'MPV', vehicleSubtype: '7-Seater MPV' },
      { id: 'van-passenger', transportKind: 'Van', vehicleSubtype: 'Passenger Van' },
      { id: 'pickup-truck', transportKind: 'Pickup', vehicleSubtype: 'Pickup Truck' }
    ]
  };

  function getDefaultTransportSpec(vehicleType) {
    const list = TRANSPORT_SUBTYPES[vehicleType];
    if (list && list.length > 0) {
      return { transportKind: list[0].transportKind, vehicleSubtype: list[0].vehicleSubtype };
    }
    return { transportKind: 'Vehicle', vehicleSubtype: 'Standard' };
  }
  const VIOLATION_PRESETS = [
    {
      id: 'tight-street',
      label: 'Tight-street / Sidewalk obstruction (no clamp)',
      defaultFine: 300,
      defaultClamped: false
    },
    {
      id: 'wheel-clamped',
      label: 'Wheel-clamped illegal parking (Barangay Ordinance)',
      defaultFine: 500,
      defaultClamped: true
    },
    {
      id: 'fire-lane',
      label: 'Fire lane / Emergency access blockage (Clamped)',
      defaultFine: 1000,
      defaultClamped: true
    }
  ];

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function toValidDate(now) {
    const d = now instanceof Date ? new Date(now.getTime()) : new Date();
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }

  function getDateKey(date) {
    const d = toValidDate(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatShortDateLabel(date) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[date.getMonth()]} ${date.getDate()}`;
  }

  function addDays(date, offsetDays) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() + offsetDays);
    return d;
  }

  function formatTimeStamp(date) {
    const d = toValidDate(date);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${getDateKey(d)} ${hh}:${mm}`;
  }

  function formatHourLabel(hour) {
    const h = Number(hour);
    if (!Number.isInteger(h) || h < 1 || h > 24) return '--:--';
    return `${String(h).padStart(2, '0')}:00`;
  }

  function normalizePlate(raw) {
    if (typeof raw !== 'string') return '';
    return raw
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '-')
      .replace(/[^A-Z0-9-]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function plateKey(raw) {
    return normalizePlate(raw).replace(/-/g, '');
  }

  function parseStrictNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return NaN;
      const num = Number(trimmed);
      return Number.isFinite(num) ? num : NaN;
    }
    return NaN;
  }

  function isValidPlate(plate) {
    return /^[A-Z0-9]{2,4}-?[A-Z0-9]{2,5}$/.test(plate) && plate.length >= 4 && plate.length <= 10;
  }

  function getZoneSlotIds(zoneConfig) {
    const count = Math.max(0, Math.floor(Number(zoneConfig && zoneConfig.slots) || 0));
    const prefix = String((zoneConfig && zoneConfig.prefix) || 'S');
    const list = [];
    for (let i = 1; i <= count; i += 1) {
      list.push(`${prefix}${String(i).padStart(2, '0')}`);
    }
    return list;
  }

  function parseSlotIndex(slotId, prefix) {
    if (typeof slotId !== 'string' || !slotId.startsWith(prefix)) return 0;
    const num = Number.parseInt(slotId.slice(prefix.length), 10);
    return Number.isInteger(num) && num > 0 ? num : 0;
  }

  function getZoneOccupancy(state, vehicleType) {
    const zone = state.config && state.config.zones && state.config.zones[vehicleType];
    if (!zone) {
      return { occupied: 0, capacity: 0, openSlots: [], highestOccupiedIndex: 0 };
    }
    const allSlots = getZoneSlotIds(zone);
    const occupiedSet = new Set();
    let highestOccupiedIndex = 0;

    for (const v of state.activeVehicles || []) {
      if (v.vehicleType === vehicleType) {
        occupiedSet.add(v.slotId);
        const idx = parseSlotIndex(v.slotId, zone.prefix);
        if (idx > highestOccupiedIndex) highestOccupiedIndex = idx;
      }
    }

    const openSlots = allSlots.filter((id) => !occupiedSet.has(id));
    return {
      occupied: occupiedSet.size,
      capacity: zone.slots,
      openSlots,
      highestOccupiedIndex
    };
  }

  function computeParkingStay(inHour, outHour, isOvernight, baseFee, extraPerHour) {
    const entry = Number(inHour);
    const exit = Number(outHour);
    const base = Number(baseFee);
    const extra = Number(extraPerHour);

    if (
      !Number.isInteger(entry) ||
      !Number.isInteger(exit) ||
      entry < 1 ||
      entry > 24 ||
      exit < 1 ||
      exit > 24 ||
      !Number.isFinite(base) ||
      base < 0 ||
      !Number.isFinite(extra) ||
      extra < 0
    ) {
      return null;
    }

    if (!isOvernight && exit < entry) {
      return { invalidOrder: true };
    }

    let stay;
    if (isOvernight) {
      stay = exit <= entry ? 24 - entry + exit : 24 + exit - entry;
    } else {
      stay = exit === entry ? 1 : exit - entry;
    }

    const fee = stay <= 1 ? base : base + (stay - 1) * extra;
    return { stay, fee: Math.round(fee * 100) / 100 };
  }

  function ensureRollingCollections(state, now) {
    const next = cloneState(state);
    const today = toValidDate(now);
    const byDate = new Map();

    for (const item of next.dailyCollections || []) {
      if (item && typeof item.dateKey === 'string') {
        byDate.set(item.dateKey, {
          parking: Number(item.parking) || 0,
          fines: Number(item.fines) || 0
        });
      }
    }

    const rolling = [];
    for (let offset = -6; offset <= 0; offset += 1) {
      const d = addDays(today, offset);
      const dateKey = getDateKey(d);
      const existing = byDate.get(dateKey);
      rolling.push({
        dateKey,
        label: offset === 0 ? 'Today' : formatShortDateLabel(d),
        parking: existing ? existing.parking : 0,
        fines: existing ? existing.fines : 0
      });
    }

    next.dailyCollections = rolling;
    return next;
  }

  function appendActivity(state, title, meta, amount, tone) {
    state.activities = state.activities || [];
    state.activities.unshift({
      id: `ACT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title,
      meta,
      amount: amount || '',
      tone: tone || 'info'
    });
    if (state.activities.length > 30) {
      state.activities = state.activities.slice(0, 30);
    }
  }

  function getActiveHoldsForPlate(state, rawPlate) {
    const key = plateKey(rawPlate);
    if (!key) return [];
    return (state.violations || []).filter(
      (v) => v && v.status === 'active' && plateKey(v.plate) === key
    );
  }

  function getActiveHoldForPlate(state, rawPlate) {
    const holds = getActiveHoldsForPlate(state, rawPlate);
    return holds.length > 0 ? holds[0] : null;
  }

  function checkInVehicle(state, input, now) {
    const timestamp = toValidDate(now);
    const next = ensureRollingCollections(state, timestamp);
    const plate = normalizePlate(input && input.plate);
    const vehicleType = input && input.vehicleType;
    const defaultTransport = getDefaultTransportSpec(vehicleType);
    const transportKind =
      typeof (input && input.transportKind) === 'string' && input.transportKind.trim()
        ? input.transportKind.trim().slice(0, 40)
        : defaultTransport.transportKind;
    const vehicleSubtype =
      typeof (input && input.vehicleSubtype) === 'string' && input.vehicleSubtype.trim()
        ? input.vehicleSubtype.trim().slice(0, 50)
        : defaultTransport.vehicleSubtype;
    const vehicleModel =
      typeof (input && input.vehicleModel) === 'string' && input.vehicleModel.trim()
        ? input.vehicleModel.trim().slice(0, 60)
        : 'Unspecified Model';
    const vehicleColor =
      typeof (input && input.vehicleColor) === 'string' && input.vehicleColor.trim()
        ? input.vehicleColor.trim().slice(0, 32)
        : 'Unspecified Color';
    const entryHour = Number(input && input.entryHour);
    const note = typeof (input && input.note) === 'string' ? input.note.trim().slice(0, 120) : '';

    if (!isValidPlate(plate)) {
      return {
        ok: false,
        code: 'INVALID_PLATE',
        message: 'Enter a valid Philippine plate number (4 to 10 alphanumeric characters, e.g., ABC-1234).'
      };
    }

    if (!VEHICLE_TYPES.includes(vehicleType) || !next.config.zones[vehicleType]) {
      return {
        ok: false,
        code: 'INVALID_VEHICLE_TYPE',
        message: 'Select a valid vehicle type (Motorcycle, Tricycle, or Car / Van).'
      };
    }

    if (!Number.isInteger(entryHour) || entryHour < 1 || entryHour > 24) {
      return {
        ok: false,
        code: 'INVALID_ENTRY_HOUR',
        message: 'Entry hour must be a whole number between 1 and 24.'
      };
    }

    const alreadyParked = (next.activeVehicles || []).find((v) => v && plateKey(v.plate) === plateKey(plate));
    if (alreadyParked) {
      return {
        ok: false,
        code: 'ALREADY_PARKED',
        message: `Plate ${plate} is already checked in at slot ${alreadyParked.slotId}.`
      };
    }

    const holds = getActiveHoldsForPlate(next, plate);
    if (holds.length > 0) {
      const primaryHold = holds[0];
      const totalFine = holds.reduce((sum, h) => sum + (Number(h.fine) || 0), 0);
      return {
        ok: false,
        code: 'ACTIVE_HOLD',
        message: `Gate hold active for ${plate}: ${holds.length} unpaid violation(s) totaling PHP ${totalFine.toFixed(2)}. Settle or clear hold before lot admission.`,
        hold: primaryHold,
        holds
      };
    }

    const zone = next.config.zones[vehicleType];
    const occ = getZoneOccupancy(next, vehicleType);
    if (occ.openSlots.length === 0) {
      return {
        ok: false,
        code: 'ZONE_FULL',
        message: `${zone.label} zone is FULL (${occ.occupied}/${occ.capacity} slots occupied).`
      };
    }

    let chosenSlot = typeof (input && input.slotId) === 'string' ? input.slotId.trim().toUpperCase() : '';
    const allZoneSlots = getZoneSlotIds(zone);

    if (!chosenSlot) {
      chosenSlot = occ.openSlots[0];
    } else if (!allZoneSlots.includes(chosenSlot)) {
      return {
        ok: false,
        code: 'INVALID_SLOT',
        message: `Slot ${chosenSlot} does not belong to the ${zone.label} zone.`
      };
    } else if (!occ.openSlots.includes(chosenSlot)) {
      return {
        ok: false,
        code: 'SLOT_OCCUPIED',
        message: `Slot ${chosenSlot} is currently occupied. Pick an open slot.`
      };
    }

    const vehicle = {
      plate,
      vehicleType,
      transportKind,
      vehicleSubtype,
      vehicleModel,
      vehicleColor,
      slotId: chosenSlot,
      entryHour,
      baseFee: Number(zone.baseFee),
      extraPerHour: Number(zone.extraPerHour),
      note,
      checkedInAt: formatTimeStamp(timestamp)
    };

    next.activeVehicles.unshift(vehicle);
    appendActivity(
      next,
      `Checked in ${plate} (${vehicleColor} ${vehicleModel})`,
      `Slot ${chosenSlot} · Entry ${formatHourLabel(entryHour)}`,
      `Slot ${chosenSlot}`,
      'info'
    );

    return { ok: true, state: next, vehicle };
  }

  function settleVehicleExit(state, input, now) {
    const timestamp = toValidDate(now);
    const next = ensureRollingCollections(state, timestamp);
    const plate = normalizePlate(input && input.plate);
    const exitHour = Number(input && input.exitHour);
    const overnight = Boolean(input && input.overnight);

    if (!plate) {
      return { ok: false, code: 'INVALID_PLATE', message: 'Enter or select a parked vehicle plate.' };
    }

    const idx = (next.activeVehicles || []).findIndex((v) => v && plateKey(v.plate) === plateKey(plate));
    if (idx === -1) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        message: `No currently parked vehicle found for plate ${plate}.`
      };
    }

    const vehicle = next.activeVehicles[idx];
    const calc = computeParkingStay(
      vehicle.entryHour,
      exitHour,
      overnight,
      vehicle.baseFee,
      vehicle.extraPerHour
    );

    if (!calc) {
      return {
        ok: false,
        code: 'INVALID_EXIT_HOUR',
        message: 'Exit hour must be a whole number between 1 and 24.'
      };
    }

    if (calc.invalidOrder) {
      return {
        ok: false,
        code: 'INVALID_ORDER',
        message: `Exit hour (${formatHourLabel(exitHour)}) is earlier than entry (${formatHourLabel(vehicle.entryHour)}). Enable Overnight stay if parked past midnight.`
      };
    }

    next.activeVehicles.splice(idx, 1);

    const ticketNumber = `PK-${getDateKey(timestamp).replace(/-/g, '')}-${String((next.completedTickets || []).length + 101).padStart(3, '0')}`;
    const ticketDefaults = getDefaultTransportSpec(vehicle.vehicleType);
    const ticket = {
      id: ticketNumber,
      plate: vehicle.plate,
      vehicleType: vehicle.vehicleType,
      transportKind: vehicle.transportKind || ticketDefaults.transportKind,
      vehicleSubtype: vehicle.vehicleSubtype || ticketDefaults.vehicleSubtype,
      vehicleModel: vehicle.vehicleModel || 'Unspecified Model',
      vehicleColor: vehicle.vehicleColor || 'Unspecified Color',
      slotId: vehicle.slotId,
      entryHour: vehicle.entryHour,
      exitHour,
      overnight,
      hours: calc.stay,
      baseFee: vehicle.baseFee,
      extraPerHour: vehicle.extraPerHour,
      fee: calc.fee,
      settledAt: formatTimeStamp(timestamp)
    };

    next.completedTickets = next.completedTickets || [];
    next.completedTickets.unshift(ticket);

    const todayBucket = next.dailyCollections[next.dailyCollections.length - 1];
    todayBucket.parking = Math.round((todayBucket.parking + calc.fee) * 100) / 100;

    appendActivity(
      next,
      `Settled exit for ${vehicle.plate} (${vehicle.slotId})`,
      `${calc.stay} hr${calc.stay === 1 ? '' : 's'} · Receipt ${ticketNumber}`,
      `+PHP ${calc.fee.toFixed(2)}`,
      'success'
    );

    return { ok: true, state: next, ticket };
  }

  function recordViolation(state, input, now) {
    const timestamp = toValidDate(now);
    const next = ensureRollingCollections(state, timestamp);
    const plate = normalizePlate(input && input.plate);
    const vehicleType = input && input.vehicleType;
    const defaultVioTransport = getDefaultTransportSpec(vehicleType);
    const transportKind =
      typeof (input && input.transportKind) === 'string' && input.transportKind.trim()
        ? input.transportKind.trim().slice(0, 40)
        : defaultVioTransport.transportKind;
    const vehicleSubtype =
      typeof (input && input.vehicleSubtype) === 'string' && input.vehicleSubtype.trim()
        ? input.vehicleSubtype.trim().slice(0, 50)
        : defaultVioTransport.vehicleSubtype;
    const vehicleModel =
      typeof (input && input.vehicleModel) === 'string' && input.vehicleModel.trim()
        ? input.vehicleModel.trim().slice(0, 60)
        : 'Unspecified Model';
    const vehicleColor =
      typeof (input && input.vehicleColor) === 'string' && input.vehicleColor.trim()
        ? input.vehicleColor.trim().slice(0, 32)
        : 'Unspecified Color';
    const location = typeof (input && input.location) === 'string' ? input.location.trim().slice(0, 120) : '';
    const offense = typeof (input && input.offense) === 'string' ? input.offense.trim().slice(0, 140) : '';
    const clamped = Boolean(input && input.clamped);
    const fine = Number(input && input.fine);
    const note = typeof (input && input.note) === 'string' ? input.note.trim().slice(0, 160) : '';

    if (!isValidPlate(plate)) {
      return {
        ok: false,
        code: 'INVALID_PLATE',
        message: 'Enter a valid plate number (4 to 10 alphanumeric characters).'
      };
    }

    if (!VEHICLE_TYPES.includes(vehicleType)) {
      return { ok: false, code: 'INVALID_VEHICLE_TYPE', message: 'Select a valid vehicle type.' };
    }

    if (location.length < 3) {
      return {
        ok: false,
        code: 'INVALID_LOCATION',
        message: 'Enter the street or purok where the violation occurred.'
      };
    }

    if (offense.length < 3) {
      return {
        ok: false,
        code: 'INVALID_OFFENSE',
        message: 'Specify the violation offense.'
      };
    }

    if (!Number.isFinite(fine) || fine <= 0 || fine > 50000) {
      return {
        ok: false,
        code: 'INVALID_FINE',
        message: 'Fine amount must be greater than 0 and at most 50,000.'
      };
    }

    const id = `VIO-${getDateKey(timestamp).replace(/-/g, '')}-${String((next.violations || []).length + 201).padStart(3, '0')}`;
    const violation = {
      id,
      plate,
      vehicleType,
      transportKind,
      vehicleSubtype,
      vehicleModel,
      vehicleColor,
      location,
      offense,
      clamped,
      wasClamped: clamped,
      fine: Math.round(fine * 100) / 100,
      note,
      status: 'active',
      waiveReason: '',
      reportedAt: formatTimeStamp(timestamp),
      settledAt: ''
    };

    next.violations = next.violations || [];
    next.violations.unshift(violation);

    appendActivity(
      next,
      `${clamped ? 'Clamped' : 'Cited'} ${plate} (${vehicleColor} ${vehicleModel})`,
      `${location} · Gate hold active`,
      `PHP ${violation.fine.toFixed(2)}`,
      'danger'
    );

    return { ok: true, state: next, violation };
  }

  function settleViolation(state, violationId, now) {
    const timestamp = toValidDate(now);
    const next = ensureRollingCollections(state, timestamp);
    const item = (next.violations || []).find((v) => v.id === violationId);

    if (!item) {
      return { ok: false, code: 'NOT_FOUND', message: 'Violation record not found.' };
    }
    if (item.status !== 'active') {
      return { ok: false, code: 'ALREADY_CLOSED', message: 'This violation is already settled or waived.' };
    }

    const wasClamped = Boolean(item.clamped);
    item.status = 'settled';
    item.clamped = false;
    item.settledAt = formatTimeStamp(timestamp);

    const todayBucket = next.dailyCollections[next.dailyCollections.length - 1];
    todayBucket.fines = Math.round((todayBucket.fines + Number(item.fine)) * 100) / 100;

    appendActivity(
      next,
      `Settled ${item.id} (${item.plate})`,
      `${wasClamped ? 'Wheel clamp released' : 'Citation paid'} · Gate hold updated`,
      `+PHP ${Number(item.fine).toFixed(2)}`,
      'success'
    );

    return { ok: true, state: next, violation: { ...item } };
  }

  function waiveViolation(state, violationId, reason, now) {
    const timestamp = toValidDate(now);
    const next = ensureRollingCollections(state, timestamp);
    const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 180) : '';

    if (cleanReason.length < 3) {
      return {
        ok: false,
        code: 'REASON_REQUIRED',
        message: 'Provide a clear reason (at least 3 characters) to waive this hold.'
      };
    }

    const item = (next.violations || []).find((v) => v.id === violationId);
    if (!item) {
      return { ok: false, code: 'NOT_FOUND', message: 'Violation record not found.' };
    }
    if (item.status !== 'active') {
      return { ok: false, code: 'ALREADY_CLOSED', message: 'This violation is already settled or waived.' };
    }

    item.status = 'waived';
    item.clamped = false;
    item.waiveReason = cleanReason;
    item.settledAt = formatTimeStamp(timestamp);

    appendActivity(
      next,
      `Admin waived ${item.id} (${item.plate})`,
      `Reason: ${cleanReason}`,
      'Waived',
      'warn'
    );

    return { ok: true, state: next, violation: { ...item } };
  }

  function updateZoneConfig(state, updates) {
    const next = cloneState(state);
    const errors = [];

    for (const type of VEHICLE_TYPES) {
      const currentZone = next.config.zones[type];
      const patch = updates && updates[type];
      if (!patch) {
        errors.push({ fieldId: `cfg-${type}-slots`, message: `Missing configuration for ${currentZone.label}.` });
        continue;
      }

      const slots = parseStrictNumber(patch.slots);
      const baseFee = parseStrictNumber(patch.baseFee);
      const extraPerHour = parseStrictNumber(patch.extraPerHour);
      const occ = getZoneOccupancy(next, type);

      if (!Number.isInteger(slots) || slots < 1 || slots > 99) {
        errors.push({
          fieldId: `cfg-${type}-slots`,
          message: `${currentZone.label} slots must be a whole number from 1 to 99.`
        });
      } else if (slots < occ.highestOccupiedIndex) {
        const highestSlotId = `${currentZone.prefix}${String(occ.highestOccupiedIndex).padStart(2, '0')}`;
        errors.push({
          fieldId: `cfg-${type}-slots`,
          message: `Cannot shrink ${currentZone.label} slots to ${slots} while ${highestSlotId} is occupied (minimum allowed: ${occ.highestOccupiedIndex}).`
        });
      }

      if (!Number.isFinite(baseFee) || baseFee < 0 || baseFee > 10000) {
        errors.push({
          fieldId: `cfg-${type}-base`,
          message: `${currentZone.label} base fee must be between 0 and 10,000.`
        });
      }

      if (!Number.isFinite(extraPerHour) || extraPerHour < 0 || extraPerHour > 10000) {
        errors.push({
          fieldId: `cfg-${type}-extra`,
          message: `${currentZone.label} additional hourly fee must be between 0 and 10,000.`
        });
      }
    }

    if (errors.length > 0) {
      return { ok: false, errors };
    }

    for (const type of VEHICLE_TYPES) {
      const patch = updates[type];
      next.config.zones[type].slots = parseStrictNumber(patch.slots);
      next.config.zones[type].baseFee = Math.round(parseStrictNumber(patch.baseFee) * 100) / 100;
      next.config.zones[type].extraPerHour = Math.round(parseStrictNumber(patch.extraPerHour) * 100) / 100;
    }

    appendActivity(
      next,
      'Updated lot capacities & tariff schedule',
      `M:${next.config.zones.motorcycle.slots} · T:${next.config.zones.tricycle.slots} · C:${next.config.zones.car.slots}`,
      'Admin',
      'info'
    );

    return { ok: true, state: next };
  }

  function validateImportedState(rawJson, now) {
    if (typeof rawJson !== 'string' || !rawJson.trim()) {
      return { ok: false, message: 'Backup file is empty.' };
    }

    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return { ok: false, message: 'Invalid JSON format. Please upload an unmodified JSON backup.' };
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, message: 'Backup root must be a JSON object.' };
    }

    if (!VALID_ROLES.includes(parsed.role)) {
      return { ok: false, message: 'Backup contains an unsupported staff role.' };
    }

    if (!VALID_THEMES.includes(parsed.theme)) {
      return { ok: false, message: 'Backup contains an invalid theme setting.' };
    }

    if (!parsed.config || !parsed.config.zones || typeof parsed.config.zones !== 'object') {
      return { ok: false, message: 'Backup is missing parking zone configuration.' };
    }

    for (const type of VEHICLE_TYPES) {
      const z = parsed.config.zones[type];
      if (!z || typeof z !== 'object') {
        return { ok: false, message: `Backup is missing ${type} zone settings.` };
      }
      if (!Number.isInteger(z.slots) || z.slots < 1 || z.slots > 99) {
        return { ok: false, message: `Invalid slot count for ${type} zone.` };
      }
      if (
        typeof z.baseFee !== 'number' ||
        !Number.isFinite(z.baseFee) ||
        z.baseFee < 0 ||
        typeof z.extraPerHour !== 'number' ||
        !Number.isFinite(z.extraPerHour) ||
        z.extraPerHour < 0
      ) {
        return { ok: false, message: `Negative or invalid tariff rate in ${type} zone.` };
      }
      if (z.prefix !== undefined && (typeof z.prefix !== 'string' || !/^[A-Z]{1,3}$/.test(z.prefix))) {
        return { ok: false, message: `Invalid zone prefix for ${type} zone.` };
      }
      if (z.label !== undefined && (typeof z.label !== 'string' || !z.label.trim() || z.label.length > 60)) {
        return { ok: false, message: `Invalid zone label for ${type} zone.` };
      }
      if (
        z.shortLabel !== undefined &&
        (typeof z.shortLabel !== 'string' || !z.shortLabel.trim() || z.shortLabel.length > 10)
      ) {
        return { ok: false, message: `Invalid short label for ${type} zone.` };
      }
    }

    if (
      !Array.isArray(parsed.activeVehicles) ||
      !Array.isArray(parsed.completedTickets) ||
      !Array.isArray(parsed.violations) ||
      !Array.isArray(parsed.dailyCollections)
    ) {
      return { ok: false, message: 'Backup is missing required parking or violation records.' };
    }

    for (const v of parsed.activeVehicles) {
      if (
        !v ||
        typeof v !== 'object' ||
        typeof v.plate !== 'string' ||
        !isValidPlate(normalizePlate(v.plate)) ||
        !VEHICLE_TYPES.includes(v.vehicleType) ||
        typeof v.slotId !== 'string' ||
        !/^[A-Z]{1,3}\d{2,3}$/.test(v.slotId) ||
        !Number.isInteger(v.entryHour) ||
        v.entryHour < 1 ||
        v.entryHour > 24 ||
        typeof v.baseFee !== 'number' ||
        !Number.isFinite(v.baseFee) ||
        v.baseFee < 0 ||
        typeof v.extraPerHour !== 'number' ||
        !Number.isFinite(v.extraPerHour) ||
        v.extraPerHour < 0
      ) {
        return { ok: false, message: 'Backup contains a malformed active vehicle entry.' };
      }
    }

    for (const t of parsed.completedTickets) {
      if (
        !t ||
        typeof t !== 'object' ||
        typeof t.id !== 'string' ||
        !t.id.trim() ||
        typeof t.plate !== 'string' ||
        !t.plate.trim() ||
        !VEHICLE_TYPES.includes(t.vehicleType) ||
        typeof t.slotId !== 'string' ||
        !t.slotId.trim() ||
        !Number.isInteger(t.entryHour) ||
        t.entryHour < 1 ||
        t.entryHour > 24 ||
        !Number.isInteger(t.exitHour) ||
        t.exitHour < 1 ||
        t.exitHour > 24 ||
        typeof t.hours !== 'number' ||
        !Number.isFinite(t.hours) ||
        t.hours < 1 ||
        typeof t.baseFee !== 'number' ||
        !Number.isFinite(t.baseFee) ||
        t.baseFee < 0 ||
        typeof t.extraPerHour !== 'number' ||
        !Number.isFinite(t.extraPerHour) ||
        t.extraPerHour < 0 ||
        typeof t.fee !== 'number' ||
        !Number.isFinite(t.fee) ||
        t.fee < 0
      ) {
        return { ok: false, message: 'Backup contains a malformed completed parking receipt.' };
      }
    }

    for (const v of parsed.violations) {
      if (
        !v ||
        typeof v !== 'object' ||
        typeof v.id !== 'string' ||
        !v.id.trim() ||
        typeof v.plate !== 'string' ||
        !v.plate.trim() ||
        !VEHICLE_TYPES.includes(v.vehicleType) ||
        typeof v.location !== 'string' ||
        !v.location.trim() ||
        typeof v.offense !== 'string' ||
        !v.offense.trim() ||
        typeof v.fine !== 'number' ||
        !Number.isFinite(v.fine) ||
        v.fine <= 0 ||
        !['active', 'settled', 'waived'].includes(v.status)
      ) {
        return { ok: false, message: 'Backup contains a malformed violation record.' };
      }
    }

    for (const d of parsed.dailyCollections) {
      if (
        !d ||
        typeof d !== 'object' ||
        typeof d.dateKey !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(d.dateKey) ||
        typeof d.parking !== 'number' ||
        !Number.isFinite(d.parking) ||
        d.parking < 0 ||
        typeof d.fines !== 'number' ||
        !Number.isFinite(d.fines) ||
        d.fines < 0
      ) {
        return { ok: false, message: 'Backup contains an invalid daily collection ledger entry.' };
      }
    }

    if (parsed.activities !== undefined) {
      if (!Array.isArray(parsed.activities)) {
        return { ok: false, message: 'Backup activities must be an array.' };
      }
      for (const act of parsed.activities) {
        if (!act || typeof act !== 'object' || typeof act.title !== 'string') {
          return { ok: false, message: 'Backup contains a malformed activity log item.' };
        }
      }
    }

    const seedLookup = {
      'MC-4821': { transportKind: 'Motorcycle', vehicleSubtype: 'Scooter', vehicleModel: 'Honda Click 125i', vehicleColor: 'Matte Black' },
      'MC-7719': { transportKind: 'Motorcycle', vehicleSubtype: 'Maxi Scooter', vehicleModel: 'Yamaha NMAX', vehicleColor: 'Blue' },
      'MC-3304': { transportKind: 'Motorcycle', vehicleSubtype: 'Underbone', vehicleModel: 'Suzuki Raider 150', vehicleColor: 'Red' },
      'TRI-210': { transportKind: 'Tricycle', vehicleSubtype: 'TODA Tricycle', vehicleModel: 'Honda TMX 125', vehicleColor: 'Silver' },
      'TRI-418': { transportKind: 'Tricycle', vehicleSubtype: '3-Wheel Auto-Rickshaw', vehicleModel: 'Bajaj RE', vehicleColor: 'Blue' },
      'NAA-4521': { transportKind: 'Car', vehicleSubtype: 'Sedan', vehicleModel: 'Toyota Vios', vehicleColor: 'White' },
      'DAG-8832': { transportKind: 'MPV', vehicleSubtype: '7-Seater MPV', vehicleModel: 'Mitsubishi Xpander', vehicleColor: 'Gray' },
      'NBC-2910': { transportKind: 'MPV', vehicleSubtype: '7-Seater MPV', vehicleModel: 'Toyota Innova', vehicleColor: 'Silver' },
      'TRI-109': { transportKind: 'Tricycle', vehicleSubtype: 'TODA Tricycle', vehicleModel: 'Kawasaki Barako', vehicleColor: 'Black' },
      'MC-9120': { transportKind: 'Motorcycle', vehicleSubtype: 'Scooter', vehicleModel: 'Yamaha Mio i 125', vehicleColor: 'White' },
      'CAE-6140': { transportKind: 'Car', vehicleSubtype: 'Sedan', vehicleModel: 'Honda Civic', vehicleColor: 'Black' },
      'XTR-7741': { transportKind: 'Car', vehicleSubtype: 'Hatchback', vehicleModel: 'Mitsubishi Mirage', vehicleColor: 'Red' },
      'MC-6012': { transportKind: 'Motorcycle', vehicleSubtype: 'Scooter', vehicleModel: 'Honda Beat', vehicleColor: 'White' },
      'NDG-3105': { transportKind: 'SUV', vehicleSubtype: 'Midsize SUV', vehicleModel: 'Toyota Fortuner', vehicleColor: 'Silver' }
    };

    function withVehicleSpec(item) {
      const fallback = seedLookup[normalizePlate(item.plate)] || {};
      const defaultT = getDefaultTransportSpec(item.vehicleType);
      const transportKind =
        typeof item.transportKind === 'string' && item.transportKind.trim()
          ? item.transportKind.trim().slice(0, 40)
          : fallback.transportKind || defaultT.transportKind;
      const vehicleSubtype =
        typeof item.vehicleSubtype === 'string' && item.vehicleSubtype.trim()
          ? item.vehicleSubtype.trim().slice(0, 50)
          : fallback.vehicleSubtype || defaultT.vehicleSubtype;
      const model =
        typeof item.vehicleModel === 'string' && item.vehicleModel.trim()
          ? item.vehicleModel.trim().slice(0, 60)
          : fallback.vehicleModel || 'Unspecified Model';
      const color =
        typeof item.vehicleColor === 'string' && item.vehicleColor.trim()
          ? item.vehicleColor.trim().slice(0, 32)
          : fallback.vehicleColor || 'Unspecified Color';
      return { ...item, transportKind, vehicleSubtype, vehicleModel: model, vehicleColor: color };
    }

    const sanitized = ensureRollingCollections(
      {
        role: parsed.role,
        theme: 'dark',
        activeView: VALID_VIEWS.includes(parsed.activeView) ? parsed.activeView : 'overview',
        config: {
          barangayName:
            typeof parsed.config.barangayName === 'string' && parsed.config.barangayName.trim()
              ? parsed.config.barangayName.trim().slice(0, 80)
              : 'Barangay San Isidro',
          districtLabel:
            typeof parsed.config.districtLabel === 'string' && parsed.config.districtLabel.trim()
              ? parsed.config.districtLabel.trim().slice(0, 80)
              : 'Parking & Tight-Street Enforcement',
          zones: {
            motorcycle: { ...DEFAULT_ZONES.motorcycle, ...parsed.config.zones.motorcycle },
            tricycle: { ...DEFAULT_ZONES.tricycle, ...parsed.config.zones.tricycle },
            car: { ...DEFAULT_ZONES.car, ...parsed.config.zones.car }
          }
        },
        activeVehicles: parsed.activeVehicles.map(withVehicleSpec),
        completedTickets: parsed.completedTickets.map(withVehicleSpec),
        violations: parsed.violations.map(withVehicleSpec),
        dailyCollections: parsed.dailyCollections,
        activities: Array.isArray(parsed.activities) ? parsed.activities : []
      },
      now
    );

    return { ok: true, state: sanitized };
  }

  function escapeCsvCell(value) {
    let str = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\r\n]/.test(str) || str.startsWith("'")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function toCsvString(headers, rows) {
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const row of rows) {
      lines.push(row.map(escapeCsvCell).join(','));
    }
    return `\uFEFF${lines.join('\r\n')}`;
  }

  function serializeSummaryCsv(state) {
    const rows = (state.dailyCollections || []).map((d) => [
      d.dateKey,
      d.label,
      Number(d.parking || 0).toFixed(2),
      Number(d.fines || 0).toFixed(2),
      (Number(d.parking || 0) + Number(d.fines || 0)).toFixed(2)
    ]);
    return toCsvString(['Date', 'Day Label', 'Parking Fees (PHP)', 'Violation Fines (PHP)', 'Total (PHP)'], rows);
  }

  function serializeParkingLogCsv(state) {
    const rows = (state.completedTickets || []).map((t) => [
      t.id,
      t.plate,
      t.vehicleType,
      t.vehicleModel || 'Unspecified Model',
      t.vehicleColor || 'Unspecified Color',
      t.slotId,
      formatHourLabel(t.entryHour),
      formatHourLabel(t.exitHour),
      t.overnight ? 'Yes' : 'No',
      t.hours,
      Number(t.baseFee || 0).toFixed(2),
      Number(t.extraPerHour || 0).toFixed(2),
      Number(t.fee || 0).toFixed(2),
      t.settledAt
    ]);
    return toCsvString(
      [
        'Receipt ID',
        'Plate Number',
        'Vehicle Type',
        'Vehicle Model',
        'Vehicle Color',
        'Slot',
        'Entry Hour',
        'Exit Hour',
        'Overnight',
        'Duration (Hours)',
        'Base Fee (PHP)',
        'Extra / Hr (PHP)',
        'Total Fee (PHP)',
        'Settled At'
      ],
      rows
    );
  }

  function serializeViolationsCsv(state) {
    const rows = (state.violations || []).map((v) => [
      v.id,
      v.plate,
      v.vehicleType,
      v.vehicleModel || 'Unspecified Model',
      v.vehicleColor || 'Unspecified Color',
      v.location,
      v.offense,
      v.clamped ? 'Clamped' : v.wasClamped ? 'Released' : 'No Clamp',
      Number(v.fine || 0).toFixed(2),
      v.status,
      v.waiveReason || '',
      v.note || '',
      v.reportedAt,
      v.settledAt || ''
    ]);
    return toCsvString(
      [
        'Citation ID',
        'Plate Number',
        'Vehicle Type',
        'Vehicle Model',
        'Vehicle Color',
        'Street / Purok',
        'Offense',
        'Clamp Status',
        'Fine (PHP)',
        'Status',
        'Waiver Reason',
        'Notes',
        'Reported At',
        'Settled At'
      ],
      rows
    );
  }

  function createSeedState(now) {
    const today = toValidDate(now);
    const todayKey = getDateKey(today);
    const seedDailyData = [
      { parking: 685, fines: 800 },
      { parking: 740, fines: 500 },
      { parking: 615, fines: 1300 },
      { parking: 890, fines: 500 },
      { parking: 920, fines: 1000 },
      { parking: 795, fines: 300 },
      { parking: 240, fines: 500 }
    ];

    const dailyCollections = seedDailyData.map((amounts, index) => {
      const offset = index - 6;
      const d = addDays(today, offset);
      return {
        dateKey: getDateKey(d),
        label: offset === 0 ? 'Today' : formatShortDateLabel(d),
        parking: amounts.parking,
        fines: amounts.fines
      };
    });

    const compactDate = todayKey.replace(/-/g, '');

    return {
      role: 'Admin',
      theme: 'dark',
      activeView: 'overview',
      config: {
        barangayName: 'Barangay San Isidro',
        districtLabel: 'Parking Lot & Tight-Street Enforcement',
        zones: cloneState(DEFAULT_ZONES)
      },
      activeVehicles: [
        {
          plate: 'MC-4821',
          vehicleType: 'motorcycle',
          transportKind: 'Motorcycle',
          vehicleSubtype: 'Scooter',
          vehicleModel: 'Honda Click 125i',
          vehicleColor: 'Matte Black',
          slotId: 'M01',
          entryHour: 8,
          baseFee: 15,
          extraPerHour: 5,
          note: 'Market delivery rider',
          checkedInAt: `${todayKey} 08:10`
        },
        {
          plate: 'MC-7719',
          vehicleType: 'motorcycle',
          transportKind: 'Motorcycle',
          vehicleSubtype: 'Maxi Scooter',
          vehicleModel: 'Yamaha NMAX',
          vehicleColor: 'Blue',
          slotId: 'M02',
          entryHour: 9,
          baseFee: 15,
          extraPerHour: 5,
          note: '',
          checkedInAt: `${todayKey} 09:05`
        },
        {
          plate: 'MC-3304',
          vehicleType: 'motorcycle',
          transportKind: 'Motorcycle',
          vehicleSubtype: 'Underbone',
          vehicleModel: 'Suzuki Raider 150',
          vehicleColor: 'Red',
          slotId: 'M03',
          entryHour: 11,
          baseFee: 15,
          extraPerHour: 5,
          note: 'Purok 2 resident',
          checkedInAt: `${todayKey} 11:20`
        },
        {
          plate: 'TRI-210',
          vehicleType: 'tricycle',
          transportKind: 'Tricycle',
          vehicleSubtype: 'TODA Tricycle',
          vehicleModel: 'Honda TMX 125',
          vehicleColor: 'Silver',
          slotId: 'T01',
          entryHour: 7,
          baseFee: 20,
          extraPerHour: 5,
          note: 'TODA Unit 210',
          checkedInAt: `${todayKey} 07:15`
        },
        {
          plate: 'TRI-418',
          vehicleType: 'tricycle',
          transportKind: 'Tricycle',
          vehicleSubtype: '3-Wheel Auto-Rickshaw',
          vehicleModel: 'Bajaj RE',
          vehicleColor: 'Blue',
          slotId: 'T02',
          entryHour: 10,
          baseFee: 20,
          extraPerHour: 5,
          note: '',
          checkedInAt: `${todayKey} 10:00`
        },
        {
          plate: 'NAA-4521',
          vehicleType: 'car',
          transportKind: 'Car',
          vehicleSubtype: 'Sedan',
          vehicleModel: 'Toyota Vios',
          vehicleColor: 'White',
          slotId: 'C01',
          entryHour: 8,
          baseFee: 30,
          extraPerHour: 10,
          note: 'Barangay Hall visitor',
          checkedInAt: `${todayKey} 08:30`
        },
        {
          plate: 'DAG-8832',
          vehicleType: 'car',
          transportKind: 'MPV',
          vehicleSubtype: '7-Seater MPV',
          vehicleModel: 'Mitsubishi Xpander',
          vehicleColor: 'Gray',
          slotId: 'C02',
          entryHour: 12,
          baseFee: 30,
          extraPerHour: 10,
          note: 'Rizal St. resident overflow',
          checkedInAt: `${todayKey} 12:05`
        }
      ],
      completedTickets: [
        {
          id: `PK-${compactDate}-104`,
          plate: 'NBC-2910',
          vehicleType: 'car',
          transportKind: 'MPV',
          vehicleSubtype: '7-Seater MPV',
          vehicleModel: 'Toyota Innova',
          vehicleColor: 'Silver',
          slotId: 'C03',
          entryHour: 7,
          exitHour: 12,
          overnight: false,
          hours: 5,
          baseFee: 30,
          extraPerHour: 10,
          fee: 70,
          settledAt: `${todayKey} 12:10`
        },
        {
          id: `PK-${compactDate}-103`,
          plate: 'TRI-109',
          vehicleType: 'tricycle',
          transportKind: 'Tricycle',
          vehicleSubtype: 'TODA Tricycle',
          vehicleModel: 'Kawasaki Barako',
          vehicleColor: 'Black',
          slotId: 'T03',
          entryHour: 6,
          exitHour: 11,
          overnight: false,
          hours: 5,
          baseFee: 20,
          extraPerHour: 5,
          fee: 40,
          settledAt: `${todayKey} 11:04`
        },
        {
          id: `PK-${compactDate}-102`,
          plate: 'MC-9120',
          vehicleType: 'motorcycle',
          transportKind: 'Motorcycle',
          vehicleSubtype: 'Scooter',
          vehicleModel: 'Yamaha Mio i 125',
          vehicleColor: 'White',
          slotId: 'M04',
          entryHour: 6,
          exitHour: 10,
          overnight: false,
          hours: 4,
          baseFee: 15,
          extraPerHour: 5,
          fee: 30,
          settledAt: `${todayKey} 10:15`
        },
        {
          id: `PK-${compactDate}-101`,
          plate: 'CAE-6140',
          vehicleType: 'car',
          transportKind: 'Car',
          vehicleSubtype: 'Sedan',
          vehicleModel: 'Honda Civic',
          vehicleColor: 'Black',
          slotId: 'C04',
          entryHour: 22,
          exitHour: 6,
          overnight: true,
          hours: 8,
          baseFee: 30,
          extraPerHour: 10,
          fee: 100,
          settledAt: `${todayKey} 06:12`
        }
      ],
      violations: [
        {
          id: `VIO-${compactDate}-203`,
          plate: 'XTR-7741',
          vehicleType: 'car',
          transportKind: 'Car',
          vehicleSubtype: 'Hatchback',
          vehicleModel: 'Mitsubishi Mirage',
          vehicleColor: 'Red',
          location: 'Mabini St. Corner Purok 2',
          offense: 'Wheel-clamped illegal parking (Barangay Ordinance)',
          clamped: true,
          wasClamped: true,
          fine: 500,
          note: 'Blocked narrow two-way passage near chapel',
          status: 'active',
          waiveReason: '',
          reportedAt: `${todayKey} 10:40`,
          settledAt: ''
        },
        {
          id: `VIO-${compactDate}-202`,
          plate: 'MC-6012',
          vehicleType: 'motorcycle',
          transportKind: 'Motorcycle',
          vehicleSubtype: 'Scooter',
          vehicleModel: 'Honda Beat',
          vehicleColor: 'White',
          location: 'Sampaguita Alley, Purok 4',
          offense: 'Tight-street / Sidewalk obstruction (no clamp)',
          clamped: false,
          wasClamped: false,
          fine: 300,
          note: 'Repeat warning issued by Tanod Patrol 2',
          status: 'active',
          waiveReason: '',
          reportedAt: `${todayKey} 09:20`,
          settledAt: ''
        },
        {
          id: `VIO-${compactDate}-201`,
          plate: 'NDG-3105',
          vehicleType: 'car',
          transportKind: 'SUV',
          vehicleSubtype: 'Midsize SUV',
          vehicleModel: 'Toyota Fortuner',
          vehicleColor: 'Silver',
          location: 'Rizal St. Fire Hydrant Zone',
          offense: 'Wheel-clamped illegal parking (Barangay Ordinance)',
          clamped: false,
          wasClamped: true,
          fine: 500,
          note: 'Paid at barangay desk and clamp released',
          status: 'settled',
          waiveReason: '',
          reportedAt: `${todayKey} 07:45`,
          settledAt: `${todayKey} 09:05`
        }
      ],
      activities: [
        {
          id: 'ACT-SEED-1',
          title: 'Settled exit for NBC-2910 (Silver Toyota Innova)',
          meta: `5 hrs · Receipt PK-${compactDate}-104`,
          amount: '+PHP 70.00',
          tone: 'success'
        },
        {
          id: 'ACT-SEED-2',
          title: 'Clamped XTR-7741 (Red Mitsubishi Mirage)',
          meta: 'Mabini St. Corner Purok 2 · Gate hold active',
          amount: 'PHP 500.00',
          tone: 'danger'
        },
        {
          id: 'ACT-SEED-3',
          title: `Settled VIO-${compactDate}-201 (Silver Toyota Fortuner)`,
          meta: 'Wheel clamp released · Gate hold cleared',
          amount: '+PHP 500.00',
          tone: 'success'
        },
        {
          id: 'ACT-SEED-4',
          title: 'Checked in DAG-8832 (Gray Mitsubishi Xpander)',
          meta: 'Slot C02 · Entry 12:00',
          amount: 'Slot C02',
          tone: 'info'
        }
      ],
      dailyCollections
    };
  }

  return {
    STORAGE_KEY,
    VEHICLE_TYPES,
    DEFAULT_ZONES,
    TRANSPORT_SUBTYPES,
    VIOLATION_PRESETS,
    getDefaultTransportSpec,
    createSeedState,
    getDateKey,
    formatHourLabel,
    ensureRollingCollections,
    getZoneSlotIds,
    getZoneOccupancy,
    normalizePlate,
    plateKey,
    isValidPlate,
    computeParkingStay,
    getActiveHoldForPlate,
    getActiveHoldsForPlate,
    checkInVehicle,
    settleVehicleExit,
    recordViolation,
    settleViolation,
    waiveViolation,
    updateZoneConfig,
    validateImportedState,
    serializeSummaryCsv,
    serializeParkingLogCsv,
    serializeViolationsCsv
  };
});

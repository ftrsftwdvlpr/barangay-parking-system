/* ==========================================================================
   Barangay Parking Lot & Tight-Street Enforcement System — UI Controller
   Consumes window.BarangayParkingEngine from engine.js
   ========================================================================== */

(function () {
  'use strict';

  const engine = window.BarangayParkingEngine;
  if (!engine) {
    throw new Error('BarangayParkingEngine not loaded. Include engine.js before app.js.');
  }

  const VIEW_META = {
    overview: { title: 'Overview' },
    parking: { title: 'Parking Lot' },
    violations: { title: 'Violations' }
  };

  const initialLoad = loadInitialState();
  let state = initialLoad.state;
  let ui = {
    collectionsMode: 'chart',
    zoneFilter: 'all',
    gateTab: 'checkin',
    parkingListTab: 'active',
    selectedSlotId: '',
    blockedPlateForJump: '',
    violationFilter: 'active',
    waiveTargetId: '',
    pendingConfirmAction: null,
    currentReceiptText: '',
    storageCorruptMessage: initialLoad.corruptMessage
  };

  function getCurrentHour() {
    const h = new Date().getHours();
    return h === 0 ? 24 : h;
  }

  function formatPeso(amount) {
    const num = Number(amount) || 0;
    return `₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function loadInitialState() {
    try {
      const raw = window.localStorage.getItem(engine.STORAGE_KEY);
      if (raw) {
        const res = engine.validateImportedState(raw, new Date());
        if (res.ok) {
          return { state: res.state, corruptMessage: '' };
        }
        try {
          window.localStorage.setItem(`${engine.STORAGE_KEY}_corrupt_backup`, raw);
        } catch {
          // Ignore backup write failures
        }
        return {
          state: engine.createSeedState(new Date()),
          corruptMessage: `Saved browser storage failed validation (${res.message}). Raw data was preserved under "${engine.STORAGE_KEY}_corrupt_backup" and sample data is displayed until you save a new change or restore a JSON backup.`
        };
      }
    } catch {
      // Ignore storage access errors and use fresh seed state
    }
    return { state: engine.createSeedState(new Date()), corruptMessage: '' };
  }

  function clearGateHoldAlert() {
    const holdAlert = document.getElementById('checkin-hold-alert');
    if (holdAlert) holdAlert.hidden = true;
    ui.blockedPlateForJump = '';
  }

  function saveState() {
    try {
      window.localStorage.setItem(engine.STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors in private browsing
    }
  }

  function announce(message) {
    const el = document.getElementById('live-announcer');
    if (!el) return;
    el.textContent = '';
    window.setTimeout(() => {
      el.textContent = message;
    }, 20);
  }

  function showInlineFeedback(elementId, message, isError) {
    const el = document.getElementById(elementId);
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = '';
      el.className = 'inline-feedback';
      return;
    }
    el.hidden = false;
    el.textContent = message;
    el.className = `inline-feedback ${isError ? 'is-danger' : 'is-success'}`;
  }

  function showErrorSummary(elementId, errors) {
    const el = document.getElementById(elementId);
    if (!el) return;
    if (!errors || errors.length === 0) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    const items = errors
      .map((err) => {
        if (err.fieldId) {
          return `<li><a href="#${escapeHtml(err.fieldId)}">${escapeHtml(err.message)}</a></li>`;
        }
        return `<li>${escapeHtml(err.message)}</li>`;
      })
      .join('');
    el.innerHTML = `<strong>Please review the following:</strong><ul>${items}</ul>`;
    el.hidden = false;
    el.focus();
  }

  function triggerDownload(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function applyTheme() {
    const isDark = state.theme !== 'light';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    const toggleBtn = document.getElementById('theme-toggle-btn');
    const toggleLabel = document.getElementById('theme-toggle-label');
    if (toggleBtn) toggleBtn.setAttribute('aria-pressed', String(isDark));
    if (toggleLabel) toggleLabel.textContent = isDark ? 'Light' : 'Dark';
  }

  function closeMobileDrawer() {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('drawer-backdrop');
    const menuBtn = document.getElementById('mobile-menu-btn');
    if (sidebar) sidebar.classList.remove('is-open');
    if (backdrop) backdrop.hidden = true;
    if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
  }

  function openMobileDrawer() {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('drawer-backdrop');
    const menuBtn = document.getElementById('mobile-menu-btn');
    if (sidebar) sidebar.classList.add('is-open');
    if (backdrop) backdrop.hidden = false;
    if (menuBtn) menuBtn.setAttribute('aria-expanded', 'true');
  }

  function switchView(viewName, options) {
    if (!VIEW_META[viewName]) return;
    const shouldPersist = !options || options.persist !== false;
    state.activeView = viewName;
    if (shouldPersist) {
      saveState();
    }
    closeMobileDrawer();

    const views = ['overview', 'parking', 'violations'];
    for (const v of views) {
      const section = document.getElementById(`view-${v}`);
      if (section) section.hidden = v !== viewName;
    }

    document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      const active = btn.dataset.view === viewName;
      btn.classList.toggle('is-active', active);
      if (active) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    const title = document.getElementById('topbar-title');
    if (title) title.textContent = VIEW_META[viewName].title;

    renderAll();
    announce(`Switched to ${VIEW_META[viewName].title}`);
  }

  function switchGateTab(tabName) {
    ui.gateTab = tabName === 'exit' ? 'exit' : 'checkin';
    const isCheckin = ui.gateTab === 'checkin';

    const tabCheckin = document.getElementById('tab-checkin');
    const tabExit = document.getElementById('tab-exit');
    const panelCheckin = document.getElementById('panel-checkin');
    const panelExit = document.getElementById('panel-exit');

    if (tabCheckin) {
      tabCheckin.classList.toggle('is-active', isCheckin);
      tabCheckin.setAttribute('aria-selected', String(isCheckin));
    }
    if (tabExit) {
      tabExit.classList.toggle('is-active', !isCheckin);
      tabExit.setAttribute('aria-selected', String(!isCheckin));
    }
    if (panelCheckin) panelCheckin.hidden = !isCheckin;
    if (panelExit) panelExit.hidden = isCheckin;

    if (!isCheckin) {
      updateExitPreview();
    }
  }

  function switchParkingListTab(tabName) {
    ui.parkingListTab = tabName === 'receipts' ? 'receipts' : 'active';
    const isActive = ui.parkingListTab === 'active';

    const activeBtn = document.getElementById('list-tab-active');
    const receiptsBtn = document.getElementById('list-tab-receipts');
    const activePanel = document.getElementById('list-panel-active');
    const receiptsPanel = document.getElementById('list-panel-receipts');
    const searchInput = document.getElementById('active-search');

    if (activeBtn) {
      activeBtn.classList.toggle('is-active', isActive);
      activeBtn.setAttribute('aria-selected', String(isActive));
    }
    if (receiptsBtn) {
      receiptsBtn.classList.toggle('is-active', !isActive);
      receiptsBtn.setAttribute('aria-selected', String(!isActive));
    }
    if (activePanel) activePanel.hidden = !isActive;
    if (receiptsPanel) receiptsPanel.hidden = isActive;
    if (searchInput) searchInput.hidden = !isActive;
  }

  function renderRoleState() {
    const isAdmin = state.role === 'Admin';
    const roleSelect = document.getElementById('role-select');
    const resetBtn = document.getElementById('reset-demo-btn');
    const readonlyNotice = document.getElementById('config-readonly-notice');
    const accessBadge = document.getElementById('config-access-badge');

    if (roleSelect && roleSelect.value !== state.role) {
      roleSelect.value = state.role;
    }
    if (resetBtn) {
      resetBtn.disabled = !isAdmin;
      resetBtn.title = isAdmin ? '' : 'Switch to Admin role to reset demo data';
    }
    if (readonlyNotice) readonlyNotice.hidden = isAdmin;
    if (accessBadge) {
      accessBadge.textContent = isAdmin ? 'Admin' : 'Read-Only';
      accessBadge.className = `status-badge ${isAdmin ? 'badge-info' : 'badge-warn'}`;
    }

    const adminControlIds = [
      'cfg-motorcycle-slots',
      'cfg-motorcycle-base',
      'cfg-motorcycle-extra',
      'cfg-tricycle-slots',
      'cfg-tricycle-base',
      'cfg-tricycle-extra',
      'cfg-car-slots',
      'cfg-car-base',
      'cfg-car-extra',
      'config-save-btn',
      'backup-export-btn',
      'backup-restore-btn'
    ];
    for (const id of adminControlIds) {
      const el = document.getElementById(id);
      if (el) el.disabled = !isAdmin;
    }
  }

  function renderSidebarBadges() {
    const mOcc = engine.getZoneOccupancy(state, 'motorcycle');
    const tOcc = engine.getZoneOccupancy(state, 'tricycle');
    const cOcc = engine.getZoneOccupancy(state, 'car');
    const totalOccupied = mOcc.occupied + tOcc.occupied + cOcc.occupied;
    const totalCap = mOcc.capacity + tOcc.capacity + cOcc.capacity;

    const parkingBadge = document.getElementById('nav-badge-parking');
    if (parkingBadge) parkingBadge.textContent = `${totalOccupied}/${totalCap}`;

    const activeHoldsCount = state.violations.filter((v) => v.status === 'active').length;
    const holdsBadge = document.getElementById('nav-badge-holds');
    if (holdsBadge) holdsBadge.textContent = String(activeHoldsCount);

    const brandName = document.getElementById('brand-name');
    const brandSubtitle = document.getElementById('brand-subtitle');
    if (brandName) brandName.textContent = state.config.barangayName;
    if (brandSubtitle) brandSubtitle.textContent = 'Parking Desk';
  }

  function renderOverview() {
    state = engine.ensureRollingCollections(state, new Date());
    const mOcc = engine.getZoneOccupancy(state, 'motorcycle');
    const tOcc = engine.getZoneOccupancy(state, 'tricycle');
    const cOcc = engine.getZoneOccupancy(state, 'car');
    const totalOccupied = mOcc.occupied + tOcc.occupied + cOcc.occupied;
    const totalCap = mOcc.capacity + tOcc.capacity + cOcc.capacity;
    const pct = totalCap > 0 ? Math.round((totalOccupied / totalCap) * 100) : 0;

    const todayBucket = state.dailyCollections[state.dailyCollections.length - 1] || {
      dateKey: engine.getDateKey(new Date()),
      parking: 0,
      fines: 0
    };
    const todayKey = todayBucket.dateKey;

    const exitsToday = state.completedTickets.filter((t) => String(t.settledAt || '').startsWith(todayKey)).length;
    const finesSettledToday = state.violations.filter(
      (v) => v.status === 'settled' && String(v.settledAt || '').startsWith(todayKey)
    ).length;

    const activeHolds = state.violations.filter((v) => v.status === 'active');
    const uniqueHeldPlates = new Set(activeHolds.map((v) => engine.normalizePlate(v.plate))).size;
    const clampedCount = activeHolds.filter((v) => v.clamped).length;

    document.getElementById('kpi-occupancy').textContent = `${totalOccupied} / ${totalCap}`;
    document.getElementById('kpi-occupancy-meta').textContent =
      `${pct}% · M ${mOcc.occupied}/${mOcc.capacity} · T ${tOcc.occupied}/${tOcc.capacity} · C ${cOcc.occupied}/${cOcc.capacity}`;

    document.getElementById('kpi-parking-today').textContent = formatPeso(todayBucket.parking);
    document.getElementById('kpi-parking-meta').textContent =
      `${exitsToday} exit${exitsToday === 1 ? '' : 's'}`;

    document.getElementById('kpi-fines-today').textContent = formatPeso(todayBucket.fines);
    document.getElementById('kpi-fines-meta').textContent =
      `${finesSettledToday} settled`;

    document.getElementById('kpi-active-holds').textContent = String(activeHolds.length);
    document.getElementById('kpi-active-holds-meta').textContent =
      `${uniqueHeldPlates} plate${uniqueHeldPlates === 1 ? '' : 's'} · ${clampedCount} clamped`;

    renderCollectionsVisual();
    renderRecentActivity();
    populateConfigInputs();
  }

  function renderCollectionsVisual() {
    const chartWrap = document.getElementById('collections-chart-wrap');
    const tableWrap = document.getElementById('collections-table-wrap');
    const chartBtn = document.getElementById('chart-view-btn');
    const tableBtn = document.getElementById('table-view-btn');

    const isChart = ui.collectionsMode === 'chart';
    chartWrap.hidden = !isChart;
    tableWrap.hidden = isChart;
    chartBtn.classList.toggle('is-active', isChart);
    chartBtn.setAttribute('aria-pressed', String(isChart));
    tableBtn.classList.toggle('is-active', !isChart);
    tableBtn.setAttribute('aria-pressed', String(!isChart));

    // Render SVG Chart
    const svg = document.getElementById('collections-svg');
    const data = state.dailyCollections;
    const width = 640;
    const height = 230;
    const pad = { top: 20, right: 16, bottom: 38, left: 56 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;

    const rawMax = Math.max(
      100,
      ...data.map((d) => Math.max(Number(d.parking) || 0, Number(d.fines) || 0))
    );
    const maxVal = Math.ceil(rawMax / 200) * 200;

    const gridLines = [0, 0.25, 0.5, 0.75, 1]
      .map((ratio) => {
        const y = pad.top + innerH * (1 - ratio);
        const val = Math.round(maxVal * ratio);
        return `
          <line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="var(--chart-grid-line)" stroke-dasharray="${ratio === 0 ? '0' : '3 3'}" />
          <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" class="chart-axis-text">${val}</text>
        `;
      })
      .join('');

    const groupWidth = innerW / Math.max(1, data.length);
    const barW = Math.min(26, Math.max(14, (groupWidth - 18) / 2));

    const bars = data
      .map((d, idx) => {
        const centerX = pad.left + groupWidth * idx + groupWidth / 2;
        const pVal = Number(d.parking) || 0;
        const fVal = Number(d.fines) || 0;
        const pHeight = (pVal / maxVal) * innerH;
        const fHeight = (fVal / maxVal) * innerH;
        const pY = pad.top + innerH - pHeight;
        const fY = pad.top + innerH - fHeight;

        return `
          <g>
            <rect x="${centerX - barW - 2}" y="${pY}" width="${barW}" height="${Math.max(1, pHeight)}" rx="3" fill="var(--chart-parking-fill)">
              <title>${escapeHtml(d.dateKey)} Parking Fees: ${formatPeso(pVal)}</title>
            </rect>
            <rect x="${centerX + 2}" y="${fY}" width="${barW}" height="${Math.max(1, fHeight)}" rx="3" fill="url(#fines-hatch)" stroke="var(--chart-fines-stroke)" stroke-width="1">
              <title>${escapeHtml(d.dateKey)} Violation Fines: ${formatPeso(fVal)}</title>
            </rect>
            <text x="${centerX}" y="${height - 14}" text-anchor="middle" class="chart-axis-text">${escapeHtml(d.label)}</text>
          </g>
        `;
      })
      .join('');

    svg.innerHTML = `
      <defs>
        <pattern id="fines-hatch" width="6" height="6" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="var(--chart-fines-bg)"></rect>
          <line x1="0" y1="0" x2="0" y2="6" stroke="var(--chart-fines-stroke)" stroke-width="2"></line>
        </pattern>
      </defs>
      ${gridLines}
      ${bars}
    `;

    // Render Table
    const tbody = document.getElementById('collections-table-body');
    tbody.innerHTML = data
      .map((d) => {
        const total = (Number(d.parking) || 0) + (Number(d.fines) || 0);
        return `
          <tr>
            <td class="mono">${escapeHtml(d.dateKey)}</td>
            <td>${escapeHtml(d.label)}</td>
            <td class="num mono">${formatPeso(d.parking)}</td>
            <td class="num mono">${formatPeso(d.fines)}</td>
            <td class="num mono"><strong>${formatPeso(total)}</strong></td>
          </tr>
        `;
      })
      .join('');
  }

  function renderRecentActivity() {
    const list = document.getElementById('recent-activity-list');
    const items = (state.activities || []).slice(0, 5);
    if (items.length === 0) {
      list.innerHTML = '<li class="activity-item"><span class="activity-meta">No activity logged yet.</span></li>';
      return;
    }

    list.innerHTML = items
      .map((item) => {
        const badgeClass =
          item.tone === 'success'
            ? 'badge-success'
            : item.tone === 'danger'
              ? 'badge-danger'
              : item.tone === 'warn'
                ? 'badge-warn'
                : 'badge-info';
        return `
          <li class="activity-item">
            <div>
              <div class="activity-title">${escapeHtml(item.title)}</div>
              <div class="activity-meta">${escapeHtml(item.meta)}</div>
            </div>
            ${item.amount ? `<span class="status-badge ${badgeClass} mono">${escapeHtml(item.amount)}</span>` : ''}
          </li>
        `;
      })
      .join('');
  }

  function populateConfigInputs() {
    for (const type of engine.VEHICLE_TYPES) {
      const z = state.config.zones[type];
      document.getElementById(`cfg-${type}-slots`).value = z.slots;
      document.getElementById(`cfg-${type}-base`).value = z.baseFee;
      document.getElementById(`cfg-${type}-extra`).value = z.extraPerHour;
    }
  }

  function renderParkingView() {
    renderZoneFilterPills();
    renderCheckInSlotOptions();
    renderSlotGrid();
    renderActiveVehiclesTable();
    renderCompletedTicketsTable();
    updateExitPreview();
  }

  function renderZoneFilterPills() {
    const strip = document.getElementById('zone-filter-strip');
    const occByType = {};
    let totalOcc = 0;
    let totalCap = 0;

    for (const type of engine.VEHICLE_TYPES) {
      const occ = engine.getZoneOccupancy(state, type);
      occByType[type] = occ;
      totalOcc += occ.occupied;
      totalCap += occ.capacity;
    }

    const pills = [
      {
        key: 'all',
        label: 'All Zones',
        count: `${totalOcc}/${totalCap}`,
        isFull: totalOcc >= totalCap && totalCap > 0
      },
      ...engine.VEHICLE_TYPES.map((type) => {
        const z = state.config.zones[type];
        const occ = occByType[type];
        return {
          key: type,
          label: z.label,
          count: `${occ.occupied}/${occ.capacity}`,
          isFull: occ.openSlots.length === 0
        };
      })
    ];

    strip.innerHTML = pills
      .map(
        (p) => `
          <button type="button" class="zone-pill ${ui.zoneFilter === p.key ? 'is-active' : ''}" data-zone-filter="${p.key}" aria-pressed="${ui.zoneFilter === p.key}">
            <span>${escapeHtml(p.label)}</span>
            <span class="mono">${escapeHtml(p.count)}</span>
            ${p.isFull ? '<span class="zone-pill-full">FULL</span>' : ''}
          </button>
        `
      )
      .join('');
  }

  function renderCheckInSlotOptions() {
    const typeSelect = document.getElementById('checkin-type');
    const slotSelect = document.getElementById('checkin-slot');
    const tariffLabel = document.getElementById('checkin-tariff-label');
    const submitBtn = document.getElementById('checkin-submit-btn');

    const chosenType = typeSelect.value;
    const zone = state.config.zones[chosenType];
    const occ = engine.getZoneOccupancy(state, chosenType);

    tariffLabel.textContent = `${formatPeso(zone.baseFee)} (1st hr) + ${formatPeso(zone.extraPerHour)}/hr`;

    if (occ.openSlots.length === 0) {
      slotSelect.innerHTML = '<option value="">Zone FULL — No open slots</option>';
      slotSelect.disabled = true;
      submitBtn.disabled = true;
    } else {
      slotSelect.disabled = false;
      submitBtn.disabled = false;
      const optionsHtml = [
        `<option value="">Auto-assign (${escapeHtml(occ.openSlots[0])})</option>`,
        ...occ.openSlots.map((id) => `<option value="${escapeHtml(id)}">${escapeHtml(id)} — Open</option>`)
      ].join('');
      slotSelect.innerHTML = optionsHtml;

      if (ui.selectedSlotId && occ.openSlots.includes(ui.selectedSlotId)) {
        slotSelect.value = ui.selectedSlotId;
      }
    }
  }

  function renderSlotGrid() {
    const container = document.getElementById('slot-grid-container');
    const occupiedMap = new Map();
    for (const v of state.activeVehicles) {
      occupiedMap.set(v.slotId, v);
    }

    const typesToShow = ui.zoneFilter === 'all' ? engine.VEHICLE_TYPES : [ui.zoneFilter];

    container.innerHTML = typesToShow
      .map((type) => {
        const zone = state.config.zones[type];
        const occ = engine.getZoneOccupancy(state, type);
        const slotIds = engine.getZoneSlotIds(zone);

        const tilesHtml = slotIds
          .map((slotId) => {
            const safeSlotId = escapeHtml(slotId);
            const parked = occupiedMap.get(slotId);
            const selected = ui.selectedSlotId === slotId;
            if (parked) {
              return `
                <button type="button" class="slot-tile is-occupied ${selected ? 'is-selected' : ''}" data-slot-id="${safeSlotId}" data-slot-type="${escapeHtml(type)}" data-slot-plate="${escapeHtml(parked.plate)}" aria-label="Slot ${safeSlotId}, occupied by ${escapeHtml(parked.plate)}, entered at ${engine.formatHourLabel(parked.entryHour)}. Click to settle exit.">
                  <span class="slot-tile-id">${safeSlotId}</span>
                  <span class="slot-tile-main">${escapeHtml(parked.plate)}</span>
                </button>
              `;
            }
            return `
              <button type="button" class="slot-tile ${selected ? 'is-selected' : ''}" data-slot-id="${safeSlotId}" data-slot-type="${escapeHtml(type)}" aria-label="Slot ${safeSlotId}, open. Click to select for check-in.">
                <span class="slot-tile-id">${safeSlotId}</span>
                <span class="slot-tile-main">Open</span>
              </button>
            `;
          })
          .join('');

        return `
          <div class="slot-zone-block">
            <div class="slot-zone-heading">
              <span>${escapeHtml(zone.label)} (${occ.occupied}/${occ.capacity} occupied)</span>
              <span class="mono">${formatPeso(zone.baseFee)} + ${formatPeso(zone.extraPerHour)}/hr</span>
            </div>
            <div class="slot-zone-grid">${tilesHtml}</div>
          </div>
        `;
      })
      .join('');
  }

  function renderActiveVehiclesTable() {
    const query = (document.getElementById('active-search').value || '').trim().toLowerCase();
    const tbody = document.getElementById('active-vehicles-tbody');
    const countLabel = document.getElementById('active-count-label');

    const rows = state.activeVehicles.filter((v) => {
      if (ui.zoneFilter !== 'all' && v.vehicleType !== ui.zoneFilter) return false;
      if (!query) return true;
      const queryKey = engine.plateKey(query);
      return (
        v.plate.toLowerCase().includes(query) ||
        (queryKey && engine.plateKey(v.plate).includes(queryKey)) ||
        v.slotId.toLowerCase().includes(query) ||
        (v.note || '').toLowerCase().includes(query)
      );
    });

    countLabel.textContent = `${rows.length} of ${state.activeVehicles.length} parked`;

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No currently parked vehicles match this filter.</td></tr>';
      return;
    }

    tbody.innerHTML = rows
      .map((v) => {
        const zone = state.config.zones[v.vehicleType];
        return `
          <tr>
            <td data-label="Plate">
              <span class="cell-primary mono">${escapeHtml(v.plate)}</span>
              ${v.note ? `<span class="cell-secondary">${escapeHtml(v.note)}</span>` : ''}
            </td>
            <td data-label="Zone / Slot">
              <span class="status-badge badge-info mono">${escapeHtml(v.slotId)}</span>
              <span class="cell-secondary">${escapeHtml(zone ? zone.label : v.vehicleType)}</span>
            </td>
            <td data-label="Entry" class="mono">${engine.formatHourLabel(v.entryHour)}</td>
            <td data-label="Rate Snapshot" class="mono">${formatPeso(v.baseFee)} + ${formatPeso(v.extraPerHour)}/hr</td>
            <td data-label="Action" class="actions-col">
              <button type="button" class="btn btn-outline btn-sm" data-settle-plate="${escapeHtml(v.plate)}">Settle Exit</button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderCompletedTicketsTable() {
    const tbody = document.getElementById('completed-tickets-tbody');
    const items = (state.completedTickets || []).slice(0, 12);

    if (items.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No settled parking exits recorded yet.</td></tr>';
      return;
    }

    tbody.innerHTML = items
      .map(
        (t) => `
          <tr>
            <td data-label="Receipt ID" class="mono">${escapeHtml(t.id)}</td>
            <td data-label="Plate / Slot">
              <span class="cell-primary mono">${escapeHtml(t.plate)}</span>
              <span class="cell-secondary">${escapeHtml(t.slotId)} · ${escapeHtml(t.settledAt)}</span>
            </td>
            <td data-label="Stay" class="mono">${escapeHtml(t.hours)} hr${t.hours === 1 ? '' : 's'} (${engine.formatHourLabel(t.entryHour)}-${engine.formatHourLabel(t.exitHour)}${t.overnight ? ' O/N' : ''})</td>
            <td data-label="Fee" class="num mono"><strong>${formatPeso(t.fee)}</strong></td>
            <td data-label="Action" class="actions-col">
              <button type="button" class="btn btn-outline btn-sm" data-view-ticket-id="${escapeHtml(t.id)}">Receipt</button>
            </td>
          </tr>
        `
      )
      .join('');
  }

  function updateExitPreview() {
    const plateInput = document.getElementById('exit-plate');
    const exitHourInput = document.getElementById('exit-hour');
    const overnightCheck = document.getElementById('exit-overnight');
    const metaEl = document.getElementById('exit-vehicle-meta');
    const hoursEl = document.getElementById('exit-preview-hours');
    const formulaEl = document.getElementById('exit-preview-formula');
    const totalEl = document.getElementById('exit-preview-total');

    const plate = engine.normalizePlate(plateInput.value);
    const vehicle = state.activeVehicles.find((v) => engine.plateKey(v.plate) === engine.plateKey(plate));

    if (!plate) {
      metaEl.className = 'lookup-pill';
      metaEl.textContent = 'Select any occupied slot on the right to prefill exit details.';
      hoursEl.textContent = '--';
      formulaEl.textContent = '--';
      totalEl.textContent = formatPeso(0);
      return;
    }

    if (!vehicle) {
      metaEl.className = 'lookup-pill is-error';
      metaEl.textContent = `Plate ${plate} is not currently parked in the lot.`;
      hoursEl.textContent = '--';
      formulaEl.textContent = '--';
      totalEl.textContent = formatPeso(0);
      return;
    }

    const zone = state.config.zones[vehicle.vehicleType];
    metaEl.className = 'lookup-pill is-verified';
    metaEl.textContent = `${vehicle.plate} · ${zone ? zone.label : vehicle.vehicleType} · Slot ${vehicle.slotId} · Entered ${engine.formatHourLabel(vehicle.entryHour)}`;

    const exitHour = Number(exitHourInput.value);
    const calc = engine.computeParkingStay(
      vehicle.entryHour,
      exitHour,
      overnightCheck.checked,
      vehicle.baseFee,
      vehicle.extraPerHour
    );

    if (!calc) {
      hoursEl.textContent = 'Enter exit hour 1-24';
      formulaEl.textContent = '--';
      totalEl.textContent = formatPeso(0);
      return;
    }

    if (calc.invalidOrder) {
      hoursEl.textContent = 'Check Overnight stay';
      formulaEl.textContent = `Exit ${engine.formatHourLabel(exitHour)} < Entry ${engine.formatHourLabel(vehicle.entryHour)}`;
      totalEl.textContent = '--';
      return;
    }

    const extraHours = Math.max(0, calc.stay - 1);
    hoursEl.textContent = `${calc.stay} hr${calc.stay === 1 ? '' : 's'}${overnightCheck.checked ? ' (Overnight)' : ''}`;
    formulaEl.textContent =
      extraHours > 0
        ? `${formatPeso(vehicle.baseFee)} + (${extraHours} x ${formatPeso(vehicle.extraPerHour)})`
        : `${formatPeso(vehicle.baseFee)} (1st hr base)`;
    totalEl.textContent = formatPeso(calc.fee);
  }

  function populateViolationPresets() {
    const select = document.getElementById('vio-preset');
    select.innerHTML = engine.VIOLATION_PRESETS.map(
      (p) => `<option value="${p.id}">${escapeHtml(p.label)} — ${formatPeso(p.defaultFine)}</option>`
    ).join('');
    applySelectedViolationPreset();
  }

  function applySelectedViolationPreset() {
    const presetId = document.getElementById('vio-preset').value;
    const preset = engine.VIOLATION_PRESETS.find((p) => p.id === presetId) || engine.VIOLATION_PRESETS[0];
    if (!preset) return;
    document.getElementById('vio-offense').value = preset.label;
    document.getElementById('vio-fine').value = preset.defaultFine;
    document.getElementById('vio-clamped').checked = preset.defaultClamped;
  }

  function renderViolationsView() {
    const activeBtn = document.getElementById('vio-filter-active');
    const historyBtn = document.getElementById('vio-filter-history');
    const query = (document.getElementById('vio-search').value || '').trim().toLowerCase();
    const tbody = document.getElementById('violations-tbody');
    const countLabel = document.getElementById('violations-count-label');

    const isActiveTab = ui.violationFilter === 'active';
    activeBtn.classList.toggle('is-active', isActiveTab);
    activeBtn.setAttribute('aria-pressed', String(isActiveTab));
    historyBtn.classList.toggle('is-active', !isActiveTab);
    historyBtn.setAttribute('aria-pressed', String(!isActiveTab));

    const filtered = state.violations.filter((v) => {
      const statusMatch = isActiveTab ? v.status === 'active' : v.status !== 'active';
      if (!statusMatch) return false;
      if (!query) return true;
      const queryKey = engine.plateKey(query);
      return (
        v.plate.toLowerCase().includes(query) ||
        (queryKey && engine.plateKey(v.plate).includes(queryKey)) ||
        v.id.toLowerCase().includes(query) ||
        v.location.toLowerCase().includes(query) ||
        v.offense.toLowerCase().includes(query)
      );
    });

    const totalActive = state.violations.filter((v) => v.status === 'active').length;
    countLabel.textContent = `${filtered.length} shown · ${totalActive} active hold${totalActive === 1 ? '' : 's'}`;

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-cell">${
        isActiveTab ? 'No active street violations or gate holds.' : 'No settled or waived citations match this filter.'
      }</td></tr>`;
      return;
    }

    const isAdmin = state.role === 'Admin';

    tbody.innerHTML = filtered
      .map((v) => {
        const zone = state.config.zones[v.vehicleType];
        let statusBadge = '';
        if (v.status === 'active') {
          statusBadge = v.clamped
            ? '<span class="status-badge badge-danger">Clamped</span>'
            : '<span class="status-badge badge-warn">Unpaid</span>';
        } else if (v.status === 'settled') {
          statusBadge = '<span class="status-badge badge-success">Paid</span>';
        } else {
          statusBadge = '<span class="status-badge badge-info">Waived</span>';
        }

        const extraDetail =
          v.status === 'waived' && v.waiveReason
            ? `<span class="cell-secondary">Waived: ${escapeHtml(v.waiveReason)}</span>`
            : v.note
              ? `<span class="cell-secondary">${escapeHtml(v.note)}</span>`
              : '';

        let actionButtons = '';
        if (v.status === 'active') {
          actionButtons = `
            <div class="table-actions">
              <button type="button" class="btn btn-primary btn-sm" data-pay-violation-id="${escapeHtml(v.id)}">Pay &amp; Release</button>
              ${
                isAdmin
                  ? `<button type="button" class="btn btn-outline btn-sm" data-waive-violation-id="${escapeHtml(v.id)}">Waive</button>`
                  : ''
              }
            </div>
          `;
        } else if (v.status === 'settled') {
          actionButtons = `
            <button type="button" class="btn btn-outline btn-sm" data-view-violation-receipt="${escapeHtml(v.id)}">Receipt</button>
          `;
        } else {
          actionButtons = '<span class="cell-secondary">Audit Closed</span>';
        }

        return `
          <tr>
            <td data-label="Plate / ID">
              <span class="cell-primary mono">${escapeHtml(v.plate)}</span>
              <span class="cell-secondary mono">${escapeHtml(v.id)} · ${escapeHtml(zone ? zone.shortLabel : v.vehicleType)}</span>
            </td>
            <td data-label="Street &amp; Offense">
              <span class="cell-primary">${escapeHtml(v.location)}</span>
              <span class="cell-secondary">${escapeHtml(v.offense)}</span>
              ${extraDetail}
            </td>
            <td data-label="Status">
              ${statusBadge}
              <span class="cell-secondary">${escapeHtml(v.status === 'active' ? v.reportedAt : v.settledAt)}</span>
            </td>
            <td data-label="Fine" class="num mono"><strong>${formatPeso(v.fine)}</strong></td>
            <td data-label="Actions" class="actions-col">${actionButtons}</td>
          </tr>
        `;
      })
      .join('');
  }

  function openReceiptModal(title, rows, totalLabel, totalAmount, footerNote) {
    document.getElementById('receipt-modal-title').textContent = title;
    document.getElementById('receipt-copy-status').textContent = '';

    const rowsHtml = rows
      .map(
        ([label, value]) => `
          <div class="receipt-row">
            <span>${escapeHtml(label)}</span>
            <strong class="mono">${escapeHtml(value)}</strong>
          </div>
        `
      )
      .join('');

    document.getElementById('receipt-print-area').innerHTML = `
      <div class="receipt-header">
        <h3>${escapeHtml(state.config.barangayName)}</h3>
        <p>${escapeHtml(state.config.districtLabel)}</p>
        <p><strong>${escapeHtml(title)}</strong></p>
      </div>
      ${rowsHtml}
      <hr class="receipt-divider">
      <div class="receipt-total-row">
        <span>${escapeHtml(totalLabel)}</span>
        <span class="mono">${escapeHtml(formatPeso(totalAmount))}</span>
      </div>
      <p class="field-hint">${escapeHtml(footerNote)}</p>
    `;

    const textLines = [
      state.config.barangayName.toUpperCase(),
      title,
      '--------------------------------',
      ...rows.map(([l, v]) => `${l}: ${v}`),
      '--------------------------------',
      `${totalLabel}: ${formatPeso(totalAmount)}`,
      footerNote
    ];
    ui.currentReceiptText = textLines.join('\n');

    const backdrop = document.getElementById('receipt-modal-backdrop');
    backdrop.hidden = false;
    document.getElementById('receipt-print-btn').focus();
  }

  function openParkingReceipt(ticket) {
    const zone = state.config.zones[ticket.vehicleType];
    openReceiptModal(
      'Official Parking Fee Receipt',
      [
        ['Receipt No.', ticket.id],
        ['Plate Number', ticket.plate],
        ['Vehicle Class', zone ? zone.label : ticket.vehicleType],
        ['Assigned Slot', ticket.slotId],
        ['Entry / Exit', `${engine.formatHourLabel(ticket.entryHour)} to ${engine.formatHourLabel(ticket.exitHour)}${ticket.overnight ? ' (Overnight)' : ''}`],
        ['Duration', `${ticket.hours} hour${ticket.hours === 1 ? '' : 's'}`],
        ['Applied Tariff', `${formatPeso(ticket.baseFee)} + ${formatPeso(ticket.extraPerHour)}/hr`],
        ['Settled At', ticket.settledAt]
      ],
      'Total Paid',
      ticket.fee,
      'Issued by Barangay Parking Gate Desk. Please keep this slip for exit verification.'
    );
  }

  function openViolationReceipt(violation) {
    const zone = state.config.zones[violation.vehicleType];
    openReceiptModal(
      'Official Violation & Clamp Release Receipt',
      [
        ['Citation No.', violation.id],
        ['Plate Number', violation.plate],
        ['Vehicle Class', zone ? zone.label : violation.vehicleType],
        ['Location', violation.location],
        ['Offense', violation.offense],
        ['Clamp Release', violation.wasClamped ? 'Wheel Clamp Released' : 'No Clamp Applied'],
        ['Reported At', violation.reportedAt],
        ['Settled At', violation.settledAt]
      ],
      'Fine Paid',
      violation.fine,
      'Gate blacklist hold updated. Park inside the designated barangay lot to avoid future clamping.'
    );
  }

  function openWaiveModal(violationId) {
    const item = state.violations.find((v) => v.id === violationId && v.status === 'active');
    if (!item) return;
    ui.waiveTargetId = item.id;
    document.getElementById('waive-target-summary').textContent =
      `Waive active hold ${item.id} for plate ${item.plate} (${item.location} — ${formatPeso(item.fine)})?`;
    document.getElementById('waive-reason').value = '';
    const errEl = document.getElementById('waive-error');
    errEl.hidden = true;
    errEl.textContent = '';

    document.getElementById('waive-modal-backdrop').hidden = false;
    document.getElementById('waive-reason').focus();
  }

  function openConfirmModal(title, body, onConfirm) {
    document.getElementById('confirm-modal-title').textContent = title;
    document.getElementById('confirm-modal-body').textContent = body;
    ui.pendingConfirmAction = onConfirm;
    document.getElementById('confirm-modal-backdrop').hidden = false;
    document.getElementById('confirm-ok-btn').focus();
  }

  function closeAllModals() {
    document.getElementById('receipt-modal-backdrop').hidden = true;
    document.getElementById('waive-modal-backdrop').hidden = true;
    document.getElementById('confirm-modal-backdrop').hidden = true;
    ui.waiveTargetId = '';
    ui.pendingConfirmAction = null;
  }

  function renderAll() {
    applyTheme();
    renderRoleState();
    renderSidebarBadges();
    renderOverview();
    renderParkingView();
    renderViolationsView();
  }

  function bindEvents() {
    // Sidebar navigation
    document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.getElementById('mobile-menu-btn').addEventListener('click', openMobileDrawer);
    document.getElementById('sidebar-close-btn').addEventListener('click', closeMobileDrawer);
    document.getElementById('drawer-backdrop').addEventListener('click', closeMobileDrawer);

    // Quick CTA
    document.getElementById('quick-checkin-btn').addEventListener('click', () => {
      switchView('parking');
      switchGateTab('checkin');
      document.getElementById('checkin-plate').focus();
    });

    // Theme toggle
    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveState();
      applyTheme();
      announce(`Switched to ${state.theme} mode`);
    });

    // Staff role switcher
    document.getElementById('role-select').addEventListener('change', (e) => {
      const val = e.target.value;
      if (val === 'Admin' || val === 'Gate Attendant') {
        state.role = val;
        saveState();
        renderAll();
        announce(`Active role switched to ${val}`);
      }
    });

    // Reset Demo Data (Admin only, inline confirmation)
    document.getElementById('reset-demo-btn').addEventListener('click', () => {
      if (state.role !== 'Admin') return;
      openConfirmModal(
        'Reset Demo Data?',
        'This replaces all current parked vehicles, receipts, violations, and custom rates with fresh sample barangay records.',
        () => {
          const currentTheme = state.theme;
          state = engine.createSeedState(new Date());
          state.theme = currentTheme;
          ui.selectedSlotId = '';
          saveState();
          renderAll();
          announce('Demo data has been reset.');
        }
      );
    });

    // Collections Chart / Table toggle
    document.getElementById('chart-view-btn').addEventListener('click', () => {
      ui.collectionsMode = 'chart';
      renderCollectionsVisual();
    });
    document.getElementById('table-view-btn').addEventListener('click', () => {
      ui.collectionsMode = 'table';
      renderCollectionsVisual();
    });

    // CSV exports
    document.getElementById('export-summary-csv-btn').addEventListener('click', () => {
      const key = engine.getDateKey(new Date());
      triggerDownload(`barangay-7day-summary-${key}.csv`, engine.serializeSummaryCsv(state), 'text/csv;charset=utf-8;');
      announce('Downloaded 7-day summary CSV.');
    });
    document.getElementById('export-parking-csv-btn').addEventListener('click', () => {
      const key = engine.getDateKey(new Date());
      triggerDownload(`barangay-parking-log-${key}.csv`, engine.serializeParkingLogCsv(state), 'text/csv;charset=utf-8;');
      announce('Downloaded parking log CSV.');
    });
    document.getElementById('export-violations-csv-btn').addEventListener('click', () => {
      const key = engine.getDateKey(new Date());
      triggerDownload(`barangay-violations-${key}.csv`, engine.serializeViolationsCsv(state), 'text/csv;charset=utf-8;');
      announce('Downloaded violations log CSV.');
    });

    // Admin Lot & Tariff settings save
    document.getElementById('config-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (state.role !== 'Admin') return;
      showErrorSummary('config-error-summary', []);
      showInlineFeedback('config-feedback', '', false);

      const updates = {};
      for (const type of engine.VEHICLE_TYPES) {
        updates[type] = {
          slots: document.getElementById(`cfg-${type}-slots`).value,
          baseFee: document.getElementById(`cfg-${type}-base`).value,
          extraPerHour: document.getElementById(`cfg-${type}-extra`).value
        };
      }

      const res = engine.updateZoneConfig(state, updates);
      if (!res.ok) {
        showErrorSummary('config-error-summary', res.errors);
        return;
      }

      state = res.state;
      saveState();
      renderAll();
      showInlineFeedback('config-feedback', 'Lot capacities and vehicle tariff schedule saved.', false);
      announce('Lot capacities and tariffs updated.');
    });

    // Admin JSON Backup Export & Restore
    document.getElementById('backup-export-btn').addEventListener('click', () => {
      if (state.role !== 'Admin') return;
      const key = engine.getDateKey(new Date());
      triggerDownload(`barangay-parking-backup-${key}.json`, JSON.stringify(state, null, 2), 'application/json');
      showInlineFeedback('backup-feedback', `Exported JSON backup for ${key}.`, false);
      announce('Exported JSON backup.');
    });

    const backupFileInput = document.getElementById('backup-file-input');
    document.getElementById('backup-restore-btn').addEventListener('click', () => {
      if (state.role !== 'Admin') return;
      backupFileInput.value = '';
      backupFileInput.click();
    });

    backupFileInput.addEventListener('change', () => {
      const file = backupFileInput.files && backupFileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const validated = engine.validateImportedState(text, new Date());
        if (!validated.ok) {
          showInlineFeedback('backup-feedback', `Restore rejected: ${validated.message}`, true);
          return;
        }
        openConfirmModal(
          'Restore JSON Backup?',
          `Replace all current lot data with "${file.name}"? (${validated.state.activeVehicles.length} active vehicles, ${validated.state.completedTickets.length} receipts, ${validated.state.violations.length} violations)`,
          () => {
            state = validated.state;
            ui.selectedSlotId = '';
            saveState();
            renderAll();
            showInlineFeedback('backup-feedback', `Successfully restored backup from ${file.name}.`, false);
            announce('JSON backup restored.');
          }
        );
      };
      reader.onerror = () => {
        showInlineFeedback('backup-feedback', 'Could not read the selected backup file.', true);
      };
      reader.readAsText(file);
    });

    // Gate tabs & parking list tabs
    document.getElementById('tab-checkin').addEventListener('click', () => switchGateTab('checkin'));
    document.getElementById('tab-exit').addEventListener('click', () => switchGateTab('exit'));
    document.getElementById('list-tab-active').addEventListener('click', () => switchParkingListTab('active'));
    document.getElementById('list-tab-receipts').addEventListener('click', () => switchParkingListTab('receipts'));

    // Zone filter pills
    document.getElementById('zone-filter-strip').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-zone-filter]');
      if (!btn) return;
      ui.zoneFilter = btn.dataset.zoneFilter;
      renderParkingView();
    });

    // Check-in vehicle type change updates slot dropdown + tariff preview
    document.getElementById('checkin-type').addEventListener('change', () => {
      ui.selectedSlotId = '';
      renderCheckInSlotOptions();
      renderSlotGrid();
    });

    document.getElementById('checkin-slot').addEventListener('change', (e) => {
      ui.selectedSlotId = e.target.value;
      renderSlotGrid();
    });

    document.getElementById('checkin-plate').addEventListener('input', () => {
      document.getElementById('checkin-hold-alert').hidden = true;
    });

    // Open Violation & Settle jump button from gate hold block
    document.getElementById('checkin-open-hold-btn').addEventListener('click', () => {
      if (!ui.blockedPlateForJump) return;
      ui.violationFilter = 'active';
      document.getElementById('vio-search').value = ui.blockedPlateForJump;
      switchView('violations');
      document.getElementById('vio-search').focus();
    });

    // Check-In Form Submit
    document.getElementById('checkin-form').addEventListener('submit', (e) => {
      e.preventDefault();
      showErrorSummary('checkin-error-summary', []);
      showInlineFeedback('checkin-feedback', '', false);
      const holdAlert = document.getElementById('checkin-hold-alert');
      holdAlert.hidden = true;

      const res = engine.checkInVehicle(
        state,
        {
          plate: document.getElementById('checkin-plate').value,
          vehicleType: document.getElementById('checkin-type').value,
          slotId: document.getElementById('checkin-slot').value,
          entryHour: Number(document.getElementById('checkin-entry-hour').value),
          note: document.getElementById('checkin-note').value
        },
        new Date()
      );

      if (!res.ok) {
        if (res.code === 'ACTIVE_HOLD' && res.hold) {
          const totalFine = (res.holds || [res.hold]).reduce((s, h) => s + Number(h.fine || 0), 0);
          ui.blockedPlateForJump = res.hold.plate;
          document.getElementById('checkin-hold-title').textContent =
            `${res.hold.plate} — ${res.hold.clamped ? 'WHEEL CLAMPED HOLD' : 'UNPAID CITATION HOLD'}`;
          document.getElementById('checkin-hold-details').textContent =
            `${res.hold.offense} at ${res.hold.location}. Unpaid total: ${formatPeso(totalFine)} across ${(res.holds || [res.hold]).length} active citation(s).`;
          holdAlert.hidden = false;
          holdAlert.focus();
          announce(`Gate entry blocked for ${res.hold.plate} due to unpaid street violation.`);
          return;
        }

        const fieldMap = {
          INVALID_PLATE: 'checkin-plate',
          ALREADY_PARKED: 'checkin-plate',
          INVALID_VEHICLE_TYPE: 'checkin-type',
          INVALID_ENTRY_HOUR: 'checkin-entry-hour',
          SLOT_OCCUPIED: 'checkin-slot',
          INVALID_SLOT: 'checkin-slot',
          ZONE_FULL: 'checkin-type'
        };
        showErrorSummary('checkin-error-summary', [{ fieldId: fieldMap[res.code], message: res.message }]);
        return;
      }

      state = res.state;
      ui.selectedSlotId = '';
      saveState();
      document.getElementById('checkin-plate').value = '';
      document.getElementById('checkin-note').value = '';
      document.getElementById('checkin-entry-hour').value = getCurrentHour();
      renderAll();
      showInlineFeedback(
        'checkin-feedback',
        `Admitted ${res.vehicle.plate} to slot ${res.vehicle.slotId} (rate locked at ${formatPeso(res.vehicle.baseFee)} + ${formatPeso(res.vehicle.extraPerHour)}/hr).`,
        false
      );
      announce(`Checked in ${res.vehicle.plate} at slot ${res.vehicle.slotId}.`);
    });

    // Exit & Pay live preview listeners
    document.getElementById('exit-plate').addEventListener('input', updateExitPreview);
    document.getElementById('exit-hour').addEventListener('input', updateExitPreview);
    document.getElementById('exit-overnight').addEventListener('change', updateExitPreview);

    // Exit & Pay Form Submit
    document.getElementById('exit-form').addEventListener('submit', (e) => {
      e.preventDefault();
      showErrorSummary('exit-error-summary', []);
      showInlineFeedback('exit-feedback', '', false);

      const res = engine.settleVehicleExit(
        state,
        {
          plate: document.getElementById('exit-plate').value,
          exitHour: Number(document.getElementById('exit-hour').value),
          overnight: document.getElementById('exit-overnight').checked
        },
        new Date()
      );

      if (!res.ok) {
        const fieldMap = {
          INVALID_PLATE: 'exit-plate',
          NOT_FOUND: 'exit-plate',
          INVALID_EXIT_HOUR: 'exit-hour',
          INVALID_ORDER: 'exit-overnight'
        };
        showErrorSummary('exit-error-summary', [{ fieldId: fieldMap[res.code], message: res.message }]);
        return;
      }

      state = res.state;
      ui.selectedSlotId = '';
      saveState();
      document.getElementById('exit-plate').value = '';
      document.getElementById('exit-overnight').checked = false;
      document.getElementById('exit-hour').value = getCurrentHour();
      renderAll();
      showInlineFeedback(
        'exit-feedback',
        `Settled ${res.ticket.plate} (${res.ticket.slotId}): ${formatPeso(res.ticket.fee)} collected.`,
        false
      );
      openParkingReceipt(res.ticket);
      announce(`Settled parking exit for ${res.ticket.plate}, fee ${formatPeso(res.ticket.fee)}.`);
    });

    // Interactive Slot Grid clicks
    document.getElementById('slot-grid-container').addEventListener('click', (e) => {
      const tile = e.target.closest('button.slot-tile');
      if (!tile) return;
      const slotId = tile.dataset.slotId;
      const slotType = tile.dataset.slotType;
      const slotPlate = tile.dataset.slotPlate;

      ui.selectedSlotId = slotId;

      if (slotPlate) {
        // Occupied -> Exit & Pay
        switchGateTab('exit');
        document.getElementById('exit-plate').value = slotPlate;
        document.getElementById('exit-hour').value = getCurrentHour();
        document.getElementById('exit-overnight').checked = false;
        showErrorSummary('exit-error-summary', []);
        renderSlotGrid();
        updateExitPreview();
        document.getElementById('exit-hour').focus();
      } else {
        // Open -> Check In
        switchGateTab('checkin');
        document.getElementById('checkin-type').value = slotType;
        renderCheckInSlotOptions();
        document.getElementById('checkin-slot').value = slotId;
        renderSlotGrid();
        document.getElementById('checkin-plate').focus();
      }
    });

    // Active Vehicles search & Settle button
    document.getElementById('active-search').addEventListener('input', renderActiveVehiclesTable);
    document.getElementById('active-vehicles-tbody').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-settle-plate]');
      if (!btn) return;
      const plate = btn.dataset.settlePlate;
      const vehicle = state.activeVehicles.find((v) => v.plate === plate);
      if (vehicle) ui.selectedSlotId = vehicle.slotId;
      switchGateTab('exit');
      document.getElementById('exit-plate').value = plate;
      document.getElementById('exit-hour').value = getCurrentHour();
      document.getElementById('exit-overnight').checked = false;
      renderSlotGrid();
      updateExitPreview();
      document.getElementById('exit-hour').focus();
    });

    // Completed Parking Tickets receipt viewer
    document.getElementById('completed-tickets-tbody').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-view-ticket-id]');
      if (!btn) return;
      const ticket = state.completedTickets.find((t) => t.id === btn.dataset.viewTicketId);
      if (ticket) openParkingReceipt(ticket);
    });

    // Violations form & preset
    document.getElementById('vio-preset').addEventListener('change', applySelectedViolationPreset);
    document.getElementById('violation-form').addEventListener('submit', (e) => {
      e.preventDefault();
      showErrorSummary('violation-error-summary', []);
      showInlineFeedback('violation-feedback', '', false);

      const res = engine.recordViolation(
        state,
        {
          plate: document.getElementById('vio-plate').value,
          vehicleType: document.getElementById('vio-type').value,
          location: document.getElementById('vio-location').value,
          offense: document.getElementById('vio-offense').value,
          clamped: document.getElementById('vio-clamped').checked,
          fine: Number(document.getElementById('vio-fine').value),
          note: document.getElementById('vio-note').value
        },
        new Date()
      );

      if (!res.ok) {
        const fieldMap = {
          INVALID_PLATE: 'vio-plate',
          INVALID_VEHICLE_TYPE: 'vio-type',
          INVALID_LOCATION: 'vio-location',
          INVALID_OFFENSE: 'vio-offense',
          INVALID_FINE: 'vio-fine'
        };
        showErrorSummary('violation-error-summary', [{ fieldId: fieldMap[res.code], message: res.message }]);
        return;
      }

      state = res.state;
      ui.violationFilter = 'active';
      saveState();
      document.getElementById('vio-plate').value = '';
      document.getElementById('vio-location').value = '';
      document.getElementById('vio-note').value = '';
      applySelectedViolationPreset();
      renderAll();
      showInlineFeedback(
        'violation-feedback',
        `Recorded ${res.violation.id} for ${res.violation.plate}. Gate hold is now active.`,
        false
      );
      announce(`Violation recorded for ${res.violation.plate}. Gate hold activated.`);
    });

    document.getElementById('storage-recovery-dismiss-btn').addEventListener('click', () => {
      ui.storageCorruptMessage = '';
      document.getElementById('storage-recovery-banner').hidden = true;
    });

    // Violations filters & table actions
    document.getElementById('vio-filter-active').addEventListener('click', () => {
      ui.violationFilter = 'active';
      renderViolationsView();
    });
    document.getElementById('vio-filter-history').addEventListener('click', () => {
      ui.violationFilter = 'history';
      renderViolationsView();
    });
    document.getElementById('vio-search').addEventListener('input', renderViolationsView);

    document.getElementById('violations-tbody').addEventListener('click', (e) => {
      const payBtn = e.target.closest('button[data-pay-violation-id]');
      if (payBtn) {
        const res = engine.settleViolation(state, payBtn.dataset.payViolationId, new Date());
        if (res.ok) {
          state = res.state;
          clearGateHoldAlert();
          saveState();
          renderAll();
          openViolationReceipt(res.violation);
          announce(`Settled violation ${res.violation.id} for ${res.violation.plate}.`);
        }
        return;
      }

      const waiveBtn = e.target.closest('button[data-waive-violation-id]');
      if (waiveBtn && state.role === 'Admin') {
        openWaiveModal(waiveBtn.dataset.waiveViolationId);
        return;
      }

      const receiptBtn = e.target.closest('button[data-view-violation-receipt]');
      if (receiptBtn) {
        const item = state.violations.find((v) => v.id === receiptBtn.dataset.viewViolationReceipt);
        if (item) openViolationReceipt(item);
      }
    });

    // Receipt Modal controls
    document.getElementById('receipt-close-btn').addEventListener('click', closeAllModals);
    document.getElementById('receipt-done-btn').addEventListener('click', closeAllModals);
    document.getElementById('receipt-print-btn').addEventListener('click', () => window.print());
    document.getElementById('receipt-copy-btn').addEventListener('click', async () => {
      const statusEl = document.getElementById('receipt-copy-status');
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(ui.currentReceiptText);
        } else {
          const ta = document.createElement('textarea');
          ta.value = ui.currentReceiptText;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        statusEl.textContent = 'Receipt text copied to clipboard.';
      } catch {
        statusEl.textContent = 'Unable to access clipboard. Use Print Receipt instead.';
      }
    });

    // Waive Hold Modal controls
    document.getElementById('waive-close-btn').addEventListener('click', closeAllModals);
    document.getElementById('waive-cancel-btn').addEventListener('click', closeAllModals);
    document.getElementById('waive-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (state.role !== 'Admin' || !ui.waiveTargetId) return;
      const reason = document.getElementById('waive-reason').value;
      const res = engine.waiveViolation(state, ui.waiveTargetId, reason, new Date());
      if (!res.ok) {
        const errEl = document.getElementById('waive-error');
        errEl.textContent = res.message;
        errEl.hidden = false;
        document.getElementById('waive-reason').focus();
        return;
      }
      state = res.state;
      clearGateHoldAlert();
      saveState();
      closeAllModals();
      renderAll();
      announce(`Waived violation hold ${res.violation.id} for ${res.violation.plate}.`);
    });

    // Confirm Modal controls
    document.getElementById('confirm-close-btn').addEventListener('click', closeAllModals);
    document.getElementById('confirm-cancel-btn').addEventListener('click', closeAllModals);
    document.getElementById('confirm-ok-btn').addEventListener('click', () => {
      const fn = ui.pendingConfirmAction;
      closeAllModals();
      if (typeof fn === 'function') fn();
    });

    // Click outside modal & Escape key
    ['receipt-modal-backdrop', 'waive-modal-backdrop', 'confirm-modal-backdrop'].forEach((id) => {
      document.getElementById(id).addEventListener('click', (e) => {
        if (e.target.id === id) closeAllModals();
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeAllModals();
        closeMobileDrawer();
      }
    });
  }

  function init() {
    document.getElementById('checkin-entry-hour').value = getCurrentHour();
    document.getElementById('exit-hour').value = getCurrentHour();
    populateViolationPresets();
    bindEvents();
    if (ui.storageCorruptMessage) {
      document.getElementById('storage-recovery-message').textContent = ui.storageCorruptMessage;
      document.getElementById('storage-recovery-banner').hidden = false;
    }
    switchView(state.activeView || 'overview', { persist: false });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

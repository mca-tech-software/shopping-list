/* Shopping List PWA - v7 */
const STORAGE_KEY = 'shopping_list_pwa_v1';
const APP_VERSION = '7';
const DEFAULT_STORES = ["Trader Joe's", "Walmart", "Fred Meyer", "Costco"];

let state = {
  version: APP_VERSION,
  darkMode: false,
  bgTheme: 'classic', // classic, dark, christmas, autumn, spring, ocean
  stores: [...DEFAULT_STORES],
  inventory: [],
  dinners: [], // { id, name, mealType, notes, ingredients: [{ itemId, amount }] }
  calendar: {}, // { 'YYYY-MM-DD': { dinnerId, cooked, note } }
  manualShopping: [],
  checkedAutoIds: {}
};

let currentCalendarDate = new Date();
let calendarExpanded = false; // Defaults to Current Week view!
let activeStoreFilter = 'ALL';
let availableRemoteVersion = null;

document.addEventListener('DOMContentLoaded', () => {
  loadState();
  registerServiceWorker();
  bindEvents();
  applyThemeAndBackground();
  populateStoreSelects();
  renderAll();
  setTimeout(() => checkGitHubForUpdate(false), 600);
});

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state = {
        ...state,
        ...parsed,
        stores: parsed.stores && parsed.stores.length ? parsed.stores : [...DEFAULT_STORES],
        bgTheme: parsed.bgTheme || (parsed.darkMode ? 'dark' : 'classic')
      };
    }
  } catch (e) {
    // Keep clean empty default state (no auto-populated ingredients)
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getStockStatus(item) {
  if (item.qty <= item.critThreshold) return 'CRITICAL';
  if (item.qty <= item.warnThreshold) return 'WARNING';
  return 'GOOD';
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

// ==========================================
// THEMES & SEASONAL BACKGROUNDS
// ==========================================
function applyThemeAndBackground() {
  const theme = state.bgTheme || 'classic';
  document.body.classList.remove('dark-mode', 'theme-christmas', 'theme-autumn', 'theme-spring', 'theme-ocean');

  if (theme === 'dark' || state.darkMode) {
    document.body.classList.add('dark-mode');
  } else if (theme !== 'classic') {
    document.body.classList.add('theme-' + theme);
  }

  const toggleBtn = document.getElementById('themeToggleBtn');
  if (toggleBtn) toggleBtn.textContent = document.body.classList.contains('dark-mode') ? '☀️' : '🌙';

  const bgSelect = document.getElementById('bgThemeSelect');
  if (bgSelect) bgSelect.value = theme;

  renderSeasonalParticles(theme);
}

function renderSeasonalParticles(theme) {
  const layer = document.getElementById('seasonalLayer');
  if (!layer) return;
  layer.innerHTML = '';

  let glyphs = [];
  if (theme === 'christmas') glyphs = ['❄️', '❅', '❆'];
  else if (theme === 'autumn') glyphs = ['🍂', '🍁', '🍃'];
  else return;

  for (let i = 0; i < 16; i++) {
    const span = document.createElement('span');
    span.className = 'fall-particle';
    span.textContent = glyphs[i % glyphs.length];
    span.style.left = (Math.random() * 98) + 'vw';
    span.style.fontSize = (14 + Math.random() * 14) + 'px';
    span.style.animationDuration = (9 + Math.random() * 11) + 's';
    span.style.animationDelay = (-Math.random() * 12) + 's';
    layer.appendChild(span);
  }
}

// ==========================================
// EVENT BINDINGS
// ==========================================
function bindEvents() {
  // Navigation tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
      renderAll();
    });
  });

  // Header Buttons
  document.getElementById('checkUpdateBtn').addEventListener('click', () => checkGitHubForUpdate(true));
  document.getElementById('settingsCheckUpdateBtn').addEventListener('click', () => checkGitHubForUpdate(true));
  document.getElementById('applyUpdateBtn').addEventListener('click', applyInAppUpdate);
  document.getElementById('dismissUpdateBtn').addEventListener('click', () => {
    document.getElementById('updateBanner').classList.add('hidden');
  });

  document.getElementById('themeToggleBtn').addEventListener('click', () => {
    state.darkMode = !state.darkMode;
    if (state.darkMode) state.bgTheme = 'dark';
    else if (state.bgTheme === 'dark') state.bgTheme = 'classic';
    saveState();
    applyThemeAndBackground();
  });

  document.getElementById('bgThemeSelect').addEventListener('change', e => {
    state.bgTheme = e.target.value;
    state.darkMode = (state.bgTheme === 'dark');
    saveState();
    applyThemeAndBackground();
    showToast('Background theme updated!');
  });

  document.getElementById('settingsBtn').addEventListener('click', () => {
    renderStoreChips();
    openModal('settingsModal');
  });

  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });

  // Inventory
  document.getElementById('invSearchInput').addEventListener('input', renderInventory);
  document.getElementById('invCategoryFilter').addEventListener('change', renderInventory);
  document.getElementById('invStoreFilter').addEventListener('change', renderInventory);
  document.getElementById('invStatusFilter').addEventListener('change', renderInventory);
  document.getElementById('addInventoryBtn').addEventListener('click', () => openInventoryModal());
  document.getElementById('inventoryForm').addEventListener('submit', handleSaveInventory);

  // Dinners / Meals
  document.getElementById('dinnerSearchInput').addEventListener('input', renderDinners);
  document.getElementById('mealTypeFilter').addEventListener('change', renderDinners);
  document.getElementById('addDinnerBtn').addEventListener('click', () => openDinnerModal());
  document.getElementById('addIngredientRowBtn').addEventListener('click', () => appendIngredientRow());
  document.getElementById('dinnerForm').addEventListener('submit', handleSaveDinner);

  // Collapsible Calendar
  document.getElementById('toggleCalendarViewBtn').addEventListener('click', () => {
    calendarExpanded = !calendarExpanded;
    document.getElementById('toggleCalendarViewBtn').textContent = calendarExpanded ? 'Collapse to This Week' : 'Show Full Month';
    renderCalendar();
  });
  document.getElementById('prevCalBtn').addEventListener('click', () => {
    if (calendarExpanded) currentCalendarDate.setMonth(currentCalendarDate.getMonth() - 1);
    else currentCalendarDate.setDate(currentCalendarDate.getDate() - 7);
    renderCalendar();
  });
  document.getElementById('nextCalBtn').addEventListener('click', () => {
    if (calendarExpanded) currentCalendarDate.setMonth(currentCalendarDate.getMonth() + 1);
    else currentCalendarDate.setDate(currentCalendarDate.getDate() + 7);
    renderCalendar();
  });

  // Day Modal
  document.getElementById('dayDinnerSelect').addEventListener('change', updateDayPreview);
  document.getElementById('saveDayPlanBtn').addEventListener('click', handleSaveDayPlan);
  document.getElementById('makeDinnerDeductBtn').addEventListener('click', handleMakeDinnerDeduct);
  document.getElementById('refundDinnerBtn').addEventListener('click', handleRefundDay);
  document.getElementById('clearDayPlanBtn').addEventListener('click', handleClearDayPlan);

  // Shopping List
  document.getElementById('addManualShopBtn').addEventListener('click', () => {
    document.getElementById('manualShopForm').reset();
    openModal('manualShopModal');
  });
  document.getElementById('manualShopForm').addEventListener('submit', handleSaveManualShop);
  document.getElementById('restockCheckedBtn').addEventListener('click', handleRestockChecked);

  // Settings: Stores, Excel & JSON
  document.getElementById('addStoreBtn').addEventListener('click', handleAddStore);
  document.getElementById('exportJsonBtn').addEventListener('click', handleExportJson);
  document.getElementById('importJsonInput').addEventListener('change', handleImportJson);
  document.getElementById('importXlsxInput').addEventListener('change', handleImportXlsx);
}

function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

function populateStoreSelects() {
  ['invStore', 'manualItemStore'].forEach(selId => {
    const sel = document.getElementById(selId);
    const prev = sel.value;
    sel.innerHTML = state.stores.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    if (state.stores.includes(prev)) sel.value = prev;
  });

  const invFilter = document.getElementById('invStoreFilter');
  const prevFilter = invFilter.value;
  invFilter.innerHTML = `<option value="ALL">All Stores</option>` +
    state.stores.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
  if (prevFilter === 'ALL' || state.stores.includes(prevFilter)) invFilter.value = prevFilter;

  const storeTabs = document.getElementById('storeTabs');
  storeTabs.innerHTML = `<button class="store-pill ${activeStoreFilter === 'ALL' ? 'active' : ''}" data-store="ALL">All Stores</button>` +
    state.stores.map(s => `<button class="store-pill ${activeStoreFilter === s ? 'active' : ''}" data-store="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('');

  storeTabs.querySelectorAll('.store-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      activeStoreFilter = pill.dataset.store;
      storeTabs.querySelectorAll('.store-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      renderShoppingList();
    });
  });
}

function renderAll() {
  updateBadges();
  renderInventory();
  renderDinners();
  renderCalendar();
  renderShoppingList();
}

function updateBadges() {
  const lowItems = state.inventory.filter(item => getStockStatus(item) !== 'GOOD');
  const badgeLow = document.getElementById('badgeLowCount');
  badgeLow.textContent = lowItems.length;
  badgeLow.classList.toggle('hidden', lowItems.length === 0);

  const totalShop = lowItems.length + state.manualShopping.length;
  const badgeShop = document.getElementById('badgeShopCount');
  badgeShop.textContent = totalShop;
  badgeShop.classList.toggle('hidden', totalShop === 0);
}

// ==========================================
// TAB 1: INVENTORY
// ==========================================
function renderInventory() {
  const search = document.getElementById('invSearchInput').value.trim().toLowerCase();
  const cat = document.getElementById('invCategoryFilter').value;
  const store = document.getElementById('invStoreFilter').value;
  const statusFilter = document.getElementById('invStatusFilter').value;
  const container = document.getElementById('inventoryList');

  const filtered = state.inventory.filter(item => {
    const st = getStockStatus(item);
    if (search && !item.name.toLowerCase().includes(search)) return false;
    if (cat !== 'ALL' && item.category !== cat) return false;
    if (store !== 'ALL' && item.store !== store) return false;
    if (statusFilter !== 'ALL' && st !== statusFilter) return false;
    return true;
  });

  const order = { CRITICAL: 0, WARNING: 1, GOOD: 2 };
  filtered.sort((a, b) => order[getStockStatus(a)] - order[getStockStatus(b)] || a.name.localeCompare(b.name));

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">No food items in inventory yet. Click <strong>+ Add Food Item</strong> or import your list in <strong>Settings (⚙️)</strong>.</div>`;
    return;
  }

  container.innerHTML = filtered.map(item => {
    const st = getStockStatus(item);
    const statusClass = st === 'CRITICAL' ? 'status-critical' : st === 'WARNING' ? 'status-warning' : 'status-good';
    const statusLabel = st === 'CRITICAL' ? '🔴 Buy Right Away' : st === 'WARNING' ? '🟡 Running Low' : '🟢 In Stock';
    return `
      <article class="item-card ${statusClass}">
        <div>
          <div class="card-top">
            <div>
              <div class="card-title">${escapeHtml(item.name)}</div>
              <div class="card-meta">${escapeHtml(item.category)} &bull; <strong>${escapeHtml(item.store)}</strong></div>
            </div>
            <span class="status-tag">${statusLabel}</span>
          </div>
        </div>
        <div class="qty-bar">
          <div>
            <div class="qty-readout">${formatNum(item.qty)} ${escapeHtml(item.unit)}</div>
            <div class="threshold-info">Warn &le; ${formatNum(item.warnThreshold)} | Urgent &le; ${formatNum(item.critThreshold)}</div>
          </div>
          <div class="stepper-btns">
            <button class="step-btn" onclick="adjustQty('${item.id}', -1)" title="Decrease 1">&minus;</button>
            <button class="step-btn" onclick="adjustQty('${item.id}', 1)" title="Increase 1">+</button>
          </div>
        </div>
        <div class="card-actions">
          <button class="btn btn-sm btn-secondary" onclick="openInventoryModal('${item.id}')">Edit</button>
          <button class="btn btn-sm btn-danger-outline" onclick="deleteInventoryItem('${item.id}')">Delete</button>
        </div>
      </article>
    `;
  }).join('');
}

window.adjustQty = function(id, delta) {
  const item = state.inventory.find(i => i.id === id);
  if (!item) return;
  item.qty = Math.max(0, Math.round((item.qty + delta) * 100) / 100);
  saveState();
  renderAll();
};

window.openInventoryModal = function(id = null) {
  document.getElementById('inventoryForm').reset();
  document.getElementById('invItemId').value = id || '';
  document.getElementById('invModalTitle').textContent = id ? 'Edit Food Item' : 'Add Food Item';
  if (id) {
    const item = state.inventory.find(i => i.id === id);
    if (item) {
      document.getElementById('invName').value = item.name;
      document.getElementById('invCategory').value = item.category;
      document.getElementById('invStore').value = item.store;
      document.getElementById('invQty').value = item.qty;
      document.getElementById('invUnit').value = item.unit;
      document.getElementById('invWarnThreshold').value = item.warnThreshold;
      document.getElementById('invCritThreshold').value = item.critThreshold;
      document.getElementById('invRestockQty').value = item.restockQty || 4;
    }
  }
  openModal('inventoryModal');
};

function handleSaveInventory(e) {
  e.preventDefault();
  const id = document.getElementById('invItemId').value;
  const warnVal = parseFloat(document.getElementById('invWarnThreshold').value) || 0;
  const critVal = parseFloat(document.getElementById('invCritThreshold').value) || 0;
  const entry = {
    id: id || 'inv-' + Date.now(),
    name: document.getElementById('invName').value.trim(),
    category: document.getElementById('invCategory').value,
    store: document.getElementById('invStore').value,
    qty: parseFloat(document.getElementById('invQty').value) || 0,
    unit: document.getElementById('invUnit').value.trim(),
    warnThreshold: Math.max(warnVal, critVal),
    critThreshold: Math.min(warnVal, critVal),
    restockQty: parseFloat(document.getElementById('invRestockQty').value) || 1
  };
  if (id) {
    const idx = state.inventory.findIndex(i => i.id === id);
    if (idx !== -1) state.inventory[idx] = entry;
  } else {
    state.inventory.push(entry);
  }
  saveState();
  closeModal('inventoryModal');
  renderAll();
  showToast(`Saved "${entry.name}"`);
}

window.deleteInventoryItem = function(id) {
  const item = state.inventory.find(i => i.id === id);
  if (!item || !confirm(`Delete "${item.name}" from inventory?`)) return;
  state.inventory = state.inventory.filter(i => i.id !== id);
  state.dinners.forEach(d => { d.ingredients = d.ingredients.filter(ing => ing.itemId !== id); });
  saveState();
  renderAll();
};

// ==========================================
// TAB 2: MEALS / DINNERS
// ==========================================
function renderDinners() {
  const search = document.getElementById('dinnerSearchInput').value.trim().toLowerCase();
  const typeFilter = document.getElementById('mealTypeFilter').value;
  const container = document.getElementById('dinnersList');

  const filtered = state.dinners.filter(d => {
    if (search && !d.name.toLowerCase().includes(search)) return false;
    const mType = d.mealType || 'Dinner';
    if (typeFilter !== 'ALL' && mType !== typeFilter) return false;
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">No meals yet. Click <strong>+ Create Meal</strong> or import <code>WeeklyDinnerList.xlsx</code> in <strong>Settings (⚙️)</strong>.</div>`;
    return;
  }

  container.innerHTML = filtered.map(dinner => {
    const ingHtml = (dinner.ingredients && dinner.ingredients.length > 0)
      ? dinner.ingredients.map(ing => {
          const invItem = state.inventory.find(i => i.id === ing.itemId);
          if (!invItem) return `<li class="dinner-ing-item shortage"><span>Missing item</span><span>${ing.amount}</span></li>`;
          const ok = invItem.qty >= ing.amount;
          return `<li class="dinner-ing-item ${ok ? '' : 'shortage'}"><span>${escapeHtml(invItem.name)}</span><span>Need ${formatNum(ing.amount)} ${escapeHtml(invItem.unit)} (Have ${formatNum(invItem.qty)})</span></li>`;
        }).join('')
      : `<li class="dinner-ing-item"><span>No ingredients linked yet</span><span>Edit to add</span></li>`;

    return `
      <article class="item-card">
        <div>
          <div class="card-top">
            <div class="card-title">${escapeHtml(dinner.name)}</div>
            <span class="meal-type-pill">${escapeHtml(dinner.mealType || 'Dinner')}</span>
          </div>
          ${dinner.notes ? `<div class="card-meta">${escapeHtml(dinner.notes)}</div>` : ''}
          <ul class="dinner-ing-list">${ingHtml}</ul>
        </div>
        <div class="card-actions">
          <button class="btn btn-sm btn-primary" onclick="quickCookDinner('${dinner.id}')">🍳 Make Now</button>
          <button class="btn btn-sm btn-secondary" onclick="openDinnerModal('${dinner.id}')">Edit</button>
          <button class="btn btn-sm btn-danger-outline" onclick="deleteDinner('${dinner.id}')">Delete</button>
        </div>
      </article>
    `;
  }).join('');
}

window.openDinnerModal = function(id = null) {
  document.getElementById('dinnerForm').reset();
  document.getElementById('dinnerId').value = id || '';
  document.getElementById('dinnerModalTitle').textContent = id ? 'Edit Meal' : 'Create Meal';
  const rowsContainer = document.getElementById('ingredientRowsContainer');
  rowsContainer.innerHTML = '';

  if (id) {
    const dinner = state.dinners.find(d => d.id === id);
    if (dinner) {
      document.getElementById('dinnerName').value = dinner.name;
      document.getElementById('dinnerType').value = dinner.mealType || 'Dinner';
      document.getElementById('dinnerNotes').value = dinner.notes || '';
      (dinner.ingredients || []).forEach(ing => appendIngredientRow(ing.itemId, ing.amount));
    }
  }
  openModal('dinnerModal');
};

function appendIngredientRow(selectedItemId = '', amount = 1) {
  if (state.inventory.length === 0) {
    showToast('Add inventory items first to link ingredients.');
    return;
  }
  const rowsContainer = document.getElementById('ingredientRowsContainer');
  const row = document.createElement('div');
  row.className = 'ing-builder-row';
  const sortedInv = [...state.inventory].sort((a, b) => a.name.localeCompare(b.name));
  const optionsHtml = sortedInv.map(item =>
    `<option value="${item.id}" ${item.id === selectedItemId ? 'selected' : ''}>${escapeHtml(item.name)} (${escapeHtml(item.unit)} - ${formatNum(item.qty)} left)</option>`
  ).join('');
  row.innerHTML = `
    <select class="select-field ing-item-select" required>${optionsHtml}</select>
    <input type="number" class="input-field ing-amount-input" step="0.25" min="0.1" value="${amount}" required />
    <button type="button" class="btn btn-sm btn-danger-outline remove-ing-btn">&times;</button>
  `;
  row.querySelector('.remove-ing-btn').addEventListener('click', () => row.remove());
  rowsContainer.appendChild(row);
}

function handleSaveDinner(e) {
  e.preventDefault();
  const id = document.getElementById('dinnerId').value;
  const ingredients = [];
  document.querySelectorAll('#ingredientRowsContainer .ing-builder-row').forEach(row => {
    const itemId = row.querySelector('.ing-item-select').value;
    const amount = parseFloat(row.querySelector('.ing-amount-input').value) || 0;
    if (itemId && amount > 0) {
      const existing = ingredients.find(i => i.itemId === itemId);
      if (existing) existing.amount += amount;
      else ingredients.push({ itemId, amount });
    }
  });
  const entry = {
    id: id || 'meal-' + Date.now(),
    name: document.getElementById('dinnerName').value.trim(),
    mealType: document.getElementById('dinnerType').value,
    notes: document.getElementById('dinnerNotes').value.trim(),
    ingredients
  };
  if (id) {
    const idx = state.dinners.findIndex(d => d.id === id);
    if (idx !== -1) state.dinners[idx] = entry;
  } else {
    state.dinners.push(entry);
  }
  saveState();
  closeModal('dinnerModal');
  renderAll();
  showToast(`Saved "${entry.name}"`);
}

window.deleteDinner = function(id) {
  const dinner = state.dinners.find(d => d.id === id);
  if (!dinner || !confirm(`Delete "${dinner.name}"?`)) return;
  state.dinners = state.dinners.filter(d => d.id !== id);
  Object.keys(state.calendar).forEach(k => { if (state.calendar[k].dinnerId === id) delete state.calendar[k]; });
  saveState();
  renderAll();
};

function deductDinnerIngredients(dinner) {
  (dinner.ingredients || []).forEach(ing => {
    const item = state.inventory.find(i => i.id === ing.itemId);
    if (item) item.qty = Math.max(0, Math.round((item.qty - ing.amount) * 100) / 100);
  });
}

function refundDinnerIngredients(dinner) {
  (dinner.ingredients || []).forEach(ing => {
    const item = state.inventory.find(i => i.id === ing.itemId);
    if (item) item.qty = Math.round((item.qty + ing.amount) * 100) / 100;
  });
}

window.quickCookDinner = function(id) {
  const dinner = state.dinners.find(d => d.id === id);
  if (!dinner) return;
  deductDinnerIngredients(dinner);
  saveState();
  renderAll();
  showToast(`Cooked "${dinner.name}" & updated inventory!`);
};

// ==========================================
// TAB 3: COLLAPSIBLE CALENDAR (WEEK / MONTH)
// ==========================================
function renderCalendar() {
  const grid = document.getElementById('calendarGrid');
  const labelEl = document.getElementById('calendarLabel');
  const todayStr = toDateKey(new Date());
  const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];

  let html = '';
  if (!calendarExpanded) {
    // Current Week view (Sun-Sat)
    const start = new Date(currentCalendarDate);
    start.setDate(start.getDate() - start.getDay());
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    labelEl.textContent = `${monthNames[start.getMonth()].slice(0,3)} ${start.getDate()} – ${monthNames[end.getMonth()].slice(0,3)} ${end.getDate()}, ${end.getFullYear()}`;

    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      html += buildDayCellHtml(d, todayStr);
    }
  } else {
    // Full Month view
    const year = currentCalendarDate.getFullYear();
    const month = currentCalendarDate.getMonth();
    labelEl.textContent = `${monthNames[month]} ${year}`;
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    for (let i = 0; i < firstDow; i++) html += `<div class="cal-day empty"></div>`;
    for (let day = 1; day <= daysInMonth; day++) {
      html += buildDayCellHtml(new Date(year, month, day), todayStr);
    }
  }
  grid.innerHTML = html;
}

function buildDayCellHtml(d, todayStr) {
  const dateKey = toDateKey(d);
  const plan = state.calendar[dateKey];
  const dinner = plan ? state.dinners.find(x => x.id === plan.dinnerId) : null;
  const isToday = dateKey === todayStr;
  return `
    <div class="cal-day ${isToday ? 'today' : ''}" onclick="openDayModal('${dateKey}')">
      <div class="cal-day-num">${d.getDate()}</div>
      ${dinner ? `<div class="cal-meal-pill ${plan.cooked ? 'cooked' : ''}">${plan.cooked ? '✅ ' : ''}${escapeHtml(dinner.name)}</div>` : ''}
      ${plan && plan.note ? `<div class="cal-note-text">${escapeHtml(plan.note)}</div>` : ''}
    </div>
  `;
}

window.openDayModal = function(dateKey) {
  if (state.dinners.length === 0) {
    showToast('Add a meal on the Meals tab or import WeeklyDinnerList.xlsx first!');
    return;
  }
  document.getElementById('selectedDateKey').value = dateKey;
  document.getElementById('dayModalTitle').textContent = `Meal for ${dateKey}`;
  const select = document.getElementById('dayDinnerSelect');
  select.innerHTML = state.dinners.map(d => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('');

  const plan = state.calendar[dateKey];
  const banner = document.getElementById('dayStatusBanner');
  const refundBtn = document.getElementById('refundDinnerBtn');
  document.getElementById('dayNoteInput').value = (plan && plan.note) ? plan.note : '';

  if (plan && plan.dinnerId) {
    select.value = plan.dinnerId;
    if (plan.cooked) {
      banner.textContent = '✅ Marked as Made — Swapping meals will auto-refund the old ingredients.';
      banner.className = 'status-banner cooked';
      refundBtn.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
      refundBtn.classList.add('hidden');
    }
  } else {
    banner.classList.add('hidden');
    refundBtn.classList.add('hidden');
  }
  updateDayPreview();
  openModal('dayModal');
};

function updateDayPreview() {
  const dinnerId = document.getElementById('dayDinnerSelect').value;
  const dinner = state.dinners.find(d => d.id === dinnerId);
  const preview = document.getElementById('dayDinnerPreview');
  if (!dinner || !dinner.ingredients || dinner.ingredients.length === 0) {
    preview.innerHTML = `<em>No ingredients linked to this meal yet.</em>`;
    preview.classList.remove('hidden');
    return;
  }
  const lines = dinner.ingredients.map(ing => {
    const item = state.inventory.find(i => i.id === ing.itemId);
    return item ? `<li><strong>${escapeHtml(item.name)}</strong>: ${formatNum(ing.amount)} ${escapeHtml(item.unit)} (have ${formatNum(item.qty)})</li>` : '';
  }).join('');
  preview.innerHTML = `<strong>Ingredients to Deduct:</strong><ul style="margin-left:1.1rem; margin-top:0.3rem;">${lines}</ul>`;
  preview.classList.remove('hidden');
}

function handleSaveDayPlan() {
  const dateKey = document.getElementById('selectedDateKey').value;
  const newDinnerId = document.getElementById('dayDinnerSelect').value;
  const note = document.getElementById('dayNoteInput').value.trim();
  const existing = state.calendar[dateKey];

  // Auto-refund old ingredients if swapping away from an already-cooked meal
  if (existing && existing.cooked && existing.dinnerId !== newDinnerId) {
    const oldMeal = state.dinners.find(d => d.id === existing.dinnerId);
    if (oldMeal) refundDinnerIngredients(oldMeal);
    state.calendar[dateKey] = { dinnerId: newDinnerId, cooked: false, note };
    saveState();
    closeModal('dayModal');
    renderAll();
    showToast('Swapped meal & auto-refunded previous ingredients!');
    return;
  }

  state.calendar[dateKey] = {
    dinnerId: newDinnerId,
    cooked: existing && existing.dinnerId === newDinnerId ? existing.cooked : false,
    note
  };
  saveState();
  closeModal('dayModal');
  renderCalendar();
  showToast(`Saved meal for ${dateKey}`);
}

function handleMakeDinnerDeduct() {
  const dateKey = document.getElementById('selectedDateKey').value;
  const dinnerId = document.getElementById('dayDinnerSelect').value;
  const note = document.getElementById('dayNoteInput').value.trim();
  const dinner = state.dinners.find(d => d.id === dinnerId);
  if (!dinner) return;
  const existing = state.calendar[dateKey];
  if (existing && existing.cooked && existing.dinnerId !== dinnerId) {
    const oldMeal = state.dinners.find(d => d.id === existing.dinnerId);
    if (oldMeal) refundDinnerIngredients(oldMeal);
  }
  deductDinnerIngredients(dinner);
  state.calendar[dateKey] = { dinnerId, cooked: true, note };
  saveState();
  closeModal('dayModal');
  renderAll();
  showToast(`Made "${dinner.name}" & deducted inventory!`);
}

function handleRefundDay() {
  const dateKey = document.getElementById('selectedDateKey').value;
  const plan = state.calendar[dateKey];
  if (!plan || !plan.cooked) return;
  const meal = state.dinners.find(d => d.id === plan.dinnerId);
  if (meal) refundDinnerIngredients(meal);
  plan.cooked = false;
  saveState();
  closeModal('dayModal');
  renderAll();
  showToast('Un-marked cooked & refunded ingredients!');
}

function handleClearDayPlan() {
  const dateKey = document.getElementById('selectedDateKey').value;
  const existing = state.calendar[dateKey];
  if (existing && existing.cooked) {
    const oldMeal = state.dinners.find(d => d.id === existing.dinnerId);
    if (oldMeal) refundDinnerIngredients(oldMeal);
  }
  delete state.calendar[dateKey];
  saveState();
  closeModal('dayModal');
  renderAll();
  showToast(`Cleared meal for ${dateKey}`);
}

// ==========================================
// TAB 4: SHOPPING LIST BY STORE
// ==========================================
function renderShoppingList() {
  const container = document.getElementById('shoppingListContainer');
  const storesToShow = activeStoreFilter === 'ALL' ? state.stores : [activeStoreFilter];
  let totalRendered = 0;
  let sectionsHtml = '';

  storesToShow.forEach(storeName => {
    const autoItems = state.inventory.filter(i => i.store === storeName && getStockStatus(i) !== 'GOOD');
    const manualItems = state.manualShopping.filter(m => m.store === storeName);
    if (autoItems.length === 0 && manualItems.length === 0) return;
    totalRendered += autoItems.length + manualItems.length;
    autoItems.sort((a, b) => (getStockStatus(a) === 'CRITICAL' ? -1 : 1));

    const autoHtml = autoItems.map(item => {
      const isCrit = getStockStatus(item) === 'CRITICAL';
      const checked = !!state.checkedAutoIds[item.id];
      return `
        <div class="shop-row ${isCrit ? 'status-critical' : 'status-warning'}">
          <div class="shop-row-left">
            <input type="checkbox" class="shop-checkbox" ${checked ? 'checked' : ''} onchange="toggleAutoShopCheck('${item.id}', this.checked)" />
            <div>
              <div><strong>${escapeHtml(item.name)}</strong></div>
              <div class="card-meta">Left: ${formatNum(item.qty)} ${escapeHtml(item.unit)} &bull; Restock +${formatNum(item.restockQty || 1)} ${escapeHtml(item.unit)}</div>
            </div>
          </div>
          <span class="status-tag" style="background:${isCrit ? '#d93025' : '#f9ab00'}; color:${isCrit ? '#fff' : '#1f1700'};">
            ${isCrit ? '🔴 Buy Right Away' : '🟡 Running Low'}
          </span>
        </div>
      `;
    }).join('');

    const manHtml = manualItems.map(m => `
      <div class="shop-row">
        <div class="shop-row-left">
          <input type="checkbox" class="shop-checkbox" ${m.checked ? 'checked' : ''} onchange="toggleManualShopCheck('${m.id}', this.checked)" />
          <div><div><strong>${escapeHtml(m.name)}</strong></div><div class="card-meta">Extra item &bull; Qty: ${escapeHtml(m.qty)}</div></div>
        </div>
        <button class="btn btn-sm btn-danger-outline" onclick="deleteManualShop('${m.id}')">&times;</button>
      </div>
    `).join('');

    sectionsHtml += `
      <section class="store-group-card">
        <div class="store-group-header">
          <div class="store-group-title">🏬 ${escapeHtml(storeName)}</div>
          <span class="card-meta">${autoItems.length + manualItems.length} item(s)</span>
        </div>
        ${autoHtml}${manHtml}
      </section>
    `;
  });

  container.innerHTML = totalRendered === 0
    ? `<div class="empty-state">🎉 Nothing needed right now for ${activeStoreFilter === 'ALL' ? 'any store' : escapeHtml(activeStoreFilter)}!</div>`
    : sectionsHtml;
}

window.toggleAutoShopCheck = (id, chk) => { if (chk) state.checkedAutoIds[id] = true; else delete state.checkedAutoIds[id]; saveState(); };
window.toggleManualShopCheck = (id, chk) => { const m = state.manualShopping.find(x => x.id === id); if (m) m.checked = chk; saveState(); };
window.deleteManualShop = id => { state.manualShopping = state.manualShopping.filter(x => x.id !== id); saveState(); renderAll(); };

function handleSaveManualShop(e) {
  e.preventDefault();
  state.manualShopping.push({
    id: 'man-' + Date.now(),
    name: document.getElementById('manualItemName').value.trim(),
    store: document.getElementById('manualItemStore').value,
    qty: document.getElementById('manualItemQty').value.trim() || '1',
    checked: false
  });
  saveState();
  closeModal('manualShopModal');
  renderAll();
  showToast('Added extra item to store list');
}

function handleRestockChecked() {
  const checkedIds = Object.keys(state.checkedAutoIds);
  const manualChecked = state.manualShopping.filter(m => m.checked).length;
  if (checkedIds.length === 0 && manualChecked === 0) {
    showToast('Check off items you purchased first!');
    return;
  }
  checkedIds.forEach(id => {
    const item = state.inventory.find(i => i.id === id);
    if (item) item.qty = Math.round((item.qty + (item.restockQty || 1)) * 100) / 100;
  });
  state.checkedAutoIds = {};
  state.manualShopping = state.manualShopping.filter(m => !m.checked);
  saveState();
  renderAll();
  showToast('Restocked checked items into inventory!');
}

// ==========================================
// SETTINGS: STORES, EXCEL & JSON IMPORT
// ==========================================
function renderStoreChips() {
  const list = document.getElementById('storeChipsList');
  list.innerHTML = state.stores.map(s => `
    <span class="store-chip">
      ${escapeHtml(s)}
      ${state.stores.length > 1 ? `<button type="button" style="border:none;background:none;cursor:pointer;color:#d93025;font-weight:700;" onclick="removeStore('${escapeHtml(s)}')">&times;</button>` : ''}
    </span>
  `).join('');
}

function handleAddStore() {
  const val = document.getElementById('newStoreInput').value.trim();
  if (!val || state.stores.some(s => s.toLowerCase() === val.toLowerCase())) return;
  state.stores.push(val);
  document.getElementById('newStoreInput').value = '';
  saveState();
  populateStoreSelects();
  renderStoreChips();
}

window.removeStore = function(name) {
  if (state.stores.length <= 1) return;
  state.stores = state.stores.filter(s => s !== name);
  const fb = state.stores[0];
  state.inventory.forEach(i => { if (i.store === name) i.store = fb; });
  state.manualShopping.forEach(m => { if (m.store === name) m.store = fb; });
  if (activeStoreFilter === name) activeStoreFilter = 'ALL';
  saveState();
  populateStoreSelects();
  renderStoreChips();
  renderAll();
};

function handleExportJson() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `shopping-list-backup-v${APP_VERSION}-${toDateKey(new Date())}.json`;
  a.click();
  showToast('Exported JSON backup');
}

function handleImportJson(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const imp = JSON.parse(ev.target.result);
      if (!Array.isArray(imp.dinners)) throw new Error('Invalid JSON');
      state = {
        ...state,
        ...imp,
        stores: imp.stores && imp.stores.length ? imp.stores : [...DEFAULT_STORES]
      };
      saveState();
      populateStoreSelects();
      applyThemeAndBackground();
      renderAll();
      closeModal('settingsModal');
      showToast('JSON backup imported!');
    } catch (err) {
      showToast('Invalid JSON backup file.');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
}

function handleImportXlsx(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (typeof XLSX === 'undefined') {
    showToast('Excel reader unavailable offline. Use the JSON import file instead.');
    return;
  }
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array', cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

      let section = 'Weekly Dinners';
      const mealsByName = {};
      state.dinners.forEach(d => { mealsByName[d.name.toLowerCase()] = d; });

      const getOrCreate = (rawName, type) => {
        const clean = String(rawName || '').trim();
        if (!clean) return null;
        const k = clean.toLowerCase();
        if (!mealsByName[k]) {
          const obj = { id: 'meal-' + Date.now() + '-' + Math.floor(Math.random()*9999), name: clean, mealType: type, notes: '', ingredients: [] };
          state.dinners.push(obj);
          mealsByName[k] = obj;
        }
        return mealsByName[k];
      };

      let calAdded = 0;
      for (let i = 2; i < rows.length; i++) {
        const r = rows[i] || [];
        const c1 = String(r[1] || '').trim();
        const c2 = r[2];
        const c3 = String(r[3] || '').trim();
        const c4 = String(r[4] || '').trim();

        if (['Dinner','Lunch','Potential Dinners','Occasionally'].includes(c1)) { section = c1; continue; }
        if (c1 === 'DAY' || (!c1 && !c3)) continue;

        if (section === 'Weekly Dinners' && c2 && c3) {
          const dt = new Date(c2);
          if (!isNaN(dt.getTime())) {
            const dk = toDateKey(dt);
            const meal = getOrCreate(c3, 'Dinner');
            if (meal) {
              state.calendar[dk] = { dinnerId: meal.id, cooked: false, note: c4.replace('Note -', '').trim() };
              calAdded++;
            }
          }
        } else if (section === 'Dinner' && c3) getOrCreate(c3, 'Dinner');
        else if (section === 'Lunch' && c3) getOrCreate(c3, 'Lunch');
        else if (section === 'Potential Dinners' && c3) getOrCreate(c3, 'Potential');
        else if (section === 'Occasionally' && c3) getOrCreate(c3, 'Occasionally');
      }

      saveState();
      renderAll();
      closeModal('settingsModal');
      showToast(`Imported Excel: ${state.dinners.length} meals & ${calAdded} calendar days!`);
    } catch (err) {
      showToast('Could not parse Excel file.');
    }
  };
  reader.readAsArrayBuffer(file);
  e.target.value = '';
}

// ==========================================
// GITHUB VERSION CHECKER & IN-APP UPDATER
// ==========================================
function getLocalAppVersion() {
  const meta = document.getElementById('app-version-meta');
  return (meta && meta.content) ? meta.content.trim() : APP_VERSION;
}

function compareVersions(rVer, lVer) {
  const r = parseInt(String(rVer), 10) || 0;
  const l = parseInt(String(lVer), 10) || 0;
  return r > l ? 1 : r < l ? -1 : 0;
}

async function checkGitHubForUpdate(manual = false) {
  const localVer = getLocalAppVersion();
  const lbl = document.getElementById('settingsInstalledVersion');
  if (lbl) lbl.textContent = 'v' + localVer;
  try {
    const res = await fetch(`./index.html?_vcheck=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error();
    const html = await res.text();
    const match = html.match(/name=["']app-version["']\s+content=["']([^"']+)["']/i) || html.match(/data-app-version=["']([^"']+)["']/i);
    const remoteVer = match ? match[1].trim() : null;
    if (remoteVer && compareVersions(remoteVer, localVer) > 0) {
      availableRemoteVersion = remoteVer;
      document.getElementById('updateBannerMessage').textContent = `Version v${remoteVer} is available on GitHub (you are on v${localVer}).`;
      document.getElementById('updateBanner').classList.remove('hidden');
      if (manual) showToast(`Update v${remoteVer} found!`);
    } else if (manual) {
      showToast(`You have the latest version (v${localVer}).`);
    }
  } catch (e) {
    if (manual) showToast('Unable to check GitHub right now.');
  }
}

async function applyInAppUpdate() {
  showToast('Updating Shopping List from GitHub...');
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) { await reg.update(); if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' }); }
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  } catch (e) {}
  window.location.replace(`./index.html?_reload=${Date.now()}`);
}

function toDateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function formatNum(n) { return Number.isInteger(n) ? n : parseFloat(n.toFixed(2)); }
function escapeHtml(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ==========================================
// v4 ENHANCEMENTS: PACKAGE MATH & 3-TAB EXCEL
// ==========================================
let pendingXlsxData = null;

document.addEventListener('DOMContentLoaded', () => {
  const expXlsxBtn = document.getElementById('exportXlsxBtn');
  if (expXlsxBtn) expXlsxBtn.addEventListener('click', handleExportXlsx);

  const mergeBtn = document.getElementById('importMergeBtn');
  if (mergeBtn) mergeBtn.addEventListener('click', () => commitXlsxImport('merge'));

  const replaceBtn = document.getElementById('importReplaceBtn');
  if (replaceBtn) replaceBtn.addEventListener('click', () => commitXlsxImport('replace'));

  // Sync restockQty with servingsPerPkg on Inventory modal save
  const origSaveInv = document.getElementById('inventoryForm');
  if (origSaveInv) {
    origSaveInv.addEventListener('submit', () => {
      const spp = parseFloat(document.getElementById('invServingsPerPkg').value);
      const pkg = document.getElementById('invPkgSize').value.trim();
      setTimeout(() => {
        const name = document.getElementById('invName').value.trim();
        const found = state.inventory.find(i => i.name === name);
        if (found) {
          found.pkgSize = pkg;
          found.servingsPerPkg = spp > 0 ? spp : (found.restockQty || 1);
          found.restockQty = found.servingsPerPkg;
          saveState();
          renderAll();
        }
      }, 20);
    });
  }
});

// Enhance openInventoryModal to populate package fields
const _origOpenInv = window.openInventoryModal;
window.openInventoryModal = function(id = null) {
  _origOpenInv(id);
  const pkgEl = document.getElementById('invPkgSize');
  const sppEl = document.getElementById('invServingsPerPkg');
  if (id) {
    const item = state.inventory.find(i => i.id === id);
    if (item) {
      if (pkgEl) pkgEl.value = item.pkgSize || '';
      if (sppEl) sppEl.value = item.servingsPerPkg || item.restockQty || 4;
    }
  } else {
    if (pkgEl) pkgEl.value = '';
    if (sppEl) sppEl.value = 4;
  }
};

// Export current state to 3-tab .xlsx workbook
function handleExportXlsx() {
  if (typeof XLSX === 'undefined') {
    showToast('Excel exporter unavailable offline. Use JSON backup instead.');
    return;
  }
  const wb = XLSX.utils.book_new();

  // Tab 1: Dinners
  const dinRows = [['DAY', 'DATE', 'ITEM', 'NOTES', 'MEAL TYPE']];
  const dayNames = ['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'];
  const calKeys = Object.keys(state.calendar).sort();
  const usedMealIds = new Set();

  calKeys.forEach(dk => {
    const plan = state.calendar[dk];
    const meal = state.dinners.find(d => d.id === plan.dinnerId);
    if (!meal) return;
    usedMealIds.add(meal.id);
    const dt = new Date(dk + 'T00:00:00');
    const dayName = !isNaN(dt.getTime()) ? dayNames[dt.getDay()] : '';
    dinRows.push([dayName, dk, meal.name, plan.note || '', meal.mealType || 'Dinner']);
  });
  state.dinners.forEach(m => {
    if (!usedMealIds.has(m.id)) {
      dinRows.push(['', '', m.name, m.notes || '', m.mealType || 'Dinner']);
    }
  });
  const wsDin = XLSX.utils.aoa_to_sheet(dinRows);
  XLSX.utils.book_append_sheet(wb, wsDin, 'Dinners');

  // Tab 2: Inventory
  const invRows = [['Item', 'Category', 'Store', 'Package Size', 'Servings per Package', 'Current Servings', 'Warn Threshold', 'Urgent Threshold']];
  state.inventory.forEach(item => {
    invRows.push([
      item.name,
      item.category || 'Other',
      item.store || DEFAULT_STORES[0],
      item.pkgSize || '',
      item.servingsPerPkg || item.restockQty || 1,
      item.qty,
      item.warnThreshold,
      item.critThreshold
    ]);
  });
  const wsInv = XLSX.utils.aoa_to_sheet(invRows);
  XLSX.utils.book_append_sheet(wb, wsInv, 'Inventory');

  // Tab 3: Meal Ingredients
  const miRows = [['Meal Name', 'Ingredient', 'Servings Used']];
  state.dinners.forEach(meal => {
    (meal.ingredients || []).forEach(ing => {
      const invItem = state.inventory.find(i => i.id === ing.itemId);
      if (invItem) {
        miRows.push([meal.name, invItem.name, ing.amount]);
      }
    });
  });
  const wsMi = XLSX.utils.aoa_to_sheet(miRows);
  XLSX.utils.book_append_sheet(wb, wsMi, 'Meal Ingredients');

  XLSX.writeFile(wb, `WeeklyDinnerList-export-v${APP_VERSION}-${toDateKey(new Date())}.xlsx`);
  showToast('Exported 3-tab Excel (.xlsx) workbook!');
}

// Override handleImportXlsx to read all 3 tabs and open Merge / Replace modal
handleImportXlsx = function(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (typeof XLSX === 'undefined') {
    showToast('Excel reader unavailable offline. Use JSON backup instead.');
    return;
  }
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array', cellDates: true });
      const parsed = { inventory: [], dinners: [], calendar: {}, links: [] };

      // 1. Parse Inventory tab (if present)
      const invSheet = wb.Sheets['Inventory'];
      if (invSheet) {
        const invRows = XLSX.utils.sheet_to_json(invSheet, { header: 1, defval: '' });
        for (let i = 1; i < invRows.length; i++) {
          const r = invRows[i];
          const name = String(r[0] || '').trim();
          if (!name) continue;
          const spp = parseFloat(r[4]) || 1;
          parsed.inventory.push({
            id: 'inv-x-' + i + '-' + Date.now(),
            name,
            category: String(r[1] || 'Other').trim(),
            store: String(r[2] || DEFAULT_STORES[0]).trim(),
            pkgSize: String(r[3] || '').trim(),
            servingsPerPkg: spp,
            qty: parseFloat(r[5]) || 0,
            unit: 'servings',
            warnThreshold: parseFloat(r[6]) || 2,
            critThreshold: parseFloat(r[7]) || 1,
            restockQty: spp
          });
        }
      }

      // 2. Parse Dinners tab (if present)
      const dinSheet = wb.Sheets['Dinners'] || wb.Sheets[wb.SheetNames[0]];
      if (dinSheet) {
        const rows = XLSX.utils.sheet_to_json(dinSheet, { header: 1, defval: '' });
        const mealMap = {};
        const getMeal = (rawName, type) => {
          const clean = String(rawName || '').trim();
          if (!clean) return null;
          const k = clean.toLowerCase();
          if (!mealMap[k]) {
            mealMap[k] = { id: 'meal-x-' + Object.keys(mealMap).length + '-' + Date.now(), name: clean, mealType: type || 'Dinner', notes: '', ingredients: [] };
            parsed.dinners.push(mealMap[k]);
          }
          return mealMap[k];
        };
        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          const colItem = String(r[2] || '').trim();
          if (!colItem || colItem.toUpperCase() === 'ITEM') continue;
          const colDate = r[1];
          const colNote = String(r[3] || '').trim();
          const colType = String(r[4] || 'Dinner').trim() || 'Dinner';
          const meal = getMeal(colItem, colType);
          if (meal && colDate) {
            const dt = new Date(colDate);
            if (!isNaN(dt.getTime())) {
              parsed.calendar[toDateKey(dt)] = { dinnerId: meal.id, cooked: false, note: colNote };
            }
          }
        }
      }

      // 3. Parse Meal Ingredients tab (if present)
      const miSheet = wb.Sheets['Meal Ingredients'];
      if (miSheet) {
        const miRows = XLSX.utils.sheet_to_json(miSheet, { header: 1, defval: '' });
        for (let i = 1; i < miRows.length; i++) {
          const r = miRows[i];
          const mealName = String(r[0] || '').trim();
          const ingName = String(r[1] || '').trim();
          const amt = parseFloat(r[2]) || 1;
          if (mealName && ingName) {
            parsed.links.push({ mealName, ingName, amount: amt });
          }
        }
      }

      pendingXlsxData = parsed;
      document.getElementById('importPreviewSummary').innerHTML =
        `<strong>Found in workbook:</strong><br/>` +
        `&bull; ${parsed.inventory.length} inventory item(s)<br/>` +
        `&bull; ${parsed.dinners.length} meal(s)<br/>` +
        `&bull; ${Object.keys(parsed.calendar).length} calendar date(s)<br/>` +
        `&bull; ${parsed.links.length} ingredient link(s)`;

      closeModal('settingsModal');
      openModal('importChoiceModal');
    } catch (err) {
      showToast('Could not parse Excel workbook.');
    }
  };
  reader.readAsArrayBuffer(file);
  e.target.value = '';
};

function commitXlsxImport(mode) {
  if (!pendingXlsxData) return;
  if (mode === 'replace') {
    if (!confirm('Replace ALL existing inventory, meals, calendar, and shopping lists?')) return;
    state.inventory = [];
    state.dinners = [];
    state.calendar = {};
    state.manualShopping = [];
    state.checkedAutoIds = {};
  }

  // Merge Inventory by name
  pendingXlsxData.inventory.forEach(impItem => {
    const existing = state.inventory.find(i => i.name.toLowerCase() === impItem.name.toLowerCase());
    if (existing) {
      existing.category = impItem.category;
      existing.store = impItem.store;
      existing.pkgSize = impItem.pkgSize;
      existing.servingsPerPkg = impItem.servingsPerPkg;
      existing.restockQty = impItem.restockQty;
      existing.qty = impItem.qty;
      existing.warnThreshold = impItem.warnThreshold;
      existing.critThreshold = impItem.critThreshold;
    } else {
      state.inventory.push(impItem);
    }
  });

  // Merge Meals by name
  const mealIdMap = {};
  pendingXlsxData.dinners.forEach(impMeal => {
    const existing = state.dinners.find(d => d.name.toLowerCase() === impMeal.name.toLowerCase());
    if (existing) {
      mealIdMap[impMeal.id] = existing.id;
      existing.mealType = impMeal.mealType || existing.mealType;
    } else {
      mealIdMap[impMeal.id] = impMeal.id;
      state.dinners.push(impMeal);
    }
  });

  // Merge Calendar dates
  Object.keys(pendingXlsxData.calendar).forEach(dk => {
    const entry = pendingXlsxData.calendar[dk];
    state.calendar[dk] = {
      dinnerId: mealIdMap[entry.dinnerId] || entry.dinnerId,
      cooked: false,
      note: entry.note || ''
    };
  });

  // Link Meal Ingredients
  pendingXlsxData.links.forEach(lnk => {
    const meal = state.dinners.find(d => d.name.toLowerCase() === lnk.mealName.toLowerCase());
    const item = state.inventory.find(i => i.name.toLowerCase() === lnk.ingName.toLowerCase());
    if (!meal || !item) return;
    if (!meal.ingredients) meal.ingredients = [];
    const exIng = meal.ingredients.find(x => x.itemId === item.id);
    if (exIng) exIng.amount = lnk.amount;
    else meal.ingredients.push({ itemId: item.id, amount: lnk.amount });
  });

  pendingXlsxData = null;
  saveState();
  populateStoreSelects();
  renderAll();
  closeModal('importChoiceModal');
  showToast(mode === 'replace' ? 'Replaced all data from Excel!' : 'Merged Excel data successfully!');
}

// ==========================================
// v5 COLLAPSIBLE SECTIONS, MEAL TILES & CODES
// ==========================================
const collapseState = {
  inv_CRITICAL: true,
  inv_WARNING: true,
  inv_GOOD: false,
  meal_MISSING: true,
  meal_LOW: true,
  meal_READY: false,
  abbrevLegend: false
};
const storeCollapseState = {};
const expandedMealTiles = {};

function getMealCode(meal) {
  if (meal.code && meal.code.trim()) return meal.code.trim().toUpperCase().slice(0, 4);
  const words = String(meal.name || '').replace(/[^a-zA-Z0-9 ]/g, '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'ML';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.slice(0, 3).map(w => w[0]).join('').toUpperCase();
}

function getMealReadiness(meal) {
  const ings = meal.ingredients || [];
  if (ings.length === 0) return { key: 'READY', label: 'Ready to Make', cls: 'readiness-ready' };
  let missing = false;
  let low = false;
  ings.forEach(ing => {
    const item = state.inventory.find(i => i.id === ing.itemId);
    if (!item || item.qty < ing.amount) missing = true;
    else if (getStockStatus(item) !== 'GOOD') low = true;
  });
  if (missing) return { key: 'MISSING', label: 'Missing Ingredients', cls: 'readiness-missing' };
  if (low) return { key: 'LOW', label: 'Low on Ingredients', cls: 'readiness-low' };
  return { key: 'READY', label: 'Ready to Make', cls: 'readiness-ready' };
}

// Override renderInventory with collapsible Urgent -> Warning -> Well-Stocked sections
renderInventory = function() {
  const search = document.getElementById('invSearchInput').value.trim().toLowerCase();
  const cat = document.getElementById('invCategoryFilter').value;
  const store = document.getElementById('invStoreFilter').value;
  const statusFilter = document.getElementById('invStatusFilter').value;
  const container = document.getElementById('inventorySections');

  const filtered = state.inventory.filter(item => {
    const st = getStockStatus(item);
    if (search && !item.name.toLowerCase().includes(search)) return false;
    if (cat !== 'ALL' && item.category !== cat) return false;
    if (store !== 'ALL' && item.store !== store) return false;
    if (statusFilter !== 'ALL' && st !== statusFilter) return false;
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">No food items match your filters. Click <strong>+ Add Food Item</strong> or import your Excel file in <strong>Settings (⚙️)</strong>.</div>`;
    return;
  }

  const groups = [
    { key: 'CRITICAL', title: '🔴 Urgent (Buy Right Away)', hdrCls: 'urgent-hdr' },
    { key: 'WARNING', title: '🟡 Warning (Running Low)', hdrCls: 'warning-hdr' },
    { key: 'GOOD', title: '🟢 Well-Stocked', hdrCls: 'good-hdr' }
  ];

  container.innerHTML = groups.map(g => {
    const items = filtered.filter(i => getStockStatus(i) === g.key).sort((a, b) => a.name.localeCompare(b.name));
    if (items.length === 0) return '';
    const stKey = 'inv_' + g.key;
    const isOpen = !!collapseState[stKey];
    const rowsHtml = items.map(item => `
      <div class="compact-row status-${g.key.toLowerCase()}">
        <div>
          <strong>${escapeHtml(item.name)}</strong>
          <div class="card-meta">${escapeHtml(item.category)} &bull; ${escapeHtml(item.store)}${item.pkgSize ? ` &bull; ${escapeHtml(item.pkgSize)}` : ''}</div>
        </div>
        <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <span class="qty-readout">${formatNum(item.qty)} ${escapeHtml(item.unit)}</span>
          <button class="step-btn" onclick="adjustQty('${item.id}', -1)">&minus;</button>
          <button class="step-btn" onclick="adjustQty('${item.id}', 1)">+</button>
          <button class="btn btn-sm btn-secondary" onclick="openInventoryModal('${item.id}')">Edit</button>
        </div>
      </div>
    `).join('');

    return `
      <div class="collapsible-card">
        <button type="button" class="collapse-header ${g.hdrCls}" onclick="toggleCollapseSection('${stKey}')">
          <span>${g.title}</span>
          <span class="count-pill">${items.length}</span>
        </button>
        <div class="collapse-body ${isOpen ? '' : 'hidden'}">${rowsHtml}</div>
      </div>
    `;
  }).join('');
};

// Override renderDinners with collapsible readiness sections & selectable tiles
renderDinners = function() {
  const search = document.getElementById('dinnerSearchInput').value.trim().toLowerCase();
  const typeFilter = document.getElementById('mealTypeFilter').value;
  const container = document.getElementById('dinnersSections');

  const filtered = state.dinners.filter(d => {
    if (search && !d.name.toLowerCase().includes(search)) return false;
    const mType = d.mealType || 'Dinner';
    if (typeFilter !== 'ALL' && mType !== typeFilter) return false;
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">No meals yet. Click <strong>+ Create Meal</strong> or import <code>WeeklyDinnerList.xlsx</code> in <strong>Settings (⚙️)</strong>.</div>`;
    return;
  }

  const groups = [
    { key: 'MISSING', title: '🔴 Missing Ingredients', hdrCls: 'urgent-hdr' },
    { key: 'LOW', title: '🟡 Low on Ingredients', hdrCls: 'warning-hdr' },
    { key: 'READY', title: '🟢 Ready to Make', hdrCls: 'good-hdr' }
  ];

  container.innerHTML = groups.map(g => {
    const meals = filtered.filter(m => getMealReadiness(m).key === g.key).sort((a, b) => a.name.localeCompare(b.name));
    if (meals.length === 0) return '';
    const stKey = 'meal_' + g.key;
    const isOpen = !!collapseState[stKey];

    const tilesHtml = meals.map(meal => {
      const r = getMealReadiness(meal);
      const code = getMealCode(meal);
      const expanded = !!expandedMealTiles[meal.id];
      const ingLines = (meal.ingredients || []).map(ing => {
        const inv = state.inventory.find(i => i.id === ing.itemId);
        return inv
          ? `<li>${escapeHtml(inv.name)}: need ${formatNum(ing.amount)} (have ${formatNum(inv.qty)})</li>`
          : `<li>Missing inventory link (${ing.amount})</li>`;
      }).join('');

      return `
        <div class="compact-row" style="cursor:pointer;" onclick="toggleMealTile('${meal.id}')">
          <div style="display:flex;align-items:center;gap:0.55rem;flex-wrap:wrap;">
            <span class="cal-code-pill cal-code-${(meal.mealType || 'dinner').toLowerCase()}" style="margin-top:0;">${escapeHtml(code)}</span>
            <strong>${escapeHtml(meal.name)}</strong>
            <span class="meal-type-pill">${escapeHtml(meal.mealType || 'Dinner')}</span>
          </div>
          <span class="readiness-badge ${r.cls}">${r.label}</span>
          ${expanded ? `
            <div class="meal-tile-details" onclick="event.stopPropagation();">
              ${meal.notes ? `<div class="card-meta" style="margin-bottom:0.35rem;">${escapeHtml(meal.notes)}</div>` : ''}
              <ul style="margin-left:1.1rem;margin-bottom:0.5rem;">${ingLines || '<li>No ingredients linked yet</li>'}</ul>
              <div class="card-actions">
                <button class="btn btn-sm btn-primary" onclick="quickCookDinner('${meal.id}')">🍳 Make Now</button>
                <button class="btn btn-sm btn-secondary" onclick="openDinnerModal('${meal.id}')">Edit</button>
                <button class="btn btn-sm btn-danger-outline" onclick="deleteDinner('${meal.id}')">Delete</button>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    return `
      <div class="collapsible-card">
        <button type="button" class="collapse-header ${g.hdrCls}" onclick="toggleCollapseSection('${stKey}')">
          <span>${g.title}</span>
          <span class="count-pill">${meals.length}</span>
        </button>
        <div class="collapse-body ${isOpen ? '' : 'hidden'}">${tilesHtml}</div>
      </div>
    `;
  }).join('');
};

// Compact color-coded calendar cells
buildDayCellHtml = function(d, todayStr) {
  const dateKey = toDateKey(d);
  const plan = state.calendar[dateKey];
  const dinner = plan ? state.dinners.find(x => x.id === plan.dinnerId) : null;
  const isToday = dateKey === todayStr;
  const code = dinner ? getMealCode(dinner) : '';
  const typeCls = 'cal-code-' + ((dinner && dinner.mealType) || 'dinner').toLowerCase();

  return `
    <div class="cal-day ${isToday ? 'today' : ''}" onclick="openDayModal('${dateKey}')" title="${dinner ? escapeHtml(dinner.name) : ''}">
      <div class="cal-day-num">${d.getDate()}</div>
      ${dinner ? `<div class="cal-code-pill ${typeCls} ${plan.cooked ? 'cooked' : ''}">${plan.cooked ? '✅ ' : ''}${escapeHtml(code)}</div>` : ''}
      ${plan && plan.note ? `<div class="cal-note-dot">📝 Note</div>` : ''}
    </div>
  `;
};

// Collapsible Shopping List store sections
renderShoppingList = function() {
  const container = document.getElementById('shoppingListContainer');
  const storesToShow = activeStoreFilter === 'ALL' ? state.stores : [activeStoreFilter];
  let totalRendered = 0;
  let html = '';

  storesToShow.forEach(storeName => {
    const autoItems = state.inventory.filter(i => i.store === storeName && getStockStatus(i) !== 'GOOD');
    const manualItems = state.manualShopping.filter(m => m.store === storeName);
    if (autoItems.length === 0 && manualItems.length === 0) return;
    totalRendered += autoItems.length + manualItems.length;

    const key = 'store_' + storeName;
    if (storeCollapseState[key] === undefined) storeCollapseState[key] = true;
    const isOpen = !!storeCollapseState[key];

    const autoHtml = autoItems.map(item => {
      const isCrit = getStockStatus(item) === 'CRITICAL';
      const checked = !!state.checkedAutoIds[item.id];
      return `
        <div class="shop-row ${isCrit ? 'status-critical' : 'status-warning'}">
          <div class="shop-row-left">
            <input type="checkbox" class="shop-checkbox" ${checked ? 'checked' : ''} onchange="toggleAutoShopCheck('${item.id}', this.checked)" />
            <div>
              <strong>${escapeHtml(item.name)}</strong>
              <div class="card-meta">Left: ${formatNum(item.qty)} ${escapeHtml(item.unit)} &bull; Restock +${formatNum(item.restockQty || 1)}</div>
            </div>
          </div>
          <span class="status-tag" style="background:${isCrit ? '#d93025' : '#f9ab00'};color:${isCrit ? '#fff' : '#1f1700'};">${isCrit ? '🔴 Urgent' : '🟡 Low'}</span>
        </div>
      `;
    }).join('');

    const manHtml = manualItems.map(m => `
      <div class="shop-row">
        <div class="shop-row-left">
          <input type="checkbox" class="shop-checkbox" ${m.checked ? 'checked' : ''} onchange="toggleManualShopCheck('${m.id}', this.checked)" />
          <div><strong>${escapeHtml(m.name)}</strong><div class="card-meta">Extra &bull; Qty: ${escapeHtml(m.qty)}</div></div>
        </div>
        <button class="btn btn-sm btn-danger-outline" onclick="deleteManualShop('${m.id}')">&times;</button>
      </div>
    `).join('');

    html += `
      <div class="collapsible-card">
        <button type="button" class="collapse-header" onclick="toggleStoreCollapse('${key}')">
          <span>🏬 ${escapeHtml(storeName)}</span>
          <span class="count-pill">${autoItems.length + manualItems.length}</span>
        </button>
        <div class="collapse-body ${isOpen ? '' : 'hidden'}">${autoHtml}${manHtml}</div>
      </div>
    `;
  });

  container.innerHTML = totalRendered === 0
    ? `<div class="empty-state">🎉 Nothing needed right now for ${activeStoreFilter === 'ALL' ? 'any store' : escapeHtml(activeStoreFilter)}!</div>`
    : html;
};

window.toggleCollapseSection = function(key) {
  collapseState[key] = !collapseState[key];
  renderInventory();
  renderDinners();
};
window.toggleStoreCollapse = function(key) {
  storeCollapseState[key] = !storeCollapseState[key];
  renderShoppingList();
};
window.toggleMealTile = function(id) {
  expandedMealTiles[id] = !expandedMealTiles[id];
  renderDinners();
};

// Meal modal code field support
const _origOpenDinner = window.openDinnerModal;
window.openDinnerModal = function(id = null) {
  _origOpenDinner(id);
  const codeEl = document.getElementById('dinnerCode');
  if (id && codeEl) {
    const meal = state.dinners.find(d => d.id === id);
    codeEl.value = (meal && meal.code) ? meal.code : '';
  } else if (codeEl) {
    codeEl.value = '';
  }
};

document.addEventListener('DOMContentLoaded', () => {
  const dForm = document.getElementById('dinnerForm');
  if (dForm) {
    dForm.addEventListener('submit', () => {
      const codeVal = (document.getElementById('dinnerCode').value || '').trim().toUpperCase().slice(0, 4);
      const nameVal = document.getElementById('dinnerName').value.trim();
      setTimeout(() => {
        const meal = state.dinners.find(d => d.name === nameVal);
        if (meal && codeVal) {
          meal.code = codeVal;
          saveState();
          renderAll();
        }
      }, 20);
    });
  }

  // Collapsible Abbreviations Legend inside Settings
  const legToggle = document.getElementById('abbrevLegendToggle');
  if (legToggle) {
    legToggle.addEventListener('click', () => {
      collapseState.abbrevLegend = !collapseState.abbrevLegend;
      renderAbbreviationsLegend();
    });
  }
  const settingsBtn = document.getElementById('settingsBtn');
  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => {
      collapseState.abbrevLegend = false; // Always collapsed on open
      renderAbbreviationsLegend();
    });
  }
});

function renderAbbreviationsLegend() {
  const body = document.getElementById('abbrevLegendBody');
  const badge = document.getElementById('abbrevCountBadge');
  const toggle = document.getElementById('abbrevLegendToggle');
  if (!body || !badge || !toggle) return;

  const sorted = [...state.dinners].sort((a, b) => a.name.localeCompare(b.name));
  badge.textContent = sorted.length;
  toggle.setAttribute('aria-expanded', collapseState.abbrevLegend ? 'true' : 'false');
  body.classList.toggle('hidden', !collapseState.abbrevLegend);

  if (sorted.length === 0) {
    body.innerHTML = `<div class="card-meta">No meals added yet.</div>`;
    return;
  }

  body.innerHTML = sorted.map(m => `
    <div class="abbrev-legend-row">
      <span class="cal-code-pill cal-code-${(m.mealType || 'dinner').toLowerCase()}" style="margin-top:0;">${escapeHtml(getMealCode(m))}</span>
      <span style="flex:1;">${escapeHtml(m.name)}</span>
      <span class="meal-type-pill">${escapeHtml(m.mealType || 'Dinner')}</span>
    </div>
  `).join('');
}

// ==========================================
// v6 ENHANCEMENTS: FLOATING SCROLL, HEADER BADGE & EXCEL CODE/MEALS TAB
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  const hdrBadge = document.getElementById('headerVersionBadge');
  if (hdrBadge) hdrBadge.textContent = 'v' + getLocalAppVersion();

  const topBtn = document.getElementById('scrollTopBtn');
  if (topBtn) {
    topBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  const bottomBtn = document.getElementById('scrollBottomBtn');
  if (bottomBtn) {
    bottomBtn.addEventListener('click', () => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    });
  }
});

// Upgrade Export Excel (.xlsx) to include optional CODE column on Dinners tab
handleExportXlsx = function() {
  if (typeof XLSX === 'undefined') {
    showToast('Excel exporter unavailable offline. Use JSON backup instead.');
    return;
  }
  const wb = XLSX.utils.book_new();

  // Tab 1: Inventory
  const invRows = [['Item', 'Category', 'Store', 'Package Size', 'Servings per Package', 'Current Servings', 'Warn Threshold', 'Urgent Threshold']];
  state.inventory.forEach(item => {
    invRows.push([
      item.name,
      item.category || 'Other',
      item.store || DEFAULT_STORES[0],
      item.pkgSize || '',
      item.servingsPerPkg || item.restockQty || 1,
      item.qty,
      item.warnThreshold,
      item.critThreshold
    ]);
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(invRows), 'Inventory');

  // Tab 2: Dinners (includes CODE column)
  const dinRows = [['DAY', 'DATE', 'ITEM', 'NOTES', 'MEAL TYPE', 'CODE']];
  const dayNames = ['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'];
  const calKeys = Object.keys(state.calendar).sort();
  const usedMealIds = new Set();

  calKeys.forEach(dk => {
    const plan = state.calendar[dk];
    const meal = state.dinners.find(d => d.id === plan.dinnerId);
    if (!meal) return;
    usedMealIds.add(meal.id);
    const dt = new Date(dk + 'T00:00:00');
    const dayName = !isNaN(dt.getTime()) ? dayNames[dt.getDay()] : '';
    dinRows.push([dayName, dk, meal.name, plan.note || '', meal.mealType || 'Dinner', meal.code || getMealCode(meal)]);
  });
  state.dinners.forEach(m => {
    if (!usedMealIds.has(m.id)) {
      dinRows.push(['', '', m.name, m.notes || '', m.mealType || 'Dinner', m.code || getMealCode(m)]);
    }
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(dinRows), 'Dinners');

  // Tab 3: Meal Ingredients
  const miRows = [['Meal Name', 'Ingredient', 'Servings Used']];
  state.dinners.forEach(meal => {
    (meal.ingredients || []).forEach(ing => {
      const invItem = state.inventory.find(i => i.id === ing.itemId);
      if (invItem) {
        miRows.push([meal.name, invItem.name, ing.amount]);
      }
    });
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(miRows), 'Meal Ingredients');

  XLSX.writeFile(wb, `ShoppingList-export-v${APP_VERSION}-${toDateKey(new Date())}.xlsx`);
  showToast('Exported 3-tab Excel (.xlsx) workbook!');
};

// Upgrade Import Excel (.xlsx) to accept either Dinners or Meals tab and read optional CODE column
handleImportXlsx = function(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (typeof XLSX === 'undefined') {
    showToast('Excel reader unavailable offline. Use JSON backup instead.');
    return;
  }
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array', cellDates: true });
      const parsed = { inventory: [], dinners: [], calendar: {}, links: [] };

      // Helper: case-insensitive sheet lookup
      const findSheet = names => {
        for (const target of names) {
          const match = wb.SheetNames.find(s => s.trim().toLowerCase() === target.toLowerCase());
          if (match) return wb.Sheets[match];
        }
        return null;
      };

      // 1. Parse Inventory tab
      const invSheet = findSheet(['Inventory']);
      if (invSheet) {
        const invRows = XLSX.utils.sheet_to_json(invSheet, { header: 1, defval: '' });
        for (let i = 1; i < invRows.length; i++) {
          const r = invRows[i];
          const name = String(r[0] || '').trim();
          if (!name) continue;
          const spp = parseFloat(r[4]) || 1;
          parsed.inventory.push({
            id: 'inv-x-' + i + '-' + Date.now(),
            name,
            category: String(r[1] || 'Other').trim(),
            store: String(r[2] || DEFAULT_STORES[0]).trim(),
            pkgSize: String(r[3] || '').trim(),
            servingsPerPkg: spp,
            qty: parseFloat(r[5]) || 0,
            unit: 'servings',
            warnThreshold: parseFloat(r[6]) || 2,
            critThreshold: parseFloat(r[7]) || 1,
            restockQty: spp
          });
        }
      }

      // 2. Parse Dinners OR Meals tab (including optional CODE column)
      const dinSheet = findSheet(['Dinners', 'Meals']);
      if (dinSheet) {
        const rows = XLSX.utils.sheet_to_json(dinSheet, { header: 1, defval: '' });
        const mealMap = {};
        const getMeal = (rawName, type, code) => {
          const clean = String(rawName || '').trim();
          if (!clean) return null;
          const k = clean.toLowerCase();
          const cleanCode = String(code || '').trim().toUpperCase().slice(0, 4);
          if (!mealMap[k]) {
            mealMap[k] = {
              id: 'meal-x-' + Object.keys(mealMap).length + '-' + Date.now(),
              name: clean,
              mealType: type || 'Dinner',
              code: cleanCode,
              notes: '',
              ingredients: []
            };
            parsed.dinners.push(mealMap[k]);
          } else if (cleanCode && !mealMap[k].code) {
            mealMap[k].code = cleanCode;
          }
          return mealMap[k];
        };

        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          const colItem = String(r[2] || '').trim();
          if (!colItem || colItem.toUpperCase() === 'ITEM') continue;
          const colDate = r[1];
          const colNote = String(r[3] || '').trim();
          const colType = String(r[4] || 'Dinner').trim() || 'Dinner';
          const colCode = String(r[5] || '').trim();
          const meal = getMeal(colItem, colType, colCode);
          if (meal && colDate) {
            const dt = new Date(colDate);
            if (!isNaN(dt.getTime())) {
              parsed.calendar[toDateKey(dt)] = { dinnerId: meal.id, cooked: false, note: colNote };
            }
          }
        }
      }

      // 3. Parse Meal Ingredients tab
      const miSheet = findSheet(['Meal Ingredients']);
      if (miSheet) {
        const miRows = XLSX.utils.sheet_to_json(miSheet, { header: 1, defval: '' });
        for (let i = 1; i < miRows.length; i++) {
          const r = miRows[i];
          const mealName = String(r[0] || '').trim();
          const ingName = String(r[1] || '').trim();
          const amt = parseFloat(r[2]) || 1;
          if (mealName && ingName) {
            parsed.links.push({ mealName, ingName, amount: amt });
          }
        }
      }

      pendingXlsxData = parsed;
      document.getElementById('importPreviewSummary').innerHTML =
        `<strong>Found in workbook:</strong><br/>` +
        `&bull; ${parsed.inventory.length} inventory item(s)<br/>` +
        `&bull; ${parsed.dinners.length} meal(s)<br/>` +
        `&bull; ${Object.keys(parsed.calendar).length} calendar date(s)<br/>` +
        `&bull; ${parsed.links.length} ingredient link(s)`;

      closeModal('settingsModal');
      openModal('importChoiceModal');
    } catch (err) {
      showToast('Could not parse Excel workbook.');
    }
  };
  reader.readAsArrayBuffer(file);
  e.target.value = '';
};

// Preserve meal.code when merging Excel imports
const _origCommitXlsxImport = commitXlsxImport;
commitXlsxImport = function(mode) {
  const incomingCodes = {};
  if (pendingXlsxData && Array.isArray(pendingXlsxData.dinners)) {
    pendingXlsxData.dinners.forEach(d => {
      if (d.code) incomingCodes[d.name.toLowerCase()] = d.code;
    });
  }
  _origCommitXlsxImport(mode);
  if (Object.keys(incomingCodes).length > 0) {
    state.dinners.forEach(d => {
      const c = incomingCodes[d.name.toLowerCase()];
      if (c) d.code = c;
    });
    saveState();
    renderAll();
  }
};

// ==========================================
// v7 ENHANCEMENTS: MANUAL-ONLY UPDATE BANNER (NO AUTO-UPDATE)
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  const dismissBtn = document.getElementById('dismissUpdateBtn');
  if (dismissBtn) {
    dismissBtn.addEventListener('click', () => {
      document.getElementById('updateBanner').classList.add('hidden');
      showToast(`Update dismissed. Staying on v${getLocalAppVersion()}.`);
    });
  }

  // Listen for a waiting service worker without auto-reloading
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistration().then(reg => {
      if (!reg) return;
      if (reg.waiting) {
        checkGitHubForUpdate(false);
      }
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            checkGitHubForUpdate(false);
          }
        });
      });
    }).catch(() => {});
  }
});

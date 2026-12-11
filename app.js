/* Shopping List PWA - v2 */
const STORAGE_KEY = 'shopping_list_pwa_v1';
const APP_VERSION = '2';

const DEFAULT_STORES = ["Trader Joe's", "Walmart", "Fred Meyer", "Costco"];

const STARTER_INVENTORY = [
  {
    id: 'inv-1',
    name: 'Organic Grass-Fed Ground Beef',
    category: 'Proteins',
    store: 'Costco',
    qty: 4,
    unit: 'lbs',
    warnThreshold: 2,
    critThreshold: 1,
    restockQty: 5
  },
  {
    id: 'inv-2',
    name: 'Organic Chicken Breast',
    category: 'Proteins',
    store: 'Costco',
    qty: 3.5,
    unit: 'lbs',
    warnThreshold: 2,
    critThreshold: 1,
    restockQty: 4
  },
  {
    id: 'inv-3',
    name: 'Organic Jasmine Rice',
    category: 'Grains & Pasta',
    store: "Trader Joe's",
    qty: 6,
    unit: 'cups',
    warnThreshold: 3,
    critThreshold: 1.5,
    restockQty: 8
  },
  {
    id: 'inv-4',
    name: 'Organic Romaine Lettuce',
    category: 'Produce',
    store: 'Fred Meyer',
    qty: 2,
    unit: 'heads',
    warnThreshold: 2,
    critThreshold: 1,
    restockQty: 3
  },
  {
    id: 'inv-5',
    name: 'Organic Sweet Onions',
    category: 'Produce',
    store: 'Walmart',
    qty: 1,
    unit: 'whole',
    warnThreshold: 2,
    critThreshold: 1,
    restockQty: 4
  },
  {
    id: 'inv-6',
    name: 'Organic Marinara Sauce',
    category: 'Pantry & Sauces',
    store: "Trader Joe's",
    qty: 2,
    unit: 'jars',
    warnThreshold: 2,
    critThreshold: 1,
    restockQty: 3
  }
];

const STARTER_DINNERS = [
  {
    id: 'din-1',
    name: 'Herb Chicken with Jasmine Rice & Romaine Salad',
    notes: 'Season chicken with granulated salt & garlic; serve over warm Jasmine rice.',
    ingredients: [
      { itemId: 'inv-2', amount: 1 },
      { itemId: 'inv-3', amount: 1.5 },
      { itemId: 'inv-4', amount: 1 }
    ]
  },
  {
    id: 'din-2',
    name: 'Savory Beef & Tomato Skillet',
    notes: 'Brown grass-fed ground beef with diced onion and simmer in marinara.',
    ingredients: [
      { itemId: 'inv-1', amount: 1 },
      { itemId: 'inv-5', amount: 1 },
      { itemId: 'inv-6', amount: 1 }
    ]
  }
];

let state = {
  version: APP_VERSION,
  darkMode: false,
  stores: [...DEFAULT_STORES],
  inventory: [],
  dinners: [],
  calendar: {}, // { 'YYYY-MM-DD': { dinnerId: string, cooked: boolean } }
  manualShopping: [], // { id, name, store, qty, checked }
  checkedAutoIds: {} // { itemId: true }
};

let currentCalendarDate = new Date();
let activeStoreFilter = 'ALL';

// Initialization
document.addEventListener('DOMContentLoaded', () => {
  loadState();
  registerServiceWorker();
  bindEvents();
  applyTheme();
  populateStoreSelects();
  renderAll();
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
        stores: parsed.stores && parsed.stores.length ? parsed.stores : [...DEFAULT_STORES]
      };
    } else {
      state.inventory = JSON.parse(JSON.stringify(STARTER_INVENTORY));
      state.dinners = JSON.parse(JSON.stringify(STARTER_DINNERS));
      saveState();
    }
  } catch (e) {
    state.inventory = JSON.parse(JSON.stringify(STARTER_INVENTORY));
    state.dinners = JSON.parse(JSON.stringify(STARTER_DINNERS));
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

// Theme
function applyTheme() {
  document.body.classList.toggle('dark-mode', !!state.darkMode);
  document.getElementById('themeToggleBtn').textContent = state.darkMode ? '☀️' : '🌙';
}

// Event Bindings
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

  // Theme & Settings
  document.getElementById('themeToggleBtn').addEventListener('click', () => {
    state.darkMode = !state.darkMode;
    saveState();
    applyTheme();
  });

  document.getElementById('settingsBtn').addEventListener('click', () => {
    renderStoreChips();
    openModal('settingsModal');
  });

  // Modal Close Buttons
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });

  // Inventory Filters & Add
  document.getElementById('invSearchInput').addEventListener('input', renderInventory);
  document.getElementById('invCategoryFilter').addEventListener('change', renderInventory);
  document.getElementById('invStoreFilter').addEventListener('change', renderInventory);
  document.getElementById('invStatusFilter').addEventListener('change', renderInventory);

  document.getElementById('addInventoryBtn').addEventListener('click', () => openInventoryModal());
  document.getElementById('inventoryForm').addEventListener('submit', handleSaveInventory);

  // Dinners Search & Add
  document.getElementById('dinnerSearchInput').addEventListener('input', renderDinners);
  document.getElementById('addDinnerBtn').addEventListener('click', () => openDinnerModal());
  document.getElementById('addIngredientRowBtn').addEventListener('click', () => appendIngredientRow());
  document.getElementById('dinnerForm').addEventListener('submit', handleSaveDinner);

  // Calendar Navigation & Modal Actions
  document.getElementById('prevMonthBtn').addEventListener('click', () => {
    currentCalendarDate.setMonth(currentCalendarDate.getMonth() - 1);
    renderCalendar();
  });
  document.getElementById('nextMonthBtn').addEventListener('click', () => {
    currentCalendarDate.setMonth(currentCalendarDate.getMonth() + 1);
    renderCalendar();
  });

  document.getElementById('dayDinnerSelect').addEventListener('change', updateDayPreview);
  document.getElementById('saveDayPlanBtn').addEventListener('click', handleSaveDayPlan);
  document.getElementById('makeDinnerDeductBtn').addEventListener('click', handleMakeDinnerDeduct);
  document.getElementById('clearDayPlanBtn').addEventListener('click', handleClearDayPlan);

  // Shopping List Actions
  document.getElementById('addManualShopBtn').addEventListener('click', () => {
    document.getElementById('manualShopForm').reset();
    openModal('manualShopModal');
  });
  document.getElementById('manualShopForm').addEventListener('submit', handleSaveManualShop);
  document.getElementById('restockCheckedBtn').addEventListener('click', handleRestockChecked);

  // Settings Actions
  document.getElementById('addStoreBtn').addEventListener('click', handleAddStore);
  document.getElementById('exportJsonBtn').addEventListener('click', handleExportJson);
  document.getElementById('importJsonInput').addEventListener('change', handleImportJson);
  document.getElementById('resetSampleDataBtn').addEventListener('click', handleResetSampleData);
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function populateStoreSelects() {
  const selects = ['invStore', 'manualItemStore'];
  selects.forEach(selId => {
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
  if (lowItems.length > 0) {
    badgeLow.textContent = lowItems.length;
    badgeLow.classList.remove('hidden');
  } else {
    badgeLow.classList.add('hidden');
  }

  const totalShop = lowItems.length + state.manualShopping.length;
  const badgeShop = document.getElementById('badgeShopCount');
  if (totalShop > 0) {
    badgeShop.textContent = totalShop;
    badgeShop.classList.remove('hidden');
  } else {
    badgeShop.classList.add('hidden');
  }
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

  // Sort Critical first, then Warning, then Good
  const order = { CRITICAL: 0, WARNING: 1, GOOD: 2 };
  filtered.sort((a, b) => order[getStockStatus(a)] - order[getStockStatus(b)] || a.name.localeCompare(b.name));

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">No food items match your filters. Click <strong>+ Add Food Item</strong> to build your pantry.</div>`;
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
            <button class="step-btn" onclick="adjustQty('${item.id}', -0.5)" title="Decrease 0.5">&minus;</button>
            <button class="step-btn" onclick="adjustQty('${item.id}', 0.5)" title="Increase 0.5">+</button>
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
  const form = document.getElementById('inventoryForm');
  form.reset();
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
  showToast(`Saved "${entry.name}" to inventory`);
}

window.deleteInventoryItem = function(id) {
  const item = state.inventory.find(i => i.id === id);
  if (!item) return;
  if (!confirm(`Delete "${item.name}" from inventory?`)) return;
  state.inventory = state.inventory.filter(i => i.id !== id);
  // Also remove references from dinners
  state.dinners.forEach(d => {
    d.ingredients = d.ingredients.filter(ing => ing.itemId !== id);
  });
  saveState();
  renderAll();
  showToast(`Removed "${item.name}"`);
};

// ==========================================
// TAB 2: DINNERS (PULL-DOWN FROM INVENTORY)
// ==========================================
function renderDinners() {
  const search = document.getElementById('dinnerSearchInput').value.trim().toLowerCase();
  const container = document.getElementById('dinnersList');
  const filtered = state.dinners.filter(d => !search || d.name.toLowerCase().includes(search));

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">No dinners created yet. Click <strong>+ Create Dinner</strong> and pick ingredients from your inventory pull-down menu.</div>`;
    return;
  }

  container.innerHTML = filtered.map(dinner => {
    const ingHtml = dinner.ingredients.map(ing => {
      const invItem = state.inventory.find(i => i.id === ing.itemId);
      if (!invItem) return `<li class="dinner-ing-item shortage"><span>Missing inventory item</span><span>${ing.amount}</span></li>`;
      const hasEnough = invItem.qty >= ing.amount;
      return `
        <li class="dinner-ing-item ${hasEnough ? '' : 'shortage'}">
          <span>${escapeHtml(invItem.name)}</span>
          <span>Need ${formatNum(ing.amount)} ${escapeHtml(invItem.unit)} (Have ${formatNum(invItem.qty)})</span>
        </li>
      `;
    }).join('');

    return `
      <article class="item-card">
        <div>
          <div class="card-title">${escapeHtml(dinner.name)}</div>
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
  if (state.inventory.length === 0) {
    showToast('Add at least one food item to Inventory first!');
    return;
  }
  document.getElementById('dinnerForm').reset();
  document.getElementById('dinnerId').value = id || '';
  document.getElementById('dinnerModalTitle').textContent = id ? 'Edit Dinner' : 'Create Dinner';
  const rowsContainer = document.getElementById('ingredientRowsContainer');
  rowsContainer.innerHTML = '';

  if (id) {
    const dinner = state.dinners.find(d => d.id === id);
    if (dinner) {
      document.getElementById('dinnerName').value = dinner.name;
      document.getElementById('dinnerNotes').value = dinner.notes || '';
      dinner.ingredients.forEach(ing => appendIngredientRow(ing.itemId, ing.amount));
    }
  } else {
    appendIngredientRow();
    appendIngredientRow();
  }
  openModal('dinnerModal');
};

function appendIngredientRow(selectedItemId = '', amount = 1) {
  const rowsContainer = document.getElementById('ingredientRowsContainer');
  const row = document.createElement('div');
  row.className = 'ing-builder-row';

  const sortedInv = [...state.inventory].sort((a, b) => a.name.localeCompare(b.name));
  const optionsHtml = sortedInv.map(item =>
    `<option value="${item.id}" ${item.id === selectedItemId ? 'selected' : ''}>${escapeHtml(item.name)} (${escapeHtml(item.unit)} - ${formatNum(item.qty)} left)</option>`
  ).join('');

  row.innerHTML = `
    <select class="select-field ing-item-select" required>
      ${optionsHtml}
    </select>
    <input type="number" class="input-field ing-amount-input" step="0.25" min="0.1" value="${amount}" required placeholder="Qty" />
    <button type="button" class="btn btn-sm btn-danger-outline remove-ing-btn" title="Remove">&times;</button>
  `;

  row.querySelector('.remove-ing-btn').addEventListener('click', () => {
    if (rowsContainer.children.length > 1) {
      row.remove();
    } else {
      showToast('A dinner needs at least one ingredient.');
    }
  });

  rowsContainer.appendChild(row);
}

function handleSaveDinner(e) {
  e.preventDefault();
  const id = document.getElementById('dinnerId').value;
  const rows = document.querySelectorAll('#ingredientRowsContainer .ing-builder-row');
  const ingredients = [];

  rows.forEach(row => {
    const itemId = row.querySelector('.ing-item-select').value;
    const amount = parseFloat(row.querySelector('.ing-amount-input').value) || 0;
    if (itemId && amount > 0) {
      // Combine duplicates if same item picked twice
      const existing = ingredients.find(i => i.itemId === itemId);
      if (existing) {
        existing.amount += amount;
      } else {
        ingredients.push({ itemId, amount });
      }
    }
  });

  if (ingredients.length === 0) {
    showToast('Please select at least one ingredient.');
    return;
  }

  const entry = {
    id: id || 'din-' + Date.now(),
    name: document.getElementById('dinnerName').value.trim(),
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
  showToast(`Saved dinner "${entry.name}"`);
}

window.deleteDinner = function(id) {
  const dinner = state.dinners.find(d => d.id === id);
  if (!dinner) return;
  if (!confirm(`Delete dinner "${dinner.name}"?`)) return;
  state.dinners = state.dinners.filter(d => d.id !== id);
  // Clear from calendar entries
  Object.keys(state.calendar).forEach(dateKey => {
    if (state.calendar[dateKey].dinnerId === id) {
      delete state.calendar[dateKey];
    }
  });
  saveState();
  renderAll();
  showToast(`Deleted "${dinner.name}"`);
};

window.quickCookDinner = function(dinnerId) {
  const dinner = state.dinners.find(d => d.id === dinnerId);
  if (!dinner) return;
  deductDinnerIngredients(dinner);
  saveState();
  renderAll();
  showToast(`Cooked "${dinner.name}" & deducted ingredients!`);
};

function deductDinnerIngredients(dinner) {
  dinner.ingredients.forEach(ing => {
    const item = state.inventory.find(i => i.id === ing.itemId);
    if (item) {
      item.qty = Math.max(0, Math.round((item.qty - ing.amount) * 100) / 100);
    }
  });
}

// ==========================================
// TAB 3: MONTHLY CALENDAR
// ==========================================
function renderCalendar() {
  const year = currentCalendarDate.getFullYear();
  const month = currentCalendarDate.getMonth();
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  document.getElementById('calendarMonthLabel').textContent = `${monthNames[month]} ${year}`;

  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = toDateKey(new Date());

  const grid = document.getElementById('calendarGrid');
  let html = '';

  for (let i = 0; i < firstDayOfWeek; i++) {
    html += `<div class="cal-day empty"></div>`;
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const plan = state.calendar[dateKey];
    const dinner = plan ? state.dinners.find(d => d.id === plan.dinnerId) : null;
    const isToday = dateKey === todayStr;

    html += `
      <div class="cal-day ${isToday ? 'today' : ''}" onclick="openDayModal('${dateKey}')">
        <div class="cal-day-num">${day}</div>
        ${dinner ? `<div class="cal-meal-pill ${plan.cooked ? 'cooked' : ''}">${plan.cooked ? '✅ ' : ''}${escapeHtml(dinner.name)}</div>` : ''}
      </div>
    `;
  }

  grid.innerHTML = html;
}

window.openDayModal = function(dateKey) {
  if (state.dinners.length === 0) {
    showToast('Create a dinner on the Dinners tab first!');
    return;
  }
  document.getElementById('selectedDateKey').value = dateKey;
  document.getElementById('dayModalTitle').textContent = `Dinner for ${dateKey}`;

  const select = document.getElementById('dayDinnerSelect');
  select.innerHTML = state.dinners.map(d =>
    `<option value="${d.id}">${escapeHtml(d.name)}</option>`
  ).join('');

  const plan = state.calendar[dateKey];
  const banner = document.getElementById('dayStatusBanner');
  if (plan && plan.dinnerId) {
    select.value = plan.dinnerId;
    if (plan.cooked) {
      banner.textContent = '✅ Marked as Made — Inventory was already deducted for this day.';
      banner.className = 'status-banner cooked';
    } else {
      banner.classList.add('hidden');
    }
  } else {
    banner.classList.add('hidden');
  }

  updateDayPreview();
  openModal('dayModal');
};

function updateDayPreview() {
  const dinnerId = document.getElementById('dayDinnerSelect').value;
  const dinner = state.dinners.find(d => d.id === dinnerId);
  const preview = document.getElementById('dayDinnerPreview');
  if (!dinner) {
    preview.classList.add('hidden');
    return;
  }

  const lines = dinner.ingredients.map(ing => {
    const item = state.inventory.find(i => i.id === ing.itemId);
    if (!item) return `<li>Unknown item (${ing.amount})</li>`;
    return `<li><strong>${escapeHtml(item.name)}</strong>: uses ${formatNum(ing.amount)} ${escapeHtml(item.unit)} (in stock: ${formatNum(item.qty)})</li>`;
  }).join('');

  preview.innerHTML = `<strong>Ingredients to Deduct:</strong><ul style="margin-left:1.1rem; margin-top:0.3rem;">${lines}</ul>`;
  preview.classList.remove('hidden');
}

function handleSaveDayPlan() {
  const dateKey = document.getElementById('selectedDateKey').value;
  const dinnerId = document.getElementById('dayDinnerSelect').value;
  const existing = state.calendar[dateKey];
  state.calendar[dateKey] = {
    dinnerId,
    cooked: existing && existing.dinnerId === dinnerId ? existing.cooked : false
  };
  saveState();
  closeModal('dayModal');
  renderCalendar();
  showToast(`Planned dinner for ${dateKey}`);
}

function handleMakeDinnerDeduct() {
  const dateKey = document.getElementById('selectedDateKey').value;
  const dinnerId = document.getElementById('dayDinnerSelect').value;
  const dinner = state.dinners.find(d => d.id === dinnerId);
  if (!dinner) return;

  const existing = state.calendar[dateKey];
  if (existing && existing.cooked && existing.dinnerId === dinnerId) {
    if (!confirm('This dinner was already marked cooked for this day. Deduct ingredients again?')) return;
  }

  deductDinnerIngredients(dinner);
  state.calendar[dateKey] = { dinnerId, cooked: true };
  saveState();
  closeModal('dayModal');
  renderAll();
  showToast(`Made "${dinner.name}" & deducted inventory!`);
}

function handleClearDayPlan() {
  const dateKey = document.getElementById('selectedDateKey').value;
  delete state.calendar[dateKey];
  saveState();
  closeModal('dayModal');
  renderCalendar();
  showToast(`Cleared dinner for ${dateKey}`);
}

// ==========================================
// TAB 4: SHOPPING LIST BY STORE
// ==========================================
function renderShoppingList() {
  const container = document.getElementById('shoppingListContainer');
  const storesToShow = activeStoreFilter === 'ALL' ? state.stores : [activeStoreFilter];

  let totalRenderedItems = 0;
  let sectionsHtml = '';

  storesToShow.forEach(storeName => {
    const autoItems = state.inventory.filter(item => item.store === storeName && getStockStatus(item) !== 'GOOD');
    const manualItems = state.manualShopping.filter(m => m.store === storeName);

    if (autoItems.length === 0 && manualItems.length === 0) return;
    totalRenderedItems += autoItems.length + manualItems.length;

    // Sort critical before warning
    autoItems.sort((a, b) => (getStockStatus(a) === 'CRITICAL' ? -1 : 1));

    const autoRowsHtml = autoItems.map(item => {
      const st = getStockStatus(item);
      const isCrit = st === 'CRITICAL';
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

    const manualRowsHtml = manualItems.map(m => `
      <div class="shop-row">
        <div class="shop-row-left">
          <input type="checkbox" class="shop-checkbox" ${m.checked ? 'checked' : ''} onchange="toggleManualShopCheck('${m.id}', this.checked)" />
          <div>
            <div><strong>${escapeHtml(m.name)}</strong></div>
            <div class="card-meta">Extra item &bull; Qty: ${escapeHtml(m.qty)}</div>
          </div>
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
        ${autoRowsHtml}
        ${manualRowsHtml}
      </section>
    `;
  });

  if (totalRenderedItems === 0) {
    container.innerHTML = `<div class="empty-state">🎉 Nothing needed right now for ${activeStoreFilter === 'ALL' ? 'any store' : escapeHtml(activeStoreFilter)}! Items automatically appear here when they hit your Warning or Urgent thresholds.</div>`;
  } else {
    container.innerHTML = sectionsHtml;
  }
}

window.toggleAutoShopCheck = function(itemId, isChecked) {
  if (isChecked) {
    state.checkedAutoIds[itemId] = true;
  } else {
    delete state.checkedAutoIds[itemId];
  }
  saveState();
};

window.toggleManualShopCheck = function(id, isChecked) {
  const item = state.manualShopping.find(m => m.id === id);
  if (item) item.checked = isChecked;
  saveState();
};

window.deleteManualShop = function(id) {
  state.manualShopping = state.manualShopping.filter(m => m.id !== id);
  saveState();
  renderAll();
};

function handleSaveManualShop(e) {
  e.preventDefault();
  const entry = {
    id: 'man-' + Date.now(),
    name: document.getElementById('manualItemName').value.trim(),
    store: document.getElementById('manualItemStore').value,
    qty: document.getElementById('manualItemQty').value.trim() || '1',
    checked: false
  };
  state.manualShopping.push(entry);
  saveState();
  closeModal('manualShopModal');
  renderAll();
  showToast(`Added "${entry.name}" to ${entry.store}`);
}

function handleRestockChecked() {
  const checkedIds = Object.keys(state.checkedAutoIds);
  const checkedManualCount = state.manualShopping.filter(m => m.checked).length;

  if (checkedIds.length === 0 && checkedManualCount === 0) {
    showToast('Check off items you purchased first!');
    return;
  }

  checkedIds.forEach(id => {
    const item = state.inventory.find(i => i.id === id);
    if (item) {
      item.qty = Math.round((item.qty + (item.restockQty || 1)) * 100) / 100;
    }
  });

  state.checkedAutoIds = {};
  state.manualShopping = state.manualShopping.filter(m => !m.checked);
  saveState();
  renderAll();
  showToast('Restocked checked items into your inventory!');
}

// ==========================================
// SETTINGS, STORES & JSON BACKUP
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
  const input = document.getElementById('newStoreInput');
  const val = input.value.trim();
  if (!val) return;
  if (state.stores.some(s => s.toLowerCase() === val.toLowerCase())) {
    showToast('Store already exists.');
    return;
  }
  state.stores.push(val);
  input.value = '';
  saveState();
  populateStoreSelects();
  renderStoreChips();
  showToast(`Added store "${val}"`);
}

window.removeStore = function(storeName) {
  if (state.stores.length <= 1) return;
  state.stores = state.stores.filter(s => s !== storeName);
  const fallback = state.stores[0];
  state.inventory.forEach(i => { if (i.store === storeName) i.store = fallback; });
  state.manualShopping.forEach(m => { if (m.store === storeName) m.store = fallback; });
  if (activeStoreFilter === storeName) activeStoreFilter = 'ALL';
  saveState();
  populateStoreSelects();
  renderStoreChips();
  renderAll();
};

function handleExportJson() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `shopping-list-backup-v${APP_VERSION}-${toDateKey(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Exported JSON backup');
}

function handleImportJson(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const imported = JSON.parse(ev.target.result);
      if (!Array.isArray(imported.inventory) || !Array.isArray(imported.dinners)) {
        throw new Error('Invalid backup structure');
      }
      state = {
        ...state,
        ...imported,
        stores: imported.stores && imported.stores.length ? imported.stores : [...DEFAULT_STORES]
      };
      saveState();
      populateStoreSelects();
      applyTheme();
      renderAll();
      closeModal('settingsModal');
      showToast('Backup restored successfully!');
    } catch (err) {
      showToast('Invalid JSON backup file.');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
}

function handleResetSampleData() {
  if (!confirm('Reset pantry and dinners back to starter sample data?')) return;
  state.inventory = JSON.parse(JSON.stringify(STARTER_INVENTORY));
  state.dinners = JSON.parse(JSON.stringify(STARTER_DINNERS));
  state.calendar = {};
  state.manualShopping = [];
  state.checkedAutoIds = {};
  saveState();
  renderAll();
  closeModal('settingsModal');
  showToast('Starter data loaded');
}

// Helpers
function toDateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatNum(n) {
  return Number.isInteger(n) ? n : parseFloat(n.toFixed(2));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ==========================================
// GITHUB VERSION CHECKER & IN-APP UPDATER
// ==========================================
let availableRemoteVersion = null;
let pendingServiceWorker = null;

function getLocalAppVersion() {
  const meta = document.getElementById('app-version-meta');
  if (meta && meta.content) return meta.content.trim();
  const bodyVer = document.body.getAttribute('data-app-version');
  return (bodyVer || APP_VERSION).trim();
}

function compareVersions(remoteVer, localVer) {
  const rParts = String(remoteVer).split('.').map(n => parseInt(n, 10) || 0);
  const lParts = String(localVer).split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(rParts.length, lParts.length);
  for (let i = 0; i < len; i++) {
    const r = rParts[i] ?? 0;
    const l = lParts[i] ?? 0;
    if (r > l) return 1;
    if (r < l) return -1;
  }
  return 0;
}

function extractVersionFromHtml(htmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlText, 'text/html');
  const metaEl = doc.querySelector('#app-version-meta, meta[name="app-version"]');
  if (metaEl && metaEl.getAttribute('content')) {
    return metaEl.getAttribute('content').trim();
  }
  const titleEl = doc.querySelector('#app-title');
  if (titleEl && titleEl.getAttribute('data-app-version')) {
    return titleEl.getAttribute('data-app-version').trim();
  }
  const bodyEl = doc.querySelector('body[data-app-version]');
  if (bodyEl && bodyEl.getAttribute('data-app-version')) {
    return bodyEl.getAttribute('data-app-version').trim();
  }
  const match = htmlText.match(/name=["']app-version["']\s+content=["']([^"']+)["']/i) ||
                htmlText.match(/data-app-version=["']([^"']+)["']/i);
  return match ? match[1].trim() : null;
}

async function checkGitHubForUpdate(manualTrigger = false) {
  const localVer = getLocalAppVersion();
  const verLabel = document.getElementById('settingsInstalledVersion');
  if (verLabel) verLabel.textContent = 'v' + localVer;

  try {
    const cacheBustUrl = `./index.html?_vcheck=${Date.now()}`;
    const res = await fetch(cacheBustUrl, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const htmlText = await res.text();
    const remoteVer = extractVersionFromHtml(htmlText);

    if (!remoteVer) {
      if (manualTrigger) showToast('Could not read version tag in index.html');
      return;
    }

    if (compareVersions(remoteVer, localVer) > 0) {
      availableRemoteVersion = remoteVer;
      const msgEl = document.getElementById('updateBannerMessage');
      if (msgEl) {
        msgEl.textContent = `Version v${remoteVer} is available on GitHub (you are on v${localVer}).`;
      }
      document.getElementById('updateBanner').classList.remove('hidden');
      if (manualTrigger) showToast(`Update v${remoteVer} found!`);
    } else if (manualTrigger) {
      showToast(`You already have the latest version (v${localVer}).`);
    }
  } catch (err) {
    if (manualTrigger) {
      showToast('Unable to check GitHub right now (offline or local file).');
    }
  }
}

async function applyInAppUpdate() {
  showToast('Updating Shopping List from GitHub...');
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        await reg.update();
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  } catch (e) {
    // Continue to cache-busted reload
  }

  const target = availableRemoteVersion ? `?v=${encodeURIComponent(availableRemoteVersion)}&_reload=${Date.now()}` : `?_reload=${Date.now()}`;
  window.location.replace(`./index.html${target}`);
}

// Refund deduction helper for Calendar
window.refundDinnerIngredients = function(dinner) {
  dinner.ingredients.forEach(ing => {
    const item = state.inventory.find(i => i.id === ing.itemId);
    if (item) {
      item.qty = Math.round((item.qty + ing.amount) * 100) / 100;
    }
  });
};

// Patch openDayModal & handleRefund
(function enhanceDayModalAndUpdateBindings() {
  const origOpenDay = window.openDayModal;
  window.openDayModal = function(dateKey) {
    origOpenDay(dateKey);
    const plan = state.calendar[dateKey];
    const refundBtn = document.getElementById('refundDinnerBtn');
    if (plan && plan.cooked) {
      refundBtn.classList.remove('hidden');
    } else {
      refundBtn.classList.add('hidden');
    }
  };

  document.addEventListener('DOMContentLoaded', () => {
    const checkBtn = document.getElementById('checkUpdateBtn');
    if (checkBtn) checkBtn.addEventListener('click', () => checkGitHubForUpdate(true));

    const settingsCheckBtn = document.getElementById('settingsCheckUpdateBtn');
    if (settingsCheckBtn) settingsCheckBtn.addEventListener('click', () => checkGitHubForUpdate(true));

    const applyBtn = document.getElementById('applyUpdateBtn');
    if (applyBtn) applyBtn.addEventListener('click', applyInAppUpdate);

    const dismissBtn = document.getElementById('dismissUpdateBtn');
    if (dismissBtn) dismissBtn.addEventListener('click', () => {
      document.getElementById('updateBanner').classList.add('hidden');
    });

    const refundBtn = document.getElementById('refundDinnerBtn');
    if (refundBtn) refundBtn.addEventListener('click', () => {
      const dateKey = document.getElementById('selectedDateKey').value;
      const plan = state.calendar[dateKey];
      if (!plan || !plan.cooked) return;
      const dinner = state.dinners.find(d => d.id === plan.dinnerId);
      if (dinner) {
        window.refundDinnerIngredients(dinner);
      }
      plan.cooked = false;
      saveState();
      closeModal('dayModal');
      renderAll();
      showToast('Un-marked cooked & refunded ingredients to inventory!');
    });

    // Automatically check GitHub shortly after load
    setTimeout(() => checkGitHubForUpdate(false), 600);
  });
})();

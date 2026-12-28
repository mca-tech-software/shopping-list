(() => {
  'use strict';

  const APP_VERSION = 'v9';
  const STORAGE_KEY = 'shopping_list_pwa_v1';
  const DEFAULT_STORES = ['Costco', "Trader Joe's", 'Fred Meyer', 'Walmart', 'Other'];
  const DEFAULT_CATEGORIES = [
    'Pantry & Sauces',
    'Grains & Pasta',
    'Dairy & Refrigerated',
    'Proteins',
    'Produce',
    'Frozen',
    'Other'
  ];

  // ---------- State ----------
  let state = loadState();
  let activeTab = 'shopping';
  let activeShopStore = 'All';
  let collapsedStores = {};
  let shopChecked = {};      // key -> boolean
  let shopPkgCounts = {};    // key -> integer >= 1 (package/item counter)
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth();
  let activeDayIso = null;
  let excelImportMode = 'merge';
  let swRegistration = null;
  let activeRecognition = null;
  let activeMicBtn = null;
  let toastTimer = null;

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function defaultState() {
    return {
      version: APP_VERSION,
      theme: 'light',
      inventory: [],
      meals: [],
      schedule: [],   // { id, date: 'YYYY-MM-DD', mealId, mealName, code, cooked: false }
      extraItems: []  // { id, name, store, qty, notes }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      const merged = {
        ...base,
        ...parsed,
        inventory: Array.isArray(parsed.inventory) ? parsed.inventory.map(normalizeInvItem) : [],
        meals: Array.isArray(parsed.meals) ? parsed.meals.map(normalizeMeal) : [],
        schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
        extraItems: Array.isArray(parsed.extraItems) ? parsed.extraItems.map(normalizeExtra) : []
      };
      return merged;
    } catch (e) {
      console.error('Failed to load state:', e);
      return defaultState();
    }
  }

  function normalizeInvItem(item) {
    return {
      id: item.id || uid('inv'),
      name: String(item.name || item.item || '').trim(),
      category: String(item.category || 'Other').trim() || 'Other',
      store: String(item.store || 'Other').trim() || 'Other',
      packageSize: String(item.packageSize || '').trim(),
      unit: String(item.unit || 'servings').trim() || 'servings',
      servingsPerPackage: Math.max(0.25, toNum(item.servingsPerPackage ?? item.restockAmount, 1)),
      currentServings: Math.max(0, toNum(item.currentServings, 0)),
      warnThreshold: Math.max(0, toNum(item.warnThreshold, 1)),
      urgentThreshold: Math.max(0, toNum(item.urgentThreshold, 0)),
      notes: String(item.notes || item.photoNotes || '').trim()
    };
  }

  function normalizeMeal(m) {
    return {
      id: m.id || uid('meal'),
      name: String(m.name || '').trim(),
      mealType: String(m.mealType || 'Dinner').trim() || 'Dinner',
      code: String(m.code || autoCode(m.name || '')).trim().toUpperCase(),
      notes: String(m.notes || '').trim(),
      ingredients: Array.isArray(m.ingredients)
        ? m.ingredients.map((ing) => ({
            ingredientName: String(ing.ingredientName || ing.name || '').trim(),
            servingsUsed: Math.max(0.25, toNum(ing.servingsUsed, 1))
          })).filter((ing) => ing.ingredientName)
        : []
    };
  }

  function normalizeExtra(ex) {
    return {
      id: ex.id || uid('ext'),
      name: String(ex.name || '').trim(),
      store: String(ex.store || 'Other').trim() || 'Other',
      qty: Math.max(1, Math.round(toNum(ex.qty, 1))),
      notes: String(ex.notes || '').trim()
    };
  }

  function saveState() {
    state.version = APP_VERSION;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function toNum(v, fallback = 0) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function fmtNum(n) {
    const rounded = Math.round(n * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded);
  }

  function autoCode(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 'ML';
    if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
    return words.slice(0, 4).map((w) => w[0]).join('').toUpperCase();
  }

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg, duration = 2600) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
  }

  // ---------- Status Helpers ----------
  function getItemStatus(item) {
    if (item.currentServings <= item.urgentThreshold) return 'urgent';
    if (item.currentServings <= item.warnThreshold) return 'warn';
    return 'ok';
  }

  function getAllStores() {
    const set = new Set(DEFAULT_STORES);
    state.inventory.forEach((i) => i.store && set.add(i.store));
    state.extraItems.forEach((e) => e.store && set.add(e.store));
    return Array.from(set);
  }

  function getAllCategories() {
    const set = new Set(DEFAULT_CATEGORIES);
    state.inventory.forEach((i) => i.category && set.add(i.category));
    return Array.from(set);
  }


  // ---------- Modal Floating Scroll Arrows ----------
  function refreshModalScrollFabs(modalBackdrop) {
    if (!modalBackdrop || modalBackdrop.classList.contains('hidden')) return;
    const body = modalBackdrop.querySelector('.modal-body');
    const fabs = modalBackdrop.querySelector('.modal-scroll-fabs');
    if (!body || !fabs) return;
    requestAnimationFrame(() => {
      const canScroll = body.scrollHeight > body.clientHeight + 6;
      fabs.classList.toggle('hidden', !canScroll);
      body.classList.toggle('has-scroll-fabs', canScroll);
    });
  }

  function refreshAllOpenModalFabs() {
    document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(refreshModalScrollFabs);
  }

  // ---------- Theme ----------
  function applyTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    document.getElementById('btnThemeToggle').textContent = state.theme === 'dark' ? '☀️' : '🌙';
    saveState();
  }

  // ---------- Tabs ----------
  function switchTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
    });
    renderAll();
  }

  // ---------- Voice Dictation (Dedicated Mic, Suppresses Auto Keyboard) ----------
  function cleanTranscript(raw, mode) {
    let text = String(raw || '').trim().replace(/[.。]+$/, '').trim();
    if (!text) return '';
    if (mode === 'code') {
      return text.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8);
    }
    if (mode === 'lower') {
      return text.toLowerCase();
    }
    if (mode === 'title') {
      const minor = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
      return text
        .split(/\s+/)
        .map((w, idx) => {
          const lower = w.toLowerCase();
          if (idx > 0 && minor.has(lower)) return lower;
          return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join(' ');
    }
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function stopVoice() {
    if (activeRecognition) {
      try { activeRecognition.stop(); } catch (_) {}
      activeRecognition = null;
    }
    if (activeMicBtn) {
      activeMicBtn.classList.remove('listening');
      activeMicBtn = null;
    }
  }

  function startVoiceForButton(btn) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Voice dictation is not supported in this browser.');
      return;
    }

    // If tapping the currently listening mic, stop it
    if (activeMicBtn === btn) {
      stopVoice();
      return;
    }
    stopVoice();

    const targetId = btn.dataset.voiceTarget;
    const mode = btn.dataset.voiceMode || 'sentence';
    const input = document.getElementById(targetId);
    if (!input) return;

    // Deliberately do NOT focus the input so mobile/iPad suppresses the on-screen keyboard
    if (document.activeElement && document.activeElement.blur) {
      document.activeElement.blur();
    }

    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.continuous = false;

    activeRecognition = rec;
    activeMicBtn = btn;
    btn.classList.add('listening');

    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || '';
      const cleaned = cleanTranscript(spoken, mode);
      if (cleaned) {
        input.value = cleaned;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };

    rec.onerror = (event) => {
      if (event.error !== 'aborted' && event.error !== 'no-speech') {
        showToast(`Voice error: ${event.error}`);
      }
    };

    rec.onend = () => {
      stopVoice();
    };

    try {
      rec.start();
    } catch (e) {
      stopVoice();
      showToast('Could not start microphone.');
    }
  }

  // ---------- Render: Shopping List ----------
  function getShoppingEntries() {
    const entries = [];
    state.inventory.forEach((item) => {
      const status = getItemStatus(item);
      if (status === 'warn' || status === 'urgent') {
        const key = `inv:${item.id}`;
        if (!shopPkgCounts[key]) shopPkgCounts[key] = 1;
        entries.push({
          key,
          type: 'inventory',
          id: item.id,
          name: item.name,
          store: item.store || 'Other',
          status,
          packageSize: item.packageSize,
          unit: item.unit || 'servings',
          servingsPerPackage: item.servingsPerPackage,
          currentServings: item.currentServings,
          notes: item.notes
        });
      }
    });
    state.extraItems.forEach((ex) => {
      const key = `ext:${ex.id}`;
      if (!shopPkgCounts[key]) shopPkgCounts[key] = ex.qty || 1;
      entries.push({
        key,
        type: 'extra',
        id: ex.id,
        name: ex.name,
        store: ex.store || 'Other',
        status: 'extra',
        packageSize: ex.notes,
        unit: 'items',
        servingsPerPackage: 1,
        currentServings: 0,
        notes: ex.notes
      });
    });
    return entries;
  }

  function renderShoppingList() {
    const entries = getShoppingEntries();
    const badge = document.getElementById('shoppingBadge');
    badge.textContent = String(entries.length);
    badge.classList.toggle('hidden', entries.length === 0);

    const checkedTotal = entries.filter((e) => shopChecked[e.key]).length;
    document.getElementById('checkedCount').textContent = String(checkedTotal);

    // Store filter pills
    const storeCounts = { All: entries.length };
    const storeNames = new Set();
    entries.forEach((e) => {
      storeNames.add(e.store);
      storeCounts[e.store] = (storeCounts[e.store] || 0) + 1;
    });
    const orderedStores = ['All', ...Array.from(storeNames).sort()];
    if (!orderedStores.includes(activeShopStore)) activeShopStore = 'All';

    const pillsEl = document.getElementById('storeFilterPills');
    pillsEl.innerHTML = orderedStores
      .map(
        (st) =>
          `<button type="button" class="pill ${activeShopStore === st ? 'active' : ''}" data-shop-store="${escHtml(st)}">${escHtml(st)} (${storeCounts[st] || 0})</button>`
      )
      .join('');

    const container = document.getElementById('shoppingListContainer');
    const filtered = activeShopStore === 'All' ? entries : entries.filter((e) => e.store === activeShopStore);

    if (!filtered.length) {
      container.innerHTML = `<div class="empty-state">All stocked up! Items automatically appear here when inventory hits a Warn or Urgent threshold, or when you tap <strong>+ Add Extra Item</strong>.</div>`;
      return;
    }

    // Group by store
    const grouped = {};
    filtered.forEach((e) => {
      if (!grouped[e.store]) grouped[e.store] = [];
      grouped[e.store].push(e);
    });

    container.innerHTML = Object.keys(grouped)
      .sort()
      .map((store) => {
        const list = grouped[store].sort((a, b) => {
          const rank = { urgent: 0, warn: 1, extra: 2 };
          if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
          return a.name.localeCompare(b.name);
        });
        const isCollapsed = !!collapsedStores[store];
        const rowsHtml = list
          .map((e) => {
            const isChecked = !!shopChecked[e.key];
            const pkgCount = Math.max(1, shopPkgCounts[e.key] || 1);
            const totalAdd = pkgCount * e.servingsPerPackage;
            const statusBadge =
              e.status === 'urgent'
                ? `<span class="badge badge-urgent">Urgent</span>`
                : e.status === 'warn'
                ? `<span class="badge badge-warn">Low</span>`
                : `<span class="badge badge-neutral">Extra</span>`;

            const subLine =
              e.type === 'inventory'
                ? `Have ${fmtNum(e.currentServings)} ${escHtml(e.unit)}${e.packageSize ? ' • ' + escHtml(e.packageSize) : ''}`
                : e.notes
                ? escHtml(e.notes)
                : 'Manual extra item';

            const previewHtml =
              e.type === 'inventory'
                ? `<span class="restock-preview" title="Restock amount">${pkgCount} × ${fmtNum(e.servingsPerPackage)} = +${fmtNum(totalAdd)} ${escHtml(e.unit)}</span>`
                : `<span class="restock-preview">Qty: ${pkgCount}</span><button type="button" class="btn btn-secondary btn-sm" data-extra-edit="${escHtml(e.id)}">Edit</button>`;

            return `
              <div class="shop-row ${isChecked ? 'checked' : ''}">
                <label class="shop-left">
                  <input type="checkbox" class="shop-checkbox" data-shop-check="${escHtml(e.key)}" ${isChecked ? 'checked' : ''} />
                  <div>
                    <div class="shop-item-name">${escHtml(e.name)} ${statusBadge}</div>
                    <div class="shop-sub">${subLine}</div>
                  </div>
                </label>
                <div class="shop-right">
                  <div class="pkg-counter" aria-label="Packages to buy">
                    <button type="button" class="pkg-btn" data-pkg-dec="${escHtml(e.key)}" aria-label="Decrease count">−</button>
                    <span class="pkg-count">${pkgCount}</span>
                    <button type="button" class="pkg-btn" data-pkg-inc="${escHtml(e.key)}" aria-label="Increase count">+</button>
                  </div>
                  ${previewHtml}
                </div>
              </div>
            `;
          })
          .join('');

        return `
          <div class="store-section">
            <button type="button" class="store-header" data-toggle-store="${escHtml(store)}">
              <span>🏪 ${escHtml(store)} (${list.length})</span>
              <span>${isCollapsed ? '▸' : '▾'}</span>
            </button>
            <div class="store-body ${isCollapsed ? 'hidden' : ''}">
              ${rowsHtml}
            </div>
          </div>
        `;
      })
      .join('');
  }

  function restockCheckedItems() {
    const entries = getShoppingEntries();
    const checkedEntries = entries.filter((e) => shopChecked[e.key]);
    if (!checkedEntries.length) {
      showToast('Check off purchased items first.');
      return;
    }

    let invRestocked = 0;
    let extraCleared = 0;

    checkedEntries.forEach((e) => {
      const pkgCount = Math.max(1, shopPkgCounts[e.key] || 1);
      if (e.type === 'inventory') {
        const item = state.inventory.find((i) => i.id === e.id);
        if (item) {
          item.currentServings = Math.round((item.currentServings + pkgCount * item.servingsPerPackage) * 100) / 100;
          invRestocked++;
        }
      } else {
        state.extraItems = state.extraItems.filter((ex) => ex.id !== e.id);
        extraCleared++;
      }
      delete shopChecked[e.key];
      shopPkgCounts[e.key] = 1;
    });

    saveState();
    renderAll();
    const parts = [];
    if (invRestocked) parts.push(`restocked ${invRestocked} inventory item${invRestocked > 1 ? 's' : ''}`);
    if (extraCleared) parts.push(`cleared ${extraCleared} extra item${extraCleared > 1 ? 's' : ''}`);
    showToast(`Done: ${parts.join(' and ')}.`);
  }

  // ---------- Render: Inventory ----------
  function populateFilterSelects() {
    const storeSel = document.getElementById('invStoreFilter');
    const curStore = storeSel.value || 'all';
    const stores = getAllStores();
    storeSel.innerHTML = `<option value="all">All Stores</option>` + stores.map((s) => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');
    storeSel.value = stores.includes(curStore) ? curStore : 'all';

    const catSel = document.getElementById('invCategoryFilter');
    const curCat = catSel.value || 'all';
    const cats = getAllCategories();
    catSel.innerHTML = `<option value="all">All Categories</option>` + cats.map((c) => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
    catSel.value = cats.includes(curCat) ? curCat : 'all';
  }

  function renderInventory() {
    populateFilterSelects();
    const q = document.getElementById('invSearch').value.trim().toLowerCase();
    const storeF = document.getElementById('invStoreFilter').value;
    const catF = document.getElementById('invCategoryFilter').value;
    const statusF = document.getElementById('invStatusFilter').value;

    const list = state.inventory
      .filter((item) => {
        if (q && !(`${item.name} ${item.store} ${item.category} ${item.notes}`.toLowerCase().includes(q))) return false;
        if (storeF !== 'all' && item.store !== storeF) return false;
        if (catF !== 'all' && item.category !== catF) return false;
        const st = getItemStatus(item);
        if (statusF === 'low' && st === 'ok') return false;
        if (statusF === 'urgent' && st !== 'urgent') return false;
        if (statusF === 'ok' && st !== 'ok') return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const container = document.getElementById('inventoryContainer');
    if (!list.length) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No inventory items match. Tap <strong>+ Add Food Item</strong> or import your Excel spreadsheet in <strong>Settings</strong>.</div>`;
      return;
    }

    container.innerHTML = list
      .map((item) => {
        const status = getItemStatus(item);
        const badgeHtml =
          status === 'urgent'
            ? `<span class="badge badge-urgent">Urgent</span>`
            : status === 'warn'
            ? `<span class="badge badge-warn">Low</span>`
            : `<span class="badge badge-ok">OK</span>`;
        const unit = item.unit || 'servings';
        return `
          <div class="card status-${status}">
            <div class="card-header">
              <div class="card-title">${escHtml(item.name)}</div>
              ${badgeHtml}
            </div>
            <div class="card-meta">
              <span>🏪 ${escHtml(item.store)}</span>
              <span>• ${escHtml(item.category)}</span>
              ${item.packageSize ? `<span>• ${escHtml(item.packageSize)}</span>` : ''}
            </div>
            <div class="card-meta">
              <span>Restock: +${fmtNum(item.servingsPerPackage)} ${escHtml(unit)}/pkg</span>
              <span>• Warn ≤ ${fmtNum(item.warnThreshold)}</span>
              <span>• Urgent ≤ ${fmtNum(item.urgentThreshold)}</span>
            </div>
            ${item.notes ? `<div class="card-meta">📝 ${escHtml(item.notes)}</div>` : ''}
            <div class="card-footer">
              <div class="stepper">
                <button type="button" class="step-btn" data-inv-dec="${escHtml(item.id)}" aria-label="Decrease">−</button>
                <span class="step-val">${fmtNum(item.currentServings)} ${escHtml(unit)}</span>
                <button type="button" class="step-btn" data-inv-inc="${escHtml(item.id)}" aria-label="Increase">+</button>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-inv-edit="${escHtml(item.id)}">Edit</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // ---------- Render: Meals ----------
  function renderMeals() {
    const q = document.getElementById('mealSearch').value.trim().toLowerCase();
    const list = state.meals
      .filter((m) => !q || `${m.name} ${m.code} ${m.mealType} ${m.notes}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));

    const container = document.getElementById('mealsContainer');
    if (!list.length) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No meals yet. Tap <strong>+ Create Meal</strong> or import your Excel spreadsheet in <strong>Settings</strong>.</div>`;
      return;
    }

    container.innerHTML = list
      .map((m) => {
        const ingListHtml = m.ingredients.length
          ? m.ingredients
              .map((ing) => {
                const inv = state.inventory.find((i) => i.name.toLowerCase() === ing.ingredientName.toLowerCase());
                const unit = inv ? inv.unit || 'servings' : 'servings';
                return `<li>${escHtml(ing.ingredientName)} — <strong>${fmtNum(ing.servingsUsed)} ${escHtml(unit)}</strong></li>`;
              })
              .join('')
          : `<li style="color:var(--text-muted);">No ingredients linked yet</li>`;

        return `
          <div class="card">
            <div class="card-header">
              <div class="card-title">${escHtml(m.name)}</div>
              <span class="badge badge-ok">${escHtml(m.code || autoCode(m.name))}</span>
            </div>
            <div class="card-meta">
              <span>${escHtml(m.mealType || 'Dinner')}</span>
              ${m.notes ? `<span>• ${escHtml(m.notes)}</span>` : ''}
            </div>
            <ul style="margin:4px 0 0 18px;padding:0;font-size:0.86rem;line-height:1.45;">
              ${ingListHtml}
            </ul>
            <div class="card-footer">
              <button type="button" class="btn btn-sm" data-meal-cook="${escHtml(m.id)}">🍳 Cook &amp; Deduct</button>
              <button type="button" class="btn btn-secondary btn-sm" data-meal-edit="${escHtml(m.id)}">Edit</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function cookMealById(mealId) {
    const meal = state.meals.find((m) => m.id === mealId);
    if (!meal) return false;
    if (!meal.ingredients.length) {
      showToast(`"${meal.name}" has no linked ingredients to deduct.`);
      return true;
    }
    let deducted = 0;
    meal.ingredients.forEach((ing) => {
      const inv = state.inventory.find((i) => i.name.toLowerCase() === ing.ingredientName.toLowerCase());
      if (inv) {
        inv.currentServings = Math.max(0, Math.round((inv.currentServings - ing.servingsUsed) * 100) / 100);
        deducted++;
      }
    });
    saveState();
    renderAll();
    showToast(`Cooked "${meal.name}" — deducted ${deducted} ingredient${deducted === 1 ? '' : 's'}.`);
    return true;
  }

  // ---------- Render: Calendar ----------
  function renderCalendar() {
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    document.getElementById('calMonthLabel').textContent = `${monthNames[calMonth]} ${calYear}`;

    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const today = new Date();
    const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    const cells = [];
    for (let i = 0; i < firstDay; i++) {
      cells.push(`<div class="cal-cell empty"></div>`);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayItems = state.schedule.filter((s) => s.date === iso);
      const chips = dayItems
        .map((s) => {
          const meal = state.meals.find((m) => m.id === s.mealId || m.name.toLowerCase() === (s.mealName || '').toLowerCase());
          const label = (meal && meal.code) || s.code || autoCode(s.mealName);
          return `<div class="cal-chip ${s.cooked ? 'cooked' : ''}" title="${escHtml(s.mealName)}">${escHtml(label)}</div>`;
        })
        .join('');
      cells.push(`
        <div class="cal-cell ${iso === todayIso ? 'today' : ''}" data-cal-day="${iso}">
          <div class="cal-day-num">${d}</div>
          ${chips}
        </div>
      `);
    }
    document.getElementById('calGrid').innerHTML = cells.join('');
  }

  function openDayModal(iso) {
    activeDayIso = iso;
    document.getElementById('dayModalTitle').textContent = `Meals for ${iso}`;
    const listEl = document.getElementById('dayScheduledList');
    const items = state.schedule.filter((s) => s.date === iso);

    if (!items.length) {
      listEl.innerHTML = `<div class="settings-note">No meals scheduled for this day yet.</div>`;
    } else {
      listEl.innerHTML = items
        .map(
          (s) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;background:var(--surface-alt);border-radius:8px;">
            <div>
              <strong>${escHtml(s.mealName)}</strong>
              <span class="badge badge-ok">${escHtml(s.code || autoCode(s.mealName))}</span>
              ${s.cooked ? `<span class="badge badge-neutral">Cooked</span>` : ''}
            </div>
            <div style="display:flex;gap:6px;">
              ${!s.cooked ? `<button type="button" class="btn btn-sm" data-sched-cook="${escHtml(s.id)}">Cook</button>` : ''}
              <button type="button" class="btn btn-danger btn-sm" data-sched-del="${escHtml(s.id)}">✕</button>
            </div>
          </div>
        `
        )
        .join('');
    }

    const sel = document.getElementById('dayMealSelect');
    if (!state.meals.length) {
      sel.innerHTML = `<option value="">(Create a meal on the Meals tab first)</option>`;
    } else {
      sel.innerHTML = state.meals
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((m) => `<option value="${escHtml(m.id)}">${escHtml(m.name)} (${escHtml(m.code || autoCode(m.name))})</option>`)
        .join('');
    }

    document.getElementById('dayModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
  }

  // ---------- Modals: Food Item & Extra Item ----------
  function populateSelectWithValue(selectEl, optionsList, selectedVal, fallbackVal) {
    const list = Array.from(new Set(optionsList.filter(Boolean)));
    const target = selectedVal || fallbackVal;
    if (target && !list.includes(target)) list.push(target);
    selectEl.innerHTML = list.map((opt) => `<option value="${escHtml(opt)}">${escHtml(opt)}</option>`).join('');
    selectEl.value = target || list[0] || '';
  }

  function openExtraModal(ex = null) {
    document.getElementById('extraForm').reset();
    document.getElementById('extraModalTitle').textContent = ex ? 'Edit Extra Shopping Item' : 'Add Extra Shopping Item';
    document.getElementById('btnSaveExtra').textContent = ex ? 'Save Changes' : 'Add to List';
    document.getElementById('extraId').value = ex ? ex.id : '';
    document.getElementById('extraName').value = ex ? ex.name : '';
    populateSelectWithValue(document.getElementById('extraStore'), getAllStores(), ex ? ex.store : 'Costco', 'Costco');
    const key = ex ? `ext:${ex.id}` : null;
    document.getElementById('extraQty').value = ex ? Math.max(1, shopPkgCounts[key] || ex.qty || 1) : 1;
    document.getElementById('extraNotes').value = ex ? ex.notes : '';
    document.getElementById('btnDeleteExtra').classList.toggle('hidden', !ex);
    document.getElementById('extraModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
  }

  function openFoodModal(item = null) {
    document.getElementById('foodModalTitle').textContent = item ? 'Edit Food Item' : 'Add Food Item';
    document.getElementById('foodId').value = item ? item.id : '';
    document.getElementById('foodName').value = item ? item.name : '';
    populateSelectWithValue(document.getElementById('foodStore'), getAllStores(), item ? item.store : 'Costco', 'Costco');
    populateSelectWithValue(document.getElementById('foodCategory'), getAllCategories(), item ? item.category : 'Pantry & Sauces', 'Pantry & Sauces');
    document.getElementById('foodPkgSize').value = item ? item.packageSize : '';
    document.getElementById('foodUnit').value = item ? item.unit || 'servings' : 'servings';
    document.getElementById('foodServingsPerPkg').value = item ? item.servingsPerPackage : 1;
    document.getElementById('foodCurrent').value = item ? item.currentServings : 1;
    document.getElementById('foodWarn').value = item ? item.warnThreshold : 1;
    document.getElementById('foodUrgent').value = item ? item.urgentThreshold : 0;
    document.getElementById('foodNotes').value = item ? item.notes : '';
    document.getElementById('btnDeleteFood').classList.toggle('hidden', !item);
    document.getElementById('foodModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
  }

  // ---------- Modals: Meal ----------
  function addMealIngredientRow(ingName = '', servingsUsed = 1) {
    const list = document.getElementById('mealIngredientsList');
    const row = document.createElement('div');
    row.className = 'ing-row';
    const invOptions = state.inventory
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((i) => `<option value="${escHtml(i.name)}" ${i.name.toLowerCase() === ingName.toLowerCase() ? 'selected' : ''}>${escHtml(i.name)}</option>`)
      .join('');
    const customOption =
      ingName && !state.inventory.some((i) => i.name.toLowerCase() === ingName.toLowerCase())
        ? `<option value="${escHtml(ingName)}" selected>${escHtml(ingName)}</option>`
        : '';

    row.innerHTML = `
      <select class="ing-select">
        <option value="">-- Select Ingredient --</option>
        ${customOption}
        ${invOptions}
      </select>
      <input type="number" class="ing-qty" step="0.25" min="0.25" value="${fmtNum(servingsUsed)}" />
      <button type="button" class="btn btn-danger btn-sm ing-remove" aria-label="Remove ingredient">✕</button>
    `;
    row.querySelector('.ing-remove').addEventListener('click', () => {
      row.remove();
      refreshAllOpenModalFabs();
    });
    list.appendChild(row);
    refreshAllOpenModalFabs();
  }

  function openMealModal(meal = null) {
    document.getElementById('mealModalTitle').textContent = meal ? 'Edit Meal' : 'Create Meal';
    document.getElementById('mealId').value = meal ? meal.id : '';
    document.getElementById('mealName').value = meal ? meal.name : '';
    document.getElementById('mealType').value = meal ? meal.mealType || 'Dinner' : 'Dinner';
    document.getElementById('mealCode').value = meal ? meal.code || '' : '';
    document.getElementById('mealNotes').value = meal ? meal.notes || '' : '';
    document.getElementById('btnDeleteMeal').classList.toggle('hidden', !meal);

    const list = document.getElementById('mealIngredientsList');
    list.innerHTML = '';
    if (meal && meal.ingredients.length) {
      meal.ingredients.forEach((ing) => addMealIngredientRow(ing.ingredientName, ing.servingsUsed));
    } else {
      addMealIngredientRow('', 1);
    }
    document.getElementById('mealModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
  }

  // ---------- Modals: Settings & Legend ----------
  function renderLegend() {
    const el = document.getElementById('abbrevLegend');
    if (!state.meals.length) {
      el.innerHTML = `<div class="settings-note">No meal codes yet.</div>`;
      return;
    }
    el.innerHTML = state.meals
      .slice()
      .sort((a, b) => (a.code || '').localeCompare(b.code || ''))
      .map((m) => `<div class="legend-item"><strong>${escHtml(m.code || autoCode(m.name))}</strong> — ${escHtml(m.name)}</div>`)
      .join('');
  }

  // ---------- Manual-Only Update Check (Settings -> Banner) ----------
  async function manualCheckForUpdates() {
    const statusEl = document.getElementById('updateCheckStatus');
    statusEl.textContent = 'Checking...';
    try {
      const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const remote = await res.json();
      const remoteVer = String(remote.version || '').trim();

      if (remoteVer && remoteVer !== APP_VERSION) {
        statusEl.textContent = `Update found: ${remoteVer}`;
        // Close settings so user sees the top banner right at the top of Shopping List
        document.getElementById('settingsModal').classList.add('hidden');
        const banner = document.getElementById('updateBanner');
        document.getElementById('updateBannerText').textContent = `New version available: ${remoteVer}${remote.notes ? ' — ' + remote.notes : ''}`;
        banner.classList.remove('hidden');
        // Also ask service worker to fetch the updated script in background (will NOT auto-activate)
        if (swRegistration) {
          swRegistration.update().catch(() => {});
        }
      } else {
        statusEl.textContent = `You're already on the latest version (${APP_VERSION}).`;
        showToast(`Already up to date (${APP_VERSION}).`);
      }
    } catch (err) {
      statusEl.textContent = 'Could not reach server (offline?).';
      showToast('Unable to check for updates right now.');
    }
  }

  async function applyManualUpdate() {
    showToast('Updating app...');
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if (swRegistration) {
        if (swRegistration.waiting) {
          swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        await swRegistration.unregister();
      }
    } catch (_) {}
    window.location.reload();
  }

  // ---------- Excel (.xlsx) Import & Export ----------
  function parseExcelDate(val) {
    if (!val) return '';
    if (typeof val === 'number') {
      const utcDays = Math.floor(val - 25569);
      const d = new Date(utcDays * 86400 * 1000);
      if (!isNaN(d.getTime())) {
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      }
    }
    const s = String(val).trim();
    const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (isoMatch) {
      return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    }
    const parsed = new Date(s);
    if (!isNaN(parsed.getTime())) {
      return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
    }
    return '';
  }

  function handleExcelImport(file) {
    if (typeof XLSX === 'undefined') {
      showToast('Excel library not loaded yet. Connect online once and try again.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        if (excelImportMode === 'replace') {
          state.inventory = [];
          state.meals = [];
          state.schedule = [];
        }

        // 1. Inventory tab
        if (wb.SheetNames.includes('Inventory')) {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets['Inventory'], { defval: '' });
          rows.forEach((r) => {
            const name = String(r['Item'] || r['ITEM'] || '').trim();
            if (!name) return;
            const unitVal = String(r['Unit'] || r['UNIT'] || '').trim();
            const incoming = normalizeInvItem({
              name,
              category: r['Category'] || 'Other',
              store: r['Store'] || 'Other',
              packageSize: r['Package Size'] || '',
              unit: unitVal || 'servings',
              servingsPerPackage: r['Servings per Package'],
              currentServings: r['Current Servings'],
              warnThreshold: r['Warn Threshold'],
              urgentThreshold: r['Urgent Threshold'],
              notes: r['Photo Notes'] || r['Notes'] || ''
            });
            const existingIdx = state.inventory.findIndex((i) => i.name.toLowerCase() === name.toLowerCase());
            if (existingIdx >= 0) {
              state.inventory[existingIdx] = {
                ...state.inventory[existingIdx],
                ...incoming,
                id: state.inventory[existingIdx].id,
                unit: unitVal || state.inventory[existingIdx].unit || 'servings'
              };
            } else {
              state.inventory.push(incoming);
            }
          });
        }

        // 2. Dinners tab
        if (wb.SheetNames.includes('Dinners')) {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets['Dinners'], { defval: '' });
          rows.forEach((r) => {
            const mealName = String(r['ITEM'] || r['Meal Name'] || '').trim();
            if (!mealName) return;
            const mealType = String(r['MEAL TYPE'] || 'Dinner').trim() || 'Dinner';
            const code = String(r['CODE'] || autoCode(mealName)).trim().toUpperCase();
            const notes = String(r['NOTES'] || '').trim();
            const dateIso = parseExcelDate(r['DATE']);

            let meal = state.meals.find((m) => m.name.toLowerCase() === mealName.toLowerCase());
            if (!meal) {
              meal = normalizeMeal({ name: mealName, mealType, code, notes, ingredients: [] });
              state.meals.push(meal);
            } else {
              meal.mealType = mealType;
              meal.code = code;
              if (notes) meal.notes = notes;
            }

            if (dateIso) {
              const dup = state.schedule.some((s) => s.date === dateIso && s.mealName.toLowerCase() === mealName.toLowerCase());
              if (!dup) {
                state.schedule.push({
                  id: uid('sch'),
                  date: dateIso,
                  mealId: meal.id,
                  mealName: meal.name,
                  code: meal.code,
                  cooked: false
                });
              }
            }
          });
        }

        // 3. Meal Ingredients tab
        if (wb.SheetNames.includes('Meal Ingredients')) {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets['Meal Ingredients'], { defval: '' });
          const mealMap = {};
          rows.forEach((r) => {
            const mealName = String(r['Meal Name'] || '').trim();
            const ingName = String(r['Ingredient'] || '').trim();
            if (!mealName || !ingName) return;
            const qty = Math.max(0.25, toNum(r['Servings Used'], 1));
            if (!mealMap[mealName.toLowerCase()]) mealMap[mealName.toLowerCase()] = { name: mealName, list: [] };
            mealMap[mealName.toLowerCase()].list.push({ ingredientName: ingName, servingsUsed: qty });
          });

          Object.values(mealMap).forEach(({ name, list }) => {
            let meal = state.meals.find((m) => m.name.toLowerCase() === name.toLowerCase());
            if (!meal) {
              meal = normalizeMeal({ name, ingredients: list });
              state.meals.push(meal);
            } else {
              meal.ingredients = list;
            }
          });
        }

        saveState();
        renderAll();
        document.getElementById('settingsModal').classList.add('hidden');
        showToast(`Excel imported (${excelImportMode}): ${state.inventory.length} items, ${state.meals.length} meals.`);
      } catch (err) {
        console.error(err);
        showToast('Error reading Excel file.');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function exportExcel() {
    if (typeof XLSX === 'undefined') {
      showToast('Excel library not loaded yet.');
      return;
    }
    const wb = XLSX.utils.book_new();

    const invRows = state.inventory.map((i) => ({
      Item: i.name,
      Category: i.category,
      Store: i.store,
      'Package Size': i.packageSize,
      Unit: i.unit || 'servings',
      'Servings per Package': i.servingsPerPackage,
      'Current Servings': i.currentServings,
      'Warn Threshold': i.warnThreshold,
      'Urgent Threshold': i.urgentThreshold,
      'Photo Notes': i.notes
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(invRows), 'Inventory');

    const dayNames = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
    const dinnerRows = [];
    const scheduledNames = new Set();
    state.schedule.forEach((s) => {
      scheduledNames.add(s.mealName.toLowerCase());
      const meal = state.meals.find((m) => m.id === s.mealId || m.name.toLowerCase() === s.mealName.toLowerCase());
      const dObj = new Date(s.date + 'T12:00:00');
      dinnerRows.push({
        DAY: isNaN(dObj.getTime()) ? '' : dayNames[dObj.getDay()],
        DATE: s.date,
        ITEM: s.mealName,
        NOTES: meal ? meal.notes : '',
        'MEAL TYPE': meal ? meal.mealType : 'Dinner',
        CODE: (meal && meal.code) || s.code || autoCode(s.mealName)
      });
    });
    state.meals.forEach((m) => {
      if (!scheduledNames.has(m.name.toLowerCase())) {
        dinnerRows.push({
          DAY: '',
          DATE: '',
          ITEM: m.name,
          NOTES: m.notes || '',
          'MEAL TYPE': m.mealType || 'Dinner',
          CODE: m.code || autoCode(m.name)
        });
      }
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dinnerRows), 'Dinners');

    const miRows = [];
    state.meals.forEach((m) => {
      m.ingredients.forEach((ing) => {
        miRows.push({
          'Meal Name': m.name,
          Ingredient: ing.ingredientName,
          'Servings Used': ing.servingsUsed
        });
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(miRows), 'Meal Ingredients');

    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `ShoppingList_Export_${stamp}.xlsx`);
    showToast('Excel workbook exported.');
  }

  // ---------- JSON Backup & Restore ----------
  function exportJsonBackup() {
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ShoppingList_Backup_${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('JSON backup saved.');
  }

  function importJsonBackup(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        state = {
          ...defaultState(),
          ...parsed,
          inventory: Array.isArray(parsed.inventory) ? parsed.inventory.map(normalizeInvItem) : [],
          meals: Array.isArray(parsed.meals) ? parsed.meals.map(normalizeMeal) : [],
          schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
          extraItems: Array.isArray(parsed.extraItems) ? parsed.extraItems.map(normalizeExtra) : []
        };
        saveState();
        applyTheme(state.theme);
        renderAll();
        document.getElementById('settingsModal').classList.add('hidden');
        showToast('Backup restored.');
      } catch (_) {
        showToast('Invalid JSON backup file.');
      }
    };
    reader.readAsText(file);
  }

  // ---------- Render All ----------
  function renderAll() {
    renderShoppingList();
    renderInventory();
    renderMeals();
    renderCalendar();
    renderLegend();
  }

  // ---------- Event Wiring ----------
  function wireEvents() {
    // Theme & Settings
    document.getElementById('btnThemeToggle').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    });
    document.getElementById('btnOpenSettings').addEventListener('click', () => {
      document.getElementById('updateCheckStatus').textContent = '';
      renderLegend();
      document.getElementById('settingsModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
    });

    // Manual Update Banner & Check Button
    document.getElementById('btnCheckUpdates').addEventListener('click', manualCheckForUpdates);
    document.getElementById('btnApplyUpdate').addEventListener('click', applyManualUpdate);
    document.getElementById('btnDismissUpdate').addEventListener('click', () => {
      document.getElementById('updateBanner').classList.add('hidden');
    });

    // Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Close modals
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopVoice();
        document.getElementById(btn.dataset.closeModal).classList.add('hidden');
      });
    });

    // Delegated Voice Mic Buttons across the whole app
    document.addEventListener('click', (e) => {
      const mic = e.target.closest('.mic-btn');
      if (mic) {
        e.preventDefault();
        startVoiceForButton(mic);
      }
    });

    // Shopping List actions
    document.getElementById('btnAddExtra').addEventListener('click', () => openExtraModal(null));
    document.getElementById('btnRestockChecked').addEventListener('click', restockCheckedItems);

    document.getElementById('storeFilterPills').addEventListener('click', (e) => {
      const pill = e.target.closest('[data-shop-store]');
      if (!pill) return;
      activeShopStore = pill.dataset.shopStore;
      renderShoppingList();
    });

    document.getElementById('shoppingListContainer').addEventListener('click', (e) => {
      const toggle = e.target.closest('[data-toggle-store]');
      if (toggle) {
        const st = toggle.dataset.toggleStore;
        collapsedStores[st] = !collapsedStores[st];
        renderShoppingList();
        return;
      }
      const extraEdit = e.target.closest('[data-extra-edit]');
      if (extraEdit) {
        const ex = state.extraItems.find((x) => x.id === extraEdit.dataset.extraEdit);
        if (ex) openExtraModal(ex);
        return;
      }
      const inc = e.target.closest('[data-pkg-inc]');
      if (inc) {
        const key = inc.dataset.pkgInc;
        shopPkgCounts[key] = (shopPkgCounts[key] || 1) + 1;
        if (key.startsWith('ext:')) {
          const ex = state.extraItems.find((x) => x.id === key.slice(4));
          if (ex) { ex.qty = shopPkgCounts[key]; saveState(); }
        }
        renderShoppingList();
        return;
      }
      const dec = e.target.closest('[data-pkg-dec]');
      if (dec) {
        const key = dec.dataset.pkgDec;
        shopPkgCounts[key] = Math.max(1, (shopPkgCounts[key] || 1) - 1);
        if (key.startsWith('ext:')) {
          const ex = state.extraItems.find((x) => x.id === key.slice(4));
          if (ex) { ex.qty = shopPkgCounts[key]; saveState(); }
        }
        renderShoppingList();
        return;
      }
    });

    document.getElementById('shoppingListContainer').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-shop-check]');
      if (!cb) return;
      shopChecked[cb.dataset.shopCheck] = cb.checked;
      renderShoppingList();
    });

    // Extra Item Form (Add & Edit)
    document.getElementById('extraForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('extraId').value;
      const name = document.getElementById('extraName').value.trim();
      if (!name) return;
      const qty = Math.max(1, Math.round(toNum(document.getElementById('extraQty').value, 1)));
      const ex = normalizeExtra({
        id: id || uid('ext'),
        name,
        store: document.getElementById('extraStore').value,
        qty,
        notes: document.getElementById('extraNotes').value.trim()
      });
      if (id) {
        const idx = state.extraItems.findIndex((x) => x.id === id);
        if (idx >= 0) state.extraItems[idx] = ex;
      } else {
        state.extraItems.push(ex);
      }
      shopPkgCounts[`ext:${ex.id}`] = qty;
      saveState();
      document.getElementById('extraModal').classList.add('hidden');
      renderShoppingList();
      showToast(id ? `Updated "${ex.name}".` : `Added "${ex.name}" to ${ex.store}.`);
    });

    document.getElementById('btnDeleteExtra').addEventListener('click', () => {
      const id = document.getElementById('extraId').value;
      if (!id) return;
      const ex = state.extraItems.find((x) => x.id === id);
      if (!window.confirm(`Delete "${ex ? ex.name : 'this extra item'}" from your shopping list?`)) return;
      state.extraItems = state.extraItems.filter((x) => x.id !== id);
      delete shopChecked[`ext:${id}`];
      delete shopPkgCounts[`ext:${id}`];
      saveState();
      document.getElementById('extraModal').classList.add('hidden');
      renderShoppingList();
      showToast('Extra item removed.');
    });

    // Inventory filters & actions
    ['invSearch', 'invStoreFilter', 'invCategoryFilter', 'invStatusFilter'].forEach((id) => {
      document.getElementById(id).addEventListener('input', renderInventory);
      document.getElementById(id).addEventListener('change', renderInventory);
    });
    document.getElementById('btnAddFood').addEventListener('click', () => openFoodModal(null));

    document.getElementById('inventoryContainer').addEventListener('click', (e) => {
      const inc = e.target.closest('[data-inv-inc]');
      if (inc) {
        const item = state.inventory.find((i) => i.id === inc.dataset.invInc);
        if (item) {
          item.currentServings = Math.round((item.currentServings + 0.5) * 100) / 100;
          saveState();
          renderAll();
        }
        return;
      }
      const dec = e.target.closest('[data-inv-dec]');
      if (dec) {
        const item = state.inventory.find((i) => i.id === dec.dataset.invDec);
        if (item) {
          item.currentServings = Math.max(0, Math.round((item.currentServings - 0.5) * 100) / 100);
          saveState();
          renderAll();
        }
        return;
      }
      const edit = e.target.closest('[data-inv-edit]');
      if (edit) {
        const item = state.inventory.find((i) => i.id === edit.dataset.invEdit);
        if (item) openFoodModal(item);
      }
    });

    document.getElementById('foodForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('foodId').value;
      const data = normalizeInvItem({
        id: id || uid('inv'),
        name: document.getElementById('foodName').value.trim(),
        store: document.getElementById('foodStore').value,
        category: document.getElementById('foodCategory').value,
        packageSize: document.getElementById('foodPkgSize').value.trim(),
        unit: document.getElementById('foodUnit').value.trim() || 'servings',
        servingsPerPackage: document.getElementById('foodServingsPerPkg').value,
        currentServings: document.getElementById('foodCurrent').value,
        warnThreshold: document.getElementById('foodWarn').value,
        urgentThreshold: document.getElementById('foodUrgent').value,
        notes: document.getElementById('foodNotes').value.trim()
      });
      if (!data.name) return;
      if (id) {
        const idx = state.inventory.findIndex((i) => i.id === id);
        if (idx >= 0) {
          const oldName = state.inventory[idx].name;
          state.inventory[idx] = data;
          if (oldName && oldName.toLowerCase() !== data.name.toLowerCase()) {
            state.meals.forEach((m) => {
              m.ingredients.forEach((ing) => {
                if (ing.ingredientName.toLowerCase() === oldName.toLowerCase()) {
                  ing.ingredientName = data.name;
                }
              });
            });
          }
        }
      } else {
        state.inventory.push(data);
      }
      saveState();
      document.getElementById('foodModal').classList.add('hidden');
      renderAll();
      showToast(id ? `Updated "${data.name}".` : `Added "${data.name}".`);
    });

    document.getElementById('btnDeleteFood').addEventListener('click', () => {
      const id = document.getElementById('foodId').value;
      if (!id) return;
      const item = state.inventory.find((i) => i.id === id);
      if (!window.confirm(`Delete "${item ? item.name : 'this food item'}" from Inventory?`)) return;
      state.inventory = state.inventory.filter((i) => i.id !== id);
      delete shopChecked[`inv:${id}`];
      delete shopPkgCounts[`inv:${id}`];
      saveState();
      document.getElementById('foodModal').classList.add('hidden');
      renderAll();
      showToast('Food item deleted.');
    });

    // Meals actions
    document.getElementById('mealSearch').addEventListener('input', renderMeals);
    document.getElementById('btnCreateMeal').addEventListener('click', () => openMealModal(null));
    document.getElementById('btnAddMealIngRow').addEventListener('click', () => addMealIngredientRow('', 1));

    document.getElementById('mealsContainer').addEventListener('click', (e) => {
      const cook = e.target.closest('[data-meal-cook]');
      if (cook) {
        cookMealById(cook.dataset.mealCook);
        return;
      }
      const edit = e.target.closest('[data-meal-edit]');
      if (edit) {
        const meal = state.meals.find((m) => m.id === edit.dataset.mealEdit);
        if (meal) openMealModal(meal);
      }
    });

    document.getElementById('mealForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('mealId').value;
      const name = document.getElementById('mealName').value.trim();
      if (!name) return;
      const ingredients = Array.from(document.querySelectorAll('#mealIngredientsList .ing-row'))
        .map((row) => ({
          ingredientName: row.querySelector('.ing-select').value.trim(),
          servingsUsed: Math.max(0.25, toNum(row.querySelector('.ing-qty').value, 1))
        }))
        .filter((ing) => ing.ingredientName);

      const meal = normalizeMeal({
        id: id || uid('meal'),
        name,
        mealType: document.getElementById('mealType').value,
        code: document.getElementById('mealCode').value.trim() || autoCode(name),
        notes: document.getElementById('mealNotes').value.trim(),
        ingredients
      });

      if (id) {
        const idx = state.meals.findIndex((m) => m.id === id);
        if (idx >= 0) {
          const oldMealName = state.meals[idx].name;
          state.meals[idx] = meal;
          state.schedule.forEach((s) => {
            if (s.mealId === id || (oldMealName && (s.mealName || '').toLowerCase() === oldMealName.toLowerCase())) {
              s.mealId = meal.id;
              s.mealName = meal.name;
              s.code = meal.code;
            }
          });
        }
      } else {
        state.meals.push(meal);
      }
      saveState();
      document.getElementById('mealModal').classList.add('hidden');
      renderAll();
      showToast(id ? `Updated "${meal.name}".` : `Created "${meal.name}".`);
    });

    document.getElementById('btnDeleteMeal').addEventListener('click', () => {
      const id = document.getElementById('mealId').value;
      if (!id) return;
      const meal = state.meals.find((m) => m.id === id);
      if (!window.confirm(`Delete meal "${meal ? meal.name : 'this meal'}"?`)) return;
      state.meals = state.meals.filter((m) => m.id !== id);
      saveState();
      document.getElementById('mealModal').classList.add('hidden');
      renderAll();
      showToast('Meal deleted.');
    });

    // Calendar navigation & day modal
    document.getElementById('btnPrevMonth').addEventListener('click', () => {
      calMonth--;
      if (calMonth < 0) { calMonth = 11; calYear--; }
      renderCalendar();
    });
    document.getElementById('btnNextMonth').addEventListener('click', () => {
      calMonth++;
      if (calMonth > 11) { calMonth = 0; calYear++; }
      renderCalendar();
    });
    document.getElementById('calGrid').addEventListener('click', (e) => {
      const cell = e.target.closest('[data-cal-day]');
      if (cell) openDayModal(cell.dataset.calDay);
    });
    document.getElementById('btnAddDayMeal').addEventListener('click', () => {
      const mealId = document.getElementById('dayMealSelect').value;
      if (!mealId || !activeDayIso) return;
      const meal = state.meals.find((m) => m.id === mealId);
      if (!meal) return;
      state.schedule.push({
        id: uid('sch'),
        date: activeDayIso,
        mealId: meal.id,
        mealName: meal.name,
        code: meal.code || autoCode(meal.name),
        cooked: false
      });
      saveState();
      renderCalendar();
      openDayModal(activeDayIso);
    });
    document.getElementById('dayScheduledList').addEventListener('click', (e) => {
      const cookBtn = e.target.closest('[data-sched-cook]');
      if (cookBtn) {
        const entry = state.schedule.find((s) => s.id === cookBtn.dataset.schedCook);
        if (entry) {
          cookMealById(entry.mealId);
          entry.cooked = true;
          saveState();
          renderAll();
          openDayModal(activeDayIso);
        }
        return;
      }
      const delBtn = e.target.closest('[data-sched-del]');
      if (delBtn) {
        state.schedule = state.schedule.filter((s) => s.id !== delBtn.dataset.schedDel);
        saveState();
        renderCalendar();
        openDayModal(activeDayIso);
      }
    });

    // Excel & JSON
    document.getElementById('btnImportExcelMerge').addEventListener('click', () => {
      excelImportMode = 'merge';
      document.getElementById('excelFileInput').value = '';
      document.getElementById('excelFileInput').click();
    });
    document.getElementById('btnImportExcelReplace').addEventListener('click', () => {
      excelImportMode = 'replace';
      document.getElementById('excelFileInput').value = '';
      document.getElementById('excelFileInput').click();
    });
    document.getElementById('excelFileInput').addEventListener('change', (e) => {
      if (e.target.files?.[0]) handleExcelImport(e.target.files[0]);
    });
    document.getElementById('btnExportExcel').addEventListener('click', exportExcel);

    document.getElementById('btnExportJson').addEventListener('click', exportJsonBackup);
    document.getElementById('btnImportJson').addEventListener('click', () => {
      document.getElementById('jsonFileInput').value = '';
      document.getElementById('jsonFileInput').click();
    });
    document.getElementById('jsonFileInput').addEventListener('change', (e) => {
      if (e.target.files?.[0]) importJsonBackup(e.target.files[0]);
    });

    // Floating scroll buttons (main page)
    document.getElementById('btnScrollTop').addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    document.getElementById('btnScrollBottom').addEventListener('click', () => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    });

    // Floating scroll buttons inside modals (Edit Meal, Add Food, Settings, etc.)
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-modal-scroll]');
      if (!btn) return;
      const modal = btn.closest('.modal');
      const body = modal ? modal.querySelector('.modal-body') : null;
      if (!body) return;
      const step = Math.max(180, Math.round(body.clientHeight * 0.7));
      const delta = btn.dataset.modalScroll === 'up' ? -step : step;
      body.scrollBy({ top: delta, behavior: 'smooth' });
    });

    window.addEventListener('resize', refreshAllOpenModalFabs);
  }

  // ---------- Service Worker Registration (NO automatic update checks) ----------
  function registerSW() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker
          .register('./sw.js', { updateViaCache: 'none' })
          .then((reg) => {
            swRegistration = reg;
          })
          .catch((err) => console.warn('SW registration skipped:', err));
      });
    }
  }

  // ---------- Init ----------
  document.getElementById('headerVersion').textContent = APP_VERSION;
  document.getElementById('settingsVersionText').textContent = APP_VERSION;
  applyTheme(state.theme);
  wireEvents();
  renderAll();
  registerSW();
})();

(() => {
  'use strict';

  const APP_VERSION = 'v10';
  const STORAGE_KEY = 'shopping_list_pwa_v1';

  const DEFAULT_PANTRY_STORES = ['Costco', "Trader Joe's", 'Fred Meyer', 'Walmart', 'Other'];
  const DEFAULT_HOUSEHOLD_STORES = ['Amazon', 'Home Depot', "Lowe's", 'Ace Hardware', 'Walmart', 'Costco', 'Fred Meyer', "Trader Joe's", 'Other'];
  const DEFAULT_PANTRY_CATEGORIES = [
    'Pantry & Sauces',
    'Grains & Pasta',
    'Dairy & Refrigerated',
    'Proteins',
    'Produce',
    'Frozen',
    'Other'
  ];
  const DEFAULT_HOUSEHOLD_CATEGORIES = [
    'Filters',
    'Lighting',
    'Cleaning',
    'Lawn & Garden',
    'Hardware',
    'Other'
  ];

  // ---------- State ----------
  let state = loadState();
  let activeTab = 'shopping';
  let activeHouseholdView = 'items';  // 'items' | 'calendar'
  let activeMealsView = 'list';       // 'list' | 'calendar'
  let activeShopStore = 'All';
  let collapsedStores = {};
  let shopChecked = {};               // key -> boolean
  let shopPkgCounts = {};             // key -> integer >= 1
  let extraHistorySel = {};           // histId -> { checked: boolean, qty: number }
  let reminderDismissed = false;

  const nowDate = new Date();
  let mealCalYear = nowDate.getFullYear();
  let mealCalMonth = nowDate.getMonth();
  let hhCalYear = nowDate.getFullYear();
  let hhCalMonth = nowDate.getMonth();
  let activeDayIso = null;
  let activeHhDayIso = null;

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
      household: [],     // Non-food & maintenance items
      meals: [],
      schedule: [],      // Meal calendar entries
      extraItems: [],    // Active manual shopping items
      extraHistory: []   // Remembered manual extra items per store
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      const extraItems = Array.isArray(parsed.extraItems) ? parsed.extraItems.map(normalizeExtra) : [];
      const extraHistory = Array.isArray(parsed.extraHistory) ? parsed.extraHistory.map(normalizeExtraHistory) : [];
      extraItems.forEach((ex) => {
        if (!extraHistory.some((h) => h.store.toLowerCase() === ex.store.toLowerCase() && h.name.toLowerCase() === ex.name.toLowerCase())) {
          extraHistory.push(normalizeExtraHistory({ name: ex.name, store: ex.store, notes: ex.notes }));
        }
      });
      return {
        ...base,
        ...parsed,
        inventory: Array.isArray(parsed.inventory) ? parsed.inventory.map(normalizeInvItem) : [],
        household: Array.isArray(parsed.household) ? parsed.household.map(normalizeHouseholdItem) : [],
        meals: Array.isArray(parsed.meals) ? parsed.meals.map(normalizeMeal) : [],
        schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
        extraItems,
        extraHistory
      };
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

  function normalizeHouseholdItem(h) {
    const trackStock = h.trackStock !== undefined ? Boolean(h.trackStock) : true;
    const hasSchedule = Boolean(h.hasSchedule || h.nextDueDate);
    return {
      id: h.id || uid('hh'),
      name: String(h.name || h.item || '').trim(),
      category: String(h.category || 'Other').trim() || 'Other',
      store: String(h.store || 'Amazon').trim() || 'Amazon',
      modelSize: String(h.modelSize || h.packageSize || '').trim(),
      unit: String(h.unit || 'items').trim() || 'items',
      trackStock,
      currentQty: Math.max(0, toNum(h.currentQty, 0)),
      qtyPerPackage: Math.max(0.5, toNum(h.qtyPerPackage, 1)),
      warnThreshold: Math.max(0, toNum(h.warnThreshold, 1)),
      urgentThreshold: Math.max(0, toNum(h.urgentThreshold, 0)),
      hasSchedule,
      intervalMonths: Math.max(1, Math.round(toNum(h.intervalMonths, 3))),
      nextDueDate: String(h.nextDueDate || '').trim(),
      remindDaysBefore: Math.max(0, Math.round(toNum(h.remindDaysBefore, 7))),
      notes: String(h.notes || '').trim()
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
        ? m.ingredients
            .map((ing) => ({
              ingredientName: String(ing.ingredientName || ing.name || '').trim(),
              servingsUsed: Math.max(0.25, toNum(ing.servingsUsed, 1))
            }))
            .filter((ing) => ing.ingredientName)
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

  function normalizeExtraHistory(h) {
    return {
      id: h.id || uid('eh'),
      name: String(h.name || '').trim(),
      store: String(h.store || 'Other').trim() || 'Other',
      notes: String(h.notes || '').trim()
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

  // ---------- Date Helpers ----------
  function todayIsoLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function parseIsoParts(iso) {
    const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) };
  }

  function addMonthsIso(iso, monthsToAdd) {
    const p = parseIsoParts(iso);
    if (!p) return '';
    const totalMonths = p.y * 12 + p.m + Math.max(1, Math.round(monthsToAdd));
    const ny = Math.floor(totalMonths / 12);
    const nm = totalMonths % 12;
    const maxDay = new Date(ny, nm + 1, 0).getDate();
    const nd = Math.min(p.d, maxDay);
    return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
  }

  function getDaysUntilDue(iso) {
    const p = parseIsoParts(iso);
    if (!p) return null;
    const target = new Date(p.y, p.m, p.d);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target - today) / 86400000);
  }

  function formatDuePhrase(daysUntil) {
    if (daysUntil === null) return '';
    if (daysUntil < 0) return `Overdue by ${Math.abs(daysUntil)}d`;
    if (daysUntil === 0) return 'Due today';
    if (daysUntil === 1) return 'Due tomorrow';
    return `Due in ${daysUntil} days`;
  }

  // ---------- Status & Store/Category Helpers ----------
  function getItemStatus(item) {
    if (item.currentServings <= item.urgentThreshold) return 'urgent';
    if (item.currentServings <= item.warnThreshold) return 'warn';
    return 'ok';
  }

  function getHouseholdStatusInfo(h) {
    let stockState = 'ok';
    if (h.trackStock) {
      if (h.currentQty <= h.urgentThreshold) stockState = 'urgent';
      else if (h.currentQty <= h.warnThreshold) stockState = 'warn';
    }

    let dueState = 'ok';
    let daysUntil = null;
    if (h.hasSchedule && h.nextDueDate) {
      daysUntil = getDaysUntilDue(h.nextDueDate);
      if (daysUntil !== null) {
        if (daysUntil <= 0) dueState = 'overdue';
        else if (daysUntil <= h.remindDaysBefore) dueState = 'soon';
      }
    }

    const needsBuyForStock = h.trackStock && (stockState === 'warn' || stockState === 'urgent');
    const needsBuyForDue = (dueState === 'overdue' || dueState === 'soon') && (!h.trackStock || h.currentQty <= 0);
    const needsShopping = needsBuyForStock || needsBuyForDue;

    let overall = 'ok';
    if (stockState === 'urgent' || dueState === 'overdue') overall = 'urgent';
    else if (stockState === 'warn' || dueState === 'soon') overall = 'warn';

    return { stockState, dueState, daysUntil, needsShopping, needsBuyForStock, needsBuyForDue, overall };
  }

  function getAllPantryStores() {
    const set = new Set(DEFAULT_PANTRY_STORES);
    state.inventory.forEach((i) => i.store && set.add(i.store));
    return Array.from(set);
  }

  function getAllHouseholdStores() {
    const set = new Set(DEFAULT_HOUSEHOLD_STORES);
    state.household.forEach((h) => h.store && set.add(h.store));
    return Array.from(set);
  }

  function getAllStoresCombined() {
    const set = new Set([...DEFAULT_PANTRY_STORES, ...DEFAULT_HOUSEHOLD_STORES]);
    state.inventory.forEach((i) => i.store && set.add(i.store));
    state.household.forEach((h) => h.store && set.add(h.store));
    state.extraItems.forEach((e) => e.store && set.add(e.store));
    state.extraHistory.forEach((e) => e.store && set.add(e.store));
    return Array.from(set);
  }

  function getAllPantryCategories() {
    const set = new Set(DEFAULT_PANTRY_CATEGORIES);
    state.inventory.forEach((i) => i.category && set.add(i.category));
    return Array.from(set);
  }

  function getAllHouseholdCategories() {
    const set = new Set(DEFAULT_HOUSEHOLD_CATEGORIES);
    state.household.forEach((h) => h.category && set.add(h.category));
    return Array.from(set);
  }

  function populateSelectWithValue(selectEl, optionsList, selectedVal, fallbackVal) {
    const list = Array.from(new Set(optionsList.filter(Boolean)));
    const target = selectedVal || fallbackVal;
    if (target && !list.includes(target)) list.push(target);
    selectEl.innerHTML = list.map((opt) => `<option value="${escHtml(opt)}">${escHtml(opt)}</option>`).join('');
    selectEl.value = target || list[0] || '';
  }

  // ---------- Modal Floating Scroll Arrows (Non-Overlapping) ----------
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

  // ---------- Tabs & Embedded Sub-Views ----------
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

  function switchHouseholdView(view) {
    activeHouseholdView = view === 'calendar' ? 'calendar' : 'items';
    document.querySelectorAll('[data-hh-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.hhView === activeHouseholdView);
    });
    document.getElementById('hhView-items').classList.toggle('hidden', activeHouseholdView !== 'items');
    document.getElementById('hhView-calendar').classList.toggle('hidden', activeHouseholdView !== 'calendar');
    if (activeHouseholdView === 'calendar') renderHouseholdCalendar();
    else renderHouseholdItems();
  }

  function switchMealsView(view) {
    activeMealsView = view === 'calendar' ? 'calendar' : 'list';
    document.querySelectorAll('[data-meals-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mealsView === activeMealsView);
    });
    document.getElementById('mealsView-list').classList.toggle('hidden', activeMealsView !== 'list');
    document.getElementById('mealsView-calendar').classList.toggle('hidden', activeMealsView !== 'calendar');
    if (activeMealsView === 'calendar') renderMealCalendar();
    else renderMeals();
  }

  // ---------- Voice Dictation (Dedicated Mic, Suppresses Auto Keyboard) ----------
  function cleanTranscript(raw, mode) {
    let text = String(raw || '').trim().replace(/[.。]+$/, '').trim();
    if (!text) return '';
    if (mode === 'code') return text.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8);
    if (mode === 'lower') return text.toLowerCase();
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
    if (activeMicBtn === btn) {
      stopVoice();
      return;
    }
    stopVoice();

    const targetId = btn.dataset.voiceTarget;
    const mode = btn.dataset.voiceMode || 'sentence';
    const input = document.getElementById(targetId);
    if (!input) return;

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

    rec.onend = () => stopVoice();

    try {
      rec.start();
    } catch (_) {
      stopVoice();
      showToast('Could not start microphone.');
    }
  }

  // ---------- Startup Reminder Banner (Household Due Within Lead Time) ----------
  function renderReminderBanner() {
    const dueItems = state.household
      .map((h) => ({ h, info: getHouseholdStatusInfo(h) }))
      .filter(({ info }) => info.dueState === 'overdue' || info.dueState === 'soon')
      .sort((a, b) => (a.info.daysUntil ?? 999) - (b.info.daysUntil ?? 999));

    const attentionCount = state.household.filter((h) => getHouseholdStatusInfo(h).overall !== 'ok').length;
    const hhBadge = document.getElementById('householdBadge');
    hhBadge.textContent = String(attentionCount);
    hhBadge.classList.toggle('hidden', attentionCount === 0);

    const banner = document.getElementById('reminderBanner');
    if (reminderDismissed || !dueItems.length) {
      banner.classList.add('hidden');
      return;
    }

    const summary = dueItems
      .slice(0, 3)
      .map(({ h, info }) => `${h.name} (${formatDuePhrase(info.daysUntil)})`)
      .join(' • ');
    const extraCount = dueItems.length > 3 ? ` +${dueItems.length - 3} more` : '';
    document.getElementById('reminderBannerText').textContent = `🔔 Household Due Soon: ${summary}${extraCount}`;
    banner.classList.remove('hidden');
  }

  // ---------- Remembered Extra Items Helper ----------
  function rememberExtraItem(name, store, notes) {
    const cleanName = String(name || '').trim();
    const cleanStore = String(store || 'Other').trim() || 'Other';
    const cleanNotes = String(notes || '').trim();
    if (!cleanName) return;
    const existing = state.extraHistory.find(
      (h) => h.store.toLowerCase() === cleanStore.toLowerCase() && h.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (existing) {
      if (cleanNotes) existing.notes = cleanNotes;
    } else {
      state.extraHistory.push(normalizeExtraHistory({ name: cleanName, store: cleanStore, notes: cleanNotes }));
    }
  }

  function renderExtraHistoryForStore(store) {
    const box = document.getElementById('extraHistoryBox');
    const listEl = document.getElementById('extraHistoryList');
    const titleEl = document.getElementById('extraHistoryTitle');
    const countEl = document.getElementById('extraHistorySelectedCount');

    const matches = state.extraHistory
      .filter((h) => h.store.toLowerCase() === String(store || '').toLowerCase())
      .sort((a, b) => a.name.localeCompare(b.name));

    if (!matches.length) {
      box.classList.add('hidden');
      listEl.innerHTML = '';
      refreshAllOpenModalFabs();
      return;
    }

    box.classList.remove('hidden');
    titleEl.textContent = `Previously bought at ${store} (select one or more):`;

    const selectedCount = matches.filter((h) => extraHistorySel[h.id]?.checked).length;
    countEl.textContent = selectedCount ? `${selectedCount} selected` : '';

    listEl.innerHTML = matches
      .map((h) => {
        const sel = extraHistorySel[h.id] || { checked: false, qty: 1 };
        const alreadyOnList = state.extraItems.some(
          (ex) => ex.store.toLowerCase() === h.store.toLowerCase() && ex.name.toLowerCase() === h.name.toLowerCase()
        );
        return `
          <div class="history-row">
            <label class="history-left">
              <input type="checkbox" data-hist-check="${escHtml(h.id)}" ${sel.checked ? 'checked' : ''} />
              <div>
                <div style="font-weight:700;font-size:0.9rem;">
                  ${escHtml(h.name)}
                  ${alreadyOnList ? `<span class="badge badge-ok">On List</span>` : ''}
                </div>
                ${h.notes ? `<div style="font-size:0.78rem;color:var(--text-muted);">${escHtml(h.notes)}</div>` : ''}
              </div>
            </label>
            <div class="history-right">
              <div class="pkg-counter">
                <button type="button" class="pkg-btn" data-hist-dec="${escHtml(h.id)}" aria-label="Decrease">−</button>
                <span class="pkg-count">${sel.qty}</span>
                <button type="button" class="pkg-btn" data-hist-inc="${escHtml(h.id)}" aria-label="Increase">+</button>
              </div>
              <button type="button" class="history-del-btn" data-hist-del="${escHtml(h.id)}" title="Remove from saved history" aria-label="Remove from saved history">✕</button>
            </div>
          </div>
        `;
      })
      .join('');

    refreshAllOpenModalFabs();
  }

  // ---------- Render: Unified Shopping List ----------
  function getShoppingEntries() {
    const entries = [];

    // 1. Pantry items at Warn or Urgent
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
          qtyPerPackage: item.servingsPerPackage,
          currentQty: item.currentServings,
          notes: item.notes
        });
      }
    });

    // 2. Household items that are low on stock OR due soon/overdue with no spares
    state.household.forEach((h) => {
      const info = getHouseholdStatusInfo(h);
      if (info.needsShopping) {
        const key = `hh:${h.id}`;
        if (!shopPkgCounts[key]) shopPkgCounts[key] = 1;
        entries.push({
          key,
          type: 'household',
          id: h.id,
          name: h.name,
          store: h.store || 'Amazon',
          status: info.overall,
          packageSize: h.modelSize,
          unit: h.unit || 'items',
          qtyPerPackage: h.trackStock ? h.qtyPerPackage : 1,
          currentQty: h.currentQty,
          trackStock: h.trackStock,
          hasSchedule: h.hasSchedule,
          nextDueDate: h.nextDueDate,
          daysUntil: info.daysUntil,
          intervalMonths: h.intervalMonths,
          notes: h.notes
        });
      }
    });

    // 3. Manual Extra items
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
        qtyPerPackage: 1,
        currentQty: 0,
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
      container.innerHTML = `<div class="empty-state">All stocked up! Pantry items, Household supplies/filters, and Extra items automatically appear here by store when low or due soon.</div>`;
      return;
    }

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
            const totalAdd = pkgCount * e.qtyPerPackage;

            const statusBadge =
              e.status === 'urgent'
                ? `<span class="badge badge-urgent">Urgent</span>`
                : e.status === 'warn'
                ? `<span class="badge badge-warn">Low / Due</span>`
                : `<span class="badge badge-neutral">Extra</span>`;

            const typeBadge = e.type === 'household' ? `<span class="badge badge-info">🏠 Household</span>` : '';

            let subLine = '';
            if (e.type === 'inventory') {
              subLine = `Have ${fmtNum(e.currentQty)} ${escHtml(e.unit)}${e.packageSize ? ' • ' + escHtml(e.packageSize) : ''}`;
            } else if (e.type === 'household') {
              const parts = [];
              if (e.trackStock) parts.push(`Have ${fmtNum(e.currentQty)} ${escHtml(e.unit)}`);
              if (e.hasSchedule && e.nextDueDate) parts.push(`${formatDuePhrase(e.daysUntil)} (${e.nextDueDate})`);
              if (e.packageSize) parts.push(escHtml(e.packageSize));
              subLine = parts.join(' • ') || 'Household item';
            } else {
              subLine = e.notes ? escHtml(e.notes) : 'Manual extra item';
            }

            let previewHtml = '';
            if (e.type === 'inventory') {
              previewHtml = `<span class="restock-preview">${pkgCount} × ${fmtNum(e.qtyPerPackage)} = +${fmtNum(totalAdd)} ${escHtml(e.unit)}</span>`;
            } else if (e.type === 'household') {
              previewHtml = e.trackStock
                ? `<span class="restock-preview">${pkgCount} × ${fmtNum(e.qtyPerPackage)} = +${fmtNum(totalAdd)} ${escHtml(e.unit)}</span>`
                : `<span class="restock-preview">Advances +${e.intervalMonths} mo</span>`;
            } else {
              previewHtml = `<span class="restock-preview">Qty: ${pkgCount}</span><button type="button" class="btn btn-secondary btn-sm" data-extra-edit="${escHtml(e.id)}">Edit</button>`;
            }

            return `
              <div class="shop-row ${isChecked ? 'checked' : ''}">
                <label class="shop-left">
                  <input type="checkbox" class="shop-checkbox" data-shop-check="${escHtml(e.key)}" ${isChecked ? 'checked' : ''} />
                  <div>
                    <div class="shop-item-name">${escHtml(e.name)} ${statusBadge} ${typeBadge}</div>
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

    let invCount = 0;
    let hhCount = 0;
    let extraCount = 0;

    checkedEntries.forEach((e) => {
      const pkgCount = Math.max(1, shopPkgCounts[e.key] || 1);
      if (e.type === 'inventory') {
        const item = state.inventory.find((i) => i.id === e.id);
        if (item) {
          item.currentServings = Math.round((item.currentServings + pkgCount * item.servingsPerPackage) * 100) / 100;
          invCount++;
        }
      } else if (e.type === 'household') {
        const h = state.household.find((x) => x.id === e.id);
        if (h) {
          if (h.trackStock) {
            h.currentQty = Math.round((h.currentQty + pkgCount * h.qtyPerPackage) * 100) / 100;
          } else if (h.hasSchedule && h.nextDueDate) {
            h.nextDueDate = addMonthsIso(h.nextDueDate, h.intervalMonths);
          }
          hhCount++;
        }
      } else {
        state.extraItems = state.extraItems.filter((ex) => ex.id !== e.id);
        extraCount++;
      }
      delete shopChecked[e.key];
      shopPkgCounts[e.key] = 1;
    });

    saveState();
    renderAll();
    const parts = [];
    if (invCount) parts.push(`${invCount} pantry`);
    if (hhCount) parts.push(`${hhCount} household`);
    if (extraCount) parts.push(`${extraCount} extra`);
    showToast(`Restocked / cleared: ${parts.join(', ')}.`);
  }

  // ---------- Render: Pantry (Food Inventory) ----------
  function populatePantryFilters() {
    const storeSel = document.getElementById('invStoreFilter');
    const curStore = storeSel.value || 'all';
    const stores = getAllPantryStores();
    storeSel.innerHTML = `<option value="all">All Stores</option>` + stores.map((s) => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');
    storeSel.value = stores.includes(curStore) ? curStore : 'all';

    const catSel = document.getElementById('invCategoryFilter');
    const curCat = catSel.value || 'all';
    const cats = getAllPantryCategories();
    catSel.innerHTML = `<option value="all">All Categories</option>` + cats.map((c) => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
    catSel.value = cats.includes(curCat) ? curCat : 'all';
  }

  function renderInventory() {
    populatePantryFilters();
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
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No pantry items match. Tap <strong>+ Add Food Item</strong> or import your Excel spreadsheet in <strong>Settings</strong>.</div>`;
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

  // ---------- Render: Household Items ----------
  function populateHouseholdFilters() {
    const storeSel = document.getElementById('hhStoreFilter');
    const curStore = storeSel.value || 'all';
    const stores = getAllHouseholdStores();
    storeSel.innerHTML = `<option value="all">All Stores</option>` + stores.map((s) => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');
    storeSel.value = stores.includes(curStore) ? curStore : 'all';

    const catSel = document.getElementById('hhCategoryFilter');
    const curCat = catSel.value || 'all';
    const cats = getAllHouseholdCategories();
    catSel.innerHTML = `<option value="all">All Categories</option>` + cats.map((c) => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
    catSel.value = cats.includes(curCat) ? curCat : 'all';
  }

  function renderHouseholdItems() {
    populateHouseholdFilters();
    const q = document.getElementById('hhSearch').value.trim().toLowerCase();
    const storeF = document.getElementById('hhStoreFilter').value;
    const catF = document.getElementById('hhCategoryFilter').value;
    const statusF = document.getElementById('hhStatusFilter').value;

    const list = state.household
      .filter((h) => {
        if (q && !(`${h.name} ${h.store} ${h.category} ${h.modelSize} ${h.notes}`.toLowerCase().includes(q))) return false;
        if (storeF !== 'all' && h.store !== storeF) return false;
        if (catF !== 'all' && h.category !== catF) return false;
        const info = getHouseholdStatusInfo(h);
        if (statusF === 'attention' && info.overall === 'ok') return false;
        if (statusF === 'scheduled' && !h.hasSchedule) return false;
        if (statusF === 'ok' && info.overall !== 'ok') return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const container = document.getElementById('householdContainer');
    if (!list.length) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No household items yet. Tap <strong>+ Add Household Item</strong> to track furnace filters, water filters, light bulbs, cleaning, or lawn &amp; garden supplies.</div>`;
      return;
    }

    container.innerHTML = list
      .map((h) => {
        const info = getHouseholdStatusInfo(h);
        const badges = [];
        if (info.dueState === 'overdue') badges.push(`<span class="badge badge-urgent">${formatDuePhrase(info.daysUntil)}</span>`);
        else if (info.dueState === 'soon') badges.push(`<span class="badge badge-warn">${formatDuePhrase(info.daysUntil)}</span>`);
        if (h.trackStock) {
          if (info.stockState === 'urgent') badges.push(`<span class="badge badge-urgent">Urgent Stock</span>`);
          else if (info.stockState === 'warn') badges.push(`<span class="badge badge-warn">Low Stock</span>`);
        }
        if (!badges.length) badges.push(`<span class="badge badge-ok">OK</span>`);

        const unit = h.unit || 'items';
        const schedLine = h.hasSchedule && h.nextDueDate
          ? `<div class="card-meta"><span>🔁 Every ${h.intervalMonths} mo</span><span>• Next due: <strong>${escHtml(h.nextDueDate)}</strong></span><span>• Alert ${h.remindDaysBefore}d before</span></div>`
          : '';
        const stockLine = h.trackStock
          ? `<div class="card-meta"><span>Restock: +${fmtNum(h.qtyPerPackage)} ${escHtml(unit)}/pkg</span><span>• Warn ≤ ${fmtNum(h.warnThreshold)}</span><span>• Urgent ≤ ${fmtNum(h.urgentThreshold)}</span></div>`
          : `<div class="card-meta"><span>Buy as needed on schedule</span></div>`;

        const stepperHtml = h.trackStock
          ? `<div class="stepper">
               <button type="button" class="step-btn" data-hh-dec="${escHtml(h.id)}" aria-label="Decrease">−</button>
               <span class="step-val">${fmtNum(h.currentQty)} ${escHtml(unit)}</span>
               <button type="button" class="step-btn" data-hh-inc="${escHtml(h.id)}" aria-label="Increase">+</button>
             </div>`
          : `<span></span>`;

        const replaceBtn = h.hasSchedule && h.nextDueDate
          ? `<button type="button" class="btn btn-sm" data-hh-replace="${escHtml(h.id)}">✓ Replaced</button>`
          : '';

        return `
          <div class="card status-${info.overall}">
            <div class="card-header">
              <div class="card-title">${escHtml(h.name)}</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">${badges.join('')}</div>
            </div>
            <div class="card-meta">
              <span>🏪 ${escHtml(h.store)}</span>
              <span>• ${escHtml(h.category)}</span>
              ${h.modelSize ? `<span>• ${escHtml(h.modelSize)}</span>` : ''}
            </div>
            ${schedLine}
            ${stockLine}
            ${h.notes ? `<div class="card-meta">📝 ${escHtml(h.notes)}</div>` : ''}
            <div class="card-footer">
              ${stepperHtml}
              <div style="display:flex;gap:6px;margin-left:auto;">
                ${replaceBtn}
                <button type="button" class="btn btn-secondary btn-sm" data-hh-edit="${escHtml(h.id)}">Edit</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function markHouseholdReplaced(id) {
    const h = state.household.find((x) => x.id === id);
    if (!h || !h.hasSchedule || !h.nextDueDate) return;
    const baseDate = h.nextDueDate;
    h.nextDueDate = addMonthsIso(baseDate, h.intervalMonths);
    if (h.trackStock && h.currentQty > 0) {
      h.currentQty = Math.max(0, Math.round((h.currentQty - 1) * 100) / 100);
    }
    saveState();
    renderAll();
    showToast(`Marked "${h.name}" replaced — next due ${h.nextDueDate}.`);
  }

  // ---------- Render: Household Calendar (Recurring & Future Projected Cycles) ----------
  function getHouseholdEventsForMonth(year, month) {
    const events = [];
    const targetMonthKey = year * 12 + month;

    state.household.forEach((h) => {
      if (!h.hasSchedule || !h.nextDueDate) return;
      const p = parseIsoParts(h.nextDueDate);
      if (!p) return;
      const startMonthKey = p.y * 12 + p.m;

      if (startMonthKey === targetMonthKey) {
        events.push({ item: h, dateIso: h.nextDueDate, isProjected: false });
      } else if (startMonthKey < targetMonthKey && h.intervalMonths >= 1) {
        let curIso = h.nextDueDate;
        for (let step = 0; step < 120; step++) {
          curIso = addMonthsIso(curIso, h.intervalMonths);
          const cp = parseIsoParts(curIso);
          if (!cp) break;
          const curKey = cp.y * 12 + cp.m;
          if (curKey === targetMonthKey) {
            events.push({ item: h, dateIso: curIso, isProjected: true });
            break;
          }
          if (curKey > targetMonthKey) break;
        }
      }
    });

    return events.sort((a, b) => a.dateIso.localeCompare(b.dateIso) || a.item.name.localeCompare(b.item.name));
  }

  function renderHouseholdCalendar() {
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    document.getElementById('hhCalMonthLabel').textContent = `${monthNames[hhCalMonth]} ${hhCalYear}`;

    const firstDay = new Date(hhCalYear, hhCalMonth, 1).getDay();
    const daysInMonth = new Date(hhCalYear, hhCalMonth + 1, 0).getDate();
    const todayIso = todayIsoLocal();
    const monthEvents = getHouseholdEventsForMonth(hhCalYear, hhCalMonth);

    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push(`<div class="cal-cell empty"></div>`);

    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${hhCalYear}-${String(hhCalMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayEvs = monthEvents.filter((ev) => ev.dateIso === iso);
      const chips = dayEvs
        .map((ev) => {
          const days = getDaysUntilDue(ev.dateIso);
          let cls = 'hh-future';
          if (!ev.isProjected && days !== null) {
            if (days <= 0) cls = 'hh-overdue';
            else if (days <= ev.item.remindDaysBefore) cls = 'hh-soon';
          }
          return `<div class="cal-chip ${cls}" title="${escHtml(ev.item.name)} (${escHtml(ev.item.store)})">${escHtml(ev.item.name)}</div>`;
        })
        .join('');
      cells.push(`
        <div class="cal-cell ${iso === todayIso ? 'today' : ''}" data-hh-cal-day="${iso}">
          <div class="cal-day-num">${d}</div>
          ${chips}
        </div>
      `);
    }
    document.getElementById('hhCalGrid').innerHTML = cells.join('');

    const summaryEl = document.getElementById('hhMonthSummary');
    if (!monthEvents.length) {
      summaryEl.innerHTML = `<h3>Due in ${monthNames[hhCalMonth]} ${hhCalYear}</h3><div class="settings-note">No recurring household replacements scheduled for this month.</div>`;
    } else {
      summaryEl.innerHTML =
        `<h3>Due in ${monthNames[hhCalMonth]} ${hhCalYear} (${monthEvents.length})</h3>` +
        monthEvents
          .map((ev) => {
            const h = ev.item;
            const days = getDaysUntilDue(ev.dateIso);
            const tag = ev.isProjected
              ? `<span class="badge badge-info">Projected</span>`
              : days <= 0
              ? `<span class="badge badge-urgent">${formatDuePhrase(days)}</span>`
              : days <= h.remindDaysBefore
              ? `<span class="badge badge-warn">${formatDuePhrase(days)}</span>`
              : `<span class="badge badge-ok">${escHtml(ev.dateIso)}</span>`;
            return `
              <div class="month-due-row">
                <div>
                  <strong>${escHtml(h.name)}</strong> ${tag}
                  <div class="shop-sub">${escHtml(ev.dateIso)} • 🏪 ${escHtml(h.store)}${h.modelSize ? ' • ' + escHtml(h.modelSize) : ''} • Every ${h.intervalMonths} mo</div>
                </div>
                <div style="display:flex;gap:6px;">
                  ${!ev.isProjected ? `<button type="button" class="btn btn-sm" data-hh-replace="${escHtml(h.id)}">✓ Replaced</button>` : ''}
                  <button type="button" class="btn btn-secondary btn-sm" data-hh-edit="${escHtml(h.id)}">Edit</button>
                </div>
              </div>
            `;
          })
          .join('');
    }
  }

  function openHhDayModal(iso) {
    activeHhDayIso = iso;
    document.getElementById('hhDayModalTitle').textContent = `Household Due — ${iso}`;
    const p = parseIsoParts(iso);
    const evs = p ? getHouseholdEventsForMonth(p.y, p.m).filter((e) => e.dateIso === iso) : [];
    const listEl = document.getElementById('hhDayList');

    if (!evs.length) {
      listEl.innerHTML = `<div class="settings-note">No recurring replacements due on ${escHtml(iso)}.</div>`;
    } else {
      listEl.innerHTML = evs
        .map((ev) => {
          const h = ev.item;
          return `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px;background:var(--surface-alt);border-radius:10px;flex-wrap:wrap;">
              <div>
                <strong>${escHtml(h.name)}</strong>
                ${ev.isProjected ? `<span class="badge badge-info">Projected Cycle</span>` : ''}
                <div class="shop-sub">🏪 ${escHtml(h.store)} • ${escHtml(h.category)}${h.modelSize ? ' • ' + escHtml(h.modelSize) : ''}</div>
              </div>
              <div style="display:flex;gap:6px;">
                ${!ev.isProjected ? `<button type="button" class="btn btn-sm" data-hh-day-replace="${escHtml(h.id)}">✓ Replaced</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" data-hh-day-edit="${escHtml(h.id)}">Edit</button>
              </div>
            </div>
          `;
        })
        .join('');
    }
    document.getElementById('hhDayModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
  }

  // ---------- Render: Meals & Embedded Meal Calendar ----------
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

  function renderMealCalendar() {
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    document.getElementById('calMonthLabel').textContent = `${monthNames[mealCalMonth]} ${mealCalYear}`;

    const firstDay = new Date(mealCalYear, mealCalMonth, 1).getDay();
    const daysInMonth = new Date(mealCalYear, mealCalMonth + 1, 0).getDate();
    const todayIso = todayIsoLocal();

    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push(`<div class="cal-cell empty"></div>`);

    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${mealCalYear}-${String(mealCalMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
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
      sel.innerHTML = `<option value="">(Create a meal on the Meals List first)</option>`;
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

  // ---------- Modals: Food, Household, Extra, Meal ----------
  function openFoodModal(item = null) {
    document.getElementById('foodModalTitle').textContent = item ? 'Edit Food Item' : 'Add Food Item';
    document.getElementById('foodId').value = item ? item.id : '';
    document.getElementById('foodName').value = item ? item.name : '';
    populateSelectWithValue(document.getElementById('foodStore'), getAllPantryStores(), item ? item.store : 'Costco', 'Costco');
    populateSelectWithValue(document.getElementById('foodCategory'), getAllPantryCategories(), item ? item.category : 'Pantry & Sauces', 'Pantry & Sauces');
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

  function syncHouseholdModalToggles() {
    const trackStock = document.getElementById('hhTrackStock').checked;
    const hasSched = document.getElementById('hhHasSchedule').checked;
    document.getElementById('hhStockFields').classList.toggle('hidden', !trackStock);
    document.getElementById('hhScheduleFields').classList.toggle('hidden', !hasSched);
    if (hasSched && !document.getElementById('hhNextDueDate').value) {
      const months = Math.max(1, Math.round(toNum(document.getElementById('hhIntervalMonths').value, 3)));
      document.getElementById('hhNextDueDate').value = addMonthsIso(todayIsoLocal(), months);
    }
    refreshAllOpenModalFabs();
  }

  function openHouseholdModal(item = null) {
    document.getElementById('hhModalTitle').textContent = item ? 'Edit Household Item' : 'Add Household Item';
    document.getElementById('hhId').value = item ? item.id : '';
    document.getElementById('hhName').value = item ? item.name : '';
    populateSelectWithValue(document.getElementById('hhStore'), getAllHouseholdStores(), item ? item.store : 'Amazon', 'Amazon');
    populateSelectWithValue(document.getElementById('hhCategory'), getAllHouseholdCategories(), item ? item.category : 'Filters', 'Filters');
    document.getElementById('hhModelSize').value = item ? item.modelSize : '';
    document.getElementById('hhUnit').value = item ? item.unit || 'items' : 'items';

    document.getElementById('hhTrackStock').checked = item ? item.trackStock : true;
    document.getElementById('hhCurrentQty').value = item ? item.currentQty : 1;
    document.getElementById('hhQtyPerPkg').value = item ? item.qtyPerPackage : 1;
    document.getElementById('hhWarn').value = item ? item.warnThreshold : 1;
    document.getElementById('hhUrgent').value = item ? item.urgentThreshold : 0;

    document.getElementById('hhHasSchedule').checked = item ? item.hasSchedule : false;
    document.getElementById('hhIntervalMonths').value = item ? item.intervalMonths : 3;
    document.getElementById('hhNextDueDate').value = item ? item.nextDueDate : '';
    document.getElementById('hhRemindDays').value = item ? item.remindDaysBefore : 7;

    document.getElementById('hhNotes').value = item ? item.notes : '';
    document.getElementById('btnDeleteHousehold').classList.toggle('hidden', !item);

    document.getElementById('householdModal').classList.remove('hidden');
    syncHouseholdModalToggles();
  }

  function openExtraModal(ex = null) {
    extraHistorySel = {};
    document.getElementById('extraForm').reset();
    document.getElementById('extraModalTitle').textContent = ex ? 'Edit Extra Shopping Item' : 'Add Extra Shopping Item';
    document.getElementById('btnSaveExtra').textContent = ex ? 'Save Changes' : 'Add to List';
    document.getElementById('extraId').value = ex ? ex.id : '';
    document.getElementById('extraName').value = ex ? ex.name : '';
    document.getElementById('extraNameLabel').textContent = ex ? 'Item Name *' : 'Or Add a New Item';

    const defaultStore = ex ? ex.store : activeShopStore !== 'All' ? activeShopStore : 'Costco';
    const storeSel = document.getElementById('extraStore');
    populateSelectWithValue(storeSel, getAllStoresCombined(), defaultStore, 'Costco');

    const key = ex ? `ext:${ex.id}` : null;
    document.getElementById('extraQty').value = ex ? Math.max(1, shopPkgCounts[key] || ex.qty || 1) : 1;
    document.getElementById('extraNotes').value = ex ? ex.notes : '';
    document.getElementById('btnDeleteExtra').classList.toggle('hidden', !ex);

    if (ex) {
      document.getElementById('extraHistoryBox').classList.add('hidden');
    } else {
      renderExtraHistoryForStore(storeSel.value);
    }

    document.getElementById('extraModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
  }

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

  // ---------- Settings & Legend ----------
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

  // ---------- Manual-Only Update Check ----------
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
        document.getElementById('settingsModal').classList.add('hidden');
        const banner = document.getElementById('updateBanner');
        document.getElementById('updateBannerText').textContent = `New version available: ${remoteVer}${remote.notes ? ' — ' + remote.notes : ''}`;
        banner.classList.remove('hidden');
        if (swRegistration) swRegistration.update().catch(() => {});
      } else {
        statusEl.textContent = `You're already on the latest version (${APP_VERSION}).`;
        showToast(`Already up to date (${APP_VERSION}).`);
      }
    } catch (_) {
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
        if (swRegistration.waiting) swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
        await swRegistration.unregister();
      }
    } catch (_) {}
    window.location.reload();
  }

  // ---------- Excel (.xlsx) Import & Export (3-tab compatible + optional 4th Household tab) ----------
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
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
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
          if (wb.SheetNames.includes('Household')) state.household = [];
        }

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

        if (wb.SheetNames.includes('Household')) {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets['Household'], { defval: '' });
          rows.forEach((r) => {
            const name = String(r['Item'] || r['ITEM'] || '').trim();
            if (!name) return;
            const nextDue = parseExcelDate(r['Next Due Date']);
            const trackStr = String(r['Track Stock'] ?? 'Yes').trim().toLowerCase();
            const incoming = normalizeHouseholdItem({
              name,
              category: r['Category'] || 'Other',
              store: r['Store'] || 'Amazon',
              modelSize: r['Model / Size'] || r['Package Size'] || '',
              unit: r['Unit'] || 'items',
              trackStock: !(trackStr === 'no' || trackStr === 'false' || trackStr === '0'),
              currentQty: r['Current Qty'],
              qtyPerPackage: r['Qty per Package'],
              warnThreshold: r['Warn Threshold'],
              urgentThreshold: r['Urgent Threshold'],
              hasSchedule: Boolean(nextDue || r['Replace Every (Months)']),
              intervalMonths: r['Replace Every (Months)'] || 3,
              nextDueDate: nextDue,
              remindDaysBefore: r['Remind Days Before'] === '' ? 7 : r['Remind Days Before'],
              notes: r['Notes'] || ''
            });
            const existingIdx = state.household.findIndex((h) => h.name.toLowerCase() === name.toLowerCase());
            if (existingIdx >= 0) {
              state.household[existingIdx] = { ...state.household[existingIdx], ...incoming, id: state.household[existingIdx].id };
            } else {
              state.household.push(incoming);
            }
          });
        }

        saveState();
        renderAll();
        document.getElementById('settingsModal').classList.add('hidden');
        showToast(`Excel imported: ${state.inventory.length} pantry, ${state.household.length} household, ${state.meals.length} meals.`);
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

    const hhRows = state.household.map((h) => ({
      Item: h.name,
      Category: h.category,
      Store: h.store,
      'Model / Size': h.modelSize,
      Unit: h.unit,
      'Track Stock': h.trackStock ? 'Yes' : 'No',
      'Current Qty': h.currentQty,
      'Qty per Package': h.qtyPerPackage,
      'Warn Threshold': h.warnThreshold,
      'Urgent Threshold': h.urgentThreshold,
      'Replace Every (Months)': h.hasSchedule ? h.intervalMonths : '',
      'Next Due Date': h.hasSchedule ? h.nextDueDate : '',
      'Remind Days Before': h.hasSchedule ? h.remindDaysBefore : '',
      Notes: h.notes
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hhRows), 'Household');

    const stamp = todayIsoLocal();
    XLSX.writeFile(wb, `ShoppingList_Export_${stamp}.xlsx`);
    showToast('Excel workbook exported.');
  }

  // ---------- JSON Backup & Restore ----------
  function exportJsonBackup() {
    const stamp = todayIsoLocal();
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
          household: Array.isArray(parsed.household) ? parsed.household.map(normalizeHouseholdItem) : [],
          meals: Array.isArray(parsed.meals) ? parsed.meals.map(normalizeMeal) : [],
          schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
          extraItems: Array.isArray(parsed.extraItems) ? parsed.extraItems.map(normalizeExtra) : [],
          extraHistory: Array.isArray(parsed.extraHistory) ? parsed.extraHistory.map(normalizeExtraHistory) : []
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
    renderReminderBanner();
    renderShoppingList();
    renderInventory();
    renderHouseholdItems();
    renderHouseholdCalendar();
    renderMeals();
    renderMealCalendar();
    renderLegend();
  }

  // ---------- Event Wiring ----------
  function wireEvents() {
    document.getElementById('btnThemeToggle').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    });
    document.getElementById('btnOpenSettings').addEventListener('click', () => {
      document.getElementById('updateCheckStatus').textContent = '';
      renderLegend();
      document.getElementById('settingsModal').classList.remove('hidden');
      refreshAllOpenModalFabs();
    });

    document.getElementById('btnViewReminders').addEventListener('click', () => {
      switchTab('household');
      switchHouseholdView('items');
      document.getElementById('hhStatusFilter').value = 'attention';
      renderHouseholdItems();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    document.getElementById('btnDismissReminder').addEventListener('click', () => {
      reminderDismissed = true;
      document.getElementById('reminderBanner').classList.add('hidden');
    });

    document.getElementById('btnCheckUpdates').addEventListener('click', manualCheckForUpdates);
    document.getElementById('btnApplyUpdate').addEventListener('click', applyManualUpdate);
    document.getElementById('btnDismissUpdate').addEventListener('click', () => {
      document.getElementById('updateBanner').classList.add('hidden');
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.querySelectorAll('[data-hh-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchHouseholdView(btn.dataset.hhView));
    });
    document.querySelectorAll('[data-meals-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchMealsView(btn.dataset.mealsView));
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopVoice();
        document.getElementById(btn.dataset.closeModal).classList.add('hidden');
      });
    });

    document.addEventListener('click', (e) => {
      const mic = e.target.closest('.mic-btn');
      if (mic) {
        e.preventDefault();
        startVoiceForButton(mic);
      }
    });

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

    document.getElementById('extraStore').addEventListener('change', (e) => {
      if (!document.getElementById('extraId').value) {
        renderExtraHistoryForStore(e.target.value);
      }
    });

    document.getElementById('extraHistoryList').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-hist-check]');
      if (!cb) return;
      const id = cb.dataset.histCheck;
      if (!extraHistorySel[id]) extraHistorySel[id] = { checked: false, qty: 1 };
      extraHistorySel[id].checked = cb.checked;
      renderExtraHistoryForStore(document.getElementById('extraStore').value);
    });

    document.getElementById('extraHistoryList').addEventListener('click', (e) => {
      const inc = e.target.closest('[data-hist-inc]');
      if (inc) {
        const id = inc.dataset.histInc;
        if (!extraHistorySel[id]) extraHistorySel[id] = { checked: true, qty: 1 };
        extraHistorySel[id].qty += 1;
        extraHistorySel[id].checked = true;
        renderExtraHistoryForStore(document.getElementById('extraStore').value);
        return;
      }
      const dec = e.target.closest('[data-hist-dec]');
      if (dec) {
        const id = dec.dataset.histDec;
        if (!extraHistorySel[id]) extraHistorySel[id] = { checked: true, qty: 1 };
        extraHistorySel[id].qty = Math.max(1, extraHistorySel[id].qty - 1);
        renderExtraHistoryForStore(document.getElementById('extraStore').value);
        return;
      }
      const del = e.target.closest('[data-hist-del]');
      if (del) {
        const id = del.dataset.histDel;
        const h = state.extraHistory.find((x) => x.id === id);
        if (!window.confirm(`Remove "${h ? h.name : 'this item'}" from saved ${h ? h.store : ''} history?`)) return;
        state.extraHistory = state.extraHistory.filter((x) => x.id !== id);
        delete extraHistorySel[id];
        saveState();
        renderExtraHistoryForStore(document.getElementById('extraStore').value);
      }
    });

    document.getElementById('extraForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('extraId').value;
      const store = document.getElementById('extraStore').value;
      const typedName = document.getElementById('extraName').value.trim();
      const typedQty = Math.max(1, Math.round(toNum(document.getElementById('extraQty').value, 1)));
      const typedNotes = document.getElementById('extraNotes').value.trim();

      if (id) {
        if (!typedName) {
          showToast('Please enter an item name.');
          return;
        }
        const ex = normalizeExtra({ id, name: typedName, store, qty: typedQty, notes: typedNotes });
        const idx = state.extraItems.findIndex((x) => x.id === id);
        if (idx >= 0) state.extraItems[idx] = ex;
        shopPkgCounts[`ext:${ex.id}`] = typedQty;
        rememberExtraItem(ex.name, ex.store, ex.notes);
        saveState();
        document.getElementById('extraModal').classList.add('hidden');
        renderShoppingList();
        showToast(`Updated "${ex.name}".`);
        return;
      }

      let addedCount = 0;
      const storeHistory = state.extraHistory.filter((h) => h.store.toLowerCase() === store.toLowerCase());
      storeHistory.forEach((h) => {
        const sel = extraHistorySel[h.id];
        if (!sel || !sel.checked) return;
        const existingActive = state.extraItems.find(
          (ex) => ex.store.toLowerCase() === h.store.toLowerCase() && ex.name.toLowerCase() === h.name.toLowerCase()
        );
        if (existingActive) {
          existingActive.qty += sel.qty;
          shopPkgCounts[`ext:${existingActive.id}`] = existingActive.qty;
        } else {
          const ex = normalizeExtra({ name: h.name, store: h.store, qty: sel.qty, notes: h.notes });
          state.extraItems.push(ex);
          shopPkgCounts[`ext:${ex.id}`] = ex.qty;
        }
        addedCount++;
      });

      if (typedName) {
        const existingActive = state.extraItems.find(
          (ex) => ex.store.toLowerCase() === store.toLowerCase() && ex.name.toLowerCase() === typedName.toLowerCase()
        );
        if (existingActive) {
          existingActive.qty += typedQty;
          if (typedNotes) existingActive.notes = typedNotes;
          shopPkgCounts[`ext:${existingActive.id}`] = existingActive.qty;
        } else {
          const ex = normalizeExtra({ name: typedName, store, qty: typedQty, notes: typedNotes });
          state.extraItems.push(ex);
          shopPkgCounts[`ext:${ex.id}`] = typedQty;
        }
        rememberExtraItem(typedName, store, typedNotes);
        addedCount++;
      }

      if (!addedCount) {
        showToast('Check at least one saved item or enter a new item name.');
        return;
      }

      saveState();
      document.getElementById('extraModal').classList.add('hidden');
      renderShoppingList();
      showToast(`Added ${addedCount} item${addedCount > 1 ? 's' : ''} to ${store}.`);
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
                if (ing.ingredientName.toLowerCase() === oldName.toLowerCase()) ing.ingredientName = data.name;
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
      if (!window.confirm(`Delete "${item ? item.name : 'this food item'}" from Pantry?`)) return;
      state.inventory = state.inventory.filter((i) => i.id !== id);
      delete shopChecked[`inv:${id}`];
      delete shopPkgCounts[`inv:${id}`];
      saveState();
      document.getElementById('foodModal').classList.add('hidden');
      renderAll();
      showToast('Food item deleted.');
    });

    ['hhSearch', 'hhStoreFilter', 'hhCategoryFilter', 'hhStatusFilter'].forEach((id) => {
      document.getElementById(id).addEventListener('input', renderHouseholdItems);
      document.getElementById(id).addEventListener('change', renderHouseholdItems);
    });
    document.getElementById('btnAddHousehold').addEventListener('click', () => openHouseholdModal(null));
    document.getElementById('hhTrackStock').addEventListener('change', syncHouseholdModalToggles);
    document.getElementById('hhHasSchedule').addEventListener('change', syncHouseholdModalToggles);

    document.getElementById('householdContainer').addEventListener('click', (e) => {
      const inc = e.target.closest('[data-hh-inc]');
      if (inc) {
        const h = state.household.find((x) => x.id === inc.dataset.hhInc);
        if (h) {
          h.currentQty = Math.round((h.currentQty + 1) * 100) / 100;
          saveState();
          renderAll();
        }
        return;
      }
      const dec = e.target.closest('[data-hh-dec]');
      if (dec) {
        const h = state.household.find((x) => x.id === dec.dataset.hhDec);
        if (h) {
          h.currentQty = Math.max(0, Math.round((h.currentQty - 1) * 100) / 100);
          saveState();
          renderAll();
        }
        return;
      }
      const rep = e.target.closest('[data-hh-replace]');
      if (rep) {
        markHouseholdReplaced(rep.dataset.hhReplace);
        return;
      }
      const edit = e.target.closest('[data-hh-edit]');
      if (edit) {
        const h = state.household.find((x) => x.id === edit.dataset.hhEdit);
        if (h) openHouseholdModal(h);
      }
    });

    document.getElementById('hhMonthSummary').addEventListener('click', (e) => {
      const rep = e.target.closest('[data-hh-replace]');
      if (rep) {
        markHouseholdReplaced(rep.dataset.hhReplace);
        return;
      }
      const edit = e.target.closest('[data-hh-edit]');
      if (edit) {
        const h = state.household.find((x) => x.id === edit.dataset.hhEdit);
        if (h) openHouseholdModal(h);
      }
    });

    document.getElementById('householdForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('hhId').value;
      const name = document.getElementById('hhName').value.trim();
      if (!name) return;
      const trackStock = document.getElementById('hhTrackStock').checked;
      const hasSchedule = document.getElementById('hhHasSchedule').checked;
      const nextDueDate = hasSchedule ? document.getElementById('hhNextDueDate').value.trim() : '';
      if (hasSchedule && !nextDueDate) {
        showToast('Please pick a Next Due Date for the recurring schedule.');
        return;
      }
      const data = normalizeHouseholdItem({
        id: id || uid('hh'),
        name,
        store: document.getElementById('hhStore').value,
        category: document.getElementById('hhCategory').value,
        modelSize: document.getElementById('hhModelSize').value.trim(),
        unit: document.getElementById('hhUnit').value.trim() || 'items',
        trackStock,
        currentQty: document.getElementById('hhCurrentQty').value,
        qtyPerPackage: document.getElementById('hhQtyPerPkg').value,
        warnThreshold: document.getElementById('hhWarn').value,
        urgentThreshold: document.getElementById('hhUrgent').value,
        hasSchedule,
        intervalMonths: document.getElementById('hhIntervalMonths').value,
        nextDueDate,
        remindDaysBefore: document.getElementById('hhRemindDays').value,
        notes: document.getElementById('hhNotes').value.trim()
      });

      if (id) {
        const idx = state.household.findIndex((x) => x.id === id);
        if (idx >= 0) state.household[idx] = data;
      } else {
        state.household.push(data);
      }
      saveState();
      document.getElementById('householdModal').classList.add('hidden');
      renderAll();
      showToast(id ? `Updated "${data.name}".` : `Added "${data.name}".`);
    });

    document.getElementById('btnDeleteHousehold').addEventListener('click', () => {
      const id = document.getElementById('hhId').value;
      if (!id) return;
      const h = state.household.find((x) => x.id === id);
      if (!window.confirm(`Delete "${h ? h.name : 'this household item'}"?`)) return;
      state.household = state.household.filter((x) => x.id !== id);
      delete shopChecked[`hh:${id}`];
      delete shopPkgCounts[`hh:${id}`];
      saveState();
      document.getElementById('householdModal').classList.add('hidden');
      renderAll();
      showToast('Household item deleted.');
    });

    document.getElementById('btnHhPrevMonth').addEventListener('click', () => {
      hhCalMonth--;
      if (hhCalMonth < 0) { hhCalMonth = 11; hhCalYear--; }
      renderHouseholdCalendar();
    });
    document.getElementById('btnHhNextMonth').addEventListener('click', () => {
      hhCalMonth++;
      if (hhCalMonth > 11) { hhCalMonth = 0; hhCalYear++; }
      renderHouseholdCalendar();
    });
    document.getElementById('hhCalGrid').addEventListener('click', (e) => {
      const cell = e.target.closest('[data-hh-cal-day]');
      if (cell) openHhDayModal(cell.dataset.hhCalDay);
    });
    document.getElementById('hhDayList').addEventListener('click', (e) => {
      const rep = e.target.closest('[data-hh-day-replace]');
      if (rep) {
        markHouseholdReplaced(rep.dataset.hhDayReplace);
        if (activeHhDayIso) openHhDayModal(activeHhDayIso);
        return;
      }
      const edit = e.target.closest('[data-hh-day-edit]');
      if (edit) {
        const h = state.household.find((x) => x.id === edit.dataset.hhDayEdit);
        document.getElementById('hhDayModal').classList.add('hidden');
        if (h) openHouseholdModal(h);
      }
    });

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

    document.getElementById('btnPrevMonth').addEventListener('click', () => {
      mealCalMonth--;
      if (mealCalMonth < 0) { mealCalMonth = 11; mealCalYear--; }
      renderMealCalendar();
    });
    document.getElementById('btnNextMonth').addEventListener('click', () => {
      mealCalMonth++;
      if (mealCalMonth > 11) { mealCalMonth = 0; mealCalYear++; }
      renderMealCalendar();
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
      renderMealCalendar();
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
        renderMealCalendar();
        openDayModal(activeDayIso);
      }
    });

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

    document.getElementById('btnScrollTop').addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    document.getElementById('btnScrollBottom').addEventListener('click', () => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    });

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
          .then((reg) => { swRegistration = reg; })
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

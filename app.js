(() => {
  'use strict';

  const APP_VERSION = 'v19';
  const STORAGE_KEY = 'shopping_list_pwa_v1';
  const ADD_NEW_STORE_VAL = '__ADD_NEW_STORE__';
  const ADD_NEW_CAT_VAL = '__ADD_NEW_CAT__';
  const VALID_STEP_INCREMENTS = [0.25, 0.5, 1];
  const UNDO_TOAST_MS = 10000;

  const DEFAULT_PANTRY_STORES = ['Costco', "Trader Joe's", 'Fred Meyer', 'Walmart', 'Other'];
  const DEFAULT_HOUSEHOLD_STORES = ['Amazon', 'Home Depot', "Lowe's", 'Ace Hardware', 'Walmart', 'Costco', 'Fred Meyer', "Trader Joe's", 'Other'];
  const DEFAULT_PANTRY_CATEGORIES = [
    'Salsa & Sauces',
    'Pasta',
    'Dairy & Refrigerated',
    'Proteins',
    'Produce',
    'Frozen',
    'Nuts',
    'Snacks',
    'Dried Fruit',
    'Cereal'
  ];
  const DEFAULT_HOUSEHOLD_CATEGORIES = [
    'Filters',
    'Lighting',
    'Cleaning Supplies',
    'Hygiene Supplies',
    'Automotive',
    'Lawn & Garden',
    'Hardware'
  ];

  const BG_THEMES = [
    { id: 'default',    name: 'Default',         sub: 'Forest Green • Static',     animated: false, icon: '🌿' },
    { id: 'royal-gold', name: 'Royal Blue & Gold', sub: 'Classic • Static',        animated: false, icon: '👑' },
    { id: 'christmas',  name: 'Christmas',       sub: 'Evergreen • Snowflakes',    animated: true,  icon: '🎄' },
    { id: 'winter',     name: 'Winter',          sub: 'Frost Blue • Snowfall',     animated: true,  icon: '❄️' },
    { id: 'spring',     name: 'Spring / Easter', sub: 'Meadow • Cherry Blossoms',  animated: true,  icon: '🌸' },
    { id: 'july4',      name: '4th of July',     sub: 'Navy • Stars & Sparkles',   animated: true,  icon: '🎆' },
    { id: 'autumn',     name: 'Autumn',          sub: 'Harvest • Falling Leaves',  animated: true,  icon: '🍁' }
  ];

  // ---------- State ----------
  let state = loadState();
  let activeTab = 'shopping';
  let activeHouseholdView = 'items';
  let activeMealsView = 'list';
  let activeShopStore = 'All';
  let collapsedStores = {};
  let shopChecked = state.shopChecked || {};
  let shopPkgCounts = state.shopPkgCounts || {};
  let extraHistorySel = {};
  let extraInvSel = {};
  let extraHhSel = {};
  let reminderDismissed = false;
  let hhDueDateManuallyEdited = false;

  // Cursor position tracker for non-erasing voice dictation
  const cursorMap = {};
  const prevStoreValue = { food: 'Costco', hh: 'Amazon', extra: 'Costco' };
  const prevCatValue = { food: 'Salsa & Sauces', hh: 'Filters' };

  const nowDate = new Date();
  let mealCalYear = nowDate.getFullYear();
  let mealCalMonth = nowDate.getMonth();
  let hhCalYear = nowDate.getFullYear();
  let hhCalMonth = nowDate.getMonth();
  let activeDayIso = null;
  let activeHhDayIso = null;
  let activeIngRowBtn = null;
  let activeCompRowBtn = null;
  let ingPickerCat = 'All';
  let mealPickerType = 'All';
  const MEAL_TYPE_ORDER = { Breakfast: 0, Lunch: 1, Dinner: 2, Snack: 3 };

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
      bgTheme: 'default',
      bgAnimate: true,
      customStores: [],
      customPantryCategories: [],
      customHouseholdCategories: [],
      stepIncrement: 0.5,
      inventory: [],
      household: [],
      meals: [],
      components: [],
      schedule: [],
      extraItems: [],
      extraHistory: [],
      cookHistory: [],
      shopChecked: {},
      shopPkgCounts: {},
      manualShopItems: {}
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
      const validThemeIds = new Set(BG_THEMES.map((t) => t.id));
      const bgTheme = validThemeIds.has(parsed.bgTheme) ? parsed.bgTheme : 'default';
      const customStores = Array.isArray(parsed.customStores)
        ? Array.from(new Set(parsed.customStores.map((s) => String(s || '').trim()).filter(Boolean)))
        : [];
      const customPantryCategories = Array.isArray(parsed.customPantryCategories)
        ? Array.from(new Set(parsed.customPantryCategories.map((c) => migratePantryCategory(c)).filter(Boolean)))
        : [];
      const customHouseholdCategories = Array.isArray(parsed.customHouseholdCategories)
        ? Array.from(new Set(parsed.customHouseholdCategories.map((c) => migrateHouseholdCategory(c)).filter(Boolean)))
        : [];
      const parsedStep = parseFloat(parsed.stepIncrement);
      const stepIncrement = VALID_STEP_INCREMENTS.includes(parsedStep) ? parsedStep : 0.5;
      return {
        ...base,
        ...parsed,
        bgTheme,
        bgAnimate: parsed.bgAnimate !== undefined ? Boolean(parsed.bgAnimate) : true,
        customStores,
        customPantryCategories,
        customHouseholdCategories,
        stepIncrement,
        inventory: Array.isArray(parsed.inventory) ? parsed.inventory.map(normalizeInvItem) : [],
        household: Array.isArray(parsed.household) ? parsed.household.map(normalizeHouseholdItem) : [],
        meals: Array.isArray(parsed.meals) ? parsed.meals.map(normalizeMeal) : [],
        components: Array.isArray(parsed.components) ? parsed.components.map(normalizeComponent) : [],
        schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
        extraItems,
        extraHistory,
        cookHistory: Array.isArray(parsed.cookHistory) ? parsed.cookHistory.slice(-25) : [],
        shopChecked: parsed.shopChecked && typeof parsed.shopChecked === 'object' ? { ...parsed.shopChecked } : {},
        shopPkgCounts: parsed.shopPkgCounts && typeof parsed.shopPkgCounts === 'object' ? { ...parsed.shopPkgCounts } : {},
        manualShopItems: parsed.manualShopItems && typeof parsed.manualShopItems === 'object' ? { ...parsed.manualShopItems } : {}
      };
    } catch (e) {
      console.error('Failed to load state:', e);
      return defaultState();
    }
  }

  function migratePantryCategory(cat) {
    const clean = String(cat || '').trim();
    if (!clean) return 'Salsa & Sauces';
    const lower = clean.toLowerCase();
    if (lower === 'pantry & sauces' || lower === 'pantry and sauces') return 'Salsa & Sauces';
    if (lower === 'grains & pasta' || lower === 'grains and pasta') return 'Pasta';
    return clean;
  }

  function migrateHouseholdCategory(cat) {
    const clean = String(cat || '').trim();
    if (!clean) return 'Filters';
    if (clean.toLowerCase() === 'cleaning') return 'Cleaning Supplies';
    return clean;
  }

  function getStepIncrement() {
    const v = parseFloat(state.stepIncrement);
    return VALID_STEP_INCREMENTS.includes(v) ? v : 0.5;
  }

  function normalizeInvItem(item) {
    const trackStock = item.trackStock !== undefined ? Boolean(item.trackStock) : true;
    return {
      id: item.id || uid('inv'),
      name: String(item.name || item.item || '').trim(),
      category: migratePantryCategory(item.category),
      store: String(item.store || 'Other').trim() || 'Other',
      packageSize: String(item.packageSize || '').trim(),
      unit: String(item.unit || 'servings').trim() || 'servings',
      trackStock,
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
      category: migrateHouseholdCategory(h.category),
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

  function normalizeComponent(c) {
    return {
      id: c.id || uid('comp'),
      name: String(c.name || '').trim(),
      notes: String(c.notes || '').trim(),
      ingredients: Array.isArray(c.ingredients)
        ? c.ingredients
            .map((ing) => ({
              ingredientName: String(ing.ingredientName || ing.name || '').trim(),
              servingsUsed: Math.max(0.25, toNum(ing.servingsUsed, 1))
            }))
            .filter((ing) => ing.ingredientName)
        : []
    };
  }

  function normalizeMeal(m) {
    return {
      id: m.id || uid('meal'),
      name: String(m.name || '').trim(),
      mealType: String(m.mealType || 'Dinner').trim() || 'Dinner',
      code: String(m.code || autoCode(m.name || '')).trim().toUpperCase(),
      notes: String(m.notes || '').trim(),
      components: Array.isArray(m.components)
        ? m.components
            .map((comp) => ({
              componentId: String(comp.componentId || '').trim(),
              componentName: String(comp.componentName || comp.name || '').trim(),
              servingsUsed: Math.max(0.25, toNum(comp.servingsUsed, 1))
            }))
            .filter((comp) => comp.componentId || comp.componentName)
        : [],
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
    state.shopChecked = shopChecked;
    state.shopPkgCounts = shopPkgCounts;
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

  function showToast(msg, duration = 2600, action = null) {
    const el = document.getElementById('toast');
    el.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(span);
    if (action && action.label && typeof action.onClick === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-undo-btn';
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        clearTimeout(toastTimer);
        el.classList.add('hidden');
        action.onClick();
      });
      el.appendChild(btn);
    }
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
  }

  // ---------- High-Detail SVG-Sprite Animated Background Engine ----------
  const bgCanvas = document.getElementById('bgCanvas');
  const bgCtx = bgCanvas ? bgCanvas.getContext('2d') : null;
  let bgParticles = [];
  let bgSprites = [];
  let bgRafId = null;
  let bgLastTime = 0;

  function svgToImage(svgMarkup) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgMarkup);
    });
  }

  function makeSnowflakeSvg(variant, strokeColor, glowColor) {
    // 3 intricate 6-point crystalline snowflake designs
    let arms = '';
    for (let i = 0; i < 6; i++) {
      const deg = i * 60;
      if (variant === 0) {
        arms += `<g transform="rotate(${deg} 64 64)">
          <line x1="64" y1="64" x2="64" y2="10" stroke="${strokeColor}" stroke-width="3.2" stroke-linecap="round"/>
          <line x1="64" y1="24" x2="52" y2="14" stroke="${strokeColor}" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="64" y1="24" x2="76" y2="14" stroke="${strokeColor}" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="64" y1="38" x2="48" y2="25" stroke="${strokeColor}" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="64" y1="38" x2="80" y2="25" stroke="${strokeColor}" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="64" y1="50" x2="55" y2="43" stroke="${strokeColor}" stroke-width="2" stroke-linecap="round"/>
          <line x1="64" y1="50" x2="73" y2="43" stroke="${strokeColor}" stroke-width="2" stroke-linecap="round"/>
        </g>`;
      } else if (variant === 1) {
        arms += `<g transform="rotate(${deg} 64 64)">
          <line x1="64" y1="64" x2="64" y2="12" stroke="${strokeColor}" stroke-width="2.8" stroke-linecap="round"/>
          <polygon points="64,12 58,24 64,30 70,24" fill="${glowColor}" stroke="${strokeColor}" stroke-width="1.6"/>
          <line x1="64" y1="38" x2="50" y2="30" stroke="${strokeColor}" stroke-width="2.2" stroke-linecap="round"/>
          <line x1="64" y1="38" x2="78" y2="30" stroke="${strokeColor}" stroke-width="2.2" stroke-linecap="round"/>
          <circle cx="64" cy="10" r="2.6" fill="${strokeColor}"/>
        </g>`;
      } else {
        arms += `<g transform="rotate(${deg} 64 64)">
          <line x1="64" y1="64" x2="64" y2="14" stroke="${strokeColor}" stroke-width="2.4" stroke-linecap="round"/>
          <path d="M64 32 L54 22 M64 32 L74 22 M64 46 L52 38 M64 46 L76 38" stroke="${strokeColor}" stroke-width="2" stroke-linecap="round"/>
          <circle cx="54" cy="22" r="2" fill="${strokeColor}"/>
          <circle cx="74" cy="22" r="2" fill="${strokeColor}"/>
        </g>`;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
      <circle cx="64" cy="64" r="9" fill="${glowColor}" stroke="${strokeColor}" stroke-width="2"/>
      ${arms}
    </svg>`;
  }

  function makeBlossomSvg(variant) {
    if (variant === 0) {
      let petals = '';
      for (let i = 0; i < 5; i++) {
        petals += `<g transform="rotate(${i * 72} 64 64)">
          <path d="M64 56 C50 38 48 16 64 12 C80 16 78 38 64 56 Z" fill="#fbcfe8" stroke="#f472b6" stroke-width="1.8"/>
          <path d="M64 54 C59 38 60 24 64 18" stroke="#ec4899" stroke-width="1.2" fill="none" opacity="0.55"/>
        </g>`;
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
        ${petals}
        <circle cx="64" cy="64" r="9" fill="#fde047" stroke="#f59e0b" stroke-width="1.6"/>
        <circle cx="59" cy="59" r="1.8" fill="#d97706"/>
        <circle cx="69" cy="60" r="1.8" fill="#d97706"/>
        <circle cx="64" cy="69" r="1.8" fill="#d97706"/>
      </svg>`;
    }
    const fill = variant === 1 ? '#f9a8d4' : '#fce7f3';
    const stroke = variant === 1 ? '#ec4899' : '#f472b6';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
      <path d="M48 84 C26 62 24 26 48 12 C72 26 70 62 48 84 Z" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
      <path d="M48 78 C45 55 46 34 48 18" stroke="${stroke}" stroke-width="1.4" fill="none" opacity="0.5"/>
    </svg>`;
  }

  function makeStarSvg(fill, stroke, isSparkle) {
    if (isSparkle) {
      return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
        <path d="M48 6 L55 41 L90 48 L55 55 L48 90 L41 55 L6 48 L41 41 Z" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <circle cx="48" cy="48" r="5" fill="#ffffff" opacity="0.85"/>
      </svg>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 112 112">
      <polygon points="56,8 69,39 103,42 77,64 85,98 56,80 27,98 35,64 9,42 43,39" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
      <polygon points="56,22 64,43 86,45 69,59 74,81 56,69 38,81 43,59 26,45 48,43" fill="#ffffff" opacity="0.28"/>
    </svg>`;
  }

  function makeLeafSvg(kind, fill1, fill2, veinColor) {
    if (kind === 'maple') {
      return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${fill1}"/>
            <stop offset="100%" stop-color="${fill2}"/>
          </linearGradient>
        </defs>
        <path d="M64 10 L74 36 L98 28 L86 50 L114 58 L90 72 L98 92 L72 86 L64 104 L56 86 L30 92 L38 72 L14 58 L42 50 L30 28 L54 36 Z" fill="url(#g)" stroke="${veinColor}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M64 118 L64 20 M64 78 L96 60 M64 78 L32 60 M64 56 L88 34 M64 56 L40 34" stroke="${veinColor}" stroke-width="2" stroke-linecap="round" fill="none" opacity="0.75"/>
      </svg>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
      <defs>
        <linearGradient id="go" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${fill1}"/>
          <stop offset="100%" stop-color="${fill2}"/>
        </linearGradient>
      </defs>
      <path d="M64 12 C76 16 78 30 70 36 C86 34 94 46 82 56 C96 60 94 76 78 78 C86 88 76 98 64 96 C52 98 42 88 50 78 C34 76 32 60 46 56 C34 46 42 34 58 36 C50 30 52 16 64 12 Z" fill="url(#go)" stroke="${veinColor}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M64 116 L64 20 M64 74 L82 64 M64 74 L46 64 M64 52 L78 42 M64 52 L50 42" stroke="${veinColor}" stroke-width="2" stroke-linecap="round" fill="none" opacity="0.75"/>
    </svg>`;
  }

  async function buildSpritesForTheme(themeId, isDark) {
    if (themeId === 'christmas') {
      const s = isDark ? '#e6f7ed' : '#14532d';
      const g = isDark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.85)';
      const s2 = isDark ? '#ffffff' : '#166534';
      return (await Promise.all([
        svgToImage(makeSnowflakeSvg(0, s, g)),
        svgToImage(makeSnowflakeSvg(1, s2, g)),
        svgToImage(makeSnowflakeSvg(2, isDark ? '#fde68a' : '#15803d', g))
      ])).filter(Boolean);
    }
    if (themeId === 'winter') {
      const s = isDark ? '#e0f2fe' : '#0284c7';
      const s2 = isDark ? '#bae6fd' : '#0369a1';
      const g = isDark ? 'rgba(224,242,254,0.22)' : 'rgba(255,255,255,0.9)';
      return (await Promise.all([
        svgToImage(makeSnowflakeSvg(0, s, g)),
        svgToImage(makeSnowflakeSvg(1, s2, g)),
        svgToImage(makeSnowflakeSvg(2, isDark ? '#ffffff' : '#38bdf8', g))
      ])).filter(Boolean);
    }
    if (themeId === 'spring') {
      return (await Promise.all([
        svgToImage(makeBlossomSvg(0)),
        svgToImage(makeBlossomSvg(1)),
        svgToImage(makeBlossomSvg(2))
      ])).filter(Boolean);
    }
    if (themeId === 'july4') {
      return (await Promise.all([
        svgToImage(makeStarSvg('#f59e0b', '#b45309', false)),
        svgToImage(makeStarSvg(isDark ? '#f8fafc' : '#1e3a8a', isDark ? '#93c5fd' : '#172554', false)),
        svgToImage(makeStarSvg('#dc2626', '#991b1b', false)),
        svgToImage(makeStarSvg('#fde047', '#d97706', true))
      ])).filter(Boolean);
    }
    if (themeId === 'autumn') {
      return (await Promise.all([
        svgToImage(makeLeafSvg('maple', '#dc2626', '#991b1b', '#7f1d1d')),
        svgToImage(makeLeafSvg('maple', '#f59e0b', '#d97706', '#78350f')),
        svgToImage(makeLeafSvg('oak', '#ea580c', '#9a3412', '#7c2d12')),
        svgToImage(makeLeafSvg('oak', '#eab308', '#ca8a04', '#713f12'))
      ])).filter(Boolean);
    }
    return [];
  }

  function resizeBgCanvas() {
    if (!bgCanvas || !bgCtx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    bgCanvas.width = Math.floor(window.innerWidth * dpr);
    bgCanvas.height = Math.floor(window.innerHeight * dpr);
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function spawnParticles(themeId, count) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const list = [];
    for (let i = 0; i < count; i++) {
      const depth = 0.45 + Math.random() * 0.75;
      const baseSize = themeId === 'autumn' ? 28 : themeId === 'spring' ? 24 : 26;
      list.push({
        x: Math.random() * w,
        y: Math.random() * h,
        size: baseSize * depth,
        speedY: (18 + Math.random() * 26) * depth,
        swayAmp: 12 + Math.random() * 26,
        swayFreq: 0.4 + Math.random() * 0.8,
        swayPhase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.9,
        flutterPhase: Math.random() * Math.PI * 2,
        flutterSpeed: themeId === 'autumn' || themeId === 'spring' ? 1.2 + Math.random() * 1.4 : 0,
        alpha: 0.28 + depth * 0.34,
        spriteIdx: Math.floor(Math.random() * Math.max(1, bgSprites.length))
      });
    }
    return list;
  }

  function stopBgAnimation() {
    if (bgRafId) {
      cancelAnimationFrame(bgRafId);
      bgRafId = null;
    }
    if (bgCtx && bgCanvas) {
      bgCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
  }

  function bgLoop(ts) {
    if (!bgCtx || !bgCanvas || document.visibilityState === 'hidden') {
      bgRafId = null;
      return;
    }
    const dt = bgLastTime ? Math.min(0.05, (ts - bgLastTime) / 1000) : 0.016;
    bgLastTime = ts;

    const w = window.innerWidth;
    const h = window.innerHeight;
    bgCtx.clearRect(0, 0, w, h);

    for (let i = 0; i < bgParticles.length; i++) {
      const p = bgParticles[i];
      const sprite = bgSprites[p.spriteIdx];
      if (!sprite) continue;

      p.y += p.speedY * dt;
      p.swayPhase += p.swayFreq * dt;
      p.rot += p.rotSpeed * dt;
      if (p.flutterSpeed) p.flutterPhase += p.flutterSpeed * dt;

      const drawX = p.x + Math.sin(p.swayPhase) * p.swayAmp;
      if (p.y > h + p.size) {
        p.y = -p.size;
        p.x = Math.random() * w;
      }

      bgCtx.save();
      bgCtx.globalAlpha = p.alpha;
      bgCtx.translate(drawX, p.y);
      bgCtx.rotate(p.rot);
      if (p.flutterSpeed) {
        const sx = 0.55 + 0.45 * Math.cos(p.flutterPhase);
        bgCtx.scale(sx, 1);
      }
      bgCtx.drawImage(sprite, -p.size / 2, -p.size / 2, p.size, p.size);
      bgCtx.restore();
    }

    bgRafId = requestAnimationFrame(bgLoop);
  }

  async function refreshBgAnimation() {
    stopBgAnimation();
    const themeMeta = BG_THEMES.find((t) => t.id === state.bgTheme) || BG_THEMES[0];
    if (!themeMeta.animated || !state.bgAnimate || !bgCanvas || !bgCtx) return;

    resizeBgCanvas();
    const isDark = state.theme === 'dark';
    bgSprites = await buildSpritesForTheme(state.bgTheme, isDark);
    if (!bgSprites.length) return;

    const count = window.innerWidth < 600 ? 22 : 34;
    bgParticles = spawnParticles(state.bgTheme, count);
    bgLastTime = 0;
    bgRafId = requestAnimationFrame(bgLoop);
  }

  function applyThemeAndBg() {
    document.documentElement.setAttribute('data-theme', state.theme === 'dark' ? 'dark' : 'light');
    document.documentElement.setAttribute('data-bg-theme', state.bgTheme || 'default');
    document.getElementById('btnThemeToggle').textContent = state.theme === 'dark' ? '☀️' : '🌙';
    const chk = document.getElementById('chkBgAnimate');
    if (chk) chk.checked = Boolean(state.bgAnimate);
    renderBgThemeGrid();
    refreshBgAnimation();
  }

  function renderBgThemeGrid() {
    const grid = document.getElementById('bgThemeGrid');
    if (!grid) return;
    grid.innerHTML = BG_THEMES.map(
      (t) => `
      <button type="button" class="theme-card ${state.bgTheme === t.id ? 'active' : ''}" data-select-bg="${escHtml(t.id)}">
        <span class="theme-card-title">${t.icon} ${escHtml(t.name)}</span>
        <span class="theme-card-sub">${escHtml(t.sub)}</span>
      </button>`
    ).join('');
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
    if (item.trackStock === false) return 'as_needed';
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
    state.customStores.forEach((s) => s && set.add(s));
    state.inventory.forEach((i) => i.store && set.add(i.store));
    return Array.from(set);
  }

  function getAllHouseholdStores() {
    const set = new Set(DEFAULT_HOUSEHOLD_STORES);
    state.customStores.forEach((s) => s && set.add(s));
    state.household.forEach((h) => h.store && set.add(h.store));
    return Array.from(set);
  }

  function getAllStoresCombined() {
    const set = new Set([...DEFAULT_PANTRY_STORES, ...DEFAULT_HOUSEHOLD_STORES]);
    state.customStores.forEach((s) => s && set.add(s));
    state.inventory.forEach((i) => i.store && set.add(i.store));
    state.household.forEach((h) => h.store && set.add(h.store));
    state.extraItems.forEach((e) => e.store && set.add(e.store));
    state.extraHistory.forEach((e) => e.store && set.add(e.store));
    return Array.from(set);
  }

  function getAllPantryCategories() {
    const set = new Set(DEFAULT_PANTRY_CATEGORIES);
    (state.customPantryCategories || []).forEach((c) => c && set.add(c));
    state.inventory.forEach((i) => i.category && set.add(i.category));
    return Array.from(set);
  }

  function getAllHouseholdCategories() {
    const set = new Set(DEFAULT_HOUSEHOLD_CATEGORIES);
    (state.customHouseholdCategories || []).forEach((c) => c && set.add(c));
    state.household.forEach((h) => h.category && set.add(h.category));
    return Array.from(set);
  }

  function addCustomStoreName(rawName) {
    const clean = String(rawName || '').trim();
    if (!clean) return null;
    const all = getAllStoresCombined();
    const existing = all.find((s) => s.toLowerCase() === clean.toLowerCase());
    if (existing) return existing;
    state.customStores.push(clean);
    saveState();
    return clean;
  }

  function addCustomCategoryName(kind, rawName) {
    const clean = String(rawName || '').trim();
    if (!clean) return null;
    const isFood = kind === 'food';
    const migrated = isFood ? migratePantryCategory(clean) : migrateHouseholdCategory(clean);
    const all = isFood ? getAllPantryCategories() : getAllHouseholdCategories();
    const existing = all.find((c) => c.toLowerCase() === migrated.toLowerCase());
    if (existing) return existing;
    if (isFood) {
      if (!Array.isArray(state.customPantryCategories)) state.customPantryCategories = [];
      state.customPantryCategories.push(migrated);
    } else {
      if (!Array.isArray(state.customHouseholdCategories)) state.customHouseholdCategories = [];
      state.customHouseholdCategories.push(migrated);
    }
    saveState();
    return migrated;
  }

  function populateSelectWithValue(selectEl, optionsList, selectedVal, fallbackVal, addMode = false) {
    const list = Array.from(new Set(optionsList.filter(Boolean)));
    const target = selectedVal || fallbackVal;
    const isSpecial = target === ADD_NEW_STORE_VAL || target === ADD_NEW_CAT_VAL;
    if (target && !isSpecial && !list.includes(target)) list.push(target);
    let html = list.map((opt) => `<option value="${escHtml(opt)}">${escHtml(opt)}</option>`).join('');
    if (addMode === true || addMode === 'store') {
      html += `<option value="${ADD_NEW_STORE_VAL}">+ Add New Store...</option>`;
    } else if (addMode === 'category') {
      html += `<option value="${ADD_NEW_CAT_VAL}">+ Add New Category...</option>`;
    }
    selectEl.innerHTML = html;
    selectEl.value = target && !isSpecial ? target : list[0] || '';
  }

  function renderSettingsCustomCategories() {
    const hhEl = document.getElementById('settingsCustomHhCatsList');
    if (hhEl) {
      const list = state.customHouseholdCategories || [];
      hhEl.innerHTML = !list.length
        ? `<span class="settings-note">No custom household categories added yet.</span>`
        : list
            .slice()
            .sort((a, b) => a.localeCompare(b))
            .map(
              (cat) => `
              <span class="store-tag">
                🏷️ ${escHtml(cat)}
                <button type="button" data-del-custom-cat="hh" data-cat-val="${escHtml(cat)}" title="Remove custom category" aria-label="Remove ${escHtml(cat)}">✕</button>
              </span>`
            )
            .join('');
    }
    const foodEl = document.getElementById('settingsCustomFoodCatsList');
    if (foodEl) {
      const list = state.customPantryCategories || [];
      foodEl.innerHTML = !list.length
        ? `<span class="settings-note">No custom pantry categories added yet.</span>`
        : list
            .slice()
            .sort((a, b) => a.localeCompare(b))
            .map(
              (cat) => `
              <span class="store-tag">
                🏷️ ${escHtml(cat)}
                <button type="button" data-del-custom-cat="food" data-cat-val="${escHtml(cat)}" title="Remove custom category" aria-label="Remove ${escHtml(cat)}">✕</button>
              </span>`
            )
            .join('');
    }
  }

  function renderSettingsCustomStores() {
    const el = document.getElementById('settingsCustomStoresList');
    if (!el) return;
    if (!state.customStores.length) {
      el.innerHTML = `<span class="settings-note">No custom stores added yet.</span>`;
      return;
    }
    el.innerHTML = state.customStores
      .slice()
      .sort((a, b) => a.localeCompare(b))
      .map(
        (st) => `
        <span class="store-tag">
          🏪 ${escHtml(st)}
          <button type="button" data-del-custom-store="${escHtml(st)}" title="Remove custom store" aria-label="Remove ${escHtml(st)}">✕</button>
        </span>`
      )
      .join('');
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
    activeMealsView = view === 'calendar' ? 'calendar' : view === 'components' ? 'components' : 'list';
    document.querySelectorAll('[data-meals-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mealsView === activeMealsView);
    });
    document.getElementById('mealsView-list').classList.toggle('hidden', activeMealsView !== 'list');
    document.getElementById('mealsView-components').classList.toggle('hidden', activeMealsView !== 'components');
    document.getElementById('mealsView-calendar').classList.toggle('hidden', activeMealsView !== 'calendar');
    if (activeMealsView === 'calendar') renderMealCalendar();
    else if (activeMealsView === 'components') renderComponents();
    else renderMeals();
  }

  // ---------- Cursor-Aware Voice Dictation (Inserts Without Erasing) ----------
  function saveCursorForInput(input) {
    if (!input || !input.id) return;
    if (typeof input.selectionStart === 'number' && typeof input.selectionEnd === 'number') {
      cursorMap[input.id] = { start: input.selectionStart, end: input.selectionEnd };
    }
  }

  function cleanTranscriptForInsert(raw, mode, isMidSentence) {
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
    if (isMidSentence) {
      // Keep mid-sentence insertions lowercase unless it's standalone "I"
      if (/^I(\b|')/.test(text)) return text;
      return text.charAt(0).toLowerCase() + text.slice(1);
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

    // Capture cursor position if this input is currently focused before we blur it
    if (document.activeElement === input) {
      saveCursorForInput(input);
    }

    // Blur so mobile/iPad suppresses the on-screen keyboard while dictating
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
      if (!spoken.trim()) return;

      const val = input.value || '';
      const saved = cursorMap[input.id];
      const start = saved ? Math.max(0, Math.min(saved.start, val.length)) : val.length;
      const end = saved ? Math.max(start, Math.min(saved.end, val.length)) : val.length;

      const before = val.slice(0, start);
      const after = val.slice(end);
      const beforeTrim = before.trimEnd();
      const isMidSentence = beforeTrim.length > 0 && !/[.!?]$/.test(beforeTrim);

      const cleaned = cleanTranscriptForInsert(spoken, mode, isMidSentence);
      if (!cleaned) return;

      const needLeadSpace = mode !== 'code' && before.length > 0 && !/\s$/.test(before);
      const needTrailSpace = mode !== 'code' && after.length > 0 && !/^\s/.test(after);
      const lead = needLeadSpace ? ' ' : '';
      const trail = needTrailSpace ? ' ' : '';

      const nextVal = before + lead + cleaned + trail + after;
      const newCursor = before.length + lead.length + cleaned.length;

      input.value = mode === 'code' ? nextVal.slice(0, 8) : nextVal;
      cursorMap[input.id] = {
        start: Math.min(newCursor, input.value.length),
        end: Math.min(newCursor, input.value.length)
      };
      input.dispatchEvent(new Event('input', { bubbles: true }));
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

  // ---------- Startup Reminder Banner ----------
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

  function openDueSoonModal() {
    const dueItems = state.household
      .map((h) => ({ h, info: getHouseholdStatusInfo(h) }))
      .filter(({ info }) => info.dueState === 'overdue' || info.dueState === 'soon')
      .sort((a, b) => (a.info.daysUntil ?? 999) - (b.info.daysUntil ?? 999) || a.h.name.localeCompare(b.h.name));

    const listEl = document.getElementById('dueSoonList');
    if (!dueItems.length) {
      listEl.innerHTML = `<div class="settings-note">No household items are currently overdue or due soon.</div>`;
    } else {
      listEl.innerHTML = dueItems
        .map(({ h, info }) => {
          const isOverdue = info.dueState === 'overdue';
          const badgeCls = isOverdue ? 'badge-urgent' : 'badge-warn';
          const stockPart = h.trackStock
            ? `<span>• Stock: <strong>${fmtNum(h.currentQty)} ${escHtml(h.unit || 'items')}</strong></span>`
            : `<span>• As Needed</span>`;
          return `
            <div class="due-soon-card ${isOverdue ? 'overdue' : 'soon'}">
              <div class="due-soon-top">
                <strong>${escHtml(h.name)}</strong>
                <span class="badge ${badgeCls}">${escHtml(formatDuePhrase(info.daysUntil))}</span>
              </div>
              <div class="due-soon-meta">
                <span>🏷️ <strong>${escHtml(h.category || 'Filters')}</strong></span>
                <span>• 📅 ${escHtml(h.nextDueDate)}</span>
                <span>• 🏪 ${escHtml(h.store || 'Amazon')}</span>
                ${stockPart}
              </div>
              ${h.modelSize ? `<div class="due-soon-meta"><span>${escHtml(h.modelSize)}</span></div>` : ''}
            </div>
          `;
        })
        .join('');
    }
    document.getElementById('dueSoonModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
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
    const storeLower = String(store || '').toLowerCase();
    const q = (document.getElementById('extraStoreSearch')?.value || '').trim().toLowerCase();

    const activeKeys = new Set(getShoppingEntries().map((e) => e.key));

    const allStorePantry = state.inventory
      .filter((i) => String(i.store || '').toLowerCase() === storeLower)
      .sort((a, b) => a.name.localeCompare(b.name));
    const allStoreHh = state.household
      .filter((h) => String(h.store || '').toLowerCase() === storeLower)
      .sort((a, b) => a.name.localeCompare(b.name));
    const allStoreHist = state.extraHistory
      .filter((h) => String(h.store || '').toLowerCase() === storeLower)
      .sort((a, b) => a.name.localeCompare(b.name));

    const searchWrap = document.getElementById('extraStoreSearchWrap');
    const hasAnyPickable = allStorePantry.length > 0 || allStoreHh.length > 0 || allStoreHist.length > 0;
    if (searchWrap) searchWrap.classList.toggle('hidden', !hasAnyPickable);

    // 1. Pantry Pick List (shown only if store has Pantry items)
    const pantryBox = document.getElementById('extraPantryBox');
    const pantryListEl = document.getElementById('extraPantryList');
    const pantryTitleEl = document.getElementById('extraPantryTitle');
    const pantryCountEl = document.getElementById('extraPantrySelectedCount');
    if (!allStorePantry.length) {
      pantryBox.classList.add('hidden');
      pantryListEl.innerHTML = '';
    } else {
      pantryBox.classList.remove('hidden');
      pantryTitleEl.textContent = `📦 Pantry Items at ${store}:`;
      const selCount = allStorePantry.filter((i) => extraInvSel[i.id]?.checked).length;
      pantryCountEl.textContent = selCount ? `${selCount} selected` : '';
      const filteredPantry = q
        ? allStorePantry.filter((i) => `${i.name} ${i.category} ${i.packageSize} ${i.notes}`.toLowerCase().includes(q))
        : allStorePantry;
      pantryListEl.innerHTML = !filteredPantry.length
        ? `<div class="settings-note" style="padding:4px 2px;">No pantry items match "${escHtml(q)}".</div>`
        : filteredPantry
            .map((i) => {
              const sel = extraInvSel[i.id] || { checked: false, qty: 1 };
              const alreadyOnList = activeKeys.has(`inv:${i.id}`);
              const stockTxt =
                i.trackStock === false
                  ? `Have ${fmtNum(i.currentServings)} ${escHtml(i.unit || 'servings')} • As Needed`
                  : `Have ${fmtNum(i.currentServings)} ${escHtml(i.unit || 'servings')}`;
              const subParts = [escHtml(i.category || ''), stockTxt];
              if (i.packageSize) subParts.push(escHtml(i.packageSize));
              return `
                <div class="history-row">
                  <label class="history-left">
                    <input type="checkbox" data-epantry-check="${escHtml(i.id)}" ${sel.checked ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:0.9rem;">
                        ${escHtml(i.name)}
                        ${alreadyOnList ? `<span class="badge badge-ok">On List</span>` : ''}
                      </div>
                      <div style="font-size:0.78rem;color:var(--text-muted);">${subParts.filter(Boolean).join(' • ')}</div>
                    </div>
                  </label>
                  <div class="history-right">
                    <div class="pkg-counter">
                      <button type="button" class="pkg-btn" data-epantry-dec="${escHtml(i.id)}" aria-label="Decrease">−</button>
                      <span class="pkg-count">${sel.qty}</span>
                      <button type="button" class="pkg-btn" data-epantry-inc="${escHtml(i.id)}" aria-label="Increase">+</button>
                    </div>
                  </div>
                </div>
              `;
            })
            .join('');
    }

    // 2. Household Pick List (shown only if store has Household items)
    const hhBox = document.getElementById('extraHhBox');
    const hhListEl = document.getElementById('extraHhList');
    const hhTitleEl = document.getElementById('extraHhTitle');
    const hhCountEl = document.getElementById('extraHhSelectedCount');
    if (!allStoreHh.length) {
      hhBox.classList.add('hidden');
      hhListEl.innerHTML = '';
    } else {
      hhBox.classList.remove('hidden');
      hhTitleEl.textContent = `🏠 Household Items at ${store}:`;
      const selCount = allStoreHh.filter((h) => extraHhSel[h.id]?.checked).length;
      hhCountEl.textContent = selCount ? `${selCount} selected` : '';
      const filteredHh = q
        ? allStoreHh.filter((h) => `${h.name} ${h.category} ${h.modelSize} ${h.notes}`.toLowerCase().includes(q))
        : allStoreHh;
      hhListEl.innerHTML = !filteredHh.length
        ? `<div class="settings-note" style="padding:4px 2px;">No household items match "${escHtml(q)}".</div>`
        : filteredHh
            .map((h) => {
              const sel = extraHhSel[h.id] || { checked: false, qty: 1 };
              const alreadyOnList = activeKeys.has(`hh:${h.id}`);
              const stockTxt = h.trackStock
                ? `Have ${fmtNum(h.currentQty)} ${escHtml(h.unit || 'items')}`
                : `Have ${fmtNum(h.currentQty)} ${escHtml(h.unit || 'items')} • As Needed`;
              const subParts = [escHtml(h.category || ''), stockTxt];
              if (h.hasSchedule && h.nextDueDate) subParts.push(`Due ${escHtml(h.nextDueDate)}`);
              if (h.modelSize) subParts.push(escHtml(h.modelSize));
              return `
                <div class="history-row">
                  <label class="history-left">
                    <input type="checkbox" data-ehh-check="${escHtml(h.id)}" ${sel.checked ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:0.9rem;">
                        ${escHtml(h.name)}
                        ${alreadyOnList ? `<span class="badge badge-ok">On List</span>` : ''}
                      </div>
                      <div style="font-size:0.78rem;color:var(--text-muted);">${subParts.filter(Boolean).join(' • ')}</div>
                    </div>
                  </label>
                  <div class="history-right">
                    <div class="pkg-counter">
                      <button type="button" class="pkg-btn" data-ehh-dec="${escHtml(h.id)}" aria-label="Decrease">−</button>
                      <span class="pkg-count">${sel.qty}</span>
                      <button type="button" class="pkg-btn" data-ehh-inc="${escHtml(h.id)}" aria-label="Increase">+</button>
                    </div>
                  </div>
                </div>
              `;
            })
            .join('');
    }

    // 3. Previously Purchased Extras at Selected Store
    const box = document.getElementById('extraHistoryBox');
    const listEl = document.getElementById('extraHistoryList');
    const titleEl = document.getElementById('extraHistoryTitle');
    const countEl = document.getElementById('extraHistorySelectedCount');

    if (!allStoreHist.length) {
      box.classList.add('hidden');
      listEl.innerHTML = '';
      refreshAllOpenModalFabs();
      return;
    }

    box.classList.remove('hidden');
    titleEl.textContent = `Previously bought extras at ${store}:`;

    const selectedCount = allStoreHist.filter((h) => extraHistorySel[h.id]?.checked).length;
    countEl.textContent = selectedCount ? `${selectedCount} selected` : '';

    const filteredHist = q
      ? allStoreHist.filter((h) => `${h.name} ${h.notes}`.toLowerCase().includes(q))
      : allStoreHist;

    listEl.innerHTML = !filteredHist.length
      ? `<div class="settings-note" style="padding:4px 2px;">No saved extras match "${escHtml(q)}".</div>`
      : filteredHist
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
    const manualMap = state.manualShopItems || {};

    state.inventory.forEach((item) => {
      const status = getItemStatus(item);
      const key = `inv:${item.id}`;
      const isAuto = status === 'warn' || status === 'urgent';
      const isManual = Boolean(manualMap[key]);
      if (isAuto || isManual) {
        if (!shopPkgCounts[key]) shopPkgCounts[key] = 1;
        entries.push({
          key,
          type: 'inventory',
          id: item.id,
          name: item.name,
          store: item.store || 'Other',
          status,
          isManualOnly: !isAuto && isManual,
          trackStock: item.trackStock !== false,
          packageSize: item.packageSize,
          unit: item.unit || 'servings',
          qtyPerPackage: item.servingsPerPackage,
          currentQty: item.currentServings,
          notes: item.notes
        });
      }
    });

    state.household.forEach((h) => {
      const info = getHouseholdStatusInfo(h);
      const key = `hh:${h.id}`;
      const isAuto = info.needsShopping;
      const isManual = Boolean(manualMap[key]);
      if (isAuto || isManual) {
        if (!shopPkgCounts[key]) shopPkgCounts[key] = 1;
        entries.push({
          key,
          type: 'household',
          id: h.id,
          name: h.name,
          store: h.store || 'Amazon',
          status: info.overall,
          isManualOnly: !isAuto && isManual,
          needsBuyForDue: info.needsBuyForDue,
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
          const rank = { urgent: 0, warn: 1, ok: 2, as_needed: 2, extra: 3 };
          const ra = rank[a.status] ?? 3;
          const rb = rank[b.status] ?? 3;
          if (ra !== rb) return ra - rb;
          return a.name.localeCompare(b.name);
        });
        const isCollapsed = !!collapsedStores[store];
        const rowsHtml = list
          .map((e) => {
            const isChecked = !!shopChecked[e.key];
            const pkgCount = Math.max(1, shopPkgCounts[e.key] || 1);
            const totalAdd = pkgCount * e.qtyPerPackage;

            let statusBadge = `<span class="badge badge-neutral">Extra</span>`;
            if (e.status === 'urgent') statusBadge = `<span class="badge badge-urgent">Urgent</span>`;
            else if (e.status === 'warn') statusBadge = `<span class="badge badge-warn">Warning</span>`;
            else if (e.status === 'as_needed' || (e.type === 'household' && !e.trackStock && e.isManualOnly)) {
              statusBadge = `<span class="badge badge-neutral">As Needed</span>`;
            } else if (e.status === 'ok') {
              statusBadge = `<span class="badge badge-ok">Added</span>`;
            }

            const typeBadge = e.type === 'household' ? `<span class="badge badge-info">🏠 Household</span>` : '';

            let subLine = '';
            if (e.type === 'inventory') {
              const parts = [`Have ${fmtNum(e.currentQty)} ${escHtml(e.unit)}`];
              if (!e.trackStock) parts.push('As Needed');
              if (e.packageSize) parts.push(escHtml(e.packageSize));
              subLine = parts.join(' • ');
            } else if (e.type === 'household') {
              const parts = [`Have ${fmtNum(e.currentQty)} ${escHtml(e.unit)}`];
              if (!e.trackStock) parts.push('As Needed');
              if (e.hasSchedule && e.nextDueDate) parts.push(`${formatDuePhrase(e.daysUntil)} (${e.nextDueDate})`);
              if (e.packageSize) parts.push(escHtml(e.packageSize));
              subLine = parts.join(' • ') || 'Household item';
            } else {
              subLine = e.notes ? escHtml(e.notes) : 'Manual extra item';
            }

            const removeManualBtn = e.isManualOnly
              ? `<button type="button" class="shop-manual-remove" data-remove-manual="${escHtml(e.key)}" title="Remove from shopping list" aria-label="Remove from shopping list">✕</button>`
              : '';

            let previewHtml = '';
            if (e.type === 'inventory') {
              previewHtml = `<span class="restock-preview">${pkgCount} × ${fmtNum(e.qtyPerPackage)} = +${fmtNum(totalAdd)} ${escHtml(e.unit)}</span>${removeManualBtn}`;
            } else if (e.type === 'household') {
              if (!e.trackStock && e.needsBuyForDue) {
                previewHtml = `<span class="restock-preview">Advances +${e.intervalMonths} mo</span>`;
              } else {
                previewHtml = `<span class="restock-preview">${pkgCount} × ${fmtNum(e.qtyPerPackage)} = +${fmtNum(totalAdd)} ${escHtml(e.unit)}</span>${removeManualBtn}`;
              }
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
    const undoSnap = {
      invChanges: [],
      hhChanges: [],
      removedExtras: [],
      clearedManualKeys: [],
      checkedKeys: [],
      pkgCounts: {}
    };
    if (!state.manualShopItems || typeof state.manualShopItems !== 'object') state.manualShopItems = {};

    checkedEntries.forEach((e) => {
      const pkgCount = Math.max(1, shopPkgCounts[e.key] || 1);
      undoSnap.checkedKeys.push(e.key);
      undoSnap.pkgCounts[e.key] = pkgCount;
      if (state.manualShopItems[e.key]) {
        undoSnap.clearedManualKeys.push(e.key);
        delete state.manualShopItems[e.key];
      }

      if (e.type === 'inventory') {
        const item = state.inventory.find((i) => i.id === e.id);
        if (item) {
          const added = Math.round(pkgCount * item.servingsPerPackage * 100) / 100;
          item.currentServings = Math.round((item.currentServings + added) * 100) / 100;
          undoSnap.invChanges.push({ id: item.id, added });
          invCount++;
        }
      } else if (e.type === 'household') {
        const h = state.household.find((x) => x.id === e.id);
        if (h) {
          const prevQty = h.currentQty;
          const prevNextDueDate = h.nextDueDate;
          if (!h.trackStock && e.needsBuyForDue && h.hasSchedule && h.nextDueDate) {
            h.nextDueDate = addMonthsIso(h.nextDueDate, h.intervalMonths);
            undoSnap.hhChanges.push({ id: h.id, added: 0, prevQty, prevNextDueDate, mode: 'date' });
          } else {
            const added = Math.round(pkgCount * h.qtyPerPackage * 100) / 100;
            h.currentQty = Math.round((h.currentQty + added) * 100) / 100;
            undoSnap.hhChanges.push({ id: h.id, added, prevQty, prevNextDueDate, mode: 'stock' });
          }
          hhCount++;
        }
      } else {
        const removed = state.extraItems.find((ex) => ex.id === e.id);
        if (removed) undoSnap.removedExtras.push({ ...removed });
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
    showToast(`Restocked / cleared: ${parts.join(', ')}.`, UNDO_TOAST_MS, {
      label: 'Undo',
      onClick: () => {
        if (!state.manualShopItems || typeof state.manualShopItems !== 'object') state.manualShopItems = {};
        undoSnap.clearedManualKeys.forEach((k) => {
          state.manualShopItems[k] = true;
        });
        undoSnap.invChanges.forEach((c) => {
          const item = state.inventory.find((i) => i.id === c.id);
          if (item) {
            item.currentServings = Math.max(0, Math.round((item.currentServings - c.added) * 100) / 100);
          }
        });
        undoSnap.hhChanges.forEach((c) => {
          const h = state.household.find((x) => x.id === c.id);
          if (h) {
            if (c.mode === 'stock') {
              h.currentQty = Math.max(0, Math.round((h.currentQty - c.added) * 100) / 100);
            } else if (c.mode === 'date') {
              h.nextDueDate = c.prevNextDueDate;
            }
          }
        });
        undoSnap.removedExtras.forEach((ex) => {
          if (!state.extraItems.some((x) => x.id === ex.id)) {
            state.extraItems.push(normalizeExtra(ex));
          }
        });
        undoSnap.checkedKeys.forEach((k) => {
          shopChecked[k] = true;
          if (undoSnap.pkgCounts[k]) shopPkgCounts[k] = undoSnap.pkgCounts[k];
        });
        saveState();
        renderAll();
        showToast('Restock undone — items restored to your shopping list.');
      }
    });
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
    const catCounts = {};
    state.inventory.forEach((i) => {
      if (i.category) catCounts[i.category] = (catCounts[i.category] || 0) + 1;
    });
    catSel.innerHTML =
      `<option value="all">All Categories (${state.inventory.length})</option>` +
      cats.map((c) => `<option value="${escHtml(c)}">${escHtml(c)} (${catCounts[c] || 0})</option>`).join('');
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
        if (statusF === 'warn' && st !== 'warn') return false;
        if (statusF === 'urgent' && st !== 'urgent') return false;
        if (statusF === 'ok' && st !== 'ok') return false;
        if (statusF === 'as_needed' && st !== 'as_needed') return false;
        if (statusF === 'as_needed_low' && !(st === 'as_needed' && item.currentServings <= 1)) return false;
        return true;
      })
      .sort((a, b) => {
        if (statusF === 'as_needed_low' && a.currentServings !== b.currentServings) {
          return a.currentServings - b.currentServings;
        }
        return a.name.localeCompare(b.name);
      });

    const container = document.getElementById('inventoryContainer');
    if (!list.length) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No pantry items match. Tap <strong>+ Add Food Item</strong> or import your Excel spreadsheet in <strong>Settings</strong>.</div>`;
      return;
    }

    container.innerHTML = list
      .map((item) => {
        const status = getItemStatus(item);
        const isTracked = item.trackStock !== false;
        const cardCls = status === 'as_needed' ? 'status-as-needed' : `status-${status}`;
        const badgeHtml =
          status === 'as_needed'
            ? `<span class="badge badge-neutral">As Needed</span>`
            : status === 'urgent'
            ? `<span class="badge badge-urgent">Urgent</span>`
            : status === 'warn'
            ? `<span class="badge badge-warn">Warning</span>`
            : `<span class="badge badge-ok">In Stock</span>`;
        const unit = item.unit || 'servings';
        const stockMetaHtml = isTracked
          ? `<div class="card-meta">
              <span>Restock: +${fmtNum(item.servingsPerPackage)} ${escHtml(unit)}/pkg</span>
              <span>• Warn ≤ ${fmtNum(item.warnThreshold)}</span>
              <span>• Urgent ≤ ${fmtNum(item.urgentThreshold)}</span>
            </div>`
          : `<div class="card-meta"><span>Restock: +${fmtNum(item.servingsPerPackage)} ${escHtml(unit)}/pkg</span><span>• No low-stock alerts</span></div>`;
        const stepperHtml = `<div class="stepper">
             <button type="button" class="step-btn" data-inv-dec="${escHtml(item.id)}" aria-label="Decrease">−</button>
             <span class="step-val">${fmtNum(item.currentServings)} ${escHtml(unit)}</span>
             <button type="button" class="step-btn" data-inv-inc="${escHtml(item.id)}" aria-label="Increase">+</button>
           </div>`;
        return `
          <div class="card ${cardCls}">
            <div class="card-header">
              <div class="card-title">${escHtml(item.name)}</div>
              ${badgeHtml}
            </div>
            <div class="card-meta">
              <span>🏪 ${escHtml(item.store)}</span>
              <span>• ${escHtml(item.category)}</span>
              ${item.packageSize ? `<span>• ${escHtml(item.packageSize)}</span>` : ''}
            </div>
            ${stockMetaHtml}
            ${item.notes ? `<div class="card-meta">📝 ${escHtml(item.notes)}</div>` : ''}
            <div class="card-footer">
              ${stepperHtml}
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
    const catCounts = {};
    state.household.forEach((h) => {
      if (h.category) catCounts[h.category] = (catCounts[h.category] || 0) + 1;
    });
    catSel.innerHTML =
      `<option value="all">All Categories (${state.household.length})</option>` +
      cats.map((c) => `<option value="${escHtml(c)}">${escHtml(c)} (${catCounts[c] || 0})</option>`).join('');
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
        if (statusF === 'warn' && info.overall !== 'warn') return false;
        if (statusF === 'urgent' && info.overall !== 'urgent') return false;
        if (statusF === 'ok' && info.overall !== 'ok') return false;
        if (statusF === 'due_soon' && !(info.dueState === 'overdue' || info.dueState === 'soon')) return false;
        if (statusF === 'as_needed' && h.trackStock) return false;
        if (statusF === 'as_needed_low' && !(!h.trackStock && h.currentQty <= 1)) return false;
        if (statusF === 'scheduled' && !h.hasSchedule) return false;
        return true;
      })
      .sort((a, b) => {
        if (statusF === 'due_soon') {
          const da = getHouseholdStatusInfo(a).daysUntil ?? 9999;
          const db = getHouseholdStatusInfo(b).daysUntil ?? 9999;
          if (da !== db) return da - db;
        } else if (statusF === 'as_needed_low' && a.currentQty !== b.currentQty) {
          return a.currentQty - b.currentQty;
        }
        return a.name.localeCompare(b.name);
      });

    const container = document.getElementById('householdContainer');
    if (!list.length) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No household items match. Tap <strong>+ Add Household Item</strong> to track furnace filters, water filters, light bulbs, cleaning, or lawn &amp; garden supplies.</div>`;
      return;
    }

    container.innerHTML = list
      .map((h) => {
        const info = getHouseholdStatusInfo(h);
        const badges = [];
        if (info.dueState === 'overdue') badges.push(`<span class="badge badge-urgent">${formatDuePhrase(info.daysUntil)}</span>`);
        else if (info.dueState === 'soon') badges.push(`<span class="badge badge-warn">${formatDuePhrase(info.daysUntil)}</span>`);
        if (h.trackStock) {
          if (info.stockState === 'urgent') badges.push(`<span class="badge badge-urgent">Urgent</span>`);
          else if (info.stockState === 'warn') badges.push(`<span class="badge badge-warn">Warning</span>`);
        }
        if (!badges.length) {
          badges.push(h.trackStock ? `<span class="badge badge-ok">In Stock</span>` : `<span class="badge badge-neutral">As Needed</span>`);
        }

        const unit = h.unit || 'items';
        const schedLine = h.hasSchedule && h.nextDueDate
          ? `<div class="card-meta"><span>🔁 Every ${h.intervalMonths} mo</span><span>• Next due: <strong>${escHtml(h.nextDueDate)}</strong></span><span>• Alert ${h.remindDaysBefore}d before</span></div>`
          : '';
        const stockLine = h.trackStock
          ? `<div class="card-meta"><span>Restock: +${fmtNum(h.qtyPerPackage)} ${escHtml(unit)}/pkg</span><span>• Warn ≤ ${fmtNum(h.warnThreshold)}</span><span>• Urgent ≤ ${fmtNum(h.urgentThreshold)}</span></div>`
          : `<div class="card-meta"><span>Restock: +${fmtNum(h.qtyPerPackage)} ${escHtml(unit)}/pkg</span><span>• ${h.hasSchedule ? 'Buy as needed on schedule' : 'No low-stock alerts'}</span></div>`;

        const stepperHtml = `<div class="stepper">
             <button type="button" class="step-btn" data-hh-dec="${escHtml(h.id)}" aria-label="Decrease">−</button>
             <span class="step-val">${fmtNum(h.currentQty)} ${escHtml(unit)}</span>
             <button type="button" class="step-btn" data-hh-inc="${escHtml(h.id)}" aria-label="Increase">+</button>
           </div>`;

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
    const prevNextDueDate = h.nextDueDate;
    const prevQty = h.currentQty;
    const deductedStock = h.trackStock && h.currentQty > 0;
    h.nextDueDate = addMonthsIso(h.nextDueDate, h.intervalMonths);
    if (deductedStock) {
      h.currentQty = Math.max(0, Math.round((h.currentQty - 1) * 100) / 100);
    }
    saveState();
    renderAll();
    showToast(`Marked "${h.name}" replaced — next due ${h.nextDueDate}.`, UNDO_TOAST_MS, {
      label: 'Undo',
      onClick: () => {
        const cur = state.household.find((x) => x.id === id);
        if (!cur) return;
        cur.nextDueDate = prevNextDueDate;
        if (deductedStock) cur.currentQty = prevQty;
        saveState();
        renderAll();
        if (activeHhDayIso && !document.getElementById('hhDayModal').classList.contains('hidden')) {
          openHhDayModal(activeHhDayIso);
        }
        showToast(`Undid replacement for "${cur.name}".`);
      }
    });
  }

  // ---------- Render: Household Calendar ----------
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
      let dueCellCls = '';
      let badgeHtml = '';
      let tooltip = '';
      if (dayEvs.length) {
        let priority = 'future'; // overdue > soon > future
        dayEvs.forEach((ev) => {
          const days = getDaysUntilDue(ev.dateIso);
          if (!ev.isProjected && days !== null) {
            if (days <= 0) priority = 'overdue';
            else if (days <= ev.item.remindDaysBefore && priority !== 'overdue') priority = 'soon';
          }
        });
        dueCellCls = `hh-due-${priority}`;
        badgeHtml = `<span class="cal-count-badge hh-${priority}">🔧 ${dayEvs.length}</span>`;
        tooltip = dayEvs.map((ev) => ev.item.name).join(', ');
      }
      cells.push(`
        <div class="cal-cell ${dueCellCls} ${iso === todayIso ? 'today' : ''}" data-hh-cal-day="${iso}" title="${escHtml(tooltip)}">
          <div class="cal-day-num">${d}</div>
          ${badgeHtml}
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

  // ---------- Render: Meals, Components & Embedded Meal Calendar ----------
  function resolveComponentRef(ref) {
    if (!ref) return null;
    if (ref.componentId) {
      const byId = state.components.find((c) => c.id === ref.componentId);
      if (byId) return byId;
    }
    if (ref.componentName) {
      const lower = ref.componentName.toLowerCase();
      return state.components.find((c) => c.name.toLowerCase() === lower) || null;
    }
    return null;
  }

  function getEffectiveIngredientsForMeal(meal) {
    const totals = new Map(); // lowerName -> { ingredientName, servingsUsed }
    const addIng = (name, qty) => {
      const clean = String(name || '').trim();
      const amount = Math.max(0, toNum(qty, 0));
      if (!clean || amount <= 0) return;
      const key = clean.toLowerCase();
      if (totals.has(key)) {
        const cur = totals.get(key);
        cur.servingsUsed = Math.round((cur.servingsUsed + amount) * 100) / 100;
      } else {
        totals.set(key, { ingredientName: clean, servingsUsed: Math.round(amount * 100) / 100 });
      }
    };

    if (Array.isArray(meal.components)) {
      meal.components.forEach((ref) => {
        const comp = resolveComponentRef(ref);
        const mult = Math.max(0.25, toNum(ref.servingsUsed, 1));
        if (comp && Array.isArray(comp.ingredients)) {
          comp.ingredients.forEach((ing) => addIng(ing.ingredientName, ing.servingsUsed * mult));
        }
      });
    }
    if (Array.isArray(meal.ingredients)) {
      meal.ingredients.forEach((ing) => addIng(ing.ingredientName, ing.servingsUsed));
    }
    return Array.from(totals.values());
  }

  function countMealsUsingComponent(comp) {
    return state.meals.filter((m) =>
      Array.isArray(m.components) &&
      m.components.some((ref) => ref.componentId === comp.id || (ref.componentName && ref.componentName.toLowerCase() === comp.name.toLowerCase()))
    ).length;
  }

  function renderUndoLastCookButton() {
    const hist = state.cookHistory || [];
    const last = hist.length ? hist[hist.length - 1] : null;
    ['btnUndoLastCook', 'btnUndoLastCookComp'].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      if (!last) {
        btn.classList.add('hidden');
      } else {
        btn.classList.remove('hidden');
        btn.title = `Undo cooking "${last.mealName}" and return ingredients to Pantry`;
      }
    });
  }

  function renderComponents() {
    renderUndoLastCookButton();
    const q = document.getElementById('compSearch').value.trim().toLowerCase();
    const list = state.components
      .filter((c) => !q || `${c.name} ${c.notes} ${c.ingredients.map((i) => i.ingredientName).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));

    const container = document.getElementById('componentsContainer');
    if (!list.length) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No meal components yet. Tap <strong>+ Create Component</strong> to build reusable sets like <em>House Salad</em> or <em>Seasoned Rice</em>.</div>`;
      return;
    }

    container.innerHTML = list
      .map((c) => {
        const usedCount = countMealsUsingComponent(c);
        const ingListHtml = c.ingredients.length
          ? c.ingredients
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
              <div class="card-title">🧩 ${escHtml(c.name)}</div>
              <span class="badge ${usedCount ? 'badge-info' : 'badge-neutral'}">Used in ${usedCount} meal${usedCount === 1 ? '' : 's'}</span>
            </div>
            ${c.notes ? `<div class="card-meta"><span>📝 ${escHtml(c.notes)}</span></div>` : ''}
            <ul style="margin:4px 0 0 18px;padding:0;font-size:0.86rem;line-height:1.45;">
              ${ingListHtml}
            </ul>
            <div class="card-footer">
              <button type="button" class="btn btn-sm" data-comp-cook="${escHtml(c.id)}">🍳 Cook &amp; Deduct</button>
              <button type="button" class="btn btn-secondary btn-sm" data-comp-edit="${escHtml(c.id)}">Edit</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderMeals() {
    renderUndoLastCookButton();
    const q = document.getElementById('mealSearch').value.trim().toLowerCase();
    const list = state.meals
      .filter((m) => {
        if (!q) return true;
        const compNames = (m.components || []).map((c) => c.componentName).join(' ');
        return `${m.name} ${m.code} ${m.mealType} ${m.notes} ${compNames}`.toLowerCase().includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const container = document.getElementById('mealsContainer');
    if (!list.length) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No meals yet. Tap <strong>+ Create Meal</strong> or import your Excel spreadsheet in <strong>Settings</strong>.</div>`;
      return;
    }

    container.innerHTML = list
      .map((m) => {
        const compBlocksHtml = (m.components || [])
          .map((ref) => {
            const comp = resolveComponentRef(ref);
            const label = comp ? comp.name : ref.componentName || 'Component';
            const mult = Math.max(0.25, toNum(ref.servingsUsed, 1));
            const breakdown = comp && comp.ingredients.length
              ? comp.ingredients
                  .map((ing) => {
                    const inv = state.inventory.find((i) => i.name.toLowerCase() === ing.ingredientName.toLowerCase());
                    const unit = inv ? inv.unit || 'servings' : 'servings';
                    return `${escHtml(ing.ingredientName)} (${fmtNum(ing.servingsUsed * mult)} ${escHtml(unit)})`;
                  })
                  .join(', ')
              : 'No ingredients linked';
            return `
              <div class="comp-chip-block">
                <div class="comp-chip-header">
                  <span>🧩 ${escHtml(label)}</span>
                  <span class="badge badge-info">× ${fmtNum(mult)}</span>
                </div>
                <div class="comp-chip-sub">${breakdown}</div>
              </div>`;
          })
          .join('');

        const ingListHtml = m.ingredients.length
          ? `<ul style="margin:4px 0 0 18px;padding:0;font-size:0.86rem;line-height:1.45;">` +
            m.ingredients
              .map((ing) => {
                const inv = state.inventory.find((i) => i.name.toLowerCase() === ing.ingredientName.toLowerCase());
                const unit = inv ? inv.unit || 'servings' : 'servings';
                return `<li>${escHtml(ing.ingredientName)} — <strong>${fmtNum(ing.servingsUsed)} ${escHtml(unit)}</strong></li>`;
              })
              .join('') +
            `</ul>`
          : !compBlocksHtml
          ? `<div style="font-size:0.84rem;color:var(--text-muted);">No components or ingredients linked yet</div>`
          : '';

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
            ${compBlocksHtml}
            ${ingListHtml}
            <div class="card-footer">
              <button type="button" class="btn btn-sm" data-meal-cook="${escHtml(m.id)}">🍳 Cook &amp; Deduct</button>
              <button type="button" class="btn btn-secondary btn-sm" data-meal-edit="${escHtml(m.id)}">Edit</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function restoreDeductionsToPantry(deductions, fallbackMealId = null, fallbackMealName = '') {
    let restored = 0;
    if (Array.isArray(deductions) && deductions.length) {
      deductions.forEach((d) => {
        const amt = Math.max(0, toNum(d.deducted, 0));
        if (amt <= 0) return;
        let inv = d.itemId ? state.inventory.find((i) => i.id === d.itemId) : null;
        if (!inv && d.itemName) {
          inv = state.inventory.find((i) => i.name.toLowerCase() === String(d.itemName).toLowerCase());
        }
        if (inv) {
          inv.currentServings = Math.round((inv.currentServings + amt) * 100) / 100;
          restored++;
        }
      });
      return restored;
    }
    const meal = state.meals.find(
      (m) => (fallbackMealId && m.id === fallbackMealId) || (fallbackMealName && m.name.toLowerCase() === fallbackMealName.toLowerCase())
    );
    if (meal) {
      getEffectiveIngredientsForMeal(meal).forEach((ing) => {
        const inv = state.inventory.find((i) => i.name.toLowerCase() === ing.ingredientName.toLowerCase());
        if (inv && inv.trackStock !== false) {
          inv.currentServings = Math.round((inv.currentServings + ing.servingsUsed) * 100) / 100;
          restored++;
        }
      });
    }
    return restored;
  }

  function deductIngredientListFromPantry(ingList) {
    const deductions = [];
    ingList.forEach((ing) => {
      const inv = state.inventory.find((i) => i.name.toLowerCase() === ing.ingredientName.toLowerCase());
      if (inv && inv.trackStock !== false) {
        const before = inv.currentServings;
        const after = Math.max(0, Math.round((before - ing.servingsUsed) * 100) / 100);
        const actualDeducted = Math.round((before - after) * 100) / 100;
        inv.currentServings = after;
        if (actualDeducted > 0) {
          deductions.push({ itemId: inv.id, itemName: inv.name, deducted: actualDeducted });
        }
      }
    });
    return deductions;
  }

  function cookMealById(mealId, scheduleEntry = null) {
    let meal = state.meals.find((m) => m.id === mealId);
    if (!meal && scheduleEntry && scheduleEntry.mealName) {
      const lower = String(scheduleEntry.mealName).toLowerCase();
      meal = state.meals.find((m) => m.name.toLowerCase() === lower);
      if (meal) scheduleEntry.mealId = meal.id;
    }
    if (!meal) {
      if (scheduleEntry) showToast(`Meal "${scheduleEntry.mealName || 'Unknown'}" was not found in Meals List.`);
      return false;
    }
    const effectiveIngs = getEffectiveIngredientsForMeal(meal);
    const deductions = deductIngredientListFromPantry(effectiveIngs);

    const record = {
      id: uid('cook'),
      kind: 'meal',
      mealId: meal.id,
      mealName: meal.name,
      scheduleId: scheduleEntry ? scheduleEntry.id : null,
      cookedAt: new Date().toISOString(),
      deductions
    };

    if (scheduleEntry) {
      scheduleEntry.cooked = true;
      scheduleEntry.cookRecordId = record.id;
      scheduleEntry.deductions = deductions;
    }

    if (!Array.isArray(state.cookHistory)) state.cookHistory = [];
    state.cookHistory.push(record);
    if (state.cookHistory.length > 25) state.cookHistory = state.cookHistory.slice(-25);

    saveState();
    renderAll();

    if (!effectiveIngs.length) {
      showToast(`Cooked "${meal.name}" (no linked ingredients).`, UNDO_TOAST_MS, {
        label: 'Undo',
        onClick: () => undoCookByRecordId(record.id)
      });
    } else {
      showToast(
        `Cooked "${meal.name}" — deducted ${deductions.length} ingredient${deductions.length === 1 ? '' : 's'}.`,
        UNDO_TOAST_MS,
        {
          label: 'Undo',
          onClick: () => undoCookByRecordId(record.id)
        }
      );
    }
    return true;
  }

  function cookComponentById(compId) {
    const comp = state.components.find((c) => c.id === compId);
    if (!comp) return false;
    const deductions = deductIngredientListFromPantry(comp.ingredients || []);

    const record = {
      id: uid('cook'),
      kind: 'component',
      componentId: comp.id,
      mealName: comp.name,
      scheduleId: null,
      cookedAt: new Date().toISOString(),
      deductions
    };

    if (!Array.isArray(state.cookHistory)) state.cookHistory = [];
    state.cookHistory.push(record);
    if (state.cookHistory.length > 25) state.cookHistory = state.cookHistory.slice(-25);

    saveState();
    renderAll();

    if (!comp.ingredients.length) {
      showToast(`Cooked "${comp.name}" (no linked ingredients).`, UNDO_TOAST_MS, {
        label: 'Undo',
        onClick: () => undoCookByRecordId(record.id)
      });
    } else {
      showToast(
        `Cooked "${comp.name}" — deducted ${deductions.length} ingredient${deductions.length === 1 ? '' : 's'}.`,
        UNDO_TOAST_MS,
        {
          label: 'Undo',
          onClick: () => undoCookByRecordId(record.id)
        }
      );
    }
    return true;
  }

  function undoCookByRecordId(recordId) {
    if (!Array.isArray(state.cookHistory)) return;
    const idx = state.cookHistory.findIndex((r) => r.id === recordId);
    if (idx < 0) return;
    const record = state.cookHistory[idx];
    state.cookHistory.splice(idx, 1);

    const restored = restoreDeductionsToPantry(record.deductions, record.mealId, record.mealName);

    if (record.scheduleId) {
      const entry = state.schedule.find((s) => s.id === record.scheduleId);
      if (entry) {
        entry.cooked = false;
        delete entry.deductions;
        delete entry.cookRecordId;
      }
    }

    saveState();
    renderAll();
    if (activeDayIso && !document.getElementById('dayModal').classList.contains('hidden')) {
      openDayModal(activeDayIso);
    }
    showToast(`Undid "${record.mealName}" — returned ${restored} ingredient${restored === 1 ? '' : 's'} to Pantry.`);
  }

  function undoScheduledCook(scheduleId) {
    const entry = state.schedule.find((s) => s.id === scheduleId);
    if (!entry || !entry.cooked) return;

    const restored = restoreDeductionsToPantry(entry.deductions, entry.mealId, entry.mealName);
    entry.cooked = false;
    const recId = entry.cookRecordId;
    delete entry.deductions;
    delete entry.cookRecordId;

    if (Array.isArray(state.cookHistory)) {
      state.cookHistory = state.cookHistory.filter(
        (r) => r.scheduleId !== scheduleId && (!recId || r.id !== recId)
      );
    }

    saveState();
    renderAll();
    if (activeDayIso) openDayModal(activeDayIso);
    showToast(`Undid "${entry.mealName}" — returned ${restored} ingredient${restored === 1 ? '' : 's'} to Pantry.`);
  }

  function getMealTypeForSchedule(s) {
    const meal = state.meals.find((m) => m.id === s.mealId || m.name.toLowerCase() === (s.mealName || '').toLowerCase());
    return (meal && meal.mealType) || s.mealType || 'Dinner';
  }

  function mealTypeBadgeHtml(mealType) {
    const t = String(mealType || 'Dinner');
    const cls =
      t === 'Breakfast'
        ? 'badge-meal-breakfast'
        : t === 'Lunch'
        ? 'badge-meal-lunch'
        : t === 'Snack'
        ? 'badge-meal-snack'
        : 'badge-meal-dinner';
    return `<span class="badge ${cls}">${escHtml(t)}</span>`;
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
      let badgeHtml = '';
      let tooltip = '';
      if (dayItems.length) {
        const allCooked = dayItems.every((s) => Boolean(s.cooked));
        badgeHtml = `<span class="cal-count-badge ${allCooked ? 'all-cooked' : ''}">${allCooked ? '✓' : '🍽️'} ${dayItems.length}</span>`;
        tooltip = dayItems.map((s) => `${getMealTypeForSchedule(s)}: ${s.mealName}`).join(' • ');
      }
      cells.push(`
        <div class="cal-cell ${iso === todayIso ? 'today' : ''}" data-cal-day="${iso}" title="${escHtml(tooltip)}">
          <div class="cal-day-num">${d}</div>
          ${badgeHtml}
        </div>
      `);
    }
    document.getElementById('calGrid').innerHTML = cells.join('');
  }

  function openDayModal(iso) {
    activeDayIso = iso;
    document.getElementById('dayModalTitle').textContent = `Meals for ${iso}`;
    const listEl = document.getElementById('dayScheduledList');
    const items = state.schedule
      .filter((s) => s.date === iso)
      .slice()
      .sort((a, b) => {
        const oa = MEAL_TYPE_ORDER[getMealTypeForSchedule(a)] ?? 9;
        const ob = MEAL_TYPE_ORDER[getMealTypeForSchedule(b)] ?? 9;
        if (oa !== ob) return oa - ob;
        return (a.mealName || '').localeCompare(b.mealName || '');
      });

    if (!items.length) {
      listEl.innerHTML = `<div class="settings-note">No meals scheduled for this day yet.</div>`;
    } else {
      listEl.innerHTML = items
        .map((s) => {
          const mType = getMealTypeForSchedule(s);
          return `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px;background:var(--surface-alt);border-radius:10px;flex-wrap:wrap;">
            <div style="display:flex;flex-direction:column;gap:4px;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                ${mealTypeBadgeHtml(mType)}
                <strong>${escHtml(s.mealName)}</strong>
                <span class="badge badge-ok">${escHtml(s.code || autoCode(s.mealName))}</span>
                ${s.cooked ? `<span class="badge badge-neutral">Cooked</span>` : ''}
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${!s.cooked
                ? `<button type="button" class="btn btn-sm" data-sched-cook="${escHtml(s.id)}">Cook</button>`
                : `<button type="button" class="btn btn-secondary btn-sm" data-sched-undo="${escHtml(s.id)}">↩️ Undo Cook</button>`}
              <button type="button" class="btn btn-danger btn-sm" data-sched-del="${escHtml(s.id)}" aria-label="Remove meal">✕</button>
            </div>
          </div>`;
        })
        .join('');
    }

    document.getElementById('dayModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
  }

  // ---------- Select Meal Picker (Meal Calendar) ----------
  function openMealPickerModal() {
    if (!state.meals.length) {
      showToast('Create a meal on the Meals List first.');
      return;
    }
    mealPickerType = 'All';
    const searchEl = document.getElementById('mealPickerSearch');
    searchEl.value = '';
    delete cursorMap[searchEl.id];
    renderMealPicker();
    document.getElementById('mealPickerModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
  }

  function renderMealPicker() {
    const q = document.getElementById('mealPickerSearch').value.trim().toLowerCase();
    const types = ['All', 'Breakfast', 'Lunch', 'Dinner', 'Snack'];
    const counts = { All: state.meals.length };
    types.slice(1).forEach((t) => {
      counts[t] = state.meals.filter((m) => (m.mealType || 'Dinner') === t).length;
    });

    document.getElementById('mealPickerTypePills').innerHTML = types
      .filter((t) => t === 'All' || counts[t] > 0)
      .map(
        (t) =>
          `<button type="button" class="pill ${mealPickerType === t ? 'active' : ''}" data-meal-picker-type="${escHtml(t)}">${escHtml(t)} (${counts[t] || 0})</button>`
      )
      .join('');

    const matches = state.meals
      .filter((m) => {
        if (mealPickerType !== 'All' && (m.mealType || 'Dinner') !== mealPickerType) return false;
        if (q && !`${m.name} ${m.code} ${m.mealType} ${m.notes}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const oa = MEAL_TYPE_ORDER[a.mealType || 'Dinner'] ?? 9;
        const ob = MEAL_TYPE_ORDER[b.mealType || 'Dinner'] ?? 9;
        if (oa !== ob) return oa - ob;
        return a.name.localeCompare(b.name);
      });

    const listEl = document.getElementById('mealPickerList');
    if (!matches.length) {
      listEl.innerHTML = `<div class="settings-note" style="padding:12px 0;">No matching meals found.</div>`;
    } else {
      listEl.innerHTML = matches
        .map(
          (m) => `
          <button type="button" class="picker-item-btn" data-pick-meal-id="${escHtml(m.id)}">
            <div class="picker-item-main">
              <span class="picker-item-title">${escHtml(m.name)}</span>
              <span class="picker-item-sub">${getEffectiveIngredientsForMeal(m).length} ingredient${getEffectiveIngredientsForMeal(m).length === 1 ? '' : 's'}${(m.components && m.components.length) ? ` (${m.components.length} component${m.components.length === 1 ? '' : 's'})` : ''}${m.notes ? ' • ' + escHtml(m.notes) : ''}</span>
            </div>
            <div style="display:flex;gap:5px;align-items:center;flex-shrink:0;">
              ${mealTypeBadgeHtml(m.mealType || 'Dinner')}
              <span class="badge badge-ok">${escHtml(m.code || autoCode(m.name))}</span>
            </div>
          </button>`
        )
        .join('');
    }
    refreshModalScrollFabs(document.getElementById('mealPickerModal'));
  }

  // ---------- Select Ingredient Picker (Create / Edit Meal) ----------
  function formatIngPickButtonText(ingName) {
    if (!ingName) return '-- Select Ingredient --';
    const inv = state.inventory.find((i) => i.name.toLowerCase() === ingName.toLowerCase());
    if (inv && inv.unit) return `${ingName} (${inv.unit})`;
    return ingName;
  }

  function openIngPickerModal(targetBtn) {
    activeIngRowBtn = targetBtn;
    ingPickerCat = 'All';
    const searchEl = document.getElementById('ingPickerSearch');
    searchEl.value = '';
    delete cursorMap[searchEl.id];
    document.getElementById('ingPickerModal').classList.remove('hidden');
    renderIngPicker(true);
    refreshAllOpenModalFabs();
  }

  function renderIngPicker(scrollToSelected = false) {
    const q = document.getElementById('ingPickerSearch').value.trim().toLowerCase();
    const currentSelectedName = (activeIngRowBtn?.dataset.ingName || '').trim().toLowerCase();
    const catsPresent = getAllPantryCategories();
    const counts = { All: state.inventory.length };
    catsPresent.forEach((c) => {
      counts[c] = state.inventory.filter((i) => (i.category || 'Other') === c).length;
    });
    const orderedCats = ['All', ...catsPresent.filter((c) => counts[c] > 0)];
    if (!orderedCats.includes(ingPickerCat)) ingPickerCat = 'All';

    document.getElementById('ingPickerCatPills').innerHTML = orderedCats
      .map(
        (c) =>
          `<button type="button" class="pill ${ingPickerCat === c ? 'active' : ''}" data-ing-picker-cat="${escHtml(c)}">${escHtml(c)} (${counts[c] || 0})</button>`
      )
      .join('');

    const matches = state.inventory
      .filter((i) => {
        if (ingPickerCat !== 'All' && (i.category || 'Other') !== ingPickerCat) return false;
        if (q && !`${i.name} ${i.category} ${i.store} ${i.notes}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const listEl = document.getElementById('ingPickerList');
    if (!matches.length) {
      listEl.innerHTML = `<div class="settings-note" style="padding:12px 0;">No pantry ingredients match. Add food items on the Pantry tab first.</div>`;
    } else {
      listEl.innerHTML = matches
        .map((i) => {
          const isCurrent = currentSelectedName && i.name.toLowerCase() === currentSelectedName;
          return `
          <button type="button" class="picker-item-btn ${isCurrent ? 'selected' : ''}" data-pick-ing-name="${escHtml(i.name)}">
            <div class="picker-item-main">
              <span class="picker-item-title">${escHtml(i.name)}</span>
              <span class="picker-item-sub">${escHtml(i.category || 'Other')} • 🏪 ${escHtml(i.store || 'Other')} • ${i.trackStock === false ? 'As Needed' : `Have ${fmtNum(i.currentServings)} ${escHtml(i.unit || 'servings')}`}</span>
            </div>
            <div style="display:flex;gap:5px;align-items:center;flex-shrink:0;">
              ${isCurrent ? `<span class="badge badge-ok">Current</span>` : ''}
              <span class="badge badge-neutral">${escHtml(i.unit || 'servings')}</span>
            </div>
          </button>`;
        })
        .join('');
    }
    const modalEl = document.getElementById('ingPickerModal');
    refreshModalScrollFabs(modalEl);
    if (scrollToSelected === true) {
      requestAnimationFrame(() => {
        const selEl = listEl.querySelector('.picker-item-btn.selected');
        if (selEl && typeof selEl.scrollIntoView === 'function') {
          selEl.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
      });
    }
  }

  // ---------- Inline Custom Store UI Helpers ----------
  function hideInlineNewStore(kind, restorePrevious = false) {
    const box = document.getElementById(`${kind}NewStoreBox`);
    const inp = document.getElementById(`${kind}NewStoreInput`);
    const sel = document.getElementById(kind === 'food' ? 'foodStore' : kind === 'hh' ? 'hhStore' : 'extraStore');
    if (box) box.classList.add('hidden');
    if (inp) inp.value = '';
    if (restorePrevious && sel && prevStoreValue[kind]) {
      sel.value = prevStoreValue[kind];
      if (kind === 'extra' && !document.getElementById('extraId').value) {
        renderExtraHistoryForStore(sel.value);
      }
    }
    refreshAllOpenModalFabs();
  }

  function handleStoreSelectChange(kind, selectEl) {
    if (selectEl.value === ADD_NEW_STORE_VAL) {
      const box = document.getElementById(`${kind}NewStoreBox`);
      const inp = document.getElementById(`${kind}NewStoreInput`);
      if (box) box.classList.remove('hidden');
      if (inp) {
        inp.value = '';
        delete cursorMap[inp.id];
      }
      refreshAllOpenModalFabs();
      return;
    }
    prevStoreValue[kind] = selectEl.value;
    hideInlineNewStore(kind, false);
    if (kind === 'extra' && !document.getElementById('extraId').value) {
      renderExtraHistoryForStore(selectEl.value);
    }
  }

  function commitInlineNewStore(kind) {
    const inp = document.getElementById(`${kind}NewStoreInput`);
    const sel = document.getElementById(kind === 'food' ? 'foodStore' : kind === 'hh' ? 'hhStore' : 'extraStore');
    const added = addCustomStoreName(inp ? inp.value : '');
    if (!added) {
      showToast('Enter a store name first.');
      return;
    }
    const list = kind === 'food' ? getAllPantryStores() : kind === 'hh' ? getAllHouseholdStores() : getAllStoresCombined();
    populateSelectWithValue(sel, list, added, added, true);
    prevStoreValue[kind] = added;
    hideInlineNewStore(kind, false);
    populatePantryFilters();
    populateHouseholdFilters();
    renderSettingsCustomStores();
    if (kind === 'extra' && !document.getElementById('extraId').value) {
      renderExtraHistoryForStore(added);
    }
    showToast(`Added store "${added}".`);
  }

  // ---------- Inline Custom Category UI Helpers ----------
  function hideInlineNewCat(kind, restorePrevious = false) {
    const box = document.getElementById(`${kind}NewCatBox`);
    const inp = document.getElementById(`${kind}NewCatInput`);
    const sel = document.getElementById(kind === 'food' ? 'foodCategory' : 'hhCategory');
    if (box) box.classList.add('hidden');
    if (inp) inp.value = '';
    if (restorePrevious && sel && prevCatValue[kind]) {
      sel.value = prevCatValue[kind];
    }
    refreshAllOpenModalFabs();
  }

  function handleCatSelectChange(kind, selectEl) {
    if (selectEl.value === ADD_NEW_CAT_VAL) {
      const box = document.getElementById(`${kind}NewCatBox`);
      const inp = document.getElementById(`${kind}NewCatInput`);
      if (box) box.classList.remove('hidden');
      if (inp) {
        inp.value = '';
        delete cursorMap[inp.id];
      }
      refreshAllOpenModalFabs();
      return;
    }
    prevCatValue[kind] = selectEl.value;
    hideInlineNewCat(kind, false);
  }

  function commitInlineNewCat(kind) {
    const inp = document.getElementById(`${kind}NewCatInput`);
    const sel = document.getElementById(kind === 'food' ? 'foodCategory' : 'hhCategory');
    const added = addCustomCategoryName(kind, inp ? inp.value : '');
    if (!added) {
      showToast('Enter a category name first.');
      return;
    }
    const list = kind === 'food' ? getAllPantryCategories() : getAllHouseholdCategories();
    populateSelectWithValue(sel, list, added, added, 'category');
    prevCatValue[kind] = added;
    hideInlineNewCat(kind, false);
    populatePantryFilters();
    populateHouseholdFilters();
    renderSettingsCustomCategories();
    showToast(`Added category "${added}".`);
  }

  // ---------- Modals: Food, Household, Extra, Meal ----------
  function openFoodModal(item = null) {
    hideInlineNewStore('food', false);
    hideInlineNewCat('food', false);
    document.getElementById('foodModalTitle').textContent = item ? 'Edit Food Item' : 'Add Food Item';
    document.getElementById('foodId').value = item ? item.id : '';
    document.getElementById('foodName').value = item ? item.name : '';
    const storeSel = document.getElementById('foodStore');
    populateSelectWithValue(storeSel, getAllPantryStores(), item ? item.store : 'Costco', 'Costco', 'store');
    prevStoreValue.food = storeSel.value;
    const catSel = document.getElementById('foodCategory');
    populateSelectWithValue(catSel, getAllPantryCategories(), item ? item.category : 'Salsa & Sauces', 'Salsa & Sauces', 'category');
    prevCatValue.food = catSel.value;
    document.getElementById('foodPkgSize').value = item ? item.packageSize : '';
    document.getElementById('foodUnit').value = item ? item.unit || 'servings' : 'servings';
    const trackStock = item ? item.trackStock !== false : true;
    document.getElementById('foodModeTrack').checked = trackStock;
    document.getElementById('foodModeAsNeeded').checked = !trackStock;
    document.getElementById('foodServingsPerPkg').value = item ? item.servingsPerPackage : 1;
    document.getElementById('foodCurrent').value = item ? item.currentServings : 1;
    document.getElementById('foodWarn').value = item ? item.warnThreshold : 1;
    document.getElementById('foodUrgent').value = item ? item.urgentThreshold : 0;
    document.getElementById('foodNotes').value = item ? item.notes : '';
    document.getElementById('btnDeleteFood').classList.toggle('hidden', !item);
    ['foodName', 'foodPkgSize', 'foodUnit', 'foodNotes'].forEach((id) => delete cursorMap[id]);
    document.getElementById('foodModal').classList.remove('hidden');
    syncFoodModalTrackMode();
  }

  function syncFoodModalTrackMode() {
    const isTracked = document.getElementById('foodModeTrack').checked;
    document.getElementById('foodModeTrackLabel').classList.toggle('active', isTracked);
    document.getElementById('foodModeAsNeededLabel').classList.toggle('active', !isTracked);
    const threshEl = document.getElementById('foodThresholdFields');
    if (threshEl) threshEl.classList.toggle('hidden', !isTracked);
    ['foodWarn', 'foodUrgent'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.required = isTracked;
    });
    refreshAllOpenModalFabs();
  }

  function recalcHouseholdDueDateFromInterval() {
    if (!document.getElementById('hhHasSchedule').checked) return;
    if (hhDueDateManuallyEdited) return;
    const months = Math.max(1, Math.round(toNum(document.getElementById('hhIntervalMonths').value, 3)));
    document.getElementById('hhNextDueDate').value = addMonthsIso(todayIsoLocal(), months);
  }

  function syncHouseholdModalToggles() {
    const trackStock = document.getElementById('hhTrackStock').checked;
    const hasSched = document.getElementById('hhHasSchedule').checked;
    const threshEl = document.getElementById('hhThresholdFields');
    if (threshEl) threshEl.classList.toggle('hidden', !trackStock);
    document.getElementById('hhScheduleFields').classList.toggle('hidden', !hasSched);
    if (hasSched && !document.getElementById('hhNextDueDate').value) {
      recalcHouseholdDueDateFromInterval();
    }
    refreshAllOpenModalFabs();
  }

  function openHouseholdModal(item = null) {
    hideInlineNewStore('hh', false);
    hideInlineNewCat('hh', false);
    hhDueDateManuallyEdited = Boolean(item && item.nextDueDate);
    document.getElementById('hhModalTitle').textContent = item ? 'Edit Household Item' : 'Add Household Item';
    document.getElementById('hhId').value = item ? item.id : '';
    document.getElementById('hhName').value = item ? item.name : '';
    const storeSel = document.getElementById('hhStore');
    populateSelectWithValue(storeSel, getAllHouseholdStores(), item ? item.store : 'Amazon', 'Amazon', 'store');
    prevStoreValue.hh = storeSel.value;
    const catSel = document.getElementById('hhCategory');
    populateSelectWithValue(catSel, getAllHouseholdCategories(), item ? item.category : 'Filters', 'Filters', 'category');
    prevCatValue.hh = catSel.value;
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
    ['hhName', 'hhModelSize', 'hhUnit', 'hhNotes'].forEach((id) => delete cursorMap[id]);

    document.getElementById('householdModal').classList.remove('hidden');
    syncHouseholdModalToggles();
  }

  function openExtraModal(ex = null) {
    hideInlineNewStore('extra', false);
    extraHistorySel = {};
    extraInvSel = {};
    extraHhSel = {};
    document.getElementById('extraForm').reset();
    document.getElementById('extraModalTitle').textContent = ex ? 'Edit Item' : 'Add Items';
    document.getElementById('btnSaveExtra').textContent = ex ? 'Save Changes' : 'Add to List';
    document.getElementById('extraId').value = ex ? ex.id : '';
    document.getElementById('extraName').value = ex ? ex.name : '';
    document.getElementById('extraNameLabel').textContent = ex ? 'Item Name *' : 'Or Add a New Item';
    const searchEl = document.getElementById('extraStoreSearch');
    if (searchEl) searchEl.value = '';

    const defaultStore = ex ? ex.store : activeShopStore !== 'All' ? activeShopStore : 'Costco';
    const storeSel = document.getElementById('extraStore');
    populateSelectWithValue(storeSel, getAllStoresCombined(), defaultStore, 'Costco', true);
    prevStoreValue.extra = storeSel.value;

    const key = ex ? `ext:${ex.id}` : null;
    document.getElementById('extraQty').value = ex ? Math.max(1, shopPkgCounts[key] || ex.qty || 1) : 1;
    document.getElementById('extraNotes').value = ex ? ex.notes : '';
    document.getElementById('btnDeleteExtra').classList.toggle('hidden', !ex);
    ['extraName', 'extraNotes', 'extraStoreSearch'].forEach((id) => delete cursorMap[id]);

    if (ex) {
      document.getElementById('extraStoreSearchWrap').classList.add('hidden');
      document.getElementById('extraPantryBox').classList.add('hidden');
      document.getElementById('extraHhBox').classList.add('hidden');
      document.getElementById('extraHistoryBox').classList.add('hidden');
    } else {
      renderExtraHistoryForStore(storeSel.value);
    }

    document.getElementById('extraModal').classList.remove('hidden');
    refreshAllOpenModalFabs();
  }

  function wireRowQtyStepper(row) {
    const input = row.querySelector('input[type="number"]');
    if (!input) return;
    row.querySelectorAll('.qty-step-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const step = getStepIncrement();
        const dir = btn.dataset.qtyStep;
        const delta = dir === 'inc' ? step : dir === 'dec' ? -step : parseFloat(dir || '0');
        const current = toNum(input.value, 1);
        const next = Math.max(0.25, Math.round((current + delta) * 100) / 100);
        input.value = fmtNum(next);
      });
    });
  }

  function addIngredientRowToList(containerId, ingName = '', servingsUsed = 1) {
    const list = document.getElementById(containerId);
    const row = document.createElement('div');
    row.className = 'ing-row';
    const labelText = formatIngPickButtonText(ingName);

    row.innerHTML = `
      <button type="button" class="ing-pick-btn ${ingName ? '' : 'placeholder'}" data-ing-name="${escHtml(ingName)}">
        <span class="ing-pick-label">${escHtml(labelText)}</span>
        <span aria-hidden="true">▾</span>
      </button>
      <div class="row-controls">
        <div class="qty-stepper" aria-label="Servings used">
          <button type="button" class="qty-step-btn" data-qty-step="dec" aria-label="Decrease servings">−</button>
          <input type="number" class="ing-qty" step="any" min="0.25" value="${fmtNum(servingsUsed)}" />
          <button type="button" class="qty-step-btn" data-qty-step="inc" aria-label="Increase servings">+</button>
        </div>
        <button type="button" class="btn btn-danger btn-sm ing-remove" aria-label="Remove ingredient">✕</button>
      </div>
    `;
    const pickBtn = row.querySelector('.ing-pick-btn');
    pickBtn.addEventListener('click', () => openIngPickerModal(pickBtn));
    wireRowQtyStepper(row);
    row.querySelector('.ing-remove').addEventListener('click', () => {
      row.remove();
      refreshAllOpenModalFabs();
    });
    list.appendChild(row);
    refreshAllOpenModalFabs();
  }

  function addMealIngredientRow(ingName = '', servingsUsed = 1) {
    addIngredientRowToList('mealIngredientsList', ingName, servingsUsed);
  }

  function addCompIngredientRow(ingName = '', servingsUsed = 1) {
    addIngredientRowToList('compIngredientsList', ingName, servingsUsed);
  }

  function formatCompPickButtonText(compId, compName) {
    const comp = resolveComponentRef({ componentId: compId, componentName: compName });
    if (comp) return `🧩 ${comp.name} (${comp.ingredients.length} ing)`;
    if (compName) return `🧩 ${compName}`;
    return '-- Select Component --';
  }

  function addMealComponentRow(compId = '', compName = '', servingsUsed = 1) {
    const list = document.getElementById('mealComponentsList');
    const row = document.createElement('div');
    row.className = 'comp-row';
    const comp = resolveComponentRef({ componentId: compId, componentName: compName });
    const resolvedId = comp ? comp.id : compId;
    const resolvedName = comp ? comp.name : compName;
    const labelText = formatCompPickButtonText(resolvedId, resolvedName);

    row.innerHTML = `
      <button type="button" class="ing-pick-btn ${resolvedName ? '' : 'placeholder'}" data-comp-id="${escHtml(resolvedId)}" data-comp-name="${escHtml(resolvedName)}">
        <span class="ing-pick-label">${escHtml(labelText)}</span>
        <span aria-hidden="true">▾</span>
      </button>
      <div class="row-controls">
        <div class="qty-stepper" aria-label="Component portions">
          <button type="button" class="qty-step-btn" data-qty-step="dec" aria-label="Decrease portions">−</button>
          <input type="number" class="comp-qty" step="any" min="0.25" value="${fmtNum(servingsUsed)}" title="Portions / Multiplier" />
          <button type="button" class="qty-step-btn" data-qty-step="inc" aria-label="Increase portions">+</button>
        </div>
        <button type="button" class="btn btn-danger btn-sm comp-remove" aria-label="Remove component">✕</button>
      </div>
    `;
    const pickBtn = row.querySelector('.ing-pick-btn');
    pickBtn.addEventListener('click', () => openCompPickerModal(pickBtn));
    wireRowQtyStepper(row);
    row.querySelector('.comp-remove').addEventListener('click', () => {
      row.remove();
      refreshAllOpenModalFabs();
    });
    list.appendChild(row);
    refreshAllOpenModalFabs();
  }

  function openCompPickerModal(targetBtn) {
    if (!state.components.length) {
      showToast('Create a reusable component on the 🧩 Components tab first.');
      return;
    }
    activeCompRowBtn = targetBtn;
    const searchEl = document.getElementById('compPickerSearch');
    searchEl.value = '';
    delete cursorMap[searchEl.id];
    document.getElementById('compPickerModal').classList.remove('hidden');
    renderCompPicker(true);
    refreshAllOpenModalFabs();
  }

  function renderCompPicker(scrollToSelected = false) {
    const q = document.getElementById('compPickerSearch').value.trim().toLowerCase();
    const currentId = (activeCompRowBtn?.dataset.compId || '').trim();
    const currentName = (activeCompRowBtn?.dataset.compName || '').trim().toLowerCase();
    const matches = state.components
      .filter((c) => !q || `${c.name} ${c.notes} ${c.ingredients.map((i) => i.ingredientName).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));

    const listEl = document.getElementById('compPickerList');
    if (!matches.length) {
      listEl.innerHTML = `<div class="settings-note" style="padding:12px 0;">No matching components found.</div>`;
    } else {
      listEl.innerHTML = matches
        .map((c) => {
          const isCurrent = (currentId && c.id === currentId) || (currentName && c.name.toLowerCase() === currentName);
          const preview = c.ingredients.map((i) => `${i.ingredientName} (${fmtNum(i.servingsUsed)})`).join(', ') || 'No ingredients yet';
          return `
          <button type="button" class="picker-item-btn ${isCurrent ? 'selected' : ''}" data-pick-comp-id="${escHtml(c.id)}">
            <div class="picker-item-main">
              <span class="picker-item-title">🧩 ${escHtml(c.name)}</span>
              <span class="picker-item-sub">${escHtml(preview)}</span>
            </div>
            <div style="display:flex;gap:5px;align-items:center;flex-shrink:0;">
              ${isCurrent ? `<span class="badge badge-ok">Current</span>` : ''}
              <span class="badge badge-info">${c.ingredients.length} ing</span>
            </div>
          </button>`;
        })
        .join('');
    }
    const modalEl = document.getElementById('compPickerModal');
    refreshModalScrollFabs(modalEl);
    if (scrollToSelected === true) {
      requestAnimationFrame(() => {
        const selEl = listEl.querySelector('.picker-item-btn.selected');
        if (selEl && typeof selEl.scrollIntoView === 'function') {
          selEl.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
      });
    }
  }

  function openComponentModal(comp = null) {
    document.getElementById('compModalTitle').textContent = comp ? 'Edit Component' : 'Create Component';
    document.getElementById('compId').value = comp ? comp.id : '';
    document.getElementById('compName').value = comp ? comp.name : '';
    document.getElementById('compNotes').value = comp ? comp.notes || '' : '';
    document.getElementById('btnDeleteComponent').classList.toggle('hidden', !comp);
    ['compName', 'compNotes'].forEach((id) => delete cursorMap[id]);

    const list = document.getElementById('compIngredientsList');
    list.innerHTML = '';
    if (comp && comp.ingredients.length) {
      comp.ingredients.forEach((ing) => addCompIngredientRow(ing.ingredientName, ing.servingsUsed));
    } else {
      addCompIngredientRow('', 1);
    }
    document.getElementById('componentModal').classList.remove('hidden');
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
    ['mealName', 'mealCode', 'mealNotes'].forEach((id) => delete cursorMap[id]);

    const compList = document.getElementById('mealComponentsList');
    compList.innerHTML = '';
    if (meal && Array.isArray(meal.components) && meal.components.length) {
      meal.components.forEach((c) => addMealComponentRow(c.componentId, c.componentName, c.servingsUsed));
    }

    const list = document.getElementById('mealIngredientsList');
    list.innerHTML = '';
    if (meal && meal.ingredients.length) {
      meal.ingredients.forEach((ing) => addMealIngredientRow(ing.ingredientName, ing.servingsUsed));
    } else if (!meal || !(meal.components && meal.components.length)) {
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

  // ---------- Manual-Only Update Check (Minimal Banner) ----------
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
        document.getElementById('updateBannerText').textContent = `New version available: ${remoteVer}`;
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
          if (wb.SheetNames.includes('Meal Components')) state.components = [];
          if (wb.SheetNames.includes('Household')) state.household = [];
        }

        if (wb.SheetNames.includes('Inventory')) {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets['Inventory'], { defval: '' });
          rows.forEach((r) => {
            const name = String(r['Item'] || r['ITEM'] || '').trim();
            if (!name) return;
            const unitVal = String(r['Unit'] || r['UNIT'] || '').trim();
            const trackStr = String(r['Track Stock'] ?? 'Yes').trim().toLowerCase();
            const incoming = normalizeInvItem({
              name,
              category: r['Category'] || '',
              store: r['Store'] || 'Other',
              packageSize: r['Package Size'] || '',
              unit: unitVal || 'servings',
              trackStock: !(trackStr === 'no' || trackStr === 'false' || trackStr === '0'),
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

        if (wb.SheetNames.includes('Meal Components')) {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets['Meal Components'], { defval: '' });
          const compMap = {};
          rows.forEach((r) => {
            const compName = String(r['Component Name'] || '').trim();
            const ingName = String(r['Ingredient'] || '').trim();
            if (!compName) return;
            const key = compName.toLowerCase();
            if (!compMap[key]) compMap[key] = { name: compName, notes: String(r['Notes'] || '').trim(), list: [] };
            if (r['Notes'] && !compMap[key].notes) compMap[key].notes = String(r['Notes']).trim();
            if (ingName) {
              compMap[key].list.push({ ingredientName: ingName, servingsUsed: Math.max(0.25, toNum(r['Servings Used'], 1)) });
            }
          });
          Object.values(compMap).forEach(({ name, notes, list }) => {
            let comp = state.components.find((c) => c.name.toLowerCase() === name.toLowerCase());
            if (!comp) {
              comp = normalizeComponent({ name, notes, ingredients: list });
              state.components.push(comp);
            } else {
              if (notes) comp.notes = notes;
              comp.ingredients = list;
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
            const rowType = String(r['Type'] || '').trim().toLowerCase();
            if (!mealMap[mealName.toLowerCase()]) mealMap[mealName.toLowerCase()] = { name: mealName, ings: [], comps: [] };
            if (rowType === 'component') {
              const comp = state.components.find((c) => c.name.toLowerCase() === ingName.toLowerCase());
              mealMap[mealName.toLowerCase()].comps.push({
                componentId: comp ? comp.id : '',
                componentName: comp ? comp.name : ingName,
                servingsUsed: qty
              });
            } else {
              mealMap[mealName.toLowerCase()].ings.push({ ingredientName: ingName, servingsUsed: qty });
            }
          });

          Object.values(mealMap).forEach(({ name, ings, comps }) => {
            let meal = state.meals.find((m) => m.name.toLowerCase() === name.toLowerCase());
            if (!meal) {
              meal = normalizeMeal({ name, ingredients: ings, components: comps });
              state.meals.push(meal);
            } else {
              meal.ingredients = ings;
              if (comps.length) meal.components = comps;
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
              category: r['Category'] || '',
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
      'Track Stock': i.trackStock === false ? 'No' : 'Yes',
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
      (m.components || []).forEach((ref) => {
        const comp = resolveComponentRef(ref);
        miRows.push({
          'Meal Name': m.name,
          Ingredient: comp ? comp.name : ref.componentName,
          'Servings Used': ref.servingsUsed,
          Type: 'Component'
        });
      });
      m.ingredients.forEach((ing) => {
        miRows.push({
          'Meal Name': m.name,
          Ingredient: ing.ingredientName,
          'Servings Used': ing.servingsUsed,
          Type: 'Ingredient'
        });
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(miRows), 'Meal Ingredients');

    const compRows = [];
    state.components.forEach((c) => {
      if (!c.ingredients.length) {
        compRows.push({ 'Component Name': c.name, Ingredient: '', 'Servings Used': '', Notes: c.notes || '' });
      } else {
        c.ingredients.forEach((ing) => {
          compRows.push({
            'Component Name': c.name,
            Ingredient: ing.ingredientName,
            'Servings Used': ing.servingsUsed,
            Notes: c.notes || ''
          });
        });
      }
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(compRows), 'Meal Components');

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
        const validThemeIds = new Set(BG_THEMES.map((t) => t.id));
        state = {
          ...defaultState(),
          ...parsed,
          bgTheme: validThemeIds.has(parsed.bgTheme) ? parsed.bgTheme : 'default',
          bgAnimate: parsed.bgAnimate !== undefined ? Boolean(parsed.bgAnimate) : true,
          customStores: Array.isArray(parsed.customStores)
            ? Array.from(new Set(parsed.customStores.map((s) => String(s || '').trim()).filter(Boolean)))
            : [],
          customPantryCategories: Array.isArray(parsed.customPantryCategories)
            ? Array.from(new Set(parsed.customPantryCategories.map((c) => migratePantryCategory(c)).filter(Boolean)))
            : [],
          customHouseholdCategories: Array.isArray(parsed.customHouseholdCategories)
            ? Array.from(new Set(parsed.customHouseholdCategories.map((c) => migrateHouseholdCategory(c)).filter(Boolean)))
            : [],
          stepIncrement: VALID_STEP_INCREMENTS.includes(parseFloat(parsed.stepIncrement)) ? parseFloat(parsed.stepIncrement) : 0.5,
          inventory: Array.isArray(parsed.inventory) ? parsed.inventory.map(normalizeInvItem) : [],
          household: Array.isArray(parsed.household) ? parsed.household.map(normalizeHouseholdItem) : [],
          meals: Array.isArray(parsed.meals) ? parsed.meals.map(normalizeMeal) : [],
          components: Array.isArray(parsed.components) ? parsed.components.map(normalizeComponent) : [],
          schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
          extraItems: Array.isArray(parsed.extraItems) ? parsed.extraItems.map(normalizeExtra) : [],
          extraHistory: Array.isArray(parsed.extraHistory) ? parsed.extraHistory.map(normalizeExtraHistory) : [],
          cookHistory: Array.isArray(parsed.cookHistory) ? parsed.cookHistory.slice(-25) : [],
          shopChecked: parsed.shopChecked && typeof parsed.shopChecked === 'object' ? { ...parsed.shopChecked } : {},
          shopPkgCounts: parsed.shopPkgCounts && typeof parsed.shopPkgCounts === 'object' ? { ...parsed.shopPkgCounts } : {},
          manualShopItems: parsed.manualShopItems && typeof parsed.manualShopItems === 'object' ? { ...parsed.manualShopItems } : {}
        };
        shopChecked = state.shopChecked;
        shopPkgCounts = state.shopPkgCounts;
        saveState();
        applyThemeAndBg();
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
    renderComponents();
    renderMealCalendar();
    renderLegend();
    renderSettingsCustomStores();
    renderSettingsCustomCategories();
    const stepSel = document.getElementById('settingsStepIncrement');
    if (stepSel) stepSel.value = String(getStepIncrement());
  }

  // ---------- Event Wiring ----------
  function wireEvents() {
    // Track cursor position across all text inputs & textareas
    ['focusin', 'click', 'keyup', 'mouseup', 'touchend', 'select', 'input'].forEach((evt) => {
      document.addEventListener(evt, (e) => {
        const el = e.target;
        if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && (el.type === 'text' || el.type === 'search')))) {
          saveCursorForInput(el);
        }
      });
    });

    // Capture cursor right before mic tap blurs the active input
    ['pointerdown', 'mousedown', 'touchstart'].forEach((evt) => {
      document.addEventListener(evt, (e) => {
        const mic = e.target.closest('.mic-btn');
        if (!mic) return;
        const target = document.getElementById(mic.dataset.voiceTarget);
        if (target && document.activeElement === target) {
          saveCursorForInput(target);
        }
      }, { passive: true });
    });

    // Dark/Light Mode Toggle
    document.getElementById('btnThemeToggle').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveState();
      applyThemeAndBg();
    });

    // Settings Modal
    document.getElementById('btnOpenSettings').addEventListener('click', () => {
      document.getElementById('updateCheckStatus').textContent = '';
      renderLegend();
      renderBgThemeGrid();
      renderSettingsCustomStores();
      renderSettingsCustomCategories();
      const stepSel = document.getElementById('settingsStepIncrement');
      if (stepSel) stepSel.value = String(getStepIncrement());
      document.getElementById('settingsModal').classList.remove('hidden');
      refreshAllOpenModalFabs();
    });

    // Refresh modal scroll arrows when collapsible Settings sections open/close
    document.querySelectorAll('#settingsModal details').forEach((det) => {
      det.addEventListener('toggle', refreshAllOpenModalFabs);
    });

    // Background & Theme Selection
    document.getElementById('bgThemeGrid').addEventListener('click', (e) => {
      const card = e.target.closest('[data-select-bg]');
      if (!card) return;
      state.bgTheme = card.dataset.selectBg;
      saveState();
      applyThemeAndBg();
    });

    document.getElementById('chkBgAnimate').addEventListener('change', (e) => {
      state.bgAnimate = e.target.checked;
      saveState();
      refreshBgAnimation();
    });

    // Settings Custom Stores Add & Delete
    document.getElementById('btnSettingsAddStore').addEventListener('click', () => {
      const inp = document.getElementById('settingsNewStoreInput');
      const added = addCustomStoreName(inp.value);
      if (!added) {
        showToast('Enter a store name first.');
        return;
      }
      inp.value = '';
      delete cursorMap[inp.id];
      renderSettingsCustomStores();
      populatePantryFilters();
      populateHouseholdFilters();
      refreshAllOpenModalFabs();
      showToast(`Added store "${added}".`);
    });

    document.getElementById('settingsCustomStoresList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del-custom-store]');
      if (!btn) return;
      const storeName = btn.dataset.delCustomStore;
      if (!window.confirm(`Remove "${storeName}" from your Custom Stores list?`)) return;
      state.customStores = state.customStores.filter((s) => s !== storeName);
      saveState();
      renderSettingsCustomStores();
      populatePantryFilters();
      populateHouseholdFilters();
      refreshAllOpenModalFabs();
      showToast(`Removed "${storeName}".`);
    });

    // Settings Custom Categories Add & Delete (Household & Pantry)
    document.getElementById('btnSettingsAddHhCat').addEventListener('click', () => {
      const inp = document.getElementById('settingsNewHhCatInput');
      const added = addCustomCategoryName('hh', inp.value);
      if (!added) {
        showToast('Enter a household category name first.');
        return;
      }
      inp.value = '';
      delete cursorMap[inp.id];
      renderSettingsCustomCategories();
      populateHouseholdFilters();
      refreshAllOpenModalFabs();
      showToast(`Added household category "${added}".`);
    });
    document.getElementById('settingsNewHhCatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('btnSettingsAddHhCat').click();
      }
    });

    document.getElementById('btnSettingsAddFoodCat').addEventListener('click', () => {
      const inp = document.getElementById('settingsNewFoodCatInput');
      const added = addCustomCategoryName('food', inp.value);
      if (!added) {
        showToast('Enter a pantry category name first.');
        return;
      }
      inp.value = '';
      delete cursorMap[inp.id];
      renderSettingsCustomCategories();
      populatePantryFilters();
      refreshAllOpenModalFabs();
      showToast(`Added pantry category "${added}".`);
    });
    document.getElementById('settingsNewFoodCatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('btnSettingsAddFoodCat').click();
      }
    });

    ['settingsCustomHhCatsList', 'settingsCustomFoodCatsList'].forEach((listId) => {
      document.getElementById(listId).addEventListener('click', (e) => {
        const btn = e.target.closest('[data-del-custom-cat]');
        if (!btn) return;
        const kind = btn.dataset.delCustomCat;
        const catName = btn.dataset.catVal;
        if (!window.confirm(`Remove "${catName}" from your Custom Categories list?`)) return;
        if (kind === 'food') {
          state.customPantryCategories = (state.customPantryCategories || []).filter((c) => c !== catName);
        } else {
          state.customHouseholdCategories = (state.customHouseholdCategories || []).filter((c) => c !== catName);
        }
        saveState();
        renderSettingsCustomCategories();
        populatePantryFilters();
        populateHouseholdFilters();
        refreshAllOpenModalFabs();
        showToast(`Removed "${catName}".`);
      });
    });

    // Settings Stepper Increment
    document.getElementById('settingsStepIncrement').addEventListener('change', (e) => {
      const val = parseFloat(e.target.value);
      state.stepIncrement = VALID_STEP_INCREMENTS.includes(val) ? val : 0.5;
      saveState();
      showToast(`Stepper increment set to ${fmtNum(state.stepIncrement)}.`);
    });

    // Inline "+ Add New Category..." handlers for Pantry & Household
    ['food', 'hh'].forEach((kind) => {
      const selId = kind === 'food' ? 'foodCategory' : 'hhCategory';
      document.getElementById(selId).addEventListener('change', (e) => handleCatSelectChange(kind, e.target));
      const inp = document.getElementById(`${kind}NewCatInput`);
      if (inp) {
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitInlineNewCat(kind);
          }
        });
      }
    });

    document.addEventListener('click', (e) => {
      const saveCatBtn = e.target.closest('[data-save-new-cat]');
      if (saveCatBtn) {
        commitInlineNewCat(saveCatBtn.dataset.saveNewCat);
        return;
      }
      const cancelCatBtn = e.target.closest('[data-cancel-new-cat]');
      if (cancelCatBtn) {
        hideInlineNewCat(cancelCatBtn.dataset.cancelNewCat, true);
      }
    });

    // Inline "+ Add New Store..." handlers across all 3 store selects
    ['food', 'hh', 'extra'].forEach((kind) => {
      const selId = kind === 'food' ? 'foodStore' : kind === 'hh' ? 'hhStore' : 'extraStore';
      document.getElementById(selId).addEventListener('change', (e) => handleStoreSelectChange(kind, e.target));
      const inp = document.getElementById(`${kind}NewStoreInput`);
      if (inp) {
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitInlineNewStore(kind);
          }
        });
      }
    });

    document.getElementById('settingsNewStoreInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('btnSettingsAddStore').click();
      }
    });

    document.addEventListener('click', (e) => {
      const saveBtn = e.target.closest('[data-save-new-store]');
      if (saveBtn) {
        commitInlineNewStore(saveBtn.dataset.saveNewStore);
        return;
      }
      const cancelBtn = e.target.closest('[data-cancel-new-store]');
      if (cancelBtn) {
        hideInlineNewStore(cancelBtn.dataset.cancelNewStore, true);
      }
    });

    // Startup Reminder Banner ("Details" opens read-only Due Soon popup)
    document.getElementById('btnViewReminders').addEventListener('click', () => {
      openDueSoonModal();
    });
    document.getElementById('btnDismissReminder').addEventListener('click', () => {
      reminderDismissed = true;
      document.getElementById('reminderBanner').classList.add('hidden');
    });

    // Manual Update Banner & Check Button
    document.getElementById('btnCheckUpdates').addEventListener('click', manualCheckForUpdates);
    document.getElementById('btnApplyUpdate').addEventListener('click', applyManualUpdate);
    document.getElementById('btnDismissUpdate').addEventListener('click', () => {
      document.getElementById('updateBanner').classList.add('hidden');
    });

    // Primary Tabs & Embedded Sub-Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.querySelectorAll('[data-hh-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchHouseholdView(btn.dataset.hhView));
    });
    document.querySelectorAll('[data-meals-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchMealsView(btn.dataset.mealsView));
    });

    // Close modals
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopVoice();
        document.getElementById(btn.dataset.closeModal).classList.add('hidden');
      });
    });

    // Delegated Voice Mic Buttons
    document.addEventListener('click', (e) => {
      const mic = e.target.closest('.mic-btn');
      if (mic) {
        e.preventDefault();
        startVoiceForButton(mic);
      }
    });

    // Shopping List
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
      const removeManual = e.target.closest('[data-remove-manual]');
      if (removeManual) {
        const key = removeManual.dataset.removeManual;
        if (state.manualShopItems) delete state.manualShopItems[key];
        delete shopChecked[key];
        delete shopPkgCounts[key];
        saveState();
        renderShoppingList();
        showToast('Removed from shopping list.');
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
          if (ex) ex.qty = shopPkgCounts[key];
        }
        saveState();
        renderShoppingList();
        return;
      }
      const dec = e.target.closest('[data-pkg-dec]');
      if (dec) {
        const key = dec.dataset.pkgDec;
        shopPkgCounts[key] = Math.max(1, (shopPkgCounts[key] || 1) - 1);
        if (key.startsWith('ext:')) {
          const ex = state.extraItems.find((x) => x.id === key.slice(4));
          if (ex) ex.qty = shopPkgCounts[key];
        }
        saveState();
        renderShoppingList();
        return;
      }
    });

    document.getElementById('shoppingListContainer').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-shop-check]');
      if (!cb) return;
      if (cb.checked) shopChecked[cb.dataset.shopCheck] = true;
      else delete shopChecked[cb.dataset.shopCheck];
      saveState();
      renderShoppingList();
    });

    // Store Pick Lists Search + Pantry & Household Multi-Select
    document.getElementById('extraStoreSearch').addEventListener('input', () => {
      if (!document.getElementById('extraId').value) {
        renderExtraHistoryForStore(document.getElementById('extraStore').value);
      }
    });

    document.getElementById('extraPantryList').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-epantry-check]');
      if (!cb) return;
      const id = cb.dataset.epantryCheck;
      if (!extraInvSel[id]) extraInvSel[id] = { checked: false, qty: 1 };
      extraInvSel[id].checked = cb.checked;
      renderExtraHistoryForStore(document.getElementById('extraStore').value);
    });

    document.getElementById('extraPantryList').addEventListener('click', (e) => {
      const inc = e.target.closest('[data-epantry-inc]');
      if (inc) {
        const id = inc.dataset.epantryInc;
        if (!extraInvSel[id]) extraInvSel[id] = { checked: true, qty: 1 };
        extraInvSel[id].qty += 1;
        extraInvSel[id].checked = true;
        renderExtraHistoryForStore(document.getElementById('extraStore').value);
        return;
      }
      const dec = e.target.closest('[data-epantry-dec]');
      if (dec) {
        const id = dec.dataset.epantryDec;
        if (!extraInvSel[id]) extraInvSel[id] = { checked: true, qty: 1 };
        extraInvSel[id].qty = Math.max(1, extraInvSel[id].qty - 1);
        renderExtraHistoryForStore(document.getElementById('extraStore').value);
      }
    });

    document.getElementById('extraHhList').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-ehh-check]');
      if (!cb) return;
      const id = cb.dataset.ehhCheck;
      if (!extraHhSel[id]) extraHhSel[id] = { checked: false, qty: 1 };
      extraHhSel[id].checked = cb.checked;
      renderExtraHistoryForStore(document.getElementById('extraStore').value);
    });

    document.getElementById('extraHhList').addEventListener('click', (e) => {
      const inc = e.target.closest('[data-ehh-inc]');
      if (inc) {
        const id = inc.dataset.ehhInc;
        if (!extraHhSel[id]) extraHhSel[id] = { checked: true, qty: 1 };
        extraHhSel[id].qty += 1;
        extraHhSel[id].checked = true;
        renderExtraHistoryForStore(document.getElementById('extraStore').value);
        return;
      }
      const dec = e.target.closest('[data-ehh-dec]');
      if (dec) {
        const id = dec.dataset.ehhDec;
        if (!extraHhSel[id]) extraHhSel[id] = { checked: true, qty: 1 };
        extraHhSel[id].qty = Math.max(1, extraHhSel[id].qty - 1);
        renderExtraHistoryForStore(document.getElementById('extraStore').value);
      }
    });

    // Extra Item History Multi-Select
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
      if (store === ADD_NEW_STORE_VAL) {
        showToast('Tap "Add Store" or "Cancel" for the new store first.');
        return;
      }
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
      if (!state.manualShopItems || typeof state.manualShopItems !== 'object') state.manualShopItems = {};
      const activeKeys = new Set(getShoppingEntries().map((en) => en.key));

      // Add selected Pantry items for this store
      state.inventory
        .filter((i) => String(i.store || '').toLowerCase() === store.toLowerCase())
        .forEach((i) => {
          const sel = extraInvSel[i.id];
          if (!sel || !sel.checked) return;
          const key = `inv:${i.id}`;
          if (activeKeys.has(key)) {
            shopPkgCounts[key] = (shopPkgCounts[key] || 1) + sel.qty;
          } else {
            state.manualShopItems[key] = true;
            shopPkgCounts[key] = sel.qty;
          }
          addedCount++;
        });

      // Add selected Household items for this store
      state.household
        .filter((h) => String(h.store || '').toLowerCase() === store.toLowerCase())
        .forEach((h) => {
          const sel = extraHhSel[h.id];
          if (!sel || !sel.checked) return;
          const key = `hh:${h.id}`;
          if (activeKeys.has(key)) {
            shopPkgCounts[key] = (shopPkgCounts[key] || 1) + sel.qty;
          } else {
            state.manualShopItems[key] = true;
            shopPkgCounts[key] = sel.qty;
          }
          addedCount++;
        });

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
        showToast('Check at least one item or enter a new item name.');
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

    // Pantry
    ['invSearch', 'invStoreFilter', 'invCategoryFilter', 'invStatusFilter'].forEach((id) => {
      document.getElementById(id).addEventListener('input', renderInventory);
      document.getElementById(id).addEventListener('change', renderInventory);
    });
    document.getElementById('btnAddFood').addEventListener('click', () => openFoodModal(null));
    document.getElementById('foodModeTrack').addEventListener('change', syncFoodModalTrackMode);
    document.getElementById('foodModeAsNeeded').addEventListener('change', syncFoodModalTrackMode);

    document.getElementById('inventoryContainer').addEventListener('click', (e) => {
      const inc = e.target.closest('[data-inv-inc]');
      if (inc) {
        const item = state.inventory.find((i) => i.id === inc.dataset.invInc);
        if (item) {
          const step = getStepIncrement();
          item.currentServings = Math.round((item.currentServings + step) * 100) / 100;
          saveState();
          renderAll();
        }
        return;
      }
      const dec = e.target.closest('[data-inv-dec]');
      if (dec) {
        const item = state.inventory.find((i) => i.id === dec.dataset.invDec);
        if (item) {
          const step = getStepIncrement();
          item.currentServings = Math.max(0, Math.round((item.currentServings - step) * 100) / 100);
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
      const storeVal = document.getElementById('foodStore').value;
      if (storeVal === ADD_NEW_STORE_VAL) {
        showToast('Tap "Add Store" or "Cancel" for the new store first.');
        return;
      }
      const catVal = document.getElementById('foodCategory').value;
      if (catVal === ADD_NEW_CAT_VAL) {
        showToast('Tap "Add Category" or "Cancel" for the new category first.');
        return;
      }
      const id = document.getElementById('foodId').value;
      const trackStock = document.getElementById('foodModeTrack').checked;
      const data = normalizeInvItem({
        id: id || uid('inv'),
        name: document.getElementById('foodName').value.trim(),
        store: storeVal,
        category: document.getElementById('foodCategory').value,
        packageSize: document.getElementById('foodPkgSize').value.trim(),
        unit: document.getElementById('foodUnit').value.trim() || 'servings',
        trackStock,
        servingsPerPackage: document.getElementById('foodServingsPerPkg').value,
        currentServings: document.getElementById('foodCurrent').value,
        warnThreshold: document.getElementById('foodWarn').value,
        urgentThreshold: document.getElementById('foodUrgent').value,
        notes: document.getElementById('foodNotes').value.trim()
      });
      if (!trackStock && id) {
        delete shopChecked[`inv:${id}`];
        delete shopPkgCounts[`inv:${id}`];
        if (state.manualShopItems) delete state.manualShopItems[`inv:${id}`];
      }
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
            state.components.forEach((c) => {
              c.ingredients.forEach((ing) => {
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
      if (state.manualShopItems) delete state.manualShopItems[`inv:${id}`];
      saveState();
      document.getElementById('foodModal').classList.add('hidden');
      renderAll();
      showToast('Food item deleted.');
    });

    // Household
    ['hhSearch', 'hhStoreFilter', 'hhCategoryFilter', 'hhStatusFilter'].forEach((id) => {
      document.getElementById(id).addEventListener('input', renderHouseholdItems);
      document.getElementById(id).addEventListener('change', renderHouseholdItems);
    });
    document.getElementById('btnAddHousehold').addEventListener('click', () => openHouseholdModal(null));
    document.getElementById('hhTrackStock').addEventListener('change', syncHouseholdModalToggles);
    document.getElementById('hhHasSchedule').addEventListener('change', syncHouseholdModalToggles);

    // Live Next Due Date recalculation when Replace Every (Months) changes
    ['input', 'change'].forEach((evt) => {
      document.getElementById('hhIntervalMonths').addEventListener(evt, recalcHouseholdDueDateFromInterval);
    });
    document.getElementById('hhNextDueDate').addEventListener('change', () => {
      hhDueDateManuallyEdited = true;
    });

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
      const storeVal = document.getElementById('hhStore').value;
      if (storeVal === ADD_NEW_STORE_VAL) {
        showToast('Tap "Add Store" or "Cancel" for the new store first.');
        return;
      }
      const catVal = document.getElementById('hhCategory').value;
      if (catVal === ADD_NEW_CAT_VAL) {
        showToast('Tap "Add Category" or "Cancel" for the new category first.');
        return;
      }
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
        store: storeVal,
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
      if (state.manualShopItems) delete state.manualShopItems[`hh:${id}`];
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

    // Meals
    document.getElementById('mealSearch').addEventListener('input', renderMeals);
    document.getElementById('btnCreateMeal').addEventListener('click', () => openMealModal(null));
    document.getElementById('btnUndoLastCook').addEventListener('click', () => {
      if (!state.cookHistory || !state.cookHistory.length) return;
      const last = state.cookHistory[state.cookHistory.length - 1];
      undoCookByRecordId(last.id);
    });
    document.getElementById('btnAddMealCompRow').addEventListener('click', () => addMealComponentRow('', '', 1));
    document.getElementById('btnAddMealIngRow').addEventListener('click', () => addMealIngredientRow('', 1));
    document.getElementById('btnAddCompIngRow').addEventListener('click', () => addCompIngredientRow('', 1));

    // Components tab events
    document.getElementById('compSearch').addEventListener('input', renderComponents);
    document.getElementById('btnCreateComponent').addEventListener('click', () => openComponentModal(null));
    document.getElementById('btnUndoLastCookComp').addEventListener('click', () => {
      if (!state.cookHistory || !state.cookHistory.length) return;
      const last = state.cookHistory[state.cookHistory.length - 1];
      undoCookByRecordId(last.id);
    });
    document.getElementById('componentsContainer').addEventListener('click', (e) => {
      const cook = e.target.closest('[data-comp-cook]');
      if (cook) {
        cookComponentById(cook.dataset.compCook);
        return;
      }
      const edit = e.target.closest('[data-comp-edit]');
      if (edit) {
        const comp = state.components.find((c) => c.id === edit.dataset.compEdit);
        if (comp) openComponentModal(comp);
      }
    });

    document.getElementById('componentForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('compId').value;
      const name = document.getElementById('compName').value.trim();
      if (!name) return;
      const ingredients = Array.from(document.querySelectorAll('#compIngredientsList .ing-row'))
        .map((row) => ({
          ingredientName: (row.querySelector('.ing-pick-btn')?.dataset.ingName || '').trim(),
          servingsUsed: Math.max(0.25, toNum(row.querySelector('.ing-qty').value, 1))
        }))
        .filter((ing) => ing.ingredientName);

      const comp = normalizeComponent({
        id: id || uid('comp'),
        name,
        notes: document.getElementById('compNotes').value.trim(),
        ingredients
      });

      if (id) {
        const idx = state.components.findIndex((c) => c.id === id);
        if (idx >= 0) {
          const oldName = state.components[idx].name;
          state.components[idx] = comp;
          state.meals.forEach((m) => {
            (m.components || []).forEach((ref) => {
              if (ref.componentId === id || (oldName && ref.componentName.toLowerCase() === oldName.toLowerCase())) {
                ref.componentId = comp.id;
                ref.componentName = comp.name;
              }
            });
          });
        }
      } else {
        state.components.push(comp);
      }
      saveState();
      document.getElementById('componentModal').classList.add('hidden');
      renderAll();
      showToast(id ? `Updated component "${comp.name}".` : `Created component "${comp.name}".`);
    });

    document.getElementById('btnDeleteComponent').addEventListener('click', () => {
      const id = document.getElementById('compId').value;
      if (!id) return;
      const comp = state.components.find((c) => c.id === id);
      const usedCount = comp ? countMealsUsingComponent(comp) : 0;
      const msg = usedCount
        ? `Delete component "${comp.name}"? It is currently attached to ${usedCount} meal${usedCount === 1 ? '' : 's'} and will be removed from them.`
        : `Delete component "${comp ? comp.name : 'this component'}"?`;
      if (!window.confirm(msg)) return;
      state.components = state.components.filter((c) => c.id !== id);
      state.meals.forEach((m) => {
        if (Array.isArray(m.components)) {
          m.components = m.components.filter(
            (ref) => ref.componentId !== id && (!comp || ref.componentName.toLowerCase() !== comp.name.toLowerCase())
          );
        }
      });
      saveState();
      document.getElementById('componentModal').classList.add('hidden');
      renderAll();
      showToast('Component deleted.');
    });

    // Select Component Picker events
    document.getElementById('compPickerSearch').addEventListener('input', () => renderCompPicker(false));
    document.getElementById('compPickerList').addEventListener('click', (e) => {
      const itemBtn = e.target.closest('[data-pick-comp-id]');
      if (!itemBtn || !activeCompRowBtn) return;
      const comp = state.components.find((c) => c.id === itemBtn.dataset.pickCompId);
      if (!comp) return;
      activeCompRowBtn.dataset.compId = comp.id;
      activeCompRowBtn.dataset.compName = comp.name;
      activeCompRowBtn.classList.remove('placeholder');
      const lbl = activeCompRowBtn.querySelector('.ing-pick-label');
      if (lbl) lbl.textContent = formatCompPickButtonText(comp.id, comp.name);
      document.getElementById('compPickerModal').classList.add('hidden');
      activeCompRowBtn = null;
    });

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
      const components = Array.from(document.querySelectorAll('#mealComponentsList .comp-row'))
        .map((row) => {
          const btn = row.querySelector('.ing-pick-btn');
          return {
            componentId: (btn?.dataset.compId || '').trim(),
            componentName: (btn?.dataset.compName || '').trim(),
            servingsUsed: Math.max(0.25, toNum(row.querySelector('.comp-qty').value, 1))
          };
        })
        .filter((c) => c.componentId || c.componentName);

      const ingredients = Array.from(document.querySelectorAll('#mealIngredientsList .ing-row'))
        .map((row) => ({
          ingredientName: (row.querySelector('.ing-pick-btn')?.dataset.ingName || '').trim(),
          servingsUsed: Math.max(0.25, toNum(row.querySelector('.ing-qty').value, 1))
        }))
        .filter((ing) => ing.ingredientName);

      const meal = normalizeMeal({
        id: id || uid('meal'),
        name,
        mealType: document.getElementById('mealType').value,
        code: document.getElementById('mealCode').value.trim() || autoCode(name),
        notes: document.getElementById('mealNotes').value.trim(),
        components,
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
    document.getElementById('btnOpenMealPicker').addEventListener('click', openMealPickerModal);

    // Select Meal Picker events
    document.getElementById('mealPickerSearch').addEventListener('input', renderMealPicker);
    document.getElementById('mealPickerTypePills').addEventListener('click', (e) => {
      const pill = e.target.closest('[data-meal-picker-type]');
      if (!pill) return;
      mealPickerType = pill.dataset.mealPickerType;
      renderMealPicker();
    });
    document.getElementById('mealPickerList').addEventListener('click', (e) => {
      const itemBtn = e.target.closest('[data-pick-meal-id]');
      if (!itemBtn || !activeDayIso) return;
      const meal = state.meals.find((m) => m.id === itemBtn.dataset.pickMealId);
      if (!meal) return;
      state.schedule.push({
        id: uid('sch'),
        date: activeDayIso,
        mealId: meal.id,
        mealName: meal.name,
        mealType: meal.mealType || 'Dinner',
        code: meal.code || autoCode(meal.name),
        cooked: false
      });
      saveState();
      document.getElementById('mealPickerModal').classList.add('hidden');
      renderMealCalendar();
      openDayModal(activeDayIso);
      showToast(`Scheduled "${meal.name}" for ${activeDayIso}.`);
    });

    // Select Ingredient Picker events
    document.getElementById('ingPickerSearch').addEventListener('input', () => renderIngPicker(false));
    document.getElementById('ingPickerCatPills').addEventListener('click', (e) => {
      const pill = e.target.closest('[data-ing-picker-cat]');
      if (!pill) return;
      ingPickerCat = pill.dataset.ingPickerCat;
      renderIngPicker();
    });
    document.getElementById('ingPickerList').addEventListener('click', (e) => {
      const itemBtn = e.target.closest('[data-pick-ing-name]');
      if (!itemBtn || !activeIngRowBtn) return;
      const pickedName = itemBtn.dataset.pickIngName;
      activeIngRowBtn.dataset.ingName = pickedName;
      activeIngRowBtn.classList.remove('placeholder');
      const lbl = activeIngRowBtn.querySelector('.ing-pick-label');
      if (lbl) lbl.textContent = formatIngPickButtonText(pickedName);
      document.getElementById('ingPickerModal').classList.add('hidden');
      activeIngRowBtn = null;
    });
    document.getElementById('dayScheduledList').addEventListener('click', (e) => {
      const cookBtn = e.target.closest('[data-sched-cook]');
      if (cookBtn) {
        const entry = state.schedule.find((s) => s.id === cookBtn.dataset.schedCook);
        if (entry) {
          cookMealById(entry.mealId, entry);
          openDayModal(activeDayIso);
        }
        return;
      }
      const undoBtn = e.target.closest('[data-sched-undo]');
      if (undoBtn) {
        undoScheduledCook(undoBtn.dataset.schedUndo);
        return;
      }
      const delBtn = e.target.closest('[data-sched-del]');
      if (delBtn) {
        const entry = state.schedule.find((s) => s.id === delBtn.dataset.schedDel);
        if (!entry) return;
        let returnedCount = 0;
        if (entry.cooked) {
          const ok = window.confirm(`Remove "${entry.mealName}" from ${activeDayIso} and return its deducted ingredients to your Pantry?`);
          if (!ok) return;
          returnedCount = restoreDeductionsToPantry(entry.deductions, entry.mealId, entry.mealName);
          if (Array.isArray(state.cookHistory)) {
            state.cookHistory = state.cookHistory.filter(
              (r) => r.scheduleId !== entry.id && (!entry.cookRecordId || r.id !== entry.cookRecordId)
            );
          }
        }
        state.schedule = state.schedule.filter((s) => s.id !== entry.id);
        saveState();
        renderAll();
        openDayModal(activeDayIso);
        if (entry.cooked) {
          showToast(`Removed "${entry.mealName}" — returned ${returnedCount} ingredient${returnedCount === 1 ? '' : 's'} to Pantry.`);
        }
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

    // Main-page floating scroll buttons
    document.getElementById('btnScrollTop').addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    document.getElementById('btnScrollBottom').addEventListener('click', () => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    });

    // Delegated -/+ steppers on Pantry, Household, and Extra form modals
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-form-step]');
      if (!btn) return;
      const wrap = btn.closest('.qty-stepper');
      const input = wrap ? wrap.querySelector('input[type="number"]') : null;
      if (!input) return;
      const rawStep = btn.dataset.formStep || '0';
      const delta = rawStep === 'inc' ? getStepIncrement() : rawStep === 'dec' ? -getStepIncrement() : parseFloat(rawStep);
      const minVal = parseFloat(btn.dataset.stepMin ?? '0');
      const current = toNum(input.value, minVal);
      const next = Math.max(minVal, Math.round((current + delta) * 100) / 100);
      input.value = fmtNum(next);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // Modal floating scroll buttons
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

    window.addEventListener('resize', () => {
      refreshAllOpenModalFabs();
      resizeBgCanvas();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (bgRafId) {
          cancelAnimationFrame(bgRafId);
          bgRafId = null;
        }
      } else {
        const meta = BG_THEMES.find((t) => t.id === state.bgTheme);
        if (meta && meta.animated && state.bgAnimate && !bgRafId && bgSprites.length) {
          bgLastTime = 0;
          bgRafId = requestAnimationFrame(bgLoop);
        }
      }
    });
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
  applyThemeAndBg();
  wireEvents();
  renderAll();
  registerSW();
})();

/* ==========================================================================
   My Cashflow — Offline Mobile Web App / PWA Logic
   Personal Monthly Cashflow & Investment Allocation Tracker
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEY = 'my_cashflow_pwa_state_v1';

  const MONTH_NAMES = [
    'JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI',
    'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'
  ];

  const MONTH_SHORT_NAMES = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'
  ];

  function uid() {
    return 'id_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function createSeedData() {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    const label = `${MONTH_NAMES[curMonth - 1]} ${curYear}`;
    const id = `${curYear}-${String(curMonth).padStart(2, '0')}_init`;
    return [
      {
        id,
        label,
        year: curYear,
        month: curMonth,
        income: [
          { id: 's1_inc_1', name: 'Gaji Bulanan', amount: 5000000, note: '' },
          { id: 's1_inc_2', name: 'Bonus', amount: 500000, note: '' },
          { id: 's1_inc_3', name: 'Side', amount: 0, note: '' }
        ],
        allocations: [
          { id: 's1_al_1', name: 'Tempat Tinggal', amount: 1000000, type: 'expense', note: '' },
          { id: 's1_al_2', name: 'Lifestyle & Hobi', amount: 500000, type: 'expense', note: '' },
          { id: 's1_al_3', name: 'Dana Darurat', amount: 500000, type: 'emergency', note: '' },
          { id: 's1_al_4', name: 'USD Cash', amount: 250000, type: 'emergency', note: '' },
          { id: 's1_al_5', name: 'US ETF', amount: 500000, type: 'investment', note: '' },
          { id: 's1_al_6', name: 'Saham ID', amount: 1500000, type: 'investment', note: '' },
          { id: 's1_al_7', name: 'BTC', amount: 200000, type: 'investment', note: '' }
        ],
        dailyExpenses: []
      }
    ];
  }

  const INITIAL_ASSETS_TAB_ID = '__initial_assets__';

  function createDefaultInitialAssets() {
    return {
      assets: [],
      cash: 0,
      skipped: false
    };
  }

  // Application State
  const state = {
    months: [],
    initialAssets: createDefaultInitialAssets(),
    activeTab: 'overview',      // 'overview' | 'cashflow' | 'analytics' | 'data'
    hideBalance: false,
    selectedMonthId: null,
    cashflowViewMode: 'grid', // 'single' | 'grid' (desktop toggle; mobile always single)
    selectedChartIdx: null,
    selectedSlices: {},         // monthId -> itemId
    expandedDailyMonths: {},    // monthId -> boolean
    deferredPrompt: null,
    auth: {
      ready: false,
      user: null,
      busy: false,
      syncStatus: 'local', // 'local' | 'syncing' | 'synced' | 'offline' | 'error'
      lastSyncedAt: null,
      syncError: null
    },
    fx: {
      rate: null,
      updatedAt: null,
      source: null,
      loading: false,
      customUrl: ''
    },
    sim: {
      years: 10,
      cagr: 10,
      customInitial: null,
      customMonthly: null,
      selectedYear: null
    }
  };

  const HIDE_BALANCE_STORAGE_KEY = 'my_cashflow_hide_balance_v1';
  const SIM_PREFS_STORAGE_KEY = 'my_cashflow_sim_prefs_v1';
  const MASKED_NOMINAL = 'Rp ••••••••';

  function loadSimPrefs() {
    try {
      const raw = localStorage.getItem(SIM_PREFS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const yr = parseInt(parsed.years, 10);
        if (isFinite(yr)) {
          state.sim.years = Math.min(30, Math.max(1, yr));
        }
        const cg = parseFloat(parsed.cagr);
        if (isFinite(cg)) {
          state.sim.cagr = Math.min(30, Math.max(1, Math.round(cg * 10) / 10));
        }
      }
    } catch (err) {
      // ignore storage errors
    }
  }

  function saveSimPrefs() {
    try {
      localStorage.setItem(SIM_PREFS_STORAGE_KEY, JSON.stringify({
        years: state.sim.years,
        cagr: state.sim.cagr
      }));
    } catch (err) {
      // ignore storage errors
    }
    scheduleCloudSync();
  }

  function maskOverviewMoney(text) {
    return state.hideBalance ? MASKED_NOMINAL : text;
  }

  const DEFAULT_FX_URL = 'https://script.google.com/macros/s/AKfycbxrjixEEivZrL2x6_1mztyeChoa28UJt-7kKEh-x6F7SkSC69-H195zg9jVhA8CKz7a/exec';
  const FX_STORAGE_KEY = 'my_cashflow_usd_idr_v1';
  const FX_URL_STORAGE_KEY = 'my_cashflow_fx_url_v1';
  const FX_TTL_DEFAULT_MS = 15 * 60 * 1000;
  const FX_TTL_CUSTOM_MS = 5 * 60 * 1000;

  function loadFxCache() {
    state.fx.customUrl = DEFAULT_FX_URL;
    try {
      const savedUrl = localStorage.getItem(FX_URL_STORAGE_KEY);
      if (savedUrl && savedUrl.trim().startsWith('https://')) {
        state.fx.customUrl = savedUrl.trim();
      }
      const raw = localStorage.getItem(FX_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.rate === 'number' && parsed.rate > 0) {
        state.fx.rate = parsed.rate;
        state.fx.updatedAt = parsed.updatedAt || null;
        state.fx.source = parsed.source || null;
      }
    } catch (err) {}
  }

  function saveFxCustomUrl(url) {
    const clean = String(url || '').trim();
    state.fx.customUrl = clean || DEFAULT_FX_URL;
    try {
      if (clean) localStorage.setItem(FX_URL_STORAGE_KEY, clean);
      else localStorage.removeItem(FX_URL_STORAGE_KEY);
    } catch (err) {}
  }

  function saveFxCache(rate, source) {
    const nowIso = new Date().toISOString();
    state.fx.rate = rate;
    state.fx.updatedAt = nowIso;
    state.fx.source = source || null;
    try {
      localStorage.setItem(FX_STORAGE_KEY, JSON.stringify({ rate, updatedAt: nowIso, source: state.fx.source }));
    } catch (err) {}
  }

  async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchUsdToIdr(force = false) {
    if (state.fx.loading) return;
    const ttl = state.fx.customUrl ? FX_TTL_CUSTOM_MS : FX_TTL_DEFAULT_MS;
    if (!force && state.fx.rate && state.fx.updatedAt) {
      const age = Date.now() - new Date(state.fx.updatedAt).getTime();
      if (isFinite(age) && age < ttl) return;
    }

    state.fx.loading = true;
    if (state.activeTab === 'overview') renderOverview();

    const providers = [];
    if (state.fx.customUrl && state.fx.customUrl.startsWith('https://')) {
      providers.push({
        name: 'Google Finance',
        load: async () => {
          const d = await fetchJsonWithTimeout(state.fx.customUrl, 10000);
          return Number((d && d.rate) || (d && d.rates && d.rates.IDR));
        }
      });
    }
    providers.push(
      {
        name: 'ExchangeRate-API',
        load: async () => {
          const d = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD');
          return d && d.rates && Number(d.rates.IDR);
        }
      },
      {
        name: 'Frankfurter',
        load: async () => {
          const d = await fetchJsonWithTimeout('https://api.frankfurter.app/latest?from=USD&to=IDR');
          return d && d.rates && Number(d.rates.IDR);
        }
      },
      {
        name: 'Currency API',
        load: async () => {
          const d = await fetchJsonWithTimeout('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json');
          return d && d.usd && Number(d.usd.idr);
        }
      }
    );

    let fetchedRate = null;
    let fetchedSource = null;
    for (const provider of providers) {
      try {
        const rate = await provider.load();
        if (rate && isFinite(rate) && rate > 1000) {
          fetchedRate = rate;
          fetchedSource = provider.name;
          break;
        }
      } catch (err) {
        // try next fallback provider
      }
    }

    state.fx.loading = false;
    if (fetchedRate) {
      saveFxCache(fetchedRate, fetchedSource);
      if (force) showToast(`Kurs USD/IDR (${fetchedSource}): ${formatRp(fetchedRate)}`);
    } else if (force) {
      showToast(state.fx.rate ? 'Offline — menampilkan kurs terakhir' : 'Gagal memuat kurs');
    }

    if (state.activeTab === 'overview') renderOverview();
    if (state.activeTab === 'data') renderDataTab();
  }

  // ==========================================================================
  // Persistence & Helpers
  // ==========================================================================

  const LEGACY_SEED_NOTE_RE = /^data\s+contoh\s*[—–-]+\s*edit\s+atau\s+import\s+json\s+anda\.?$/i;
  const BTC_MIGRATION_KEY = 'my_cashflow_migration_btc_v1';

  function normalizeLegacyLabel(name) {
    const raw = String(name == null ? '' : name).trim();
    if (/^dana\s+darurat\s+rupiah$/i.test(raw)) return 'Dana Darurat';
    if (/^dana\s+darurat\s+doll?ar$/i.test(raw)) return 'USD Cash';
    if (/^hobby\s*\/\s*lifestyle$/i.test(raw)) return 'Lifestyle & Hobi';
    if (/^invest\s+saham\s+lokal$/i.test(raw)) return 'Saham ID';
    if (/^invest\s+etf$/i.test(raw)) return 'US ETF';
    return raw;
  }

  function isUsdCashName(name) {
    const raw = String(name == null ? '' : name).trim();
    return /^usd\s*cash$/i.test(raw) || /^dana\s+darurat\s+doll?ar$/i.test(raw);
  }

  function cleanLegacySeedNotes(months) {
    let changed = false;
    (months || []).forEach((m) => {
      ['income', 'incomes', 'allocations', 'dailyExpenses'].forEach((key) => {
        (Array.isArray(m[key]) ? m[key] : []).forEach((item) => {
          if (!item) return;
          if (typeof item.note === 'string' && LEGACY_SEED_NOTE_RE.test(item.note.trim())) {
            item.note = '';
            changed = true;
          }
          if (typeof item.name === 'string') {
            const nextName = normalizeLegacyLabel(item.name);
            if (nextName !== item.name) {
              item.name = nextName;
              changed = true;
            }
          }
        });
      });
    });
    return changed;
  }

  function ensureDefaultBtcAllocation(months) {
    try {
      if (localStorage.getItem(BTC_MIGRATION_KEY) === '1') return false;
    } catch (err) {
      // ignore storage read errors
    }
    if (!Array.isArray(months) || months.length === 0) return false;
    const targetMonth = findCurrentCalendarMonth() || months[months.length - 1];
    let changed = false;
    if (targetMonth) {
      if (!Array.isArray(targetMonth.allocations)) targetMonth.allocations = [];
      const hasBtc = targetMonth.allocations.some(
        (item) => item && /^btc$/i.test(String(item.name || '').trim())
      );
      if (!hasBtc) {
        targetMonth.allocations.push({
          id: uid(),
          name: 'BTC',
          amount: 200000,
          type: 'investment',
          note: ''
        });
        changed = true;
      }
    }
    try {
      localStorage.setItem(BTC_MIGRATION_KEY, '1');
    } catch (err) {
      // ignore storage write errors
    }
    return changed;
  }

  function normalizeInitialAssets(raw) {
    const assets = Array.isArray(raw && raw.assets)
      ? raw.assets.filter(Boolean).map((it) => ({
          id: it.id || uid(),
          name: normalizeLegacyLabel(it.name || ''),
          amount: Number(it.amount) || 0,
          type: it.type === 'emergency' ? 'emergency' : 'investment',
          note: typeof it.note === 'string' ? it.note : ''
        }))
      : [];
    const cashVal = Number(raw && raw.cash);
    return {
      assets,
      cash: isFinite(cashVal) ? cashVal : 0,
      skipped: Boolean(raw && raw.skipped)
    };
  }

  function isInitialAssetsEmpty() {
    const init = state.initialAssets || createDefaultInitialAssets();
    const assets = Array.isArray(init.assets) ? init.assets : [];
    const cash = Number(init.cash) || 0;
    return assets.length === 0 && cash <= 0;
  }

  function shouldAutoOpenInitialAssets() {
    const init = state.initialAssets || createDefaultInitialAssets();
    return !init.skipped && isInitialAssetsEmpty();
  }

  function getDefaultCashflowTargetId() {
    if (shouldAutoOpenInitialAssets()) return INITIAL_ASSETS_TAB_ID;
    const curMonth = findCurrentCalendarMonth();
    return (curMonth && curMonth.id)
      || (state.months.length ? state.months[state.months.length - 1].id : INITIAL_ASSETS_TAB_ID);
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.months) && parsed.months.length > 0) {
          state.months = parsed.months;
          state.initialAssets = normalizeInitialAssets(parsed.initialAssets);
          const labelsChanged = cleanLegacySeedNotes(state.months);
          const btcAdded = ensureDefaultBtcAllocation(state.months);
          if (labelsChanged || btcAdded) {
            saveState();
          }
          if (shouldAutoOpenInitialAssets()) {
            state.selectedMonthId = INITIAL_ASSETS_TAB_ID;
          } else {
            const curMonth = findCurrentCalendarMonth();
            state.selectedMonthId = (curMonth && curMonth.id) || parsed.selectedMonthId || state.months[state.months.length - 1].id;
          }
          return;
        }
      }
    } catch (err) {
      console.warn('Gagal memuat localStorage:', err);
    }
    state.months = createSeedData();
    state.initialAssets = createDefaultInitialAssets();
    state.selectedMonthId = getDefaultCashflowTargetId();
    try {
      localStorage.setItem(BTC_MIGRATION_KEY, '1');
    } catch (err) {
      // ignore
    }
    saveState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        months: state.months,
        initialAssets: state.initialAssets,
        selectedMonthId: state.selectedMonthId
      }));
    } catch (err) {
      console.warn('Gagal menyimpan localStorage:', err);
    }
    scheduleCloudSync();
  }

  // ==========================================================================
  // Supabase Auth, Cloud Sync, Auto-Migration & Realtime
  // ==========================================================================

  const SUPABASE_URL = 'https://yvfwwlzzeplqroywhesu.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_9aemzwYWlyr_tTIAq_abKQ_hxQNTxHG';

  let supabaseClient = null;
  let realtimeChannel = null;
  let cloudSyncTimer = null;
  let remotePullTimer = null;
  let isApplyingRemote = false;
  let isPushingCloud = false;
  let pendingCloudSync = false;
  let lastLocalPushAt = 0;
  let activeAuthUserId = null;

  function getOAuthRedirectUrl() {
    return window.location.origin + window.location.pathname;
  }

  function formatSyncTime(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    } catch (err) {
      return '';
    }
  }

  function isLocalDataUntouchedSeed() {
    const init = state.initialAssets || createDefaultInitialAssets();
    const assets = Array.isArray(init.assets) ? init.assets : [];
    const cash = Number(init.cash) || 0;
    if (assets.length > 0 || cash !== 0 || init.skipped) return false;
    if (!Array.isArray(state.months) || state.months.length !== 1) return false;
    const m = state.months[0];
    if (!m || !String(m.id || '').endsWith('_init')) return false;
    if (Array.isArray(m.dailyExpenses) && m.dailyExpenses.length > 0) return false;
    const inc = Array.isArray(m.income) ? m.income : [];
    const alloc = Array.isArray(m.allocations) ? m.allocations : [];
    if (inc.length !== 3 || alloc.length !== 7) return false;
    return (
      inc[0] && inc[0].id === 's1_inc_1' && Number(inc[0].amount) === 5000000 &&
      inc[1] && inc[1].id === 's1_inc_2' && Number(inc[1].amount) === 500000 &&
      alloc[0] && alloc[0].id === 's1_al_1' && Number(alloc[0].amount) === 1000000 &&
      alloc[6] && alloc[6].id === 's1_al_7' && Number(alloc[6].amount) === 200000
    );
  }

  function mapRemoteMonthToLocal(row) {
    const year = Math.min(2100, Math.max(2000, parseInt(row.year, 10) || new Date().getFullYear()));
    const month = Math.min(12, Math.max(1, parseInt(row.month, 10) || (new Date().getMonth() + 1)));
    return {
      id: String(row.client_id || row.id || uid()),
      label: String(row.label || `${MONTH_NAMES[month - 1]} ${year}`),
      year,
      month,
      income: Array.isArray(row.income) ? row.income : [],
      allocations: Array.isArray(row.allocations) ? row.allocations : [],
      dailyExpenses: Array.isArray(row.daily_expenses) ? row.daily_expenses : []
    };
  }

  function applyRemoteState(remoteSettings, remoteMonthRows) {
    isApplyingRemote = true;
    try {
      if (remoteSettings && typeof remoteSettings === 'object') {
        state.initialAssets = normalizeInitialAssets(remoteSettings.initial_assets);
        state.hideBalance = Boolean(remoteSettings.hide_balance);
        const yr = parseInt(remoteSettings.sim_years, 10);
        if (isFinite(yr)) state.sim.years = Math.min(30, Math.max(1, yr));
        const cg = parseFloat(remoteSettings.sim_cagr);
        if (isFinite(cg)) state.sim.cagr = Math.min(30, Math.max(1, Math.round(cg * 10) / 10));
        if (typeof remoteSettings.fx_custom_url === 'string' && remoteSettings.fx_custom_url.trim().startsWith('https://')) {
          state.fx.customUrl = remoteSettings.fx_custom_url.trim();
        }
        try {
          localStorage.setItem(HIDE_BALANCE_STORAGE_KEY, state.hideBalance ? '1' : '0');
          localStorage.setItem(SIM_PREFS_STORAGE_KEY, JSON.stringify({
            years: state.sim.years,
            cagr: state.sim.cagr
          }));
        } catch (err) {}
      }

      if (Array.isArray(remoteMonthRows) && remoteMonthRows.length > 0) {
        state.months = remoteMonthRows.map(mapRemoteMonthToLocal);
        cleanLegacySeedNotes(state.months);
        const stillExists = state.selectedMonthId === INITIAL_ASSETS_TAB_ID
          || state.months.some((m) => m.id === state.selectedMonthId);
        if (!stillExists) {
          state.selectedMonthId = getDefaultCashflowTargetId();
        }
      }

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          months: state.months,
          initialAssets: state.initialAssets,
          selectedMonthId: state.selectedMonthId
        }));
      } catch (err) {}
    } finally {
      isApplyingRemote = false;
    }
    renderAll();
  }

  function scheduleCloudSync() {
    if (!supabaseClient || !state.auth.user || isApplyingRemote) return;
    pendingCloudSync = true;
    if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(() => {
      cloudSyncTimer = null;
      pushStateToCloud();
    }, 450);
  }

  async function pushStateToCloud(opts = {}) {
    if (!supabaseClient || !state.auth.user) return false;
    if (isPushingCloud) {
      pendingCloudSync = true;
      return false;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      pendingCloudSync = true;
      state.auth.syncStatus = 'offline';
      if (state.activeTab === 'data') renderDataTab();
      return false;
    }

    isPushingCloud = true;
    pendingCloudSync = false;
    state.auth.syncStatus = 'syncing';
    state.auth.syncError = null;
    if (state.activeTab === 'data') renderDataTab();

    try {
      const userId = state.auth.user.id;
      const nowYear = new Date().getFullYear();
      const nowMonth = new Date().getMonth() + 1;

      const settingsPayload = {
        user_id: userId,
        initial_assets: normalizeInitialAssets(state.initialAssets),
        hide_balance: Boolean(state.hideBalance),
        sim_years: Math.min(30, Math.max(1, Math.round(Number(state.sim.years) || 10))),
        sim_cagr: Math.min(30, Math.max(1, Math.round((Number(state.sim.cagr) || 10) * 10) / 10)),
        fx_custom_url: state.fx.customUrl && state.fx.customUrl !== DEFAULT_FX_URL ? state.fx.customUrl : null
      };

      const { error: settingsErr } = await supabaseClient
        .from('user_settings')
        .upsert(settingsPayload, { onConflict: 'user_id' });
      if (settingsErr) throw settingsErr;

      const monthRows = (Array.isArray(state.months) ? state.months : []).map((m) => {
        const y = Math.min(2100, Math.max(2000, parseInt(m.year, 10) || nowYear));
        const mo = Math.min(12, Math.max(1, parseInt(m.month, 10) || nowMonth));
        return {
          user_id: userId,
          client_id: String(m.id || uid()),
          label: String(m.label || `${MONTH_NAMES[mo - 1]} ${y}`),
          year: y,
          month: mo,
          income: Array.isArray(m.income) ? m.income : [],
          allocations: Array.isArray(m.allocations) ? m.allocations : [],
          daily_expenses: Array.isArray(m.dailyExpenses) ? m.dailyExpenses : []
        };
      });

      if (monthRows.length > 0) {
        const { error: monthsErr } = await supabaseClient
          .from('monthly_cashflows')
          .upsert(monthRows, { onConflict: 'user_id,client_id' });
        if (monthsErr) throw monthsErr;
      }

      // Remove months from cloud that were deleted locally
      const { data: existingRows, error: listErr } = await supabaseClient
        .from('monthly_cashflows')
        .select('client_id')
        .eq('user_id', userId);
      if (!listErr && Array.isArray(existingRows)) {
        const currentIds = new Set(monthRows.map((r) => r.client_id));
        const staleIds = existingRows
          .map((r) => r.client_id)
          .filter((cid) => !currentIds.has(cid));
        if (staleIds.length > 0) {
          await supabaseClient
            .from('monthly_cashflows')
            .delete()
            .eq('user_id', userId)
            .in('client_id', staleIds);
        }
      }

      lastLocalPushAt = Date.now();
      state.auth.syncStatus = 'synced';
      state.auth.lastSyncedAt = new Date().toISOString();
      state.auth.syncError = null;
      if (opts.toast) showToast(opts.toast);
      return true;
    } catch (err) {
      console.warn('Gagal sinkronisasi ke Supabase:', err);
      pendingCloudSync = true;
      state.auth.syncStatus = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'error';
      state.auth.syncError = (err && err.message) ? err.message : 'Gagal menyinkronkan data';
      if (opts.showErrorToast) showToast('Sinkronisasi tertunda — data tetap tersimpan lokal');
      return false;
    } finally {
      isPushingCloud = false;
      if (state.activeTab === 'data') renderDataTab();
      if (pendingCloudSync && typeof navigator !== 'undefined' && navigator.onLine !== false && state.auth.syncStatus === 'synced') {
        scheduleCloudSync();
      }
    }
  }

  async function pullStateFromCloud(opts = {}) {
    if (!supabaseClient || !state.auth.user) return;
    const userId = state.auth.user.id;
    state.auth.syncStatus = 'syncing';
    state.auth.syncError = null;
    if (state.activeTab === 'data') renderDataTab();

    try {
      const [settingsRes, monthsRes] = await Promise.all([
        supabaseClient
          .from('user_settings')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle(),
        supabaseClient
          .from('monthly_cashflows')
          .select('*')
          .eq('user_id', userId)
          .order('year', { ascending: true })
          .order('month', { ascending: true })
          .order('created_at', { ascending: true })
      ]);

      if (settingsRes.error) throw settingsRes.error;
      if (monthsRes.error) throw monthsRes.error;

      const remoteSettings = settingsRes.data || null;
      const remoteMonths = Array.isArray(monthsRes.data) ? monthsRes.data : [];
      const cloudHasData = Boolean(remoteSettings) || remoteMonths.length > 0;

      if (cloudHasData) {
        applyRemoteState(remoteSettings, remoteMonths);
        state.auth.syncStatus = 'synced';
        state.auth.lastSyncedAt = new Date().toISOString();
        if (opts.isInitialLogin) {
          showToast('Data berhasil disinkronkan dari cloud');
        } else if (opts.manual) {
          showToast('Data cloud sudah terbaru');
        }
      } else {
        // Cloud is empty: migrate existing local data (or initialize with current state)
        const hadRealLocalData = !isLocalDataUntouchedSeed();
        await pushStateToCloud({
          toast: hadRealLocalData
            ? 'Data lokal Anda berhasil dimigrasi ke cloud'
            : 'Akun Google terhubung ke cloud'
        });
      }
    } catch (err) {
      console.warn('Gagal memuat data dari Supabase:', err);
      state.auth.syncStatus = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'error';
      state.auth.syncError = (err && err.message) ? err.message : 'Gagal memuat data cloud';
      if (opts.manual) showToast('Gagal terhubung ke cloud — menampilkan data lokal');
    } finally {
      if (state.activeTab === 'data') renderDataTab();
    }
  }

  function unsubscribeRealtime() {
    if (realtimeChannel && supabaseClient) {
      try {
        supabaseClient.removeChannel(realtimeChannel);
      } catch (err) {}
    }
    realtimeChannel = null;
  }

  function subscribeRealtime(userId) {
    unsubscribeRealtime();
    if (!supabaseClient || !userId) return;

    const onRemoteChange = () => {
      // Ignore echoes immediately following our own push
      if (Date.now() - lastLocalPushAt < 1800 || isPushingCloud) return;
      if (remotePullTimer) clearTimeout(remotePullTimer);
      remotePullTimer = setTimeout(() => {
        remotePullTimer = null;
        if (state.auth.user && state.auth.user.id === userId) {
          pullStateFromCloud({ isInitialLogin: false, manual: false });
        }
      }, 400);
    };

    realtimeChannel = supabaseClient
      .channel(`cashflow_sync_${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_settings', filter: `user_id=eq.${userId}` },
        onRemoteChange
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'monthly_cashflows', filter: `user_id=eq.${userId}` },
        onRemoteChange
      )
      .subscribe();
  }

  function cleanAuthUrlParams() {
    try {
      const url = new URL(window.location.href);
      const hasOAuthParams = url.searchParams.has('code')
        || url.searchParams.has('error')
        || (url.hash && (url.hash.includes('access_token=') || url.hash.includes('refresh_token=')));
      if (hasOAuthParams) {
        window.history.replaceState({}, document.title, url.pathname);
      }
    } catch (err) {}
  }

  async function handleSignedInUser(user) {
    if (!user) return;
    const isNewSession = activeAuthUserId !== user.id;
    activeAuthUserId = user.id;
    state.auth.user = user;
    state.auth.busy = false;
    state.auth.ready = true;
    cleanAuthUrlParams();
    if (state.activeTab === 'data') renderDataTab();

    if (isNewSession) {
      await pullStateFromCloud({ isInitialLogin: true });
      subscribeRealtime(user.id);
      if (window.AssetJournalStore) {
        window.AssetJournalStore.pullFromCloud();
        window.AssetJournalStore.subscribeRealtime(user.id);
      }
    }
  }

  async function signInWithGoogle() {
    if (!supabaseClient) {
      showToast('Koneksi cloud belum tersedia (cek koneksi internet)');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast('Butuh koneksi internet untuk login dengan Google');
      return;
    }
    state.auth.busy = true;
    if (state.activeTab === 'data') renderDataTab();
    try {
      const { error } = await supabaseClient.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getOAuthRedirectUrl(),
          queryParams: { prompt: 'select_account' }
        }
      });
      if (error) throw error;
    } catch (err) {
      console.warn('Google login error:', err);
      state.auth.busy = false;
      if (state.activeTab === 'data') renderDataTab();
      showToast('Gagal membuka login Google. Coba lagi.');
    }
  }

  async function signOutFromGoogle() {
    if (!supabaseClient) return;
    if (cloudSyncTimer) {
      clearTimeout(cloudSyncTimer);
      cloudSyncTimer = null;
    }
    unsubscribeRealtime();
    pendingCloudSync = false;
    state.auth.busy = true;
    if (state.activeTab === 'data') renderDataTab();

    try {
      await supabaseClient.auth.signOut();
    } catch (err) {
      console.warn('Logout error:', err);
    }

    activeAuthUserId = null;
    state.auth.user = null;
    state.auth.busy = false;
    state.auth.syncStatus = 'local';
    state.auth.lastSyncedAt = null;
    state.auth.syncError = null;

    // Reset local device state so private financial data isn't left behind on shared devices
    isApplyingRemote = true;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(HIDE_BALANCE_STORAGE_KEY);
      localStorage.removeItem(SIM_PREFS_STORAGE_KEY);
    } catch (err) {}
    state.hideBalance = false;
    state.sim.years = 10;
    state.sim.cagr = 10;
    state.sim.customInitial = null;
    state.sim.customMonthly = null;
    state.sim.selectedYear = null;
    state.months = createSeedData();
    state.initialAssets = createDefaultInitialAssets();
    state.selectedMonthId = getDefaultCashflowTargetId();
    state.selectedChartIdx = state.months.length - 1;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        months: state.months,
        initialAssets: state.initialAssets,
        selectedMonthId: state.selectedMonthId
      }));
    } catch (err) {}
    if (window.AssetJournalStore) {
      window.AssetJournalStore.clearLocalOnSignOut();
    }
    if (state.activeTab === 'asset-detail') {
      state.activeTab = 'overview';
    }
    isApplyingRemote = false;

    renderAll();
    showToast('Berhasil keluar — data lokal perangkat dibersihkan');
  }

  async function initSupabaseAuth() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      state.auth.ready = true;
      state.auth.syncStatus = 'local';
      if (state.activeTab === 'data') renderDataTab();
      return;
    }

    try {
      supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'pkce'
        }
      });

      supabaseClient.auth.onAuthStateChange((event, session) => {
        if (session && session.user) {
          handleSignedInUser(session.user);
        } else if (event === 'SIGNED_OUT') {
          activeAuthUserId = null;
          unsubscribeRealtime();
          state.auth.user = null;
          state.auth.syncStatus = 'local';
          state.auth.ready = true;
          if (state.activeTab === 'data') renderDataTab();
        }
      });

      const { data, error } = await supabaseClient.auth.getSession();
      if (!error && data && data.session && data.session.user) {
        await handleSignedInUser(data.session.user);
      } else {
        state.auth.ready = true;
        state.auth.syncStatus = 'local';
        if (state.activeTab === 'data') renderDataTab();
      }
    } catch (err) {
      console.warn('Supabase init error:', err);
      state.auth.ready = true;
      state.auth.syncStatus = 'local';
      if (state.activeTab === 'data') renderDataTab();
    }
  }

  function formatRp(num) {
    const val = Math.round(Number(num) || 0);
    const sign = val < 0 ? '-' : '';
    return sign + 'Rp ' + Math.abs(val).toLocaleString('id-ID');
  }

  function formatUsd(idrAmount, rate) {
    if (!rate || !isFinite(rate) || rate <= 0) return null;
    const usd = (Number(idrAmount) || 0) / rate;
    const sign = usd < 0 ? '-' : '';
    return sign + '$ ' + Math.abs(usd).toLocaleString('id-ID', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatRpCompact(num) {
    const abs = Math.abs(num);
    const sign = num < 0 ? '-' : '';
    if (abs >= 1000000000000) {
      const v = abs / 1000000000000;
      return sign + 'Rp ' + (Number.isInteger(v) ? v : v.toFixed(1).replace('.', ',')) + ' T';
    }
    if (abs >= 1000000000) {
      const v = abs / 1000000000;
      return sign + 'Rp ' + (Number.isInteger(v) ? v : v.toFixed(1).replace('.', ',')) + ' M';
    }
    if (abs >= 1000000) {
      const v = abs / 1000000;
      return sign + 'Rp ' + (Number.isInteger(v) ? v : v.toFixed(1).replace('.', ',')) + ' jt';
    }
    if (abs >= 1000) return sign + 'Rp ' + Math.round(abs / 1000) + ' rb';
    return sign + 'Rp ' + Math.round(abs);
  }

  function formatPct(ratio) {
    if (!isFinite(ratio)) return '0,0%';
    return (ratio * 100).toFixed(1).replace('.', ',') + '%';
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Safe arithmetic parser supporting Excel-like expressions (e.g. "500000-300000" or "1.800.000+800.000")
  function parseAmountExpression(raw) {
    if (raw == null) return 0;
    let s = String(raw).trim();
    if (!s) return 0;
    s = s.replace(/^=/, '').replace(/rp/gi, '').replace(/\s+/g, '').replace(/\./g, '').replace(/,/g, '.');
    // Only allow digits, +, -, .
    if (!/^[+\-\d.]+$/.test(s)) return NaN;
    const tokens = s.match(/[+-]?\d+(?:\.\d+)?/g);
    if (!tokens) return NaN;
    const total = tokens.reduce((acc, t) => acc + parseFloat(t), 0);
    return isFinite(total) ? Math.round(total) : NaN;
  }

  function getCategoryColor(item, idx = 0) {
    const name = (item.name || '').toLowerCase();
    if (item.type === 'emergency' || isUsdCashName(item.name)) {
      if (isUsdCashName(item.name) || name.includes('dollar') || name.includes('dolar') || name.includes('usd')) return '#06B6D4';
      return '#2563EB';
    }
    if (item.type === 'investment') {
      if (name.includes('saham')) return '#1E3A8A';
      if (name.includes('etf')) return '#2563EB';
      if (name.includes('btc') || name.includes('bitcoin')) return '#3B82F6';
      if (name.includes('emas')) return '#3B82F6';
      if (name.includes('rdpu') || name.includes('reksa')) return '#60A5FA';
      const invPalette = ['#1E3A8A', '#2563EB', '#3B82F6', '#60A5FA', '#1D4ED8'];
      return invPalette[idx % invPalette.length];
    }
    // Expenses: refined fintech slate/gray hierarchy
    if (name.includes('tempat tinggal') || name.includes('kos') || name.includes('sewa')) return '#334155';
    if (name.includes('biaya hidup')) return '#475569';
    if (name.includes('hobby') || name.includes('hobi') || name.includes('lifestyle')) return '#64748B';
    if (name.includes('keluarga')) return '#94A3B8';
    if (name.includes('lain')) return '#CBD5E1';
    const expPalette = ['#334155', '#475569', '#64748B', '#94A3B8', '#CBD5E1'];
    return expPalette[idx % expPalette.length];
  }

  const WEEKDAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

  const DAILY_CATEGORIES = [
    'Makanan', 'Minuman', 'Bensin', 'Transport', 'Belanja',
    'Kecantikan', 'Pendidikan', 'Tagihan', 'Hiburan', 'Kesehatan', 'Lainnya'
  ];

  function getDailyCategoryColor(category) {
    const low = (category || '').toLowerCase();
    if (low.includes('makan') || low.includes('minum') || low.includes('kopi')) return '#2563EB';
    if (low.includes('bensin') || low.includes('transport') || low.includes('ojol')) return '#0EA5E9';
    if (low.includes('belanja') || low.includes('pakaian')) return '#3B82F6';
    if (low.includes('kecantikan') || low.includes('skincare')) return '#60A5FA';
    if (low.includes('pendidikan') || low.includes('buku') || low.includes('kursus')) return '#1E3A8A';
    if (low.includes('tagihan') || low.includes('listrik') || low.includes('internet')) return '#334155';
    if (low.includes('kesehatan') || low.includes('obat')) return '#0284C7';
    if (low.includes('hiburan') || low.includes('nonton')) return '#475569';
    return '#64748B';
  }

  function formatDailyDateParts(isoDate) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''));
    if (!match) return { day: '--', monthYear: '', weekday: '' };
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const dt = new Date(y, m - 1, d);
    return {
      day: String(d).padStart(2, '0'),
      monthYear: `${String(m).padStart(2, '0')}.${y}`,
      weekday: WEEKDAY_NAMES[dt.getDay()] || ''
    };
  }

  function getDefaultDailyDate(month) {
    const now = new Date();
    const ty = now.getFullYear();
    const tm = now.getMonth() + 1;
    const td = now.getDate();
    const y = Number(month && month.year) || ty;
    const m = Number(month && month.month) || tm;
    const maxDay = new Date(y, m, 0).getDate();
    const d = Math.min(td, maxDay);
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function findCurrentCalendarMonth() {
    if (!state.months.length) return null;
    const now = new Date();
    const curY = now.getFullYear();
    const curM = now.getMonth() + 1;

    const exact = state.months.find((m) => {
      const r = resolveMonthYear(m);
      return r.year === curY && r.month === curM;
    });
    if (exact) return exact;

    const curKey = curY * 12 + curM;
    let best = state.months[state.months.length - 1];
    let bestDiff = Infinity;
    state.months.forEach((m) => {
      const r = resolveMonthYear(m);
      const diff = Math.abs((r.year * 12 + r.month) - curKey);
      if (diff <= bestDiff) {
        bestDiff = diff;
        best = m;
      }
    });
    return best;
  }

  function isInvestmentType(type) {
    return type === 'investment' || type === 'emergency';
  }

  function isPortfolioInvestmentAsset(inst) {
    if (!inst) return false;
    if (inst.isCash || inst.type === 'cash') return false;
    if (inst.isUsdCash || isUsdCashName(inst.name)) return false;
    if (inst.type === 'emergency' || /^dana\s+darurat/i.test(String(inst.name || '').trim())) return false;
    return inst.type === 'investment';
  }

  function computeMonthMetrics(month) {
    const totalIncome = month.income.reduce((s, it) => s + (Number(it.amount) || 0), 0);
    const totalAllocation = month.allocations.reduce((s, it) => s + (Number(it.amount) || 0), 0);
    const totalInvested = month.allocations
      .filter((it) => isInvestmentType(it.type))
      .reduce((s, it) => s + (Number(it.amount) || 0), 0);
    const dailyList = Array.isArray(month.dailyExpenses) ? month.dailyExpenses : [];
    const totalDailyExpenses = dailyList.reduce((s, it) => s + (Number(it.amount) || 0), 0);
    const allocExpenses = totalAllocation - totalInvested;
    const totalExpenses = allocExpenses + totalDailyExpenses;
    const netCash = totalIncome - totalAllocation - totalDailyExpenses;
    const activeAllocCount = month.allocations.filter((it) => (Number(it.amount) || 0) > 0).length;
    const investRate = totalIncome > 0 ? totalInvested / totalIncome : 0;
    const expenseRate = totalIncome > 0 ? totalExpenses / totalIncome : 0;
    const netCashRate = totalIncome > 0 ? netCash / totalIncome : 0;
    return {
      totalIncome,
      totalAllocation,
      totalInvested,
      allocExpenses,
      totalDailyExpenses,
      dailyCount: dailyList.length,
      totalExpenses,
      netCash,
      activeAllocCount,
      investRate,
      expenseRate,
      netCashRate
    };
  }

  function getAssetTotalAllocation(assetName) {
    const target = normalizeLegacyLabel(assetName).toLowerCase();
    let total = 0;
    const initAssetsList = Array.isArray(state.initialAssets && state.initialAssets.assets)
      ? state.initialAssets.assets
      : [];
    initAssetsList.forEach((item) => {
      if (!item) return;
      if (!isInvestmentType(item.type) && !isUsdCashName(item.name)) return;
      if (normalizeLegacyLabel(item.name).toLowerCase() === target) {
        total += Number(item.amount) || 0;
      }
    });
    (Array.isArray(state.months) ? state.months : []).forEach((m) => {
      (Array.isArray(m.allocations) ? m.allocations : []).forEach((item) => {
        if (!item) return;
        if (!isInvestmentType(item.type) && !isUsdCashName(item.name)) return;
        if (normalizeLegacyLabel(item.name).toLowerCase() === target) {
          total += Number(item.amount) || 0;
        }
      });
    });
    return Math.round(total);
  }

  function computePortfolioSummary() {
    const byInstrument = new Map();
    const monthlySeries = [];

    const initAssetsList = Array.isArray(state.initialAssets && state.initialAssets.assets)
      ? state.initialAssets.assets
      : [];
    const initialCash = Number(state.initialAssets && state.initialAssets.cash) || 0;
    let initialInvestedTotal = 0;

    initAssetsList.forEach((item) => {
      if (!item) return;
      const amt = Number(item.amount) || 0;
      if (!isInvestmentType(item.type) && !isUsdCashName(item.name)) return;
      initialInvestedTotal += amt;
      const key = normalizeLegacyLabel(item.name);
      const prev = byInstrument.get(key) || {
        name: key,
        type: item.type,
        amount: 0,
        color: getCategoryColor({ ...item, name: key }),
        isUsdCash: isUsdCashName(key)
      };
      prev.amount += amt;
      byInstrument.set(key, prev);
    });

    const initialTotalWealth = initialInvestedTotal + initialCash;
    let cumulative = initialTotalWealth;
    let monthlyAccumulated = 0;
    let totalInvestedAll = 0;
    let totalNetCashAll = 0;
    let totalIncomeAll = 0;
    let totalExpenseAll = 0;

    state.months.forEach((m) => {
      const met = computeMonthMetrics(m);
      const monthlySaved = met.totalInvested + met.netCash;
      totalInvestedAll += met.totalInvested;
      totalNetCashAll += met.netCash;
      monthlyAccumulated += monthlySaved;
      cumulative += monthlySaved;
      totalIncomeAll += met.totalIncome;
      totalExpenseAll += met.totalExpenses;
      const rmy = resolveMonthYear(m);
      const shortMon = MONTH_SHORT_NAMES[rmy.month - 1] || m.label.split(' ')[0].slice(0, 3);
      monthlySeries.push({
        id: m.id,
        label: m.label,
        month: rmy.month,
        year: rmy.year,
        shortLabel: `${shortMon} ${rmy.year}`,
        deposit: monthlySaved,
        investedOnly: met.totalInvested,
        netCash: met.netCash,
        cumulative,
        income: met.totalIncome,
        expenses: met.totalExpenses,
        investRate: met.investRate,
        saveRate: met.totalIncome > 0 ? monthlySaved / met.totalIncome : 0
      });

      m.allocations.forEach((item) => {
        if (!isInvestmentType(item.type) && !isUsdCashName(item.name)) return;
        const key = normalizeLegacyLabel(item.name);
        const prev = byInstrument.get(key) || {
          name: key,
          type: item.type,
          amount: 0,
          color: getCategoryColor({ ...item, name: key }),
          isUsdCash: isUsdCashName(key)
        };
        prev.amount += Number(item.amount) || 0;
        byInstrument.set(key, prev);
      });
    });

    let totalCashWithInitial = totalNetCashAll + initialCash;

    // Sync BTC realtime valuation (Saldo Tersedia + Equity Live) & Sisa Kas transfer
    const btcEntry = byInstrument.get('BTC');
    if (btcEntry && window.AssetJournalStore) {
      const btcData = window.AssetJournalStore.computeAssetPortfolio('BTC', state.fx.rate, {
        allocatedIdr: btcEntry.amount
      });
      if (btcData.transactions.length > 0) {
        const btcAllocated = btcEntry.amount;
        const btcDisplayValue = btcData.totalCombinedValueIdr;
        const btcDelta = btcDisplayValue - btcAllocated;
        const btcAllocBase = (btcData.totalModalIdr || 0) + (btcData.availableBalanceIdr || 0);
        const btcAllocPlPct = btcAllocBase > 0 ? (btcData.unrealizedPlIdr || 0) / btcAllocBase : 0;
        btcEntry.amount = btcDisplayValue;
        btcEntry.btcLiveMeta = {
          hasActivePosition: btcData.holdings.length > 0,
          unrealizedPlPct: btcAllocPlPct,
          unrealizedPlIdr: btcData.unrealizedPlIdr,
          livePriceUsed: btcData.livePriceUsed
        };
        if (btcData.withdrawnToCashIdr > 0) {
          totalCashWithInitial += btcData.withdrawnToCashIdr;
        }
        cumulative += (btcDelta + btcData.withdrawnToCashIdr);
      }
    }

    // Sync Saham ID realtime valuation (Saldo Tersedia RDN + Nilai Pasar Saham Aktif) & Sisa Kas transfer
    const sahamEntry = byInstrument.get('Saham ID');
    if (sahamEntry && window.AssetJournalStore) {
      const sahamData = window.AssetJournalStore.computeAssetPortfolio('Saham ID', state.fx.rate, {
        allocatedIdr: sahamEntry.amount
      });
      if (sahamData.transactions.length > 0) {
        const sahamAllocated = sahamEntry.amount;
        const sahamDisplayValue = sahamData.totalCombinedValueIdr;
        const sahamDelta = sahamDisplayValue - sahamAllocated;
        const sahamAllocBase = (sahamData.totalModalIdr || 0) + (sahamData.availableBalanceIdr || 0);
        const sahamAllocPlPct = sahamAllocBase > 0 ? (sahamData.unrealizedPlIdr || 0) / sahamAllocBase : 0;
        sahamEntry.amount = sahamDisplayValue;
        sahamEntry.btcLiveMeta = {
          hasActivePosition: sahamData.holdings.length > 0,
          unrealizedPlPct: sahamAllocPlPct,
          unrealizedPlIdr: sahamData.unrealizedPlIdr,
          livePriceUsed: sahamData.livePriceUsed
        };
        if (sahamData.withdrawnToCashIdr > 0) {
          totalCashWithInitial += sahamData.withdrawnToCashIdr;
        }
        cumulative += (sahamDelta + sahamData.withdrawnToCashIdr);
      }
    }

    // Sync US ETF & US Stock realtime valuation (Saldo Tersedia + Nilai Pasar Realtime Rp) & Sisa Kas transfer
    ['US ETF', 'US Stock'].forEach((usAssetName) => {
      const usEntry = byInstrument.get(usAssetName);
      if (!usEntry || !window.AssetJournalStore) return;
      const usData = window.AssetJournalStore.computeAssetPortfolio(usAssetName, state.fx.rate, {
        allocatedIdr: usEntry.amount
      });
      if (usData.transactions.length > 0) {
        const usAllocated = usEntry.amount;
        const usDisplayValue = usData.totalCombinedValueIdr;
        const usDelta = usDisplayValue - usAllocated;
        const usAllocBase = (usData.totalModalIdr || 0) + (usData.availableBalanceIdr || 0);
        const usAllocPlPct = usAllocBase > 0 ? (usData.unrealizedPlIdr || 0) / usAllocBase : 0;
        usEntry.amount = usDisplayValue;
        usEntry.btcLiveMeta = {
          hasActivePosition: usData.holdings.length > 0,
          unrealizedPlPct: usAllocPlPct,
          unrealizedPlIdr: usData.unrealizedPlIdr,
          livePriceUsed: usData.livePriceUsed
        };
        if (usData.withdrawnToCashIdr > 0) {
          totalCashWithInitial += usData.withdrawnToCashIdr;
        }
        cumulative += (usDelta + usData.withdrawnToCashIdr);
      }
    });

    // Sync RDPU CAGR valuation (Saldo Tersedia + Total Nilai Estimasi RDPU Aktif) & Sisa Kas transfer
    const rdpuEntry = byInstrument.get('RDPU');
    if (rdpuEntry && window.AssetJournalStore) {
      const rdpuData = window.AssetJournalStore.computeAssetPortfolio('RDPU', state.fx.rate, {
        allocatedIdr: rdpuEntry.amount
      });
      if (rdpuData.transactions.length > 0) {
        const rdpuAllocated = rdpuEntry.amount;
        const rdpuDisplayValue = rdpuData.totalCombinedValueIdr;
        const rdpuDelta = rdpuDisplayValue - rdpuAllocated;
        const rdpuAllocBase = (rdpuData.totalModalIdr || 0) + (rdpuData.availableBalanceIdr || 0);
        const rdpuAllocPlPct = rdpuAllocBase > 0 ? (rdpuData.unrealizedPlIdr || 0) / rdpuAllocBase : 0;
        rdpuEntry.amount = rdpuDisplayValue;
        rdpuEntry.btcLiveMeta = {
          hasActivePosition: rdpuData.holdings.length > 0,
          unrealizedPlPct: rdpuAllocPlPct,
          unrealizedPlIdr: rdpuData.unrealizedPlIdr,
          livePriceUsed: false
        };
        if (rdpuData.withdrawnToCashIdr > 0) {
          totalCashWithInitial += rdpuData.withdrawnToCashIdr;
        }
        cumulative += (rdpuDelta + rdpuData.withdrawnToCashIdr);
      }
    }

    // Sync Bonds valuation (Saldo Tersedia + Total Nilai Pasar Bonds Aktif) & Sisa Kas transfer
    const bondsEntry = byInstrument.get('Bonds');
    if (bondsEntry && window.AssetJournalStore) {
      const bondsData = window.AssetJournalStore.computeAssetPortfolio('Bonds', state.fx.rate, {
        allocatedIdr: bondsEntry.amount
      });
      if (bondsData.transactions.length > 0) {
        const bondsAllocated = bondsEntry.amount;
        const bondsDisplayValue = bondsData.totalCombinedValueIdr;
        const bondsDelta = bondsDisplayValue - bondsAllocated;
        const bondsAllocBase = (bondsData.totalModalIdr || 0) + (bondsData.availableBalanceIdr || 0);
        const bondsAllocPlPct = bondsAllocBase > 0 ? (bondsData.unrealizedPlIdr || 0) / bondsAllocBase : 0;
        bondsEntry.amount = bondsDisplayValue;
        bondsEntry.btcLiveMeta = {
          hasActivePosition: bondsData.holdings.length > 0,
          unrealizedPlPct: bondsAllocPlPct,
          unrealizedPlIdr: bondsData.unrealizedPlIdr,
          livePriceUsed: false
        };
        if (bondsData.withdrawnToCashIdr > 0) {
          totalCashWithInitial += bondsData.withdrawnToCashIdr;
        }
        cumulative += (bondsDelta + bondsData.withdrawnToCashIdr);
      }
    }

    const instruments = Array.from(byInstrument.values())
      .filter((inst) => inst.amount > 0 || (inst.btcLiveMeta && inst.btcLiveMeta.hasActivePosition));

    if (state.months.length > 0 || initialCash !== 0) {
      instruments.push({
        name: 'Sisa Kas',
        type: 'cash',
        amount: totalCashWithInitial,
        color: totalCashWithInitial < 0 ? '#EF4444' : '#10B981',
        isCash: true,
        isDeficit: totalCashWithInitial < 0
      });
    }

    // Group investment assets + USD Cash at top (A-Z), Dana Darurat & other items next (A-Z), and Sisa Kas last
    instruments.sort((a, b) => {
      const getGroup = (inst) => {
        if (inst && (inst.isCash || inst.type === 'cash')) return 2;
        if (inst && (isPortfolioInvestmentAsset(inst) || inst.isUsdCash || isUsdCashName(inst.name))) return 0;
        return 1;
      };
      const groupA = getGroup(a);
      const groupB = getGroup(b);
      if (groupA !== groupB) return groupA - groupB;
      return String(a.name || '').localeCompare(String(b.name || ''), 'id', { sensitivity: 'base' });
    });

    const avgInvestRate = totalIncomeAll > 0 ? totalInvestedAll / totalIncomeAll : 0;
    const avgSaveRate = totalIncomeAll > 0 ? monthlyAccumulated / totalIncomeAll : 0;
    return {
      totalPortfolio: cumulative,
      initialTotalWealth,
      initialInvestedTotal,
      initialCash,
      monthlyAccumulated,
      totalInvestedAll,
      totalNetCashAll,
      totalCashWithInitial,
      instruments,
      monthlySeries,
      totalIncomeAll,
      totalExpenseAll,
      avgInvestRate,
      avgSaveRate
    };
  }

  // ==========================================================================
  // Toast Helper
  // ==========================================================================

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // ==========================================================================
  // SVG Charts
  // ==========================================================================

  // Measure the real available width inside the chart card so SVG viewBox maps
  // 1:1 to CSS pixels (keeps typography, bars & nodes crisp and proportional).
  function getChartWidth(viewId) {
    const view = document.getElementById(viewId);
    let base = view && view.clientWidth ? view.clientWidth : 0;
    if (!base) {
      const activeView = document.querySelector('.view-section.active');
      if (activeView && activeView.clientWidth) {
        base = activeView.clientWidth;
      }
    }
    if (!base) {
      const mainEl = document.querySelector('.main-container');
      if (mainEl && mainEl.clientWidth) {
        const cs = window.getComputedStyle(mainEl);
        const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
        base = mainEl.clientWidth - padX;
      } else {
        base = Math.min(1272, (window.innerWidth || 680) - 28);
      }
    }
    // Subtract .chart-card horizontal padding (18px * 2) + 2px border
    return Math.round(Math.max(272, Math.min(1236, base - 38)));
  }

  // Normalized axis label: Title-Case short ("Des 2026") or full ("Desember 2026")
  function chartAxisLabel(s, full) {
    const mIdx = (Number(s.month) || 0) - 1;
    const yr = s.year || (String(s.label || '').trim().split(/\s+/)[1] || '');
    if (mIdx >= 0 && mIdx < 12) {
      if (full) {
        const rawFull = MONTH_NAMES[mIdx];
        const titleMon = rawFull.charAt(0) + rawFull.slice(1).toLowerCase();
        return `${titleMon} ${yr}`.trim();
      }
      return `${MONTH_SHORT_NAMES[mIdx]} ${yr}`.trim();
    }
    const parts = String(s.label || '').trim().split(/\s+/);
    const raw = parts[0] || '';
    const mon = full
      ? (raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase())
      : (raw.charAt(0).toUpperCase() + raw.slice(1, 3).toLowerCase());
    return `${mon} ${parts[1] || ''}`.trim();
  }

  // Adaptive multi-month interval (1, 2, 3, 4, 6, 12, 24 months) so labels and
  // markers never collide even when the user records 9, 12, 24+ months.
  function computeLabelPlan(n, slotPx, isWide, allowFullName) {
    const minGap = isWide ? 126 : 64;
    let step = 1;
    if (n > 1 && slotPx < minGap) {
      const rawStep = Math.max(2, Math.ceil(minGap / Math.max(1, slotPx)));
      const niceSteps = [2, 3, 4, 6, 12, 24, 36];
      step = niceSteps.find((v) => v >= rawStep) || rawStep;
    }
    const lastRegular = n > 0 ? Math.floor((n - 1) / step) * step : 0;
    const includeLast = (n - 1 > lastRegular) && ((n - 1 - lastRegular) * slotPx >= minGap * 0.85);
    const useFull = Boolean(allowFullName && isWide && n <= 4 && slotPx >= 170);

    return {
      step,
      isShown: (i) => (i % step === 0) || (includeLast && i === n - 1),
      text: (s) => chartAxisLabel(s, useFull)
    };
  }

  function getChartStepForView(viewId, n) {
    if (n <= 1) return 1;
    const W = getChartWidth(viewId);
    const isWide = W >= 680;
    const padL = isWide ? 58 : 50;
    const padR = 24;
    const plotW = Math.max(120, W - padL - padR);
    return computeLabelPlan(n, plotW / n, isWide, false).step;
  }

  function niceScale(maxVal, tickCount) {
    const safeMax = Math.max(1000000, maxVal);
    const rawStep = safeMax / tickCount;
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const norm = rawStep / mag;
    const niceSteps = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    const niceNorm = niceSteps.find((v) => v >= norm) || 10;
    const step = niceNorm * mag;
    const ticks = [];
    for (let i = 0; i <= tickCount; i++) ticks.push(step * i);
    return { step, yMax: step * tickCount, ticks };
  }

  // Fritsch-Carlson monotone cubic spline (smooth fintech curve, zero overshoot)
  function buildMonotonePath(pts, yKey = 'yCum') {
    const n = pts.length;
    if (!n) return '';
    if (n === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0][yKey].toFixed(1)}`;
    if (n === 2) {
      return `M ${pts[0].x.toFixed(1)} ${pts[0][yKey].toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1][yKey].toFixed(1)}`;
    }
    const dx = [];
    const dy = [];
    const m = [];
    for (let i = 0; i < n - 1; i++) {
      dx[i] = Math.max(1e-6, pts[i + 1].x - pts[i].x);
      dy[i] = pts[i + 1][yKey] - pts[i][yKey];
      m[i] = dy[i] / dx[i];
    }
    const tangents = new Array(n);
    tangents[0] = m[0];
    tangents[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (m[i - 1] * m[i] <= 0) {
        tangents[i] = 0;
      } else {
        tangents[i] = (m[i - 1] + m[i]) / 2;
      }
    }
    for (let i = 0; i < n - 1; i++) {
      if (Math.abs(m[i]) < 1e-6) {
        tangents[i] = 0;
        tangents[i + 1] = 0;
      } else {
        const a = tangents[i] / m[i];
        const b = tangents[i + 1] / m[i];
        const h = Math.hypot(a, b);
        if (h > 3) {
          const t = 3 / h;
          tangents[i] = t * a * m[i];
          tangents[i + 1] = t * b * m[i];
        }
      }
    }
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0][yKey].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const seg = dx[i] / 3;
      const cp1x = p0.x + seg;
      const cp1y = p0[yKey] + tangents[i] * seg;
      const cp2x = p1.x - seg;
      const cp2y = p1[yKey] - tangents[i + 1] * seg;
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1[yKey].toFixed(1)}`;
    }
    return d;
  }

  function renderGrowthChartSVG(series, selectedIdx) {
    if (!series.length) {
      return '<div class="empty-state">Belum ada data bulan.</div>';
    }

    const n = series.length;
    const W = getChartWidth('view-overview');
    const isWide = W >= 680;
    const H = isWide ? 216 : 198;
    const padL = isWide ? 60 : 52;
    const padR = 24;
    const padT = 14;
    const padB = 30;
    const plotW = Math.max(120, W - padL - padR);
    const plotH = H - padT - padB;

    const maxVal = Math.max(1000000, ...series.map((d) => Math.max(d.cumulative, d.deposit)));
    const { yMax, ticks } = niceScale(maxVal * 1.06, 4);

    const slot = plotW / n;
    const getX = (i) => padL + slot * i + slot / 2;
    const getY = (val) => padT + plotH - (Math.max(0, val) / yMax) * plotH;
    const baseY = padT + plotH;

    const points = series.map((d, i) => ({
      ...d,
      i,
      x: getX(i),
      yCum: getY(d.cumulative),
      yDep: getY(d.deposit),
      barH: d.deposit > 0 ? Math.max(4.5, baseY - getY(d.deposit)) : 2.5
    }));

    const linePath = buildMonotonePath(points, 'yCum');
    const areaPath = points.length > 1
      ? `${linePath} L ${points[n - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${points[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
      : '';

    const barW = Math.max(3.5, Math.min(isWide ? 16 : 13, slot * 0.34));
    const barR = Math.min(4, barW / 2.3);
    const plan = computeLabelPlan(n, slot, isWide, true);
    const sel = points[selectedIdx] || null;

    return `
      <svg class="chart-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"
        data-scrub-vbw="${W}" data-scrub-left="${padL}" data-scrub-width="${plotW}" data-scrub-count="${n}" data-scrub-mode="slot"
        role="img" aria-label="Grafik Perkembangan Total Dana Investasi dan Tabungan">
        <defs>
          <linearGradient id="areaEmeraldGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10B981" stop-opacity="0.20"/>
            <stop offset="68%" stop-color="#10B981" stop-opacity="0.05"/>
            <stop offset="100%" stop-color="#10B981" stop-opacity="0"/>
          </linearGradient>
          <linearGradient id="barEmeraldSoft" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#6EE7B7" stop-opacity="0.88"/>
            <stop offset="100%" stop-color="#A7F3D0" stop-opacity="0.58"/>
          </linearGradient>
          <linearGradient id="barEmeraldActive" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10B981" stop-opacity="0.98"/>
            <stop offset="100%" stop-color="#34D399" stop-opacity="0.82"/>
          </linearGradient>
        </defs>

        <!-- Minimalist Gridlines & Y Labels -->
        ${ticks.map((t) => {
          const y = getY(t);
          return `
            <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"
              stroke="${t === 0 ? '#E2E8F0' : '#F1F5F9'}" stroke-width="1"/>
            <text x="${padL - 10}" y="${(y + 3.5).toFixed(1)}" text-anchor="end"
              fill="#94A3B8" font-size="10.5" font-weight="500">${escapeHtml(state.hideBalance ? '••••' : formatRpCompact(t))}</text>
          `;
        }).join('')}

        <!-- Active Column Guide -->
        ${sel ? `
          <rect x="${(sel.x - Math.min(slot * 0.46, 22)).toFixed(1)}" y="${padT}"
            width="${(Math.min(slot * 0.46, 22) * 2).toFixed(1)}" height="${plotH.toFixed(1)}"
            rx="6" fill="#ECFDF5" fill-opacity="0.72"/>
          <line x1="${sel.x.toFixed(1)}" y1="${padT}" x2="${sel.x.toFixed(1)}" y2="${baseY.toFixed(1)}"
            stroke="#6EE7B7" stroke-width="1" stroke-dasharray="3 3"/>
        ` : ''}

        <!-- Smooth Emerald Gradient Area Fill -->
        ${areaPath ? `<path d="${areaPath}" fill="url(#areaEmeraldGrad)"/>` : ''}

        <!-- Mini Monthly Deposit Bars Aligned at Rp 0 Baseline -->
        ${points.map((p) => {
          const isSel = p.i === selectedIdx;
          return `
            <rect x="${(p.x - barW / 2).toFixed(1)}" y="${(baseY - p.barH).toFixed(1)}"
              width="${barW.toFixed(1)}" height="${p.barH.toFixed(1)}" rx="${barR.toFixed(1)}"
              fill="${isSel ? 'url(#barEmeraldActive)' : 'url(#barEmeraldSoft)'}"/>
          `;
        }).join('')}

        <!-- Smooth Cumulative Emerald Curve -->
        ${points.length > 1
          ? `<path d="${linePath}" fill="none" stroke="#10B981" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`
          : ''}

        <!-- Data Nodes (aligned to adaptive interval + selected point) -->
        ${points.map((p) => {
          const isSel = p.i === selectedIdx;
          const showNode = isSel || plan.isShown(p.i);
          if (!showNode) return '';
          return `
            ${isSel ? `<circle cx="${p.x.toFixed(1)}" cy="${p.yCum.toFixed(1)}" r="8.5" fill="#10B981" fill-opacity="0.18"/>` : ''}
            <circle cx="${p.x.toFixed(1)}" cy="${p.yCum.toFixed(1)}" r="${isSel ? 4.6 : 3.3}"
              fill="${isSel ? '#10B981' : '#FFFFFF'}" stroke="${isSel ? '#FFFFFF' : '#10B981'}" stroke-width="2"/>
          `;
        }).join('')}

        <!-- Adaptive X-Axis Ticks & Labels -->
        ${points.map((p) => {
          if (!plan.isShown(p.i)) return '';
          const isSel = p.i === selectedIdx;
          return `
            <line x1="${p.x.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${(baseY + 4).toFixed(1)}"
              stroke="${isSel ? '#10B981' : '#CBD5E1'}" stroke-width="1"/>
            <text x="${p.x.toFixed(1)}" y="${H - 8}" text-anchor="middle"
              fill="${isSel ? '#047857' : '#64748B'}" font-size="11" font-weight="${isSel ? '700' : '500'}">${escapeHtml(plan.text(p))}</text>
          `;
        }).join('')}

        <!-- Interactive Full-Height Hit Columns -->
        ${points.map((p) => `
          <rect class="chart-hit chart-hit-emerald" data-chart-idx="${p.i}" x="${(p.x - slot / 2).toFixed(1)}" y="${padT}"
            width="${slot.toFixed(1)}" height="${(H - padT).toFixed(1)}" fill="transparent" style="cursor:pointer">
            <title>${escapeHtml(chartAxisLabel(p, true))} — Akumulasi ${escapeHtml(maskOverviewMoney(formatRp(p.cumulative)))} | Setoran ${escapeHtml(maskOverviewMoney(formatRp(p.deposit)))}</title>
          </rect>
        `).join('')}
      </svg>
    `;
  }

  // ==========================================================================
  // Compounding (CAGR) Projection Calculator & Dual-Curve SVG Chart
  // ==========================================================================

  function getDefaultSimParams(summary) {
    const initial = Math.max(0, Math.round(summary.totalPortfolio || 0));
    const series = summary.monthlySeries || [];
    let monthly = 0;
    if (series.length) {
      const last = series[series.length - 1];
      if (last && last.deposit > 0) {
        monthly = Math.round(last.deposit);
      } else if (summary.monthlyAccumulated / series.length > 0) {
        monthly = Math.round(summary.monthlyAccumulated / series.length);
      } else if (summary.totalInvestedAll / series.length > 0) {
        monthly = Math.round(summary.totalInvestedAll / series.length);
      }
    }
    return { initial, monthly, years: 10, cagr: 10 };
  }

  function getEffectiveSimParams(summary) {
    const defaults = getDefaultSimParams(summary);
    const years = Math.min(30, Math.max(1, Math.round(Number(state.sim.years) || 10)));
    const cagrRaw = Number(state.sim.cagr);
    const cagr = isFinite(cagrRaw) ? Math.min(30, Math.max(1, cagrRaw)) : 10;
    const initial = state.sim.customInitial !== null
      ? Math.max(0, Math.round(state.sim.customInitial))
      : defaults.initial;
    const monthly = state.sim.customMonthly !== null
      ? Math.max(0, Math.round(state.sim.customMonthly))
      : defaults.monthly;
    const isCustomized = years !== 10
      || Math.abs(cagr - 10) > 1e-6
      || state.sim.customInitial !== null
      || state.sim.customMonthly !== null;
    return { initial, monthly, years, cagr, defaults, isCustomized };
  }

  function computeCompoundingProjection({ initial, monthly, years, cagr }) {
    const rAnnual = Math.max(0, Number(cagr) || 0) / 100;
    const rMonthly = Math.pow(1 + rAnnual, 1 / 12) - 1;
    const points = [{
      year: 0,
      principal: Math.round(initial),
      asset: Math.round(initial),
      profit: 0
    }];

    let bal = initial;
    const totalMonths = years * 12;
    for (let m = 1; m <= totalMonths; m++) {
      bal = bal * (1 + rMonthly) + monthly;
      if (m % 12 === 0) {
        const yr = m / 12;
        const principal = Math.round(initial + monthly * m);
        const asset = Math.max(principal, Math.round(bal));
        points.push({
          year: yr,
          principal,
          asset,
          profit: asset - principal
        });
      }
    }

    const last = points[points.length - 1];
    const totalPrincipal = last.principal;
    const totalAsset = last.asset;
    const totalProfit = last.profit;
    const profitRatio = totalPrincipal > 0 ? totalProfit / totalPrincipal : 0;
    const multiple = totalPrincipal > 0 ? totalAsset / totalPrincipal : 1;

    return { points, totalPrincipal, totalAsset, totalProfit, profitRatio, multiple };
  }

  function renderCompoundingChartSVG(proj, selectedYear) {
    const pts = proj.points || [];
    if (!pts.length) return '';

    const years = pts.length - 1;
    const W = getChartWidth('view-overview');
    const isWide = W >= 680;
    const H = isWide ? 222 : 204;
    const padL = isWide ? 66 : 56;
    const padR = 24;
    const padT = 16;
    const padB = 30;
    const plotW = Math.max(120, W - padL - padR);
    const plotH = H - padT - padB;
    const baseY = padT + plotH;

    const maxVal = Math.max(1000000, proj.totalAsset, proj.totalPrincipal);
    const { yMax, ticks } = niceScale(maxVal * 1.06, 4);

    const sideInset = Math.min(18, plotW * 0.04);
    const innerW = Math.max(80, plotW - sideInset * 2);
    const getX = (yr) => years <= 0 ? padL + plotW / 2 : padL + sideInset + (yr / years) * innerW;
    const getY = (val) => padT + plotH - (Math.max(0, val) / yMax) * plotH;

    const coords = pts.map((p) => ({
      ...p,
      x: getX(p.year),
      yPrincipal: getY(p.principal),
      yAsset: getY(p.asset)
    }));

    const assetPath = buildMonotonePath(coords, 'yAsset');
    const principalPath = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yPrincipal.toFixed(1)}`).join(' ');
    const assetAreaPath = coords.length > 1
      ? `${assetPath} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
      : '';
    const profitGapPath = coords.length > 1
      ? `${assetPath} L ${coords[coords.length - 1].x.toFixed(1)} ${coords[coords.length - 1].yPrincipal.toFixed(1)} L ${coords[0].x.toFixed(1)} ${coords[0].yPrincipal.toFixed(1)} Z`
      : '';

    const minLabelGap = isWide ? 68 : 50;
    const pxPerYear = years > 0 ? innerW / years : innerW;
    const candidateSteps = [1, 2, 3, 5, 10];
    const yearStep = candidateSteps.find((st) => st * pxPerYear >= minLabelGap) || 10;
    const isYearShown = (yr) => {
      if (yr === 0 || yr === years) return true;
      if (yr % yearStep !== 0) return false;
      return (years - yr) * pxPerYear >= minLabelGap * 0.7;
    };

    const activeIdx = (selectedYear != null && selectedYear >= 0 && selectedYear <= years) ? selectedYear : years;
    const sel = coords[activeIdx] || coords[coords.length - 1];
    const hitW = years > 0 ? innerW / years : plotW;

    return `
      <svg class="chart-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"
        data-scrub-vbw="${W}" data-scrub-left="${(padL + sideInset).toFixed(2)}" data-scrub-width="${innerW.toFixed(2)}" data-scrub-count="${pts.length}" data-scrub-mode="edge"
        role="img" aria-label="Grafik Simulasi Pertumbuhan Aset Compounding">
        <defs>
          <linearGradient id="simEmeraldGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10B981" stop-opacity="0.20"/>
            <stop offset="72%" stop-color="#10B981" stop-opacity="0.04"/>
            <stop offset="100%" stop-color="#10B981" stop-opacity="0"/>
          </linearGradient>
        </defs>

        <!-- Gridlines & Y Labels -->
        ${ticks.map((t) => {
          const y = getY(t);
          return `
            <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"
              stroke="${t === 0 ? '#E2E8F0' : '#F1F5F9'}" stroke-width="1"/>
            <text x="${padL - 10}" y="${(y + 3.5).toFixed(1)}" text-anchor="end"
              fill="#94A3B8" font-size="10.5" font-weight="500">${escapeHtml(formatRpCompact(t))}</text>
          `;
        }).join('')}

        <!-- Selected Year Guide -->
        ${sel ? `
          <line x1="${sel.x.toFixed(1)}" y1="${padT}" x2="${sel.x.toFixed(1)}" y2="${baseY.toFixed(1)}"
            stroke="#A7F3D0" stroke-width="1.2" stroke-dasharray="3 3"/>
        ` : ''}

        <!-- Soft Emerald Area Fill & Compounding Wedge -->
        ${assetAreaPath ? `<path d="${assetAreaPath}" fill="url(#simEmeraldGrad)"/>` : ''}
        ${profitGapPath ? `<path d="${profitGapPath}" fill="#10B981" fill-opacity="0.06"/>` : ''}

        <!-- Curve 1: Total Modal Disetor (Linear Soft Blue Dashed) -->
        ${coords.length > 1
          ? `<path d="${principalPath}" fill="none" stroke="#60A5FA" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/>`
          : ''}

        <!-- Curve 2: Estimasi Nilai Aset / Compounding (Exponential Emerald) -->
        ${coords.length > 1
          ? `<path d="${assetPath}" fill="none" stroke="#10B981" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`
          : ''}

        <!-- Sampled Nodes on Both Curves -->
        ${coords.map((c) => {
          const isSel = c.year === activeIdx;
          if (!isSel && !isYearShown(c.year)) return '';
          return `
            <circle cx="${c.x.toFixed(1)}" cy="${c.yPrincipal.toFixed(1)}" r="${isSel ? 3.8 : 2.6}"
              fill="${isSel ? '#3B82F6' : '#FFFFFF'}" stroke="${isSel ? '#FFFFFF' : '#60A5FA'}" stroke-width="1.8"/>
            ${isSel ? `<circle cx="${c.x.toFixed(1)}" cy="${c.yAsset.toFixed(1)}" r="8.5" fill="#10B981" fill-opacity="0.18"/>` : ''}
            <circle cx="${c.x.toFixed(1)}" cy="${c.yAsset.toFixed(1)}" r="${isSel ? 4.6 : 3.2}"
              fill="${isSel ? '#10B981' : '#FFFFFF'}" stroke="${isSel ? '#FFFFFF' : '#10B981'}" stroke-width="2"/>
          `;
        }).join('')}

        <!-- X-Axis Year Labels -->
        ${coords.map((c) => {
          if (!isYearShown(c.year)) return '';
          const isSel = c.year === activeIdx;
          return `
            <line x1="${c.x.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${c.x.toFixed(1)}" y2="${(baseY + 4).toFixed(1)}"
              stroke="${isSel ? '#10B981' : '#CBD5E1'}" stroke-width="1"/>
            <text x="${c.x.toFixed(1)}" y="${H - 8}" text-anchor="middle"
              fill="${isSel ? '#047857' : '#64748B'}" font-size="11" font-weight="${isSel ? '700' : '500'}">Thn ${c.year}</text>
          `;
        }).join('')}

        <!-- Hit Columns for Hover / Tap Inspection -->
        ${coords.map((c) => {
          const hx = Math.max(padL, c.x - hitW / 2);
          const hw = Math.min(W - padR - hx, hitW);
          return `
            <rect class="chart-hit chart-hit-emerald" data-sim-year="${c.year}" x="${hx.toFixed(1)}" y="${padT}"
              width="${Math.max(8, hw).toFixed(1)}" height="${(H - padT).toFixed(1)}" fill="transparent" style="cursor:pointer">
              <title>Tahun ke-${c.year} — Nilai Aset ${escapeHtml(formatRp(c.asset))} | Modal ${escapeHtml(formatRp(c.principal))} | Profit ${escapeHtml('+' + formatRp(c.profit))}</title>
            </rect>
          `;
        }).join('')}
      </svg>
    `;
  }

  function renderDonutSVG(month, metrics) {
    const activeItems = month.allocations
      .map((item, idx) => ({ ...item, color: getCategoryColor(item, idx) }))
      .filter((item) => (Number(item.amount) || 0) > 0);

    const total = metrics.totalAllocation;
    const selId = state.selectedSlices[month.id] || null;
    const selectedItem = activeItems.find((i) => i.id === selId) || null;

    const size = 180;
    const cx = size / 2;
    const cy = size / 2;
    const r = 68;
    const strokeW = 22;
    const circumference = 2 * Math.PI * r;

    let slicesHtml = '';
    if (total <= 0 || activeItems.length === 0) {
      slicesHtml = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#E2E8F0" stroke-width="${strokeW}"/>`;
    } else {
      let accRatio = 0;
      const gapPx = activeItems.length > 1 ? 3 : 0;
      slicesHtml = activeItems.map((item) => {
        const ratio = item.amount / total;
        const segLen = Math.max(2, ratio * circumference - gapPx);
        const offset = -accRatio * circumference;
        accRatio += ratio;
        const isSel = selId === item.id;
        const dimmed = selId && !isSel;
        return `
          <circle
            class="donut-slice"
            data-month-id="${escapeHtml(month.id)}"
            data-slice-id="${escapeHtml(item.id)}"
            cx="${cx}" cy="${cy}" r="${r}"
            fill="none"
            stroke="${item.color}"
            stroke-width="${isSel ? strokeW + 4 : strokeW}"
            stroke-dasharray="${segLen.toFixed(2)} ${(circumference - segLen).toFixed(2)}"
            stroke-dashoffset="${offset.toFixed(2)}"
            opacity="${dimmed ? '0.35' : '1'}"
            transform="rotate(-90 ${cx} ${cy})"
          />
        `;
      }).join('');
    }

    const centerLabel = selectedItem ? selectedItem.name : 'TOTAL ALOKASI';
    const centerVal = selectedItem ? formatRp(selectedItem.amount) : formatRp(total);
    const centerSub = selectedItem
      ? formatPct(metrics.totalIncome > 0 ? selectedItem.amount / metrics.totalIncome : 0)
      : '';

    const centerValSizeClass = centerVal.length >= 14 ? 'is-long' : (centerVal.length >= 12 ? 'is-mid' : '');

    return `
      <div class="donut-stage">
        <svg class="donut-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="Porsi Alokasi Dana ${escapeHtml(month.label)}">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#EEF2F7" stroke-width="${strokeW}"/>
          ${slicesHtml}
        </svg>
        <div class="donut-center">
          <div class="donut-center-label">${escapeHtml(centerLabel)}</div>
          <div class="donut-center-val ${centerValSizeClass} tabular">${escapeHtml(centerVal)}</div>
          ${centerSub ? `<div class="donut-center-sub tabular">${escapeHtml(centerSub)}</div>` : ''}
        </div>
      </div>
    `;
  }

  function renderInitialAssetsDonutSVG(initialAssets) {
    const assets = Array.isArray(initialAssets && initialAssets.assets) ? initialAssets.assets : [];
    const cash = Number(initialAssets && initialAssets.cash) || 0;
    const totalAssets = assets.reduce((s, it) => s + (Number(it.amount) || 0), 0);
    const totalWealth = totalAssets + cash;

    const activeItems = assets
      .map((item, idx) => ({ ...item, amount: Number(item.amount) || 0, color: getCategoryColor(item, idx) }))
      .filter((item) => item.amount > 0);
    if (cash > 0) {
      activeItems.push({
        id: '__initial_cash__',
        name: 'Cash',
        amount: cash,
        color: '#10B981'
      });
    }

    const donutTotal = activeItems.reduce((s, it) => s + it.amount, 0);
    const selId = state.selectedSlices[INITIAL_ASSETS_TAB_ID] || null;
    const selectedItem = activeItems.find((i) => i.id === selId) || null;

    const size = 180;
    const cx = size / 2;
    const cy = size / 2;
    const r = 68;
    const strokeW = 22;
    const circumference = 2 * Math.PI * r;

    let slicesHtml = '';
    if (donutTotal <= 0 || activeItems.length === 0) {
      slicesHtml = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#E2E8F0" stroke-width="${strokeW}"/>`;
    } else {
      let accRatio = 0;
      const gapPx = activeItems.length > 1 ? 3 : 0;
      slicesHtml = activeItems.map((item) => {
        const ratio = item.amount / donutTotal;
        const segLen = Math.max(2, ratio * circumference - gapPx);
        const offset = -accRatio * circumference;
        accRatio += ratio;
        const isSel = selId === item.id;
        const dimmed = selId && !isSel;
        return `
          <circle
            class="donut-slice"
            data-month-id="${INITIAL_ASSETS_TAB_ID}"
            data-slice-id="${escapeHtml(item.id)}"
            cx="${cx}" cy="${cy}" r="${r}"
            fill="none"
            stroke="${item.color}"
            stroke-width="${isSel ? strokeW + 4 : strokeW}"
            stroke-dasharray="${segLen.toFixed(2)} ${(circumference - segLen).toFixed(2)}"
            stroke-dashoffset="${offset.toFixed(2)}"
            opacity="${dimmed ? '0.35' : '1'}"
            transform="rotate(-90 ${cx} ${cy})"
          />
        `;
      }).join('');
    }

    const centerLabel = selectedItem ? selectedItem.name : 'TOTAL ASET AWAL';
    const centerVal = selectedItem ? formatRp(selectedItem.amount) : formatRp(totalWealth);
    const centerSub = selectedItem
      ? formatPct(donutTotal > 0 ? selectedItem.amount / donutTotal : 0)
      : '';
    const centerValSizeClass = centerVal.length >= 14 ? 'is-long' : (centerVal.length >= 12 ? 'is-mid' : '');

    return `
      <div class="donut-stage">
        <svg class="donut-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="Komposisi Aset Awal">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#EEF2F7" stroke-width="${strokeW}"/>
          ${slicesHtml}
        </svg>
        <div class="donut-center">
          <div class="donut-center-label">${escapeHtml(centerLabel)}</div>
          <div class="donut-center-val ${centerValSizeClass} tabular">${escapeHtml(centerVal)}</div>
          ${centerSub ? `<div class="donut-center-sub tabular">${escapeHtml(centerSub)}</div>` : ''}
        </div>
      </div>
    `;
  }

  function renderMonthlyComparisonSVG(series) {
    if (!series.length) return '';
    const n = series.length;
    const W = getChartWidth('view-analytics');
    const isWide = W >= 680;
    const H = isWide ? 210 : 196;
    const padL = isWide ? 58 : 50;
    const padR = 24;
    const padT = 14;
    const padB = 30;
    const plotW = Math.max(120, W - padL - padR);
    const plotH = H - padT - padB;

    const maxVal = Math.max(1000000, ...series.map((s) => Math.max(s.income, s.expenses, s.investedOnly)));
    const { yMax, ticks } = niceScale(maxVal * 1.06, 4);
    const getY = (v) => padT + plotH - (Math.max(0, v) / yMax) * plotH;
    const baseY = padT + plotH;

    const groupW = plotW / n;
    const barGap = Math.max(1, Math.min(3.5, groupW * 0.04));
    const barW = Math.max(2.5, Math.min(isWide ? 15 : 12, (groupW * 0.64 - barGap * 2) / 3));
    const barR = Math.min(3.5, barW / 2.4);
    const plan = computeLabelPlan(n, groupW, isWide, false);

    return `
      <svg class="chart-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Perbandingan Income, Pengeluaran dan Investasi per Bulan">
        ${ticks.map((t) => {
          const y = getY(t);
          return `
            <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"
              stroke="${t === 0 ? '#E2E8F0' : '#F1F5F9'}" stroke-width="1"/>
            <text x="${padL - 10}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#94A3B8" font-size="10.5" font-weight="500">${escapeHtml(formatRpCompact(t))}</text>
          `;
        }).join('')}

        ${series.map((s, i) => {
          const cx = padL + groupW * i + groupW / 2;
          const totalGroupW = barW * 3 + barGap * 2;
          const x0 = cx - totalGroupW / 2;
          const bars = [
            { val: s.income, color: '#CBD5E1' },
            { val: s.expenses, color: '#64748B' },
            { val: s.investedOnly, color: '#2563EB' }
          ];
          return `
            <g>
              <title>${escapeHtml(chartAxisLabel(s, true))} — Income ${escapeHtml(formatRp(s.income))} | Pengeluaran ${escapeHtml(formatRp(s.expenses))} | Investasi ${escapeHtml(formatRp(s.investedOnly))}</title>
              ${bars.map((b, bi) => {
                const bx = x0 + bi * (barW + barGap);
                const by = getY(b.val);
                const bh = Math.max(2, baseY - by);
                return `<rect x="${bx.toFixed(1)}" y="${(baseY - bh).toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="${barR.toFixed(1)}" fill="${b.color}"/>`;
              }).join('')}
            </g>
            ${plan.isShown(i) ? `
              <line x1="${cx.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(baseY + 4).toFixed(1)}" stroke="#CBD5E1" stroke-width="1"/>
              <text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#64748B" font-size="11" font-weight="500">${escapeHtml(plan.text(s))}</text>
            ` : ''}
          `;
        }).join('')}
      </svg>
    `;
  }

  // ==========================================================================
  // Renderers
  // ==========================================================================

  function renderHeaderMeta() {
    const eyebrow = document.getElementById('header-eyebrow');
    if (eyebrow) {
      eyebrow.textContent = `${state.months.length} Bulan Tercatat`;
    }
  }

  function formatMoneyInputLive(el) {
    const raw = String(el.value || '');
    const sel = el.selectionStart != null ? el.selectionStart : raw.length;
    const digitsRight = raw.slice(sel).replace(/[^\d]/g, '').length;
    const onlyDigits = raw.replace(/[^\d]/g, '');
    if (!onlyDigits) {
      el.value = '';
      return 0;
    }
    const num = Math.min(1000000000000, parseInt(onlyDigits, 10) || 0);
    const formatted = num.toLocaleString('id-ID');
    el.value = formatted;
    if (document.activeElement === el && typeof el.setSelectionRange === 'function') {
      let pos = formatted.length;
      if (digitsRight > 0) {
        let count = 0;
        for (let i = formatted.length - 1; i >= 0; i--) {
          if (/\d/.test(formatted[i])) count++;
          if (count === digitsRight) {
            pos = i;
            break;
          }
        }
      }
      try {
        el.setSelectionRange(pos, pos);
      } catch (err) {}
    }
    return num;
  }

  function renderGrowthReadoutHtml(pt) {
    if (!pt) return '';
    return `
      <div class="chart-readout-left">
        <span class="chart-readout-dot is-emerald"></span>
        <span class="chart-readout-month">${escapeHtml(chartAxisLabel(pt, true))}</span>
      </div>
      <div class="chart-readout-metrics tabular">
        <span class="chart-metric-item"><span class="chart-metric-lbl">Akumulasi</span><strong class="is-emerald">${escapeHtml(maskOverviewMoney(formatRp(pt.cumulative)))}</strong></span>
        <span class="chart-metric-sep" aria-hidden="true"></span>
        <span class="chart-metric-item"><span class="chart-metric-lbl">Setoran</span><strong class="is-emerald-deep">${escapeHtml(maskOverviewMoney(formatRp(pt.deposit)))}</strong></span>
      </div>
    `;
  }

  function updateGrowthChartDOM(summary) {
    const series = (summary && summary.monthlySeries) || [];
    if (!series.length) return;
    const idx = Math.max(0, Math.min(series.length - 1, Number(state.selectedChartIdx) || 0));
    state.selectedChartIdx = idx;
    const elReadout = document.getElementById('growth-chart-readout');
    const elWrap = document.getElementById('growth-chart-wrap');
    if (elReadout) elReadout.innerHTML = renderGrowthReadoutHtml(series[idx]);
    if (elWrap) elWrap.innerHTML = renderGrowthChartSVG(series, idx);
  }

  function updateSimChartOnlyDOM(summary) {
    const simParams = getEffectiveSimParams(summary);
    const proj = computeCompoundingProjection(simParams);
    const activeYr = (state.sim.selectedYear != null && state.sim.selectedYear >= 0 && state.sim.selectedYear <= simParams.years)
      ? state.sim.selectedYear
      : simParams.years;
    const activePt = proj.points[activeYr] || proj.points[proj.points.length - 1];
    const elReadout = document.getElementById('sim-chart-readout');
    const elWrap = document.getElementById('sim-chart-wrap');
    if (elReadout) elReadout.innerHTML = renderSimReadoutHtml(activePt);
    if (elWrap) elWrap.innerHTML = renderCompoundingChartSVG(proj, activeYr);
  }

  // Smooth horizontal touch/mouse scrubbing across SVG charts (like a volume/stock slider)
  function bindChartScrub(wrapEl, onSelectIdx) {
    if (!wrapEl) return;

    const pickIdx = (clientX) => {
      const svg = wrapEl.querySelector('svg.chart-svg');
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return null;
      const vbW = Number(svg.dataset.scrubVbw) || rect.width;
      const left = Number(svg.dataset.scrubLeft) || 0;
      const width = Number(svg.dataset.scrubWidth) || vbW;
      const count = Number(svg.dataset.scrubCount) || 0;
      const mode = svg.dataset.scrubMode || 'slot';
      if (count <= 0) return null;
      if (count === 1) return 0;

      const svgX = ((clientX - rect.left) / rect.width) * vbW;
      const ratio = Math.max(0, Math.min(1, (svgX - left) / Math.max(1, width)));
      if (mode === 'edge') {
        return Math.max(0, Math.min(count - 1, Math.round(ratio * (count - 1))));
      }
      return Math.max(0, Math.min(count - 1, Math.floor(ratio * count)));
    };

    // Mobile touch scrub (horizontal drag scrubs chart; vertical drag scrolls page normally)
    let touchStartX = 0;
    let touchStartY = 0;
    let touchLock = null; // 'x' | 'y' | null

    wrapEl.addEventListener('touchstart', (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchLock = null;
    }, { passive: true });

    wrapEl.addEventListener('touchmove', (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = Math.abs(t.clientX - touchStartX);
      const dy = Math.abs(t.clientY - touchStartY);
      if (!touchLock && (dx > 4 || dy > 4)) {
        touchLock = dx >= dy * 0.85 ? 'x' : 'y';
      }
      if (touchLock === 'x') {
        e.preventDefault();
        const idx = pickIdx(t.clientX);
        if (idx !== null) onSelectIdx(idx);
      }
    }, { passive: false });

    wrapEl.addEventListener('touchend', () => {
      touchLock = null;
    }, { passive: true });

    wrapEl.addEventListener('touchcancel', () => {
      touchLock = null;
    }, { passive: true });

    // Desktop mouse drag scrub
    wrapEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const idx = pickIdx(e.clientX);
      if (idx !== null) onSelectIdx(idx);
      const onMove = (ev) => {
        const nextIdx = pickIdx(ev.clientX);
        if (nextIdx !== null) onSelectIdx(nextIdx);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  function renderSimReadoutHtml(pt) {
    if (!pt) return '';
    return `
      <div class="chart-readout-left">
        <span class="chart-readout-dot is-emerald"></span>
        <span class="chart-readout-month">Tahun ke-${pt.year}</span>
      </div>
      <div class="chart-readout-metrics tabular">
        <span class="chart-metric-item"><span class="chart-metric-lbl">Modal</span><strong class="is-blue-slate">${escapeHtml(formatRp(pt.principal))}</strong></span>
        <span class="chart-metric-sep" aria-hidden="true"></span>
        <span class="chart-metric-item"><span class="chart-metric-lbl">Profit</span><strong class="is-emerald">${escapeHtml('+' + formatRp(pt.profit))}</strong></span>
        <span class="chart-metric-sep" aria-hidden="true"></span>
        <span class="chart-metric-item"><span class="chart-metric-lbl">Nilai Aset</span><strong class="is-emerald-deep">${escapeHtml(formatRp(pt.asset))}</strong></span>
      </div>
    `;
  }

  function updateSimOutputsDOM(summary) {
    const simParams = getEffectiveSimParams(summary);
    const proj = computeCompoundingProjection(simParams);
    const activeYr = (state.sim.selectedYear != null && state.sim.selectedYear >= 0 && state.sim.selectedYear <= simParams.years)
      ? state.sim.selectedYear
      : simParams.years;
    const activePt = proj.points[activeYr] || proj.points[proj.points.length - 1];

    const elPrincipal = document.getElementById('sim-sum-principal');
    const elPrincipalSub = document.getElementById('sim-sum-principal-sub');
    const elProfit = document.getElementById('sim-sum-profit');
    const elProfitPct = document.getElementById('sim-sum-profit-pct');
    const elFinal = document.getElementById('sim-sum-final');
    const elFinalSub = document.getElementById('sim-sum-final-sub');
    const elReadout = document.getElementById('sim-chart-readout');
    const elWrap = document.getElementById('sim-chart-wrap');
    const elReset = document.getElementById('sim-reset-btn');

    if (elPrincipal) {
      const pFmt = formatRp(proj.totalPrincipal);
      elPrincipal.textContent = pFmt;
      elPrincipal.classList.toggle('is-long', pFmt.length >= 16);
    }
    if (elPrincipalSub) {
      elPrincipalSub.textContent = `Modal awal + ${simParams.years * 12}x setoran`;
    }
    if (elProfit) {
      const prFmt = '+' + formatRp(proj.totalProfit);
      elProfit.textContent = prFmt;
      elProfit.classList.toggle('is-long', prFmt.length >= 16);
    }
    if (elProfitPct) {
      elProfitPct.textContent = `+${formatPct(proj.profitRatio)} imbal hasil`;
    }
    if (elFinal) {
      const fFmt = formatRp(proj.totalAsset);
      elFinal.textContent = fFmt;
      elFinal.classList.toggle('is-long', fFmt.length >= 16);
    }
    if (elFinalSub) {
      const cagrStr = Number.isInteger(simParams.cagr)
        ? String(simParams.cagr)
        : simParams.cagr.toFixed(1).replace('.', ',');
      const multStr = proj.multiple >= 1.05 ? ` • ${proj.multiple.toFixed(1).replace('.', ',')}x modal` : '';
      elFinalSub.textContent = `Tahun ke-${simParams.years} (CAGR ${cagrStr}%/thn${multStr})`;
    }
    if (elReadout) {
      elReadout.innerHTML = renderSimReadoutHtml(activePt);
    }
    if (elWrap) {
      elWrap.innerHTML = renderCompoundingChartSVG(proj, activeYr);
    }
    if (elReset) {
      elReset.hidden = !simParams.isCustomized;
    }
  }

  function bindSimulationControls(summary) {
    const initialInput = document.getElementById('sim-initial-input');
    const monthlyInput = document.getElementById('sim-monthly-input');
    const yearsInput = document.getElementById('sim-years-input');
    const yearsRange = document.getElementById('sim-years-range');
    const cagrInput = document.getElementById('sim-cagr-input');
    const cagrRange = document.getElementById('sim-cagr-range');
    const resetBtn = document.getElementById('sim-reset-btn');

    if (!initialInput || !monthlyInput || !yearsInput || !yearsRange || !cagrInput || !cagrRange) return;

    const setRangePct = (rangeEl, val, min, max) => {
      const pct = Math.min(100, Math.max(0, ((val - min) / (max - min)) * 100));
      rangeEl.style.setProperty('--pct', pct.toFixed(1) + '%');
    };

    initialInput.addEventListener('input', () => {
      const num = formatMoneyInputLive(initialInput);
      state.sim.customInitial = num;
      updateSimOutputsDOM(summary);
    });
    initialInput.addEventListener('blur', () => {
      if (!initialInput.value.trim()) {
        initialInput.value = '0';
      }
    });

    monthlyInput.addEventListener('input', () => {
      const num = formatMoneyInputLive(monthlyInput);
      state.sim.customMonthly = num;
      updateSimOutputsDOM(summary);
    });
    monthlyInput.addEventListener('blur', () => {
      if (!monthlyInput.value.trim()) {
        monthlyInput.value = '0';
      }
    });

    yearsRange.addEventListener('input', () => {
      const yr = Math.min(30, Math.max(1, parseInt(yearsRange.value, 10) || 10));
      state.sim.years = yr;
      saveSimPrefs();
      if (state.sim.selectedYear != null && state.sim.selectedYear > yr) {
        state.sim.selectedYear = null;
      }
      yearsInput.value = String(yr);
      setRangePct(yearsRange, yr, 1, 30);
      updateSimOutputsDOM(summary);
    });

    yearsInput.addEventListener('input', () => {
      const digits = yearsInput.value.replace(/[^\d]/g, '');
      if (!digits) return;
      let yr = parseInt(digits, 10);
      if (yr > 30) {
        yr = 30;
        yearsInput.value = '30';
      }
      const clamped = Math.min(30, Math.max(1, yr));
      state.sim.years = clamped;
      saveSimPrefs();
      if (state.sim.selectedYear != null && state.sim.selectedYear > clamped) {
        state.sim.selectedYear = null;
      }
      yearsRange.value = String(clamped);
      setRangePct(yearsRange, clamped, 1, 30);
      updateSimOutputsDOM(summary);
    });
    yearsInput.addEventListener('blur', () => {
      const yr = Math.min(30, Math.max(1, parseInt(yearsInput.value.replace(/[^\d]/g, ''), 10) || 10));
      state.sim.years = yr;
      saveSimPrefs();
      yearsInput.value = String(yr);
      yearsRange.value = String(yr);
      setRangePct(yearsRange, yr, 1, 30);
      updateSimOutputsDOM(summary);
    });

    cagrRange.addEventListener('input', () => {
      const cg = Math.min(30, Math.max(1, parseFloat(cagrRange.value) || 10));
      state.sim.cagr = cg;
      saveSimPrefs();
      cagrInput.value = Number.isInteger(cg) ? String(cg) : cg.toFixed(1).replace('.', ',');
      setRangePct(cagrRange, cg, 1, 30);
      updateSimOutputsDOM(summary);
    });

    cagrInput.addEventListener('input', () => {
      const norm = cagrInput.value.replace(',', '.').replace(/[^0-9.]/g, '');
      if (!norm || norm === '.') return;
      let cg = parseFloat(norm);
      if (!isFinite(cg)) return;
      if (cg > 30) {
        cg = 30;
        cagrInput.value = '30';
      }
      const clamped = Math.min(30, Math.max(1, Math.round(cg * 10) / 10));
      state.sim.cagr = clamped;
      saveSimPrefs();
      cagrRange.value = String(clamped);
      setRangePct(cagrRange, clamped, 1, 30);
      updateSimOutputsDOM(summary);
    });
    cagrInput.addEventListener('blur', () => {
      const norm = cagrInput.value.replace(',', '.').replace(/[^0-9.]/g, '');
      const parsed = parseFloat(norm);
      const cg = isFinite(parsed) ? Math.min(30, Math.max(1, Math.round(parsed * 10) / 10)) : 10;
      state.sim.cagr = cg;
      saveSimPrefs();
      cagrInput.value = Number.isInteger(cg) ? String(cg) : cg.toFixed(1).replace('.', ',');
      cagrRange.value = String(cg);
      setRangePct(cagrRange, cg, 1, 30);
      updateSimOutputsDOM(summary);
    });

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.sim.years = 10;
        state.sim.cagr = 10;
        saveSimPrefs();
        state.sim.customInitial = null;
        state.sim.customMonthly = null;
        state.sim.selectedYear = null;
        const defs = getDefaultSimParams(summary);
        initialInput.value = defs.initial.toLocaleString('id-ID');
        monthlyInput.value = defs.monthly.toLocaleString('id-ID');
        yearsInput.value = '10';
        yearsRange.value = '10';
        cagrInput.value = '10';
        cagrRange.value = '10';
        setRangePct(yearsRange, 10, 1, 30);
        setRangePct(cagrRange, 10, 1, 30);
        updateSimOutputsDOM(summary);
      });
    }
  }

  function computeCurrentMonthDailyExpenses() {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    const curPrefix = `${curYear}-${String(curMonth).padStart(2, '0')}-`;
    const rawMonthFull = MONTH_NAMES[curMonth - 1] || '';
    const monthLabelFull = rawMonthFull ? rawMonthFull.charAt(0) + rawMonthFull.slice(1).toLowerCase() : '';
    const monthLabelShort = MONTH_SHORT_NAMES[curMonth - 1] || '';

    let total = 0;
    let count = 0;
    state.months.forEach((m) => {
      const list = Array.isArray(m.dailyExpenses) ? m.dailyExpenses : [];
      list.forEach((d) => {
        const matchesDate = typeof d.date === 'string' && d.date.startsWith(curPrefix);
        const fallbackMatch = !d.date && Number(m.year) === curYear && Number(m.month) === curMonth;
        if (matchesDate || fallbackMatch) {
          total += Number(d.amount) || 0;
          count += 1;
        }
      });
    });

    return { total, count, curYear, curMonth, monthLabelShort, monthLabelFull };
  }

  function renderOverview() {
    const root = document.getElementById('view-overview');
    const summary = computePortfolioSummary();
    const currentDaily = computeCurrentMonthDailyExpenses();
    const series = summary.monthlySeries;
    if (state.selectedChartIdx == null || state.selectedChartIdx >= series.length) {
      state.selectedChartIdx = Math.max(0, series.length - 1);
    }
    const activePoint = series[state.selectedChartIdx];
    const lastSeries = series[series.length - 1];

    const fxPillText = state.fx.rate
      ? `1 USD ≈ ${formatRp(state.fx.rate)}`
      : (state.fx.loading ? '1 USD ≈ Memuat...' : '1 USD • Offline');

    const lastDepositVal = lastSeries ? lastSeries.deposit : 0;
    const lastDepositText = maskOverviewMoney((lastDepositVal > 0 ? '+' : '') + formatRp(lastDepositVal));
    const lastDepositClass = lastDepositVal < 0 ? 'is-coral' : 'is-emerald';
    const dailyText = maskOverviewMoney(formatRp(currentDaily.total));
    const heroAmountText = maskOverviewMoney(formatRp(summary.totalPortfolio));

    const simParams = getEffectiveSimParams(summary);
    const simProj = computeCompoundingProjection(simParams);
    const activeSimYear = (state.sim.selectedYear != null && state.sim.selectedYear >= 0 && state.sim.selectedYear <= simParams.years)
      ? state.sim.selectedYear
      : simParams.years;
    const activeSimPt = simProj.points[activeSimYear] || simProj.points[simProj.points.length - 1];
    const yearsRangePct = (((simParams.years - 1) / 29) * 100).toFixed(1);
    const cagrRangePct = (((simParams.cagr - 1) / 29) * 100).toFixed(1);
    const cagrDisplay = Number.isInteger(simParams.cagr)
      ? String(simParams.cagr)
      : simParams.cagr.toFixed(1).replace('.', ',');
    const multDisplay = simProj.multiple >= 1.05 ? ` • ${simProj.multiple.toFixed(1).replace('.', ',')}x modal` : '';

    const pFmt = formatRp(simProj.totalPrincipal);
    const prFmt = '+' + formatRp(simProj.totalProfit);
    const fFmt = formatRp(simProj.totalAsset);
    const eyeIconSvg = state.hideBalance
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';

    root.innerHTML = `
      <div class="stack-md">
        <!-- Clean White Hero Fintech Card (Gotrade Style) -->
        <section class="hero-card">
          <div class="hero-top">
            <div class="hero-title-row">
              <span class="hero-icon-box" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/></svg>
              </span>
              <span class="hero-label">Total Dana Investasi &amp; Tabungan</span>
            </div>
            <button type="button" class="hero-fx-pill tabular" data-action="refresh-fx" title="Ketuk untuk perbarui kurs USD/IDR">
              <span>${escapeHtml(fxPillText)}</span>
            </button>
          </div>

          <div class="hero-amount-row">
            <div class="hero-amount tabular">${escapeHtml(heroAmountText)}</div>
            <button type="button" class="hero-eye-btn" data-action="toggle-hide-balance"
              aria-pressed="${state.hideBalance ? 'true' : 'false'}"
              aria-label="${state.hideBalance ? 'Tampilkan saldo' : 'Sembunyikan saldo'}"
              title="${state.hideBalance ? 'Tampilkan saldo' : 'Sembunyikan saldo'}">
              ${eyeIconSvg}
            </button>
          </div>

          <div class="hero-meta-row">
            <div class="hero-meta-item">
              <span class="hero-meta-label">Setoran Bulan Terakhir</span>
              <span class="hero-meta-value ${lastDepositClass} ${lastDepositText.length >= 14 ? 'is-long' : ''} tabular">${escapeHtml(lastDepositText)}</span>
            </div>
            <div class="hero-meta-item">
              <span class="hero-meta-label">Rata-rata Porsi Investasi</span>
              <span class="hero-meta-value is-dark tabular">${escapeHtml(formatPct(summary.avgInvestRate))}</span>
            </div>
            <div class="hero-meta-item">
              <span class="hero-meta-label">Pengeluaran Harian (${escapeHtml(currentDaily.monthLabelFull)})</span>
              <span class="hero-meta-value is-coral ${dailyText.length >= 14 ? 'is-long' : ''} tabular">${escapeHtml(dailyText)}</span>
            </div>
          </div>
        </section>

        <!-- Portfolio Instruments Breakdown -->
        <section class="card">
          <div class="section-head">
            <h2 class="section-title">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748B" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>
              Rincian Portofolio &amp; Dana Darurat
            </h2>
          </div>
          ${summary.instruments.length ? `
            <div class="instrument-grid">
              ${summary.instruments.map((inst) => {
                const ratio = summary.totalPortfolio > 0 ? inst.amount / summary.totalPortfolio : 0;
                const isUsd = Boolean(inst.isUsdCash || isUsdCashName(inst.name));
                const isInvAsset = isPortfolioInvestmentAsset(inst);
                const isClickableAsset = isInvAsset || (window.AssetJournalStore && window.AssetJournalStore.isSupportedAssetName(inst.name));
                const usdStr = isUsd ? formatUsd(inst.amount, state.fx.rate) : null;
                const cardClass = inst.isCash
                  ? (inst.isDeficit ? 'instrument-card is-cash is-deficit' : 'instrument-card is-cash')
                  : (isUsd
                    ? (isClickableAsset ? 'instrument-card is-usd-card is-investment' : 'instrument-card is-usd-card')
                    : (isClickableAsset ? 'instrument-card is-investment' : 'instrument-card'));
                const rawPrimaryValStr = isUsd ? (usdStr || formatRp(inst.amount)) : formatRp(inst.amount);
                const primaryValStr = maskOverviewMoney(rawPrimaryValStr);
                const valLenClass = primaryValStr.length >= 15 ? 'is-xlong' : (primaryValStr.length >= 13 ? 'is-long' : '');
                const usdSubValHtml = state.hideBalance
                  ? escapeHtml(MASKED_NOMINAL)
                  : (usdStr ? `&approx; ${escapeHtml(formatRp(inst.amount))}` : (state.fx.loading ? 'Memuat kurs USD...' : 'Menunggu kurs USD'));
                const arrowIconHtml = isClickableAsset
                  ? '<span class="instrument-arrow" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h10v10"/><path d="M7 17 17 7"/></svg></span>'
                  : '';
                return `
                  <div class="${cardClass}"${isClickableAsset ? ` role="button" tabindex="0" data-action="open-asset-detail" data-asset-name="${escapeHtml(inst.name)}"` : ''}>
                    <div class="instrument-top">
                      <span class="instrument-name">${escapeHtml(inst.name)}</span>
                      <div class="instrument-top-right">
                        ${arrowIconHtml}
                        <span class="instrument-dot" style="background:${inst.color}"></span>
                      </div>
                    </div>
                    <div class="instrument-bottom">
                      ${isUsd ? `
                        <div class="instrument-val-stack">
                          <span class="instrument-val ${valLenClass} tabular">${escapeHtml(primaryValStr)}</span>
                          <span class="instrument-sub-val tabular">${usdSubValHtml}</span>
                        </div>
                      ` : (inst.btcLiveMeta && inst.btcLiveMeta.hasActivePosition ? `
                        <div class="instrument-val-stack">
                          <span class="instrument-val ${valLenClass} tabular">${escapeHtml(primaryValStr)}</span>
                          ${(() => {
                            const plPct = (inst.btcLiveMeta.unrealizedPlPct || 0) * 100;
                            const isNeg = inst.btcLiveMeta.unrealizedPlIdr < 0;
                            const isPos = inst.btcLiveMeta.unrealizedPlIdr > 0;
                            const arrow = isNeg ? '▼' : '▲';
                            const sign = isPos ? '+' : (isNeg ? '-' : '');
                            const cls = isNeg ? 'is-neg' : (isPos ? 'is-pos' : 'is-flat');
                            const pctStr = Math.abs(plPct).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
                            return `<span class="instrument-pl-sub ${cls} tabular">${arrow} ${sign}${pctStr}%</span>`;
                          })()}
                        </div>
                      ` : `
                        <span class="instrument-val ${valLenClass} tabular">${escapeHtml(primaryValStr)}</span>
                      `)}
                      <span class="pct-chip tabular">${escapeHtml(formatPct(ratio))}</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : '<div class="empty-state">Belum ada alokasi investasi atau dana darurat.</div>'}
        </section>

        <!-- Growth Combo Chart (Emerald Green #10B981) -->
        <section class="card chart-card">
          <div class="chart-header">
            <h2 class="section-title">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748B" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>
              Grafik Perkembangan Total Dana Investasi &amp; Tabungan
            </h2>
            <div class="chart-legend">
              ${(() => {
                const st = getChartStepForView('view-overview', series.length);
                return st > 1 ? `<span class="chart-step-chip">Interval ${st} bln</span>` : '';
              })()}
              <span class="legend-item"><span class="legend-dot" style="background:#10B981"></span>Akumulasi Total</span>
              <span class="legend-item"><span class="legend-dot" style="background:#6EE7B7"></span>Setoran Bulanan</span>
            </div>
          </div>

          ${activePoint ? `
            <div id="growth-chart-readout" class="chart-readout is-emerald">
              ${renderGrowthReadoutHtml(activePoint)}
            </div>
          ` : ''}

          <div id="growth-chart-wrap" class="chart-wrap is-scrubbable">
            ${renderGrowthChartSVG(series, state.selectedChartIdx)}
          </div>
        </section>

        <!-- Asset Growth Simulation Card (Compounding / CAGR) -->
        <section class="card chart-card sim-card" aria-label="Simulasi Pertumbuhan Aset Compounding">
          <div class="chart-header">
            <div class="sim-title-group">
              <h2 class="section-title">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 15c3.5-1 6.5-3.5 11-10"/><polyline points="14 5 18 5 18 9"/></svg>
                Simulasi Pertumbuhan Aset (Compounding)
              </h2>
              <button type="button" id="sim-reset-btn" class="sim-reset-btn" ${simParams.isCustomized ? '' : 'hidden'}>Reset Default</button>
            </div>
            <div class="chart-legend">
              <span class="legend-item"><span class="legend-line-dashed"></span>Total Modal Disetor</span>
              <span class="legend-item"><span class="legend-dot" style="background:#10B981"></span>Estimasi Nilai Aset</span>
            </div>
          </div>

          <!-- 4 Interactive Controls -->
          <div class="sim-controls-grid">
            <div class="sim-control-box">
              <label class="sim-control-label" for="sim-initial-input">Modal Awal</label>
              <div class="sim-money-field">
                <span class="sim-money-prefix">Rp</span>
                <input id="sim-initial-input" class="sim-money-input tabular" type="text" inputmode="numeric"
                  value="${escapeHtml(simParams.initial.toLocaleString('id-ID'))}" aria-label="Modal Awal Rupiah" />
              </div>
              <span class="sim-control-hint">Otomatis dari total dana saat ini</span>
            </div>

            <div class="sim-control-box">
              <label class="sim-control-label" for="sim-monthly-input">Setoran Bulanan</label>
              <div class="sim-money-field">
                <span class="sim-money-prefix">Rp</span>
                <input id="sim-monthly-input" class="sim-money-input tabular" type="text" inputmode="numeric"
                  value="${escapeHtml(simParams.monthly.toLocaleString('id-ID'))}" aria-label="Setoran Bulanan Rupiah" />
              </div>
              <span class="sim-control-hint">Dari setoran rutin bulanan</span>
            </div>

            <div class="sim-control-box">
              <div class="sim-slider-top">
                <label class="sim-control-label" for="sim-years-input">Jangka Waktu</label>
                <div class="sim-pill-input">
                  <input id="sim-years-input" class="sim-inline-num tabular" type="text" inputmode="numeric"
                    value="${simParams.years}" aria-label="Jangka Waktu Tahun" />
                  <span>Tahun</span>
                </div>
              </div>
              <input id="sim-years-range" class="sim-range is-blue" type="range" min="1" max="30" step="1"
                value="${simParams.years}" style="--pct:${yearsRangePct}%" aria-label="Geser Jangka Waktu Tahun" />
              <div class="sim-range-scale tabular"><span>1 thn</span><span>15 thn</span><span>30 thn</span></div>
            </div>

            <div class="sim-control-box">
              <div class="sim-slider-top">
                <label class="sim-control-label" for="sim-cagr-input">Estimasi Return / CAGR</label>
                <div class="sim-pill-input is-emerald">
                  <input id="sim-cagr-input" class="sim-inline-num tabular" type="text" inputmode="decimal"
                    value="${escapeHtml(cagrDisplay)}" aria-label="Estimasi Return CAGR Persen per Tahun" />
                  <span>% / thn</span>
                </div>
              </div>
              <input id="sim-cagr-range" class="sim-range is-emerald" type="range" min="1" max="30" step="0.5"
                value="${simParams.cagr}" style="--pct:${cagrRangePct}%" aria-label="Geser Estimasi Return CAGR" />
              <div class="sim-range-scale tabular"><span>1%</span><span>15%</span><span>30%</span></div>
            </div>
          </div>

          <!-- 3 Simulation Result Summary Boxes -->
          <div class="sim-summary-grid">
            <div class="sim-sum-card">
              <span class="sim-sum-label">Total Modal Disetor</span>
              <span id="sim-sum-principal" class="sim-sum-val ${pFmt.length >= 16 ? 'is-long' : ''} tabular">${escapeHtml(pFmt)}</span>
              <span id="sim-sum-principal-sub" class="sim-sum-sub tabular">Modal awal + ${simParams.years * 12}x setoran</span>
            </div>
            <div class="sim-sum-card is-profit">
              <div class="sim-sum-top">
                <span class="sim-sum-label">Estimasi Profit (Compounding)</span>
              </div>
              <span id="sim-sum-profit" class="sim-sum-val is-emerald ${prFmt.length >= 16 ? 'is-long' : ''} tabular">${escapeHtml(prFmt)}</span>
              <span id="sim-sum-profit-pct" class="sim-sum-badge tabular">+${escapeHtml(formatPct(simProj.profitRatio))} imbal hasil</span>
            </div>
            <div class="sim-sum-card is-final">
              <span class="sim-sum-label">Total Nilai Akhir</span>
              <span id="sim-sum-final" class="sim-sum-val is-final-val ${fFmt.length >= 16 ? 'is-long' : ''} tabular">${escapeHtml(fFmt)}</span>
              <span id="sim-sum-final-sub" class="sim-sum-sub tabular">Tahun ke-${simParams.years} (CAGR ${escapeHtml(cagrDisplay)}%/thn${escapeHtml(multDisplay)})</span>
            </div>
          </div>

          <div id="sim-chart-readout" class="chart-readout is-emerald">
            ${renderSimReadoutHtml(activeSimPt)}
          </div>

          <div id="sim-chart-wrap" class="chart-wrap is-scrubbable">
            ${renderCompoundingChartSVG(simProj, activeSimYear)}
          </div>
        </section>
      </div>
    `;

    bindSimulationControls(summary);

    bindChartScrub(document.getElementById('growth-chart-wrap'), (idx) => {
      if (idx === state.selectedChartIdx) return;
      state.selectedChartIdx = idx;
      updateGrowthChartDOM(summary);
    });

    bindChartScrub(document.getElementById('sim-chart-wrap'), (yr) => {
      const curActive = state.sim.selectedYear != null ? state.sim.selectedYear : state.sim.years;
      if (yr === curActive) return;
      state.sim.selectedYear = yr === state.sim.years ? null : yr;
      updateSimChartOnlyDOM(summary);
    });
  }

  function renderDailyExpensesCard(month, met) {
    const dailyList = Array.isArray(month.dailyExpenses) ? month.dailyExpenses : [];
    const grouped = new Map();
    dailyList.forEach((item) => {
      const key = item.date || getDefaultDailyDate(month);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(item);
    });

    const sortedDates = Array.from(grouped.keys()).sort((a, b) => b.localeCompare(a));
    const DAILY_COLLAPSED_LIMIT = 3;
    const isExpanded = Boolean(state.expandedDailyMonths[month.id]);
    const hasMoreDates = sortedDates.length > DAILY_COLLAPSED_LIMIT;
    const visibleDates = (hasMoreDates && !isExpanded)
      ? sortedDates.slice(0, DAILY_COLLAPSED_LIMIT)
      : sortedDates;
    const hiddenCount = sortedDates.length - DAILY_COLLAPSED_LIMIT;

    return `
      <section class="daily-card" aria-label="Pengeluaran Harian ${escapeHtml(month.label)}">
        <div class="daily-card-head">
          <div class="daily-head-left">
            <span class="daily-head-title">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
              PENGELUARAN HARIAN
            </span>
            <span class="daily-head-sub">
              ${met.totalDailyExpenses > 0
                ? `Total <strong style="color:var(--danger)" class="tabular">-${escapeHtml(formatRp(met.totalDailyExpenses))}</strong> • Potong Sisa Kas`
                : 'Otomatis memotong dari Sisa Kas'}
            </span>
          </div>
          <div class="daily-head-right">
            <button class="daily-btn-add" data-action="add-daily" data-month-id="${escapeHtml(month.id)}">+ Tambah</button>
          </div>
        </div>

        ${sortedDates.length ? `
          <div class="daily-groups">
            ${visibleDates.map((dateStr) => {
              const items = grouped.get(dateStr).slice().reverse();
              const dayTotal = items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
              const parts = formatDailyDateParts(dateStr);
              return `
                <div class="daily-group">
                  <div class="daily-group-head">
                    <div class="daily-date-left">
                      <span class="daily-date-num tabular">${escapeHtml(parts.day)}</span>
                      <div class="daily-date-meta">
                        <span class="daily-date-my tabular">${escapeHtml(parts.monthYear)}</span>
                        ${parts.weekday ? `<span class="daily-weekday-pill">${escapeHtml(parts.weekday)}</span>` : ''}
                      </div>
                    </div>
                    <span class="daily-group-total tabular">${escapeHtml(formatRp(dayTotal))}</span>
                  </div>
                  <div class="daily-rows">
                    ${items.map((item) => {
                      const dotColor = getDailyCategoryColor(item.category);
                      return `
                        <div class="daily-row" data-action="edit-daily"
                          data-month-id="${escapeHtml(month.id)}" data-daily-id="${escapeHtml(item.id)}">
                          <div class="daily-row-left">
                            <span class="daily-cat-dot" style="background:${dotColor}"></span>
                            <div class="daily-row-info">
                              <span class="daily-row-cat">${escapeHtml(item.category || 'Lainnya')}</span>
                              ${item.note ? `<span class="daily-row-note">${escapeHtml(item.note)}</span>` : ''}
                            </div>
                          </div>
                          <span class="daily-row-amount tabular">${escapeHtml(formatRp(item.amount))}</span>
                        </div>
                      `;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
          ${hasMoreDates ? `
            <div class="daily-more-wrap">
              <button type="button" class="daily-more-btn" data-action="toggle-daily-expand" data-month-id="${escapeHtml(month.id)}" aria-expanded="${isExpanded ? 'true' : 'false'}">
                <span>${isExpanded ? 'Tampilkan Lebih Sedikit' : `Lainnya (${hiddenCount} tanggal sebelumnya)`}</span>
                <svg class="daily-more-icon ${isExpanded ? 'is-up' : ''}" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
              </button>
            </div>
          ` : ''}
        ` : `
          <div class="daily-empty">
            <p>Belum ada pengeluaran harian tercatat di bulan ini.</p>
            <button class="btn-secondary" data-action="add-daily" data-month-id="${escapeHtml(month.id)}">+ Catat Pengeluaran Pertama</button>
          </div>
        `}
      </section>
    `;
  }

  function getKpiValSizeClass(formattedRp) {
    const len = String(formattedRp || '').length;
    if (len >= 15) return 'is-xlong';
    if (len >= 13) return 'is-long';
    return '';
  }

  function renderMonthCard(month) {
    const met = computeMonthMetrics(month);
    const selSlice = state.selectedSlices[month.id] || null;
    const netClass = met.netCash > 0 ? 'surplus' : (met.netCash < 0 ? 'deficit' : '');
    const netStatus = met.netCash < 0 ? 'Defisit' : (met.netCash === 0 ? 'Seimbang' : 'Surplus');

    const activeIncomeCount = month.income.filter((it) => (Number(it.amount) || 0) > 0).length;
    const incomeSub = activeIncomeCount > 0 ? `${activeIncomeCount} sumber pemasukan` : 'Belum ada pemasukan';

    let expenseSub = 'Belum ada pengeluaran';
    if (met.allocExpenses > 0 && met.totalDailyExpenses > 0) {
      const aStr = formatRpCompact(met.allocExpenses).replace(/ /g, '\u00A0');
      const dStr = formatRpCompact(met.totalDailyExpenses).replace(/ /g, '\u00A0');
      expenseSub = `Alokasi\u00A0${aStr} + Harian\u00A0${dStr}`;
    } else if (met.totalDailyExpenses > 0) {
      expenseSub = `Pengeluaran harian (${met.dailyCount}x)`;
    } else if (met.allocExpenses > 0) {
      expenseSub = 'Dari pos alokasi';
    }

    const activeInvestCount = month.allocations.filter((it) => isInvestmentType(it.type) && (Number(it.amount) || 0) > 0).length;
    const investSub = activeInvestCount > 0 ? `${activeInvestCount} pos investasi & darurat` : 'Investasi & dana darurat';

    const incomeFmt = formatRp(met.totalIncome);
    const expenseFmt = formatRp(met.totalExpenses);
    const investFmt = formatRp(met.totalInvested);
    const netFmt = formatRp(met.netCash);

    return `
      <div class="month-column-wrap">
        <article class="month-card" data-month-card="${escapeHtml(month.id)}">
          <div class="month-card-head">
            <div>
              <p class="mc-eyebrow">MONTHLY CASH FLOW</p>
              <h2 class="mc-title">${escapeHtml(month.label)}</h2>
            </div>
            <div class="mc-actions">
              <button class="icon-btn" title="Kelola Bulan" data-action="manage-month" data-month-id="${escapeHtml(month.id)}" aria-label="Kelola bulan ${escapeHtml(month.label)}">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
              </button>
              <button class="icon-btn danger" title="Hapus Bulan" data-action="delete-month" data-month-id="${escapeHtml(month.id)}" aria-label="Hapus bulan ${escapeHtml(month.label)}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              </button>
            </div>
          </div>

          <!-- Donut Allocation Card -->
          <div class="donut-panel">
            <div class="donut-panel-head">
              <span class="donut-panel-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>
                PORSI ALOKASI DANA
              </span>
              <span class="donut-panel-count">${met.activeAllocCount} pos aktif</span>
            </div>
            ${renderDonutSVG(month, met)}
          </div>

          <!-- 4 KPI Boxes (2x2 symmetrical grid on mobile/multi-col, 4-col row in wide 1-month mode) -->
          <div class="kpi-strip">
            <div class="kpi-box">
              <div class="kpi-top-row">
                <span class="kpi-label">Total Income</span>
                <span class="kpi-pill tabular">${met.totalIncome > 0 ? '100%' : '0,0%'}</span>
              </div>
              <span class="kpi-val ${getKpiValSizeClass(incomeFmt)} tabular" title="${escapeHtml(incomeFmt)}">${escapeHtml(incomeFmt)}</span>
              <span class="kpi-sub tabular">${escapeHtml(incomeSub)}</span>
            </div>
            <div class="kpi-box expense">
              <div class="kpi-top-row">
                <span class="kpi-label">Pengeluaran</span>
                <span class="kpi-pill expense tabular">${escapeHtml(formatPct(met.expenseRate))}</span>
              </div>
              <span class="kpi-val ${getKpiValSizeClass(expenseFmt)} tabular" title="${escapeHtml(expenseFmt)}">${escapeHtml(expenseFmt)}</span>
              <span class="kpi-sub tabular">${escapeHtml(expenseSub)}</span>
            </div>
            <div class="kpi-box highlight">
              <div class="kpi-top-row">
                <span class="kpi-label">Diinvestasikan</span>
                <span class="kpi-pill highlight tabular">${escapeHtml(formatPct(met.investRate))}</span>
              </div>
              <span class="kpi-val ${getKpiValSizeClass(investFmt)} tabular" title="${escapeHtml(investFmt)}">${escapeHtml(investFmt)}</span>
              <span class="kpi-sub tabular">${escapeHtml(investSub)}</span>
            </div>
            <div class="kpi-box ${netClass}">
              <div class="kpi-top-row">
                <span class="kpi-label">Sisa Kas</span>
                <span class="kpi-pill ${netClass} tabular">${escapeHtml(formatPct(met.netCashRate))}</span>
              </div>
              <span class="kpi-val ${getKpiValSizeClass(netFmt)} tabular" title="${escapeHtml(netFmt)}">${escapeHtml(netFmt)}</span>
              <span class="kpi-sub tabular">${escapeHtml(netStatus)}</span>
            </div>
          </div>

          <!-- Income Ledger -->
          <div class="ledger-block">
            <div class="ledger-head">
              <span class="ledger-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/></svg>
                INCOME
              </span>
              <div class="ledger-head-right">
                <span class="ledger-col-hint">JUMLAH &amp; PORSI</span>
                <button class="btn-add-pill is-green" data-action="add-item" data-month-id="${escapeHtml(month.id)}" data-section="income">+ Tambah</button>
              </div>
            </div>
            <div class="ledger-rows">
              ${month.income.map((item) => {
                const amt = Number(item.amount) || 0;
                const pct = met.totalIncome !== 0 ? amt / met.totalIncome : 0;
                return `
                  <div class="ledger-row ${amt === 0 ? 'is-zero' : ''}" data-action="edit-item"
                    data-month-id="${escapeHtml(month.id)}" data-section="income" data-item-id="${escapeHtml(item.id)}">
                    <div class="row-left">
                      <div class="row-info">
                        <span class="row-name">${escapeHtml(item.name)}</span>
                        ${item.note ? `<span class="row-note">${escapeHtml(item.note)}</span>` : ''}
                      </div>
                    </div>
                    <div class="row-right tabular">
                      <span class="row-amount ${amt < 0 ? 'is-negative' : ''}">${escapeHtml(formatRp(amt))}</span>
                      <span class="row-pct">${escapeHtml(formatPct(pct))}</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Budget Allocation Ledger -->
          <div class="ledger-block">
            <div class="ledger-head">
              <span class="ledger-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/></svg>
                ALOKASI DANA
              </span>
              <div class="ledger-head-right">
                <span class="ledger-col-hint">JUMLAH &amp; PORSI</span>
                <button class="btn-add-pill is-blue" data-action="add-item" data-month-id="${escapeHtml(month.id)}" data-section="allocations">+ Tambah</button>
              </div>
            </div>
            <div class="ledger-rows">
              ${month.allocations.map((item, idx) => {
                const amt = Number(item.amount) || 0;
                const color = getCategoryColor(item, idx);
                const pct = met.totalIncome > 0 ? amt / met.totalIncome : 0;
                const isSelected = selSlice === item.id;
                return `
                  <div class="ledger-row ${amt === 0 ? 'is-zero' : ''} ${isSelected ? 'active-slice' : ''}"
                    data-action="edit-item" data-month-id="${escapeHtml(month.id)}"
                    data-section="allocations" data-item-id="${escapeHtml(item.id)}">
                    <div class="row-left">
                      <span class="row-dot" style="background:${color}"></span>
                      <div class="row-info">
                        <span class="row-name">${escapeHtml(item.name)}</span>
                        ${item.note ? `<span class="row-note">${escapeHtml(item.note)}</span>` : ''}
                      </div>
                    </div>
                    <div class="row-right tabular">
                      <span class="row-amount">${escapeHtml(formatRp(amt))}</span>
                      <span class="row-pct">${escapeHtml(formatPct(pct))}</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </article>

        ${renderDailyExpensesCard(month, met)}
      </div>
    `;
  }

  function renderInitialAssetsCard() {
    const init = state.initialAssets || createDefaultInitialAssets();
    const assets = Array.isArray(init.assets) ? init.assets : [];
    const cash = Number(init.cash) || 0;
    const selSlice = state.selectedSlices[INITIAL_ASSETS_TAB_ID] || null;

    const positiveAssetsTotal = assets.reduce((s, it) => s + Math.max(0, Number(it.amount) || 0), 0);
    const totalForPct = positiveAssetsTotal + Math.max(0, cash);
    const activeCount = assets.filter((it) => (Number(it.amount) || 0) > 0).length + (cash > 0 ? 1 : 0);
    const cashPct = totalForPct > 0 && cash > 0 ? cash / totalForPct : 0;

    return `
      <div class="month-column-wrap">
        <article class="month-card initial-assets-card" data-month-card="${INITIAL_ASSETS_TAB_ID}">
          <div class="month-card-head">
            <div>
              <p class="mc-eyebrow">TITIK AWAL KEKAYAAN</p>
              <h2 class="mc-title">Aset Awal</h2>
            </div>
          </div>

          <!-- Donut Komposisi Aset Awal -->
          <div class="donut-panel">
            <div class="donut-panel-head">
              <span class="donut-panel-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>
                KOMPOSISI ASET AWAL
              </span>
              <span class="donut-panel-count">${activeCount} pos aktif</span>
            </div>
            ${renderInitialAssetsDonutSVG(init)}
          </div>

          <!-- Bagian 1: ASET SAAT INI -->
          <div class="ledger-block">
            <div class="ledger-head">
              <span class="ledger-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/></svg>
                ASET SAAT INI
              </span>
              <div class="ledger-head-right">
                <span class="ledger-col-hint">JUMLAH &amp; PORSI</span>
                <button class="btn-add-pill is-blue" data-action="add-initial-asset">+ Tambah</button>
              </div>
            </div>
            <div class="ledger-rows">
              ${assets.length ? assets.map((item, idx) => {
                const amt = Number(item.amount) || 0;
                const color = getCategoryColor(item, idx);
                const pct = totalForPct > 0 ? amt / totalForPct : 0;
                const isSelected = selSlice === item.id;
                return `
                  <div class="ledger-row ${amt === 0 ? 'is-zero' : ''} ${isSelected ? 'active-slice' : ''}"
                    data-action="edit-initial-asset" data-item-id="${escapeHtml(item.id)}">
                    <div class="row-left">
                      <span class="row-dot" style="background:${color}"></span>
                      <div class="row-info">
                        <span class="row-name">${escapeHtml(item.name)}</span>
                        ${item.note ? `<span class="row-note">${escapeHtml(item.note)}</span>` : ''}
                      </div>
                    </div>
                    <div class="row-right tabular">
                      <span class="row-amount">${escapeHtml(formatRp(amt))}</span>
                      <span class="row-pct">${escapeHtml(formatPct(pct))}</span>
                    </div>
                  </div>
                `;
              }).join('') : `
                <div class="initial-empty-row">
                  Belum ada aset awal. Ketuk <strong>+ Tambah</strong> untuk mencatat investasi atau dana darurat awal.
                </div>
              `}
            </div>
          </div>

          <!-- Bagian 2: CASH -->
          <div class="ledger-block">
            <div class="ledger-head">
              <span class="ledger-title">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/></svg>
                CASH
              </span>
              <div class="ledger-head-right">
                <span class="ledger-col-hint tabular">${cash > 0 ? escapeHtml(formatPct(cashPct)) : 'TUNAI &amp; REKENING'}</span>
              </div>
            </div>
            <div class="initial-cash-box ${selSlice === '__initial_cash__' ? 'active-slice' : ''}">
              <div class="initial-cash-meta">
                <div class="row-left">
                  <span class="row-dot" style="background:#10B981"></span>
                  <div class="row-info">
                    <span class="row-name">Saldo Kas / Rekening Awal</span>
                    <span class="row-note">Otomatis diakumulasi ke Sisa Kas &amp; Total Dana</span>
                  </div>
                </div>
              </div>
              <form class="initial-cash-form" data-form="initial-cash">
                <div class="sim-money-field initial-cash-field">
                  <span class="sim-money-prefix">Rp</span>
                  <input
                    type="text"
                    inputmode="numeric"
                    class="sim-money-input tabular initial-cash-input"
                    name="initialCash"
                    placeholder="0"
                    value="${escapeHtml(cash ? Math.round(cash).toLocaleString('id-ID') : '')}"
                    aria-label="Nominal Cash Awal (Rupiah)"
                  />
                </div>
                <button type="submit" class="btn-primary initial-cash-save-btn">Simpan</button>
              </form>
            </div>
          </div>

          ${shouldAutoOpenInitialAssets() ? `
            <div class="initial-skip-wrap">
              <button type="button" class="initial-skip-btn" data-action="skip-initial-assets">
                Lewati (Mulai dari Rp 0) &rarr;
              </button>
            </div>
          ` : ''}
        </article>
      </div>
    `;
  }

  function renderCashflow(opts = {}) {
    const root = document.getElementById('view-cashflow');

    const isInitialSelected = state.selectedMonthId === INITIAL_ASSETS_TAB_ID;
    if (!isInitialSelected && !state.months.some((m) => m.id === state.selectedMonthId)) {
      const curMonth = findCurrentCalendarMonth();
      state.selectedMonthId = (curMonth && curMonth.id)
        || (state.months.length ? state.months[state.months.length - 1].id : INITIAL_ASSETS_TAB_ID);
    }

    const isDesktopGrid = state.cashflowViewMode === 'grid' && window.innerWidth >= 900;
    const totalCols = state.months.length + 1;

    const prevGrid = root.querySelector('.cashflow-grid.multi-col');
    const prevScroll = prevGrid ? prevGrid.scrollLeft : null;

    let cardsHtml = '';
    if (isDesktopGrid) {
      cardsHtml = renderInitialAssetsCard() + state.months.map((m) => renderMonthCard(m)).join('');
    } else if (state.selectedMonthId === INITIAL_ASSETS_TAB_ID) {
      cardsHtml = renderInitialAssetsCard();
    } else {
      const selMonth = state.months.find((m) => m.id === state.selectedMonthId);
      cardsHtml = selMonth ? renderMonthCard(selMonth) : renderInitialAssetsCard();
    }

    root.innerHTML = `
      <div class="month-toolbar">
        <div class="month-pills" role="tablist" aria-label="Pilih Bulan">
          <button class="month-pill month-pill-initial ${!isDesktopGrid && state.selectedMonthId === INITIAL_ASSETS_TAB_ID ? 'active' : ''}"
            data-action="select-month" data-month-id="${INITIAL_ASSETS_TAB_ID}">
            Aset Awal
          </button>
          ${state.months.map((m) => `
            <button class="month-pill ${!isDesktopGrid && m.id === state.selectedMonthId ? 'active' : ''}"
              data-action="select-month" data-month-id="${escapeHtml(m.id)}">
              ${escapeHtml(m.label)}
            </button>
          `).join('')}
        </div>
        ${isDesktopGrid && totalCols > 3 ? `
          <div class="cf-scroll-nav">
            <button class="cf-scroll-btn" data-action="cf-scroll" data-dir="-1" aria-label="Geser ke kiri">&#8249;</button>
            <button class="cf-scroll-btn" data-action="cf-scroll" data-dir="1" aria-label="Geser ke kanan">&#8250;</button>
          </div>
        ` : ''}
        <div class="view-mode-toggle" aria-label="Mode tampilan">
          <button class="view-mode-btn ${state.cashflowViewMode === 'single' ? 'active' : ''}" data-action="set-cf-mode" data-mode="single">1 Bulan</button>
          <button class="view-mode-btn ${state.cashflowViewMode === 'grid' ? 'active' : ''}" data-action="set-cf-mode" data-mode="grid">Semua</button>
        </div>
        <button id="btn-add-month" class="btn-primary btn-add-month-inline" data-action="open-add-month">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="12" y1="14" x2="12" y2="18"/><line x1="10" y1="16" x2="14" y2="16"/></svg>
          <span>+ Bulan Baru</span>
        </button>
      </div>

      <div class="cashflow-grid ${isDesktopGrid ? 'multi-col' : ''}">
        ${cardsHtml}
      </div>
    `;

    if (isDesktopGrid) {
      const grid = root.querySelector('.cashflow-grid.multi-col');
      if (grid) {
        grid.style.scrollBehavior = 'auto';
        const targetId = opts && opts.focusMonthId ? opts.focusMonthId : (prevScroll === null ? state.selectedMonthId : null);
        if (targetId) {
          const card = grid.querySelector(`[data-month-card="${CSS.escape(targetId)}"]`);
          const col = card && card.closest('.month-column-wrap');
          if (col) {
            const left = col.getBoundingClientRect().left - grid.getBoundingClientRect().left + grid.scrollLeft;
            grid.scrollLeft = left;
          } else {
            grid.scrollLeft = grid.scrollWidth;
          }
        } else {
          grid.scrollLeft = prevScroll;
        }
        grid.style.scrollBehavior = '';
        updateCfScrollButtons(grid);
        grid.addEventListener('scroll', () => updateCfScrollButtons(grid), { passive: true });
      }
    } else {
      const activePill = root.querySelector('.month-pill.active');
      if (activePill && typeof activePill.scrollIntoView === 'function') {
        activePill.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' });
      }
    }
  }

  function updateCfScrollButtons(grid) {
    const root = document.getElementById('view-cashflow');
    const btns = root.querySelectorAll('.cf-scroll-btn');
    if (!btns.length) return;
    const max = grid.scrollWidth - grid.clientWidth - 2;
    btns.forEach((b) => {
      b.disabled = Number(b.dataset.dir) < 0 ? grid.scrollLeft <= 2 : grid.scrollLeft >= max;
    });
  }

  function scrollCashflowToMonth(monthId) {
    const grid = document.querySelector('#view-cashflow .cashflow-grid.multi-col');
    if (!grid) return false;
    const card = grid.querySelector(`[data-month-card="${CSS.escape(monthId)}"]`);
    const col = card && card.closest('.month-column-wrap');
    if (!col) return false;
    const left = col.getBoundingClientRect().left - grid.getBoundingClientRect().left + grid.scrollLeft;
    grid.scrollTo({ left, behavior: 'smooth' });
    col.classList.add('flash');
    setTimeout(() => col.classList.remove('flash'), 1200);
    return true;
  }

  function renderAnalytics() {
    const root = document.getElementById('view-analytics');
    const summary = computePortfolioSummary();
    const n = state.months.length || 1;

    // Aggregate top expense categories across all months (allocations + daily expenses)
    const expMap = new Map();
    state.months.forEach((m) => {
      m.allocations.forEach((it, idx) => {
        if (isInvestmentType(it.type)) return;
        const rawName = it.name.trim();
        let groupName = rawName;
        const low = rawName.toLowerCase();
        if (low.startsWith('biaya hidup')) groupName = 'Biaya Hidup';
        else if (low.startsWith('lain-lain')) groupName = 'Lain-lain';
        const prev = expMap.get(groupName) || { name: groupName, amount: 0, color: getCategoryColor(it, idx) };
        prev.amount += Number(it.amount) || 0;
        expMap.set(groupName, prev);
      });
      (Array.isArray(m.dailyExpenses) ? m.dailyExpenses : []).forEach((d) => {
        const cat = (d.category || 'Lainnya').trim();
        const prev = expMap.get(cat) || { name: cat, amount: 0, color: getDailyCategoryColor(cat) };
        prev.amount += Number(d.amount) || 0;
        expMap.set(cat, prev);
      });
    });
    const expensesSorted = Array.from(expMap.values())
      .filter((e) => e.amount > 0)
      .sort((a, b) => b.amount - a.amount);

    const avgIncome = summary.totalIncomeAll / n;
    const avgInvest = summary.totalInvestedAll / n;
    const avgExpense = summary.totalExpenseAll / n;

    root.innerHTML = `
      <div class="stack-md">
        <div class="analytics-kpis">
          <div class="stat-card">
            <div class="stat-label">Rata-rata Income</div>
            <div class="stat-value tabular">${escapeHtml(formatRpCompact(avgIncome))}</div>
            <div class="stat-sub">per bulan</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Rata-rata Investasi</div>
            <div class="stat-value blue tabular">${escapeHtml(formatRpCompact(avgInvest))}</div>
            <div class="stat-sub tabular">${escapeHtml(formatPct(summary.avgInvestRate))} dari income</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Rata-rata Pengeluaran</div>
            <div class="stat-value tabular">${escapeHtml(formatRpCompact(avgExpense))}</div>
            <div class="stat-sub">non-investasi</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Total Akumulasi</div>
            <div class="stat-value blue tabular">${escapeHtml(formatRpCompact(summary.totalPortfolio))}</div>
            <div class="stat-sub">${state.months.length} bulan tercatat</div>
          </div>
        </div>

        <section class="card chart-card">
          <div class="chart-header">
            <h2 class="section-title">Perbandingan Income, Pengeluaran &amp; Investasi</h2>
            <div class="chart-legend">
              ${(() => {
                const st = getChartStepForView('view-analytics', summary.monthlySeries.length);
                return st > 1 ? `<span class="chart-step-chip">Interval ${st} bln</span>` : '';
              })()}
              <span class="legend-item"><span class="legend-dot" style="background:#CBD5E1"></span>Income</span>
              <span class="legend-item"><span class="legend-dot" style="background:#64748B"></span>Pengeluaran</span>
              <span class="legend-item"><span class="legend-dot" style="background:#2563EB"></span>Investasi</span>
            </div>
          </div>
          <div class="chart-wrap">
            ${renderMonthlyComparisonSVG(summary.monthlySeries)}
          </div>
        </section>

        <section class="card">
          <div class="section-head">
            <h2 class="section-title">Rasio Investasi &amp; Tabungan per Bulan</h2>
            <span class="pct-chip">Target 20%</span>
          </div>
          <div class="bar-list">
            ${summary.monthlySeries.map((s) => {
              const pctNum = Math.min(100, Math.max(0, s.saveRate * 100));
              const fill = pctNum >= 20 ? '#2563EB' : '#60A5FA';
              return `
                <div class="bar-item">
                  <div class="bar-item-top">
                    <span class="bar-item-name">${escapeHtml(s.label)}</span>
                    <span class="bar-item-val tabular">${escapeHtml(formatRp(s.deposit))} • <strong>${escapeHtml(formatPct(s.saveRate))}</strong></span>
                  </div>
                  <div class="progress-track">
                    <div class="progress-fill" style="width:${pctNum.toFixed(1)}%;background:${fill}"></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <section class="card">
          <div class="section-head">
            <h2 class="section-title">Top Kategori Pengeluaran (Akumulasi)</h2>
            <span class="ledger-col-hint tabular">${escapeHtml(formatRp(summary.totalExpenseAll))}</span>
          </div>
          <div class="bar-list">
            ${expensesSorted.map((e) => {
              const ratio = summary.totalExpenseAll > 0 ? e.amount / summary.totalExpenseAll : 0;
              return `
                <div class="bar-item">
                  <div class="bar-item-top">
                    <span class="bar-item-name"><span class="row-dot" style="background:${e.color}"></span>${escapeHtml(e.name)}</span>
                    <span class="bar-item-val tabular">${escapeHtml(formatRp(e.amount))} (${escapeHtml(formatPct(ratio))})</span>
                  </div>
                  <div class="progress-track">
                    <div class="progress-fill" style="width:${(ratio * 100).toFixed(1)}%;background:${e.color}"></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;
  }

  function renderAuthCard() {
    const user = state.auth.user;
    const status = state.auth.syncStatus;

    let badgeClass = 'is-local';
    let badgeText = 'Mode Lokal';
    if (user) {
      if (status === 'syncing') {
        badgeClass = 'is-syncing';
        badgeText = 'Menyinkronkan...';
      } else if (status === 'synced') {
        badgeClass = 'is-synced';
        badgeText = 'Tersinkron Cloud';
      } else if (status === 'offline') {
        badgeClass = 'is-offline';
        badgeText = 'Offline (Antre Sync)';
      } else if (status === 'error') {
        badgeClass = 'is-error';
        badgeText = 'Gagal Sync';
      } else {
        badgeClass = 'is-synced';
        badgeText = 'Terhubung';
      }
    }

    if (user) {
      const meta = user.user_metadata || {};
      const displayName = meta.full_name || meta.name || (user.email ? user.email.split('@')[0] : 'Pengguna');
      const email = user.email || '';
      const avatarUrl = meta.avatar_url || meta.picture || '';
      const initial = String(displayName || 'U').trim().charAt(0).toUpperCase();
      const lastSync = formatSyncTime(state.auth.lastSyncedAt);

      return `
        <section class="card">
          <div class="section-head">
            <h2 class="section-title">Akun &amp; Sinkronisasi Cloud</h2>
            <span class="auth-status-badge ${badgeClass}">${escapeHtml(badgeText)}</span>
          </div>
          <div class="auth-profile-row">
            ${avatarUrl
              ? `<img class="auth-avatar" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(displayName)}" referrerpolicy="no-referrer" />`
              : `<span class="auth-avatar" aria-hidden="true">${escapeHtml(initial)}</span>`
            }
            <div class="auth-profile-info">
              <p class="auth-profile-name">${escapeHtml(displayName)}</p>
              <p class="auth-profile-email">${escapeHtml(email)}</p>
            </div>
          </div>
          <p class="auth-sync-meta">
            Data otomatis tersinkron secara realtime dan dilindungi RLS (hanya akun Anda yang dapat mengakses).${lastSync ? ` Terakhir sinkron: <strong>${escapeHtml(lastSync)}</strong>.` : ''}
          </p>
          <div class="auth-actions-row">
            <button class="btn-secondary" data-action="sync-cloud-now" ${status === 'syncing' || state.auth.busy ? 'disabled' : ''}>
              ${status === 'syncing' ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
            </button>
            <button class="btn-danger-soft" data-action="google-logout" ${state.auth.busy ? 'disabled' : ''}>
              Keluar (Logout)
            </button>
          </div>
        </section>
      `;
    }

    return `
      <section class="card">
        <div class="section-head">
          <h2 class="section-title">Akun &amp; Sinkronisasi Cloud</h2>
          <span class="auth-status-badge ${badgeClass}">${escapeHtml(badgeText)}</span>
        </div>
        <p style="margin:0 0 12px;color:var(--ink-secondary);font-size:13px;">
          Masuk dengan Google untuk menyimpan &amp; menyinkronkan data keuangan Anda secara realtime antar perangkat. Data lokal yang sudah Anda catat akan otomatis dimigrasi saat pertama kali login.
        </p>
        <button class="btn-google-login" data-action="google-login" ${state.auth.busy ? 'disabled' : ''}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
          </svg>
          <span>${state.auth.busy ? 'Menghubungkan ke Google...' : 'Masuk dengan Google'}</span>
        </button>
      </section>
    `;
  }

  function renderDataTab() {
    const root = document.getElementById('view-data');
    const storageBytes = new Blob([localStorage.getItem(STORAGE_KEY) || '']).size;
    const kb = (storageBytes / 1024).toFixed(1);

    root.innerHTML = `
      <div class="stack-md">
        ${renderAuthCard()}

        <section class="card">
          <div class="section-head">
            <h2 class="section-title">Penyimpanan Lokal &amp; PWA Offline</h2>
            <span class="status-badge-offline">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              Tersimpan Lokal
            </span>
          </div>
          <p style="margin:0 0 12px;color:var(--ink-secondary);font-size:13px;">
            Seluruh data arus kas (${state.months.length} bulan • ${kb} KB) disimpan 100% di memori perangkat Anda (<strong>offline</strong>) dan tetap aman tanpa koneksi internet.
          </p>
          ${state.deferredPrompt ? `
            <button class="btn-primary" data-action="install-pwa" style="width:100%;margin-bottom:10px">
              + Install Aplikasi ke Layar Utama HP
            </button>
          ` : ''}
          <div class="setting-row" style="flex-direction:column;align-items:flex-start;gap:4px;">
            <strong style="font-size:13px;color:var(--ink-primary)">Cara Install ke Layar Utama HP:</strong>
            <ol class="install-steps">
              <li><strong>Android (Chrome):</strong> Ketuk ikon menu ⋮ di pojok kanan atas &rarr; pilih <em>Tambahkan ke layar utama / Install app</em>.</li>
              <li><strong>iPhone (Safari):</strong> Ketuk tombol <em>Share</em> (ikon kotak panah atas) &rarr; pilih <em>Add to Home Screen</em>.</li>
            </ol>
          </div>
        </section>

        <section class="card">
          <div class="section-head">
            <h2 class="section-title">Sumber Kurs USD / IDR</h2>
            <span class="status-badge-offline">${escapeHtml(state.fx.source || 'Google Finance')}</span>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <h4 class="tabular">1 USD = ${state.fx.rate ? escapeHtml(formatRp(state.fx.rate)) : 'Memuat...'}</h4>
              <p>Otomatis diperbarui tiap 5 menit dari Google Finance (cadangan otomatis jika offline).</p>
            </div>
            <button class="btn-secondary" data-action="refresh-fx">Perbarui</button>
          </div>
        </section>

        <section class="card">
          <div class="section-head">
            <h2 class="section-title">Backup &amp; Ekspor Data</h2>
          </div>
          <div class="settings-group">
            <div class="setting-row">
              <div class="setting-info">
                <h4>Export Backup (JSON)</h4>
                <p>Simpan seluruh data untuk dipindahkan ke HP lain.</p>
              </div>
              <button class="btn-secondary" data-action="export-json">Export JSON</button>
            </div>
            <div class="setting-row">
              <div class="setting-info">
                <h4>Import Backup (JSON)</h4>
                <p>Pulihkan data dari file backup JSON sebelumnya.</p>
              </div>
              <button class="btn-secondary" data-action="trigger-import">Import</button>
              <input id="import-file-input" type="file" accept="application/json,.json" hidden />
            </div>
            <div class="setting-row">
              <div class="setting-info">
                <h4>Export Spreadsheet (CSV)</h4>
                <p>Buka kembali di Microsoft Excel atau Google Sheets.</p>
              </div>
              <button class="btn-secondary" data-action="export-csv">Export CSV</button>
            </div>
            <div class="setting-row">
              <div class="setting-info">
                <h4>Reset ke Data Contoh</h4>
                <p>Kembalikan ke 1 bulan data contoh awal.</p>
              </div>
              <button class="btn-danger-soft" data-action="reset-seed">Reset Data</button>
            </div>
          </div>
        </section>
      </div>
    `;

    const fileInput = document.getElementById('import-file-input');
    if (fileInput) {
      fileInput.addEventListener('change', handleImportFile);
    }
  }

  function renderAll(opts = {}) {
    try {
      if (state.activeTab !== 'asset-detail') {
        sessionStorage.setItem('my_cashflow_active_tab', state.activeTab);
      }
    } catch (err) {
      // ignore storage errors
    }
    renderHeaderMeta();

    const appShell = document.querySelector('.app-shell');
    if (appShell) {
      appShell.dataset.activeTab = state.activeTab;
    }

    // Update active tab visibility & nav buttons
    const navTab = state.activeTab === 'asset-detail' ? 'overview' : state.activeTab;
    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === 'view-' + state.activeTab);
    });
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === navTab);
    });

    if (state.activeTab === 'overview') renderOverview();
    if (state.activeTab === 'asset-detail' && window.AssetDetailUI) window.AssetDetailUI.render();
    if (state.activeTab === 'cashflow') renderCashflow(opts);
    if (state.activeTab === 'analytics') renderAnalytics();
    if (state.activeTab === 'data') renderDataTab();
  }

  // ==========================================================================
  // Bottom Sheet Modals
  // ==========================================================================

  function openModal(html) {
    const backdrop = document.getElementById('modal-backdrop');
    const content = document.getElementById('modal-content');
    const shell = document.querySelector('.app-shell');
    content.innerHTML = html;
    backdrop.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (shell) shell.style.overflow = 'hidden';
  }

  function closeModal() {
    const backdrop = document.getElementById('modal-backdrop');
    const shell = document.querySelector('.app-shell');
    backdrop.classList.remove('open');
    document.body.style.overflow = '';
    if (shell) shell.style.overflow = '';
  }

  const ALLOC_NAME_PRESETS = {
    investment: ['Bonds', 'BTC', 'Gold', 'RDPU', 'Saham ID', 'US ETF', 'US Stock'],
    emergency: ['Dana Darurat', 'USD Cash']
  };
  const ALL_ALLOC_PRESET_NAMES = Object.values(ALLOC_NAME_PRESETS).flat();

  function bindMathOpButtons(inputEl, onUpdate) {
    if (!inputEl) return;
    const row = inputEl.closest('.amount-input-row');
    if (!row) return;
    row.querySelectorAll('[data-math-op]').forEach((btn) => {
      const applyOp = () => {
        const op = btn.dataset.mathOp;
        const cur = inputEl.value.trim();
        if (!cur) {
          if (op === '-') inputEl.value = '-';
        } else if (/[+-]$/.test(cur)) {
          inputEl.value = cur.slice(0, -1) + op;
        } else {
          inputEl.value = cur + op;
        }
        inputEl.focus();
        const len = inputEl.value.length;
        try { inputEl.setSelectionRange(len, len); } catch (_) {}
        if (typeof onUpdate === 'function') onUpdate();
      };
      // Prevent blur on pointerdown so the phone's numeric keyboard stays open
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        applyOp();
      });
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          applyOp();
        }
      });
    });
  }

  function openItemEditor(monthId, section, itemId = null) {
    const isInitialAsset = monthId === INITIAL_ASSETS_TAB_ID;
    const month = isInitialAsset ? null : state.months.find((m) => m.id === monthId);
    if (!isInitialAsset && !month) return;
    if (isInitialAsset && !state.initialAssets) {
      state.initialAssets = createDefaultInitialAssets();
    }
    const targetList = isInitialAsset ? state.initialAssets.assets : month[section];
    const isAlloc = isInitialAsset || section === 'allocations';
    const existing = itemId ? targetList.find((i) => i.id === itemId) : null;

    const title = isInitialAsset
      ? (existing ? 'Edit Pos Aset Awal' : 'Tambah Pos Aset Awal')
      : (existing
          ? `Edit Pos ${isAlloc ? 'Alokasi Dana' : 'Income'}`
          : `Tambah Pos ${isAlloc ? 'Alokasi Dana' : 'Income'}`);

    const initialType = isInitialAsset
      ? (existing && existing.type === 'emergency' ? 'emergency' : 'investment')
      : (existing ? (existing.type || 'expense') : 'expense');
    const initialAmount = existing ? String(existing.amount) : '';
    const initialName = existing ? (existing.name || '') : '';

    const getNamePlaceholder = (type) => {
      if (!isAlloc) return 'Contoh: Gaji Bulanan, Bonus, Side';
      if (type === 'emergency') return 'Ketik nama pos dana darurat kustom...';
      if (type === 'investment') return 'Ketik nama pos investasi kustom...';
      return 'Contoh: Biaya Hidup, Tempat Tinggal, Lifestyle & Hobi';
    };

    const getSubmitBtnClass = (type) => {
      if (!isAlloc) return 'btn-primary';
      if (type === 'investment') return 'btn-primary is-cat-investment';
      if (type === 'emergency') return 'btn-primary is-cat-emergency';
      return 'btn-primary is-cat-expense';
    };

    openModal(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h3 class="sheet-title">${escapeHtml(title)}</h3>
        <button class="icon-btn" data-action="close-modal" aria-label="Tutup">&times;</button>
      </div>
      <form id="item-editor-form" class="form-stack">
        ${isAlloc ? `
          <div class="field">
            <label>${isInitialAsset ? 'Kategori Aset' : 'Kategori Alokasi'}</label>
            <div class="segmented" id="f-type-group">
              ${isInitialAsset ? `
                <button type="button" class="seg-btn ${initialType === 'investment' ? 'active' : ''}" data-type-val="investment">Investasi</button>
                <button type="button" class="seg-btn ${initialType === 'emergency' ? 'active' : ''}" data-type-val="emergency">Dana Darurat</button>
              ` : `
                <button type="button" class="seg-btn ${initialType === 'expense' ? 'active' : ''}" data-type-val="expense">Pengeluaran</button>
                <button type="button" class="seg-btn ${initialType === 'emergency' ? 'active' : ''}" data-type-val="emergency">Dana Darurat</button>
                <button type="button" class="seg-btn ${initialType === 'investment' ? 'active' : ''}" data-type-val="investment">Investasi</button>
              `}
            </div>
            <input type="hidden" id="f-type" value="${escapeHtml(initialType)}" />
          </div>
        ` : ''}

        <div class="field">
          <label for="f-name">Nama Pos</label>
          ${isAlloc ? `<div class="preset-chips" id="f-name-presets" hidden></div>` : ''}
          <input id="f-name" class="input-control${isAlloc ? ' preset-custom-input' : ''}" type="text"
            placeholder="${escapeHtml(getNamePlaceholder(initialType))}"
            value="${escapeHtml(initialName)}" />
        </div>

        <div class="field">
          <label for="f-amount">Nominal (Rp) — mendukung hitung cepat (+ / -)</label>
          <div class="amount-input-row">
            <input id="f-amount" class="input-control tabular" type="text" inputmode="numeric"
              placeholder="Contoh: 1500000 atau 500000-300000"
              value="${escapeHtml(initialAmount)}" />
            <div class="math-op-group">
              <button type="button" class="math-op-btn is-plus" data-math-op="+" aria-label="Tambah (+)">+</button>
              <button type="button" class="math-op-btn is-minus" data-math-op="-" aria-label="Kurang (-)">&minus;</button>
            </div>
          </div>
          <div class="math-preview">
            <span>Hasil tersimpan:</span>
            <strong id="f-amount-preview" class="tabular">${escapeHtml(formatRp(existing ? existing.amount : 0))}</strong>
          </div>
          <div class="quick-chips">
            <button type="button" class="quick-chip" data-quick-add="50000">+50rb</button>
            <button type="button" class="quick-chip" data-quick-add="100000">+100rb</button>
            <button type="button" class="quick-chip" data-quick-add="250000">+250rb</button>
            <button type="button" class="quick-chip" data-quick-add="500000">+500rb</button>
            <button type="button" class="quick-chip" data-quick-add="1000000">+1jt</button>
            <button type="button" class="quick-chip" data-quick-set="0">Rp 0</button>
          </div>
        </div>

        <div class="field">
          <label for="f-note">Catatan (opsional)</label>
          <input id="f-note" class="input-control" type="text"
            placeholder="Misal: rincian transaksi atau keterangan"
            value="${escapeHtml(existing ? (existing.note || '') : '')}" />
        </div>

        <div class="sheet-footer">
          ${existing ? `<button type="button" class="btn-danger-soft" id="btn-delete-item">Hapus</button>` : ''}
          <button type="submit" id="btn-submit-item" class="${getSubmitBtnClass(initialType)}">Simpan Perubahan</button>
        </div>
      </form>
    `);

    const nameInput = document.getElementById('f-name');
    const amountInput = document.getElementById('f-amount');
    const previewEl = document.getElementById('f-amount-preview');
    const submitBtn = document.getElementById('btn-submit-item');
    const presetsWrap = document.getElementById('f-name-presets');
    const typeInput = document.getElementById('f-type');

    let selectedPreset = null; // preset string, '__other__', or null

    const syncPresetChipsUi = () => {
      if (!presetsWrap) return;
      presetsWrap.querySelectorAll('[data-preset-val]').forEach((chip) => {
        chip.classList.toggle('active', chip.dataset.presetVal === selectedPreset);
      });
    };

    const renderPresetChipsForType = (type) => {
      if (!presetsWrap) return;
      const presets = ALLOC_NAME_PRESETS[type] || [];
      presetsWrap.classList.toggle('is-emergency', type === 'emergency');
      presetsWrap.innerHTML = [
        ...presets.map((preset) => `<button type="button" class="preset-chip" data-preset-val="${escapeHtml(preset)}">${escapeHtml(preset)}</button>`),
        '<button type="button" class="preset-chip" data-preset-val="__other__">Lainnya</button>'
      ].join('');

      presetsWrap.querySelectorAll('[data-preset-val]').forEach((chip) => {
        chip.addEventListener('click', () => {
          const val = chip.dataset.presetVal;
          selectedPreset = val;
          syncPresetChipsUi();
          if (val === '__other__') {
            const curTrim = nameInput.value.trim();
            if (ALL_ALLOC_PRESET_NAMES.some((p) => p.toLowerCase() === curTrim.toLowerCase())) {
              nameInput.value = '';
            }
            nameInput.hidden = false;
            nameInput.focus();
          } else {
            nameInput.value = val;
            nameInput.hidden = true;
          }
        });
      });
    };

    const syncAllocCategoryUi = (type, { isInitial = false } = {}) => {
      if (!isAlloc) return;
      if (submitBtn) submitBtn.className = getSubmitBtnClass(type);
      nameInput.placeholder = getNamePlaceholder(type);

      const presets = ALLOC_NAME_PRESETS[type];
      if (presets && presets.length) {
        renderPresetChipsForType(type);
        if (presetsWrap) presetsWrap.hidden = false;
        nameInput.classList.add('preset-custom-input');
        const trimmed = nameInput.value.trim();
        const matched = presets.find((p) => p.toLowerCase() === trimmed.toLowerCase());
        const isOtherCatPreset = ALL_ALLOC_PRESET_NAMES.some((p) => p.toLowerCase() === trimmed.toLowerCase());
        if (matched) {
          selectedPreset = matched;
          nameInput.value = matched;
          nameInput.hidden = true;
        } else if (trimmed && !isOtherCatPreset && (isInitial || selectedPreset === '__other__')) {
          selectedPreset = '__other__';
          nameInput.hidden = false;
        } else {
          if (!isInitial && isOtherCatPreset) nameInput.value = '';
          selectedPreset = null;
          nameInput.hidden = true;
        }
        syncPresetChipsUi();
      } else {
        if (presetsWrap) presetsWrap.hidden = true;
        nameInput.classList.remove('preset-custom-input');
        if (!isInitial && selectedPreset && selectedPreset !== '__other__') {
          nameInput.value = '';
        }
        selectedPreset = null;
        nameInput.hidden = false;
      }
    };

    if (isAlloc) {
      syncAllocCategoryUi(initialType, { isInitial: true });
    }

    const updatePreview = () => {
      const val = parseAmountExpression(amountInput.value);
      if (isNaN(val)) {
        previewEl.textContent = 'Format angka tidak valid';
        previewEl.style.color = 'var(--danger)';
      } else {
        previewEl.textContent = formatRp(val);
        previewEl.style.color = 'var(--blue-primary)';
      }
    };
    amountInput.addEventListener('input', updatePreview);
    bindMathOpButtons(amountInput, updatePreview);

    document.querySelectorAll('[data-quick-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cur = parseAmountExpression(amountInput.value);
        const base = isNaN(cur) ? 0 : cur;
        amountInput.value = String(base + Number(btn.dataset.quickAdd));
        updatePreview();
      });
    });

    document.querySelectorAll('[data-quick-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        amountInput.value = btn.dataset.quickSet;
        updatePreview();
      });
    });

    document.querySelectorAll('[data-type-val]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextType = btn.dataset.typeVal;
        document.querySelectorAll('[data-type-val]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        if (typeInput) typeInput.value = nextType;
        syncAllocCategoryUi(nextType);
      });
    });

    const delBtn = document.getElementById('btn-delete-item');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        if (isInitialAsset) {
          state.initialAssets.assets = state.initialAssets.assets.filter((i) => i.id !== itemId);
        } else {
          month[section] = month[section].filter((i) => i.id !== itemId);
        }
        saveState();
        closeModal();
        renderAll();
        showToast(isInitialAsset ? 'Aset awal berhasil dihapus' : 'Pos berhasil dihapus');
      });
    }

    document.getElementById('item-editor-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const currentType = isAlloc && typeInput ? typeInput.value : null;
      const safeType = isInitialAsset
        ? (currentType === 'emergency' ? 'emergency' : 'investment')
        : currentType;
      const hasPresets = Boolean(isAlloc && safeType && ALLOC_NAME_PRESETS[safeType]);
      const name = (hasPresets && selectedPreset && selectedPreset !== '__other__')
        ? selectedPreset
        : nameInput.value.trim();
      const amount = parseAmountExpression(amountInput.value);
      const note = document.getElementById('f-note').value.trim();
      if (!name) {
        const emptyMsg = safeType === 'investment'
          ? 'Pilih atau isi nama pos investasi terlebih dahulu'
          : (safeType === 'emergency'
            ? 'Pilih atau isi nama pos dana darurat terlebih dahulu'
            : 'Nama pos wajib diisi');
        showToast(emptyMsg);
        if (!nameInput.hidden) nameInput.focus();
        return;
      }
      if (isNaN(amount)) {
        showToast('Periksa kembali format nominal');
        return;
      }

      if (existing) {
        existing.name = name;
        existing.amount = amount;
        existing.note = note;
        if (isAlloc) existing.type = safeType;
        showToast(isInitialAsset ? 'Aset awal diperbarui' : 'Pos diperbarui');
      } else {
        const newItem = { id: uid(), name, amount, note };
        if (isAlloc) newItem.type = safeType;
        targetList.push(newItem);
        showToast(isInitialAsset ? 'Aset awal ditambahkan' : 'Pos baru ditambahkan');
      }
      saveState();
      closeModal();
      renderAll();
    });

    if (!nameInput.hidden) {
      setTimeout(() => nameInput.focus(), 60);
    }
  }

  const WHEEL_ITEM_H = 42;

  function resolveMonthYear(m) {
    const now = new Date();
    let monthNum = Number(m && m.month);
    let yearNum = Number(m && m.year);
    if ((!monthNum || monthNum < 1 || monthNum > 12 || !yearNum) && m && m.label) {
      const upper = String(m.label).toUpperCase();
      const foundM = MONTH_NAMES.findIndex((mn) => upper.includes(mn));
      if (foundM >= 0 && (!monthNum || monthNum < 1 || monthNum > 12)) monthNum = foundM + 1;
      const yMatch = upper.match(/\b(20\d{2})\b/);
      if (yMatch && !yearNum) yearNum = Number(yMatch[1]);
    }
    if (!monthNum || monthNum < 1 || monthNum > 12) monthNum = now.getMonth() + 1;
    if (!yearNum || yearNum < 2000 || yearNum > 2100) yearNum = now.getFullYear();
    return { month: monthNum, year: yearNum };
  }

  function sortMonthsChronologically() {
    state.months.sort((a, b) => {
      const ra = resolveMonthYear(a);
      const rb = resolveMonthYear(b);
      return (ra.year - rb.year) || (ra.month - rb.month);
    });
  }

  function isMonthYearTaken(monthNum, yearNum, excludeId = null) {
    const targetLabel = `${MONTH_NAMES[monthNum - 1]} ${yearNum}`;
    return state.months.some((m) => {
      if (excludeId && m.id === excludeId) return false;
      return String(m.label || '').trim().toUpperCase() === targetLabel;
    });
  }

  function findNextAvailableMonthYear(startMonth, startYear, excludeId = null) {
    let m = startMonth;
    let y = startYear;
    for (let i = 0; i < 240; i++) {
      if (!isMonthYearTaken(m, y, excludeId)) return { month: m, year: y };
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return { month: startMonth, year: startYear };
  }

  function getCalendarYearsList(focusYear) {
    const nowY = new Date().getFullYear();
    let minY = Math.min(2020, nowY - 5, focusYear - 2);
    let maxY = Math.max(2045, nowY + 15, focusYear + 5);
    state.months.forEach((m) => {
      const ry = resolveMonthYear(m).year;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
    });
    const list = [];
    for (let y = minY; y <= maxY; y++) list.push(y);
    return list;
  }

  function renderMonthYearWheelHtml(years) {
    return `
      <div class="wheel-field">
        <div class="wheel-field-top">
          <span class="wheel-field-label">Pilih Bulan &amp; Tahun</span>
          <span id="wheel-selected-badge" class="wheel-selected-badge tabular"></span>
        </div>
        <div class="wheel-picker-box">
          <div class="wheel-col-headers">
            <span>BULAN</span>
            <span>TAHUN</span>
          </div>
          <div class="wheel-drum">
            <div class="wheel-highlight" aria-hidden="true"></div>
            <div class="wheel-mask top" aria-hidden="true"></div>
            <div class="wheel-mask bottom" aria-hidden="true"></div>

            <div id="wheel-col-month" class="wheel-col" role="listbox" tabindex="0" aria-label="Gulir pilihan bulan">
              <div class="wheel-spacer"></div>
              ${MONTH_NAMES.map((mn, idx) => `
                <div class="wheel-item" role="option" data-idx="${idx}" data-val="${idx + 1}">${mn}</div>
              `).join('')}
              <div class="wheel-spacer"></div>
            </div>

            <div class="wheel-divider" aria-hidden="true"></div>

            <div id="wheel-col-year" class="wheel-col wheel-col-year" role="listbox" tabindex="0" aria-label="Gulir pilihan tahun">
              <div class="wheel-spacer"></div>
              ${years.map((yr, idx) => `
                <div class="wheel-item tabular" role="option" data-idx="${idx}" data-val="${yr}">${yr}</div>
              `).join('')}
              <div class="wheel-spacer"></div>
            </div>
          </div>
        </div>
        <div class="wheel-footer-meta">
          <span class="wheel-hint">Gulir ke atas/bawah atau ketuk untuk memilih</span>
          <span id="wheel-dup-warn" class="wheel-dup-warn" hidden>Sudah tercatat</span>
        </div>
      </div>
    `;
  }

  function setupMonthYearWheel({ years, initialMonth, initialYear, excludeMonthId = null }) {
    const monthCol = document.getElementById('wheel-col-month');
    const yearCol = document.getElementById('wheel-col-year');
    const badgeEl = document.getElementById('wheel-selected-badge');
    const warnEl = document.getElementById('wheel-dup-warn');

    const monthItems = Array.from(monthCol.querySelectorAll('.wheel-item'));
    const yearItems = Array.from(yearCol.querySelectorAll('.wheel-item'));

    let curMonthIdx = Math.max(0, Math.min(11, (Number(initialMonth) || 1) - 1));
    let curYearIdx = Math.max(0, years.indexOf(Number(initialYear)));
    if (curYearIdx < 0) curYearIdx = 0;

    function clampIdx(v, max) {
      return Math.max(0, Math.min(max, v));
    }

    function applyVisualClasses(items, activeIdx) {
      items.forEach((el, i) => {
        const diff = Math.abs(i - activeIdx);
        el.classList.toggle('is-selected', diff === 0);
        el.classList.toggle('is-near', diff === 1);
        el.setAttribute('aria-selected', diff === 0 ? 'true' : 'false');
      });
    }

    function updateReadout() {
      const mNum = curMonthIdx + 1;
      const yNum = years[curYearIdx];
      const label = `${MONTH_NAMES[curMonthIdx]} ${yNum}`;
      if (badgeEl) badgeEl.textContent = label;
      const taken = isMonthYearTaken(mNum, yNum, excludeMonthId);
      if (warnEl) warnEl.hidden = !taken;
      if (badgeEl) badgeEl.classList.toggle('is-taken', taken);
    }

    function bindColumn(col, items, getIdx, setIdx) {
      const maxIdx = items.length - 1;
      let targetIdx = getIdx();
      let wheelAnimTimer = null;
      let lastWheelAt = 0;

      col.addEventListener('scroll', () => {
        const idx = clampIdx(Math.round(col.scrollTop / WHEEL_ITEM_H), maxIdx);
        if (idx !== getIdx()) {
          setIdx(idx);
          applyVisualClasses(items, idx);
          updateReadout();
        }
        if (!wheelAnimTimer) targetIdx = idx;
      }, { passive: true });

      // Click any row above/below center to snap it into selection
      let pointerDragged = false;
      col.addEventListener('click', (e) => {
        if (pointerDragged) {
          pointerDragged = false;
          return;
        }
        const item = e.target.closest('.wheel-item');
        if (!item) return;
        const idx = clampIdx(Number(item.dataset.idx), maxIdx);
        targetIdx = idx;
        col.scrollTo({ top: idx * WHEEL_ITEM_H, behavior: 'smooth' });
      });

      // Mouse drag support on desktop/laptop
      col.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        pointerDragged = false;
        const startY = e.clientY;
        const startScroll = col.scrollTop;
        col.classList.add('is-dragging');
        e.preventDefault();

        const onMove = (ev) => {
          const dy = ev.clientY - startY;
          if (Math.abs(dy) > 4) pointerDragged = true;
          col.scrollTop = startScroll - dy;
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          col.classList.remove('is-dragging');
          const idx = clampIdx(Math.round(col.scrollTop / WHEEL_ITEM_H), maxIdx);
          targetIdx = idx;
          col.scrollTo({ top: idx * WHEEL_ITEM_H, behavior: 'smooth' });
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      // Discrete notched mouse-wheel steps cleanly 1 item per notch; trackpad glides natively
      col.addEventListener('wheel', (e) => {
        const now = Date.now();
        const isNotchedMouse = e.deltaMode === 1 || (Math.abs(e.deltaY) >= 80 && (now - lastWheelAt > 45));
        lastWheelAt = now;
        if (!isNotchedMouse) return;
        e.preventDefault();
        const dir = e.deltaY > 0 ? 1 : -1;
        const base = wheelAnimTimer ? targetIdx : getIdx();
        targetIdx = clampIdx(base + dir, maxIdx);
        clearTimeout(wheelAnimTimer);
        wheelAnimTimer = setTimeout(() => { wheelAnimTimer = null; }, 260);
        col.scrollTo({ top: targetIdx * WHEEL_ITEM_H, behavior: 'smooth' });
      }, { passive: false });

      // Keyboard Up/Down accessibility
      col.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        targetIdx = clampIdx(getIdx() + dir, maxIdx);
        col.scrollTo({ top: targetIdx * WHEEL_ITEM_H, behavior: 'smooth' });
      });
    }

    bindColumn(monthCol, monthItems, () => curMonthIdx, (v) => { curMonthIdx = v; });
    bindColumn(yearCol, yearItems, () => curYearIdx, (v) => { curYearIdx = v; });

    function jumpInstant() {
      monthCol.scrollTop = curMonthIdx * WHEEL_ITEM_H;
      yearCol.scrollTop = curYearIdx * WHEEL_ITEM_H;
      applyVisualClasses(monthItems, curMonthIdx);
      applyVisualClasses(yearItems, curYearIdx);
      updateReadout();
    }

    jumpInstant();
    requestAnimationFrame(jumpInstant);

    return {
      getSelection() {
        const mNum = curMonthIdx + 1;
        const yNum = years[curYearIdx];
        return {
          month: mNum,
          year: yNum,
          label: `${MONTH_NAMES[curMonthIdx]} ${yNum}`
        };
      }
    };
  }

  function openAddMonthModal() {
    const last = state.months[state.months.length - 1];
    const now = new Date();
    let startM = now.getMonth() + 1;
    let startY = now.getFullYear();
    if (last) {
      const rl = resolveMonthYear(last);
      startM = rl.month === 12 ? 1 : rl.month + 1;
      startY = rl.month === 12 ? rl.year + 1 : rl.year;
    }
    const suggested = findNextAvailableMonthYear(startM, startY);
    const years = getCalendarYearsList(suggested.year);

    openModal(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h3 class="sheet-title">Tambah Bulan Baru</h3>
        <button class="icon-btn" data-action="close-modal" aria-label="Tutup">&times;</button>
      </div>
      <form id="add-month-form" class="form-stack">
        ${renderMonthYearWheelHtml(years)}

        <label class="checkbox-row">
          <input type="checkbox" id="m-copy-template" checked />
          <span>Salin daftar pos dari bulan terakhir (${escapeHtml(last ? last.label : 'template')})</span>
        </label>

        <label class="checkbox-row">
          <input type="checkbox" id="m-copy-amounts" />
          <span>Ikut salin nominal angkanya (default Rp 0)</span>
        </label>

        <div class="sheet-footer">
          <button type="button" class="btn-secondary" data-action="close-modal">Batal</button>
          <button type="submit" class="btn-primary">+ Buat Bulan</button>
        </div>
      </form>
    `);

    const wheel = setupMonthYearWheel({
      years,
      initialMonth: suggested.month,
      initialYear: suggested.year
    });

    document.getElementById('add-month-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const { month: mNum, year: yNum, label } = wheel.getSelection();
      if (isMonthYearTaken(mNum, yNum)) {
        showToast(`${label} sudah tercatat`);
        return;
      }
      const copyTpl = document.getElementById('m-copy-template').checked;
      const copyAmt = document.getElementById('m-copy-amounts').checked;

      const newId = `${yNum}-${String(mNum).padStart(2, '0')}_${Date.now().toString(36).slice(-3)}`;
      let income = [
        { id: uid(), name: 'Gaji Bulanan', amount: 0, note: '' },
        { id: uid(), name: 'Bonus', amount: 0, note: '' },
        { id: uid(), name: 'Side', amount: 0, note: '' }
      ];
      let allocations = [
        { id: uid(), name: 'Tempat Tinggal', amount: 0, type: 'expense', note: '' },
        { id: uid(), name: 'Lifestyle & Hobi', amount: 0, type: 'expense', note: '' },
        { id: uid(), name: 'Dana Darurat', amount: 0, type: 'emergency', note: '' },
        { id: uid(), name: 'USD Cash', amount: 0, type: 'emergency', note: '' },
        { id: uid(), name: 'US ETF', amount: 0, type: 'investment', note: '' },
        { id: uid(), name: 'Saham ID', amount: 0, type: 'investment', note: '' },
        { id: uid(), name: 'BTC', amount: 200000, type: 'investment', note: '' }
      ];

      if (copyTpl && last) {
        income = last.income
          .filter((it) => it.amount >= 0)
          .map((it) => ({ id: uid(), name: it.name, amount: copyAmt ? it.amount : 0, note: '' }));
        allocations = last.allocations.map((it) => ({
          id: uid(),
          name: normalizeLegacyLabel(it.name),
          amount: copyAmt ? it.amount : 0,
          type: it.type,
          note: ''
        }));
      }

      state.months.push({ id: newId, label, year: yNum, month: mNum, income, allocations, dailyExpenses: [] });
      sortMonthsChronologically();
      state.selectedMonthId = newId;
      state.activeTab = 'cashflow';
      saveState();
      closeModal();
      renderAll();
      scrollCashflowToMonth(newId);
      showToast(`${label} ditambahkan`);
    });
  }

  function openDailyExpenseEditor(monthId, dailyId = null) {
    const month = state.months.find((m) => m.id === monthId);
    if (!month) return;
    if (!Array.isArray(month.dailyExpenses)) month.dailyExpenses = [];
    const existing = dailyId ? month.dailyExpenses.find((d) => d.id === dailyId) : null;

    const initialDate = existing ? existing.date : getDefaultDailyDate(month);
    const initialCategory = existing ? (existing.category || 'Makanan') : 'Makanan';
    const initialAmount = existing ? String(existing.amount) : '';
    const initialNote = existing ? (existing.note || '') : '';
    const met = computeMonthMetrics(month);
    const availableBeforeThis = met.netCash + (existing ? (Number(existing.amount) || 0) : 0);

    openModal(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h3 class="sheet-title">${existing ? 'Edit Pengeluaran Harian' : 'Tambah Pengeluaran Harian'}</h3>
        <button class="icon-btn" data-action="close-modal" aria-label="Tutup">&times;</button>
      </div>
      <form id="daily-editor-form" class="form-stack">
        <div class="field">
          <label for="d-date">Tanggal</label>
          <input id="d-date" class="input-control tabular" type="date" required value="${escapeHtml(initialDate)}" />
        </div>

        <div class="field">
          <label for="d-category">Kategori</label>
          <div class="cat-chips-grid" id="d-cat-chips" style="margin-bottom:8px;">
            ${DAILY_CATEGORIES.map((cat) => `
              <button type="button" class="cat-chip ${cat.toLowerCase() === initialCategory.toLowerCase() ? 'active' : ''}" data-cat-pick="${escapeHtml(cat)}">${escapeHtml(cat)}</button>
            `).join('')}
          </div>
          <input id="d-category" class="input-control" type="text" required
            placeholder="Pilih di atas atau ketik kategori sendiri"
            value="${escapeHtml(initialCategory)}" />
        </div>

        <div class="field">
          <label for="d-amount">Nominal (Rp) — otomatis memotong Sisa Kas</label>
          <div class="amount-input-row">
            <input id="d-amount" class="input-control tabular" type="text" inputmode="numeric" required
              placeholder="Contoh: 25000 atau 15000+10000"
              value="${escapeHtml(initialAmount)}" />
            <div class="math-op-group">
              <button type="button" class="math-op-btn is-plus" data-math-op="+" aria-label="Tambah (+)">+</button>
              <button type="button" class="math-op-btn is-minus" data-math-op="-" aria-label="Kurang (-)">&minus;</button>
            </div>
          </div>
          <div class="math-preview">
            <span>Sisa Kas setelah ini:</span>
            <strong id="d-sisa-preview" class="tabular">${escapeHtml(formatRp(availableBeforeThis - (existing ? (Number(existing.amount) || 0) : 0)))}</strong>
          </div>
          <div class="quick-chips">
            <button type="button" class="quick-chip" data-d-add="5000">+5rb</button>
            <button type="button" class="quick-chip" data-d-add="10000">+10rb</button>
            <button type="button" class="quick-chip" data-d-add="15000">+15rb</button>
            <button type="button" class="quick-chip" data-d-add="20000">+20rb</button>
            <button type="button" class="quick-chip" data-d-add="50000">+50rb</button>
            <button type="button" class="quick-chip" data-d-add="100000">+100rb</button>
          </div>
        </div>

        <div class="field">
          <label for="d-note">Catatan (opsional)</label>
          <input id="d-note" class="input-control" type="text"
            placeholder="Misal: Makan siang, Pertamax, Kopi"
            value="${escapeHtml(initialNote)}" />
        </div>

        <div class="sheet-footer">
          ${existing ? `<button type="button" class="btn-danger-soft" id="btn-delete-daily">Hapus</button>` : ''}
          <button type="submit" class="btn-primary">${existing ? 'Simpan Perubahan' : 'Simpan Pengeluaran'}</button>
        </div>
      </form>
    `);

    const catInput = document.getElementById('d-category');
    const amountInput = document.getElementById('d-amount');
    const sisaPreview = document.getElementById('d-sisa-preview');

    const syncCatChips = () => {
      const cur = catInput.value.trim().toLowerCase();
      document.querySelectorAll('[data-cat-pick]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.catPick.toLowerCase() === cur);
      });
    };

    document.querySelectorAll('[data-cat-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        catInput.value = btn.dataset.catPick;
        syncCatChips();
      });
    });
    catInput.addEventListener('input', syncCatChips);

    const updateSisaPreview = () => {
      const val = parseAmountExpression(amountInput.value);
      if (isNaN(val) || val < 0) {
        sisaPreview.textContent = 'Format angka tidak valid';
        sisaPreview.style.color = 'var(--danger)';
        return;
      }
      const nextSisa = availableBeforeThis - val;
      sisaPreview.textContent = formatRp(nextSisa);
      sisaPreview.style.color = nextSisa < 0 ? 'var(--danger)' : (nextSisa > 0 ? 'var(--success)' : 'var(--blue-primary)');
    };
    amountInput.addEventListener('input', updateSisaPreview);
    bindMathOpButtons(amountInput, updateSisaPreview);
    updateSisaPreview();

    document.querySelectorAll('[data-d-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cur = parseAmountExpression(amountInput.value);
        const base = isNaN(cur) || cur < 0 ? 0 : cur;
        amountInput.value = String(base + Number(btn.dataset.dAdd));
        updateSisaPreview();
      });
    });

    const delBtn = document.getElementById('btn-delete-daily');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        month.dailyExpenses = month.dailyExpenses.filter((d) => d.id !== dailyId);
        saveState();
        closeModal();
        renderAll();
        showToast('Pengeluaran dihapus & Sisa Kas diperbarui');
      });
    }

    document.getElementById('daily-editor-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const date = document.getElementById('d-date').value;
      const category = catInput.value.trim() || 'Lainnya';
      const amount = parseAmountExpression(amountInput.value);
      const note = document.getElementById('d-note').value.trim();

      if (!date) return showToast('Pilih tanggal terlebih dahulu');
      if (isNaN(amount) || amount <= 0) return showToast('Masukkan nominal lebih dari Rp 0');

      if (existing) {
        existing.date = date;
        existing.category = category;
        existing.amount = amount;
        existing.note = note;
        showToast('Pengeluaran harian diperbarui');
      } else {
        month.dailyExpenses.push({
          id: uid(),
          date,
          category,
          amount,
          note
        });
        showToast(`-${formatRp(amount)} dicatat (potong Sisa Kas)`);
      }

      saveState();
      closeModal();
      renderAll();
    });

    if (!existing) {
      setTimeout(() => amountInput.focus(), 60);
    }
  }

  function openManageMonthModal(monthId) {
    const month = state.months.find((m) => m.id === monthId);
    if (!month) return;

    const current = resolveMonthYear(month);
    const years = getCalendarYearsList(current.year);

    openModal(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h3 class="sheet-title">Kelola Bulan</h3>
        <button class="icon-btn" data-action="close-modal" aria-label="Tutup">&times;</button>
      </div>
      <form id="rename-month-form" class="form-stack">
        ${renderMonthYearWheelHtml(years)}
        <div class="sheet-footer">
          <button type="button" class="btn-secondary" id="btn-dup-month">Duplikasi</button>
          <button type="submit" class="btn-primary">Simpan Bulan</button>
        </div>
      </form>
    `);

    const wheel = setupMonthYearWheel({
      years,
      initialMonth: current.month,
      initialYear: current.year,
      excludeMonthId: month.id
    });

    document.getElementById('rename-month-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const { month: mNum, year: yNum, label } = wheel.getSelection();
      if (isMonthYearTaken(mNum, yNum, month.id)) {
        showToast(`${label} sudah tercatat`);
        return;
      }
      month.month = mNum;
      month.year = yNum;
      month.label = label;
      sortMonthsChronologically();
      saveState();
      closeModal();
      renderAll();
      scrollCashflowToMonth(month.id);
      showToast(`Diubah menjadi ${label}`);
    });

    document.getElementById('btn-dup-month').addEventListener('click', () => {
      const startM = current.month === 12 ? 1 : current.month + 1;
      const startY = current.month === 12 ? current.year + 1 : current.year;
      const nextSlot = findNextAvailableMonthYear(startM, startY);
      const dupLabel = `${MONTH_NAMES[nextSlot.month - 1]} ${nextSlot.year}`;
      const copy = {
        id: `${nextSlot.year}-${String(nextSlot.month).padStart(2, '0')}_${Date.now().toString(36).slice(-3)}`,
        label: dupLabel,
        year: nextSlot.year,
        month: nextSlot.month,
        income: month.income.map((i) => ({ ...i, id: uid() })),
        allocations: month.allocations.map((a) => ({ ...a, id: uid() })),
        dailyExpenses: []
      };
      state.months.push(copy);
      sortMonthsChronologically();
      state.selectedMonthId = copy.id;
      saveState();
      closeModal();
      renderAll();
      scrollCashflowToMonth(copy.id);
      showToast(`Diduplikasi ke ${dupLabel}`);
    });
  }

  // ==========================================================================
  // Import / Export Handlers
  // ==========================================================================

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJSON() {
    const payload = {
      app: 'My Cashflow PWA',
      exportedAt: new Date().toISOString(),
      initialAssets: state.initialAssets,
      months: state.months
    };
    downloadFile('my-cashflow-backup.json', JSON.stringify(payload, null, 2), 'application/json');
    showToast('Backup JSON diunduh');
  }

  function exportCSV() {
    const rows = [['Bulan', 'Bagian', 'Pos / Tanggal', 'Kategori', 'Nominal', 'Catatan']];
    const initAssets = Array.isArray(state.initialAssets && state.initialAssets.assets)
      ? state.initialAssets.assets
      : [];
    const initCash = Number(state.initialAssets && state.initialAssets.cash) || 0;
    initAssets.forEach((a) => rows.push(['Aset Awal', 'Aset Saat Ini', a.name, a.type, a.amount, a.note || '']));
    if (initCash !== 0) {
      rows.push(['Aset Awal', 'Cash', 'Cash Awal', 'cash', initCash, '']);
    }
    state.months.forEach((m) => {
      m.income.forEach((i) => rows.push([m.label, 'Income', i.name, 'income', i.amount, i.note || '']));
      m.allocations.forEach((a) => rows.push([m.label, 'Alokasi Dana', a.name, a.type, a.amount, a.note || '']));
      (Array.isArray(m.dailyExpenses) ? m.dailyExpenses : []).forEach((d) => {
        rows.push([m.label, 'Pengeluaran Harian', d.date, d.category, d.amount, d.note || '']);
      });
    });
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadFile('my-cashflow-export.csv', '\uFEFF' + csv, 'text/csv;charset=utf-8');
    showToast('File CSV diunduh');
  }

  function handleImportFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.months) || !parsed.months.length) {
          throw new Error('Struktur JSON tidak sesuai');
        }
        state.months = parsed.months;
        state.initialAssets = normalizeInitialAssets(parsed.initialAssets);
        cleanLegacySeedNotes(state.months);
        state.sim.customInitial = null;
        state.sim.customMonthly = null;
        state.sim.selectedYear = null;
        state.selectedMonthId = getDefaultCashflowTargetId();
        saveState();
        renderAll();
        showToast(`Berhasil import ${state.months.length} bulan`);
      } catch (err) {
        showToast('Gagal import: file JSON tidak valid');
      }
    };
    reader.readAsText(file);
  }

  // ==========================================================================
  // Event Delegation & Boot
  // ==========================================================================

  function setupEvents() {
    document.addEventListener('click', (e) => {
      // Tab navigation
      const scrollAppToTop = () => {
        const shell = document.querySelector('.app-shell');
        if (shell && shell.scrollTop > 0) {
          shell.scrollTo({ top: 0, behavior: 'smooth' });
        }
        if (window.scrollY > 0) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      };

      const tabBtn = e.target.closest('[data-tab]');
      if (tabBtn) {
        const nextTab = tabBtn.dataset.tab;
        state.activeTab = nextTab;
        let renderOpts = {};
        if (nextTab === 'cashflow') {
          const targetId = getDefaultCashflowTargetId();
          state.selectedMonthId = targetId;
          renderOpts = { focusMonthId: targetId };
        }
        renderAll(renderOpts);
        scrollAppToTop();
        return;
      }

      // Growth chart point selection
      const chartHit = e.target.closest('[data-chart-idx]');
      if (chartHit) {
        state.selectedChartIdx = Number(chartHit.dataset.chartIdx);
        updateGrowthChartDOM(computePortfolioSummary());
        return;
      }

      // Compounding simulation chart year selection
      const simHit = e.target.closest('[data-sim-year]');
      if (simHit) {
        const yr = Number(simHit.dataset.simYear);
        state.sim.selectedYear = (yr === state.sim.years) ? null : yr;
        updateSimOutputsDOM(computePortfolioSummary());
        return;
      }

      // Donut slice selection
      const sliceEl = e.target.closest('[data-slice-id]');
      if (sliceEl) {
        const mId = sliceEl.dataset.monthId;
        const sId = sliceEl.dataset.sliceId;
        state.selectedSlices[mId] = state.selectedSlices[mId] === sId ? null : sId;
        renderCashflow();
        return;
      }

      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) {
        if (e.target.id === 'modal-backdrop') closeModal();
        return;
      }

      const action = actionEl.dataset.action;
      if (action === 'close-modal') {
        closeModal();
      } else if (action === 'open-add-month') {
        openAddMonthModal();
      } else if (action === 'go-cashflow') {
        const targetId = getDefaultCashflowTargetId();
        state.selectedMonthId = targetId;
        state.activeTab = 'cashflow';
        renderAll({ focusMonthId: targetId });
        scrollAppToTop();
      } else if (action === 'skip-initial-assets') {
        if (!state.initialAssets) state.initialAssets = createDefaultInitialAssets();
        state.initialAssets.skipped = true;
        const curMonth = findCurrentCalendarMonth();
        const nextId = (curMonth && curMonth.id)
          || (state.months.length ? state.months[state.months.length - 1].id : INITIAL_ASSETS_TAB_ID);
        state.selectedMonthId = nextId;
        saveState();
        renderCashflow({ focusMonthId: nextId });
        scrollAppToTop();
        showToast('Aset Awal dilewati (mulai dari Rp 0)');
      } else if (action === 'open-month') {
        state.selectedMonthId = actionEl.dataset.monthId;
        state.activeTab = 'cashflow';
        renderAll({ focusMonthId: actionEl.dataset.monthId });
        scrollAppToTop();
      } else if (action === 'select-month') {
        state.selectedMonthId = actionEl.dataset.monthId;
        if (state.cashflowViewMode === 'grid' && scrollCashflowToMonth(actionEl.dataset.monthId)) return;
        state.cashflowViewMode = 'single';
        renderCashflow();
      } else if (action === 'cf-scroll') {
        const grid = document.querySelector('#view-cashflow .cashflow-grid.multi-col');
        if (grid) {
          const col = grid.querySelector('.month-column-wrap');
          const step = col ? col.getBoundingClientRect().width + 16 : grid.clientWidth / 3;
          grid.scrollBy({ left: Number(actionEl.dataset.dir) * step, behavior: 'smooth' });
        }
      } else if (action === 'set-cf-mode') {
        state.cashflowViewMode = actionEl.dataset.mode;
        renderCashflow();
      } else if (action === 'add-item') {
        openItemEditor(actionEl.dataset.monthId, actionEl.dataset.section, null);
      } else if (action === 'edit-item') {
        openItemEditor(actionEl.dataset.monthId, actionEl.dataset.section, actionEl.dataset.itemId);
      } else if (action === 'add-initial-asset') {
        openItemEditor(INITIAL_ASSETS_TAB_ID, 'assets', null);
      } else if (action === 'edit-initial-asset') {
        openItemEditor(INITIAL_ASSETS_TAB_ID, 'assets', actionEl.dataset.itemId);
      } else if (action === 'add-daily') {
        openDailyExpenseEditor(actionEl.dataset.monthId, null);
      } else if (action === 'edit-daily') {
        openDailyExpenseEditor(actionEl.dataset.monthId, actionEl.dataset.dailyId);
      } else if (action === 'toggle-daily-expand') {
        const mId = actionEl.dataset.monthId;
        state.expandedDailyMonths[mId] = !state.expandedDailyMonths[mId];
        renderCashflow();
      } else if (action === 'manage-month') {
        openManageMonthModal(actionEl.dataset.monthId);
      } else if (action === 'delete-month') {
        const mId = actionEl.dataset.monthId;
        const m = state.months.find((x) => x.id === mId);
        if (!m) return;
        openModal(`
          <div class="sheet-handle"></div>
          <div class="sheet-head">
            <h3 class="sheet-title">Hapus ${escapeHtml(m.label)}?</h3>
            <button class="icon-btn" data-action="close-modal">&times;</button>
          </div>
          <p style="margin:0;color:var(--ink-secondary);font-size:13.5px;">
            Seluruh data income dan alokasi dana pada bulan <strong>${escapeHtml(m.label)}</strong> akan dihapus dari perangkat ini.
          </p>
          <div class="sheet-footer">
            <button type="button" class="btn-secondary" data-action="close-modal">Batal</button>
            <button type="button" class="btn-danger-soft" id="confirm-del-month" style="flex:1">Ya, Hapus Bulan</button>
          </div>
        `);
        document.getElementById('confirm-del-month').addEventListener('click', () => {
          state.months = state.months.filter((x) => x.id !== mId);
          if (state.selectedMonthId === mId) {
            state.selectedMonthId = state.months.length ? state.months[state.months.length - 1].id : INITIAL_ASSETS_TAB_ID;
          }
          saveState();
          closeModal();
          renderAll();
          showToast(`${m.label} dihapus`);
        });
      } else if (action === 'export-json') {
        exportJSON();
      } else if (action === 'export-csv') {
        exportCSV();
      } else if (action === 'trigger-import') {
        const inp = document.getElementById('import-file-input');
        if (inp) inp.click();
      } else if (action === 'reset-seed') {
        openModal(`
          <div class="sheet-handle"></div>
          <div class="sheet-head">
            <h3 class="sheet-title">Reset ke Data Awal?</h3>
            <button class="icon-btn" data-action="close-modal">&times;</button>
          </div>
          <p style="margin:0;color:var(--ink-secondary);font-size:13.5px;">
            Semua perubahan lokal akan diganti dengan data contoh awal. Pastikan Anda sudah Export Backup JSON terlebih dahulu bila diperlukan.
          </p>
          <div class="sheet-footer">
            <button type="button" class="btn-secondary" data-action="close-modal">Batal</button>
            <button type="button" class="btn-danger-soft" id="confirm-reset" style="flex:1">Ya, Reset Data</button>
          </div>
        `);
        document.getElementById('confirm-reset').addEventListener('click', () => {
          state.months = createSeedData();
          state.initialAssets = createDefaultInitialAssets();
          state.selectedMonthId = getDefaultCashflowTargetId();
          state.selectedChartIdx = state.months.length - 1;
          state.sim.customInitial = null;
          state.sim.customMonthly = null;
          state.sim.selectedYear = null;
          saveState();
          closeModal();
          renderAll();
          showToast('Data dikembalikan ke data awal');
        });
      } else if (action === 'toggle-hide-balance') {
        state.hideBalance = !state.hideBalance;
        try {
          localStorage.setItem(HIDE_BALANCE_STORAGE_KEY, state.hideBalance ? '1' : '0');
        } catch (err) {}
        scheduleCloudSync();
        renderOverview();
      } else if (action === 'google-login') {
        signInWithGoogle();
      } else if (action === 'open-asset-detail') {
        const assetName = actionEl.dataset.assetName;
        if (assetName && window.AssetDetailUI) {
          state.activeTab = 'asset-detail';
          window.AssetDetailUI.open(assetName);
          renderAll();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      } else if (action === 'sync-cloud-now') {
        if (state.auth.user) {
          if (pendingCloudSync) {
            pushStateToCloud({ toast: 'Data berhasil disinkronkan ke cloud', showErrorToast: true });
          } else {
            pullStateFromCloud({ manual: true });
          }
          if (window.AssetJournalStore) {
            window.AssetJournalStore.pullFromCloud();
          }
        }
      } else if (action === 'google-logout') {
        openModal(`
          <div class="sheet-handle"></div>
          <div class="sheet-head">
            <h3 class="sheet-title">Keluar dari Akun Google?</h3>
            <button class="icon-btn" data-action="close-modal">&times;</button>
          </div>
          <p style="margin:0;color:var(--ink-secondary);font-size:13.5px;">
            Data Anda tetap tersimpan aman di cloud. Untuk menjaga privasi, data lokal di perangkat ini akan dibersihkan setelah keluar.
          </p>
          <div class="sheet-footer">
            <button type="button" class="btn-secondary" data-action="close-modal">Batal</button>
            <button type="button" class="btn-danger-soft" id="confirm-google-logout" style="flex:1">Ya, Keluar</button>
          </div>
        `);
        document.getElementById('confirm-google-logout').addEventListener('click', () => {
          closeModal();
          signOutFromGoogle();
        });
      } else if (action === 'refresh-fx') {
        fetchUsdToIdr(true);
      } else if (action === 'install-pwa' && state.deferredPrompt) {
        state.deferredPrompt.prompt();
        state.deferredPrompt.userChoice.then(() => {
          state.deferredPrompt = null;
          renderDataTab();
        });
      }
    });

    document.addEventListener('input', (e) => {
      if (e.target && e.target.classList && e.target.classList.contains('initial-cash-input')) {
        formatMoneyInputLive(e.target);
      }
    });

    document.addEventListener('submit', (e) => {
      const form = e.target && e.target.closest ? e.target.closest('[data-form="initial-cash"]') : null;
      if (!form) return;
      e.preventDefault();
      const input = form.querySelector('.initial-cash-input');
      const raw = input ? input.value.trim() : '';
      const val = raw ? parseAmountExpression(raw) : 0;
      if (isNaN(val) || val < 0) {
        showToast('Periksa kembali nominal Cash awal');
        if (input) input.focus();
        return;
      }
      if (!state.initialAssets) state.initialAssets = createDefaultInitialAssets();
      state.initialAssets.cash = Math.round(val);
      saveState();
      renderAll();
      showToast('Nominal Cash awal disimpan');
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    let resizeTimer = null;
    let lastResizeW = window.innerWidth;
    window.addEventListener('resize', () => {
      if (state.activeTab === 'cashflow') renderCashflow();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (Math.abs(window.innerWidth - lastResizeW) < 8) return;
        lastResizeW = window.innerWidth;
        if (state.activeTab === 'overview') renderOverview();
        else if (state.activeTab === 'analytics') renderAnalytics();
        else if (state.activeTab === 'asset-detail' && window.AssetDetailUI) window.AssetDetailUI.render();
      }, 160);
    });

    window.addEventListener('online', () => {
      fetchUsdToIdr(false);
      if (window.AssetJournalStore && window.AssetJournalStore.fetchBtcIdrPrice) {
        window.AssetJournalStore.fetchBtcIdrPrice(false);
      }
      if (window.AssetJournalStore && window.AssetJournalStore.fetchIdxPricesForAsset) {
        window.AssetJournalStore.fetchIdxPricesForAsset(false);
      }
      if (window.AssetJournalStore && window.AssetJournalStore.fetchUsPricesForAsset) {
        window.AssetJournalStore.fetchUsPricesForAsset(false);
      }
      if (state.auth.user) {
        if (pendingCloudSync) {
          pushStateToCloud({ toast: 'Kembali online — data tersinkron ke cloud' });
        } else {
          pullStateFromCloud({ isInitialLogin: false, manual: false });
        }
        if (window.AssetJournalStore) {
          window.AssetJournalStore.flushPendingSync().then(() => {
            window.AssetJournalStore.pullFromCloud();
          });
        }
      }
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredPrompt = e;
      if (state.activeTab === 'data') renderDataTab();
    });
  }

  function registerSW() {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded) return;
        reloaded = true;
        location.reload();
      });
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          if (reg && typeof reg.update === 'function') reg.update().catch(() => {});
        })
        .catch(() => {});
    }
  }

  function dismissSplashScreen() {
    const splash = document.getElementById('splash-screen');
    if (!splash) return;
    if (document.documentElement.classList.contains('no-splash')) {
      if (splash.parentNode) splash.parentNode.removeChild(splash);
      return;
    }
    const fill = document.getElementById('splash-progress-fill');
    requestAnimationFrame(() => {
      if (fill) fill.classList.add('is-done');
    });
    setTimeout(() => {
      splash.classList.add('is-hidden');
      setTimeout(() => {
        if (splash.parentNode) splash.parentNode.removeChild(splash);
      }, 380);
    }, 360);
  }

  function init() {
    try {
      const savedTab = sessionStorage.getItem('my_cashflow_active_tab');
      if (['overview', 'cashflow', 'analytics', 'data'].includes(savedTab)) {
        state.activeTab = savedTab;
      }
      state.hideBalance = localStorage.getItem(HIDE_BALANCE_STORAGE_KEY) === '1';
    } catch (err) {
      // ignore storage errors
    }
    loadState();
    loadSimPrefs();
    loadFxCache();
    if (window.AssetJournalStore) {
      window.AssetJournalStore.init({
        getSupabase: () => supabaseClient,
        getUser: () => state.auth.user,
        getAssetAllocation: getAssetTotalAllocation,
        onChange: () => {
          if (state.activeTab === 'asset-detail' && window.AssetDetailUI) {
            window.AssetDetailUI.render();
          } else if (state.activeTab === 'overview') {
            renderOverview();
          }
        },
        onMarketPriceChange: () => {
          if (state.activeTab === 'asset-detail' && window.AssetDetailUI) {
            window.AssetDetailUI.render();
          } else if (state.activeTab === 'overview') {
            renderOverview();
          }
        },
        onToast: showToast
      });
    }
    if (window.AssetDetailUI) {
      window.AssetDetailUI.init({
        openModal,
        closeModal,
        showToast,
        formatRp,
        escapeHtml,
        getUsdRate: () => state.fx.rate || 16000,
        getHideBalance: () => state.hideBalance,
        getAuthUser: () => state.auth.user,
        onBackToHome: () => {
          state.activeTab = 'overview';
          renderAll();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    }
    setupEvents();
    renderAll();
    fetchUsdToIdr(false);
    if (window.AssetJournalStore && window.AssetJournalStore.fetchBtcIdrPrice) {
      window.AssetJournalStore.fetchBtcIdrPrice(false);
    }
    if (window.AssetJournalStore && window.AssetJournalStore.fetchIdxPricesForAsset) {
      window.AssetJournalStore.fetchIdxPricesForAsset(false);
    }
    if (window.AssetJournalStore && window.AssetJournalStore.fetchUsPricesForAsset) {
      window.AssetJournalStore.fetchUsPricesForAsset(false);
    }
    initSupabaseAuth();
    registerSW();
    dismissSplashScreen();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

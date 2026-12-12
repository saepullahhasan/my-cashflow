/* ==========================================================================
   My Cashflow — Asset Journal Store & Portfolio Calculator (Tahap 3A)
   Separated Data Layer: Supabase CRUD (`asset_journal`) + localStorage fallback
   + Weighted Average Cost (WAC) Portfolio Calculation Engine
   ========================================================================== */

(function (global) {
  'use strict';

  const JOURNAL_STORAGE_KEY = 'my_cashflow_asset_journal_v1';
  const PRICES_STORAGE_KEY = 'my_cashflow_asset_prices_v1';
  const PENDING_SYNC_KEY = 'my_cashflow_asset_journal_pending_v1';

  const DEFAULT_USD_RATE = 16000;

  // 8 supported investment assets with their 4 behavioral groups
  const ASSET_CONFIGS = {
    'Saham ID': {
      name: 'Saham ID',
      group: 'saham_id',
      groupLabel: 'Saham Indonesia',
      currency: 'IDR',
      unitLabel: 'Lot',
      subUnitLabel: 'lembar',
      lotMultiplier: 100,
      hasTicker: true,
      tickerLabel: 'Kode Emiten',
      tickerPlaceholder: 'cth: BBCA, BBRI, TLKM',
      dividendLabel: 'Dividen',
      accentColor: '#2563EB'
    },
    'US Stock': {
      name: 'US Stock',
      group: 'us_equity',
      groupLabel: 'Saham Amerika Serikat',
      currency: 'USD',
      unitLabel: 'Shares',
      lotMultiplier: 1,
      hasTicker: true,
      tickerLabel: 'Ticker',
      tickerPlaceholder: 'cth: AAPL, NVDA, MSFT',
      dividendLabel: 'Dividen',
      accentColor: '#1D4ED8'
    },
    'US ETF': {
      name: 'US ETF',
      group: 'us_equity',
      groupLabel: 'ETF Amerika Serikat',
      currency: 'USD',
      unitLabel: 'Shares',
      lotMultiplier: 1,
      hasTicker: true,
      tickerLabel: 'Ticker ETF',
      tickerPlaceholder: 'cth: VOO, QQQ, SCHD',
      dividendLabel: 'Dividen',
      accentColor: '#0284C7'
    },
    'BTC': {
      name: 'BTC',
      group: 'unit_idr',
      groupLabel: 'Aset Kripto',
      currency: 'IDR',
      unitLabel: 'BTC',
      decimals: 8,
      lotMultiplier: 1,
      hasTicker: false,
      defaultTicker: 'BTC',
      dividendLabel: 'Reward / Staking',
      accentColor: '#F59E0B'
    },
    'Gold': {
      name: 'Gold',
      group: 'unit_idr',
      groupLabel: 'Logam Mulia',
      currency: 'IDR',
      unitLabel: 'Gram',
      decimals: 4,
      lotMultiplier: 1,
      hasTicker: false,
      defaultTicker: 'GOLD',
      dividendLabel: 'Dividen / Bonus',
      accentColor: '#D97706'
    },
    'USD Cash': {
      name: 'USD Cash',
      group: 'fixed_cash',
      subGroup: 'usd_cash',
      groupLabel: 'Kas Valas USD',
      currency: 'USD',
      unitLabel: 'USD',
      decimals: 2,
      lotMultiplier: 1,
      hasTicker: false,
      defaultTicker: 'USD',
      dividendLabel: 'Bunga / Yield',
      accentColor: '#0EA5E9'
    },
    'RDPU': {
      name: 'RDPU',
      group: 'fixed_cash',
      subGroup: 'idr_fund',
      groupLabel: 'Reksa Dana Pasar Uang',
      currency: 'IDR',
      unitLabel: 'Unit',
      lotMultiplier: 1,
      hasTicker: true,
      tickerOptional: true,
      tickerLabel: 'Nama Produk (opsional)',
      tickerPlaceholder: 'cth: Sucorinvest MMF, Bibit RDPU',
      defaultTicker: 'RDPU',
      dividendLabel: 'Dividen / Bagi Hasil',
      accentColor: '#10B981'
    },
    'Bonds': {
      name: 'Bonds',
      group: 'fixed_cash',
      subGroup: 'idr_fund',
      groupLabel: 'Obligasi & SBN',
      currency: 'IDR',
      unitLabel: 'Unit',
      lotMultiplier: 1,
      hasTicker: true,
      tickerOptional: true,
      tickerLabel: 'Seri Obligasi (opsional)',
      tickerPlaceholder: 'cth: SBR013, FR0097, ORI025',
      defaultTicker: 'BONDS',
      dividendLabel: 'Kupon',
      accentColor: '#6366F1'
    },
    'Dana Darurat': {
      name: 'Dana Darurat',
      group: 'fixed_cash',
      subGroup: 'idr_fund',
      groupLabel: 'Dana Darurat',
      currency: 'IDR',
      unitLabel: 'Unit',
      lotMultiplier: 1,
      hasTicker: true,
      tickerOptional: true,
      tickerLabel: 'Tempat Simpan / Bank (opsional)',
      tickerPlaceholder: 'cth: SeaBank, BCA, Deposito, RDPU',
      defaultTicker: 'DANA DARURAT',
      dividendLabel: 'Bunga / Imbal Hasil',
      accentColor: '#2563EB'
    }
  };

  const SUPPORTED_ASSET_NAMES = Object.keys(ASSET_CONFIGS);
  const BTC_PRICE_STORAGE_KEY = 'my_cashflow_btc_price_v1';
  const BTC_PRICE_TTL_MS = 2 * 60 * 1000;
  const SELL_TO_CASH_TAG = '[SISA_KAS]';

  // Internal runtime state
  let entries = [];
  let manualPrices = {}; // key: `${assetName}::${tickerKey}` -> number
  let pendingQueue = { upserts: [], deletes: [] };
  let realtimeChannel = null;
  let lastLocalPushAt = 0;
  let remotePullTimer = null;
  let syncBusy = false;
  let btcRefreshTimer = null;

  const btcMarket = {
    priceIdr: null,
    updatedAt: null,
    source: null,
    loading: false,
    error: null
  };

  // Callbacks wired from app.js
  let hooks = {
    getSupabase: () => null,
    getUser: () => null,
    getAssetAllocation: () => 0,
    onChange: () => {},
    onMarketPriceChange: () => {},
    onToast: () => {}
  };

  function isSellToCash(tx) {
    return Boolean(tx && tx.action_type === 'sell' && String(tx.note || '').includes(SELL_TO_CASH_TAG));
  }

  function stripInternalTags(note) {
    return String(note || '').replace(/\[SISA_KAS\]\s*/g, '').trim();
  }

  function attachSellDestinationTag(note, destination) {
    const clean = stripInternalTags(note);
    if (destination === 'cash') {
      return clean ? `${SELL_TO_CASH_TAG} ${clean}` : SELL_TO_CASH_TAG;
    }
    return clean;
  }

  function loadBtcPriceCache() {
    try {
      const raw = localStorage.getItem(BTC_PRICE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.priceIdr === 'number' && parsed.priceIdr > 0) {
        btcMarket.priceIdr = parsed.priceIdr;
        btcMarket.updatedAt = parsed.updatedAt || null;
        btcMarket.source = parsed.source || null;
      }
    } catch (err) {}
  }

  function saveBtcPriceCache(priceIdr, source) {
    btcMarket.priceIdr = Math.round(priceIdr);
    btcMarket.updatedAt = new Date().toISOString();
    btcMarket.source = source || 'Market';
    btcMarket.error = null;
    try {
      localStorage.setItem(BTC_PRICE_STORAGE_KEY, JSON.stringify({
        priceIdr: btcMarket.priceIdr,
        updatedAt: btcMarket.updatedAt,
        source: btcMarket.source
      }));
    } catch (err) {}
  }

  async function fetchJsonTimeout(url, timeoutMs = 8000) {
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

  async function fetchBtcIdrPrice(force = false) {
    if (btcMarket.loading) return btcMarket.priceIdr;
    if (!force && btcMarket.priceIdr && btcMarket.updatedAt) {
      const age = Date.now() - new Date(btcMarket.updatedAt).getTime();
      if (isFinite(age) && age < BTC_PRICE_TTL_MS) return btcMarket.priceIdr;
    }
    if (!isOnline()) {
      btcMarket.error = 'Offline';
      return btcMarket.priceIdr;
    }

    btcMarket.loading = true;
    btcMarket.error = null;
    hooks.onMarketPriceChange();

    const providers = [
      {
        name: 'Indodax',
        load: async () => {
          const d = await fetchJsonTimeout('https://indodax.com/api/ticker/btcidr', 8000);
          return Number(d && d.ticker && d.ticker.last);
        }
      },
      {
        name: 'CoinGecko',
        load: async () => {
          const d = await fetchJsonTimeout('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=idr', 8000);
          return Number(d && d.bitcoin && d.bitcoin.idr);
        }
      },
      {
        name: 'Coinbase',
        load: async () => {
          const d = await fetchJsonTimeout('https://api.coinbase.com/v2/prices/BTC-IDR/spot', 8000);
          return Number(d && d.data && d.data.amount);
        }
      }
    ];

    let fetchedPrice = null;
    let fetchedSource = null;
    for (const p of providers) {
      try {
        const price = await p.load();
        if (price && isFinite(price) && price > 1000000) {
          fetchedPrice = price;
          fetchedSource = p.name;
          break;
        }
      } catch (err) {
        // try next fallback provider
      }
    }

    btcMarket.loading = false;
    if (fetchedPrice) {
      saveBtcPriceCache(fetchedPrice, fetchedSource);
      hooks.onMarketPriceChange();
      return btcMarket.priceIdr;
    }

    btcMarket.error = 'Gagal memuat harga pasar';
    hooks.onMarketPriceChange();
    return btcMarket.priceIdr;
  }

  function startBtcAutoRefresh() {
    if (btcRefreshTimer || typeof setInterval === 'undefined') return;
    btcRefreshTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (isOnline()) fetchBtcIdrPrice(false);
    }, BTC_PRICE_TTL_MS);
  }

  function getBtcMarketState() {
    return { ...btcMarket };
  }

  // --------------------------------------------------------------------------
  // Helpers
  // --------------------------------------------------------------------------

  function generateUuid() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function isValidUuid(str) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(str || ''));
  }

  function getTodayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getAssetConfig(assetName) {
    const raw = String(assetName || '').trim();
    if (ASSET_CONFIGS[raw]) return ASSET_CONFIGS[raw];
    const match = SUPPORTED_ASSET_NAMES.find((k) => k.toLowerCase() === raw.toLowerCase());
    if (match) return ASSET_CONFIGS[match];
    // Fallback config for any custom investment asset card
    return {
      name: raw || 'Aset',
      group: 'fixed_cash',
      subGroup: 'idr_fund',
      groupLabel: 'Aset Investasi',
      currency: 'IDR',
      unitLabel: 'Unit',
      lotMultiplier: 1,
      hasTicker: true,
      tickerOptional: true,
      tickerLabel: 'Nama Produk (opsional)',
      tickerPlaceholder: 'cth: Seri / Nama Produk',
      defaultTicker: (raw || 'ASET').toUpperCase(),
      dividendLabel: 'Dividen / Kupon',
      accentColor: '#2563EB'
    };
  }

  function isSupportedAssetName(name) {
    const raw = String(name || '').trim().toLowerCase();
    return SUPPORTED_ASSET_NAMES.some((k) => k.toLowerCase() === raw);
  }

  function normalizeTicker(assetName, tickerRaw) {
    const cfg = getAssetConfig(assetName);
    const cleaned = String(tickerRaw || '').trim();
    if (!cfg.hasTicker) {
      return cfg.defaultTicker || cfg.name.toUpperCase();
    }
    if (!cleaned) {
      return cfg.defaultTicker || cfg.name.toUpperCase();
    }
    if (cfg.group === 'saham_id' || cfg.group === 'us_equity') {
      return cleaned.toUpperCase().replace(/\s+/g, '');
    }
    return cleaned;
  }

  function priceKey(assetName, tickerKey) {
    return `${String(assetName || '').trim()}::${String(tickerKey || '').trim().toUpperCase()}`;
  }

  function toNum(v, fallback = 0) {
    const n = Number(v);
    return isFinite(n) ? n : fallback;
  }

  function normalizeEntry(raw) {
    const cfg = getAssetConfig(raw.asset_name);
    const action = ['buy', 'sell', 'dividend'].includes(raw.action_type) ? raw.action_type : 'buy';
    const ticker = normalizeTicker(cfg.name, raw.ticker);
    const qty = Math.max(0, toNum(raw.quantity, 0));
    const price = Math.max(0, toNum(raw.price_per_unit, 0));
    const fx = Math.max(0, toNum(raw.fx_rate_idr, cfg.currency === 'USD' ? DEFAULT_USD_RATE : 1));
    const fee = Math.max(0, toNum(raw.fee_idr, 0));
    let totalIdr = Math.max(0, toNum(raw.total_idr, 0));

    if (totalIdr <= 0 && action !== 'dividend') {
      if (cfg.group === 'saham_id') {
        totalIdr = Math.round(qty * 100 * price);
      } else if (cfg.group === 'us_equity') {
        totalIdr = Math.round(qty * price * (fx || DEFAULT_USD_RATE));
      } else if (cfg.subGroup === 'usd_cash') {
        totalIdr = Math.round(qty * (price || fx || DEFAULT_USD_RATE));
      } else {
        totalIdr = Math.round(qty * price);
      }
    }

    const txDate = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.tx_date || '').slice(0, 10))
      ? String(raw.tx_date).slice(0, 10)
      : getTodayIso();

    const nowIso = new Date().toISOString();
    return {
      id: isValidUuid(raw.id) ? String(raw.id) : generateUuid(),
      user_id: raw.user_id || null,
      asset_name: cfg.name,
      action_type: action,
      ticker,
      quantity: qty,
      price_per_unit: price,
      fx_rate_idr: cfg.currency === 'USD' ? (fx || DEFAULT_USD_RATE) : 1,
      total_idr: Math.round(totalIdr),
      fee_idr: Math.round(fee),
      currency: raw.currency === 'USD' || cfg.currency === 'USD' ? 'USD' : 'IDR',
      tx_date: txDate,
      note: String(raw.note || '').trim(),
      created_at: raw.created_at || nowIso,
      updated_at: raw.updated_at || nowIso
    };
  }

  function toSupabaseRow(entry, userId) {
    return {
      id: entry.id,
      user_id: userId,
      asset_name: entry.asset_name,
      action_type: entry.action_type,
      ticker: entry.ticker,
      quantity: entry.quantity,
      price_per_unit: entry.price_per_unit,
      fx_rate_idr: entry.fx_rate_idr,
      total_idr: entry.total_idr,
      fee_idr: entry.fee_idr,
      currency: entry.currency,
      tx_date: entry.tx_date,
      note: entry.note,
      updated_at: new Date().toISOString()
    };
  }

  // --------------------------------------------------------------------------
  // Local Storage Persistence
  // --------------------------------------------------------------------------

  function loadLocal() {
    try {
      const raw = localStorage.getItem(JOURNAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          entries = parsed.map(normalizeEntry);
        }
      }
    } catch (err) {
      entries = [];
    }

    try {
      const rawPrices = localStorage.getItem(PRICES_STORAGE_KEY);
      if (rawPrices) {
        const parsed = JSON.parse(rawPrices);
        if (parsed && typeof parsed === 'object') {
          manualPrices = parsed;
        }
      }
    } catch (err) {
      manualPrices = {};
    }

    try {
      const rawPending = localStorage.getItem(PENDING_SYNC_KEY);
      if (rawPending) {
        const parsed = JSON.parse(rawPending);
        if (parsed && typeof parsed === 'object') {
          pendingQueue = {
            upserts: Array.isArray(parsed.upserts) ? parsed.upserts : [],
            deletes: Array.isArray(parsed.deletes) ? parsed.deletes : []
          };
        }
      }
    } catch (err) {
      pendingQueue = { upserts: [], deletes: [] };
    }
  }

  function saveLocal() {
    try {
      localStorage.setItem(JOURNAL_STORAGE_KEY, JSON.stringify(entries));
      localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(pendingQueue));
    } catch (err) {
      // ignore quota/private mode errors
    }
  }

  function saveManualPrices() {
    try {
      localStorage.setItem(PRICES_STORAGE_KEY, JSON.stringify(manualPrices));
    } catch (err) {
      // ignore storage errors
    }
  }

  function queueUpsert(id) {
    pendingQueue.deletes = pendingQueue.deletes.filter((x) => x !== id);
    if (!pendingQueue.upserts.includes(id)) {
      pendingQueue.upserts.push(id);
    }
    saveLocal();
  }

  function queueDelete(id) {
    pendingQueue.upserts = pendingQueue.upserts.filter((x) => x !== id);
    if (!pendingQueue.deletes.includes(id)) {
      pendingQueue.deletes.push(id);
    }
    saveLocal();
  }

  function isOnline() {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
  }

  // --------------------------------------------------------------------------
  // Supabase Sync & Realtime
  // --------------------------------------------------------------------------

  async function flushPendingSync() {
    const supabase = hooks.getSupabase();
    const user = hooks.getUser();
    if (!supabase || !user || !isOnline() || syncBusy) return false;
    if (pendingQueue.upserts.length === 0 && pendingQueue.deletes.length === 0) return true;

    syncBusy = true;
    try {
      const userId = user.id;

      // 1. Process pending upserts
      if (pendingQueue.upserts.length > 0) {
        const rowsToPush = pendingQueue.upserts
          .map((id) => entries.find((e) => e.id === id))
          .filter(Boolean)
          .map((e) => toSupabaseRow(e, userId));

        if (rowsToPush.length > 0) {
          const { error } = await supabase
            .from('asset_journal')
            .upsert(rowsToPush, { onConflict: 'id' });
          if (error) throw error;
        }
        pendingQueue.upserts = [];
      }

      // 2. Process pending deletes
      if (pendingQueue.deletes.length > 0) {
        const idsToDelete = [...pendingQueue.deletes];
        const { error } = await supabase
          .from('asset_journal')
          .delete()
          .eq('user_id', userId)
          .in('id', idsToDelete);
        if (error) throw error;
        pendingQueue.deletes = [];
      }

      lastLocalPushAt = Date.now();
      saveLocal();
      return true;
    } catch (err) {
      console.warn('[AssetJournalStore] flushPendingSync failed:', err);
      return false;
    } finally {
      syncBusy = false;
    }
  }

  async function pullFromCloud() {
    const supabase = hooks.getSupabase();
    const user = hooks.getUser();
    if (!supabase || !user || !isOnline()) return false;

    // First push any offline pending mutations so cloud doesn't overwrite them
    if (pendingQueue.upserts.length > 0 || pendingQueue.deletes.length > 0) {
      await flushPendingSync();
    }

    try {
      const { data, error } = await supabase
        .from('asset_journal')
        .select('*')
        .eq('user_id', user.id)
        .order('tx_date', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) throw error;

      const remoteList = Array.isArray(data) ? data.map(normalizeEntry) : [];

      // If cloud is empty but local has unsynced entries (e.g. created before login), push them up
      if (remoteList.length === 0 && entries.length > 0) {
        entries.forEach((e) => {
          e.user_id = user.id;
          queueUpsert(e.id);
        });
        await flushPendingSync();
        hooks.onChange();
        return true;
      }

      // Keep any still-pending local upserts merged on top
      const pendingUpsertSet = new Set(pendingQueue.upserts);
      const pendingDeleteSet = new Set(pendingQueue.deletes);
      const mergedMap = new Map();

      remoteList.forEach((row) => {
        if (!pendingDeleteSet.has(row.id)) {
          mergedMap.set(row.id, row);
        }
      });
      entries.forEach((localRow) => {
        if (pendingUpsertSet.has(localRow.id)) {
          mergedMap.set(localRow.id, localRow);
        }
      });

      entries = Array.from(mergedMap.values());
      saveLocal();
      hooks.onChange();
      return true;
    } catch (err) {
      console.warn('[AssetJournalStore] pullFromCloud failed:', err);
      return false;
    }
  }

  function unsubscribeRealtime() {
    const supabase = hooks.getSupabase();
    if (realtimeChannel && supabase) {
      try {
        supabase.removeChannel(realtimeChannel);
      } catch (err) {}
    }
    realtimeChannel = null;
  }

  function subscribeRealtime(userId) {
    unsubscribeRealtime();
    const supabase = hooks.getSupabase();
    if (!supabase || !userId) return;

    const onRemoteChange = () => {
      if (Date.now() - lastLocalPushAt < 1800 || syncBusy) return;
      if (remotePullTimer) clearTimeout(remotePullTimer);
      remotePullTimer = setTimeout(() => {
        remotePullTimer = null;
        const u = hooks.getUser();
        if (u && u.id === userId) {
          pullFromCloud();
        }
      }, 450);
    };

    realtimeChannel = supabase
      .channel(`asset_journal_sync_${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'asset_journal', filter: `user_id=eq.${userId}` },
        onRemoteChange
      )
      .subscribe();
  }

  function clearLocalOnSignOut() {
    unsubscribeRealtime();
    entries = [];
    manualPrices = {};
    pendingQueue = { upserts: [], deletes: [] };
    try {
      localStorage.removeItem(JOURNAL_STORAGE_KEY);
      localStorage.removeItem(PRICES_STORAGE_KEY);
      localStorage.removeItem(PENDING_SYNC_KEY);
    } catch (err) {}
    hooks.onChange();
  }

  // --------------------------------------------------------------------------
  // CRUD Operations (Supabase + localStorage fallback)
  // --------------------------------------------------------------------------

  async function createTransaction(txInput) {
    const user = hooks.getUser();
    const entry = normalizeEntry({
      ...txInput,
      id: generateUuid(),
      user_id: user ? user.id : null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });

    entries.push(entry);
    saveLocal();
    hooks.onChange();

    const supabase = hooks.getSupabase();
    if (supabase && user && isOnline()) {
      try {
        const { error } = await supabase
          .from('asset_journal')
          .insert(toSupabaseRow(entry, user.id));
        if (error) throw error;
        lastLocalPushAt = Date.now();
        return { ok: true, synced: true, entry };
      } catch (err) {
        console.warn('[AssetJournalStore] createTransaction cloud error:', err);
        queueUpsert(entry.id);
        return { ok: true, synced: false, entry, error: err };
      }
    } else if (user) {
      queueUpsert(entry.id);
    }
    return { ok: true, synced: false, entry };
  }

  async function updateTransaction(id, txInput) {
    const idx = entries.findIndex((e) => e.id === id);
    if (idx === -1) return { ok: false, error: 'Transaksi tidak ditemukan' };

    const user = hooks.getUser();
    const existing = entries[idx];
    const updated = normalizeEntry({
      ...existing,
      ...txInput,
      id: existing.id,
      user_id: user ? user.id : existing.user_id,
      created_at: existing.created_at,
      updated_at: new Date().toISOString()
    });

    entries[idx] = updated;
    saveLocal();
    hooks.onChange();

    const supabase = hooks.getSupabase();
    if (supabase && user && isOnline()) {
      try {
        const { error } = await supabase
          .from('asset_journal')
          .upsert(toSupabaseRow(updated, user.id), { onConflict: 'id' });
        if (error) throw error;
        lastLocalPushAt = Date.now();
        return { ok: true, synced: true, entry: updated };
      } catch (err) {
        console.warn('[AssetJournalStore] updateTransaction cloud error:', err);
        queueUpsert(updated.id);
        return { ok: true, synced: false, entry: updated, error: err };
      }
    } else if (user) {
      queueUpsert(updated.id);
    }
    return { ok: true, synced: false, entry: updated };
  }

  async function deleteTransaction(id) {
    const idx = entries.findIndex((e) => e.id === id);
    if (idx === -1) return { ok: false, error: 'Transaksi tidak ditemukan' };

    entries.splice(idx, 1);
    saveLocal();
    hooks.onChange();

    const supabase = hooks.getSupabase();
    const user = hooks.getUser();
    if (supabase && user && isOnline()) {
      try {
        const { error } = await supabase
          .from('asset_journal')
          .delete()
          .eq('id', id)
          .eq('user_id', user.id);
        if (error) throw error;
        lastLocalPushAt = Date.now();
        return { ok: true, synced: true };
      } catch (err) {
        console.warn('[AssetJournalStore] deleteTransaction cloud error:', err);
        queueDelete(id);
        return { ok: true, synced: false, error: err };
      }
    } else if (user) {
      queueDelete(id);
    }
    return { ok: true, synced: false };
  }

  // --------------------------------------------------------------------------
  // Manual Current Price / Valuation Overrides
  // --------------------------------------------------------------------------

  function getManualPrice(assetName, tickerKey) {
    const key = priceKey(assetName, tickerKey);
    const val = manualPrices[key];
    return typeof val === 'number' && isFinite(val) && val >= 0 ? val : null;
  }

  function setManualPrice(assetName, tickerKey, value) {
    const key = priceKey(assetName, tickerKey);
    const num = Number(value);
    if (value === null || value === '' || !isFinite(num) || num < 0) {
      delete manualPrices[key];
    } else {
      manualPrices[key] = num;
    }
    saveManualPrices();
    hooks.onChange();
  }

  // --------------------------------------------------------------------------
  // Portfolio Calculation Engine (Weighted Average Cost)
  // --------------------------------------------------------------------------

  function getTransactionsForAsset(assetName) {
    const target = String(assetName || '').trim().toLowerCase();
    return entries
      .filter((e) => String(e.asset_name || '').trim().toLowerCase() === target)
      .sort((a, b) => {
        const dateCmp = String(b.tx_date || '').localeCompare(String(a.tx_date || ''));
        if (dateCmp !== 0) return dateCmp;
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      });
  }

  function computeAssetPortfolio(assetName, liveUsdRate, opts = {}) {
    const cfg = getAssetConfig(assetName);
    const isBtc = cfg.name === 'BTC';
    const txNewestFirst = getTransactionsForAsset(cfg.name);
    // Replay chronologically (oldest first) for accurate average cost & realized P/L
    const txChrono = [...txNewestFirst].reverse();

    const holdingsMap = new Map();
    let totalRealizedPlIdr = 0;
    let totalDividendIdr = 0;
    let withdrawnToCashIdr = 0;
    let lastKnownFxRate = (liveUsdRate && isFinite(liveUsdRate) && liveUsdRate > 1000)
      ? Number(liveUsdRate)
      : 0;

    txChrono.forEach((tx) => {
      if (tx.currency === 'USD' && tx.fx_rate_idr > 1000 && !lastKnownFxRate) {
        lastKnownFxRate = tx.fx_rate_idr;
      }

      const tKey = normalizeTicker(cfg.name, tx.ticker);
      const mapKey = tKey.toUpperCase();
      if (!holdingsMap.has(mapKey)) {
        holdingsMap.set(mapKey, {
          ticker: tKey,
          qty: 0,
          costIdr: 0,
          costNative: 0,
          realizedPlIdr: 0,
          dividendIdr: 0,
          lastBuyPrice: 0,
          lastFxRate: tx.fx_rate_idr || lastKnownFxRate || DEFAULT_USD_RATE,
          txCount: 0
        });
      }
      const h = holdingsMap.get(mapKey);
      h.txCount += 1;
      if (tx.fx_rate_idr > 1000) h.lastFxRate = tx.fx_rate_idr;

      if (tx.action_type === 'buy') {
        const totalCostIdr = toNum(tx.total_idr, 0) + toNum(tx.fee_idr, 0);
        if (cfg.subGroup === 'idr_fund') {
          // Bonds & RDPU: track by Rupiah modal (qty defaults to 1 if not specified)
          const addQty = tx.quantity > 0 ? tx.quantity : 1;
          h.qty += addQty;
          h.costIdr += totalCostIdr;
          h.costNative += totalCostIdr;
          h.lastBuyPrice = tx.price_per_unit > 0 ? tx.price_per_unit : totalCostIdr;
        } else {
          h.qty += tx.quantity;
          h.costIdr += totalCostIdr;
          if (cfg.group === 'us_equity') {
            const feeUsd = tx.fx_rate_idr > 0 ? (toNum(tx.fee_idr, 0) / tx.fx_rate_idr) : 0;
            h.costNative += (tx.quantity * tx.price_per_unit) + feeUsd;
          } else if (cfg.subGroup === 'usd_cash') {
            h.costNative += tx.quantity;
          } else {
            h.costNative += totalCostIdr;
          }
          if (tx.price_per_unit > 0) h.lastBuyPrice = tx.price_per_unit;
        }
      } else if (tx.action_type === 'sell') {
        const netProceedsIdr = Math.max(0, toNum(tx.total_idr, 0) - toNum(tx.fee_idr, 0));
        if (isBtc && isSellToCash(tx)) {
          withdrawnToCashIdr += netProceedsIdr;
        }
        if (cfg.subGroup === 'idr_fund') {
          // Reduce modal proportionally or by sold nominal
          const soldCost = h.costIdr > 0 ? Math.min(h.costIdr, toNum(tx.total_idr, 0)) : 0;
          const realized = netProceedsIdr - soldCost;
          h.realizedPlIdr += realized;
          totalRealizedPlIdr += realized;
          h.costIdr = Math.max(0, h.costIdr - soldCost);
          h.costNative = h.costIdr;
          if (h.costIdr <= 1) {
            h.qty = 0;
            h.costIdr = 0;
            h.costNative = 0;
          }
        } else {
          if (h.qty > 1e-10) {
            const sellQty = Math.min(h.qty, tx.quantity);
            const ratio = sellQty / h.qty;
            const soldCostIdr = h.costIdr * ratio;
            const soldCostNative = h.costNative * ratio;
            const realized = netProceedsIdr - soldCostIdr;
            h.realizedPlIdr += realized;
            totalRealizedPlIdr += realized;
            h.qty = Math.max(0, h.qty - sellQty);
            h.costIdr = Math.max(0, h.costIdr - soldCostIdr);
            h.costNative = Math.max(0, h.costNative - soldCostNative);
            if (h.qty <= 1e-10) {
              h.qty = 0;
              h.costIdr = 0;
              h.costNative = 0;
            }
          } else {
            // Sold without prior buy record: treat net proceeds as realized
            h.realizedPlIdr += netProceedsIdr;
            totalRealizedPlIdr += netProceedsIdr;
          }
        }
      } else if (tx.action_type === 'dividend') {
        const divIdr = toNum(tx.total_idr, 0);
        h.dividendIdr += divIdr;
        totalDividendIdr += divIdr;
      }
    });

    const effectiveUsdRate = (liveUsdRate && isFinite(liveUsdRate) && liveUsdRate > 1000)
      ? Number(liveUsdRate)
      : (lastKnownFxRate > 1000 ? lastKnownFxRate : DEFAULT_USD_RATE);

    const btcLivePrice = isBtc && btcMarket.priceIdr && btcMarket.priceIdr > 0
      ? Number(btcMarket.priceIdr)
      : null;

    const activeHoldings = [];
    let totalModalIdr = 0;
    let totalEquityIdr = 0;
    let totalEquityUsd = 0;

    holdingsMap.forEach((h) => {
      const isActive = cfg.subGroup === 'idr_fund' ? h.costIdr > 0 : h.qty > 1e-10;
      if (!isActive) return;

      const manualVal = isBtc ? null : getManualPrice(cfg.name, h.ticker);
      let avgPrice = 0;
      let currentPrice = 0;
      let marketValueIdr = 0;
      let marketValueUsd = null;
      let hasManualPrice = manualVal !== null;

      if (cfg.group === 'saham_id') {
        const shares = h.qty * 100;
        avgPrice = shares > 0 ? h.costIdr / shares : 0;
        currentPrice = hasManualPrice ? manualVal : avgPrice;
        marketValueIdr = shares * currentPrice;
      } else if (cfg.group === 'us_equity') {
        avgPrice = h.qty > 0 ? h.costNative / h.qty : 0;
        currentPrice = hasManualPrice ? manualVal : avgPrice;
        marketValueUsd = h.qty * currentPrice;
        marketValueIdr = marketValueUsd * effectiveUsdRate;
      } else if (cfg.group === 'unit_idr') {
        avgPrice = h.qty > 0 ? h.costIdr / h.qty : 0;
        if (isBtc) {
          currentPrice = btcLivePrice !== null ? btcLivePrice : avgPrice;
          hasManualPrice = false;
        } else {
          currentPrice = hasManualPrice ? manualVal : avgPrice;
        }
        marketValueIdr = h.qty * currentPrice;
      } else if (cfg.subGroup === 'usd_cash') {
        avgPrice = h.qty > 0 ? h.costIdr / h.qty : effectiveUsdRate;
        currentPrice = hasManualPrice ? manualVal : effectiveUsdRate;
        marketValueUsd = h.qty;
        marketValueIdr = h.qty * currentPrice;
      } else {
        // RDPU & Bonds: manualVal represents current market valuation in Rp
        avgPrice = h.costIdr;
        currentPrice = hasManualPrice ? manualVal : h.costIdr;
        marketValueIdr = currentPrice;
      }

      const unrealizedPlIdr = marketValueIdr - h.costIdr;
      const unrealizedPlPct = h.costIdr > 0 ? unrealizedPlIdr / h.costIdr : 0;

      totalModalIdr += h.costIdr;
      totalEquityIdr += marketValueIdr;
      if (marketValueUsd !== null) totalEquityUsd += marketValueUsd;

      activeHoldings.push({
        ticker: h.ticker,
        qty: h.qty,
        costIdr: Math.round(h.costIdr),
        costNative: h.costNative,
        avgPrice,
        currentPrice,
        hasManualPrice,
        marketValueIdr: Math.round(marketValueIdr),
        marketValueUsd,
        unrealizedPlIdr: Math.round(unrealizedPlIdr),
        unrealizedPlPct,
        realizedPlIdr: Math.round(h.realizedPlIdr),
        dividendIdr: Math.round(h.dividendIdr),
        effectiveUsdRate
      });
    });

    // Sort active holdings by market value descending
    activeHoldings.sort((a, b) => b.marketValueIdr - a.marketValueIdr);

    const unrealizedPlIdr = Math.round(totalEquityIdr - totalModalIdr);
    const unrealizedPlPct = totalModalIdr > 0 ? (totalEquityIdr - totalModalIdr) / totalModalIdr : 0;
    const totalRealizedAndDivIdr = Math.round(totalRealizedPlIdr + totalDividendIdr);

    const allocatedIdr = typeof opts.allocatedIdr === 'number' && isFinite(opts.allocatedIdr)
      ? Math.round(opts.allocatedIdr)
      : Math.round(toNum(hooks.getAssetAllocation(cfg.name), 0));
    const rawAvailableBalanceIdr = Math.round(allocatedIdr - totalModalIdr + totalRealizedPlIdr - withdrawnToCashIdr);
    const availableBalanceIdr = Math.max(0, rawAvailableBalanceIdr);
    const totalCombinedValueIdr = Math.round(availableBalanceIdr + totalEquityIdr);

    const buyTransactions = txNewestFirst.filter((t) => t.action_type === 'buy');

    return {
      assetName: cfg.name,
      config: cfg,
      allocatedIdr,
      availableBalanceIdr,
      rawAvailableBalanceIdr,
      withdrawnToCashIdr: Math.round(withdrawnToCashIdr),
      totalCombinedValueIdr,
      totalModalIdr: Math.round(totalModalIdr),
      totalEquityIdr: Math.round(totalEquityIdr),
      totalEquityUsd: cfg.currency === 'USD' ? totalEquityUsd : null,
      unrealizedPlIdr,
      unrealizedPlPct,
      realizedPlIdr: Math.round(totalRealizedPlIdr),
      dividendIdr: Math.round(totalDividendIdr),
      totalRealizedAndDivIdr,
      effectiveUsdRate,
      livePriceUsed: btcLivePrice !== null,
      btcMarket: isBtc ? getBtcMarketState() : null,
      buyTxCount: buyTransactions.length,
      singleBuyTx: buyTransactions.length === 1 ? buyTransactions[0] : null,
      holdings: activeHoldings,
      transactions: txNewestFirst,
      pendingCount: pendingQueue.upserts.length + pendingQueue.deletes.length
    };
  }

  function init(options = {}) {
    hooks = {
      ...hooks,
      ...options
    };
    loadLocal();
    loadBtcPriceCache();
    startBtcAutoRefresh();
  }

  // Export clean public API
  global.AssetJournalStore = {
    ASSET_CONFIGS,
    SUPPORTED_ASSET_NAMES,
    init,
    getAssetConfig,
    isSupportedAssetName,
    getTodayIso,
    isSellToCash,
    stripInternalTags,
    attachSellDestinationTag,
    fetchBtcIdrPrice,
    getBtcMarketState,
    getTransactionsForAsset,
    getAllEntries: () => [...entries],
    createTransaction,
    updateTransaction,
    deleteTransaction,
    getManualPrice,
    setManualPrice,
    computeAssetPortfolio,
    pullFromCloud,
    flushPendingSync,
    subscribeRealtime,
    unsubscribeRealtime,
    clearLocalOnSignOut
  };
})(window);

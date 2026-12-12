/* ==========================================================================
   My Cashflow — Asset Detail View & Adaptive Transaction Modal UI (Tahap 3A)
   Separated UI Layer consuming window.AssetJournalStore
   ========================================================================== */

(function (global) {
  'use strict';

  const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];

  let ctx = {
    openModal: () => {},
    closeModal: () => {},
    showToast: () => {},
    formatRp: (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID'),
    escapeHtml: (s) => String(s || ''),
    getUsdRate: () => 16000,
    getHideBalance: () => false,
    getAuthUser: () => null,
    onBackToHome: () => {}
  };

  const uiState = {
    assetName: null,
    subTab: 'portfolio' // 'portfolio' | 'journal'
  };

  // --------------------------------------------------------------------------
  // Formatters
  // --------------------------------------------------------------------------

  function maskMoney(str) {
    return ctx.getHideBalance() ? 'Rp ••••••••' : str;
  }

  function formatUsdVal(val, maxDec = 2) {
    const num = Number(val) || 0;
    const sign = num < 0 ? '-' : '';
    return sign + '$' + Math.abs(num).toLocaleString('en-US', {
      minimumFractionDigits: Math.min(2, maxDec),
      maximumFractionDigits: maxDec
    });
  }

  function formatNumberId(val, maxDec = 4, minDec = 0) {
    const num = Number(val) || 0;
    return num.toLocaleString('id-ID', {
      minimumFractionDigits: minDec,
      maximumFractionDigits: maxDec
    });
  }

  function formatSignedRp(val) {
    const num = Math.round(Number(val) || 0);
    const prefix = num > 0 ? '+' : '';
    return prefix + ctx.formatRp(num);
  }

  function formatSignedPct(ratio) {
    const pct = (Number(ratio) || 0) * 100;
    const prefix = pct > 0 ? '+' : '';
    return prefix + pct.toLocaleString('id-ID', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }) + '%';
  }

  function formatDateId(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return iso || '-';
    const yr = m[1];
    const moIdx = Math.max(0, Math.min(11, parseInt(m[2], 10) - 1));
    const day = parseInt(m[3], 10);
    return `${day} ${MONTH_SHORT[moIdx]} ${yr}`;
  }

  function parseFlexNumber(raw) {
    if (typeof raw === 'number') return isFinite(raw) ? raw : NaN;
    let s = String(raw || '').trim();
    if (!s) return NaN;
    s = s.replace(/\s+/g, '');
    // Handle both Indonesian thousand dots ("1.500.000") and decimal comma/dot ("0,0045" or "0.0045")
    const hasComma = s.includes(',');
    const hasDot = s.includes('.');
    if (hasComma && hasDot) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (hasComma) {
      const parts = s.split(',');
      if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && !s.startsWith('0,')) {
        // Ambiguous, treat comma as decimal in ID locale unless multiple commas
        s = s.replace(',', '.');
      } else {
        s = s.replace(/,/g, '.');
      }
    } else if (hasDot) {
      const parts = s.split('.');
      // If multiple dots like 1.500.000, dots are thousand separators
      if (parts.length > 2) {
        s = s.replace(/\./g, '');
      }
    }
    const n = Number(s);
    return isFinite(n) ? n : NaN;
  }

  function parseIdrInput(raw) {
    const s = String(raw || '').replace(/[^\d,-]/g, '').replace(',', '.');
    if (!s) return NaN;
    const n = Number(s);
    return isFinite(n) ? n : NaN;
  }

  function formatIdrLive(inputEl) {
    if (!inputEl) return;
    const digits = inputEl.value.replace(/[^\d]/g, '');
    if (!digits) {
      inputEl.value = '';
      return;
    }
    inputEl.value = Number(digits).toLocaleString('id-ID');
  }

  // --------------------------------------------------------------------------
  // Comparison Chart SVG (Total Modal vs Total Equity)
  // --------------------------------------------------------------------------

  function renderComparisonChart(data) {
    const modal = Math.max(0, data.totalModalIdr || 0);
    const equity = Math.max(0, data.totalEquityIdr || 0);
    const maxVal = Math.max(modal, equity, 1);

    const modalPct = Math.round((modal / maxVal) * 100);
    const equityPct = Math.round((equity / maxVal) * 100);
    const isProfit = data.unrealizedPlIdr >= 0;
    const equityBarColor = isProfit ? 'url(#adEquityBlueGrad)' : 'url(#adEquityLossGrad)';
    const deltaClass = data.unrealizedPlIdr > 0 ? 'is-pos' : (data.unrealizedPlIdr < 0 ? 'is-neg' : 'is-flat');

    const hasData = modal > 0 || equity > 0;
    const w = 320;
    const h = 112;
    const barMaxW = 200;
    const modalBarW = hasData ? Math.max(8, Math.round((modal / maxVal) * barMaxW)) : 6;
    const equityBarW = hasData ? Math.max(8, Math.round((equity / maxVal) * barMaxW)) : 6;

    const modalLabel = maskMoney(ctx.formatRp(modal));
    const equityLabel = maskMoney(ctx.formatRp(equity));

    return `
      <div class="ad-chart-card card">
        <div class="ad-chart-head">
          <div class="ad-chart-title-wrap">
            <h3 class="ad-chart-title">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
              Perbandingan Modal vs. Equity
            </h3>
            <span class="ad-chart-sub">Valuasi aktif ${ctx.escapeHtml(data.assetName)}</span>
          </div>
          <span class="ad-delta-pill ${deltaClass} tabular">
            ${ctx.escapeHtml(formatSignedPct(data.unrealizedPlPct))}
          </span>
        </div>

        ${hasData ? `
          <div class="ad-comp-bars">
            <div class="ad-comp-row">
              <div class="ad-comp-meta">
                <span class="ad-comp-label"><span class="ad-comp-dot is-modal"></span>Total Modal</span>
                <span class="ad-comp-val tabular">${ctx.escapeHtml(modalLabel)}</span>
              </div>
              <div class="ad-comp-track">
                <div class="ad-comp-fill is-modal" style="width:${modalPct}%"></div>
              </div>
            </div>

            <div class="ad-comp-row">
              <div class="ad-comp-meta">
                <span class="ad-comp-label"><span class="ad-comp-dot ${isProfit ? 'is-equity' : 'is-loss'}"></span>Total Equity</span>
                <span class="ad-comp-val tabular">${ctx.escapeHtml(equityLabel)}</span>
              </div>
              <div class="ad-comp-track">
                <div class="ad-comp-fill ${isProfit ? 'is-equity' : 'is-loss'}" style="width:${equityPct}%"></div>
              </div>
            </div>
          </div>

          <svg class="ad-comp-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true" style="display:none">
            <defs>
              <linearGradient id="adEquityBlueGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#2563EB"/>
                <stop offset="100%" stop-color="#0EA5E9"/>
              </linearGradient>
              <linearGradient id="adEquityLossGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#DC2626"/>
                <stop offset="100%" stop-color="#F87171"/>
              </linearGradient>
            </defs>
            <rect x="0" y="18" width="${modalBarW}" height="24" rx="7" fill="#93C5FD"/>
            <rect x="0" y="64" width="${equityBarW}" height="24" rx="7" fill="${equityBarColor}"/>
          </svg>
        ` : `
          <div class="ad-chart-empty">
            Belum ada posisi aktif. Catat transaksi beli di Jurnal untuk melihat perbandingan Modal vs. Equity.
          </div>
        `}
      </div>
    `;
  }

  // --------------------------------------------------------------------------
  // Sub-Tab A: Portofolio Aktif (Adaptive 4 Groups)
  // --------------------------------------------------------------------------

  function renderHoldingCard(h, cfg) {
    const plClass = h.unrealizedPlIdr > 0 ? 'is-pos' : (h.unrealizedPlIdr < 0 ? 'is-neg' : 'is-flat');
    const plRpText = maskMoney(formatSignedRp(h.unrealizedPlIdr));
    const plPctText = formatSignedPct(h.unrealizedPlPct);
    const mvRpText = maskMoney(ctx.formatRp(h.marketValueIdr));
    const modalRpText = maskMoney(ctx.formatRp(h.costIdr));

    const editPriceBtn = (label) => `
      <button type="button" class="ad-edit-price-btn" data-ad-action="edit-price"
        data-ticker="${ctx.escapeHtml(h.ticker)}" title="Ubah ${ctx.escapeHtml(label)}">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
        <span>Edit</span>
      </button>
    `;

    // Group 1: Saham ID
    if (cfg.group === 'saham_id') {
      const shares = Math.round(h.qty * 100);
      return `
        <article class="ad-holding-card">
          <div class="ad-holding-top">
            <div class="ad-holding-id">
              <span class="ad-ticker-badge">${ctx.escapeHtml(h.ticker)}</span>
              <span class="ad-holding-qty tabular">${ctx.escapeHtml(formatNumberId(h.qty, 2))} Lot <small>(${ctx.escapeHtml(shares.toLocaleString('id-ID'))} lbr)</small></span>
            </div>
            <div class="ad-holding-pl ${plClass} tabular">
              <span class="ad-pl-rp">${ctx.escapeHtml(plRpText)}</span>
              <span class="ad-pl-pct">${ctx.escapeHtml(plPctText)}</span>
            </div>
          </div>
          <div class="ad-holding-grid">
            <div class="ad-kv">
              <span class="ad-kv-label">Harga Avg</span>
              <span class="ad-kv-val tabular">${ctx.escapeHtml(ctx.formatRp(h.avgPrice))}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Harga Saat Ini ${editPriceBtn('Harga Saat Ini')}</span>
              <span class="ad-kv-val is-editable tabular">${ctx.escapeHtml(ctx.formatRp(h.currentPrice))}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Total Modal</span>
              <span class="ad-kv-val tabular">${ctx.escapeHtml(modalRpText)}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Nilai Pasar</span>
              <span class="ad-kv-val is-strong tabular">${ctx.escapeHtml(mvRpText)}</span>
            </div>
          </div>
        </article>
      `;
    }

    // Group 2: US Stock & US ETF
    if (cfg.group === 'us_equity') {
      const mvUsdText = ctx.getHideBalance() ? '$ •••••' : formatUsdVal(h.marketValueUsd, 2);
      return `
        <article class="ad-holding-card">
          <div class="ad-holding-top">
            <div class="ad-holding-id">
              <span class="ad-ticker-badge is-us">${ctx.escapeHtml(h.ticker)}</span>
              <span class="ad-holding-qty tabular">${ctx.escapeHtml(formatNumberId(h.qty, 6))} Shares</span>
            </div>
            <div class="ad-holding-pl ${plClass} tabular">
              <span class="ad-pl-rp">${ctx.escapeHtml(plRpText)}</span>
              <span class="ad-pl-pct">${ctx.escapeHtml(plPctText)}</span>
            </div>
          </div>
          <div class="ad-holding-grid">
            <div class="ad-kv">
              <span class="ad-kv-label">Harga Avg ($)</span>
              <span class="ad-kv-val tabular">${ctx.escapeHtml(formatUsdVal(h.avgPrice, 2))}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Harga Saat Ini ($) ${editPriceBtn('Harga Saat Ini ($)')}</span>
              <span class="ad-kv-val is-editable tabular">${ctx.escapeHtml(formatUsdVal(h.currentPrice, 2))}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Nilai Pasar ($)</span>
              <span class="ad-kv-val is-strong tabular">${ctx.escapeHtml(mvUsdText)}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Setara Rupiah</span>
              <span class="ad-kv-val is-strong tabular">${ctx.escapeHtml(mvRpText)}</span>
            </div>
          </div>
          <div class="ad-holding-foot tabular">
            <span>Modal: ${ctx.escapeHtml(modalRpText)}</span>
            <span>Kurs acuan: ${ctx.escapeHtml(ctx.formatRp(h.effectiveUsdRate))}/USD</span>
          </div>
        </article>
      `;
    }

    // Group 3: BTC & Gold
    if (cfg.group === 'unit_idr') {
      const dec = cfg.decimals || 4;
      const isBtc = cfg.name === 'BTC';
      return `
        <article class="ad-holding-card">
          <div class="ad-holding-top">
            <div class="ad-holding-id">
              <div class="ad-holding-id-row">
                <span class="ad-ticker-badge is-commodity">${ctx.escapeHtml(cfg.name)}</span>
                ${isBtc ? `
                  <button type="button" class="ad-edit-price-btn" data-ad-action="edit-btc-purchase" title="Ubah data pembelian BTC">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                    <span>Edit Beli</span>
                  </button>
                ` : ''}
              </div>
              <span class="ad-holding-qty tabular">${ctx.escapeHtml(formatNumberId(h.qty, dec))} ${ctx.escapeHtml(cfg.unitLabel)}</span>
            </div>
            <div class="ad-holding-pl ${plClass} tabular">
              <span class="ad-pl-rp">${ctx.escapeHtml(plRpText)}</span>
              <span class="ad-pl-pct">${ctx.escapeHtml(plPctText)}</span>
            </div>
          </div>
          <div class="ad-holding-grid">
            <div class="ad-kv">
              <span class="ad-kv-label">Harga Avg / ${ctx.escapeHtml(cfg.unitLabel)}</span>
              <span class="ad-kv-val tabular">${ctx.escapeHtml(ctx.formatRp(h.avgPrice))}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">
                Harga Saat Ini
                ${isBtc
                  ? '<span class="ad-live-tag">Live</span>'
                  : editPriceBtn('Harga Saat Ini')}
              </span>
              <span class="ad-kv-val ${isBtc ? 'is-strong' : 'is-editable'} tabular">${ctx.escapeHtml(ctx.formatRp(h.currentPrice))}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Total Modal</span>
              <span class="ad-kv-val tabular">${ctx.escapeHtml(modalRpText)}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Nilai Pasar</span>
              <span class="ad-kv-val is-strong tabular">${ctx.escapeHtml(mvRpText)}</span>
            </div>
          </div>
        </article>
      `;
    }

    // Group 4A: USD Cash
    if (cfg.subGroup === 'usd_cash') {
      const usdBalText = ctx.getHideBalance() ? '$ •••••' : formatUsdVal(h.qty, 2);
      return `
        <article class="ad-holding-card">
          <div class="ad-holding-top">
            <div class="ad-holding-id">
              <span class="ad-ticker-badge is-us">USD</span>
              <span class="ad-holding-qty tabular">Saldo ${ctx.escapeHtml(usdBalText)}</span>
            </div>
            <div class="ad-holding-pl ${plClass} tabular">
              <span class="ad-pl-rp">${ctx.escapeHtml(plRpText)}</span>
              <span class="ad-pl-pct">${ctx.escapeHtml(plPctText)}</span>
            </div>
          </div>
          <div class="ad-holding-grid">
            <div class="ad-kv">
              <span class="ad-kv-label">Total Modal (Rp)</span>
              <span class="ad-kv-val tabular">${ctx.escapeHtml(modalRpText)}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Kurs Avg Beli</span>
              <span class="ad-kv-val tabular">${ctx.escapeHtml(ctx.formatRp(h.avgPrice))}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Kurs Saat Ini ${editPriceBtn('Kurs Saat Ini')}</span>
              <span class="ad-kv-val is-editable tabular">${ctx.escapeHtml(ctx.formatRp(h.currentPrice))}</span>
            </div>
            <div class="ad-kv">
              <span class="ad-kv-label">Nilai Saat Ini</span>
              <span class="ad-kv-val is-strong tabular">${ctx.escapeHtml(mvRpText)}</span>
            </div>
          </div>
        </article>
      `;
    }

    // Group 4B: RDPU & Bonds
    return `
      <article class="ad-holding-card">
        <div class="ad-holding-top">
          <div class="ad-holding-id">
            <span class="ad-ticker-badge is-fixed">${ctx.escapeHtml(h.ticker)}</span>
            <span class="ad-holding-qty">${ctx.escapeHtml(cfg.groupLabel)}</span>
          </div>
          <div class="ad-holding-pl ${plClass} tabular">
            <span class="ad-pl-rp">${ctx.escapeHtml(plRpText)}</span>
            <span class="ad-pl-pct">${ctx.escapeHtml(plPctText)}</span>
          </div>
        </div>
        <div class="ad-holding-grid">
          <div class="ad-kv">
            <span class="ad-kv-label">Total Modal (Rp)</span>
            <span class="ad-kv-val tabular">${ctx.escapeHtml(modalRpText)}</span>
          </div>
          <div class="ad-kv">
            <span class="ad-kv-label">Nilai Saat Ini ${editPriceBtn('Nilai Saat Ini (Rp)')}</span>
            <span class="ad-kv-val is-editable is-strong tabular">${ctx.escapeHtml(mvRpText)}</span>
          </div>
        </div>
      </article>
    `;
  }

  function formatTimeHHMM(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    } catch (err) {
      return '';
    }
  }

  function renderPortfolioSubTab(data) {
    const isBtc = data.assetName === 'BTC';
    if (!data.holdings.length) {
      return `
        <div class="ad-empty-card card">
          <div class="ad-empty-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
          </div>
          <h4 class="ad-empty-title">Belum ada portofolio aktif di ${ctx.escapeHtml(data.assetName)}</h4>
          <p class="ad-empty-desc">
            ${isBtc
              ? `Saldo Tersedia BTC Anda saat ini <strong>${ctx.escapeHtml(maskMoney(ctx.formatRp(data.availableBalanceIdr)))}</strong>. Catat pembelian BTC untuk mulai memantau valuasi realtime.`
              : 'Catat transaksi pembelian pertama di Jurnal Transaksi untuk menghitung harga rata-rata, valuasi pasar, dan P/L secara otomatis.'}
          </p>
          <button type="button" class="btn-primary ad-empty-cta" data-ad-action="add-tx">
            + Catat Transaksi Pertama
          </button>
        </div>
      `;
    }

    let hintHtml = 'Ketuk <strong>Edit</strong> pada harga/nilai saat ini untuk memperbarui valuasi pasar.';
    if (isBtc) {
      const m = data.btcMarket || {};
      const timeStr = formatTimeHHMM(m.updatedAt);
      const srcText = m.loading
        ? 'Memperbarui harga pasar BTC/IDR...'
        : (m.priceIdr
          ? `Harga pasar BTC/IDR realtime (${ctx.escapeHtml(m.source || 'Market')}${timeStr ? ` • ${timeStr}` : ''})`
          : 'Harga pasar BTC/IDR otomatis mengikuti market saat online.');
      hintHtml = srcText;
    }

    return `
      <div class="ad-section-bar">
        <span class="ad-section-hint">${hintHtml}</span>
        <div class="ad-section-bar-actions">
          ${isBtc ? `
            <button type="button" class="ad-btn-refresh-sm" data-ad-action="refresh-btc-price" title="Perbarui harga BTC/IDR">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
            </button>
          ` : ''}
          <button type="button" class="ad-btn-add-sm" data-ad-action="add-tx">+ Transaksi</button>
        </div>
      </div>
      <div class="ad-holding-list">
        ${data.holdings.map((h) => renderHoldingCard(h, data.config)).join('')}
      </div>
    `;
  }

  // --------------------------------------------------------------------------
  // Sub-Tab B: Jurnal Transaksi
  // --------------------------------------------------------------------------

  function formatTxDetailLine(tx, cfg) {
    if (tx.action_type === 'dividend') {
      if (cfg.group === 'us_equity' && tx.price_per_unit > 0) {
        return `${cfg.dividendLabel}: ${formatUsdVal(tx.price_per_unit, 2)} (Kurs ${ctx.formatRp(tx.fx_rate_idr)})`;
      }
      return `${cfg.dividendLabel} masuk`;
    }
    if (cfg.group === 'saham_id') {
      const shares = Math.round(tx.quantity * 100);
      return `${formatNumberId(tx.quantity, 2)} Lot (${shares.toLocaleString('id-ID')} lbr) × ${ctx.formatRp(tx.price_per_unit)}`;
    }
    if (cfg.group === 'us_equity') {
      return `${formatNumberId(tx.quantity, 6)} Shares × ${formatUsdVal(tx.price_per_unit, 2)} • Kurs ${ctx.formatRp(tx.fx_rate_idr)}`;
    }
    if (cfg.group === 'unit_idr') {
      const dec = cfg.decimals || 4;
      return `${formatNumberId(tx.quantity, dec)} ${cfg.unitLabel} × ${ctx.formatRp(tx.price_per_unit)}`;
    }
    if (cfg.subGroup === 'usd_cash') {
      return `${formatUsdVal(tx.quantity, 2)} × Kurs ${ctx.formatRp(tx.price_per_unit || tx.fx_rate_idr)}`;
    }
    return `Nominal transaksi ${cfg.name}`;
  }

  function renderJournalSubTab(data) {
    const store = global.AssetJournalStore;
    const cfg = data.config;
    const isBtc = cfg.name === 'BTC';
    const headerHtml = `
      <div class="ad-journal-bar">
        <span class="ad-journal-count">${data.transactions.length} Transaksi Tercatat</span>
        <button type="button" class="btn-primary ad-btn-add" data-ad-action="add-tx">
          + Catat Transaksi
        </button>
      </div>
    `;

    if (!data.transactions.length) {
      return `
        ${headerHtml}
        <div class="ad-empty-card card">
          <h4 class="ad-empty-title">Jurnal Transaksi Masih Kosong</h4>
          <p class="ad-empty-desc">
            ${isBtc
              ? 'Catat transaksi Beli atau Jual untuk BTC.'
              : `Catat transaksi Beli, Jual, atau ${ctx.escapeHtml(cfg.dividendLabel)} untuk ${ctx.escapeHtml(data.assetName)}.`}
          </p>
        </div>
      `;
    }

    const rowsHtml = data.transactions.map((tx) => {
      const badgeClass = tx.action_type === 'buy'
        ? 'is-buy'
        : (tx.action_type === 'sell' ? 'is-sell' : 'is-div');
      const badgeLabel = tx.action_type === 'buy'
        ? 'BELI'
        : (tx.action_type === 'sell' ? 'JUAL' : cfg.dividendLabel.toUpperCase());
      const detailLine = formatTxDetailLine(tx, cfg);
      const totalRpText = maskMoney(ctx.formatRp(tx.total_idr));
      const usdSub = (cfg.group === 'us_equity' && tx.action_type !== 'dividend')
        ? formatUsdVal(tx.quantity * tx.price_per_unit, 2)
        : (cfg.subGroup === 'usd_cash' && tx.action_type !== 'dividend' ? formatUsdVal(tx.quantity, 2) : null);
      const toCashBadge = (isBtc && store && store.isSellToCash(tx))
        ? '<span class="ad-dest-pill">→ Sisa Kas</span>'
        : '';
      const cleanNote = (store && store.stripInternalTags) ? store.stripInternalTags(tx.note) : tx.note;

      return `
        <article class="ad-tx-card">
          <div class="ad-tx-main">
            <div class="ad-tx-top">
              <div class="ad-tx-badges">
                <span class="ad-action-pill ${badgeClass}">${ctx.escapeHtml(badgeLabel)}</span>
                <span class="ad-tx-ticker">${ctx.escapeHtml(tx.ticker)}</span>
                ${toCashBadge}
              </div>
              <span class="ad-tx-date tabular">${ctx.escapeHtml(formatDateId(tx.tx_date))}</span>
            </div>

            <div class="ad-tx-mid">
              <div class="ad-tx-info">
                <span class="ad-tx-detail tabular">${ctx.escapeHtml(detailLine)}</span>
                ${tx.fee_idr > 0 ? `<span class="ad-tx-fee tabular">Biaya/Fee: ${ctx.escapeHtml(ctx.formatRp(tx.fee_idr))}</span>` : ''}
                ${cleanNote ? `<span class="ad-tx-note">${ctx.escapeHtml(cleanNote)}</span>` : ''}
              </div>
              <div class="ad-tx-amount-col tabular">
                <span class="ad-tx-total">${ctx.escapeHtml(totalRpText)}</span>
                ${usdSub && !ctx.getHideBalance() ? `<span class="ad-tx-usd">${ctx.escapeHtml(usdSub)}</span>` : ''}
              </div>
            </div>
          </div>

          <div class="ad-tx-actions">
            <button type="button" class="ad-tx-btn" data-ad-action="edit-tx" data-tx-id="${ctx.escapeHtml(tx.id)}">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
              Edit
            </button>
            <button type="button" class="ad-tx-btn is-danger" data-ad-action="delete-tx" data-tx-id="${ctx.escapeHtml(tx.id)}">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
              Hapus
            </button>
          </div>
        </article>
      `;
    }).join('');

    return `
      ${headerHtml}
      <div class="ad-tx-list">${rowsHtml}</div>
    `;
  }

  // --------------------------------------------------------------------------
  // Main View Render
  // --------------------------------------------------------------------------

  function render() {
    const root = document.getElementById('view-asset-detail');
    if (!root || !uiState.assetName) return;

    const store = global.AssetJournalStore;
    if (!store) return;

    const data = store.computeAssetPortfolio(uiState.assetName, ctx.getUsdRate());
    const cfg = data.config;
    const isBtc = cfg.name === 'BTC';
    const user = ctx.getAuthUser();
    const syncBadge = user
      ? (data.pendingCount > 0 ? 'Menunggu Sync' : 'Cloud Sync')
      : 'Lokal';
    const syncClass = user ? (data.pendingCount > 0 ? 'is-pending' : 'is-cloud') : 'is-local';

    const unPlClass = data.unrealizedPlIdr > 0 ? 'is-pos' : (data.unrealizedPlIdr < 0 ? 'is-neg' : 'is-flat');
    const realizedDisplayVal = isBtc ? data.realizedPlIdr : data.totalRealizedAndDivIdr;
    const rePlClass = realizedDisplayVal > 0 ? 'is-pos' : (realizedDisplayVal < 0 ? 'is-neg' : 'is-flat');

    const equityUsdSub = (data.totalEquityUsd !== null && !ctx.getHideBalance())
      ? `<span class="ad-hero-usd tabular">${ctx.escapeHtml(formatUsdVal(data.totalEquityUsd, 2))} &middot; Kurs ${ctx.escapeHtml(ctx.formatRp(data.effectiveUsdRate))}</span>`
      : '';

    const realizedBreakdown = (!isBtc && (data.realizedPlIdr !== 0 || data.dividendIdr !== 0))
      ? `<span class="ad-stat-sub tabular">Jual ${ctx.escapeHtml(maskMoney(formatSignedRp(data.realizedPlIdr)))} &middot; ${ctx.escapeHtml(cfg.dividendLabel)} ${ctx.escapeHtml(maskMoney(ctx.formatRp(data.dividendIdr)))}</span>`
      : '';

    let summaryHeadRightHtml = '<button type="button" class="ad-quick-add-btn" data-ad-action="add-tx">+ Catat</button>';
    if (isBtc) {
      const m = data.btcMarket || {};
      const liveText = m.loading
        ? 'Memuat BTC/IDR...'
        : (m.priceIdr ? `1 BTC ≈ ${ctx.formatRp(m.priceIdr)}` : 'Refresh BTC/IDR');
      summaryHeadRightHtml = `
        <button type="button" class="ad-btc-live-pill tabular" data-ad-action="refresh-btc-price" title="Ketuk untuk perbarui harga pasar BTC/IDR">
          <span class="ad-live-dot"></span>
          <span>${ctx.escapeHtml(liveText)}</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
        </button>
      `;
    }

    root.innerHTML = `
      <div class="stack-md ad-page">
        <!-- Sticky-style Detail Header -->
        <div class="ad-topbar">
          <button type="button" class="ad-back-btn" data-ad-action="back-home" aria-label="Kembali ke Home">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/></svg>
            <span>Home</span>
          </button>

          <div class="ad-title-center">
            <span class="ad-asset-dot" style="background:${cfg.accentColor}"></span>
            <h1 class="ad-asset-title">${ctx.escapeHtml(data.assetName)}</h1>
          </div>

          <span class="ad-sync-pill ${syncClass}">${ctx.escapeHtml(syncBadge)}</span>
        </div>

        <!-- Summary Card (Fintech Blue-White) -->
        <section class="ad-summary-card">
          <div class="ad-summary-head">
            <span class="ad-group-chip">${ctx.escapeHtml(cfg.groupLabel)}</span>
            ${summaryHeadRightHtml}
          </div>

          <div class="ad-hero-equity">
            <span class="ad-hero-label">Total Equity (Nilai Saat Ini)</span>
            <div class="ad-hero-val tabular">${ctx.escapeHtml(maskMoney(ctx.formatRp(data.totalEquityIdr)))}</div>
            ${equityUsdSub}
          </div>

          <div class="ad-summary-grid ${isBtc ? 'is-btc-grid' : ''}">
            ${isBtc ? `
              <div class="ad-stat-box is-rdn">
                <span class="ad-stat-label">Saldo Tersedia (RDN BTC)</span>
                <span class="ad-stat-val is-blue tabular">${ctx.escapeHtml(maskMoney(ctx.formatRp(data.availableBalanceIdr)))}</span>
                <span class="ad-stat-sub tabular">Alokasi: ${ctx.escapeHtml(maskMoney(ctx.formatRp(data.allocatedIdr)))}</span>
              </div>
            ` : ''}

            <div class="ad-stat-box">
              <span class="ad-stat-label">Total Modal</span>
              <span class="ad-stat-val tabular">${ctx.escapeHtml(maskMoney(ctx.formatRp(data.totalModalIdr)))}</span>
            </div>

            <div class="ad-stat-box">
              <span class="ad-stat-label">Unrealized P/L</span>
              <span class="ad-stat-val ${unPlClass} tabular">${ctx.escapeHtml(maskMoney(formatSignedRp(data.unrealizedPlIdr)))}</span>
              <span class="ad-stat-pill ${unPlClass} tabular">${ctx.escapeHtml(formatSignedPct(data.unrealizedPlPct))}</span>
            </div>

            <div class="ad-stat-box ${isBtc ? '' : 'is-wide'}">
              <span class="ad-stat-label">${isBtc ? 'Realized P/L' : `Realized P/L + ${ctx.escapeHtml(cfg.dividendLabel)}`}</span>
              <span class="ad-stat-val ${rePlClass} tabular">${ctx.escapeHtml(maskMoney(formatSignedRp(realizedDisplayVal)))}</span>
              ${realizedBreakdown}
            </div>
          </div>
        </section>

        <!-- Comparison Chart: Total Modal vs Total Equity -->
        ${renderComparisonChart(data)}

        <!-- Sub-Tab Switcher -->
        <div class="ad-subtabs" role="tablist" aria-label="Sub-tab Detail Aset">
          <button type="button" role="tab" class="ad-subtab-btn ${uiState.subTab === 'portfolio' ? 'active' : ''}"
            aria-selected="${uiState.subTab === 'portfolio' ? 'true' : 'false'}"
            data-ad-action="switch-subtab" data-subtab="portfolio">
            Portofolio Aktif
            <span class="ad-subtab-badge">${data.holdings.length}</span>
          </button>
          <button type="button" role="tab" class="ad-subtab-btn ${uiState.subTab === 'journal' ? 'active' : ''}"
            aria-selected="${uiState.subTab === 'journal' ? 'true' : 'false'}"
            data-ad-action="switch-subtab" data-subtab="journal">
            Jurnal Transaksi
            <span class="ad-subtab-badge">${data.transactions.length}</span>
          </button>
        </div>

        <!-- Sub-Tab Panel -->
        <section class="ad-subtab-panel">
          ${uiState.subTab === 'portfolio' ? renderPortfolioSubTab(data) : renderJournalSubTab(data)}
        </section>
      </div>
    `;
  }

  // --------------------------------------------------------------------------
  // Modal: Edit Manual Current Price / Valuation
  // --------------------------------------------------------------------------

  function openEditPriceModal(ticker) {
    const store = global.AssetJournalStore;
    const data = store.computeAssetPortfolio(uiState.assetName, ctx.getUsdRate());
    const cfg = data.config;
    const holding = data.holdings.find((h) => h.ticker.toUpperCase() === String(ticker || '').toUpperCase());
    if (!holding) return;

    const isUsdInput = cfg.group === 'us_equity';
    const fieldLabel = cfg.group === 'saham_id'
      ? `Harga Saat Ini ${holding.ticker} (Rp / lembar)`
      : (cfg.group === 'us_equity'
        ? `Harga Saat Ini ${holding.ticker} (USD / share)`
        : (cfg.group === 'unit_idr'
          ? `Harga Saat Ini ${cfg.name} (Rp / ${cfg.unitLabel})`
          : (cfg.subGroup === 'usd_cash'
            ? 'Kurs USD/IDR Saat Ini (Rp)'
            : `Nilai Pasar Saat Ini ${holding.ticker} (Rp)`)));

    const currentFormatted = isUsdInput
      ? String(Number(holding.currentPrice.toFixed(4)))
      : Math.round(holding.currentPrice).toLocaleString('id-ID');

    ctx.openModal(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h3 class="sheet-title">Update Valuasi — ${ctx.escapeHtml(holding.ticker)}</h3>
        <button type="button" class="icon-btn" data-action="close-modal">&times;</button>
      </div>
      <form id="ad-price-form" class="ad-form">
        <div class="form-group">
          <label class="form-label" for="ad-price-input">${ctx.escapeHtml(fieldLabel)}</label>
          <div class="ad-input-wrap">
            <span class="ad-input-prefix">${isUsdInput ? '$' : 'Rp'}</span>
            <input id="ad-price-input" class="form-input ad-has-prefix tabular" type="text"
              inputmode="${isUsdInput ? 'decimal' : 'numeric'}"
              value="${ctx.escapeHtml(currentFormatted)}" required autocomplete="off" />
          </div>
          <span class="ad-field-hint">
            ${cfg.subGroup === 'idr_fund'
              ? `Modal saat ini: ${ctx.escapeHtml(ctx.formatRp(holding.costIdr))}`
              : `Harga rata-rata beli: ${ctx.escapeHtml(isUsdInput ? formatUsdVal(holding.avgPrice, 2) : ctx.formatRp(holding.avgPrice))}`}
          </span>
        </div>

        <div class="sheet-footer">
          ${holding.hasManualPrice ? `<button type="button" class="btn-secondary" id="ad-price-reset">Reset Default</button>` : `<button type="button" class="btn-secondary" data-action="close-modal">Batal</button>`}
          <button type="submit" class="btn-primary" style="flex:1">Simpan Valuasi</button>
        </div>
      </form>
    `);

    const inp = document.getElementById('ad-price-input');
    if (inp) {
      if (!isUsdInput) {
        inp.addEventListener('input', () => formatIdrLive(inp));
      }
      setTimeout(() => { inp.focus(); inp.select(); }, 60);
    }

    const resetBtn = document.getElementById('ad-price-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        store.setManualPrice(cfg.name, holding.ticker, null);
        ctx.closeModal();
        render();
        ctx.showToast('Valuasi dikembalikan ke default');
      });
    }

    const form = document.getElementById('ad-price-form');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const val = isUsdInput ? parseFlexNumber(inp.value) : parseIdrInput(inp.value);
        if (!isFinite(val) || val < 0) {
          ctx.showToast('Masukkan angka harga/nilai yang valid');
          inp.focus();
          return;
        }
        store.setManualPrice(cfg.name, holding.ticker, val);
        ctx.closeModal();
        render();
        ctx.showToast(`Valuasi ${holding.ticker} diperbarui`);
      });
    }
  }

  // --------------------------------------------------------------------------
  // Modal: Adaptive Add / Edit Transaction Form
  // --------------------------------------------------------------------------

  function openTransactionModal(editTx = null) {
    const store = global.AssetJournalStore;
    const cfg = store.getAssetConfig(uiState.assetName);
    const isBtc = cfg.name === 'BTC';
    const isEdit = Boolean(editTx);
    const liveFx = Math.round(ctx.getUsdRate() || 16000);
    const currentData = store.computeAssetPortfolio(cfg.name, liveFx);
    const btcMarket = isBtc ? (store.getBtcMarketState() || {}) : {};
    const btcLivePrice = isBtc && btcMarket.priceIdr > 0 ? Math.round(btcMarket.priceIdr) : 0;

    // Available balance cap for BTC Buy (if editing an existing buy, add back its previous total+fee)
    const editPrevBuyCost = (isBtc && isEdit && editTx.action_type === 'buy')
      ? (Math.round(Number(editTx.total_idr) || 0) + Math.round(Number(editTx.fee_idr) || 0))
      : 0;
    const maxBtcBuyIdr = isBtc ? Math.max(0, currentData.availableBalanceIdr + editPrevBuyCost) : Infinity;

    // Max BTC qty available to sell (if editing an existing sell, add back its previous qty)
    const activeBtcHolding = isBtc && currentData.holdings[0] ? currentData.holdings[0] : null;
    const editPrevSellQty = (isBtc && isEdit && editTx.action_type === 'sell')
      ? (Number(editTx.quantity) || 0)
      : 0;
    const maxBtcSellQty = isBtc ? Math.max(0, (activeBtcHolding ? activeBtcHolding.qty : 0) + editPrevSellQty) : Infinity;

    let currentAction = editTx ? editTx.action_type : 'buy';
    if (isBtc && currentAction === 'dividend') currentAction = 'buy';

    let btcSellDest = (isBtc && isEdit && store.isSellToCash(editTx)) ? 'cash' : 'rdn';
    let btcSellUseMaxQty = false;

    const initTicker = editTx
      ? editTx.ticker
      : (cfg.hasTicker && !cfg.tickerOptional ? '' : (cfg.tickerOptional ? '' : cfg.defaultTicker));
    const initQty = editTx && editTx.quantity > 0 ? String(editTx.quantity) : '';
    const initPrice = editTx && editTx.price_per_unit > 0
      ? (cfg.group === 'us_equity' ? String(editTx.price_per_unit) : Math.round(editTx.price_per_unit).toLocaleString('id-ID'))
      : (isBtc && btcLivePrice > 0 ? btcLivePrice.toLocaleString('id-ID') : '');
    const initFx = editTx && editTx.fx_rate_idr > 1000
      ? Math.round(editTx.fx_rate_idr).toLocaleString('id-ID')
      : liveFx.toLocaleString('id-ID');
    const initTotalIdr = editTx && editTx.total_idr > 0
      ? Math.round(editTx.total_idr).toLocaleString('id-ID')
      : '';
    const initFee = editTx && editTx.fee_idr > 0
      ? Math.round(editTx.fee_idr).toLocaleString('id-ID')
      : '';
    const initDate = editTx ? editTx.tx_date : store.getTodayIso();
    const initNote = editTx
      ? (store.stripInternalTags ? store.stripInternalTags(editTx.note) : (editTx.note || ''))
      : '';

    ctx.openModal(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h3 class="sheet-title">${isEdit ? 'Edit Transaksi' : 'Catat Transaksi'} — ${ctx.escapeHtml(cfg.name)}</h3>
        <button type="button" class="icon-btn" data-action="close-modal">&times;</button>
      </div>

      <form id="ad-tx-form" class="ad-form">
        <!-- Transaction Type Segmented Control -->
        <div class="form-group">
          <label class="form-label">Tipe Transaksi</label>
          <div class="ad-type-switch ${isBtc ? 'is-two-col' : ''}" id="ad-type-switch">
            <button type="button" class="ad-type-btn ${currentAction === 'buy' ? 'active is-buy' : ''}" data-tx-type="buy">Beli</button>
            <button type="button" class="ad-type-btn ${currentAction === 'sell' ? 'active is-sell' : ''}" data-tx-type="sell">Jual</button>
            ${isBtc ? '' : `<button type="button" class="ad-type-btn ${currentAction === 'dividend' ? 'active is-div' : ''}" data-tx-type="dividend">${ctx.escapeHtml(cfg.dividendLabel)}</button>`}
          </div>
        </div>

        <!-- Adaptive Fields Container -->
        <div id="ad-adaptive-fields" class="ad-adaptive-fields"></div>

        <!-- Live Calculation Preview -->
        <div id="ad-calc-preview" class="ad-calc-preview tabular"></div>

        <!-- Date & Optional Note -->
        <div class="ad-row-2">
          <div class="form-group">
            <label class="form-label" for="ad-tx-date">Tanggal Transaksi</label>
            <input id="ad-tx-date" class="form-input" type="date" value="${ctx.escapeHtml(initDate)}" required />
          </div>
          <div class="form-group" id="ad-fee-group">
            <label class="form-label" for="ad-tx-fee">Biaya / Fee (Rp)</label>
            <input id="ad-tx-fee" class="form-input tabular" type="text" inputmode="numeric"
              placeholder="0 (opsional)" value="${ctx.escapeHtml(initFee)}" autocomplete="off" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="ad-tx-note">Catatan (opsional)</label>
          <input id="ad-tx-note" class="form-input" type="text" maxlength="140"
            placeholder="${isBtc ? 'cth: DCA bulanan, ambil profit...' : 'cth: DCA bulanan, ambil profit, kupon seri...'}" value="${ctx.escapeHtml(initNote)}" />
        </div>

        <div class="sheet-footer">
          <button type="button" class="btn-secondary" data-action="close-modal">Batal</button>
          <button type="submit" class="btn-primary" id="ad-tx-submit" style="flex:1">
            ${isEdit ? 'Simpan Perubahan' : 'Simpan Transaksi'}
          </button>
        </div>
      </form>
    `);

    const fieldsEl = document.getElementById('ad-adaptive-fields');
    const previewEl = document.getElementById('ad-calc-preview');
    const feeGroup = document.getElementById('ad-fee-group');
    const feeInput = document.getElementById('ad-tx-fee');

    if (feeInput) {
      feeInput.addEventListener('input', () => {
        formatIdrLive(feeInput);
        updatePreview();
      });
    }

    function renderAdaptiveFields(action, preserveValues = {}) {
      const tickerVal = preserveValues.ticker !== undefined ? preserveValues.ticker : initTicker;
      const qtyVal = preserveValues.qty !== undefined ? preserveValues.qty : initQty;
      const priceVal = preserveValues.price !== undefined ? preserveValues.price : initPrice;
      const fxVal = preserveValues.fx !== undefined ? preserveValues.fx : initFx;
      const totalVal = preserveValues.total !== undefined ? preserveValues.total : initTotalIdr;

      if (feeGroup) {
        feeGroup.style.display = action === 'dividend' ? 'none' : '';
      }

      const tickerFieldHtml = cfg.hasTicker ? `
        <div class="form-group">
          <label class="form-label" for="ad-f-ticker">${ctx.escapeHtml(cfg.tickerLabel)}</label>
          <input id="ad-f-ticker" class="form-input ${cfg.group === 'saham_id' || cfg.group === 'us_equity' ? 'is-upper' : ''}"
            type="text" maxlength="24" placeholder="${ctx.escapeHtml(cfg.tickerPlaceholder)}"
            value="${ctx.escapeHtml(tickerVal)}" ${cfg.tickerOptional ? '' : 'required'} autocomplete="off" />
        </div>
      ` : '';

      // Special BTC Rupiah-based Buy & Sell form
      if (isBtc) {
        btcSellUseMaxQty = false;
        if (action === 'buy') {
          fieldsEl.innerHTML = `
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-total">Nominal Beli (Rp)</label>
                <span class="ad-avail-hint tabular">Tersedia: <strong>${ctx.escapeHtml(ctx.formatRp(maxBtcBuyIdr))}</strong></span>
              </div>
              <div class="ad-input-with-max">
                <div class="ad-input-wrap" style="flex:1">
                  <span class="ad-input-prefix">Rp</span>
                  <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                    placeholder="cth: 1.000.000" value="${ctx.escapeHtml(totalVal)}" required autocomplete="off" />
                </div>
                <button type="button" class="ad-max-btn" id="ad-btc-max-buy" ${maxBtcBuyIdr <= 0 ? 'disabled' : ''}>Max</button>
              </div>
            </div>
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-price">Harga BTC saat beli (Rp)</label>
                ${btcLivePrice > 0 ? `<button type="button" class="ad-use-live-btn tabular" id="ad-btc-use-live">Live: ${ctx.escapeHtml(ctx.formatRp(btcLivePrice))}</button>` : ''}
              </div>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-price" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="cth: 800.000.000" value="${ctx.escapeHtml(priceVal)}" required autocomplete="off" />
              </div>
            </div>
          `;
        } else {
          // BTC Sell
          const estMaxSellIdr = btcLivePrice > 0
            ? Math.round(maxBtcSellQty * btcLivePrice)
            : (activeBtcHolding ? activeBtcHolding.marketValueIdr : 0);
          fieldsEl.innerHTML = `
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-total">Nominal Jual (Rp)</label>
                <span class="ad-avail-hint tabular">Aktif: <strong>${ctx.escapeHtml(formatNumberId(maxBtcSellQty, 8))} BTC</strong></span>
              </div>
              <div class="ad-input-with-max">
                <div class="ad-input-wrap" style="flex:1">
                  <span class="ad-input-prefix">Rp</span>
                  <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                    placeholder="cth: 1.200.000" value="${ctx.escapeHtml(totalVal)}" required autocomplete="off" />
                </div>
                <button type="button" class="ad-max-btn" id="ad-btc-max-sell" ${maxBtcSellQty <= 1e-10 ? 'disabled' : ''}>Max</button>
              </div>
              ${estMaxSellIdr > 0 ? `<span class="ad-field-hint tabular">Estimasi nilai penuh saat ini: ${ctx.escapeHtml(ctx.formatRp(estMaxSellIdr))}</span>` : ''}
            </div>
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-price">Harga BTC saat jual (Rp)</label>
                ${btcLivePrice > 0 ? `<button type="button" class="ad-use-live-btn tabular" id="ad-btc-use-live">Live: ${ctx.escapeHtml(ctx.formatRp(btcLivePrice))}</button>` : ''}
              </div>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-price" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="cth: 1.500.000.000" value="${ctx.escapeHtml(priceVal)}" required autocomplete="off" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Tujuan Dana Hasil Jual</label>
              <div class="ad-dest-switch" id="ad-btc-dest-switch">
                <button type="button" class="ad-dest-btn ${btcSellDest === 'rdn' ? 'active' : ''}" data-dest="rdn">Saldo Tersedia BTC</button>
                <button type="button" class="ad-dest-btn ${btcSellDest === 'cash' ? 'active' : ''}" data-dest="cash">Masuk ke Sisa Kas</button>
              </div>
            </div>
          `;
        }

        // Bind BTC-specific helper buttons
        const maxBuyBtn = document.getElementById('ad-btc-max-buy');
        const maxSellBtn = document.getElementById('ad-btc-max-sell');
        const useLiveBtn = document.getElementById('ad-btc-use-live');
        const destSwitch = document.getElementById('ad-btc-dest-switch');
        const totalEl = document.getElementById('ad-f-total');
        const priceEl = document.getElementById('ad-f-price');

        if (maxBuyBtn && totalEl) {
          maxBuyBtn.addEventListener('click', () => {
            const feeNow = Math.max(0, parseIdrInput(feeInput ? feeInput.value : '') || 0);
            const maxNominal = Math.max(0, maxBtcBuyIdr - feeNow);
            totalEl.value = maxNominal > 0 ? Math.round(maxNominal).toLocaleString('id-ID') : '';
            updatePreview();
          });
        }
        if (maxSellBtn && totalEl) {
          maxSellBtn.addEventListener('click', () => {
            const sellPrice = parseIdrInput(priceEl ? priceEl.value : '') || btcLivePrice || (activeBtcHolding ? activeBtcHolding.currentPrice : 0);
            if (sellPrice > 0 && priceEl && !parseIdrInput(priceEl.value)) {
              priceEl.value = Math.round(sellPrice).toLocaleString('id-ID');
            }
            const fullIdr = Math.round(maxBtcSellQty * sellPrice);
            totalEl.value = fullIdr > 0 ? fullIdr.toLocaleString('id-ID') : '';
            btcSellUseMaxQty = true;
            updatePreview();
          });
        }
        if (useLiveBtn && priceEl && btcLivePrice > 0) {
          useLiveBtn.addEventListener('click', () => {
            priceEl.value = btcLivePrice.toLocaleString('id-ID');
            if (btcSellUseMaxQty && totalEl) {
              totalEl.value = Math.round(maxBtcSellQty * btcLivePrice).toLocaleString('id-ID');
            }
            updatePreview();
          });
        }
        if (destSwitch) {
          destSwitch.addEventListener('click', (e) => {
            const b = e.target.closest('[data-dest]');
            if (!b) return;
            btcSellDest = b.dataset.dest === 'cash' ? 'cash' : 'rdn';
            destSwitch.querySelectorAll('.ad-dest-btn').forEach((btn) => {
              btn.classList.toggle('active', btn.dataset.dest === btcSellDest);
            });
            updatePreview();
          });
        }
        if (totalEl) {
          totalEl.addEventListener('input', () => {
            btcSellUseMaxQty = false;
            formatIdrLive(totalEl);
            updatePreview();
          });
        }
        if (priceEl) {
          priceEl.addEventListener('input', () => {
            formatIdrLive(priceEl);
            if (btcSellUseMaxQty && totalEl) {
              const pNow = parseIdrInput(priceEl.value) || 0;
              if (pNow > 0) totalEl.value = Math.round(maxBtcSellQty * pNow).toLocaleString('id-ID');
            }
            updatePreview();
          });
        }

        updatePreview();
        return;
      }

      // Dividend / Kupon form (non-BTC assets)
      if (action === 'dividend') {
        if (cfg.group === 'us_equity') {
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="ad-row-2">
              <div class="form-group">
                <label class="form-label" for="ad-f-price">Nominal ${ctx.escapeHtml(cfg.dividendLabel)} ($)</label>
                <div class="ad-input-wrap">
                  <span class="ad-input-prefix">$</span>
                  <input id="ad-f-price" class="form-input ad-has-prefix tabular" type="text" inputmode="decimal"
                    placeholder="cth: 12.50" value="${ctx.escapeHtml(priceVal)}" required autocomplete="off" />
                </div>
              </div>
              <div class="form-group">
                <label class="form-label" for="ad-f-fx">Kurs Rp / USD</label>
                <input id="ad-f-fx" class="form-input tabular" type="text" inputmode="numeric"
                  placeholder="16.000" value="${ctx.escapeHtml(fxVal)}" required autocomplete="off" />
              </div>
            </div>
          `;
        } else {
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="form-group">
              <label class="form-label" for="ad-f-total">Nominal ${ctx.escapeHtml(cfg.dividendLabel)} (Rp)</label>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="cth: 250.000" value="${ctx.escapeHtml(totalVal)}" required autocomplete="off" />
              </div>
            </div>
          `;
        }
      }
      // Group 1: Saham ID (Buy / Sell)
      else if (cfg.group === 'saham_id') {
        fieldsEl.innerHTML = `
          ${tickerFieldHtml}
          <div class="ad-row-2">
            <div class="form-group">
              <label class="form-label" for="ad-f-qty">Jumlah Lot (1 lot = 100 lbr)</label>
              <input id="ad-f-qty" class="form-input tabular" type="text" inputmode="decimal"
                placeholder="cth: 10" value="${ctx.escapeHtml(qtyVal)}" required autocomplete="off" />
            </div>
            <div class="form-group">
              <label class="form-label" for="ad-f-price">Harga per Lembar (Rp)</label>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-price" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="cth: 9.500" value="${ctx.escapeHtml(priceVal)}" required autocomplete="off" />
              </div>
            </div>
          </div>
        `;
      }
      // Group 2: US Stock & US ETF (Buy / Sell)
      else if (cfg.group === 'us_equity') {
        fieldsEl.innerHTML = `
          ${tickerFieldHtml}
          <div class="ad-row-2">
            <div class="form-group">
              <label class="form-label" for="ad-f-qty">Jumlah Shares</label>
              <input id="ad-f-qty" class="form-input tabular" type="text" inputmode="decimal"
                placeholder="cth: 0.525" value="${ctx.escapeHtml(qtyVal)}" required autocomplete="off" />
            </div>
            <div class="form-group">
              <label class="form-label" for="ad-f-price">Harga per Share ($)</label>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">$</span>
                <input id="ad-f-price" class="form-input ad-has-prefix tabular" type="text" inputmode="decimal"
                  placeholder="cth: 485.20" value="${ctx.escapeHtml(priceVal)}" required autocomplete="off" />
              </div>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="ad-f-fx">Kurs Rp / USD</label>
            <div class="ad-input-wrap">
              <span class="ad-input-prefix">Rp</span>
              <input id="ad-f-fx" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                placeholder="16.000" value="${ctx.escapeHtml(fxVal)}" required autocomplete="off" />
            </div>
          </div>
        `;
      }
      // Group 3: Gold (Buy / Sell)
      else if (cfg.group === 'unit_idr') {
        fieldsEl.innerHTML = `
          <div class="ad-row-2">
            <div class="form-group">
              <label class="form-label" for="ad-f-qty">Jumlah (${ctx.escapeHtml(cfg.unitLabel)})</label>
              <input id="ad-f-qty" class="form-input tabular" type="text" inputmode="decimal"
                placeholder="cth: 2.5" value="${ctx.escapeHtml(qtyVal)}" required autocomplete="off" />
            </div>
            <div class="form-group">
              <label class="form-label" for="ad-f-price">Harga / ${ctx.escapeHtml(cfg.unitLabel)} (Rp)</label>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-price" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="cth: 1.450.000" value="${ctx.escapeHtml(priceVal)}" required autocomplete="off" />
              </div>
            </div>
          </div>
        `;
      }
      // Group 4A: USD Cash (Buy / Sell)
      else if (cfg.subGroup === 'usd_cash') {
        fieldsEl.innerHTML = `
          <div class="ad-row-2">
            <div class="form-group">
              <label class="form-label" for="ad-f-qty">Jumlah USD ($)</label>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">$</span>
                <input id="ad-f-qty" class="form-input ad-has-prefix tabular" type="text" inputmode="decimal"
                  placeholder="cth: 100" value="${ctx.escapeHtml(qtyVal)}" required autocomplete="off" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="ad-f-fx">Kurs Rp / USD</label>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-fx" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="16.000" value="${ctx.escapeHtml(fxVal)}" required autocomplete="off" />
              </div>
            </div>
          </div>
        `;
      }
      // Group 4B: Bonds & RDPU & Dana Darurat (Buy / Sell)
      else {
        fieldsEl.innerHTML = `
          ${tickerFieldHtml}
          <div class="form-group">
            <label class="form-label" for="ad-f-total">Nominal Transaksi (Rp)</label>
            <div class="ad-input-wrap">
              <span class="ad-input-prefix">Rp</span>
              <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                placeholder="cth: 5.000.000" value="${ctx.escapeHtml(totalVal)}" required autocomplete="off" />
            </div>
          </div>
        `;
      }

      // Bind live formatters & preview recalculation
      ['ad-f-price', 'ad-f-fx', 'ad-f-total'].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        const isIdrField = (id === 'ad-f-fx' || id === 'ad-f-total' || (id === 'ad-f-price' && cfg.group !== 'us_equity'));
        el.addEventListener('input', () => {
          if (isIdrField) formatIdrLive(el);
          updatePreview();
        });
      });

      const qtyEl = document.getElementById('ad-f-qty');
      if (qtyEl) qtyEl.addEventListener('input', updatePreview);

      updatePreview();
    }

    function readCurrentFormValues() {
      const tickerEl = document.getElementById('ad-f-ticker');
      const qtyEl = document.getElementById('ad-f-qty');
      const priceEl = document.getElementById('ad-f-price');
      const fxEl = document.getElementById('ad-f-fx');
      const totalEl = document.getElementById('ad-f-total');
      return {
        ticker: tickerEl ? tickerEl.value.trim() : '',
        qty: qtyEl ? qtyEl.value.trim() : '',
        price: priceEl ? priceEl.value.trim() : '',
        fx: fxEl ? fxEl.value.trim() : '',
        total: totalEl ? totalEl.value.trim() : ''
      };
    }

    function computeFormPayload() {
      const v = readCurrentFormValues();
      const feeIdr = Math.max(0, parseIdrInput(feeInput ? feeInput.value : '') || 0);
      const txDate = (document.getElementById('ad-tx-date') || {}).value || store.getTodayIso();
      const rawNote = ((document.getElementById('ad-tx-note') || {}).value || '').trim();
      const note = (isBtc && currentAction === 'sell' && store.attachSellDestinationTag)
        ? store.attachSellDestinationTag(rawNote, btcSellDest)
        : rawNote;

      let quantity = 0;
      let pricePerUnit = 0;
      let fxRateIdr = cfg.currency === 'USD' ? liveFx : 1;
      let totalIdr = 0;
      let totalUsd = null;

      if (isBtc) {
        totalIdr = Math.round(parseIdrInput(v.total) || 0);
        pricePerUnit = Math.round(parseIdrInput(v.price) || 0);
        if (currentAction === 'sell' && btcSellUseMaxQty && maxBtcSellQty > 0) {
          quantity = maxBtcSellQty;
        } else {
          quantity = pricePerUnit > 0 ? Math.round((totalIdr / pricePerUnit) * 1e8) / 1e8 : 0;
        }
      } else if (currentAction === 'dividend') {
        if (cfg.group === 'us_equity') {
          pricePerUnit = parseFlexNumber(v.price) || 0;
          fxRateIdr = parseIdrInput(v.fx) || liveFx;
          quantity = 1;
          totalUsd = pricePerUnit;
          totalIdr = Math.round(pricePerUnit * fxRateIdr);
        } else {
          totalIdr = Math.round(parseIdrInput(v.total) || 0);
          quantity = 1;
          pricePerUnit = totalIdr;
        }
      } else if (cfg.group === 'saham_id') {
        quantity = parseFlexNumber(v.qty) || 0;
        pricePerUnit = parseIdrInput(v.price) || 0;
        totalIdr = Math.round(quantity * 100 * pricePerUnit);
      } else if (cfg.group === 'us_equity') {
        quantity = parseFlexNumber(v.qty) || 0;
        pricePerUnit = parseFlexNumber(v.price) || 0;
        fxRateIdr = parseIdrInput(v.fx) || liveFx;
        totalUsd = quantity * pricePerUnit;
        totalIdr = Math.round(totalUsd * fxRateIdr);
      } else if (cfg.group === 'unit_idr') {
        quantity = parseFlexNumber(v.qty) || 0;
        pricePerUnit = parseIdrInput(v.price) || 0;
        totalIdr = Math.round(quantity * pricePerUnit);
      } else if (cfg.subGroup === 'usd_cash') {
        quantity = parseFlexNumber(v.qty) || 0;
        fxRateIdr = parseIdrInput(v.fx) || liveFx;
        pricePerUnit = fxRateIdr;
        totalUsd = quantity;
        totalIdr = Math.round(quantity * fxRateIdr);
      } else {
        totalIdr = Math.round(parseIdrInput(v.total) || 0);
        quantity = 1;
        pricePerUnit = totalIdr;
      }

      return {
        asset_name: cfg.name,
        action_type: currentAction,
        ticker: isBtc ? 'BTC' : v.ticker,
        quantity,
        price_per_unit: pricePerUnit,
        fx_rate_idr: fxRateIdr,
        total_idr: totalIdr,
        totalUsd,
        fee_idr: currentAction === 'dividend' ? 0 : Math.round(feeIdr),
        currency: cfg.currency,
        tx_date: txDate,
        note
      };
    }

    function updatePreview() {
      if (!previewEl) return;
      const p = computeFormPayload();
      if (isBtc) {
        const netIdr = p.action_type === 'buy'
          ? p.total_idr + p.fee_idr
          : Math.max(0, p.total_idr - p.fee_idr);
        const unitLabel = p.action_type === 'buy' ? 'Unit BTC Didapat' : 'Unit BTC Dijual';
        const subLine = p.action_type === 'buy'
          ? `Total Modal: ${ctx.formatRp(netIdr)}`
          : `Dana Diterima: ${ctx.formatRp(netIdr)} (${btcSellDest === 'cash' ? 'ke Sisa Kas' : 'ke Saldo BTC'})`;
        previewEl.innerHTML = `
          <span class="ad-calc-label">${ctx.escapeHtml(unitLabel)}</span>
          <div class="ad-calc-values">
            <strong class="ad-calc-idr">${ctx.escapeHtml(formatNumberId(p.quantity, 8))} BTC</strong>
            <span class="ad-calc-usd">${ctx.escapeHtml(subLine)}</span>
          </div>
        `;
        return;
      }

      const netIdr = p.action_type === 'buy'
        ? p.total_idr + p.fee_idr
        : (p.action_type === 'sell' ? Math.max(0, p.total_idr - p.fee_idr) : p.total_idr);

      const label = p.action_type === 'buy'
        ? 'Estimasi Total Modal'
        : (p.action_type === 'sell' ? 'Estimasi Dana Diterima' : `Total ${cfg.dividendLabel}`);

      previewEl.innerHTML = `
        <span class="ad-calc-label">${ctx.escapeHtml(label)}</span>
        <div class="ad-calc-values">
          <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(netIdr))}</strong>
          ${p.totalUsd !== null && p.totalUsd > 0 ? `<span class="ad-calc-usd">${ctx.escapeHtml(formatUsdVal(p.totalUsd, 2))}</span>` : ''}
        </div>
      `;
    }

    // Bind type switch buttons
    const typeSwitch = document.getElementById('ad-type-switch');
    if (typeSwitch) {
      typeSwitch.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-tx-type]');
        if (!btn) return;
        const nextType = btn.dataset.txType;
        if (nextType === currentAction) return;
        const prevVals = readCurrentFormValues();
        currentAction = nextType;
        typeSwitch.querySelectorAll('.ad-type-btn').forEach((b) => {
          b.className = 'ad-type-btn' + (b.dataset.txType === currentAction ? ` active is-${currentAction === 'dividend' ? 'div' : currentAction}` : '');
        });
        renderAdaptiveFields(currentAction, { ticker: prevVals.ticker, fx: prevVals.fx });
      });
    }

    renderAdaptiveFields(currentAction);

    const form = document.getElementById('ad-tx-form');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const p = computeFormPayload();

        if (cfg.hasTicker && !cfg.tickerOptional && !p.ticker) {
          ctx.showToast(`Masukkan ${cfg.tickerLabel} terlebih dahulu`);
          const tEl = document.getElementById('ad-f-ticker');
          if (tEl) tEl.focus();
          return;
        }
        if (p.total_idr <= 0) {
          ctx.showToast('Nominal transaksi harus lebih dari 0');
          return;
        }
        if (isBtc) {
          if (p.price_per_unit <= 0) {
            ctx.showToast('Masukkan harga BTC (Rp) yang valid');
            return;
          }
          if (p.action_type === 'buy') {
            if (maxBtcBuyIdr <= 0) {
              ctx.showToast('Saldo Tersedia BTC Rp 0 — tambah alokasi BTC di Cashflow/Aset Awal');
              return;
            }
            if ((p.total_idr + p.fee_idr) > maxBtcBuyIdr) {
              ctx.showToast(`Nominal beli melebihi Saldo Tersedia (${ctx.formatRp(maxBtcBuyIdr)})`);
              return;
            }
          } else if (p.action_type === 'sell') {
            if (maxBtcSellQty <= 1e-10) {
              ctx.showToast('Belum ada saldo BTC aktif untuk dijual');
              return;
            }
            if (p.quantity > maxBtcSellQty + 1e-8) {
              ctx.showToast(`Unit jual melebihi posisi BTC aktif (${formatNumberId(maxBtcSellQty, 8)} BTC)`);
              return;
            }
            if (p.quantity > maxBtcSellQty) {
              p.quantity = maxBtcSellQty;
            }
          }
        }
        if (p.action_type !== 'dividend' && cfg.subGroup !== 'idr_fund' && p.quantity <= 0) {
          ctx.showToast('Jumlah unit/lot/shares harus lebih dari 0');
          return;
        }

        const submitBtn = document.getElementById('ad-tx-submit');
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Menyimpan...';
        }

        const res = isEdit
          ? await store.updateTransaction(editTx.id, p)
          : await store.createTransaction(p);

        ctx.closeModal();
        render();

        if (res && res.ok) {
          const msg = isEdit ? 'Transaksi diperbarui' : 'Transaksi dicatat';
          ctx.showToast(res.synced ? `${msg} & tersinkron ke cloud` : `${msg} (tersimpan lokal)`);
        } else {
          ctx.showToast('Gagal menyimpan transaksi');
        }
      });
    }
  }

  // --------------------------------------------------------------------------
  // Modal: Confirm Delete Transaction
  // --------------------------------------------------------------------------

  function openDeleteConfirmModal(txId) {
    const store = global.AssetJournalStore;
    const list = store.getTransactionsForAsset(uiState.assetName);
    const tx = list.find((t) => t.id === txId);
    if (!tx) return;

    const actionText = tx.action_type === 'buy' ? 'Beli' : (tx.action_type === 'sell' ? 'Jual' : 'Dividen/Kupon');

    ctx.openModal(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h3 class="sheet-title">Hapus Transaksi?</h3>
        <button type="button" class="icon-btn" data-action="close-modal">&times;</button>
      </div>
      <p style="margin:0;color:var(--ink-secondary);font-size:13.5px;line-height:1.5;">
        Hapus catatan <strong>${ctx.escapeHtml(actionText)} ${ctx.escapeHtml(tx.ticker)}</strong> tanggal
        <strong>${ctx.escapeHtml(formatDateId(tx.tx_date))}</strong> senilai
        <strong>${ctx.escapeHtml(ctx.formatRp(tx.total_idr))}</strong>?
        Portofolio Aktif akan otomatis dihitung ulang.
      </p>
      <div class="sheet-footer">
        <button type="button" class="btn-secondary" data-action="close-modal">Batal</button>
        <button type="button" class="btn-danger-soft" id="ad-confirm-del-tx" style="flex:1">Ya, Hapus</button>
      </div>
    `);

    const delBtn = document.getElementById('ad-confirm-del-tx');
    if (delBtn) {
      delBtn.addEventListener('click', async () => {
        delBtn.disabled = true;
        delBtn.textContent = 'Menghapus...';
        const res = await store.deleteTransaction(txId);
        ctx.closeModal();
        render();
        if (res && res.ok) {
          ctx.showToast(res.synced ? 'Transaksi dihapus dari cloud' : 'Transaksi dihapus (lokal)');
        }
      });
    }
  }

  // --------------------------------------------------------------------------
  // Event Delegation (scoped to #view-asset-detail)
  // --------------------------------------------------------------------------

  let eventsBound = false;

  function bindEvents() {
    if (eventsBound) return;
    eventsBound = true;

    document.addEventListener('click', (e) => {
      const target = e.target.closest('[data-ad-action]');
      if (!target) return;
      const action = target.dataset.adAction;

      if (action === 'back-home') {
        ctx.onBackToHome();
      } else if (action === 'switch-subtab') {
        const nextTab = target.dataset.subtab;
        if (nextTab === 'portfolio' || nextTab === 'journal') {
          uiState.subTab = nextTab;
          render();
        }
      } else if (action === 'add-tx') {
        openTransactionModal(null);
      } else if (action === 'edit-tx') {
        const txId = target.dataset.txId;
        const list = global.AssetJournalStore.getTransactionsForAsset(uiState.assetName);
        const tx = list.find((t) => t.id === txId);
        if (tx) openTransactionModal(tx);
      } else if (action === 'delete-tx') {
        openDeleteConfirmModal(target.dataset.txId);
      } else if (action === 'edit-price') {
        openEditPriceModal(target.dataset.ticker);
      } else if (action === 'refresh-btc-price') {
        const store = global.AssetJournalStore;
        if (store && store.fetchBtcIdrPrice) {
          store.fetchBtcIdrPrice(true).then((price) => {
            if (price) ctx.showToast(`Harga BTC diperbarui: ${ctx.formatRp(price)}`);
            else ctx.showToast('Gagal memperbarui harga BTC — cek koneksi internet');
          });
        }
      } else if (action === 'edit-btc-purchase') {
        const store = global.AssetJournalStore;
        const data = store.computeAssetPortfolio('BTC', ctx.getUsdRate());
        if (data.buyTxCount === 1 && data.singleBuyTx) {
          openTransactionModal(data.singleBuyTx);
        } else {
          uiState.subTab = 'journal';
          render();
          ctx.showToast('Pilih transaksi beli BTC yang ingin diedit');
        }
      }
    });
  }

  // --------------------------------------------------------------------------
  // Public API
  // --------------------------------------------------------------------------

  function init(options = {}) {
    ctx = { ...ctx, ...options };
    bindEvents();
  }

  function open(assetName, opts = {}) {
    uiState.assetName = String(assetName || '').trim();
    if (opts.subTab) {
      uiState.subTab = opts.subTab;
    } else if (!opts.keepSubTab) {
      uiState.subTab = 'portfolio';
    }
    if (uiState.assetName === 'BTC' && global.AssetJournalStore && global.AssetJournalStore.fetchBtcIdrPrice) {
      global.AssetJournalStore.fetchBtcIdrPrice(false);
    }
    render();
  }

  function getActiveAssetName() {
    return uiState.assetName;
  }

  global.AssetDetailUI = {
    init,
    open,
    render,
    getActiveAssetName
  };
})(window);

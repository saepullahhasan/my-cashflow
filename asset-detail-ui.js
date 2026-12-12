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
    subTab: 'portfolio', // 'portfolio' | 'journal'
    chartSelectedIdx: null,
    chartTooltipOpen: false,
    chartCache: null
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
  // Comparison Line Chart SVG (Total Modal vs Total Equity)
  // Consistent with "Simulasi Pertumbuhan Aset (Compounding)" chart
  // --------------------------------------------------------------------------

  function formatRpCompact(num) {
    const abs = Math.abs(Number(num) || 0);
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
    if (abs >= 1000) {
      const v = abs / 1000;
      return sign + 'Rp ' + Math.round(v) + ' rb';
    }
    return sign + 'Rp ' + Math.round(abs);
  }

  function formatDateShort(iso, includeYear) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return iso || '-';
    const yr = m[1].slice(2);
    const moIdx = Math.max(0, Math.min(11, parseInt(m[2], 10) - 1));
    const day = parseInt(m[3], 10);
    return includeYear ? `${day} ${MONTH_SHORT[moIdx]} '${yr}` : `${day} ${MONTH_SHORT[moIdx]}`;
  }

  function getDetailChartWidth() {
    const view = document.getElementById('view-asset-detail');
    let base = view && view.clientWidth ? view.clientWidth : 0;
    if (!base) {
      const mainEl = document.querySelector('.main-container');
      if (mainEl && mainEl.clientWidth) {
        const cs = window.getComputedStyle(mainEl);
        const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
        base = mainEl.clientWidth - padX;
      } else {
        base = Math.min(1272, (window.innerWidth || 380) - 28);
      }
    }
    // Subtract .ad-chart-card horizontal padding (16px * 2) + 2px border
    return Math.round(Math.max(260, Math.min(1200, base - 34)));
  }

  function niceScale(maxVal, tickCount) {
    const safeMax = Math.max(10000, Number(maxVal) || 0);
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

  // Fritsch-Carlson monotone cubic spline (identical to Compounding chart)
  function buildMonotonePath(pts, yKey) {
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

  function buildComparisonSeries(data) {
    const cfg = data.config || {};
    const store = global.AssetJournalStore;
    const isRdpu = cfg.name === 'RDPU';
    const effectiveUsdRate = data.effectiveUsdRate || ctx.getUsdRate() || 16000;
    const txChrono = [...(data.transactions || [])]
      .reverse()
      .filter((tx) => tx && (tx.action_type === 'buy' || tx.action_type === 'sell'));

    const holdingsMap = new Map();
    const byDate = new Map();

    const getTxUnitPriceIdr = (tx) => {
      const qty = Math.max(0, Number(tx.quantity) || 0);
      const price = Math.max(0, Number(tx.price_per_unit) || 0);
      const totalIdr = Math.max(0, Number(tx.total_idr) || 0);
      const fx = Number(tx.fx_rate_idr) > 1000 ? Number(tx.fx_rate_idr) : effectiveUsdRate;

      if (cfg.group === 'saham_id') {
        if (price > 0) return price * 100; // per lot
        return qty > 0 ? totalIdr / qty : 0;
      }
      if (cfg.group === 'us_equity') {
        if (price > 0) return price * fx;
        return qty > 0 ? totalIdr / qty : 0;
      }
      if (cfg.subGroup === 'usd_cash') {
        if (price > 0) return price;
        return qty > 0 ? totalIdr / qty : fx;
      }
      if (cfg.subGroup === 'idr_fund') {
        return 0;
      }
      // unit_idr (BTC, Gold)
      if (price > 0) return price;
      return qty > 0 ? totalIdr / qty : 0;
    };

    txChrono.forEach((tx) => {
      const tKey = String(tx.ticker || cfg.defaultTicker || cfg.name || 'ASET').trim().toUpperCase();
      if (!holdingsMap.has(tKey)) {
        holdingsMap.set(tKey, {
          qty: 0,
          costIdr: 0,
          lastPriceIdr: 0,
          valEqualsCost: true,
          rdpuLots: []
        });
      }
      const h = holdingsMap.get(tKey);
      const txQty = Math.max(0, Number(tx.quantity) || 0);
      const txTotalIdr = Math.max(0, Number(tx.total_idr) || 0);
      const txFeeIdr = Math.max(0, Number(tx.fee_idr) || 0);
      const unitPriceIdr = getTxUnitPriceIdr(tx);
      const dateKey = String(tx.tx_date || '').slice(0, 10) || 'UNKNOWN';

      if (tx.action_type === 'buy') {
        const prevQty = h.qty;
        const totalCostIdr = txTotalIdr + txFeeIdr;
        if (cfg.subGroup === 'idr_fund') {
          h.qty += txQty > 0 ? txQty : 1;
          h.costIdr += totalCostIdr;
          h.valEqualsCost = !isRdpu;
          if (isRdpu && totalCostIdr > 0) {
            const cagr = store && store.getRdpuCagr ? store.getRdpuCagr(tx) : 4.7;
            h.rdpuLots.push({ modalIdr: totalCostIdr, cagr, txDate: dateKey });
          }
        } else {
          h.qty += txQty;
          h.costIdr += totalCostIdr;
          if (prevQty <= 1e-10) {
            // First acquisition of this ticker: Modal = Equity at buy point
            h.lastPriceIdr = h.qty > 0 ? (h.costIdr / h.qty) : unitPriceIdr;
            h.valEqualsCost = true;
          } else if (unitPriceIdr > 0) {
            h.lastPriceIdr = unitPriceIdr;
            h.valEqualsCost = false;
          }
        }
      } else if (tx.action_type === 'sell') {
        if (isRdpu && store && store.computeRdpuLotValue) {
          const estVal = h.rdpuLots.reduce(
            (acc, lot) => acc + store.computeRdpuLotValue(lot.modalIdr, lot.cagr, lot.txDate, dateKey),
            0
          );
          const sellAll = (store.isSellAllTag && store.isSellAllTag(tx)) || estVal <= 0 || txTotalIdr >= estVal - 1;
          if (sellAll) {
            h.qty = 0;
            h.costIdr = 0;
            h.rdpuLots = [];
          } else {
            const ratio = Math.min(1, txTotalIdr / estVal);
            h.costIdr = Math.max(0, h.costIdr * (1 - ratio));
            h.rdpuLots.forEach((lot) => { lot.modalIdr = Math.max(0, lot.modalIdr * (1 - ratio)); });
            h.rdpuLots = h.rdpuLots.filter((lot) => lot.modalIdr > 0.5);
            if (h.costIdr <= 1) {
              h.qty = 0;
              h.costIdr = 0;
              h.rdpuLots = [];
            }
          }
        } else if (cfg.subGroup === 'idr_fund') {
          const soldCost = h.costIdr > 0 ? Math.min(h.costIdr, txTotalIdr) : 0;
          h.costIdr = Math.max(0, h.costIdr - soldCost);
          if (h.costIdr <= 1) {
            h.qty = 0;
            h.costIdr = 0;
          }
        } else if (h.qty > 1e-10) {
          const sellQty = Math.min(h.qty, txQty);
          const ratio = sellQty / h.qty;
          h.qty = Math.max(0, h.qty - sellQty);
          h.costIdr = Math.max(0, h.costIdr - h.costIdr * ratio);
          if (unitPriceIdr > 0) {
            h.lastPriceIdr = unitPriceIdr;
            h.valEqualsCost = false;
          }
          if (h.qty <= 1e-10) {
            h.qty = 0;
            h.costIdr = 0;
          }
        }
      }

      let cumModal = 0;
      let cumEquity = 0;
      holdingsMap.forEach((item) => {
        const isActive = cfg.subGroup === 'idr_fund' ? item.costIdr > 0 : item.qty > 1e-10;
        if (!isActive) return;
        cumModal += item.costIdr;
        if (isRdpu && store && store.computeRdpuLotValue) {
          cumEquity += item.rdpuLots.reduce(
            (acc, lot) => acc + store.computeRdpuLotValue(lot.modalIdr, lot.cagr, lot.txDate, dateKey),
            0
          );
        } else if (cfg.subGroup === 'idr_fund' || item.valEqualsCost || item.lastPriceIdr <= 0) {
          cumEquity += item.costIdr;
        } else {
          cumEquity += item.qty * item.lastPriceIdr;
        }
      });

      byDate.set(dateKey, {
        date: dateKey,
        modal: Math.round(cumModal),
        equity: Math.round(cumEquity)
      });
    });

    const histEntries = Array.from(byDate.values());
    const yearsSet = new Set(histEntries.map((p) => String(p.date || '').slice(0, 4)).filter((y) => /^\d{4}$/.test(y)));
    const multiYear = yearsSet.size > 1;

    const points = histEntries.map((p, idx) => {
      // Edge case (1 transaction date): ensure Point 1 has Modal = Equity
      const eq = (histEntries.length === 1 && idx === 0) ? p.modal : p.equity;
      const pl = eq - p.modal;
      return {
        date: p.date,
        shortLabel: formatDateShort(p.date, multiYear),
        fullDate: formatDateId(p.date),
        modal: p.modal,
        equity: eq,
        pl,
        plPct: p.modal > 0 ? pl / p.modal : 0,
        isCurrent: false
      };
    });

    const curModal = Math.max(0, Math.round(data.totalModalIdr || 0));
    const curEquity = Math.max(0, Math.round(data.totalEquityIdr || 0));

    // Fallback if active position exists without buy/sell history
    if (points.length === 0 && (curModal > 0 || curEquity > 0)) {
      points.push({
        date: '',
        shortLabel: 'Awal',
        fullDate: 'Modal Awal',
        modal: curModal,
        equity: curModal,
        pl: 0,
        plPct: 0,
        isCurrent: false
      });
    }

    if (points.length > 0) {
      const curPl = curEquity - curModal;
      points.push({
        date: 'NOW',
        shortLabel: 'Saat Ini',
        fullDate: data.livePriceUsed ? 'Saat Ini (Realtime)' : 'Saat Ini',
        modal: curModal,
        equity: curEquity,
        pl: curPl,
        plPct: curModal > 0 ? curPl / curModal : 0,
        isCurrent: true
      });
    }

    return points;
  }

  function renderComparisonTooltipHtml(pt, xPct) {
    if (!pt) return '';
    const alignClass = xPct < 26 ? 'is-left' : (xPct > 74 ? 'is-right' : 'is-center');
    const plClass = pt.pl > 0 ? 'is-pos' : (pt.pl < 0 ? 'is-neg' : 'is-flat');
    const plText = `${maskMoney(formatSignedRp(pt.pl))} (${formatSignedPct(pt.plPct)})`;

    return `
      <div class="ad-chart-tooltip ${alignClass}" style="left:${xPct.toFixed(2)}%" role="status" aria-live="polite">
        <div class="ad-tt-date">${ctx.escapeHtml(pt.fullDate)}</div>
        <div class="ad-tt-row">
          <span class="ad-tt-lbl"><span class="ad-tt-dot is-modal"></span>Total Modal</span>
          <strong class="ad-tt-val tabular">${ctx.escapeHtml(maskMoney(ctx.formatRp(pt.modal)))}</strong>
        </div>
        <div class="ad-tt-row">
          <span class="ad-tt-lbl"><span class="ad-tt-dot ${plClass === 'is-neg' ? 'is-loss' : (plClass === 'is-pos' ? 'is-profit' : 'is-blue')}"></span>Total Equity</span>
          <strong class="ad-tt-val tabular">${ctx.escapeHtml(maskMoney(ctx.formatRp(pt.equity)))}</strong>
        </div>
        <div class="ad-tt-row is-pl">
          <span class="ad-tt-lbl">Selisih P/L</span>
          <strong class="ad-tt-val ${plClass} tabular">${ctx.escapeHtml(plText)}</strong>
        </div>
      </div>
    `;
  }

  function renderComparisonSVG(data, points, activeIdx) {
    if (!points || !points.length) return { svg: '', coords: [], W: 320 };

    const W = getDetailChartWidth();
    const isWide = W >= 620;
    const H = isWide ? 210 : 192;
    const padL = isWide ? 68 : 62;
    const padR = 28;
    const padT = 18;
    const padB = 30;
    const plotW = Math.max(120, W - padL - padR);
    const plotH = H - padT - padB;
    const baseY = padT + plotH;

    const maxPointVal = points.reduce((acc, p) => Math.max(acc, p.modal, p.equity), 0);
    const { yMax, ticks } = niceScale(maxPointVal * 1.12, 4);

    const sideInset = Math.min(24, Math.max(16, plotW * 0.05));
    const innerW = Math.max(80, plotW - sideInset * 2);
    const count = points.length;
    const getX = (i) => (count <= 1 ? padL + plotW / 2 : padL + sideInset + (i / (count - 1)) * innerW);
    const getY = (val) => padT + plotH - (Math.max(0, val) / yMax) * plotH;

    const coords = points.map((p, i) => ({
      ...p,
      idx: i,
      x: getX(i),
      yModal: getY(p.modal),
      yEquity: getY(p.equity)
    }));

    const isProfit = data.unrealizedPlIdr > 0;
    const isLoss = data.unrealizedPlIdr < 0;
    const equityStroke = isProfit ? '#10B981' : (isLoss ? '#EF4444' : '#2563EB');
    const equityActiveText = isProfit ? '#047857' : (isLoss ? '#DC2626' : '#1D4ED8');
    const guideStroke = isProfit ? '#A7F3D0' : (isLoss ? '#FECACA' : '#BFDBFE');
    const hitClass = isProfit ? 'chart-hit-emerald' : (isLoss ? 'chart-hit-danger' : '');
    const gradId = isProfit ? 'adEqProfitGrad' : (isLoss ? 'adEqLossGrad' : 'adEqBlueGrad');

    const modalPath = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yModal.toFixed(1)}`).join(' ');
    const equityPath = buildMonotonePath(coords, 'yEquity');
    const equityAreaPath = coords.length > 1
      ? `${equityPath} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
      : '';

    const minLabelGap = isWide ? 74 : 58;
    const pxPerStep = count > 1 ? innerW / (count - 1) : innerW;
    const labelStep = Math.max(1, Math.ceil(minLabelGap / Math.max(1, pxPerStep)));
    const isLabelShown = (i) => {
      if (i === 0 || i === count - 1) return true;
      if (i % labelStep !== 0) return false;
      return (count - 1 - i) * pxPerStep >= minLabelGap * 0.72;
    };

    const safeIdx = (activeIdx != null && activeIdx >= 0 && activeIdx < count) ? activeIdx : count - 1;
    const sel = coords[safeIdx] || coords[coords.length - 1];
    const hitW = count > 1 ? innerW / (count - 1) : plotW;
    const hideBal = ctx.getHideBalance();

    const svg = `
      <svg class="chart-svg ad-comp-line-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"
        data-scrub-vbw="${W}" data-scrub-left="${(padL + sideInset).toFixed(2)}" data-scrub-width="${innerW.toFixed(2)}" data-scrub-count="${count}" data-scrub-mode="edge"
        role="img" aria-label="Grafik Perbandingan Modal vs Equity ${ctx.escapeHtml(data.assetName)}">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${equityStroke}" stop-opacity="0.20"/>
            <stop offset="72%" stop-color="${equityStroke}" stop-opacity="0.04"/>
            <stop offset="100%" stop-color="${equityStroke}" stop-opacity="0"/>
          </linearGradient>
        </defs>

        <!-- Gridlines & Y-Axis Labels -->
        ${ticks.map((t) => {
          const y = getY(t);
          const yLbl = hideBal ? (t === 0 ? 'Rp 0' : '•••') : formatRpCompact(t);
          return `
            <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"
              stroke="${t === 0 ? '#E2E8F0' : '#F1F5F9'}" stroke-width="1"/>
            <text x="${padL - 9}" y="${(y + 3.5).toFixed(1)}" text-anchor="end"
              fill="#94A3B8" font-size="10.5" font-weight="500">${ctx.escapeHtml(yLbl)}</text>
          `;
        }).join('')}

        <!-- Active Vertical Guide -->
        ${sel ? `
          <line x1="${sel.x.toFixed(1)}" y1="${padT}" x2="${sel.x.toFixed(1)}" y2="${baseY.toFixed(1)}"
            stroke="${guideStroke}" stroke-width="1.2" stroke-dasharray="3 3"/>
        ` : ''}

        <!-- Soft Gradient Area under Equity Line -->
        ${equityAreaPath ? `<path d="${equityAreaPath}" fill="url(#${gradId})"/>` : ''}

        <!-- Line 1: Total Modal (Soft Blue Dashed) -->
        ${coords.length > 1
          ? `<path d="${modalPath}" fill="none" stroke="#60A5FA" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/>`
          : ''}

        <!-- Line 2: Total Equity (Solid Blue / Green / Red) -->
        ${coords.length > 1
          ? `<path d="${equityPath}" fill="none" stroke="${equityStroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`
          : ''}

        <!-- Data Nodes -->
        ${coords.map((c) => {
          const isSel = c.idx === safeIdx;
          if (!isSel && count > 14 && !isLabelShown(c.idx)) return '';
          return `
            <circle cx="${c.x.toFixed(1)}" cy="${c.yModal.toFixed(1)}" r="${isSel ? 3.8 : 2.8}"
              fill="${isSel ? '#3B82F6' : '#FFFFFF'}" stroke="${isSel ? '#FFFFFF' : '#60A5FA'}" stroke-width="1.8"/>
            ${isSel ? `<circle cx="${c.x.toFixed(1)}" cy="${c.yEquity.toFixed(1)}" r="8.5" fill="${equityStroke}" fill-opacity="0.18"/>` : ''}
            <circle cx="${c.x.toFixed(1)}" cy="${c.yEquity.toFixed(1)}" r="${isSel ? 4.6 : 3.2}"
              fill="${isSel ? equityStroke : '#FFFFFF'}" stroke="${isSel ? '#FFFFFF' : equityStroke}" stroke-width="2"/>
          `;
        }).join('')}

        <!-- X-Axis Date Labels -->
        ${coords.map((c) => {
          if (!isLabelShown(c.idx)) return '';
          const isSel = c.idx === safeIdx;
          return `
            <line x1="${c.x.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${c.x.toFixed(1)}" y2="${(baseY + 4).toFixed(1)}"
              stroke="${isSel ? equityStroke : '#CBD5E1'}" stroke-width="1"/>
            <text x="${c.x.toFixed(1)}" y="${H - 8}" text-anchor="middle"
              fill="${isSel ? equityActiveText : '#64748B'}" font-size="11" font-weight="${isSel ? '700' : '500'}">${ctx.escapeHtml(c.shortLabel)}</text>
          `;
        }).join('')}

        <!-- Interactive Hit Columns -->
        ${coords.map((c) => {
          const hx = Math.max(padL, c.x - hitW / 2);
          const hw = Math.min(W - padR - hx, hitW);
          return `
            <rect class="chart-hit ${hitClass}" data-ad-chart-idx="${c.idx}" x="${hx.toFixed(1)}" y="${padT}"
              width="${Math.max(10, hw).toFixed(1)}" height="${(H - padT).toFixed(1)}" fill="transparent" style="cursor:pointer">
              <title>${ctx.escapeHtml(c.fullDate)} — Modal ${ctx.escapeHtml(maskMoney(ctx.formatRp(c.modal)))} | Equity ${ctx.escapeHtml(maskMoney(ctx.formatRp(c.equity)))} | P/L ${ctx.escapeHtml(maskMoney(formatSignedRp(c.pl)))}</title>
            </rect>
          `;
        }).join('')}
      </svg>
    `;

    return { svg, coords, W };
  }

  function updateComparisonChartDOM() {
    const cache = uiState.chartCache;
    if (!cache || !cache.points || !cache.points.length) return;
    const wrapEl = document.getElementById('ad-comp-chart-wrap');
    const ttHost = document.getElementById('ad-comp-tooltip-host');
    if (!wrapEl) return;

    const count = cache.points.length;
    const activeIdx = (uiState.chartSelectedIdx != null && uiState.chartSelectedIdx >= 0 && uiState.chartSelectedIdx < count)
      ? uiState.chartSelectedIdx
      : count - 1;

    const rendered = renderComparisonSVG(cache.data, cache.points, activeIdx);
    wrapEl.innerHTML = rendered.svg;

    if (ttHost) {
      if (uiState.chartTooltipOpen && rendered.coords[activeIdx]) {
        const pt = rendered.coords[activeIdx];
        const xPct = Math.max(4, Math.min(96, (pt.x / Math.max(1, rendered.W)) * 100));
        ttHost.innerHTML = renderComparisonTooltipHtml(pt, xPct);
      } else {
        ttHost.innerHTML = '';
      }
    }
  }

  function bindComparisonChartEvents() {
    const wrapEl = document.getElementById('ad-comp-chart-wrap');
    if (!wrapEl || !uiState.chartCache || !uiState.chartCache.points.length) return;

    const pickIdx = (clientX) => {
      const svg = wrapEl.querySelector('svg.chart-svg');
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return null;
      const vbW = Number(svg.dataset.scrubVbw) || rect.width;
      const left = Number(svg.dataset.scrubLeft) || 0;
      const width = Number(svg.dataset.scrubWidth) || vbW;
      const count = Number(svg.dataset.scrubCount) || 0;
      if (count <= 0) return null;
      if (count === 1) return 0;

      const svgX = ((clientX - rect.left) / rect.width) * vbW;
      const ratio = Math.max(0, Math.min(1, (svgX - left) / Math.max(1, width)));
      return Math.max(0, Math.min(count - 1, Math.round(ratio * (count - 1))));
    };

    const selectPoint = (idx, showTip) => {
      if (idx === null || idx === undefined) return;
      if (uiState.chartSelectedIdx === idx && uiState.chartTooltipOpen === showTip) return;
      uiState.chartSelectedIdx = idx;
      uiState.chartTooltipOpen = showTip;
      updateComparisonChartDOM();
    };

    // Desktop hover
    wrapEl.addEventListener('mousemove', (e) => {
      const idx = pickIdx(e.clientX);
      if (idx !== null) selectPoint(idx, true);
    });

    wrapEl.addEventListener('mouseleave', () => {
      if (!uiState.chartTooltipOpen && uiState.chartSelectedIdx === null) return;
      uiState.chartSelectedIdx = null;
      uiState.chartTooltipOpen = false;
      updateComparisonChartDOM();
    });

    // Click / tap
    wrapEl.addEventListener('click', (e) => {
      const idx = pickIdx(e.clientX);
      if (idx !== null) selectPoint(idx, true);
    });

    // Mobile touch tap & horizontal scrub (vertical drag still scrolls page)
    let touchStartX = 0;
    let touchStartY = 0;
    let touchLock = null;

    wrapEl.addEventListener('touchstart', (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchLock = null;
      const idx = pickIdx(t.clientX);
      if (idx !== null) selectPoint(idx, true);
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
        if (idx !== null) selectPoint(idx, true);
      }
    }, { passive: false });

    wrapEl.addEventListener('touchend', () => {
      touchLock = null;
    }, { passive: true });

    wrapEl.addEventListener('touchcancel', () => {
      touchLock = null;
    }, { passive: true });
  }

  function renderComparisonChart(data) {
    const modal = Math.max(0, data.totalModalIdr || 0);
    const equity = Math.max(0, data.totalEquityIdr || 0);
    const isProfit = data.unrealizedPlIdr > 0;
    const isLoss = data.unrealizedPlIdr < 0;
    const deltaClass = isProfit ? 'is-pos' : (isLoss ? 'is-neg' : 'is-flat');
    const equityTone = isProfit ? 'is-profit' : (isLoss ? 'is-loss' : 'is-blue');

    const hasData = modal > 0 || equity > 0;
    const points = hasData ? buildComparisonSeries(data) : [];
    uiState.chartCache = hasData ? { data, points } : null;

    const modalLabel = maskMoney(ctx.formatRp(modal));
    const equityLabel = maskMoney(ctx.formatRp(equity));

    let chartInnerHtml = `
      <div class="ad-chart-empty">
        Belum ada posisi aktif. Catat transaksi beli di Jurnal untuk melihat perbandingan Modal vs. Equity.
      </div>
    `;

    if (hasData && points.length > 0) {
      const count = points.length;
      const activeIdx = (uiState.chartSelectedIdx != null && uiState.chartSelectedIdx >= 0 && uiState.chartSelectedIdx < count)
        ? uiState.chartSelectedIdx
        : count - 1;
      const rendered = renderComparisonSVG(data, points, activeIdx);
      let tooltipHtml = '';
      if (uiState.chartTooltipOpen && rendered.coords[activeIdx]) {
        const pt = rendered.coords[activeIdx];
        const xPct = Math.max(4, Math.min(96, (pt.x / Math.max(1, rendered.W)) * 100));
        tooltipHtml = renderComparisonTooltipHtml(pt, xPct);
      }

      chartInnerHtml = `
        <div class="ad-line-legend">
          <div class="ad-line-legend-item">
            <span class="ad-legend-key">
              <span class="legend-line-dashed"></span>
              <span>Total Modal</span>
            </span>
            <strong class="ad-legend-val tabular">${ctx.escapeHtml(modalLabel)}</strong>
          </div>
          <div class="ad-line-legend-item">
            <span class="ad-legend-key">
              <span class="ad-legend-line-solid ${equityTone}"></span>
              <span>Total Equity</span>
            </span>
            <strong class="ad-legend-val ${equityTone} tabular">${ctx.escapeHtml(equityLabel)}</strong>
          </div>
        </div>

        <div class="ad-chart-stage">
          <div id="ad-comp-tooltip-host" class="ad-chart-tooltip-host">${tooltipHtml}</div>
          <div id="ad-comp-chart-wrap" class="chart-wrap is-scrubbable">
            ${rendered.svg}
          </div>
        </div>
      `;
    }

    const iconStroke = isProfit ? '#10B981' : (isLoss ? '#EF4444' : '#2563EB');

    return `
      <div class="ad-chart-card card">
        <div class="ad-chart-head">
          <div class="ad-chart-title-wrap">
            <h3 class="ad-chart-title">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="${iconStroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 15c3.5-1 6.5-3.5 11-10"/><polyline points="14 5 18 5 18 9"/></svg>
              Perbandingan Modal vs. Equity
            </h3>
            <span class="ad-chart-sub">Valuasi aktif ${ctx.escapeHtml(data.assetName)}</span>
          </div>
          <span class="ad-delta-pill ${deltaClass} tabular">
            ${ctx.escapeHtml(formatSignedPct(data.unrealizedPlPct))}
          </span>
        </div>

        ${chartInnerHtml}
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
      const store = global.AssetJournalStore;
      const companyName = store && store.getIdxStockName ? store.getIdxStockName(h.ticker) : '';
      return `
        <article class="ad-holding-card">
          <div class="ad-holding-top">
            <div class="ad-holding-id">
              <div class="ad-holding-id-row">
                <span class="ad-ticker-badge">${ctx.escapeHtml(h.ticker)}</span>
                <button type="button" class="ad-edit-price-btn" data-ad-action="edit-saham-purchase"
                  data-ticker="${ctx.escapeHtml(h.ticker)}" title="Ubah data pembelian ${ctx.escapeHtml(h.ticker)}">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                  <span>Edit Beli</span>
                </button>
              </div>
              ${companyName ? `<span class="ad-holding-company">${ctx.escapeHtml(companyName)}</span>` : ''}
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
              <span class="ad-kv-label">
                Harga Saat Ini
                ${h.hasLivePrice
                  ? '<span class="ad-live-tag">Live</span>'
                  : editPriceBtn('Harga Saat Ini')}
              </span>
              <span class="ad-kv-val ${h.hasLivePrice ? 'is-strong' : 'is-editable'} tabular">${ctx.escapeHtml(ctx.formatRp(h.currentPrice))}</span>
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
      const store = global.AssetJournalStore;
      const tickerName = store && store.getUsTickerName ? store.getUsTickerName(cfg.name, h.ticker) : '';
      return `
        <article class="ad-holding-card">
          <div class="ad-holding-top">
            <div class="ad-holding-id">
              <div class="ad-holding-id-row">
                <span class="ad-ticker-badge is-us">${ctx.escapeHtml(h.ticker)}</span>
                <button type="button" class="ad-edit-price-btn" data-ad-action="edit-us-purchase"
                  data-ticker="${ctx.escapeHtml(h.ticker)}" title="Ubah data pembelian ${ctx.escapeHtml(h.ticker)}">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                  <span>Edit Beli</span>
                </button>
              </div>
              ${tickerName ? `<span class="ad-holding-company">${ctx.escapeHtml(tickerName)}</span>` : ''}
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
              <span class="ad-kv-label">
                Harga Saat Ini ($)
                ${h.hasLivePrice
                  ? '<span class="ad-live-tag">Live</span>'
                  : editPriceBtn('Harga Saat Ini ($)')}
              </span>
              <span class="ad-kv-val ${h.hasLivePrice ? 'is-strong' : 'is-editable'} tabular">${ctx.escapeHtml(formatUsdVal(h.currentPrice, 2))}</span>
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

    // Group 4B-1: RDPU (Reksa Dana Pasar Uang — CAGR Otomatis + Edit Beli + Kalibrasi Nilai)
    if (cfg.name === 'RDPU') {
      const meta = h.rdpuMeta || {};
      const avgCagr = typeof meta.avgCagr === 'number' ? meta.avgCagr : 4.7;
      const isCalib = Boolean(meta.isCalibrated);
      return `
        <article class="ad-holding-card">
          <div class="ad-holding-top">
            <div class="ad-holding-id">
              <div class="ad-holding-id-row">
                <span class="ad-ticker-badge is-fixed">${ctx.escapeHtml(h.ticker)}</span>
                <button type="button" class="ad-edit-price-btn" data-ad-action="edit-rdpu-purchase"
                  data-ticker="${ctx.escapeHtml(h.ticker)}" title="Ubah data pembelian ${ctx.escapeHtml(h.ticker)}">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                  <span>Edit Beli</span>
                </button>
              </div>
              <span class="ad-holding-qty tabular">
                Est. CAGR ${ctx.escapeHtml(formatNumberId(avgCagr, 2))}%/thn${isCalib ? ' &middot; Terkalibrasi' : ''}
              </span>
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
              <span class="ad-kv-label">
                Nilai Saat Ini
                <button type="button" class="ad-edit-price-btn" data-ad-action="calibrate-rdpu"
                  data-ticker="${ctx.escapeHtml(h.ticker)}" title="Kalibrasi nilai aktual dari aplikasi broker">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                  <span>Kalibrasi Nilai</span>
                </button>
              </span>
              <span class="ad-kv-val is-editable is-strong tabular">${ctx.escapeHtml(mvRpText)}</span>
            </div>
          </div>
        </article>
      `;
    }

    // Group 4B-2: Bonds (Obligasi & SBN — Default 100% + Edit Beli + Update Harga (%))
    if (cfg.name === 'Bonds') {
      const meta = h.bondMeta || {};
      const pricePct = typeof meta.pricePct === 'number' ? meta.pricePct : 100;
      const metaParts = [`Harga ${formatNumberId(pricePct, 2)}%`];
      if (meta.avgCouponPct) metaParts.push(`Kupon ${formatNumberId(meta.avgCouponPct, 2)}% p.a.`);
      if (meta.maturity) metaParts.push(`JT ${formatDateId(meta.maturity)}`);
      const estNetCoupon = meta.estMonthlyNetCouponIdr > 0
        ? maskMoney(ctx.formatRp(meta.estMonthlyNetCouponIdr))
        : '';
      return `
        <article class="ad-holding-card">
          <div class="ad-holding-top">
            <div class="ad-holding-id">
              <div class="ad-holding-id-row">
                <span class="ad-ticker-badge is-fixed">${ctx.escapeHtml(h.ticker)}</span>
                <button type="button" class="ad-edit-price-btn" data-ad-action="edit-bond-purchase"
                  data-ticker="${ctx.escapeHtml(h.ticker)}" title="Ubah data pembelian ${ctx.escapeHtml(h.ticker)}">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                  <span>Edit Beli</span>
                </button>
              </div>
              <span class="ad-holding-qty tabular">${ctx.escapeHtml(metaParts.join(' · '))}</span>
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
              <span class="ad-kv-label">
                Nilai Pasar
                <button type="button" class="ad-edit-price-btn" data-ad-action="edit-bond-price"
                  data-ticker="${ctx.escapeHtml(h.ticker)}" title="Update harga pasar obligasi dalam persen (%)">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                  <span>Update Harga (%)</span>
                </button>
              </span>
              <span class="ad-kv-val is-editable is-strong tabular">${ctx.escapeHtml(mvRpText)}</span>
            </div>
          </div>
          ${estNetCoupon ? `
            <div class="ad-holding-foot tabular">
              <span>Est. Kupon Bersih/Bln: <strong>${ctx.escapeHtml(estNetCoupon)}</strong></span>
              <span>Net pajak 10%</span>
            </div>
          ` : ''}
        </article>
      `;
    }

    // Group 4B-3: Dana Darurat & custom funds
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
    const isUsEquity = data.config && data.config.group === 'us_equity';
    const isRdpu = data.assetName === 'RDPU';
    const isBonds = data.assetName === 'Bonds';
    if (!data.holdings.length) {
      return `
        <div class="ad-empty-card card">
          <div class="ad-empty-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
          </div>
          <h4 class="ad-empty-title">Belum ada portofolio aktif di ${ctx.escapeHtml(data.assetName)}</h4>
          <p class="ad-empty-desc">
            ${(isBtc || isUsEquity || isRdpu || isBonds)
              ? `Saldo Tersedia ${ctx.escapeHtml(data.assetName)} Anda saat ini <strong>${ctx.escapeHtml(maskMoney(ctx.formatRp(data.availableBalanceIdr)))}</strong>. Catat pembelian pertama untuk mulai memantau ${isRdpu ? 'pertumbuhan CAGR harian' : (isBonds ? 'kupon & valuasi obligasi' : 'valuasi realtime')}.`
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
    } else if (isUsEquity) {
      const m = data.usMarket || {};
      const timeStr = formatTimeHHMM(m.updatedAt);
      hintHtml = m.loading
        ? 'Memperbarui harga pasar US (USD)...'
        : (data.livePriceUsed
          ? `Harga pasar US realtime (${ctx.escapeHtml(m.source || 'Market')}${timeStr ? ` • ${timeStr}` : ''})`
          : 'Ketuk <strong>Edit</strong> pada harga ($) jika harga pasar live belum tersedia.');
    } else if (isRdpu) {
      hintHtml = 'Valuasi tumbuh otomatis harian sesuai CAGR. Ketuk <strong>Kalibrasi Nilai</strong> untuk menyamakan dengan nilai broker.';
    } else if (isBonds) {
      hintHtml = 'Default nilai pasar 100% (par). Ketuk <strong>Update Harga (%)</strong> pada seri tradable (ORI/SR/FR) untuk hitung P/L pasar.';
    }

    return `
      <div class="ad-section-bar">
        <span class="ad-section-hint">${hintHtml}</span>
        <div class="ad-section-bar-actions">
          ${isBtc ? `
            <button type="button" class="ad-btn-refresh-sm" data-ad-action="refresh-btc-price" title="Perbarui harga BTC/IDR">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
            </button>
          ` : (isUsEquity ? `
            <button type="button" class="ad-btn-refresh-sm" data-ad-action="refresh-us-prices" title="Perbarui harga pasar ${ctx.escapeHtml(data.assetName)}">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
            </button>
          ` : '')}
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
    const store = global.AssetJournalStore;
    if (tx.action_type === 'dividend') {
      if (cfg.group === 'us_equity' && tx.price_per_unit > 0) {
        return `${cfg.dividendLabel}: ${formatUsdVal(tx.price_per_unit, 2)} (Kurs ${ctx.formatRp(tx.fx_rate_idr)})`;
      }
      if (cfg.name === 'Bonds') {
        return 'Kupon bersih diterima';
      }
      return `${cfg.dividendLabel} masuk`;
    }
    if (cfg.name === 'RDPU') {
      if (tx.action_type === 'buy') {
        const cagr = store && store.getRdpuCagr ? store.getRdpuCagr(tx) : 4.7;
        return `Pembelian RDPU · Est. CAGR ${formatNumberId(cagr, 2)}%/thn`;
      }
      const isAll = store && store.isSellAllTag && store.isSellAllTag(tx);
      return isAll ? 'Pencairan RDPU · Jual Semua' : 'Pencairan RDPU';
    }
    if (cfg.name === 'Bonds') {
      if (tx.action_type === 'buy') {
        const cPct = store && store.getBondCouponPct ? store.getBondCouponPct(tx) : null;
        const mat = store && store.getBondMaturity ? store.getBondMaturity(tx) : '';
        const parts = ['Pembelian Obligasi'];
        if (cPct) parts.push(`Kupon ${formatNumberId(cPct, 2)}% p.a.`);
        if (mat) parts.push(`JT ${formatDateId(mat)}`);
        return parts.join(' · ');
      }
      const isAll = store && store.isSellAllTag && store.isSellAllTag(tx);
      return isAll ? 'Penjualan / Jatuh Tempo · Jual Semua' : 'Penjualan Obligasi';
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
    const isSahamId = cfg.group === 'saham_id';
    const isUsEquity = cfg.group === 'us_equity';
    const isRdpu = cfg.name === 'RDPU';
    const isBonds = cfg.name === 'Bonds';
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
            ${(isBtc || isRdpu)
              ? `Catat transaksi Beli atau Jual untuk ${ctx.escapeHtml(data.assetName)}.`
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
      const isCashDest = store && (store.isToCash ? store.isToCash(tx) : store.isSellToCash(tx));
      const toCashBadge = ((isBtc || isSahamId || isUsEquity || isRdpu || isBonds) && isCashDest)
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
    const isSahamId = cfg.group === 'saham_id';
    const isUsEquity = cfg.group === 'us_equity';
    const isRdpu = cfg.name === 'RDPU';
    const isBonds = cfg.name === 'Bonds';
    const hasRdnFlow = isBtc || isSahamId || isUsEquity || isRdpu || isBonds;
    const user = ctx.getAuthUser();
    const syncBadge = user
      ? (data.pendingCount > 0 ? 'Menunggu Sync' : 'Cloud Sync')
      : 'Lokal';
    const syncClass = user ? (data.pendingCount > 0 ? 'is-pending' : 'is-cloud') : 'is-local';

    const unPlClass = data.unrealizedPlIdr > 0 ? 'is-pos' : (data.unrealizedPlIdr < 0 ? 'is-neg' : 'is-flat');
    const heroEquityVal = hasRdnFlow
      ? Math.round((data.availableBalanceIdr || 0) + (data.totalEquityIdr || 0))
      : data.totalEquityIdr;
    const rdnAllocBase = (data.totalModalIdr || 0) + (data.availableBalanceIdr || 0);
    const summaryUnrealizedPlPct = hasRdnFlow
      ? (rdnAllocBase > 0 ? (data.unrealizedPlIdr || 0) / rdnAllocBase : 0)
      : data.unrealizedPlPct;
    const realizedDisplayVal = (isBtc || isRdpu) ? data.realizedPlIdr : data.totalRealizedAndDivIdr;
    const rePlClass = realizedDisplayVal > 0 ? 'is-pos' : (realizedDisplayVal < 0 ? 'is-neg' : 'is-flat');

    const equityUsdSub = (data.totalEquityUsd !== null && !ctx.getHideBalance())
      ? `<span class="ad-hero-usd tabular">${ctx.escapeHtml(formatUsdVal(data.totalEquityUsd, 2))} &middot; Kurs ${ctx.escapeHtml(ctx.formatRp(data.effectiveUsdRate))}</span>`
      : '';

    const realizedBreakdown = (!isBtc && !isRdpu && (data.realizedPlIdr !== 0 || data.dividendIdr !== 0))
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
    } else if (isSahamId) {
      const im = data.idxMarket || {};
      const idxLiveText = im.loading
        ? 'Memuat harga IDX...'
        : (data.livePriceUsed ? 'Harga IDX Live' : 'Refresh Harga IDX');
      summaryHeadRightHtml = `
        <button type="button" class="ad-btc-live-pill tabular" data-ad-action="refresh-idx-prices" title="Ketuk untuk perbarui harga pasar saham IDX">
          <span class="ad-live-dot"></span>
          <span>${ctx.escapeHtml(idxLiveText)}</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
        </button>
      `;
    } else if (isUsEquity) {
      const um = data.usMarket || {};
      const usLiveText = um.loading
        ? 'Memuat harga US...'
        : (data.livePriceUsed ? 'Harga US Live' : 'Refresh Harga US');
      summaryHeadRightHtml = `
        <button type="button" class="ad-btc-live-pill tabular" data-ad-action="refresh-us-prices" title="Ketuk untuk perbarui harga pasar ${ctx.escapeHtml(cfg.name)}">
          <span class="ad-live-dot"></span>
          <span>${ctx.escapeHtml(usLiveText)}</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
        </button>
      `;
    } else if (isRdpu) {
      const sip = data.rdpuSip || {};
      const sipLabel = sip.enabled && sip.product
        ? `SIP Tgl ${sip.dayOfMonth}`
        : 'Atur SIP';
      summaryHeadRightHtml = `
        <button type="button" class="ad-btc-live-pill tabular" data-ad-action="open-rdpu-sip" title="Atur jadwal nabung rutin (SIP) RDPU">
          ${sip.enabled ? '<span class="ad-live-dot"></span>' : '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>'}
          <span>${ctx.escapeHtml(sipLabel)}</span>
        </button>
      `;
    } else if (isBonds) {
      summaryHeadRightHtml = '';
    }

    const rdpuSipBannerHtml = (isRdpu && data.rdpuSipDue && data.rdpuSip) ? `
      <section class="ad-sip-banner card">
        <div class="ad-sip-banner-main">
          <div class="ad-sip-banner-head">
            <span class="ad-sip-badge">Pengingat SIP</span>
            <span class="ad-sip-day tabular">Jadwal Tgl ${ctx.escapeHtml(String(data.rdpuSip.dayOfMonth))}</span>
          </div>
          <div class="ad-sip-banner-title">${ctx.escapeHtml(data.rdpuSip.product)}</div>
          <div class="ad-sip-banner-sub tabular">
            Nominal rutin <strong>${ctx.escapeHtml(maskMoney(ctx.formatRp(data.rdpuSip.amountIdr)))}</strong> &middot; Est. CAGR ${ctx.escapeHtml(formatNumberId(data.rdpuSip.cagr, 2))}%/thn
          </div>
        </div>
        <div class="ad-sip-banner-actions">
          <button type="button" class="btn-primary ad-sip-exec-btn" data-ad-action="execute-rdpu-sip">
            Eksekusi SIP Bulan Ini
          </button>
          <button type="button" class="btn-secondary ad-sip-edit-btn" data-ad-action="open-rdpu-sip">
            Atur
          </button>
        </div>
      </section>
    ` : '';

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
            <div class="ad-hero-val tabular">${ctx.escapeHtml(maskMoney(ctx.formatRp(heroEquityVal)))}</div>
            ${equityUsdSub}
          </div>

          <div class="ad-summary-grid ${hasRdnFlow ? 'is-btc-grid' : ''}">
            ${hasRdnFlow ? `
              <div class="ad-stat-box is-rdn">
                <span class="ad-stat-label">${(isRdpu || isBonds) ? `Saldo Tersedia (${ctx.escapeHtml(cfg.name)})` : `Saldo Tersedia (RDN ${ctx.escapeHtml(cfg.name)})`}</span>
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
              <span class="ad-stat-pill ${unPlClass} tabular">${ctx.escapeHtml(formatSignedPct(summaryUnrealizedPlPct))}</span>
            </div>

            <div class="ad-stat-box ${hasRdnFlow ? '' : 'is-wide'}">
              <span class="ad-stat-label">${(isBtc || isRdpu) ? 'Realized P/L' : `Realized P/L + ${ctx.escapeHtml(cfg.dividendLabel)}`}</span>
              <span class="ad-stat-val ${rePlClass} tabular">${ctx.escapeHtml(maskMoney(formatSignedRp(realizedDisplayVal)))}</span>
              ${realizedBreakdown}
            </div>
          </div>
        </section>

        ${rdpuSipBannerHtml}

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

    bindComparisonChartEvents();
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
  // RDPU Helpers: Product Autocomplete, Kalibrasi Nilai & Atur SIP Modals
  // --------------------------------------------------------------------------

  function bindRdpuProductAutocomplete(inputEl, acEl, holdings = [], prioritizeActive = false, onSelect = null) {
    const store = global.AssetJournalStore;
    if (!inputEl || !acEl || !store) return;

    const productList = Array.isArray(store.RDPU_POPULAR_PRODUCTS) ? store.RDPU_POPULAR_PRODUCTS : [];
    const activeMap = new Map(
      (holdings || []).map((h) => [String(h.ticker || '').trim().toUpperCase(), h])
    );

    const renderSuggestions = (queryRaw) => {
      const q = String(queryRaw || '').trim().toLowerCase();
      let matches = [];
      const seen = new Set();

      const pushItem = (name, category, holdingObj) => {
        const key = String(name || '').trim().toUpperCase();
        if (!key || seen.has(key)) return;
        seen.add(key);
        matches.push({ name, category, holding: holdingObj || activeMap.get(key) || null });
      };

      if (!q) {
        if (prioritizeActive) {
          (holdings || []).forEach((h) => pushItem(h.ticker, 'Portofolio Aktif', h));
        }
        productList.slice(0, 8).forEach((p) => pushItem(p.name, p.category));
        matches = matches.slice(0, 8);
      } else {
        const starts = [];
        const contains = [];

        (holdings || []).forEach((h) => {
          const nm = String(h.ticker || '');
          if (nm.toLowerCase().includes(q)) {
            starts.push({ name: nm, category: 'Portofolio Aktif', holding: h });
          }
        });

        productList.forEach((p) => {
          const nmL = p.name.toLowerCase();
          const catL = String(p.category || '').toLowerCase();
          if (nmL.startsWith(q)) starts.push({ name: p.name, category: p.category, holding: activeMap.get(p.name.toUpperCase()) || null });
          else if (nmL.includes(q) || catL.includes(q)) contains.push({ name: p.name, category: p.category, holding: activeMap.get(p.name.toUpperCase()) || null });
        });

        [...starts, ...contains].forEach((m) => pushItem(m.name, m.category, m.holding));
        matches = matches.slice(0, 8);
      }

      if (!matches.length) {
        acEl.hidden = true;
        acEl.innerHTML = '';
        return;
      }

      acEl.innerHTML = matches.map((m) => `
        <button type="button" class="ad-ac-item" data-ac-product="${ctx.escapeHtml(m.name)}">
          <span class="ad-ac-name" style="color:var(--ink-primary);font-weight:600">${ctx.escapeHtml(m.name)}</span>
          ${m.holding
            ? `<span class="ad-ac-tag tabular">${ctx.escapeHtml(formatRpCompact(m.holding.marketValueIdr))}</span>`
            : `<span class="ad-ac-tag">${ctx.escapeHtml(m.category || 'RDPU')}</span>`}
        </button>
      `).join('');
      acEl.hidden = false;
    };

    inputEl.addEventListener('focus', () => renderSuggestions(inputEl.value));
    inputEl.addEventListener('input', () => {
      renderSuggestions(inputEl.value);
      if (onSelect) onSelect(inputEl.value, false);
    });
    inputEl.addEventListener('blur', () => {
      setTimeout(() => { acEl.hidden = true; }, 160);
    });
    acEl.addEventListener('mousedown', (e) => {
      const btn = e.target.closest('[data-ac-product]');
      if (!btn) return;
      e.preventDefault();
      const prod = btn.dataset.acProduct;
      inputEl.value = prod;
      acEl.hidden = true;
      if (onSelect) onSelect(prod, true);
    });
  }

  function openRdpuCalibrationModal(ticker) {
    const store = global.AssetJournalStore;
    const data = store.computeAssetPortfolio('RDPU', ctx.getUsdRate());
    const holding = data.holdings.find((h) => h.ticker.toUpperCase() === String(ticker || '').toUpperCase());
    if (!holding) return;

    const meta = holding.rdpuMeta || {};
    const cagrEst = meta.cagrEstimateIdr || holding.marketValueIdr;
    const isCalib = Boolean(meta.isCalibrated);
    const currentFormatted = Math.round(holding.marketValueIdr).toLocaleString('id-ID');

    ctx.openModal(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h3 class="sheet-title">Kalibrasi Nilai — ${ctx.escapeHtml(holding.ticker)}</h3>
        <button type="button" class="icon-btn" data-action="close-modal">&times;</button>
      </div>
      <form id="ad-rdpu-calib-form" class="ad-form">
        <div class="form-group">
          <label class="form-label" for="ad-rdpu-calib-input">Nilai Aktual di Aplikasi Broker (Rp)</label>
          <div class="ad-input-wrap">
            <span class="ad-input-prefix">Rp</span>
            <input id="ad-rdpu-calib-input" class="form-input ad-has-prefix tabular" type="text"
              inputmode="numeric" value="${ctx.escapeHtml(currentFormatted)}" required autocomplete="off" />
          </div>
          <span class="ad-field-hint tabular">
            Modal: ${ctx.escapeHtml(ctx.formatRp(holding.costIdr))} &middot; Estimasi CAGR: ${ctx.escapeHtml(ctx.formatRp(cagrEst))}
          </span>
        </div>

        <div class="sheet-footer">
          ${isCalib
            ? `<button type="button" class="btn-secondary" id="ad-rdpu-calib-reset">Reset ke CAGR</button>`
            : `<button type="button" class="btn-secondary" data-action="close-modal">Batal</button>`}
          <button type="submit" class="btn-primary" style="flex:1">Simpan Kalibrasi</button>
        </div>
      </form>
    `);

    const inp = document.getElementById('ad-rdpu-calib-input');
    if (inp) {
      inp.addEventListener('input', () => formatIdrLive(inp));
      setTimeout(() => { inp.focus(); inp.select(); }, 60);
    }

    const resetBtn = document.getElementById('ad-rdpu-calib-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        store.setRdpuCalibration(holding.ticker, null, cagrEst);
        ctx.closeModal();
        render();
        ctx.showToast(`Valuasi ${holding.ticker} dikembalikan ke estimasi CAGR`);
      });
    }

    const form = document.getElementById('ad-rdpu-calib-form');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const val = parseIdrInput(inp.value);
        if (!isFinite(val) || val < 0) {
          ctx.showToast('Masukkan nilai aktual (Rp) yang valid');
          inp.focus();
          return;
        }
        store.setRdpuCalibration(holding.ticker, val, cagrEst);
        ctx.closeModal();
        render();
        ctx.showToast(`Nilai aktual ${holding.ticker} dikalibrasi`);
      });
    }
  }

  function openRdpuSipModal() {
    const store = global.AssetJournalStore;
    const data = store.computeAssetPortfolio('RDPU', ctx.getUsdRate());
    const sip = store.getRdpuSipConfig();
    const defaultCagr = store.RDPU_DEFAULT_CAGR || 4.7;

    ctx.openModal(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h3 class="sheet-title">Atur SIP (Nabung Rutin) — RDPU</h3>
        <button type="button" class="icon-btn" data-action="close-modal">&times;</button>
      </div>
      <form id="ad-rdpu-sip-form" class="ad-form">
        <label class="ad-sip-toggle-row">
          <input type="checkbox" id="ad-sip-enabled" ${sip.enabled ? 'checked' : ''} />
          <span>Aktifkan pengingat SIP bulanan</span>
        </label>

        <div class="form-group">
          <label class="form-label" for="ad-sip-product">Nama Produk RDPU</label>
          <div class="ad-ac-wrap">
            <input id="ad-sip-product" class="form-input" type="text" maxlength="80"
              placeholder="cth: Sucorinvest Money Market Fund"
              value="${ctx.escapeHtml(sip.product || '')}" autocomplete="off" />
            <div id="ad-sip-product-ac" class="ad-ac-dropdown" hidden></div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="ad-sip-amount">Nominal Rutin per Bulan (Rp)</label>
          <div class="ad-input-wrap">
            <span class="ad-input-prefix">Rp</span>
            <input id="ad-sip-amount" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
              placeholder="cth: 1.000.000"
              value="${sip.amountIdr > 0 ? ctx.escapeHtml(Math.round(sip.amountIdr).toLocaleString('id-ID')) : ''}" autocomplete="off" />
          </div>
        </div>

        <div class="ad-row-2">
          <div class="form-group">
            <label class="form-label" for="ad-sip-day">Tanggal Setiap Bulan</label>
            <input id="ad-sip-day" class="form-input tabular" type="number" min="1" max="28"
              value="${ctx.escapeHtml(String(sip.dayOfMonth || 25))}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="ad-sip-cagr">Estimasi CAGR (% / thn)</label>
            <input id="ad-sip-cagr" class="form-input tabular" type="text" inputmode="decimal"
              placeholder="4.7" value="${ctx.escapeHtml(String(sip.cagr != null ? sip.cagr : defaultCagr))}" required autocomplete="off" />
          </div>
        </div>

        <span class="ad-field-hint">
          Jika tanggal jadwal bulan berjalan sudah tiba dan belum dieksekusi, banner pengingat 1-klik akan muncul di halaman RDPU.
        </span>

        <div class="sheet-footer">
          <button type="button" class="btn-secondary" data-action="close-modal">Batal</button>
          <button type="submit" class="btn-primary" id="ad-sip-save-btn" style="flex:1">Simpan Jadwal SIP</button>
        </div>
      </form>
    `);

    const prodEl = document.getElementById('ad-sip-product');
    const acEl = document.getElementById('ad-sip-product-ac');
    const amountEl = document.getElementById('ad-sip-amount');
    if (prodEl && acEl) {
      bindRdpuProductAutocomplete(prodEl, acEl, data.holdings, true);
    }
    if (amountEl) {
      amountEl.addEventListener('input', () => formatIdrLive(amountEl));
    }

    const form = document.getElementById('ad-rdpu-sip-form');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const enabled = Boolean((document.getElementById('ad-sip-enabled') || {}).checked);
        const product = String((prodEl || {}).value || '').trim();
        const amountIdr = Math.round(parseIdrInput((amountEl || {}).value) || 0);
        const dayOfMonth = Math.min(28, Math.max(1, parseInt((document.getElementById('ad-sip-day') || {}).value, 10) || 25));
        const cagrVal = parseFlexNumber((document.getElementById('ad-sip-cagr') || {}).value);
        const cagr = isFinite(cagrVal) && cagrVal >= 0 && cagrVal <= 50 ? cagrVal : defaultCagr;

        if (enabled) {
          if (!product) {
            ctx.showToast('Masukkan Nama Produk RDPU untuk jadwal SIP');
            if (prodEl) prodEl.focus();
            return;
          }
          if (amountIdr <= 0) {
            ctx.showToast('Masukkan Nominal Rutin (Rp) lebih dari 0');
            if (amountEl) amountEl.focus();
            return;
          }
        }

        const saveBtn = document.getElementById('ad-sip-save-btn');
        if (saveBtn) {
          saveBtn.disabled = true;
          saveBtn.textContent = 'Menyimpan...';
        }

        await store.saveRdpuSipConfig({
          enabled,
          product,
          amountIdr,
          dayOfMonth,
          cagr,
          lastExecutedYm: sip.lastExecutedYm || null
        });

        ctx.closeModal();
        render();
        ctx.showToast(enabled ? `Jadwal SIP RDPU aktif setiap tanggal ${dayOfMonth}` : 'Jadwal SIP RDPU dinonaktifkan');
      });
    }
  }

  // --------------------------------------------------------------------------
  // Bonds Helpers: Series Autocomplete & Update Harga (%) Modal
  // --------------------------------------------------------------------------

  function bindBondSeriesAutocomplete(inputEl, acEl, holdings = [], prioritizeActive = false, onSelect = null) {
    const store = global.AssetJournalStore;
    if (!inputEl || !acEl || !store) return;

    const seriesList = Array.isArray(store.BONDS_POPULAR_SERIES) ? store.BONDS_POPULAR_SERIES : [];
    const activeMap = new Map(
      (holdings || []).map((h) => [String(h.ticker || '').trim().toUpperCase(), h])
    );

    const renderSuggestions = (queryRaw) => {
      const q = String(queryRaw || '').trim().toUpperCase();
      let matches = [];
      const seen = new Set();

      const pushItem = (code, name, category, holdingObj) => {
        const key = String(code || '').trim().toUpperCase();
        if (!key || seen.has(key)) return;
        seen.add(key);
        matches.push({ code: key, name, category, holding: holdingObj || activeMap.get(key) || null });
      };

      if (!q) {
        if (prioritizeActive) {
          (holdings || []).forEach((h) => {
            const match = seriesList.find((s) => s.code === h.ticker.toUpperCase());
            pushItem(h.ticker, match ? match.name : 'Seri Aktif', match ? match.category : 'Aktif', h);
          });
        }
        seriesList.slice(0, 8).forEach((s) => pushItem(s.code, s.name, s.category));
        matches = matches.slice(0, 8);
      } else {
        const prefix = [];
        const contains = [];

        (holdings || []).forEach((h) => {
          const c = String(h.ticker || '').toUpperCase();
          if (c.includes(q)) {
            prefix.push({ code: c, name: 'Portofolio Aktif', category: 'Aktif', holding: h });
          }
        });

        seriesList.forEach((s) => {
          const cU = s.code.toUpperCase();
          const nU = s.name.toUpperCase();
          const catU = String(s.category || '').toUpperCase();
          if (cU.startsWith(q)) prefix.push({ ...s, holding: activeMap.get(cU) || null });
          else if (cU.includes(q) || nU.includes(q) || catU.includes(q)) contains.push({ ...s, holding: activeMap.get(cU) || null });
        });

        [...prefix, ...contains].forEach((m) => pushItem(m.code, m.name, m.category, m.holding));
        matches = matches.slice(0, 8);
      }

      if (!matches.length) {
        acEl.hidden = true;
        acEl.innerHTML = '';
        return;
      }

      acEl.innerHTML = matches.map((m) => `
        <button type="button" class="ad-ac-item" data-ac-bond="${ctx.escapeHtml(m.code)}">
          <span class="ad-ac-code">${ctx.escapeHtml(m.code)}</span>
          <span class="ad-ac-name">${ctx.escapeHtml(m.name)}</span>
          ${m.holding
            ? `<span class="ad-ac-tag tabular">${ctx.escapeHtml(formatRpCompact(m.holding.marketValueIdr))}</span>`
            : `<span class="ad-ac-tag">${ctx.escapeHtml(m.category || 'SBN')}</span>`}
        </button>
      `).join('');
      acEl.hidden = false;
    };

    inputEl.addEventListener('focus', () => renderSuggestions(inputEl.value));
    inputEl.addEventListener('input', () => {
      const cleaned = inputEl.value.toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 20);
      if (inputEl.value !== cleaned) inputEl.value = cleaned;
      renderSuggestions(cleaned);
      if (onSelect) onSelect(cleaned, false);
    });
    inputEl.addEventListener('blur', () => {
      setTimeout(() => { acEl.hidden = true; }, 160);
    });
    acEl.addEventListener('mousedown', (e) => {
      const btn = e.target.closest('[data-ac-bond]');
      if (!btn) return;
      e.preventDefault();
      const code = btn.dataset.acBond;
      inputEl.value = code;
      acEl.hidden = true;
      if (onSelect) onSelect(code, true);
    });
  }

  function openBondPricePctModal(ticker) {
    const store = global.AssetJournalStore;
    const data = store.computeAssetPortfolio('Bonds', ctx.getUsdRate());
    const holding = data.holdings.find((h) => h.ticker.toUpperCase() === String(ticker || '').toUpperCase());
    if (!holding) return;

    const meta = holding.bondMeta || {};
    const curPct = typeof meta.pricePct === 'number' ? meta.pricePct : 100;
    const isCustom = Boolean(meta.isCustomPct);

    ctx.openModal(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h3 class="sheet-title">Update Harga (%) — ${ctx.escapeHtml(holding.ticker)}</h3>
        <button type="button" class="icon-btn" data-action="close-modal">&times;</button>
      </div>
      <form id="ad-bond-pct-form" class="ad-form">
        <div class="form-group">
          <label class="form-label" for="ad-bond-pct-input">Harga Pasar Obligasi (% dari Par)</label>
          <div class="ad-input-wrap">
            <span class="ad-input-prefix">%</span>
            <input id="ad-bond-pct-input" class="form-input ad-has-prefix tabular" type="text"
              inputmode="decimal" placeholder="cth: 102.5"
              value="${ctx.escapeHtml(String(curPct))}" required autocomplete="off" />
          </div>
          <span class="ad-field-hint tabular" id="ad-bond-pct-preview">
            Modal: ${ctx.escapeHtml(ctx.formatRp(holding.costIdr))} &middot; Nilai Pasar: <strong>${ctx.escapeHtml(ctx.formatRp(holding.marketValueIdr))}</strong>
          </span>
        </div>

        <div class="sheet-footer">
          ${isCustom
            ? `<button type="button" class="btn-secondary" id="ad-bond-pct-reset">Reset 100%</button>`
            : `<button type="button" class="btn-secondary" data-action="close-modal">Batal</button>`}
          <button type="submit" class="btn-primary" style="flex:1">Simpan Harga</button>
        </div>
      </form>
    `);

    const inp = document.getElementById('ad-bond-pct-input');
    const prevEl = document.getElementById('ad-bond-pct-preview');
    if (inp) {
      inp.addEventListener('input', () => {
        const pct = parseFlexNumber(inp.value);
        if (prevEl && isFinite(pct) && pct > 0) {
          const mv = Math.round(holding.costIdr * (pct / 100));
          const pl = mv - holding.costIdr;
          prevEl.innerHTML = `Modal: ${ctx.escapeHtml(ctx.formatRp(holding.costIdr))} &middot; Nilai Pasar: <strong>${ctx.escapeHtml(ctx.formatRp(mv))}</strong> (${ctx.escapeHtml(formatSignedRp(pl))})`;
        }
      });
      setTimeout(() => { inp.focus(); inp.select(); }, 60);
    }

    const resetBtn = document.getElementById('ad-bond-pct-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        store.setBondPricePct(holding.ticker, 100);
        ctx.closeModal();
        render();
        ctx.showToast(`Harga ${holding.ticker} dikembalikan ke 100% (par)`);
      });
    }

    const form = document.getElementById('ad-bond-pct-form');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const pct = parseFlexNumber(inp.value);
        if (!isFinite(pct) || pct <= 0 || pct > 300) {
          ctx.showToast('Masukkan persentase harga yang valid (cth: 100 atau 102.5)');
          inp.focus();
          return;
        }
        store.setBondPricePct(holding.ticker, pct);
        ctx.closeModal();
        render();
        ctx.showToast(`Harga pasar ${holding.ticker} diperbarui ke ${formatNumberId(pct, 2)}%`);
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
    const isSahamId = cfg.group === 'saham_id';
    const isUsEquity = cfg.group === 'us_equity';
    const isRdpu = cfg.name === 'RDPU';
    const isBonds = cfg.name === 'Bonds';
    const isEdit = Boolean(editTx);
    const liveFx = Math.round(ctx.getUsdRate() || 16000);
    const currentData = store.computeAssetPortfolio(cfg.name, liveFx);
    const btcMarket = isBtc ? (store.getBtcMarketState() || {}) : {};
    const btcLivePrice = isBtc && btcMarket.priceIdr > 0 ? Math.round(btcMarket.priceIdr) : 0;

    // Available balance cap for BTC / Saham ID / US Equity / RDPU / Bonds Buy (if editing an existing buy, add back its previous total+fee)
    const editPrevBuyCost = ((isBtc || isSahamId || isUsEquity || isRdpu || isBonds) && isEdit && editTx.action_type === 'buy')
      ? (Math.round(Number(editTx.total_idr) || 0) + Math.round(Number(editTx.fee_idr) || 0))
      : 0;
    const maxBtcBuyIdr = isBtc ? Math.max(0, currentData.availableBalanceIdr + editPrevBuyCost) : Infinity;
    const maxSahamBuyIdr = isSahamId ? Math.max(0, currentData.availableBalanceIdr + editPrevBuyCost) : Infinity;
    const maxUsBuyIdr = isUsEquity ? Math.max(0, currentData.availableBalanceIdr + editPrevBuyCost) : Infinity;
    const maxRdpuBuyIdr = isRdpu ? Math.max(0, currentData.availableBalanceIdr + editPrevBuyCost) : Infinity;
    const maxBondBuyIdr = isBonds ? Math.max(0, currentData.availableBalanceIdr + editPrevBuyCost) : Infinity;

    // Max BTC qty available to sell (if editing an existing sell, add back its previous qty)
    const activeBtcHolding = isBtc && currentData.holdings[0] ? currentData.holdings[0] : null;
    const editPrevSellQty = (isBtc && isEdit && editTx.action_type === 'sell')
      ? (Number(editTx.quantity) || 0)
      : 0;
    const maxBtcSellQty = isBtc ? Math.max(0, (activeBtcHolding ? activeBtcHolding.qty : 0) + editPrevSellQty) : Infinity;

    const getMaxSahamSellLots = (tickerRaw) => {
      if (!isSahamId) return Infinity;
      const code = String(tickerRaw || '').trim().toUpperCase().replace(/\s+/g, '');
      if (!code) return 0;
      const h = currentData.holdings.find((item) => item.ticker.toUpperCase() === code);
      const activeLots = h ? Math.floor(h.qty + 1e-6) : 0;
      const editAdd = (isEdit && editTx.action_type === 'sell' && String(editTx.ticker || '').toUpperCase() === code)
        ? Math.floor((Number(editTx.quantity) || 0) + 1e-6)
        : 0;
      return Math.max(0, activeLots + editAdd);
    };

    const getMaxUsSellShares = (tickerRaw) => {
      if (!isUsEquity) return Infinity;
      const code = String(tickerRaw || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '');
      if (!code) return 0;
      const h = currentData.holdings.find((item) => item.ticker.toUpperCase() === code);
      const activeShares = h ? (Number(h.qty) || 0) : 0;
      const editAdd = (isEdit && editTx.action_type === 'sell' && String(editTx.ticker || '').toUpperCase() === code)
        ? (Number(editTx.quantity) || 0)
        : 0;
      return Math.max(0, activeShares + editAdd);
    };

    const getActiveRdpuHolding = (productRaw) => {
      if (!isRdpu) return null;
      const key = String(productRaw || '').trim().toUpperCase();
      if (!key) return null;
      return currentData.holdings.find((item) => item.ticker.toUpperCase() === key) || null;
    };

    const getActiveBondHolding = (seriesRaw) => {
      if (!isBonds) return null;
      const key = String(seriesRaw || '').trim().toUpperCase();
      if (!key) return null;
      return currentData.holdings.find((item) => item.ticker.toUpperCase() === key) || null;
    };

    let currentAction = editTx ? editTx.action_type : 'buy';
    if ((isBtc || isRdpu) && currentAction === 'dividend') currentAction = 'buy';

    let btcSellDest = (isBtc && isEdit && store.isSellToCash(editTx)) ? 'cash' : 'rdn';
    let sahamSellDest = (isSahamId && isEdit && store.isSellToCash(editTx)) ? 'cash' : 'rdn';
    const editIsToCash = isEdit && (store.isToCash ? store.isToCash(editTx) : store.isSellToCash(editTx));
    let usSellDest = (isUsEquity && isEdit && editTx.action_type === 'sell' && editIsToCash) ? 'cash' : 'rdn';
    let usDivDest = (isUsEquity && isEdit && editTx.action_type === 'dividend' && editIsToCash) ? 'cash' : 'rdn';
    let rdpuSellDest = (isRdpu && isEdit && editTx.action_type === 'sell' && editIsToCash) ? 'cash' : 'rdn';
    let rdpuSellAll = (isRdpu && isEdit && editTx.action_type === 'sell' && store.isSellAllTag && store.isSellAllTag(editTx));
    let bondSellDest = (isBonds && isEdit && editTx.action_type === 'sell' && editIsToCash) ? 'cash' : 'rdn';
    let bondCouponDest = (isBonds && isEdit && editTx.action_type === 'dividend' && editIsToCash) ? 'cash' : 'rdn';
    let bondSellAll = (isBonds && isEdit && editTx.action_type === 'sell' && store.isSellAllTag && store.isSellAllTag(editTx));
    let btcSellUseMaxQty = false;
    let usSellUseMaxQty = false;
    let liveFetchSeq = 0;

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
    const initCagr = isRdpu
      ? String(editTx && store.getRdpuCagr ? store.getRdpuCagr(editTx) : (store.RDPU_DEFAULT_CAGR || 4.7))
      : '';
    const initBondCoupon = isBonds && editTx && store.getBondCouponPct
      ? (store.getBondCouponPct(editTx) !== null ? String(store.getBondCouponPct(editTx)) : '')
      : '';
    const initBondMaturity = isBonds && editTx && store.getBondMaturity
      ? store.getBondMaturity(editTx)
      : '';
    const initDate = editTx ? editTx.tx_date : store.getTodayIso();
    const initNote = editTx
      ? (store.stripInternalTags ? store.stripInternalTags(editTx.note) : (editTx.note || ''))
      : '';

    const hideDividendTab = isBtc || isRdpu;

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
          <div class="ad-type-switch ${hideDividendTab ? 'is-two-col' : ''}" id="ad-type-switch">
            <button type="button" class="ad-type-btn ${currentAction === 'buy' ? 'active is-buy' : ''}" data-tx-type="buy">Beli</button>
            <button type="button" class="ad-type-btn ${currentAction === 'sell' ? 'active is-sell' : ''}" data-tx-type="sell">Jual</button>
            ${hideDividendTab ? '' : `<button type="button" class="ad-type-btn ${currentAction === 'dividend' ? 'active is-div' : ''}" data-tx-type="dividend">${ctx.escapeHtml(cfg.dividendLabel)}</button>`}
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
            placeholder="${isBtc ? 'cth: DCA bulanan, ambil profit...' : 'cth: DCA bulanan, ambil profit, dividen tahunan...'}" value="${ctx.escapeHtml(initNote)}" />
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

    function updateSahamTickerContext(codeRaw, fetchIfMissing = false) {
      if (!isSahamId) return;
      const code = String(codeRaw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

      // Update active lots hint & Max button in Sell mode
      const sellHintEl = document.getElementById('ad-saham-sell-hint');
      const maxSellBtn = document.getElementById('ad-saham-max-sell');
      if (sellHintEl) {
        const lots = getMaxSahamSellLots(code);
        sellHintEl.innerHTML = code
          ? `Aktif ${ctx.escapeHtml(code)}: <strong>${ctx.escapeHtml(formatNumberId(lots, 0))} Lot</strong>`
          : 'Pilih kode emiten';
        if (maxSellBtn) maxSellBtn.disabled = lots <= 0;
      }

      // Update Live Price button in Buy/Sell mode
      const liveBtn = document.getElementById('ad-saham-use-live');
      if (!liveBtn) return;

      const applyLiveBtn = (price) => {
        if (price && price > 0) {
          liveBtn.dataset.livePrice = String(price);
          liveBtn.textContent = `Live: ${ctx.formatRp(price)}`;
          liveBtn.hidden = false;
        } else {
          liveBtn.dataset.livePrice = '';
          liveBtn.hidden = true;
        }
      };

      if (!code || code.length < 4) {
        applyLiveBtn(null);
        return;
      }

      const cached = store.getIdxLivePrice ? store.getIdxLivePrice(code) : null;
      if (cached) {
        applyLiveBtn(cached);
        return;
      }

      applyLiveBtn(null);
      if (fetchIfMissing && store.fetchIdxStockPrice) {
        const reqId = ++liveFetchSeq;
        store.fetchIdxStockPrice(code, false).then((price) => {
          if (reqId !== liveFetchSeq) return;
          const tEl = document.getElementById('ad-f-ticker');
          if (!tEl || tEl.value.trim().toUpperCase() !== code) return;
          applyLiveBtn(price);
        });
      }
    }

    function bindIdxAutocomplete() {
      if (!isSahamId) return;
      const tickerEl = document.getElementById('ad-f-ticker');
      const acEl = document.getElementById('ad-ticker-ac');
      if (!tickerEl || !acEl) return;

      const stockList = Array.isArray(store.IDX_POPULAR_STOCKS) ? store.IDX_POPULAR_STOCKS : [];
      const activeMap = new Map(currentData.holdings.map((h) => [h.ticker.toUpperCase(), Math.floor(h.qty + 1e-6)]));

      const renderSuggestions = (queryRaw) => {
        const q = String(queryRaw || '').trim().toUpperCase();
        let matches = [];

        if (!q) {
          // Prioritize active holdings when Sell or Dividend
          if (currentAction === 'sell' || currentAction === 'dividend') {
            currentData.holdings.forEach((h) => {
              const code = h.ticker.toUpperCase();
              const name = (store.getIdxStockName && store.getIdxStockName(code)) || 'Emiten IDX';
              matches.push({ code, name, activeLots: Math.floor(h.qty + 1e-6) });
            });
          }
          stockList.slice(0, 8).forEach((s) => {
            if (!matches.some((m) => m.code === s.code)) {
              matches.push({ code: s.code, name: s.name, activeLots: activeMap.get(s.code) || 0 });
            }
          });
          matches = matches.slice(0, 8);
        } else {
          const prefixCode = [];
          const containsCode = [];
          const containsName = [];

          // Include any active custom ticker not in top 100
          currentData.holdings.forEach((h) => {
            const code = h.ticker.toUpperCase();
            if (!stockList.some((s) => s.code === code) && code.includes(q)) {
              prefixCode.push({ code, name: 'Portofolio Aktif', activeLots: Math.floor(h.qty + 1e-6) });
            }
          });

          stockList.forEach((s) => {
            const codeU = s.code.toUpperCase();
            const nameU = s.name.toUpperCase();
            const item = { code: s.code, name: s.name, activeLots: activeMap.get(codeU) || 0 };
            if (codeU.startsWith(q)) prefixCode.push(item);
            else if (codeU.includes(q)) containsCode.push(item);
            else if (nameU.includes(q)) containsName.push(item);
          });

          matches = [...prefixCode, ...containsCode, ...containsName].slice(0, 8);
        }

        if (!matches.length) {
          acEl.hidden = true;
          acEl.innerHTML = '';
          return;
        }

        acEl.innerHTML = matches.map((m) => `
          <button type="button" class="ad-ac-item" data-ac-code="${ctx.escapeHtml(m.code)}">
            <span class="ad-ac-code">${ctx.escapeHtml(m.code)}</span>
            <span class="ad-ac-name">${ctx.escapeHtml(m.name)}</span>
            ${m.activeLots > 0 ? `<span class="ad-ac-tag tabular">${ctx.escapeHtml(formatNumberId(m.activeLots, 0))} Lot</span>` : ''}
          </button>
        `).join('');
        acEl.hidden = false;
      };

      tickerEl.addEventListener('focus', () => {
        renderSuggestions(tickerEl.value);
      });

      tickerEl.addEventListener('input', () => {
        const cleaned = tickerEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
        if (tickerEl.value !== cleaned) tickerEl.value = cleaned;
        renderSuggestions(cleaned);
        updateSahamTickerContext(cleaned, cleaned.length >= 4);
        updatePreview();
      });

      tickerEl.addEventListener('blur', () => {
        setTimeout(() => {
          acEl.hidden = true;
        }, 160);
      });

      acEl.addEventListener('mousedown', (e) => {
        const btn = e.target.closest('[data-ac-code]');
        if (!btn) return;
        e.preventDefault();
        const code = btn.dataset.acCode;
        tickerEl.value = code;
        acEl.hidden = true;
        updateSahamTickerContext(code, true);
        const priceEl = document.getElementById('ad-f-price');
        const cached = store.getIdxLivePrice ? store.getIdxLivePrice(code) : null;
        if (priceEl && !parseIdrInput(priceEl.value) && cached > 0) {
          priceEl.value = cached.toLocaleString('id-ID');
        }
        updatePreview();
      });

      // Initialize context if editing or prefilled
      if (tickerEl.value.trim()) {
        updateSahamTickerContext(tickerEl.value.trim(), true);
      }
    }

    function updateUsTickerContext(codeRaw, fetchIfMissing = false) {
      if (!isUsEquity) return;
      const code = String(codeRaw || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 10);

      // Update active shares hint, estimated full value & Max button in Sell mode
      const sellHintEl = document.getElementById('ad-us-sell-hint');
      const sellEstEl = document.getElementById('ad-us-sell-est');
      const maxSellBtn = document.getElementById('ad-us-max-sell');
      const shares = getMaxUsSellShares(code);
      if (sellHintEl) {
        sellHintEl.innerHTML = code
          ? `Aktif ${ctx.escapeHtml(code)}: <strong>${ctx.escapeHtml(formatNumberId(shares, 6))} Shares</strong>`
          : 'Pilih ticker';
        if (maxSellBtn) maxSellBtn.disabled = shares <= 1e-10;
      }

      const updateEstHint = (livePriceUsd) => {
        if (!sellEstEl) return;
        const fxNow = parseIdrInput((document.getElementById('ad-f-fx') || {}).value) || liveFx;
        const holding = currentData.holdings.find((item) => item.ticker.toUpperCase() === code);
        const refPriceUsd = (livePriceUsd && livePriceUsd > 0)
          ? livePriceUsd
          : (holding ? holding.currentPrice : 0);
        const estIdr = shares > 1e-10 && refPriceUsd > 0 ? Math.round(shares * refPriceUsd * fxNow) : 0;
        if (estIdr > 0) {
          sellEstEl.textContent = `Estimasi nilai penuh saat ini: ${ctx.formatRp(estIdr)} (${formatUsdVal(shares * refPriceUsd, 2)})`;
          sellEstEl.hidden = false;
        } else {
          sellEstEl.textContent = '';
          sellEstEl.hidden = true;
        }
      };

      // Update Live Price button in Buy/Sell mode
      const liveBtn = document.getElementById('ad-us-use-live');
      const applyLiveBtn = (priceUsd) => {
        if (liveBtn) {
          if (priceUsd && priceUsd > 0) {
            liveBtn.dataset.livePrice = String(priceUsd);
            liveBtn.textContent = `Live: ${formatUsdVal(priceUsd, 2)}`;
            liveBtn.hidden = false;
          } else {
            liveBtn.dataset.livePrice = '';
            liveBtn.hidden = true;
          }
        }
        updateEstHint(priceUsd);
      };

      if (!code || code.length < 1) {
        applyLiveBtn(null);
        return;
      }

      const cached = store.getUsLivePrice ? store.getUsLivePrice(code) : null;
      if (cached) {
        applyLiveBtn(cached);
        return;
      }

      applyLiveBtn(null);
      if (fetchIfMissing && store.fetchUsStockPrice) {
        const reqId = ++liveFetchSeq;
        store.fetchUsStockPrice(code, false).then((priceUsd) => {
          if (reqId !== liveFetchSeq) return;
          const tEl = document.getElementById('ad-f-ticker');
          if (!tEl || tEl.value.trim().toUpperCase() !== code) return;
          applyLiveBtn(priceUsd);
        });
      }
    }

    function bindUsAutocomplete() {
      if (!isUsEquity) return;
      const tickerEl = document.getElementById('ad-f-ticker');
      const acEl = document.getElementById('ad-ticker-ac');
      if (!tickerEl || !acEl) return;

      const isEtf = cfg.name === 'US ETF';
      const tickerList = isEtf
        ? (Array.isArray(store.US_POPULAR_ETFS) ? store.US_POPULAR_ETFS : [])
        : (Array.isArray(store.US_POPULAR_STOCKS) ? store.US_POPULAR_STOCKS : []);
      const activeMap = new Map(currentData.holdings.map((h) => [h.ticker.toUpperCase(), Number(h.qty) || 0]));

      const renderSuggestions = (queryRaw) => {
        const q = String(queryRaw || '').trim().toUpperCase();
        let matches = [];

        if (!q) {
          // Prioritize active holdings when Sell or Dividend
          if (currentAction === 'sell' || currentAction === 'dividend') {
            currentData.holdings.forEach((h) => {
              const code = h.ticker.toUpperCase();
              const name = (store.getUsTickerName && store.getUsTickerName(cfg.name, code)) || (isEtf ? 'US ETF' : 'US Stock');
              matches.push({ code, name, activeShares: Number(h.qty) || 0 });
            });
          }
          tickerList.slice(0, 8).forEach((s) => {
            if (!matches.some((m) => m.code === s.code)) {
              matches.push({ code: s.code, name: s.name, activeShares: activeMap.get(s.code) || 0 });
            }
          });
          matches = matches.slice(0, 8);
        } else {
          const prefixCode = [];
          const containsCode = [];
          const containsName = [];

          // Include any active custom ticker not in static list
          currentData.holdings.forEach((h) => {
            const code = h.ticker.toUpperCase();
            if (!tickerList.some((s) => s.code === code) && code.includes(q)) {
              prefixCode.push({ code, name: 'Portofolio Aktif', activeShares: Number(h.qty) || 0 });
            }
          });

          tickerList.forEach((s) => {
            const codeU = s.code.toUpperCase();
            const nameU = s.name.toUpperCase();
            const item = { code: s.code, name: s.name, activeShares: activeMap.get(codeU) || 0 };
            if (codeU.startsWith(q)) prefixCode.push(item);
            else if (codeU.includes(q)) containsCode.push(item);
            else if (nameU.includes(q)) containsName.push(item);
          });

          matches = [...prefixCode, ...containsCode, ...containsName].slice(0, 8);
        }

        if (!matches.length) {
          acEl.hidden = true;
          acEl.innerHTML = '';
          return;
        }

        acEl.innerHTML = matches.map((m) => `
          <button type="button" class="ad-ac-item" data-ac-code="${ctx.escapeHtml(m.code)}">
            <span class="ad-ac-code">${ctx.escapeHtml(m.code)}</span>
            <span class="ad-ac-name">${ctx.escapeHtml(m.name)}</span>
            ${m.activeShares > 1e-10 ? `<span class="ad-ac-tag tabular">${ctx.escapeHtml(formatNumberId(m.activeShares, 4))} sh</span>` : ''}
          </button>
        `).join('');
        acEl.hidden = false;
      };

      tickerEl.addEventListener('focus', () => {
        renderSuggestions(tickerEl.value);
      });

      tickerEl.addEventListener('input', () => {
        usSellUseMaxQty = false;
        const cleaned = tickerEl.value.toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 10);
        if (tickerEl.value !== cleaned) tickerEl.value = cleaned;
        renderSuggestions(cleaned);
        updateUsTickerContext(cleaned, cleaned.length >= 2);
        updatePreview();
      });

      tickerEl.addEventListener('blur', () => {
        setTimeout(() => {
          acEl.hidden = true;
        }, 160);
      });

      acEl.addEventListener('mousedown', (e) => {
        const btn = e.target.closest('[data-ac-code]');
        if (!btn) return;
        e.preventDefault();
        usSellUseMaxQty = false;
        const code = btn.dataset.acCode;
        tickerEl.value = code;
        acEl.hidden = true;
        updateUsTickerContext(code, true);
        const priceEl = document.getElementById('ad-f-price');
        const cached = store.getUsLivePrice ? store.getUsLivePrice(code) : null;
        if (currentAction !== 'dividend' && priceEl && !parseFlexNumber(priceEl.value) && cached > 0) {
          priceEl.value = String(Number(cached.toFixed(2)));
        }
        updatePreview();
      });

      // Initialize context if editing or prefilled
      if (tickerEl.value.trim()) {
        updateUsTickerContext(tickerEl.value.trim(), true);
      }
    }

    function renderAdaptiveFields(action, preserveValues = {}) {
      const tickerVal = preserveValues.ticker !== undefined ? preserveValues.ticker : initTicker;
      const qtyVal = preserveValues.qty !== undefined ? preserveValues.qty : initQty;
      const priceVal = preserveValues.price !== undefined ? preserveValues.price : initPrice;
      const fxVal = preserveValues.fx !== undefined ? preserveValues.fx : initFx;
      const totalVal = preserveValues.total !== undefined ? preserveValues.total : initTotalIdr;

      const cagrVal = preserveValues.cagr !== undefined ? preserveValues.cagr : initCagr;
      const bondCouponVal = preserveValues.bondCoupon !== undefined ? preserveValues.bondCoupon : initBondCoupon;
      const bondMatVal = preserveValues.bondMaturity !== undefined ? preserveValues.bondMaturity : initBondMaturity;

      if (feeGroup) {
        feeGroup.style.display = action === 'dividend' ? 'none' : '';
      }

      const tickerFieldHtml = cfg.hasTicker ? (
        (isSahamId || isUsEquity || isBonds) ? `
          <div class="form-group">
            <label class="form-label" for="ad-f-ticker">${ctx.escapeHtml(cfg.tickerLabel)}</label>
            <div class="ad-ac-wrap">
              <input id="ad-f-ticker" class="form-input is-upper"
                type="text" maxlength="${isBonds ? 20 : (isUsEquity ? 10 : 6)}" placeholder="${ctx.escapeHtml(cfg.tickerPlaceholder)}"
                value="${ctx.escapeHtml(tickerVal)}" required autocomplete="off" />
              <div id="ad-ticker-ac" class="ad-ac-dropdown" hidden></div>
            </div>
          </div>
        ` : (isRdpu ? `
          <div class="form-group">
            <label class="form-label" for="ad-f-ticker">${ctx.escapeHtml(cfg.tickerLabel)}</label>
            <div class="ad-ac-wrap">
              <input id="ad-f-ticker" class="form-input"
                type="text" maxlength="80" placeholder="${ctx.escapeHtml(cfg.tickerPlaceholder)}"
                value="${ctx.escapeHtml(tickerVal)}" required autocomplete="off" />
              <div id="ad-ticker-ac" class="ad-ac-dropdown" hidden></div>
            </div>
          </div>
        ` : `
          <div class="form-group">
            <label class="form-label" for="ad-f-ticker">${ctx.escapeHtml(cfg.tickerLabel)}</label>
            <input id="ad-f-ticker" class="form-input"
              type="text" maxlength="24" placeholder="${ctx.escapeHtml(cfg.tickerPlaceholder)}"
              value="${ctx.escapeHtml(tickerVal)}" ${cfg.tickerOptional ? '' : 'required'} autocomplete="off" />
          </div>
        `)
      ) : '';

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

      // Dividend / Kupon form (non-BTC assets, including Saham ID & US Equity)
      if (action === 'dividend') {
        if (isUsEquity) {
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
                <div class="ad-input-wrap">
                  <span class="ad-input-prefix">Rp</span>
                  <input id="ad-f-fx" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                    placeholder="16.000" value="${ctx.escapeHtml(fxVal)}" required autocomplete="off" />
                </div>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Tujuan Dana Dividen</label>
              <div class="ad-dest-switch" id="ad-us-div-dest-switch">
                <button type="button" class="ad-dest-btn ${usDivDest === 'rdn' ? 'active' : ''}" data-dest="rdn">Saldo Tersedia ${ctx.escapeHtml(cfg.name)}</button>
                <button type="button" class="ad-dest-btn ${usDivDest === 'cash' ? 'active' : ''}" data-dest="cash">Masuk ke Sisa Kas</button>
              </div>
            </div>
          `;
          const divDestSwitch = document.getElementById('ad-us-div-dest-switch');
          if (divDestSwitch) {
            divDestSwitch.addEventListener('click', (e) => {
              const b = e.target.closest('[data-dest]');
              if (!b) return;
              usDivDest = b.dataset.dest === 'cash' ? 'cash' : 'rdn';
              divDestSwitch.querySelectorAll('.ad-dest-btn').forEach((btn) => {
                btn.classList.toggle('active', btn.dataset.dest === usDivDest);
              });
              updatePreview();
            });
          }
        } else if (isBonds) {
          const initBondH = getActiveBondHolding(tickerVal);
          const initEstCoupon = (initBondH && initBondH.bondMeta && initBondH.bondMeta.estMonthlyNetCouponIdr > 0)
            ? initBondH.bondMeta.estMonthlyNetCouponIdr
            : 0;
          const couponInitVal = totalVal || (initEstCoupon > 0 ? Math.round(initEstCoupon).toLocaleString('id-ID') : '');
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-total">Nominal Kupon Bersih (Rp)</label>
                <span class="ad-avail-hint tabular" id="ad-bond-coupon-hint">
                  ${initEstCoupon > 0 ? `Est./bln: <strong>${ctx.escapeHtml(ctx.formatRp(initEstCoupon))}</strong>` : 'Potong pajak 10%'}
                </span>
              </div>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="cth: 150.000" value="${ctx.escapeHtml(couponInitVal)}" required autocomplete="off" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Tujuan Dana Kupon</label>
              <div class="ad-dest-switch" id="ad-bond-coupon-dest-switch">
                <button type="button" class="ad-dest-btn ${bondCouponDest === 'rdn' ? 'active' : ''}" data-dest="rdn">Saldo Tersedia Bonds</button>
                <button type="button" class="ad-dest-btn ${bondCouponDest === 'cash' ? 'active' : ''}" data-dest="cash">Masuk ke Sisa Kas</button>
              </div>
            </div>
          `;
          const couponDestSwitch = document.getElementById('ad-bond-coupon-dest-switch');
          if (couponDestSwitch) {
            couponDestSwitch.addEventListener('click', (e) => {
              const b = e.target.closest('[data-dest]');
              if (!b) return;
              bondCouponDest = b.dataset.dest === 'cash' ? 'cash' : 'rdn';
              couponDestSwitch.querySelectorAll('.ad-dest-btn').forEach((btn) => {
                btn.classList.toggle('active', btn.dataset.dest === bondCouponDest);
              });
              updatePreview();
            });
          }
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
              ${isSahamId ? '<span class="ad-field-hint">Otomatis masuk ke Saldo Tersedia (RDN Saham ID)</span>' : ''}
            </div>
          `;
        }
      }
      // Group 1: Saham ID (Lot-based Buy & Sell with IDX Autocomplete & RDN balance)
      else if (isSahamId) {
        if (action === 'buy') {
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-qty">Jumlah Lot (1 lot = 100 lbr)</label>
                <span class="ad-avail-hint tabular">Tersedia: <strong>${ctx.escapeHtml(ctx.formatRp(maxSahamBuyIdr))}</strong></span>
              </div>
              <div class="ad-input-with-max">
                <input id="ad-f-qty" class="form-input tabular" style="flex:1" type="text" inputmode="numeric"
                  placeholder="cth: 10" value="${ctx.escapeHtml(qtyVal)}" required autocomplete="off" />
                <button type="button" class="ad-max-btn" id="ad-saham-max-buy" ${maxSahamBuyIdr <= 0 ? 'disabled' : ''}>Max</button>
              </div>
            </div>
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-price">Harga Beli per Lembar (Rp)</label>
                <button type="button" class="ad-use-live-btn tabular" id="ad-saham-use-live" hidden></button>
              </div>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-price" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="cth: 9.500" value="${ctx.escapeHtml(priceVal)}" required autocomplete="off" />
              </div>
            </div>
          `;
        } else {
          // Saham ID Sell
          const initSellLots = getMaxSahamSellLots(tickerVal);
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-qty">Jumlah Lot Jual (1 lot = 100 lbr)</label>
                <span class="ad-avail-hint tabular" id="ad-saham-sell-hint">
                  ${tickerVal ? `Aktif ${ctx.escapeHtml(tickerVal.toUpperCase())}: <strong>${ctx.escapeHtml(formatNumberId(initSellLots, 0))} Lot</strong>` : 'Pilih kode emiten'}
                </span>
              </div>
              <div class="ad-input-with-max">
                <input id="ad-f-qty" class="form-input tabular" style="flex:1" type="text" inputmode="numeric"
                  placeholder="cth: 5" value="${ctx.escapeHtml(qtyVal)}" required autocomplete="off" />
                <button type="button" class="ad-max-btn" id="ad-saham-max-sell" ${initSellLots <= 0 ? 'disabled' : ''}>Max</button>
              </div>
            </div>
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-price">Harga Jual per Lembar (Rp)</label>
                <button type="button" class="ad-use-live-btn tabular" id="ad-saham-use-live" hidden></button>
              </div>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-price" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="cth: 10.200" value="${ctx.escapeHtml(priceVal)}" required autocomplete="off" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Tujuan Dana Hasil Jual</label>
              <div class="ad-dest-switch" id="ad-saham-dest-switch">
                <button type="button" class="ad-dest-btn ${sahamSellDest === 'rdn' ? 'active' : ''}" data-dest="rdn">Saldo Tersedia Saham ID</button>
                <button type="button" class="ad-dest-btn ${sahamSellDest === 'cash' ? 'active' : ''}" data-dest="cash">Masuk ke Sisa Kas</button>
              </div>
            </div>
          `;
        }

        // Bind Saham ID helper buttons
        const maxBuyBtn = document.getElementById('ad-saham-max-buy');
        const maxSellBtn = document.getElementById('ad-saham-max-sell');
        const useLiveBtn = document.getElementById('ad-saham-use-live');
        const destSwitch = document.getElementById('ad-saham-dest-switch');
        const qtyEl = document.getElementById('ad-f-qty');
        const priceEl = document.getElementById('ad-f-price');

        if (maxBuyBtn && qtyEl) {
          maxBuyBtn.addEventListener('click', () => {
            const pNow = Math.round(parseIdrInput(priceEl ? priceEl.value : '') || 0);
            if (pNow <= 0) {
              ctx.showToast('Masukkan Harga Beli per Lembar terlebih dahulu');
              if (priceEl) priceEl.focus();
              return;
            }
            const feeNow = Math.max(0, parseIdrInput(feeInput ? feeInput.value : '') || 0);
            const availAfterFee = Math.max(0, maxSahamBuyIdr - feeNow);
            const maxLots = Math.floor(availAfterFee / (pNow * 100));
            if (maxLots < 1) {
              ctx.showToast(`Saldo Tersedia belum cukup untuk 1 lot (${ctx.formatRp(pNow * 100)})`);
              return;
            }
            qtyEl.value = String(maxLots);
            updatePreview();
          });
        }
        if (maxSellBtn && qtyEl) {
          maxSellBtn.addEventListener('click', () => {
            const tEl = document.getElementById('ad-f-ticker');
            const maxLots = getMaxSahamSellLots(tEl ? tEl.value : '');
            qtyEl.value = maxLots > 0 ? String(maxLots) : '';
            updatePreview();
          });
        }
        if (useLiveBtn && priceEl) {
          useLiveBtn.addEventListener('click', () => {
            const p = Number(useLiveBtn.dataset.livePrice) || 0;
            if (p > 0) {
              priceEl.value = Math.round(p).toLocaleString('id-ID');
              updatePreview();
            }
          });
        }
        if (destSwitch) {
          destSwitch.addEventListener('click', (e) => {
            const b = e.target.closest('[data-dest]');
            if (!b) return;
            sahamSellDest = b.dataset.dest === 'cash' ? 'cash' : 'rdn';
            destSwitch.querySelectorAll('.ad-dest-btn').forEach((btn) => {
              btn.classList.toggle('active', btn.dataset.dest === sahamSellDest);
            });
            updatePreview();
          });
        }
      }
      // Group 2: US Stock & US ETF (Nominal Rp + Max + Fractional Shares + Live USD Price & FX)
      else if (isUsEquity) {
        usSellUseMaxQty = false;
        if (action === 'buy') {
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-total">Nominal Beli (Rp)</label>
                <span class="ad-avail-hint tabular">Tersedia: <strong>${ctx.escapeHtml(ctx.formatRp(maxUsBuyIdr))}</strong></span>
              </div>
              <div class="ad-input-with-max">
                <div class="ad-input-wrap" style="flex:1">
                  <span class="ad-input-prefix">Rp</span>
                  <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                    placeholder="cth: 1.500.000" value="${ctx.escapeHtml(totalVal)}" required autocomplete="off" />
                </div>
                <button type="button" class="ad-max-btn" id="ad-us-max-buy" ${maxUsBuyIdr <= 0 ? 'disabled' : ''}>Max</button>
              </div>
            </div>
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-price">Harga Beli per Share ($)</label>
                <button type="button" class="ad-use-live-btn tabular" id="ad-us-use-live" hidden></button>
              </div>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">$</span>
                <input id="ad-f-price" class="form-input ad-has-prefix tabular" type="text" inputmode="decimal"
                  placeholder="cth: 540.25" value="${ctx.escapeHtml(priceVal)}" required autocomplete="off" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="ad-f-fx">Kurs Beli (Rp / USD)</label>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-fx" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="16.000" value="${ctx.escapeHtml(fxVal)}" required autocomplete="off" />
              </div>
            </div>
          `;
        } else {
          // US Equity Sell (Nominal Jual Rp + Max + Price $ + Kurs Rp/USD + Destination)
          const initSellShares = getMaxUsSellShares(tickerVal);
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-total">Nominal Jual (Rp)</label>
                <span class="ad-avail-hint tabular" id="ad-us-sell-hint">
                  ${tickerVal ? `Aktif ${ctx.escapeHtml(tickerVal.toUpperCase())}: <strong>${ctx.escapeHtml(formatNumberId(initSellShares, 6))} Shares</strong>` : 'Pilih ticker'}
                </span>
              </div>
              <div class="ad-input-with-max">
                <div class="ad-input-wrap" style="flex:1">
                  <span class="ad-input-prefix">Rp</span>
                  <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                    placeholder="cth: 2.000.000" value="${ctx.escapeHtml(totalVal)}" required autocomplete="off" />
                </div>
                <button type="button" class="ad-max-btn" id="ad-us-max-sell" ${initSellShares <= 1e-10 ? 'disabled' : ''}>Max</button>
              </div>
              <span class="ad-field-hint tabular" id="ad-us-sell-est" hidden></span>
            </div>
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-price">Harga Jual per Share ($)</label>
                <button type="button" class="ad-use-live-btn tabular" id="ad-us-use-live" hidden></button>
              </div>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">$</span>
                <input id="ad-f-price" class="form-input ad-has-prefix tabular" type="text" inputmode="decimal"
                  placeholder="cth: 580.00" value="${ctx.escapeHtml(priceVal)}" required autocomplete="off" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="ad-f-fx">Kurs Jual (Rp / USD)</label>
              <div class="ad-input-wrap">
                <span class="ad-input-prefix">Rp</span>
                <input id="ad-f-fx" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                  placeholder="16.000" value="${ctx.escapeHtml(fxVal)}" required autocomplete="off" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Tujuan Dana Hasil Jual</label>
              <div class="ad-dest-switch" id="ad-us-dest-switch">
                <button type="button" class="ad-dest-btn ${usSellDest === 'rdn' ? 'active' : ''}" data-dest="rdn">Saldo Tersedia ${ctx.escapeHtml(cfg.name)}</button>
                <button type="button" class="ad-dest-btn ${usSellDest === 'cash' ? 'active' : ''}" data-dest="cash">Masuk ke Sisa Kas</button>
              </div>
            </div>
          `;
        }

        // Bind US Equity helper buttons
        const maxBuyBtn = document.getElementById('ad-us-max-buy');
        const maxSellBtn = document.getElementById('ad-us-max-sell');
        const useLiveBtn = document.getElementById('ad-us-use-live');
        const destSwitch = document.getElementById('ad-us-dest-switch');
        const totalEl = document.getElementById('ad-f-total');
        const priceEl = document.getElementById('ad-f-price');
        const fxEl = document.getElementById('ad-f-fx');

        const syncMaxSellTotal = () => {
          if (!usSellUseMaxQty || !totalEl) return;
          const tEl = document.getElementById('ad-f-ticker');
          const maxShares = getMaxUsSellShares(tEl ? tEl.value : '');
          const pNow = parseFlexNumber(priceEl ? priceEl.value : '') || 0;
          const fxNow = parseIdrInput(fxEl ? fxEl.value : '') || liveFx;
          if (maxShares > 1e-10 && pNow > 0 && fxNow > 0) {
            totalEl.value = Math.round(maxShares * pNow * fxNow).toLocaleString('id-ID');
          }
        };

        if (maxBuyBtn && totalEl) {
          maxBuyBtn.addEventListener('click', () => {
            const feeNow = Math.max(0, parseIdrInput(feeInput ? feeInput.value : '') || 0);
            const maxNominal = Math.max(0, maxUsBuyIdr - feeNow);
            totalEl.value = maxNominal > 0 ? Math.round(maxNominal).toLocaleString('id-ID') : '';
            updatePreview();
          });
        }
        if (maxSellBtn && totalEl) {
          maxSellBtn.addEventListener('click', () => {
            const tEl = document.getElementById('ad-f-ticker');
            const code = String(tEl ? tEl.value : '').trim().toUpperCase();
            const maxShares = getMaxUsSellShares(code);
            if (maxShares <= 1e-10) {
              ctx.showToast(`Belum ada posisi aktif ${code || cfg.name} untuk dijual`);
              return;
            }
            const holding = currentData.holdings.find((item) => item.ticker.toUpperCase() === code);
            const liveP = Number(useLiveBtn && useLiveBtn.dataset.livePrice) || (store.getUsLivePrice ? store.getUsLivePrice(code) : 0) || 0;
            const sellPrice = parseFlexNumber(priceEl ? priceEl.value : '') || liveP || (holding ? holding.currentPrice : 0);
            if (sellPrice > 0 && priceEl && !parseFlexNumber(priceEl.value)) {
              priceEl.value = String(Number(sellPrice.toFixed(2)));
            }
            const fxNow = parseIdrInput(fxEl ? fxEl.value : '') || liveFx;
            const fullIdr = Math.round(maxShares * sellPrice * fxNow);
            totalEl.value = fullIdr > 0 ? fullIdr.toLocaleString('id-ID') : '';
            usSellUseMaxQty = true;
            updatePreview();
          });
        }
        if (useLiveBtn && priceEl) {
          useLiveBtn.addEventListener('click', () => {
            const p = Number(useLiveBtn.dataset.livePrice) || 0;
            if (p > 0) {
              priceEl.value = String(Number(p.toFixed(2)));
              syncMaxSellTotal();
              updatePreview();
            }
          });
        }
        if (destSwitch) {
          destSwitch.addEventListener('click', (e) => {
            const b = e.target.closest('[data-dest]');
            if (!b) return;
            usSellDest = b.dataset.dest === 'cash' ? 'cash' : 'rdn';
            destSwitch.querySelectorAll('.ad-dest-btn').forEach((btn) => {
              btn.classList.toggle('active', btn.dataset.dest === usSellDest);
            });
            updatePreview();
          });
        }
        if (totalEl) {
          totalEl.addEventListener('input', () => {
            usSellUseMaxQty = false;
          });
        }
        if (priceEl) {
          priceEl.addEventListener('input', () => {
            syncMaxSellTotal();
          });
        }
        if (fxEl) {
          fxEl.addEventListener('input', () => {
            syncMaxSellTotal();
            const tEl = document.getElementById('ad-f-ticker');
            if (tEl && tEl.value.trim()) updateUsTickerContext(tEl.value.trim(), false);
          });
        }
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
      // Group 4B-1: RDPU (Nominal Rp + Max / Jual Semua + Estimasi CAGR + Tujuan Dana)
      else if (isRdpu) {
        if (action === 'buy') {
          rdpuSellAll = false;
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-total">Nominal Beli (Rp)</label>
                <span class="ad-avail-hint tabular">Tersedia: <strong>${ctx.escapeHtml(ctx.formatRp(maxRdpuBuyIdr))}</strong></span>
              </div>
              <div class="ad-input-with-max">
                <div class="ad-input-wrap" style="flex:1">
                  <span class="ad-input-prefix">Rp</span>
                  <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                    placeholder="cth: 1.000.000" value="${ctx.escapeHtml(totalVal)}" required autocomplete="off" />
                </div>
                <button type="button" class="ad-max-btn" id="ad-rdpu-max-buy" ${maxRdpuBuyIdr <= 0 ? 'disabled' : ''}>Max</button>
              </div>
            </div>
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-cagr">Estimasi CAGR (% / tahun)</label>
                <span class="ad-avail-hint">Default 4,7%/thn</span>
              </div>
              <input id="ad-f-cagr" class="form-input tabular" type="text" inputmode="decimal"
                placeholder="4.7" value="${ctx.escapeHtml(cagrVal || '4.7')}" required autocomplete="off" />
            </div>
          `;
        } else {
          // RDPU Sell
          const initHolding = getActiveRdpuHolding(tickerVal);
          const initEstVal = initHolding ? initHolding.marketValueIdr : 0;
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-total">Nominal Jual (Rp)</label>
                <span class="ad-avail-hint tabular" id="ad-rdpu-sell-hint">
                  ${initHolding ? `Nilai aktif: <strong>${ctx.escapeHtml(ctx.formatRp(initEstVal))}</strong>` : 'Pilih produk RDPU'}
                </span>
              </div>
              <div class="ad-input-with-max">
                <div class="ad-input-wrap" style="flex:1">
                  <span class="ad-input-prefix">Rp</span>
                  <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                    placeholder="cth: 2.000.000" value="${ctx.escapeHtml(totalVal)}" required autocomplete="off" />
                </div>
                <button type="button" class="ad-max-btn" id="ad-rdpu-sell-all" ${initEstVal <= 0 ? 'disabled' : ''}>Jual Semua</button>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Tujuan Dana Hasil Jual</label>
              <div class="ad-dest-switch" id="ad-rdpu-dest-switch">
                <button type="button" class="ad-dest-btn ${rdpuSellDest === 'rdn' ? 'active' : ''}" data-dest="rdn">Saldo Tersedia RDPU</button>
                <button type="button" class="ad-dest-btn ${rdpuSellDest === 'cash' ? 'active' : ''}" data-dest="cash">Masuk ke Sisa Kas</button>
              </div>
            </div>
          `;
        }

        const maxBuyBtn = document.getElementById('ad-rdpu-max-buy');
        const sellAllBtn = document.getElementById('ad-rdpu-sell-all');
        const destSwitch = document.getElementById('ad-rdpu-dest-switch');
        const totalEl = document.getElementById('ad-f-total');
        const cagrEl = document.getElementById('ad-f-cagr');

        if (maxBuyBtn && totalEl) {
          maxBuyBtn.addEventListener('click', () => {
            const feeNow = Math.max(0, parseIdrInput(feeInput ? feeInput.value : '') || 0);
            const maxNominal = Math.max(0, maxRdpuBuyIdr - feeNow);
            totalEl.value = maxNominal > 0 ? Math.round(maxNominal).toLocaleString('id-ID') : '';
            updatePreview();
          });
        }
        if (sellAllBtn && totalEl) {
          sellAllBtn.addEventListener('click', () => {
            const tEl = document.getElementById('ad-f-ticker');
            const h = getActiveRdpuHolding(tEl ? tEl.value : '');
            if (!h || h.marketValueIdr <= 0) {
              ctx.showToast('Belum ada posisi aktif produk RDPU ini');
              return;
            }
            totalEl.value = Math.round(h.marketValueIdr).toLocaleString('id-ID');
            rdpuSellAll = true;
            updatePreview();
          });
        }
        if (destSwitch) {
          destSwitch.addEventListener('click', (e) => {
            const b = e.target.closest('[data-dest]');
            if (!b) return;
            rdpuSellDest = b.dataset.dest === 'cash' ? 'cash' : 'rdn';
            destSwitch.querySelectorAll('.ad-dest-btn').forEach((btn) => {
              btn.classList.toggle('active', btn.dataset.dest === rdpuSellDest);
            });
            updatePreview();
          });
        }
        if (totalEl) {
          totalEl.addEventListener('input', () => {
            rdpuSellAll = false;
          });
        }
        if (cagrEl) {
          cagrEl.addEventListener('input', () => updatePreview());
        }
      }
      // Group 4B-2: Bonds (Nominal Rp + Max / Jual Semua + Kupon % + Jatuh Tempo + Tujuan Dana)
      else if (isBonds) {
        if (action === 'buy') {
          bondSellAll = false;
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-total">Nominal Beli (Rp)</label>
                <span class="ad-avail-hint tabular">Tersedia: <strong>${ctx.escapeHtml(ctx.formatRp(maxBondBuyIdr))}</strong></span>
              </div>
              <div class="ad-input-with-max">
                <div class="ad-input-wrap" style="flex:1">
                  <span class="ad-input-prefix">Rp</span>
                  <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                    placeholder="cth: 10.000.000" value="${ctx.escapeHtml(totalVal)}" required autocomplete="off" />
                </div>
                <button type="button" class="ad-max-btn" id="ad-bond-max-buy" ${maxBondBuyIdr <= 0 ? 'disabled' : ''}>Max</button>
              </div>
            </div>
            <div class="ad-row-2">
              <div class="form-group">
                <label class="form-label" for="ad-f-bond-coupon">Kupon % p.a. (opsional)</label>
                <input id="ad-f-bond-coupon" class="form-input tabular" type="text" inputmode="decimal"
                  placeholder="cth: 6.30" value="${ctx.escapeHtml(bondCouponVal)}" autocomplete="off" />
              </div>
              <div class="form-group">
                <label class="form-label" for="ad-f-bond-mat">Jatuh Tempo (opsional)</label>
                <input id="ad-f-bond-mat" class="form-input" type="date"
                  value="${ctx.escapeHtml(bondMatVal)}" />
              </div>
            </div>
          `;
        } else {
          // Bonds Sell
          const initBondH = getActiveBondHolding(tickerVal);
          const initMv = initBondH ? initBondH.marketValueIdr : 0;
          fieldsEl.innerHTML = `
            ${tickerFieldHtml}
            <div class="form-group">
              <div class="ad-label-row">
                <label class="form-label" for="ad-f-total">Nominal Jual (Rp)</label>
                <span class="ad-avail-hint tabular" id="ad-bond-sell-hint">
                  ${initBondH ? `Nilai pasar: <strong>${ctx.escapeHtml(ctx.formatRp(initMv))}</strong>` : 'Pilih seri obligasi'}
                </span>
              </div>
              <div class="ad-input-with-max">
                <div class="ad-input-wrap" style="flex:1">
                  <span class="ad-input-prefix">Rp</span>
                  <input id="ad-f-total" class="form-input ad-has-prefix tabular" type="text" inputmode="numeric"
                    placeholder="cth: 10.000.000" value="${ctx.escapeHtml(totalVal)}" required autocomplete="off" />
                </div>
                <button type="button" class="ad-max-btn" id="ad-bond-sell-all" ${initMv <= 0 ? 'disabled' : ''}>Jual Semua</button>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Tujuan Dana Hasil Jual</label>
              <div class="ad-dest-switch" id="ad-bond-dest-switch">
                <button type="button" class="ad-dest-btn ${bondSellDest === 'rdn' ? 'active' : ''}" data-dest="rdn">Saldo Tersedia Bonds</button>
                <button type="button" class="ad-dest-btn ${bondSellDest === 'cash' ? 'active' : ''}" data-dest="cash">Masuk ke Sisa Kas</button>
              </div>
            </div>
          `;
        }

        const maxBuyBtn = document.getElementById('ad-bond-max-buy');
        const sellAllBtn = document.getElementById('ad-bond-sell-all');
        const destSwitch = document.getElementById('ad-bond-dest-switch');
        const totalEl = document.getElementById('ad-f-total');
        const couponEl = document.getElementById('ad-f-bond-coupon');

        if (maxBuyBtn && totalEl) {
          maxBuyBtn.addEventListener('click', () => {
            const feeNow = Math.max(0, parseIdrInput(feeInput ? feeInput.value : '') || 0);
            const maxNominal = Math.max(0, maxBondBuyIdr - feeNow);
            totalEl.value = maxNominal > 0 ? Math.round(maxNominal).toLocaleString('id-ID') : '';
            updatePreview();
          });
        }
        if (sellAllBtn && totalEl) {
          sellAllBtn.addEventListener('click', () => {
            const tEl = document.getElementById('ad-f-ticker');
            const h = getActiveBondHolding(tEl ? tEl.value : '');
            if (!h || h.marketValueIdr <= 0) {
              ctx.showToast('Belum ada posisi aktif seri obligasi ini');
              return;
            }
            totalEl.value = Math.round(h.marketValueIdr).toLocaleString('id-ID');
            bondSellAll = true;
            updatePreview();
          });
        }
        if (destSwitch) {
          destSwitch.addEventListener('click', (e) => {
            const b = e.target.closest('[data-dest]');
            if (!b) return;
            bondSellDest = b.dataset.dest === 'cash' ? 'cash' : 'rdn';
            destSwitch.querySelectorAll('.ad-dest-btn').forEach((btn) => {
              btn.classList.toggle('active', btn.dataset.dest === bondSellDest);
            });
            updatePreview();
          });
        }
        if (totalEl) {
          totalEl.addEventListener('input', () => {
            bondSellAll = false;
          });
        }
        if (couponEl) {
          couponEl.addEventListener('input', () => updatePreview());
        }
      }
      // Group 4B-3: Dana Darurat & custom funds (Buy / Sell)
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
      if (qtyEl) {
        qtyEl.addEventListener('input', () => {
          if (isSahamId) {
            const digits = qtyEl.value.replace(/[^\d]/g, '');
            if (qtyEl.value !== digits) qtyEl.value = digits;
          }
          updatePreview();
        });
      }

      if (isSahamId) {
        bindIdxAutocomplete();
      } else if (isUsEquity) {
        bindUsAutocomplete();
      } else if (isRdpu) {
        const tEl = document.getElementById('ad-f-ticker');
        const acEl = document.getElementById('ad-ticker-ac');
        const updateRdpuSellContext = (prodName) => {
          rdpuSellAll = false;
          const h = getActiveRdpuHolding(prodName);
          const hintEl = document.getElementById('ad-rdpu-sell-hint');
          const btnEl = document.getElementById('ad-rdpu-sell-all');
          if (hintEl) {
            hintEl.innerHTML = h
              ? `Nilai aktif: <strong>${ctx.escapeHtml(ctx.formatRp(h.marketValueIdr))}</strong>`
              : (prodName ? 'Belum ada posisi aktif' : 'Pilih produk RDPU');
          }
          if (btnEl) btnEl.disabled = !h || h.marketValueIdr <= 0;
          updatePreview();
        };
        if (tEl && acEl) {
          bindRdpuProductAutocomplete(tEl, acEl, currentData.holdings, currentAction === 'sell', (prod) => {
            updateRdpuSellContext(prod);
          });
        }
      } else if (isBonds) {
        const tEl = document.getElementById('ad-f-ticker');
        const acEl = document.getElementById('ad-ticker-ac');
        const updateBondContext = (seriesCode, fromDropdown) => {
          bondSellAll = false;
          const h = getActiveBondHolding(seriesCode);
          if (currentAction === 'sell') {
            const hintEl = document.getElementById('ad-bond-sell-hint');
            const btnEl = document.getElementById('ad-bond-sell-all');
            if (hintEl) {
              hintEl.innerHTML = h
                ? `Nilai pasar: <strong>${ctx.escapeHtml(ctx.formatRp(h.marketValueIdr))}</strong>`
                : (seriesCode ? 'Belum ada posisi aktif' : 'Pilih seri obligasi');
            }
            if (btnEl) btnEl.disabled = !h || h.marketValueIdr <= 0;
          } else if (currentAction === 'dividend') {
            const cHint = document.getElementById('ad-bond-coupon-hint');
            const totalEl = document.getElementById('ad-f-total');
            const estNet = (h && h.bondMeta && h.bondMeta.estMonthlyNetCouponIdr > 0)
              ? h.bondMeta.estMonthlyNetCouponIdr
              : 0;
            if (cHint) {
              cHint.innerHTML = estNet > 0
                ? `Est./bln: <strong>${ctx.escapeHtml(ctx.formatRp(estNet))}</strong>`
                : 'Potong pajak 10%';
            }
            if (fromDropdown && totalEl && estNet > 0) {
              totalEl.value = Math.round(estNet).toLocaleString('id-ID');
            }
          }
          updatePreview();
        };
        if (tEl && acEl) {
          bindBondSeriesAutocomplete(
            tEl,
            acEl,
            currentData.holdings,
            currentAction === 'sell' || currentAction === 'dividend',
            (code, fromDropdown) => updateBondContext(code, fromDropdown)
          );
        }
      }

      updatePreview();
    }

    function readCurrentFormValues() {
      const tickerEl = document.getElementById('ad-f-ticker');
      const qtyEl = document.getElementById('ad-f-qty');
      const priceEl = document.getElementById('ad-f-price');
      const fxEl = document.getElementById('ad-f-fx');
      const totalEl = document.getElementById('ad-f-total');
      const cagrEl = document.getElementById('ad-f-cagr');
      const bondCouponEl = document.getElementById('ad-f-bond-coupon');
      const bondMatEl = document.getElementById('ad-f-bond-mat');
      return {
        ticker: tickerEl ? tickerEl.value.trim() : '',
        qty: qtyEl ? qtyEl.value.trim() : '',
        price: priceEl ? priceEl.value.trim() : '',
        fx: fxEl ? fxEl.value.trim() : '',
        total: totalEl ? totalEl.value.trim() : '',
        cagr: cagrEl ? cagrEl.value.trim() : '',
        bondCoupon: bondCouponEl ? bondCouponEl.value.trim() : '',
        bondMaturity: bondMatEl ? bondMatEl.value.trim() : ''
      };
    }

    function computeFormPayload() {
      const v = readCurrentFormValues();
      const feeIdr = Math.max(0, parseIdrInput(feeInput ? feeInput.value : '') || 0);
      const txDate = (document.getElementById('ad-tx-date') || {}).value || store.getTodayIso();
      const rawNote = ((document.getElementById('ad-tx-note') || {}).value || '').trim();
      const sellDest = isBtc ? btcSellDest : (isSahamId ? sahamSellDest : (isUsEquity ? usSellDest : (isRdpu ? rdpuSellDest : (isBonds ? bondSellDest : 'rdn'))));
      const attachDest = ((isBtc || isSahamId || isUsEquity || isRdpu || isBonds) && currentAction === 'sell')
        ? sellDest
        : ((isUsEquity && currentAction === 'dividend') ? usDivDest : ((isBonds && currentAction === 'dividend') ? bondCouponDest : null));

      const parsedCagr = isRdpu ? parseFlexNumber(v.cagr) : NaN;
      const rdpuCagr = isFinite(parsedCagr) && parsedCagr >= 0 && parsedCagr <= 50
        ? Math.round(parsedCagr * 100) / 100
        : (store.RDPU_DEFAULT_CAGR || 4.7);

      const parsedBondCoupon = isBonds ? parseFlexNumber(v.bondCoupon) : NaN;
      const bondCouponPct = isFinite(parsedBondCoupon) && parsedBondCoupon > 0 && parsedBondCoupon <= 50
        ? Math.round(parsedBondCoupon * 100) / 100
        : null;

      let note = rawNote;
      if (isRdpu && store.buildRdpuNote) {
        note = store.buildRdpuNote(rawNote, {
          destination: currentAction === 'sell' ? rdpuSellDest : 'rdn',
          sellAll: currentAction === 'sell' && rdpuSellAll,
          cagr: currentAction === 'buy' ? rdpuCagr : undefined
        });
      } else if (isBonds && store.buildBondNote) {
        note = store.buildBondNote(rawNote, {
          destination: currentAction === 'sell' ? bondSellDest : (currentAction === 'dividend' ? bondCouponDest : 'rdn'),
          sellAll: currentAction === 'sell' && bondSellAll,
          couponPct: currentAction === 'buy' ? bondCouponPct : undefined,
          maturity: currentAction === 'buy' ? v.bondMaturity : ''
        });
      } else if (attachDest && store.attachSellDestinationTag) {
        note = store.attachSellDestinationTag(rawNote, attachDest);
      }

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
        if (isUsEquity) {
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
      } else if (isSahamId) {
        pricePerUnit = Math.round(parseIdrInput(v.price) || 0);
        quantity = Math.max(0, Math.floor(parseFlexNumber(v.qty) || 0));
        totalIdr = Math.round(quantity * 100 * pricePerUnit);
      } else if (isUsEquity) {
        totalIdr = Math.round(parseIdrInput(v.total) || 0);
        pricePerUnit = parseFlexNumber(v.price) || 0;
        fxRateIdr = parseIdrInput(v.fx) || liveFx;
        totalUsd = fxRateIdr > 0 ? (totalIdr / fxRateIdr) : 0;
        const maxShares = currentAction === 'sell' ? getMaxUsSellShares(v.ticker) : 0;
        if (currentAction === 'sell' && usSellUseMaxQty && maxShares > 1e-10) {
          quantity = maxShares;
        } else {
          quantity = (pricePerUnit > 0 && fxRateIdr > 0)
            ? Math.round(((totalIdr / fxRateIdr) / pricePerUnit) * 1e8) / 1e8
            : 0;
        }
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
        ticker: isBtc ? 'BTC' : ((isSahamId || isUsEquity || isBonds) ? v.ticker.toUpperCase() : v.ticker),
        quantity,
        price_per_unit: pricePerUnit,
        fx_rate_idr: fxRateIdr,
        total_idr: totalIdr,
        totalUsd,
        rdpuCagr: isRdpu ? rdpuCagr : null,
        bondCouponPct: isBonds ? bondCouponPct : null,
        fee_idr: currentAction === 'dividend' ? 0 : Math.round(feeIdr),
        currency: cfg.currency,
        tx_date: txDate,
        note
      };
    }

    function updatePreview() {
      if (!previewEl) return;
      const p = computeFormPayload();
      if (isBonds) {
        if (p.action_type === 'buy') {
          const actualCost = p.total_idr + p.fee_idr;
          const estNetMonthly = (p.bondCouponPct && store.computeMonthlyNetCoupon)
            ? store.computeMonthlyNetCoupon(p.total_idr, p.bondCouponPct)
            : 0;
          if (estNetMonthly > 0) {
            previewEl.innerHTML = `
              <span class="ad-calc-label">Est. Kupon Bersih / Bulan</span>
              <div class="ad-calc-values">
                <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(estNetMonthly))}</strong>
                <span class="ad-calc-usd">Net pajak 10% · Total Modal: ${ctx.escapeHtml(ctx.formatRp(actualCost))}</span>
              </div>
            `;
          } else {
            previewEl.innerHTML = `
              <span class="ad-calc-label">Estimasi Total Modal</span>
              <div class="ad-calc-values">
                <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(actualCost))}</strong>
                <span class="ad-calc-usd">Isi Kupon % untuk lihat estimasi kupon/bln</span>
              </div>
            `;
          }
          return;
        }
        if (p.action_type === 'sell') {
          const netIdr = Math.max(0, p.total_idr - p.fee_idr);
          const destText = bondSellDest === 'cash' ? 'ke Sisa Kas' : 'ke Saldo Bonds';
          previewEl.innerHTML = `
            <span class="ad-calc-label">Estimasi Dana Diterima</span>
            <div class="ad-calc-values">
              <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(netIdr))}</strong>
              <span class="ad-calc-usd">${bondSellAll ? 'Jual Semua · ' : ''}${ctx.escapeHtml(destText)}</span>
            </div>
          `;
          return;
        }
        const cDestText = bondCouponDest === 'cash' ? 'Masuk ke Sisa Kas' : 'Masuk ke Saldo Tersedia Bonds';
        previewEl.innerHTML = `
          <span class="ad-calc-label">Total Kupon Bersih</span>
          <div class="ad-calc-values">
            <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(p.total_idr))}</strong>
            <span class="ad-calc-usd">${ctx.escapeHtml(cDestText)}</span>
          </div>
        `;
        return;
      }
      if (isRdpu) {
        if (p.action_type === 'buy') {
          const actualCost = p.total_idr + p.fee_idr;
          const cagrPct = p.rdpuCagr != null ? p.rdpuCagr : 4.7;
          const proj1Yr = Math.round(actualCost * (1 + cagrPct / 100));
          previewEl.innerHTML = `
            <span class="ad-calc-label">Estimasi 1 Tahun (${ctx.escapeHtml(formatNumberId(cagrPct, 2))}%)</span>
            <div class="ad-calc-values">
              <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(proj1Yr))}</strong>
              <span class="ad-calc-usd">Total Modal: ${ctx.escapeHtml(ctx.formatRp(actualCost))}</span>
            </div>
          `;
          return;
        }
        const netIdr = Math.max(0, p.total_idr - p.fee_idr);
        const destText = rdpuSellDest === 'cash' ? 'ke Sisa Kas' : 'ke Saldo RDPU';
        previewEl.innerHTML = `
          <span class="ad-calc-label">Estimasi Dana Diterima</span>
          <div class="ad-calc-values">
            <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(netIdr))}</strong>
            <span class="ad-calc-usd">${rdpuSellAll ? 'Jual Semua · ' : ''}${ctx.escapeHtml(destText)}</span>
          </div>
        `;
        return;
      }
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

      if (isSahamId) {
        if (p.action_type === 'buy') {
          const shares = Math.round(p.quantity * 100);
          const actualCost = p.total_idr + p.fee_idr;
          previewEl.innerHTML = `
            <span class="ad-calc-label">Estimasi Total Modal</span>
            <div class="ad-calc-values">
              <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(actualCost))}</strong>
              <span class="ad-calc-usd">${ctx.escapeHtml(formatNumberId(p.quantity, 0))} Lot (${ctx.escapeHtml(shares.toLocaleString('id-ID'))} lbr)</span>
            </div>
          `;
          return;
        }
        if (p.action_type === 'sell') {
          const netIdr = Math.max(0, p.total_idr - p.fee_idr);
          const destText = sahamSellDest === 'cash' ? 'ke Sisa Kas' : 'ke Saldo Saham ID';
          previewEl.innerHTML = `
            <span class="ad-calc-label">Estimasi Dana Diterima</span>
            <div class="ad-calc-values">
              <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(netIdr))}</strong>
              <span class="ad-calc-usd">${ctx.escapeHtml(formatNumberId(p.quantity, 0))} Lot · ${ctx.escapeHtml(destText)}</span>
            </div>
          `;
          return;
        }
        // Saham ID Dividend
        previewEl.innerHTML = `
          <span class="ad-calc-label">Total Dividen</span>
          <div class="ad-calc-values">
            <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(p.total_idr))}</strong>
            <span class="ad-calc-usd">Masuk ke Saldo Tersedia Saham ID</span>
          </div>
        `;
        return;
      }

      if (isUsEquity) {
        if (p.action_type === 'buy') {
          const actualCost = p.total_idr + p.fee_idr;
          const usdPart = p.totalUsd > 0 ? `${formatUsdVal(p.totalUsd, 2)} · ` : '';
          previewEl.innerHTML = `
            <span class="ad-calc-label">Unit Shares Didapat</span>
            <div class="ad-calc-values">
              <strong class="ad-calc-idr">${ctx.escapeHtml(formatNumberId(p.quantity, 6))} Shares</strong>
              <span class="ad-calc-usd">${ctx.escapeHtml(usdPart)}Total Modal: ${ctx.escapeHtml(ctx.formatRp(actualCost))}</span>
            </div>
          `;
          return;
        }
        if (p.action_type === 'sell') {
          const netIdr = Math.max(0, p.total_idr - p.fee_idr);
          const destText = usSellDest === 'cash' ? 'ke Sisa Kas' : `ke Saldo ${cfg.name}`;
          previewEl.innerHTML = `
            <span class="ad-calc-label">Unit Shares Dijual</span>
            <div class="ad-calc-values">
              <strong class="ad-calc-idr">${ctx.escapeHtml(formatNumberId(p.quantity, 6))} Shares</strong>
              <span class="ad-calc-usd">Dana Diterima: ${ctx.escapeHtml(ctx.formatRp(netIdr))} (${ctx.escapeHtml(destText)})</span>
            </div>
          `;
          return;
        }
        // US Equity Dividend
        const divDestText = usDivDest === 'cash' ? 'Masuk ke Sisa Kas' : `Masuk ke Saldo Tersedia ${cfg.name}`;
        previewEl.innerHTML = `
          <span class="ad-calc-label">Total Dividen</span>
          <div class="ad-calc-values">
            <strong class="ad-calc-idr">${ctx.escapeHtml(ctx.formatRp(p.total_idr))}</strong>
            <span class="ad-calc-usd">${p.totalUsd > 0 ? `${ctx.escapeHtml(formatUsdVal(p.totalUsd, 2))} · ` : ''}${ctx.escapeHtml(divDestText)}</span>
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
        if (isSahamId) {
          if (p.action_type === 'buy') {
            if (p.quantity < 1) {
              ctx.showToast('Jumlah lot beli minimal 1 lot');
              return;
            }
            if (p.price_per_unit <= 0) {
              ctx.showToast('Masukkan harga beli per lembar (Rp) yang valid');
              return;
            }
            if (maxSahamBuyIdr <= 0) {
              ctx.showToast('Saldo Tersedia Saham ID Rp 0 — tambah alokasi Saham ID di Cashflow/Aset Awal');
              return;
            }
            if ((p.total_idr + p.fee_idr) > maxSahamBuyIdr) {
              ctx.showToast(`Total transaksi (${ctx.formatRp(p.total_idr + p.fee_idr)}) melebihi Saldo Tersedia (${ctx.formatRp(maxSahamBuyIdr)})`);
              return;
            }
          } else if (p.action_type === 'sell') {
            const maxLots = getMaxSahamSellLots(p.ticker);
            if (p.price_per_unit <= 0) {
              ctx.showToast('Masukkan harga jual per lembar (Rp) yang valid');
              return;
            }
            if (maxLots <= 0) {
              ctx.showToast(`Belum ada posisi aktif ${p.ticker} untuk dijual`);
              return;
            }
            if (p.quantity <= 0) {
              ctx.showToast('Jumlah lot jual minimal 1 lot');
              return;
            }
            if (p.quantity > maxLots) {
              ctx.showToast(`Jumlah lot melebihi posisi aktif ${p.ticker} (${formatNumberId(maxLots, 0)} Lot)`);
              return;
            }
          }
        }
        if (isUsEquity) {
          if (p.fx_rate_idr <= 0) {
            ctx.showToast('Masukkan Kurs Rp / USD yang valid');
            return;
          }
          if (p.action_type === 'buy') {
            if (p.price_per_unit <= 0) {
              ctx.showToast('Masukkan Harga Beli per Share ($) yang valid');
              return;
            }
            if (maxUsBuyIdr <= 0) {
              ctx.showToast(`Saldo Tersedia ${cfg.name} Rp 0 — tambah alokasi ${cfg.name} di Cashflow/Aset Awal`);
              return;
            }
            if ((p.total_idr + p.fee_idr) > maxUsBuyIdr) {
              ctx.showToast(`Nominal beli (${ctx.formatRp(p.total_idr + p.fee_idr)}) melebihi Saldo Tersedia (${ctx.formatRp(maxUsBuyIdr)})`);
              return;
            }
          } else if (p.action_type === 'sell') {
            const maxShares = getMaxUsSellShares(p.ticker);
            if (p.price_per_unit <= 0) {
              ctx.showToast('Masukkan Harga Jual per Share ($) yang valid');
              return;
            }
            if (maxShares <= 1e-10) {
              ctx.showToast(`Belum ada posisi aktif ${p.ticker} untuk dijual`);
              return;
            }
            if (p.quantity > maxShares + 1e-6) {
              ctx.showToast(`Unit jual melebihi posisi aktif ${p.ticker} (${formatNumberId(maxShares, 6)} Shares)`);
              return;
            }
            if (p.quantity > maxShares) {
              p.quantity = maxShares;
            }
          } else if (p.action_type === 'dividend') {
            if (p.price_per_unit <= 0) {
              ctx.showToast('Masukkan Nominal Dividen ($) yang valid');
              return;
            }
          }
        }
        if (p.total_idr <= 0) {
          ctx.showToast('Nominal transaksi harus lebih dari 0');
          return;
        }
        if (isRdpu) {
          if (p.action_type === 'buy') {
            if (maxRdpuBuyIdr <= 0) {
              ctx.showToast('Saldo Tersedia RDPU Rp 0 — tambah alokasi RDPU di Cashflow/Aset Awal');
              return;
            }
            if ((p.total_idr + p.fee_idr) > maxRdpuBuyIdr) {
              ctx.showToast(`Nominal beli (${ctx.formatRp(p.total_idr + p.fee_idr)}) melebihi Saldo Tersedia (${ctx.formatRp(maxRdpuBuyIdr)})`);
              return;
            }
          } else if (p.action_type === 'sell') {
            const activeH = getActiveRdpuHolding(p.ticker);
            if (!isEdit && (!activeH || activeH.costIdr <= 0)) {
              ctx.showToast(`Belum ada posisi aktif ${p.ticker} untuk dijual`);
              return;
            }
          }
        }
        if (isBonds) {
          if (p.action_type === 'buy') {
            if (maxBondBuyIdr <= 0) {
              ctx.showToast('Saldo Tersedia Bonds Rp 0 — tambah alokasi Bonds di Cashflow/Aset Awal');
              return;
            }
            if ((p.total_idr + p.fee_idr) > maxBondBuyIdr) {
              ctx.showToast(`Nominal beli (${ctx.formatRp(p.total_idr + p.fee_idr)}) melebihi Saldo Tersedia (${ctx.formatRp(maxBondBuyIdr)})`);
              return;
            }
          } else if (p.action_type === 'sell') {
            const activeH = getActiveBondHolding(p.ticker);
            if (!isEdit && (!activeH || activeH.costIdr <= 0)) {
              ctx.showToast(`Belum ada posisi aktif ${p.ticker} untuk dijual`);
              return;
            }
          }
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

        if (isSahamId && p.ticker && store.fetchIdxStockPrice) {
          store.fetchIdxStockPrice(p.ticker, false).then((liveP) => {
            if (liveP && uiState.assetName === 'Saham ID') render();
          });
        } else if (isUsEquity && p.ticker && store.fetchUsStockPrice) {
          store.fetchUsStockPrice(p.ticker, false).then((liveP) => {
            if (liveP && uiState.assetName === cfg.name) render();
          });
        }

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
      if (uiState.chartTooltipOpen && !e.target.closest('.ad-chart-stage')) {
        uiState.chartTooltipOpen = false;
        uiState.chartSelectedIdx = null;
        updateComparisonChartDOM();
      }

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
      } else if (action === 'refresh-idx-prices') {
        const store = global.AssetJournalStore;
        if (store && store.fetchIdxPricesForAsset) {
          store.fetchIdxPricesForAsset(true).then((res) => {
            if (res && res.total === 0) {
              ctx.showToast('Belum ada saham aktif untuk diperbarui harganya');
            } else if (res && res.updated > 0) {
              ctx.showToast(`Harga pasar ${res.updated}/${res.total} emiten IDX diperbarui`);
            } else {
              ctx.showToast('Gagal memuat harga IDX live — gunakan tombol Edit harga manual');
            }
          });
        }
      } else if (action === 'edit-saham-purchase') {
        const ticker = String(target.dataset.ticker || '').trim().toUpperCase();
        const store = global.AssetJournalStore;
        const txs = store.getTransactionsForAsset('Saham ID')
          .filter((t) => t.action_type === 'buy' && String(t.ticker || '').toUpperCase() === ticker);
        if (txs.length === 1) {
          openTransactionModal(txs[0]);
        } else {
          uiState.subTab = 'journal';
          render();
          ctx.showToast(`Pilih transaksi beli ${ticker || 'Saham ID'} yang ingin diedit`);
        }
      } else if (action === 'refresh-us-prices') {
        const store = global.AssetJournalStore;
        if (store && store.fetchUsPricesForAsset) {
          store.fetchUsPricesForAsset(true, uiState.assetName).then((res) => {
            if (res && res.total === 0) {
              ctx.showToast(`Belum ada posisi aktif ${uiState.assetName || 'US'} untuk diperbarui harganya`);
            } else if (res && res.updated > 0) {
              ctx.showToast(`Harga pasar ${res.updated}/${res.total} ticker US diperbarui`);
            } else {
              ctx.showToast('Gagal memuat harga US live — gunakan tombol Edit harga manual ($)');
            }
          });
        }
      } else if (action === 'edit-us-purchase') {
        const ticker = String(target.dataset.ticker || '').trim().toUpperCase();
        const store = global.AssetJournalStore;
        const txs = store.getTransactionsForAsset(uiState.assetName)
          .filter((t) => t.action_type === 'buy' && String(t.ticker || '').toUpperCase() === ticker);
        if (txs.length === 1) {
          openTransactionModal(txs[0]);
        } else {
          uiState.subTab = 'journal';
          render();
          ctx.showToast(`Pilih transaksi beli ${ticker || uiState.assetName} yang ingin diedit`);
        }
      } else if (action === 'edit-rdpu-purchase') {
        const ticker = String(target.dataset.ticker || '').trim().toUpperCase();
        const store = global.AssetJournalStore;
        const txs = store.getTransactionsForAsset('RDPU')
          .filter((t) => t.action_type === 'buy' && String(t.ticker || '').trim().toUpperCase() === ticker);
        if (txs.length === 1) {
          openTransactionModal(txs[0]);
        } else {
          uiState.subTab = 'journal';
          render();
          ctx.showToast(`Pilih transaksi beli ${target.dataset.ticker || 'RDPU'} yang ingin diedit`);
        }
      } else if (action === 'calibrate-rdpu') {
        openRdpuCalibrationModal(target.dataset.ticker);
      } else if (action === 'open-rdpu-sip') {
        openRdpuSipModal();
      } else if (action === 'execute-rdpu-sip') {
        const store = global.AssetJournalStore;
        if (!store || !store.executeRdpuSipForCurrentMonth) return;
        target.disabled = true;
        target.textContent = 'Mencatat...';
        store.executeRdpuSipForCurrentMonth(ctx.getUsdRate()).then((res) => {
          render();
          if (res && res.ok) {
            ctx.showToast(res.synced ? 'SIP RDPU bulan ini dicatat & tersinkron ke cloud' : 'SIP RDPU bulan ini dicatat (lokal)');
          } else if (res && res.insufficientBalance) {
            ctx.showToast(`Saldo Tersedia RDPU (${ctx.formatRp(res.availableBalanceIdr)}) kurang dari nominal SIP (${ctx.formatRp(res.requiredIdr)})`);
          } else {
            ctx.showToast((res && res.error) || 'Gagal mengeksekusi SIP RDPU');
          }
        });
      } else if (action === 'edit-bond-purchase') {
        const ticker = String(target.dataset.ticker || '').trim().toUpperCase();
        const store = global.AssetJournalStore;
        const txs = store.getTransactionsForAsset('Bonds')
          .filter((t) => t.action_type === 'buy' && String(t.ticker || '').trim().toUpperCase() === ticker);
        if (txs.length === 1) {
          openTransactionModal(txs[0]);
        } else {
          uiState.subTab = 'journal';
          render();
          ctx.showToast(`Pilih transaksi beli ${ticker || 'Bonds'} yang ingin diedit`);
        }
      } else if (action === 'edit-bond-price') {
        openBondPricePctModal(target.dataset.ticker);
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
    const nextAsset = String(assetName || '').trim();
    if (nextAsset !== uiState.assetName) {
      uiState.chartSelectedIdx = null;
      uiState.chartTooltipOpen = false;
    }
    uiState.assetName = nextAsset;
    if (opts.subTab) {
      uiState.subTab = opts.subTab;
    } else if (!opts.keepSubTab) {
      uiState.subTab = 'portfolio';
    }
    if (uiState.assetName === 'BTC' && global.AssetJournalStore && global.AssetJournalStore.fetchBtcIdrPrice) {
      global.AssetJournalStore.fetchBtcIdrPrice(false);
    } else if (uiState.assetName === 'Saham ID' && global.AssetJournalStore && global.AssetJournalStore.fetchIdxPricesForAsset) {
      global.AssetJournalStore.fetchIdxPricesForAsset(false);
    } else if ((uiState.assetName === 'US ETF' || uiState.assetName === 'US Stock') && global.AssetJournalStore && global.AssetJournalStore.fetchUsPricesForAsset) {
      global.AssetJournalStore.fetchUsPricesForAsset(false, uiState.assetName);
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

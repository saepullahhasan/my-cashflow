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
      tickerOptional: false,
      tickerLabel: 'Nama Produk RDPU',
      tickerPlaceholder: 'cth: Sucorinvest Money Market Fund',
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
      tickerOptional: false,
      tickerLabel: 'Seri Obligasi / SBN',
      tickerPlaceholder: 'cth: ORI026, SBR013, FR0100',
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
  const IDX_PRICES_STORAGE_KEY = 'my_cashflow_idx_prices_v1';
  const IDX_PRICE_TTL_MS = 2 * 60 * 1000;
  const US_PRICES_STORAGE_KEY = 'my_cashflow_us_prices_v1';
  const US_PRICE_TTL_MS = 2 * 60 * 1000;
  const RDPU_CALIB_STORAGE_KEY = 'my_cashflow_rdpu_calib_v1';
  const RDPU_SIP_STORAGE_KEY = 'my_cashflow_rdpu_sip_v1';
  const RDPU_SIP_TICKER = '__RDPU_SIP_CONFIG__';
  const RDPU_DEFAULT_CAGR = 4.7;
  const BOND_PRICE_PCT_STORAGE_KEY = 'my_cashflow_bond_price_pct_v1';
  const SELL_TO_CASH_TAG = '[SISA_KAS]';
  const SELL_ALL_TAG = '[SELL_ALL]';

  // 21 Seri Obligasi & SBN Populer di Indonesia (ORI, SR, SBR, ST, FR, PBS)
  const BONDS_POPULAR_SERIES = [
    { code: 'ORI026', name: 'Obligasi Negara Ritel Seri ORI026', category: 'SBN Tradable' },
    { code: 'ORI025', name: 'Obligasi Negara Ritel Seri ORI025', category: 'SBN Tradable' },
    { code: 'ORI024', name: 'Obligasi Negara Ritel Seri ORI024', category: 'SBN Tradable' },
    { code: 'ORI023', name: 'Obligasi Negara Ritel Seri ORI023', category: 'SBN Tradable' },
    { code: 'SR021', name: 'Sukuk Ritel Seri SR021', category: 'Syariah Tradable' },
    { code: 'SR020', name: 'Sukuk Ritel Seri SR020', category: 'Syariah Tradable' },
    { code: 'SR019', name: 'Sukuk Ritel Seri SR019', category: 'Syariah Tradable' },
    { code: 'SBR013', name: 'Savings Bond Ritel Seri SBR013', category: 'SBN Non-Tradable' },
    { code: 'SBR012', name: 'Savings Bond Ritel Seri SBR012', category: 'SBN Non-Tradable' },
    { code: 'ST013', name: 'Sukuk Tabungan Seri ST013', category: 'Syariah Non-Tradable' },
    { code: 'ST012', name: 'Sukuk Tabungan Seri ST012', category: 'Syariah Non-Tradable' },
    { code: 'ST011', name: 'Sukuk Tabungan Seri ST011', category: 'Syariah Non-Tradable' },
    { code: 'FR0097', name: 'Obligasi Negara Fixed Rate FR0097', category: 'Obligasi FR' },
    { code: 'FR0098', name: 'Obligasi Negara Fixed Rate FR0098', category: 'Obligasi FR' },
    { code: 'FR0100', name: 'Obligasi Negara Fixed Rate FR0100', category: 'Obligasi FR' },
    { code: 'FR0101', name: 'Obligasi Negara Fixed Rate FR0101', category: 'Obligasi FR' },
    { code: 'FR0102', name: 'Obligasi Negara Fixed Rate FR0102', category: 'Obligasi FR' },
    { code: 'FR0103', name: 'Obligasi Negara Fixed Rate FR0103', category: 'Obligasi FR' },
    { code: 'FR0104', name: 'Obligasi Negara Fixed Rate FR0104', category: 'Obligasi FR' },
    { code: 'PBS032', name: 'SBSN Project Based Sukuk PBS032', category: 'Sukuk PBS' },
    { code: 'PBS038', name: 'SBSN Project Based Sukuk PBS038', category: 'Sukuk PBS' }
  ];

  // 20 Produk Reksa Dana Pasar Uang (RDPU) Populer di Indonesia
  const RDPU_POPULAR_PRODUCTS = [
    { name: 'Bahana Likuid Syariah', category: 'Syariah' },
    { name: 'Sucorinvest Money Market Fund', category: 'Konvensional' },
    { name: 'Sucorinvest Sharia Money Market Fund', category: 'Syariah' },
    { name: 'Manulife Dana Kas II', category: 'Konvensional' },
    { name: 'Manulife Dana Kas Syariah', category: 'Syariah' },
    { name: 'Batavia Dana Kas Maxima', category: 'Konvensional' },
    { name: 'TRIM Kas 2', category: 'Konvensional' },
    { name: 'Trimegah Kas Syariah', category: 'Syariah' },
    { name: 'BRI Seruni Pasar Uang III', category: 'Konvensional' },
    { name: 'BRI Seruni Pasar Uang Syariah', category: 'Syariah' },
    { name: 'BNI-AM Dana Likuid', category: 'Konvensional' },
    { name: 'Majoris Pasar Uang Syariah Indonesia', category: 'Syariah' },
    { name: 'Danamas Rupiah Plus', category: 'Konvensional' },
    { name: 'Mandiri Investa Pasar Uang', category: 'Konvensional' },
    { name: 'Schroder Dana Likuid', category: 'Konvensional' },
    { name: 'Eastspring Investments Cash Reserve', category: 'Konvensional' },
    { name: 'Syailendra Dana Kas', category: 'Konvensional' },
    { name: 'BNP Paribas Rupiah Plus', category: 'Konvensional' },
    { name: 'Insight Money', category: 'Konvensional' },
    { name: 'Principal Cash Fund', category: 'Konvensional' }
  ];

  // 48 US ETF Paling Populer (S&P 500, Nasdaq, Dividend, Syariah, Sektor, Obligasi, Komoditas & Kripto)
  const US_POPULAR_ETFS = [
    // Broad Market & S&P 500
    { code: 'VOO', name: 'Vanguard S&P 500 ETF' },
    { code: 'SPY', name: 'SPDR S&P 500 ETF Trust' },
    { code: 'IVV', name: 'iShares Core S&P 500 ETF' },
    { code: 'SPLG', name: 'SPDR Portfolio S&P 500 ETF' },
    { code: 'VTI', name: 'Vanguard Total Stock Market ETF' },
    { code: 'VT', name: 'Vanguard Total World Stock ETF' },
    { code: 'DIA', name: 'SPDR Dow Jones Industrial Average ETF' },
    { code: 'IWM', name: 'iShares Russell 2000 ETF' },
    // Nasdaq, Tech & Semiconductor
    { code: 'QQQ', name: 'Invesco QQQ Trust (Nasdaq-100)' },
    { code: 'QQQM', name: 'Invesco NASDAQ 100 ETF' },
    { code: 'VGT', name: 'Vanguard Information Technology ETF' },
    { code: 'XLK', name: 'Technology Select Sector SPDR Fund' },
    { code: 'SMH', name: 'VanEck Semiconductor ETF' },
    { code: 'SOXX', name: 'iShares Semiconductor ETF' },
    { code: 'ARKK', name: 'ARK Innovation ETF' },
    { code: 'VUG', name: 'Vanguard Growth ETF' },
    { code: 'SCHG', name: 'Schwab U.S. Large-Cap Growth ETF' },
    // Dividend & Income
    { code: 'SCHD', name: 'Schwab U.S. Dividend Equity ETF' },
    { code: 'VIG', name: 'Vanguard Dividend Appreciation ETF' },
    { code: 'VYM', name: 'Vanguard High Dividend Yield ETF' },
    { code: 'DGRO', name: 'iShares Core Dividend Growth ETF' },
    { code: 'JEPI', name: 'JPMorgan Equity Premium Income ETF' },
    { code: 'JEPQ', name: 'JPMorgan Nasdaq Equity Premium Income ETF' },
    { code: 'VTV', name: 'Vanguard Value ETF' },
    // Syariah / Halal US ETF
    { code: 'SPUS', name: 'SP Funds S&P 500 Sharia Industry Exclusions ETF' },
    { code: 'HLAL', name: 'Wahed FTSE USA Shariah ETF' },
    { code: 'UMMA', name: 'Wahed Dow Jones Islamic World ETF' },
    { code: 'SPRE', name: 'SP Funds S&P Global REIT Sharia ETF' },
    // Sektor AS & REIT
    { code: 'XLF', name: 'Financial Select Sector SPDR Fund' },
    { code: 'XLE', name: 'Energy Select Sector SPDR Fund' },
    { code: 'XLV', name: 'Health Care Select Sector SPDR Fund' },
    { code: 'XLI', name: 'Industrial Select Sector SPDR Fund' },
    { code: 'XLY', name: 'Consumer Discretionary Select Sector SPDR' },
    { code: 'XLP', name: 'Consumer Staples Select Sector SPDR' },
    { code: 'XLU', name: 'Utilities Select Sector SPDR Fund' },
    { code: 'XLC', name: 'Communication Services Select Sector SPDR' },
    { code: 'VNQ', name: 'Vanguard Real Estate ETF' },
    // Internasional
    { code: 'VXUS', name: 'Vanguard Total International Stock ETF' },
    { code: 'VEA', name: 'Vanguard FTSE Developed Markets ETF' },
    { code: 'VWO', name: 'Vanguard FTSE Emerging Markets ETF' },
    { code: 'EEM', name: 'iShares MSCI Emerging Markets ETF' },
    // Emas, Obligasi US Treasury & Bitcoin Spot
    { code: 'GLD', name: 'SPDR Gold Shares ETF' },
    { code: 'IAU', name: 'iShares Gold Trust ETF' },
    { code: 'SLV', name: 'iShares Silver Trust ETF' },
    { code: 'TLT', name: 'iShares 20+ Year Treasury Bond ETF' },
    { code: 'BND', name: 'Vanguard Total Bond Market ETF' },
    { code: 'SGOV', name: 'iShares 0-3 Month Treasury Bond ETF' },
    { code: 'IBIT', name: 'iShares Bitcoin Trust ETF' }
  ];

  // 100 Saham US Paling Populer (Gabungan Nasdaq 100 & S&P 100)
  const US_POPULAR_STOCKS = [
    // Big Tech, AI & Semiconductor
    { code: 'NVDA', name: 'NVIDIA Corporation' },
    { code: 'AAPL', name: 'Apple Inc.' },
    { code: 'MSFT', name: 'Microsoft Corporation' },
    { code: 'GOOGL', name: 'Alphabet Inc. (Class A)' },
    { code: 'GOOG', name: 'Alphabet Inc. (Class C)' },
    { code: 'AMZN', name: 'Amazon.com Inc.' },
    { code: 'META', name: 'Meta Platforms Inc.' },
    { code: 'TSLA', name: 'Tesla Inc.' },
    { code: 'AVGO', name: 'Broadcom Inc.' },
    { code: 'AMD', name: 'Advanced Micro Devices Inc.' },
    { code: 'TSM', name: 'Taiwan Semiconductor Mfg. (ADR)' },
    { code: 'ORCL', name: 'Oracle Corporation' },
    { code: 'PLTR', name: 'Palantir Technologies Inc.' },
    { code: 'NFLX', name: 'Netflix Inc.' },
    { code: 'CRM', name: 'Salesforce Inc.' },
    { code: 'ADBE', name: 'Adobe Inc.' },
    { code: 'CSCO', name: 'Cisco Systems Inc.' },
    { code: 'QCOM', name: 'Qualcomm Inc.' },
    { code: 'TXN', name: 'Texas Instruments Inc.' },
    { code: 'INTU', name: 'Intuit Inc.' },
    { code: 'AMAT', name: 'Applied Materials Inc.' },
    { code: 'NOW', name: 'ServiceNow Inc.' },
    { code: 'IBM', name: 'International Business Machines' },
    { code: 'ACN', name: 'Accenture plc' },
    { code: 'PANW', name: 'Palo Alto Networks Inc.' },
    { code: 'CRWD', name: 'CrowdStrike Holdings Inc.' },
    { code: 'SNPS', name: 'Synopsys Inc.' },
    { code: 'CDNS', name: 'Cadence Design Systems Inc.' },
    { code: 'KLAC', name: 'KLA Corporation' },
    { code: 'LRCX', name: 'Lam Research Corporation' },
    { code: 'MU', name: 'Micron Technology Inc.' },
    { code: 'INTC', name: 'Intel Corporation' },
    { code: 'ARM', name: 'Arm Holdings plc' },
    { code: 'ANET', name: 'Arista Networks Inc.' },
    { code: 'APP', name: 'AppLovin Corporation' },
    { code: 'MSTR', name: 'Strategy Inc. (MicroStrategy)' },
    { code: 'COIN', name: 'Coinbase Global Inc.' },
    { code: 'SHOP', name: 'Shopify Inc.' },
    { code: 'UBER', name: 'Uber Technologies Inc.' },
    { code: 'ABNB', name: 'Airbnb Inc.' },
    { code: 'SPOT', name: 'Spotify Technology S.A.' },
    { code: 'SNOW', name: 'Snowflake Inc.' },
    { code: 'NET', name: 'Cloudflare Inc.' },
    { code: 'DDOG', name: 'Datadog Inc.' },
    { code: 'MELI', name: 'MercadoLibre Inc.' },
    { code: 'PYPL', name: 'PayPal Holdings Inc.' },
    { code: 'HOOD', name: 'Robinhood Markets Inc.' },
    // Keuangan & Pembayaran
    { code: 'BRK.B', name: 'Berkshire Hathaway Inc. (Class B)' },
    { code: 'JPM', name: 'JPMorgan Chase & Co.' },
    { code: 'V', name: 'Visa Inc.' },
    { code: 'MA', name: 'Mastercard Inc.' },
    { code: 'BAC', name: 'Bank of America Corporation' },
    { code: 'WFC', name: 'Wells Fargo & Company' },
    { code: 'GS', name: 'Goldman Sachs Group Inc.' },
    { code: 'MS', name: 'Morgan Stanley' },
    { code: 'BLK', name: 'BlackRock Inc.' },
    { code: 'AXP', name: 'American Express Company' },
    { code: 'C', name: 'Citigroup Inc.' },
    { code: 'SCHW', name: 'Charles Schwab Corporation' },
    { code: 'SPGI', name: 'S&P Global Inc.' },
    // Kesehatan & Farmasi
    { code: 'LLY', name: 'Eli Lilly and Company' },
    { code: 'UNH', name: 'UnitedHealth Group Inc.' },
    { code: 'JNJ', name: 'Johnson & Johnson' },
    { code: 'ABBV', name: 'AbbVie Inc.' },
    { code: 'MRK', name: 'Merck & Co. Inc.' },
    { code: 'TMO', name: 'Thermo Fisher Scientific Inc.' },
    { code: 'ABT', name: 'Abbott Laboratories' },
    { code: 'ISRG', name: 'Intuitive Surgical Inc.' },
    { code: 'SYK', name: 'Stryker Corporation' },
    { code: 'VRTX', name: 'Vertex Pharmaceuticals Inc.' },
    { code: 'REGN', name: 'Regeneron Pharmaceuticals Inc.' },
    { code: 'AMGN', name: 'Amgen Inc.' },
    { code: 'GILD', name: 'Gilead Sciences Inc.' },
    { code: 'PFE', name: 'Pfizer Inc.' },
    // Konsumer, Ritel & Media
    { code: 'WMT', name: 'Walmart Inc.' },
    { code: 'COST', name: 'Costco Wholesale Corporation' },
    { code: 'HD', name: 'The Home Depot Inc.' },
    { code: 'PG', name: 'Procter & Gamble Company' },
    { code: 'KO', name: 'The Coca-Cola Company' },
    { code: 'PEP', name: 'PepsiCo Inc.' },
    { code: 'MCD', name: 'McDonald\'s Corporation' },
    { code: 'DIS', name: 'The Walt Disney Company' },
    { code: 'PM', name: 'Philip Morris International' },
    { code: 'BKNG', name: 'Booking Holdings Inc.' },
    { code: 'LOW', name: 'Lowe\'s Companies Inc.' },
    { code: 'SBUX', name: 'Starbucks Corporation' },
    { code: 'NKE', name: 'NIKE Inc.' },
    // Energi, Utilitas, Industri & Telekomunikasi
    { code: 'XOM', name: 'Exxon Mobil Corporation' },
    { code: 'CVX', name: 'Chevron Corporation' },
    { code: 'CEG', name: 'Constellation Energy Corporation' },
    { code: 'NEE', name: 'NextEra Energy Inc.' },
    { code: 'GE', name: 'GE Aerospace' },
    { code: 'CAT', name: 'Caterpillar Inc.' },
    { code: 'HON', name: 'Honeywell International Inc.' },
    { code: 'RTX', name: 'RTX Corporation' },
    { code: 'LMT', name: 'Lockheed Martin Corporation' },
    { code: 'BA', name: 'The Boeing Company' },
    { code: 'UNP', name: 'Union Pacific Corporation' },
    { code: 'LIN', name: 'Linde plc' },
    { code: 'TMUS', name: 'T-Mobile US Inc.' }
  ];

  const US_ETF_MAP = new Map(US_POPULAR_ETFS.map((s) => [s.code, s.name]));
  const US_STOCK_MAP = new Map(US_POPULAR_STOCKS.map((s) => [s.code, s.name]));

  function getUsTickerName(assetName, ticker) {
    const key = String(ticker || '').trim().toUpperCase();
    if (!key) return '';
    if (String(assetName || '').trim().toLowerCase() === 'us etf') {
      return US_ETF_MAP.get(key) || US_STOCK_MAP.get(key) || '';
    }
    return US_STOCK_MAP.get(key) || US_ETF_MAP.get(key) || '';
  }

  // 100 Emiten IDX Paling Populer (Kompas100 / IDX80 + Saham Ritel Populer)
  const IDX_POPULAR_STOCKS = [
    // Perbankan & Keuangan
    { code: 'BBCA', name: 'Bank Central Asia Tbk' },
    { code: 'BBRI', name: 'Bank Rakyat Indonesia (Persero) Tbk' },
    { code: 'BMRI', name: 'Bank Mandiri (Persero) Tbk' },
    { code: 'BBNI', name: 'Bank Negara Indonesia (Persero) Tbk' },
    { code: 'BRIS', name: 'Bank Syariah Indonesia Tbk' },
    { code: 'BBTN', name: 'Bank Tabungan Negara (Persero) Tbk' },
    { code: 'BNGA', name: 'Bank CIMB Niaga Tbk' },
    { code: 'BDMN', name: 'Bank Danamon Indonesia Tbk' },
    { code: 'NISP', name: 'Bank OCBC NISP Tbk' },
    { code: 'PNBN', name: 'Bank Pan Indonesia Tbk' },
    { code: 'ARTO', name: 'Bank Jago Tbk' },
    { code: 'BBYB', name: 'Bank Neo Commerce Tbk' },
    { code: 'BFIN', name: 'BFI Finance Indonesia Tbk' },
    { code: 'BTPS', name: 'Bank BTPN Syariah Tbk' },
    { code: 'BJBR', name: 'Bank Pembangunan Daerah Jawa Barat & Banten Tbk' },
    { code: 'BJTM', name: 'Bank Pembangunan Daerah Jawa Timur Tbk' },
    { code: 'MEGA', name: 'Bank Mega Tbk' },
    { code: 'PNLF', name: 'Panin Financial Tbk' },
    { code: 'SRTG', name: 'Saratoga Investama Sedaya Tbk' },
    // Energi, Batubara, Migas & EBT
    { code: 'ADRO', name: 'Alamtri Resources Indonesia Tbk' },
    { code: 'AADI', name: 'Adaro Andalan Indonesia Tbk' },
    { code: 'ADMR', name: 'Adaro Minerals Indonesia Tbk' },
    { code: 'PTBA', name: 'Bukit Asam Tbk' },
    { code: 'ITMG', name: 'Indo Tambangraya Megah Tbk' },
    { code: 'HRUM', name: 'Harum Energy Tbk' },
    { code: 'INDY', name: 'Indika Energy Tbk' },
    { code: 'BUMI', name: 'Bumi Resources Tbk' },
    { code: 'BYAN', name: 'Bayan Resources Tbk' },
    { code: 'MEDC', name: 'Medco Energi Internasional Tbk' },
    { code: 'PGAS', name: 'Perusahaan Gas Negara Tbk' },
    { code: 'AKRA', name: 'AKR Corporindo Tbk' },
    { code: 'ELSA', name: 'Elnusa Tbk' },
    { code: 'RAJA', name: 'Rukun Raharja Tbk' },
    { code: 'ENRG', name: 'Energi Mega Persada Tbk' },
    { code: 'CUAN', name: 'Petrindo Jaya Kreasi Tbk' },
    { code: 'PTRO', name: 'Petrosea Tbk' },
    { code: 'DOID', name: 'Delta Dunia Makmur Tbk' },
    { code: 'ABMM', name: 'ABM Investama Tbk' },
    { code: 'BREN', name: 'Barito Renewables Energy Tbk' },
    { code: 'PGEO', name: 'Pertamina Geothermal Energy Tbk' },
    // Tambang Logam & Mineral
    { code: 'ANTM', name: 'Aneka Tambang Tbk' },
    { code: 'AMMN', name: 'Amman Mineral Internasional Tbk' },
    { code: 'INCO', name: 'Vale Indonesia Tbk' },
    { code: 'MDKA', name: 'Merdeka Copper Gold Tbk' },
    { code: 'MBMA', name: 'Merdeka Battery Materials Tbk' },
    { code: 'NCKL', name: 'Trimegah Bangun Persada Tbk' },
    { code: 'TINS', name: 'Timah Tbk' },
    { code: 'BRMS', name: 'Bumi Resources Minerals Tbk' },
    { code: 'PSAB', name: 'J Resources Asia Pasifik Tbk' },
    // Telekomunikasi, Menara & Teknologi
    { code: 'TLKM', name: 'Telkom Indonesia (Persero) Tbk' },
    { code: 'ISAT', name: 'Indosat Tbk' },
    { code: 'EXCL', name: 'XL Axiata Tbk' },
    { code: 'TOWR', name: 'Sarana Menara Nusantara Tbk' },
    { code: 'TBIG', name: 'Tower Bersama Infrastructure Tbk' },
    { code: 'MTEL', name: 'Dayamitra Telekomunikasi Tbk' },
    { code: 'GOTO', name: 'GoTo Gojek Tokopedia Tbk' },
    { code: 'BUKA', name: 'Bukalapak.com Tbk' },
    { code: 'EMTK', name: 'Elang Mahkota Teknologi Tbk' },
    { code: 'SCMA', name: 'Surya Citra Media Tbk' },
    { code: 'DCII', name: 'DCI Indonesia Tbk' },
    { code: 'WIFI', name: 'Solusi Sinergi Digital Tbk' },
    // Konsumer, Ritel & Kesehatan
    { code: 'INDF', name: 'Indofood Sukses Makmur Tbk' },
    { code: 'ICBP', name: 'Indofood CBP Sukses Makmur Tbk' },
    { code: 'UNVR', name: 'Unilever Indonesia Tbk' },
    { code: 'MYOR', name: 'Mayora Indah Tbk' },
    { code: 'KLBF', name: 'Kalbe Farma Tbk' },
    { code: 'SIDO', name: 'Industri Jamu dan Farmasi Sido Muncul Tbk' },
    { code: 'AMRT', name: 'Sumber Alfaria Trijaya Tbk' },
    { code: 'MIDI', name: 'Midi Utama Indonesia Tbk' },
    { code: 'ACES', name: 'Aspirasi Hidup Indonesia Tbk' },
    { code: 'MAPI', name: 'Mitra Adiperkasa Tbk' },
    { code: 'MAPA', name: 'Map Aktif Adiperkasa Tbk' },
    { code: 'ERAA', name: 'Erajaya Swasembada Tbk' },
    { code: 'CPIN', name: 'Charoen Pokphand Indonesia Tbk' },
    { code: 'JPFA', name: 'Japfa Comfeed Indonesia Tbk' },
    { code: 'CMRY', name: 'Cisarua Mountain Dairy Tbk' },
    { code: 'HMSP', name: 'H.M. Sampoerna Tbk' },
    { code: 'GGRM', name: 'Gudang Garam Tbk' },
    { code: 'ULTJ', name: 'Ultra Jaya Milk Industry & Trading Tbk' },
    { code: 'HEAL', name: 'Medikaloka Hermina Tbk' },
    { code: 'MIKA', name: 'Mitra Keluarga Karyasehat Tbk' },
    { code: 'SILO', name: 'Siloam International Hospitals Tbk' },
    // Industri, Infrastruktur, Petrokimia & Otomotif
    { code: 'ASII', name: 'Astra International Tbk' },
    { code: 'UNTR', name: 'United Tractors Tbk' },
    { code: 'AUTO', name: 'Astra Otoparts Tbk' },
    { code: 'DRMA', name: 'Dharma Polimetal Tbk' },
    { code: 'BRPT', name: 'Barito Pacific Tbk' },
    { code: 'TPIA', name: 'Chandra Asri Pacific Tbk' },
    { code: 'ESSA', name: 'ESSA Industries Indonesia Tbk' },
    { code: 'JSMR', name: 'Jasa Marga (Persero) Tbk' },
    { code: 'SMGR', name: 'Semen Indonesia (Persero) Tbk' },
    { code: 'INTP', name: 'Indocement Tunggal Prakarsa Tbk' },
    { code: 'INKP', name: 'Indah Kiat Pulp & Paper Tbk' },
    { code: 'TKIM', name: 'Pabrik Kertas Tjiwi Kimia Tbk' },
    { code: 'AVIA', name: 'Avia Avian Tbk' },
    // Properti & Perkebunan
    { code: 'BSDE', name: 'Bumi Serpong Damai Tbk' },
    { code: 'CTRA', name: 'Ciputra Development Tbk' },
    { code: 'PWON', name: 'Pakuwon Jati Tbk' },
    { code: 'SMRA', name: 'Summarecon Agung Tbk' },
    { code: 'PANI', name: 'Pantai Indah Kapuk Dua Tbk' },
    { code: 'AALI', name: 'Astra Agro Lestari Tbk' },
    { code: 'LSIP', name: 'PP London Sumatra Indonesia Tbk' },
    { code: 'TAPG', name: 'Triputra Agro Persada Tbk' }
  ];

  const IDX_STOCK_MAP = new Map(IDX_POPULAR_STOCKS.map((s) => [s.code, s.name]));

  function getIdxStockName(ticker) {
    const key = String(ticker || '').trim().toUpperCase();
    return IDX_STOCK_MAP.get(key) || '';
  }

  // Internal runtime state
  let entries = [];
  let manualPrices = {}; // key: `${assetName}::${tickerKey}` -> number
  let pendingQueue = { upserts: [], deletes: [] };
  let realtimeChannel = null;
  let lastLocalPushAt = 0;
  let remotePullTimer = null;
  let syncBusy = false;
  let btcRefreshTimer = null;
  let idxRefreshTimer = null;
  let usRefreshTimer = null;

  const btcMarket = {
    priceIdr: null,
    updatedAt: null,
    source: null,
    loading: false,
    error: null
  };

  const idxMarket = {
    prices: {}, // { BBCA: { priceIdr, updatedAt, source } }
    loading: false,
    updatedAt: null,
    source: null,
    error: null
  };

  const usMarket = {
    prices: {}, // { VOO: { priceUsd, updatedAt, source } }
    loading: false,
    updatedAt: null,
    source: null,
    error: null
  };

  let rdpuCalibrations = {}; // key: productUpper -> { valueIdr, dateIso, offsetIdr }
  let rdpuSipConfig = null;  // { enabled, product, amountIdr, dayOfMonth, cagr, lastExecutedYm, updatedAt }
  let bondPricePcts = {};    // key: seriesUpper -> number (e.g., 102.5, default 100)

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

  function isToCash(tx) {
    return Boolean(tx && (tx.action_type === 'sell' || tx.action_type === 'dividend') && String(tx.note || '').includes(SELL_TO_CASH_TAG));
  }

  function isSellAllTag(tx) {
    return Boolean(tx && tx.action_type === 'sell' && String(tx.note || '').includes(SELL_ALL_TAG));
  }

  function getRdpuCagr(tx) {
    const m = /\[CAGR:([0-9]+(?:\.[0-9]+)?)\]/i.exec(String((tx && tx.note) || ''));
    if (m) {
      const val = Number(m[1]);
      if (isFinite(val) && val >= 0 && val <= 50) return val;
    }
    return RDPU_DEFAULT_CAGR;
  }

  function getBondCouponPct(tx) {
    const m = /\[COUPON:([0-9]+(?:\.[0-9]+)?)\]/i.exec(String((tx && tx.note) || ''));
    if (m) {
      const val = Number(m[1]);
      if (isFinite(val) && val >= 0 && val <= 50) return val;
    }
    return null;
  }

  function getBondMaturity(tx) {
    const m = /\[MAT:([^\]]+)\]/i.exec(String((tx && tx.note) || ''));
    return m ? String(m[1]).trim() : '';
  }

  function stripInternalTags(note) {
    return String(note || '')
      .replace(/\[SISA_KAS\]\s*/g, '')
      .replace(/\[SELL_ALL\]\s*/g, '')
      .replace(/\[CAGR:[0-9]+(?:\.[0-9]+)?\]\s*/gi, '')
      .replace(/\[COUPON:[0-9]+(?:\.[0-9]+)?\]\s*/gi, '')
      .replace(/\[MAT:[^\]]+\]\s*/gi, '')
      .trim();
  }

  function buildBondNote(rawNote, opts = {}) {
    const clean = stripInternalTags(rawNote);
    const tags = [];
    if (opts.destination === 'cash') tags.push(SELL_TO_CASH_TAG);
    if (opts.sellAll) tags.push(SELL_ALL_TAG);
    if (typeof opts.couponPct === 'number' && isFinite(opts.couponPct) && opts.couponPct > 0 && opts.couponPct <= 50) {
      tags.push(`[COUPON:${Math.round(opts.couponPct * 100) / 100}]`);
    }
    const mat = String(opts.maturity || '').trim();
    if (mat) {
      tags.push(`[MAT:${mat.replace(/[\[\]]/g, '')}]`);
    }
    const prefix = tags.join(' ');
    if (prefix && clean) return `${prefix} ${clean}`;
    return prefix || clean;
  }

  function computeMonthlyNetCoupon(nominalIdr, couponPct) {
    const nom = Math.max(0, Number(nominalIdr) || 0);
    const pct = Math.max(0, Number(couponPct) || 0);
    if (nom <= 0 || pct <= 0) return 0;
    return Math.round(nom * ((pct / 100) / 12) * 0.9);
  }

  function loadBondExtras() {
    try {
      const raw = localStorage.getItem(BOND_PRICE_PCT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') bondPricePcts = parsed;
      }
    } catch (err) {
      bondPricePcts = {};
    }
  }

  function saveBondPricePcts() {
    try {
      localStorage.setItem(BOND_PRICE_PCT_STORAGE_KEY, JSON.stringify(bondPricePcts));
    } catch (err) {}
  }

  function getBondPricePct(tickerKey) {
    const key = String(tickerKey || '').trim().toUpperCase();
    const val = bondPricePcts[key];
    return typeof val === 'number' && isFinite(val) && val > 0 ? val : 100;
  }

  function hasCustomBondPricePct(tickerKey) {
    const key = String(tickerKey || '').trim().toUpperCase();
    const val = bondPricePcts[key];
    return typeof val === 'number' && isFinite(val) && val > 0 && Math.abs(val - 100) > 1e-6;
  }

  function setBondPricePct(tickerKey, pctVal) {
    const key = String(tickerKey || '').trim().toUpperCase();
    if (!key) return;
    const num = Number(pctVal);
    if (pctVal === null || pctVal === '' || !isFinite(num) || num <= 0 || Math.abs(num - 100) < 1e-6) {
      delete bondPricePcts[key];
    } else {
      bondPricePcts[key] = Math.round(num * 1000) / 1000;
    }
    saveBondPricePcts();
    hooks.onChange();
  }

  function attachSellDestinationTag(note, destination) {
    const clean = stripInternalTags(note);
    if (destination === 'cash') {
      return clean ? `${SELL_TO_CASH_TAG} ${clean}` : SELL_TO_CASH_TAG;
    }
    return clean;
  }

  function buildRdpuNote(rawNote, opts = {}) {
    const clean = stripInternalTags(rawNote);
    const tags = [];
    if (opts.destination === 'cash') tags.push(SELL_TO_CASH_TAG);
    if (opts.sellAll) tags.push(SELL_ALL_TAG);
    if (typeof opts.cagr === 'number' && isFinite(opts.cagr) && opts.cagr >= 0) {
      const rounded = Math.round(opts.cagr * 100) / 100;
      tags.push(`[CAGR:${rounded}]`);
    }
    const prefix = tags.join(' ');
    if (prefix && clean) return `${prefix} ${clean}`;
    return prefix || clean;
  }

  function daysBetweenIso(fromIso, toIso) {
    const f = String(fromIso || '').slice(0, 10);
    const t = String(toIso || getTodayIso()).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return 0;
    const a = new Date(`${f}T00:00:00Z`);
    const b = new Date(`${t}T00:00:00Z`);
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return 0;
    return Math.max(0, Math.floor((b.getTime() - a.getTime()) / 86400000));
  }

  function computeRdpuLotValue(modalIdr, cagrPct, fromDateIso, toDateIso) {
    const m = Math.max(0, Number(modalIdr) || 0);
    if (m <= 0) return 0;
    const rate = Math.max(0, Number(cagrPct) || 0);
    const days = daysBetweenIso(fromDateIso, toDateIso || getTodayIso());
    if (days <= 0 || rate <= 0) return m;
    return m * Math.pow(1 + rate / 100, days / 365);
  }

  function loadRdpuExtras() {
    try {
      const rawCal = localStorage.getItem(RDPU_CALIB_STORAGE_KEY);
      if (rawCal) {
        const parsed = JSON.parse(rawCal);
        if (parsed && typeof parsed === 'object') rdpuCalibrations = parsed;
      }
    } catch (err) {
      rdpuCalibrations = {};
    }
    try {
      const rawSip = localStorage.getItem(RDPU_SIP_STORAGE_KEY);
      if (rawSip) {
        const parsed = JSON.parse(rawSip);
        if (parsed && typeof parsed === 'object') rdpuSipConfig = normalizeRdpuSipConfig(parsed);
      }
    } catch (err) {
      rdpuSipConfig = null;
    }
  }

  function saveRdpuCalibrations() {
    try {
      localStorage.setItem(RDPU_CALIB_STORAGE_KEY, JSON.stringify(rdpuCalibrations));
    } catch (err) {}
  }

  function normalizeRdpuSipConfig(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const product = String(raw.product || '').trim();
    const amountIdr = Math.max(0, Math.round(Number(raw.amountIdr) || 0));
    const dayOfMonth = Math.min(28, Math.max(1, Math.round(Number(raw.dayOfMonth) || 25)));
    const cagrRaw = Number(raw.cagr);
    const cagr = isFinite(cagrRaw) && cagrRaw >= 0 && cagrRaw <= 50
      ? Math.round(cagrRaw * 100) / 100
      : RDPU_DEFAULT_CAGR;
    const lastExecutedYm = /^\d{4}-\d{2}$/.test(String(raw.lastExecutedYm || ''))
      ? String(raw.lastExecutedYm)
      : null;
    return {
      enabled: Boolean(raw.enabled),
      product,
      amountIdr,
      dayOfMonth,
      cagr,
      lastExecutedYm,
      updatedAt: raw.updatedAt || new Date().toISOString()
    };
  }

  function hydrateRdpuSipFromEntries() {
    const sipRow = entries.find((e) => e.asset_name === 'RDPU' && e.ticker === RDPU_SIP_TICKER);
    if (!sipRow) return;
    const rawNote = String(sipRow.note || '');
    const prefix = '[RDPU_SIP]';
    if (!rawNote.startsWith(prefix)) return;
    try {
      const parsed = JSON.parse(rawNote.slice(prefix.length));
      const normalized = normalizeRdpuSipConfig(parsed);
      if (normalized) {
        const localTs = rdpuSipConfig && rdpuSipConfig.updatedAt ? new Date(rdpuSipConfig.updatedAt).getTime() : 0;
        const remoteTs = normalized.updatedAt ? new Date(normalized.updatedAt).getTime() : 0;
        if (!rdpuSipConfig || remoteTs >= localTs) {
          rdpuSipConfig = normalized;
          try {
            localStorage.setItem(RDPU_SIP_STORAGE_KEY, JSON.stringify(rdpuSipConfig));
          } catch (err) {}
        }
      }
    } catch (err) {}
  }

  function getRdpuSipConfig() {
    return rdpuSipConfig ? { ...rdpuSipConfig } : {
      enabled: false,
      product: '',
      amountIdr: 0,
      dayOfMonth: 25,
      cagr: RDPU_DEFAULT_CAGR,
      lastExecutedYm: null,
      updatedAt: null
    };
  }

  async function saveRdpuSipConfig(cfgInput) {
    const next = normalizeRdpuSipConfig({
      ...cfgInput,
      updatedAt: new Date().toISOString()
    });
    rdpuSipConfig = next;
    try {
      localStorage.setItem(RDPU_SIP_STORAGE_KEY, JSON.stringify(next));
    } catch (err) {}

    // Sync SIP config to Supabase via hidden metadata row in asset_journal
    const existingSipRow = entries.find((e) => e.asset_name === 'RDPU' && e.ticker === RDPU_SIP_TICKER);
    const payload = {
      asset_name: 'RDPU',
      action_type: 'dividend',
      ticker: RDPU_SIP_TICKER,
      quantity: 0,
      price_per_unit: 0,
      fx_rate_idr: 1,
      total_idr: 0,
      fee_idr: 0,
      currency: 'IDR',
      tx_date: getTodayIso(),
      note: '[RDPU_SIP]' + JSON.stringify(next)
    };
    if (existingSipRow) {
      await updateTransaction(existingSipRow.id, payload);
    } else {
      await createTransaction(payload);
    }
    return { ok: true, config: { ...next } };
  }

  function isRdpuSipDue(nowDate = new Date()) {
    const sip = rdpuSipConfig;
    if (!sip || !sip.enabled || !sip.product || !(sip.amountIdr > 0)) return false;
    const yr = nowDate.getFullYear();
    const mo = String(nowDate.getMonth() + 1).padStart(2, '0');
    const currentYm = `${yr}-${mo}`;
    if (sip.lastExecutedYm === currentYm) return false;
    return nowDate.getDate() >= (sip.dayOfMonth || 1);
  }

  async function executeRdpuSipForCurrentMonth(liveUsdRate) {
    const sip = rdpuSipConfig;
    if (!sip || !sip.enabled || !sip.product || !(sip.amountIdr > 0)) {
      return { ok: false, error: 'Jadwal SIP belum diatur' };
    }
    const now = new Date();
    const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (sip.lastExecutedYm === currentYm) {
      return { ok: false, error: 'SIP bulan ini sudah dieksekusi' };
    }
    const portfolio = computeAssetPortfolio('RDPU', liveUsdRate);
    if (portfolio.availableBalanceIdr < sip.amountIdr) {
      return {
        ok: false,
        insufficientBalance: true,
        availableBalanceIdr: portfolio.availableBalanceIdr,
        requiredIdr: sip.amountIdr,
        error: 'Saldo Tersedia RDPU tidak mencukupi untuk eksekusi SIP bulan ini'
      };
    }

    const txRes = await createTransaction({
      asset_name: 'RDPU',
      action_type: 'buy',
      ticker: sip.product,
      quantity: 1,
      price_per_unit: sip.amountIdr,
      fx_rate_idr: 1,
      total_idr: sip.amountIdr,
      fee_idr: 0,
      currency: 'IDR',
      tx_date: getTodayIso(),
      note: buildRdpuNote('SIP Bulanan', { cagr: sip.cagr })
    });

    if (txRes && txRes.ok) {
      await saveRdpuSipConfig({ ...sip, lastExecutedYm: currentYm });
    }
    return txRes;
  }

  function getRdpuCalibration(tickerKey) {
    const key = String(tickerKey || '').trim().toUpperCase();
    const item = rdpuCalibrations[key];
    return item && typeof item.valueIdr === 'number' && isFinite(item.valueIdr) ? item : null;
  }

  function setRdpuCalibration(tickerKey, actualValueIdr, cagrEstimateIdr) {
    const key = String(tickerKey || '').trim().toUpperCase();
    if (!key) return;
    if (actualValueIdr === null || actualValueIdr === '' || !isFinite(Number(actualValueIdr)) || Number(actualValueIdr) < 0) {
      delete rdpuCalibrations[key];
    } else {
      const val = Math.round(Number(actualValueIdr));
      const est = Math.round(Number(cagrEstimateIdr) || 0);
      rdpuCalibrations[key] = {
        valueIdr: val,
        dateIso: getTodayIso(),
        offsetIdr: val - est
      };
    }
    saveRdpuCalibrations();
    hooks.onChange();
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
  // IDX Live Market Prices (Saham ID — Yahoo Finance .JK with CORS fallbacks)
  // --------------------------------------------------------------------------

  function loadIdxPriceCache() {
    try {
      const raw = localStorage.getItem(IDX_PRICES_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const prices = parsed.prices && typeof parsed.prices === 'object' ? parsed.prices : {};
        Object.keys(prices).forEach((code) => {
          const item = prices[code];
          if (item && typeof item.priceIdr === 'number' && item.priceIdr > 0) {
            idxMarket.prices[code.toUpperCase()] = {
              priceIdr: Math.round(item.priceIdr),
              updatedAt: item.updatedAt || null,
              source: item.source || 'Yahoo Finance'
            };
          }
        });
        idxMarket.updatedAt = parsed.updatedAt || null;
        idxMarket.source = parsed.source || null;
      }
    } catch (err) {}
  }

  function saveIdxPriceCache() {
    try {
      localStorage.setItem(IDX_PRICES_STORAGE_KEY, JSON.stringify({
        prices: idxMarket.prices,
        updatedAt: idxMarket.updatedAt,
        source: idxMarket.source
      }));
    } catch (err) {}
  }

  function getIdxLivePrice(ticker) {
    const code = String(ticker || '').trim().toUpperCase().replace(/\.JK$/i, '');
    const entry = idxMarket.prices[code];
    return entry && typeof entry.priceIdr === 'number' && entry.priceIdr > 0 ? entry.priceIdr : null;
  }

  function getIdxMarketState() {
    return {
      prices: { ...idxMarket.prices },
      loading: idxMarket.loading,
      updatedAt: idxMarket.updatedAt,
      source: idxMarket.source,
      error: idxMarket.error
    };
  }

  function extractYahooChartPrice(data) {
    const res = data && data.chart && Array.isArray(data.chart.result) ? data.chart.result[0] : null;
    if (!res || !res.meta) return null;
    const candidates = [
      res.meta.regularMarketPrice,
      res.meta.chartPreviousClose,
      res.meta.previousClose
    ];
    for (const c of candidates) {
      const n = Number(c);
      if (isFinite(n) && n > 0) return Math.round(n);
    }
    return null;
  }

  async function fetchIdxBatchTradingView(codes) {
    const cleanCodes = Array.from(new Set(
      (codes || [])
        .map((c) => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
        .filter((c) => c.length >= 2)
    ));
    if (!cleanCodes.length) return {};

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
      const payload = JSON.stringify({
        symbols: { tickers: cleanCodes.map((c) => `IDX:${c}`) },
        columns: ['close', 'name']
      });
      const res = await fetch('https://scanner.tradingview.com/indonesia/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: payload,
        ...(controller ? { signal: controller.signal } : {})
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const rows = data && Array.isArray(data.data) ? data.data : [];
      const out = {};
      const nowIso = new Date().toISOString();
      rows.forEach((row) => {
        const sym = String((row && row.s) || '').toUpperCase();
        const code = sym.startsWith('IDX:') ? sym.slice(4) : sym;
        const price = row && Array.isArray(row.d) ? Number(row.d[0]) : NaN;
        if (code && isFinite(price) && price > 0) {
          const rounded = Math.round(price);
          out[code] = rounded;
          idxMarket.prices[code] = { priceIdr: rounded, updatedAt: nowIso, source: 'TradingView IDX' };
        }
      });
      if (Object.keys(out).length > 0) {
        idxMarket.updatedAt = nowIso;
        idxMarket.source = 'TradingView IDX';
        idxMarket.error = null;
        saveIdxPriceCache();
      }
      return out;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchIdxStockPrice(ticker, force = false) {
    const code = String(ticker || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code || code.length < 2) return null;

    const cached = idxMarket.prices[code];
    if (!force && cached && cached.priceIdr > 0 && cached.updatedAt) {
      const age = Date.now() - new Date(cached.updatedAt).getTime();
      if (isFinite(age) && age < IDX_PRICE_TTL_MS) return cached.priceIdr;
    }
    if (!isOnline()) return cached ? cached.priceIdr : null;

    // Primary: TradingView Indonesia Scanner (direct CORS-friendly, fast, reliable)
    try {
      const tvMap = await fetchIdxBatchTradingView([code]);
      if (tvMap[code] && tvMap[code] > 0) return tvMap[code];
    } catch (err) {
      // fallback to Yahoo Finance below
    }

    // Secondary fallback: Yahoo Finance .JK
    try {
      const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(code + '.JK')}?interval=1d&range=1d`;
      const d = await fetchJsonTimeout(yahooUrl, 7000);
      const price = extractYahooChartPrice(d);
      if (price && isFinite(price) && price > 0) {
        const nowIso = new Date().toISOString();
        idxMarket.prices[code] = { priceIdr: Math.round(price), updatedAt: nowIso, source: 'Yahoo Finance' };
        idxMarket.updatedAt = nowIso;
        idxMarket.source = 'Yahoo Finance';
        idxMarket.error = null;
        saveIdxPriceCache();
        return Math.round(price);
      }
    } catch (err) {
      // ignore fallback error
    }

    return cached ? cached.priceIdr : null;
  }

  function getActiveSahamTickers() {
    const txs = getTransactionsForAsset('Saham ID');
    if (!txs.length) return [];
    const qtyMap = new Map();
    [...txs].reverse().forEach((tx) => {
      const code = normalizeTicker('Saham ID', tx.ticker).toUpperCase();
      if (!code) return;
      const cur = qtyMap.get(code) || 0;
      if (tx.action_type === 'buy') qtyMap.set(code, cur + (Number(tx.quantity) || 0));
      else if (tx.action_type === 'sell') qtyMap.set(code, Math.max(0, cur - (Number(tx.quantity) || 0)));
    });
    const list = [];
    qtyMap.forEach((q, code) => {
      if (q > 1e-10) list.push(code);
    });
    return list;
  }

  async function fetchIdxPricesForAsset(force = false) {
    const tickers = getActiveSahamTickers();
    if (!tickers.length) return { updated: 0, total: 0 };
    if (idxMarket.loading) return { updated: 0, total: tickers.length };
    if (!isOnline()) {
      idxMarket.error = 'Offline';
      return { updated: 0, total: tickers.length };
    }

    const toFetch = force
      ? tickers
      : tickers.filter((code) => {
        const c = idxMarket.prices[code];
        if (!c || !c.priceIdr || !c.updatedAt) return true;
        const age = Date.now() - new Date(c.updatedAt).getTime();
        return !isFinite(age) || age >= IDX_PRICE_TTL_MS;
      });
    if (!toFetch.length) return { updated: tickers.length, total: tickers.length };

    idxMarket.loading = true;
    idxMarket.error = null;
    hooks.onMarketPriceChange();

    let updated = 0;
    try {
      let tvMap = {};
      try {
        tvMap = await fetchIdxBatchTradingView(toFetch);
      } catch (err) {
        tvMap = {};
      }

      const missing = [];
      toFetch.forEach((code) => {
        if (tvMap[code] && tvMap[code] > 0) updated += 1;
        else missing.push(code);
      });

      if (missing.length > 0) {
        const results = await Promise.allSettled(
          missing.map((code) => fetchIdxStockPrice(code, force))
        );
        results.forEach((r) => {
          if (r.status === 'fulfilled' && r.value && r.value > 0) updated += 1;
        });
      }
    } finally {
      idxMarket.loading = false;
      if (updated === 0) {
        idxMarket.error = 'Gagal memuat harga pasar IDX';
      } else {
        idxMarket.error = null;
      }
      hooks.onMarketPriceChange();
    }

    return { updated, total: tickers.length };
  }

  function startIdxAutoRefresh() {
    if (idxRefreshTimer || typeof setInterval === 'undefined') return;
    idxRefreshTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (isOnline() && getActiveSahamTickers().length > 0) {
        fetchIdxPricesForAsset(false);
      }
    }, IDX_PRICE_TTL_MS);
  }

  // --------------------------------------------------------------------------
  // US Live Market Prices (US ETF & US Stock — TradingView America Scanner + Yahoo Finance fallback)
  // --------------------------------------------------------------------------

  function loadUsPriceCache() {
    try {
      const raw = localStorage.getItem(US_PRICES_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const prices = parsed.prices && typeof parsed.prices === 'object' ? parsed.prices : {};
        Object.keys(prices).forEach((code) => {
          const item = prices[code];
          if (item && typeof item.priceUsd === 'number' && item.priceUsd > 0) {
            usMarket.prices[code.toUpperCase()] = {
              priceUsd: Math.round(item.priceUsd * 10000) / 10000,
              updatedAt: item.updatedAt || null,
              source: item.source || 'TradingView US'
            };
          }
        });
        usMarket.updatedAt = parsed.updatedAt || null;
        usMarket.source = parsed.source || null;
      }
    } catch (err) {}
  }

  function saveUsPriceCache() {
    try {
      localStorage.setItem(US_PRICES_STORAGE_KEY, JSON.stringify({
        prices: usMarket.prices,
        updatedAt: usMarket.updatedAt,
        source: usMarket.source
      }));
    } catch (err) {}
  }

  function cleanUsTickerCode(ticker) {
    return String(ticker || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 10);
  }

  function getUsLivePrice(ticker) {
    const code = cleanUsTickerCode(ticker);
    const entry = usMarket.prices[code];
    return entry && typeof entry.priceUsd === 'number' && entry.priceUsd > 0 ? entry.priceUsd : null;
  }

  function getUsMarketState() {
    return {
      prices: { ...usMarket.prices },
      loading: usMarket.loading,
      updatedAt: usMarket.updatedAt,
      source: usMarket.source,
      error: usMarket.error
    };
  }

  function extractYahooChartPriceDecimal(data) {
    const res = data && data.chart && Array.isArray(data.chart.result) ? data.chart.result[0] : null;
    if (!res || !res.meta) return null;
    const candidates = [
      res.meta.regularMarketPrice,
      res.meta.chartPreviousClose,
      res.meta.previousClose
    ];
    for (const c of candidates) {
      const n = Number(c);
      if (isFinite(n) && n > 0) return Math.round(n * 10000) / 10000;
    }
    return null;
  }

  const US_PRIMARY_EXCHANGES = new Set(['NASDAQ', 'NYSE', 'AMEX', 'ARCA', 'CBOE', 'BATS']);

  async function fetchUsBatchTradingView(codes) {
    const cleanCodes = Array.from(new Set(
      (codes || [])
        .map((c) => cleanUsTickerCode(c))
        .filter((c) => c.length >= 1)
    ));
    if (!cleanCodes.length) return {};

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
      const payload = JSON.stringify({
        filter: [
          { left: 'name', operation: 'in_range', right: cleanCodes }
        ],
        columns: ['name', 'close', 'exchange'],
        range: [0, Math.max(100, cleanCodes.length * 4)]
      });
      const res = await fetch('https://scanner.tradingview.com/america/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: payload,
        ...(controller ? { signal: controller.signal } : {})
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const rows = data && Array.isArray(data.data) ? data.data : [];
      const out = {};
      const outPrimary = {};
      const nowIso = new Date().toISOString();
      rows.forEach((row) => {
        const d = row && Array.isArray(row.d) ? row.d : [];
        const code = cleanUsTickerCode(d[0] || (String((row && row.s) || '').split(':')[1] || ''));
        const price = Number(d[1]);
        const exchange = String(d[2] || (String((row && row.s) || '').split(':')[0] || '')).toUpperCase();
        if (!code || !isFinite(price) || price <= 0) return;
        const isPrimary = US_PRIMARY_EXCHANGES.has(exchange);
        if (out[code] && outPrimary[code] && !isPrimary) return;
        const rounded = Math.round(price * 10000) / 10000;
        out[code] = rounded;
        if (isPrimary) outPrimary[code] = true;
        usMarket.prices[code] = { priceUsd: rounded, updatedAt: nowIso, source: 'TradingView US' };
      });
      if (Object.keys(out).length > 0) {
        usMarket.updatedAt = nowIso;
        usMarket.source = 'TradingView US';
        usMarket.error = null;
        saveUsPriceCache();
      }
      return out;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchUsStockPrice(ticker, force = false) {
    const code = cleanUsTickerCode(ticker);
    if (!code) return null;

    const cached = usMarket.prices[code];
    if (!force && cached && cached.priceUsd > 0 && cached.updatedAt) {
      const age = Date.now() - new Date(cached.updatedAt).getTime();
      if (isFinite(age) && age < US_PRICE_TTL_MS) return cached.priceUsd;
    }
    if (!isOnline()) return cached ? cached.priceUsd : null;

    // Primary: TradingView America Scanner (direct CORS-friendly, fast, reliable)
    try {
      const tvMap = await fetchUsBatchTradingView([code]);
      if (tvMap[code] && tvMap[code] > 0) return tvMap[code];
    } catch (err) {
      // fallback to Yahoo Finance below
    }

    // Secondary fallback: Yahoo Finance (convert BRK.B -> BRK-B)
    try {
      const yahooSym = code.replace(/\./g, '-');
      const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?interval=1d&range=1d`;
      const d = await fetchJsonTimeout(yahooUrl, 7000);
      const price = extractYahooChartPriceDecimal(d);
      if (price && isFinite(price) && price > 0) {
        const nowIso = new Date().toISOString();
        usMarket.prices[code] = { priceUsd: price, updatedAt: nowIso, source: 'Yahoo Finance' };
        usMarket.updatedAt = nowIso;
        usMarket.source = 'Yahoo Finance';
        usMarket.error = null;
        saveUsPriceCache();
        return price;
      }
    } catch (err) {
      // ignore fallback error
    }

    return cached ? cached.priceUsd : null;
  }

  function getActiveUsTickers(assetName = null) {
    const targetAssets = assetName ? [assetName] : ['US ETF', 'US Stock'];
    const tickerSet = new Set();
    targetAssets.forEach((aName) => {
      const txs = getTransactionsForAsset(aName);
      if (!txs.length) return;
      const qtyMap = new Map();
      [...txs].reverse().forEach((tx) => {
        const code = cleanUsTickerCode(normalizeTicker(aName, tx.ticker));
        if (!code) return;
        const cur = qtyMap.get(code) || 0;
        if (tx.action_type === 'buy') qtyMap.set(code, cur + (Number(tx.quantity) || 0));
        else if (tx.action_type === 'sell') qtyMap.set(code, Math.max(0, cur - (Number(tx.quantity) || 0)));
      });
      qtyMap.forEach((q, code) => {
        if (q > 1e-10) tickerSet.add(code);
      });
    });
    return Array.from(tickerSet);
  }

  async function fetchUsPricesForAsset(force = false, assetName = null) {
    const tickers = getActiveUsTickers(assetName);
    if (!tickers.length) return { updated: 0, total: 0 };
    if (usMarket.loading) return { updated: 0, total: tickers.length };
    if (!isOnline()) {
      usMarket.error = 'Offline';
      return { updated: 0, total: tickers.length };
    }

    const toFetch = force
      ? tickers
      : tickers.filter((code) => {
        const c = usMarket.prices[code];
        if (!c || !c.priceUsd || !c.updatedAt) return true;
        const age = Date.now() - new Date(c.updatedAt).getTime();
        return !isFinite(age) || age >= US_PRICE_TTL_MS;
      });
    if (!toFetch.length) return { updated: tickers.length, total: tickers.length };

    usMarket.loading = true;
    usMarket.error = null;
    hooks.onMarketPriceChange();

    let updated = 0;
    try {
      let tvMap = {};
      try {
        tvMap = await fetchUsBatchTradingView(toFetch);
      } catch (err) {
        tvMap = {};
      }

      const missing = [];
      toFetch.forEach((code) => {
        if (tvMap[code] && tvMap[code] > 0) updated += 1;
        else missing.push(code);
      });

      if (missing.length > 0) {
        const results = await Promise.allSettled(
          missing.map((code) => fetchUsStockPrice(code, force))
        );
        results.forEach((r) => {
          if (r.status === 'fulfilled' && r.value && r.value > 0) updated += 1;
        });
      }
    } finally {
      usMarket.loading = false;
      if (updated === 0) {
        usMarket.error = 'Gagal memuat harga pasar US';
      } else {
        usMarket.error = null;
      }
      hooks.onMarketPriceChange();
    }

    return { updated, total: tickers.length };
  }

  function startUsAutoRefresh() {
    if (usRefreshTimer || typeof setInterval === 'undefined') return;
    usRefreshTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (isOnline() && getActiveUsTickers().length > 0) {
        fetchUsPricesForAsset(false);
      }
    }, US_PRICE_TTL_MS);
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
      hydrateRdpuSipFromEntries();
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
    rdpuCalibrations = {};
    rdpuSipConfig = null;
    bondPricePcts = {};
    pendingQueue = { upserts: [], deletes: [] };
    try {
      localStorage.removeItem(JOURNAL_STORAGE_KEY);
      localStorage.removeItem(PRICES_STORAGE_KEY);
      localStorage.removeItem(PENDING_SYNC_KEY);
      localStorage.removeItem(RDPU_CALIB_STORAGE_KEY);
      localStorage.removeItem(RDPU_SIP_STORAGE_KEY);
      localStorage.removeItem(BOND_PRICE_PCT_STORAGE_KEY);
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
      .filter((e) => String(e.asset_name || '').trim().toLowerCase() === target && e.ticker !== RDPU_SIP_TICKER)
      .sort((a, b) => {
        const dateCmp = String(b.tx_date || '').localeCompare(String(a.tx_date || ''));
        if (dateCmp !== 0) return dateCmp;
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      });
  }

  function computeAssetPortfolio(assetName, liveUsdRate, opts = {}) {
    const cfg = getAssetConfig(assetName);
    const isBtc = cfg.name === 'BTC';
    const isSahamId = cfg.group === 'saham_id';
    const isUsEquity = cfg.group === 'us_equity';
    const isRdpu = cfg.name === 'RDPU';
    const isBonds = cfg.name === 'Bonds';
    const todayIso = opts.asOfDate || getTodayIso();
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
          txCount: 0,
          rdpuLots: [],
          bondCouponWeightedSum: 0,
          bondCouponModalSum: 0,
          bondMaturity: ''
        });
      }
      const h = holdingsMap.get(mapKey);
      h.txCount += 1;
      if (tx.fx_rate_idr > 1000) h.lastFxRate = tx.fx_rate_idr;

      if (tx.action_type === 'buy') {
        const totalCostIdr = toNum(tx.total_idr, 0) + toNum(tx.fee_idr, 0);
        if (cfg.subGroup === 'idr_fund') {
          // Bonds, Dana Darurat & RDPU: track by Rupiah modal (qty defaults to 1 if not specified)
          const addQty = tx.quantity > 0 ? tx.quantity : 1;
          h.qty += addQty;
          h.costIdr += totalCostIdr;
          h.costNative += totalCostIdr;
          h.lastBuyPrice = tx.price_per_unit > 0 ? tx.price_per_unit : totalCostIdr;
          if (isRdpu && totalCostIdr > 0) {
            h.rdpuLots.push({
              modalIdr: totalCostIdr,
              cagr: getRdpuCagr(tx),
              txDate: tx.tx_date
            });
          } else if (isBonds && totalCostIdr > 0) {
            const cPct = getBondCouponPct(tx);
            if (cPct !== null && cPct > 0) {
              h.bondCouponWeightedSum += totalCostIdr * cPct;
              h.bondCouponModalSum += totalCostIdr;
            }
            const mat = getBondMaturity(tx);
            if (mat) h.bondMaturity = mat;
          }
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
        if ((isBtc || isSahamId || isUsEquity || isRdpu || isBonds) && isSellToCash(tx)) {
          withdrawnToCashIdr += netProceedsIdr;
        }
        if (isRdpu) {
          const estValAtSell = h.rdpuLots.reduce(
            (acc, lot) => acc + computeRdpuLotValue(lot.modalIdr, lot.cagr, lot.txDate, tx.tx_date),
            0
          );
          const sellNominal = toNum(tx.total_idr, 0);
          if (h.costIdr <= 0) {
            h.realizedPlIdr += netProceedsIdr;
            totalRealizedPlIdr += netProceedsIdr;
          } else if (isSellAllTag(tx) || estValAtSell <= 0 || sellNominal >= estValAtSell - 1) {
            const soldCost = h.costIdr;
            const realized = netProceedsIdr - soldCost;
            h.realizedPlIdr += realized;
            totalRealizedPlIdr += realized;
            h.qty = 0;
            h.costIdr = 0;
            h.costNative = 0;
            h.rdpuLots = [];
          } else {
            const ratio = Math.min(1, sellNominal / estValAtSell);
            const soldCost = h.costIdr * ratio;
            const realized = netProceedsIdr - soldCost;
            h.realizedPlIdr += realized;
            totalRealizedPlIdr += realized;
            h.costIdr = Math.max(0, h.costIdr - soldCost);
            h.costNative = h.costIdr;
            h.rdpuLots.forEach((lot) => {
              lot.modalIdr = Math.max(0, lot.modalIdr * (1 - ratio));
            });
            h.rdpuLots = h.rdpuLots.filter((lot) => lot.modalIdr > 0.5);
            if (h.costIdr <= 1) {
              h.qty = 0;
              h.costIdr = 0;
              h.costNative = 0;
              h.rdpuLots = [];
            }
          }
        } else if (isBonds) {
          const sellNominal = toNum(tx.total_idr, 0);
          const curMv = h.costIdr * (getBondPricePct(h.ticker) / 100);
          if (h.costIdr <= 0) {
            h.realizedPlIdr += netProceedsIdr;
            totalRealizedPlIdr += netProceedsIdr;
          } else if (isSellAllTag(tx) || curMv <= 0 || sellNominal >= curMv - 1) {
            const soldCost = h.costIdr;
            const realized = netProceedsIdr - soldCost;
            h.realizedPlIdr += realized;
            totalRealizedPlIdr += realized;
            h.qty = 0;
            h.costIdr = 0;
            h.costNative = 0;
            h.bondCouponWeightedSum = 0;
            h.bondCouponModalSum = 0;
          } else {
            const ratio = Math.min(1, sellNominal / curMv);
            const soldCost = h.costIdr * ratio;
            const realized = netProceedsIdr - soldCost;
            h.realizedPlIdr += realized;
            totalRealizedPlIdr += realized;
            h.costIdr = Math.max(0, h.costIdr - soldCost);
            h.costNative = h.costIdr;
            h.bondCouponWeightedSum *= (1 - ratio);
            h.bondCouponModalSum *= (1 - ratio);
            if (h.costIdr <= 1) {
              h.qty = 0;
              h.costIdr = 0;
              h.costNative = 0;
              h.bondCouponWeightedSum = 0;
              h.bondCouponModalSum = 0;
            }
          }
        } else if (cfg.subGroup === 'idr_fund') {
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
        if ((isUsEquity || isBonds) && isToCash(tx)) {
          withdrawnToCashIdr += divIdr;
        }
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
    let anyIdxLivePrice = false;
    let anyUsLivePrice = false;

    holdingsMap.forEach((h) => {
      const isActive = cfg.subGroup === 'idr_fund' ? h.costIdr > 0 : h.qty > 1e-10;
      if (!isActive) return;

      const manualVal = (isBtc || isRdpu || isBonds) ? null : getManualPrice(cfg.name, h.ticker);
      let avgPrice = 0;
      let currentPrice = 0;
      let marketValueIdr = 0;
      let marketValueUsd = null;
      let hasManualPrice = manualVal !== null;
      let hasLivePrice = false;
      let rdpuMeta = null;
      let bondMeta = null;

      if (cfg.group === 'saham_id') {
        const shares = h.qty * 100;
        avgPrice = shares > 0 ? h.costIdr / shares : 0;
        const liveIdx = getIdxLivePrice(h.ticker);
        if (liveIdx !== null) {
          currentPrice = liveIdx;
          hasLivePrice = true;
          hasManualPrice = false;
          anyIdxLivePrice = true;
        } else {
          currentPrice = hasManualPrice ? manualVal : avgPrice;
        }
        marketValueIdr = shares * currentPrice;
      } else if (cfg.group === 'us_equity') {
        avgPrice = h.qty > 0 ? h.costNative / h.qty : 0;
        const liveUs = getUsLivePrice(h.ticker);
        if (liveUs !== null) {
          currentPrice = liveUs;
          hasLivePrice = true;
          hasManualPrice = false;
          anyUsLivePrice = true;
        } else {
          currentPrice = hasManualPrice ? manualVal : avgPrice;
        }
        marketValueUsd = h.qty * currentPrice;
        marketValueIdr = marketValueUsd * effectiveUsdRate;
      } else if (cfg.group === 'unit_idr') {
        avgPrice = h.qty > 0 ? h.costIdr / h.qty : 0;
        if (isBtc) {
          currentPrice = btcLivePrice !== null ? btcLivePrice : avgPrice;
          hasLivePrice = btcLivePrice !== null;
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
      } else if (isRdpu) {
        const rawCagrValue = h.rdpuLots.reduce(
          (acc, lot) => acc + computeRdpuLotValue(lot.modalIdr, lot.cagr, lot.txDate, todayIso),
          0
        );
        const weightedCagr = h.costIdr > 0
          ? h.rdpuLots.reduce((acc, lot) => acc + (lot.modalIdr * lot.cagr), 0) / h.costIdr
          : RDPU_DEFAULT_CAGR;
        const calib = getRdpuCalibration(h.ticker);
        avgPrice = h.costIdr;
        if (calib) {
          marketValueIdr = Math.max(0, rawCagrValue + (Number(calib.offsetIdr) || 0));
          hasManualPrice = true;
        } else {
          marketValueIdr = rawCagrValue;
          hasManualPrice = false;
        }
        currentPrice = marketValueIdr;
        rdpuMeta = {
          avgCagr: Math.round(weightedCagr * 100) / 100,
          cagrEstimateIdr: Math.round(rawCagrValue),
          isCalibrated: Boolean(calib),
          calibratedDate: calib ? calib.dateIso : null
        };
      } else if (isBonds) {
        const pricePct = getBondPricePct(h.ticker);
        const isCustomPct = hasCustomBondPricePct(h.ticker);
        avgPrice = h.costIdr;
        marketValueIdr = h.costIdr * (pricePct / 100);
        currentPrice = marketValueIdr;
        hasManualPrice = isCustomPct;
        const avgCouponPct = h.bondCouponModalSum > 0
          ? Math.round((h.bondCouponWeightedSum / h.bondCouponModalSum) * 100) / 100
          : null;
        const estMonthlyNetCouponIdr = avgCouponPct ? computeMonthlyNetCoupon(h.costIdr, avgCouponPct) : 0;
        bondMeta = {
          pricePct,
          isCustomPct,
          avgCouponPct,
          maturity: h.bondMaturity || '',
          estMonthlyNetCouponIdr
        };
      } else {
        // Dana Darurat & custom funds: manualVal represents current market valuation in Rp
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
        hasLivePrice,
        hasManualPrice,
        marketValueIdr: Math.round(marketValueIdr),
        marketValueUsd,
        unrealizedPlIdr: Math.round(unrealizedPlIdr),
        unrealizedPlPct,
        realizedPlIdr: Math.round(h.realizedPlIdr),
        dividendIdr: Math.round(h.dividendIdr),
        effectiveUsdRate,
        rdpuMeta,
        bondMeta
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
    const rdnDividendBonus = (isSahamId || isUsEquity || isBonds) ? totalDividendIdr : 0;
    const rawAvailableBalanceIdr = Math.round(allocatedIdr - totalModalIdr + totalRealizedPlIdr + rdnDividendBonus - withdrawnToCashIdr);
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
      livePriceUsed: isBtc ? (btcLivePrice !== null) : (isSahamId ? anyIdxLivePrice : (isUsEquity ? anyUsLivePrice : false)),
      btcMarket: isBtc ? getBtcMarketState() : null,
      idxMarket: isSahamId ? getIdxMarketState() : null,
      usMarket: isUsEquity ? getUsMarketState() : null,
      rdpuSip: isRdpu ? getRdpuSipConfig() : null,
      rdpuSipDue: isRdpu ? isRdpuSipDue() : false,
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
    loadRdpuExtras();
    loadBondExtras();
    hydrateRdpuSipFromEntries();
    loadBtcPriceCache();
    startBtcAutoRefresh();
    loadIdxPriceCache();
    startIdxAutoRefresh();
    loadUsPriceCache();
    startUsAutoRefresh();
  }

  // Export clean public API
  global.AssetJournalStore = {
    ASSET_CONFIGS,
    SUPPORTED_ASSET_NAMES,
    IDX_POPULAR_STOCKS,
    getIdxStockName,
    US_POPULAR_ETFS,
    US_POPULAR_STOCKS,
    getUsTickerName,
    RDPU_POPULAR_PRODUCTS,
    RDPU_DEFAULT_CAGR,
    BONDS_POPULAR_SERIES,
    init,
    getAssetConfig,
    isSupportedAssetName,
    getTodayIso,
    isSellToCash,
    isToCash,
    isSellAllTag,
    getRdpuCagr,
    buildRdpuNote,
    daysBetweenIso,
    computeRdpuLotValue,
    getRdpuCalibration,
    setRdpuCalibration,
    getRdpuSipConfig,
    saveRdpuSipConfig,
    isRdpuSipDue,
    executeRdpuSipForCurrentMonth,
    getBondCouponPct,
    getBondMaturity,
    buildBondNote,
    computeMonthlyNetCoupon,
    getBondPricePct,
    hasCustomBondPricePct,
    setBondPricePct,
    stripInternalTags,
    attachSellDestinationTag,
    fetchBtcIdrPrice,
    getBtcMarketState,
    fetchIdxStockPrice,
    fetchIdxPricesForAsset,
    getIdxLivePrice,
    getIdxMarketState,
    fetchUsStockPrice,
    fetchUsPricesForAsset,
    getUsLivePrice,
    getUsMarketState,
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

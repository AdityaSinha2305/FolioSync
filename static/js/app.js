async function syncAmfiCatalogAdmin(btnEl = null) {
  if (getCurrentUserRole() !== 'admin') {
    toast('Admin role required to sync AMFI DB.', 'error');
    return;
  }
  const origText = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Syncing AMFI…';
  }
  try {
    const res = await directApi('/api/market/catalog/sync', { method: 'POST' });
    toast(`Cached ${res.mutualFunds || 0} AMFI mutual funds into database!`);
  } catch (err) {
    toast(err.message || 'Could not sync AMFI catalog.', 'error');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = origText || 'Sync AMFI DB';
    }
  }
}

function getCurrentUserRole() {
  try {
    return (window.__FS_USER_ROLE || localStorage.getItem('foliosync_user_role_v1') || 'user').toLowerCase();
  } catch (e) { return 'user'; }
}


// =========================================================================
// CONSTANTS & STATE
// =========================================================================
const LIAB_TYPES = ['Education Loan', 'Home Loan', 'Car Loan', 'Personal Loan', 'Credit Card', 'Other'];
const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DEFAULT_ASSET_TYPES = ['FD', 'PF', 'EPF', 'PPF', 'NPS', 'Bank Account', 'Emergency Fund', 'Gold / SGB', 'Bonds', 'Real Estate', 'Crypto'];
const RETIREMENT_TYPES = ['PF', 'EPF', 'PPF', 'NPS', 'PPF/EPF'];

function getSampleState() {
  return getEmptyState();
}

function getEmptyState() {
  return {
    isSample: false,
    compactFormat: false,
    projYears: 5,
    customAssetTypes: [],
    stocks: [],
    mutualFunds: [],
    otherAssets: [],
    goals: [],
    autoExtractYearly: true,
    incomeStrategies: [],
    insurances: [],
    liabilities: [],
    taxProfile: { salary: 0, fdInterest: 0, savingsInterest: 0, otherIncome: 0, ageGroup: 'under60', ded80C: 0, dedNps: 0, ded80D: 0, ded80E: 0, ded24b: 0, dedHra: 0 },
    monthlyManual: {},
    monthlyOverride: {},
    yearlyData: [{ year: new Date().getFullYear(), mf: 0, stocks: 0, sip: 0, fd: 0, emergency: 0, retirement: 0, other: 0 }],
    journal: [],
    netWorthHistory: []
  };
}

let state = getEmptyState();
let currentTab = 'overview';
let currentAssetFilter = 'ALL';
let expandedYears = new Set([2026]);
let currentLiabFilter = 'ALL';
let yearlyChartMode = 'years';
const charts = {};

const DB_SCHEMA_VERSION = '1.1.0';
const SNAPSHOTS_KEY = 'foliosync_snapshots_v1';
const MAX_SNAPSHOTS = 5;

function countStateRecords(st) {
  const s = st || state;
  return {
    stocks: (s.stocks || []).length,
    mutualFunds: (s.mutualFunds || []).length,
    otherAssets: (s.otherAssets || []).length,
    goals: (s.goals || []).length,
    incomeStrategies: (s.incomeStrategies || []).length,
    insurances: (s.insurances || []).length,
    liabilities: (s.liabilities || []).length,
    yearlyData: (s.yearlyData || []).length,
    monthlyManual: Object.keys(s.monthlyManual || {}).length,
    monthlyOverride: Object.keys(s.monthlyOverride || {}).length,
    journal: (s.journal || []).length,
    customAssetTypes: (s.customAssetTypes || []).length,
    netWorthHistory: (s.netWorthHistory || []).length
  };
}

function totalStateRecords(st) {
  return Object.values(countStateRecords(st)).reduce((a, b) => a + b, 0);
}

// Versioned JSON Database Envelope (ready for future PostgreSQL/Supabase/SQLite migration)
function buildDbEnvelope(st = state) {
  return {
    app: 'FolioSync',
    schemaVersion: DB_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    recordCounts: countStateRecords(st),
    settings: {
      isSample: Boolean(st.isSample),
      compactFormat: Boolean(st.compactFormat),
      projYears: Number(st.projYears) || 5,
      autoExtractYearly: st.autoExtractYearly !== false
    },
    collections: {
      customAssetTypes: st.customAssetTypes || [],
      stocks: st.stocks || [],
      mutualFunds: st.mutualFunds || [],
      otherAssets: st.otherAssets || [],
      goals: st.goals || [],
      incomeStrategies: st.incomeStrategies || [],
      insurances: st.insurances || [],
      liabilities: st.liabilities || [],
      taxProfile: st.taxProfile || {},
      yearlyData: st.yearlyData || [],
      monthlyManual: st.monthlyManual || {},
      monthlyOverride: st.monthlyOverride || {},
      journal: st.journal || [],
      netWorthHistory: st.netWorthHistory || []
    }
  };
}

function unpackDbEnvelope(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw.collections && typeof raw.collections === 'object' ? raw.collections : raw;
  if (!Array.isArray(src.stocks) && !Array.isArray(src.mutualFunds) && !Array.isArray(src.otherAssets)) return null;
  const base = getEmptyState();
  const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : raw;
  return {
    ...base,
    isSample: Boolean(s.isSample),
    compactFormat: Boolean(s.compactFormat),
    projYears: Number(s.projYears) || 5,
    autoExtractYearly: s.autoExtractYearly !== false,
    customAssetTypes: Array.isArray(src.customAssetTypes) ? src.customAssetTypes : [],
    stocks: Array.isArray(src.stocks) ? src.stocks : [],
    mutualFunds: Array.isArray(src.mutualFunds) ? src.mutualFunds : [],
    otherAssets: Array.isArray(src.otherAssets) ? src.otherAssets : [],
    goals: Array.isArray(src.goals) ? src.goals : [],
    incomeStrategies: Array.isArray(src.incomeStrategies) ? src.incomeStrategies : [],
    insurances: Array.isArray(src.insurances) ? src.insurances : [],
    liabilities: Array.isArray(src.liabilities) ? src.liabilities : [],
    taxProfile: src.taxProfile && typeof src.taxProfile === 'object' ? { ...base.taxProfile, ...src.taxProfile } : base.taxProfile,
    yearlyData: Array.isArray(src.yearlyData) && src.yearlyData.length ? src.yearlyData : base.yearlyData,
    monthlyManual: src.monthlyManual && typeof src.monthlyManual === 'object' ? src.monthlyManual : {},
    monthlyOverride: src.monthlyOverride && typeof src.monthlyOverride === 'object' ? src.monthlyOverride : {},
    journal: Array.isArray(src.journal) ? src.journal : [],
    netWorthHistory: Array.isArray(src.netWorthHistory) ? src.netWorthHistory : []
  };
}

function getDatabaseSchemaDoc() {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'FolioSync Persistent Database Schema',
    schemaVersion: DB_SCHEMA_VERSION,
    description: 'Versioned database contract for FolioSync. Each collection maps cleanly to a relational SQL table (PostgreSQL/SQLite/Supabase) or NoSQL collection (MongoDB/Firestore).',
    primaryKeyConvention: 'id (string UUID/slug) per record; year (integer) for yearlyData; ym (YYYY-MM) for monthlyManual',
    collections: {
      customAssetTypes: { type: 'array<string>', notes: 'User-defined account/asset categories' },
      stocks: { type: 'array<object>', fields: { id: 'string PK', symbol: 'string', name: 'string', sector: 'string', qty: 'number', avgPrice: 'number', currentPrice: 'number', targetWeight: 'number (%)', nominee: 'string (optional)' } },
      mutualFunds: { type: 'array<object>', fields: { id: 'string PK', name: 'string', amc: 'string', category: 'string', investType: 'SIP|Lump Sum|Both', units: 'number', avgNav: 'number', currentNav: 'number', sip: 'number (monthly INR)', lumpsum: 'number (one-time INR)', startDate: 'YYYY-MM-DD (optional)', autoEstimateSip: 'boolean (optional)', folioNo: 'string (optional)', nominee: 'string (optional)' } },
      otherAssets: { type: 'array<object>', fields: { id: 'string PK', name: 'string', institution: 'string', type: 'string (FD/EPF/PPF/NPS/Bank/Custom)', principal: 'number', currentValue: 'number', rate: 'number (% p.a.)', startDate: 'YYYY-MM-DD', maturityDate: 'YYYY-MM-DD', tag: 'string', folioNo: 'string (optional)', nominee: 'string (optional)' } },
      goals: { type: 'array<object>', fields: { id: 'string PK', name: 'string', category: 'string', targetAmount: 'number', currentAmount: 'number', linkedType: 'string FK->assetType|MANUAL|RETIREMENT', monthlyContribution: 'number', targetYear: 'integer', expectedReturn: 'number (%)' } },
      incomeStrategies: { type: 'array<object>', fields: { id: 'string PK', name: 'string', effectiveFrom: 'YYYY-MM', monthlyIncome: 'number', expensePct: 'number', savePct: 'number', investPct: 'number', notes: 'string' } },
      insurances: { type: 'array<object>', fields: { id: 'string PK', name: 'string', type: 'string (Health/Term/Life/Vehicle/etc.)', policyNo: 'string', holder: 'string', member: 'string', purchaseDate: 'YYYY-MM-DD', monthlyPremium: 'number', nominee: 'string (optional)' } },
      liabilities: { type: 'array<object>', fields: { id: 'string PK', name: 'string', lender: 'string', type: 'string', principal: 'number', outstanding: 'number', rate: 'number (% p.a.)', emi: 'number', remainingMonths: 'integer', taxTag: 'string (80E/24b/None)' } },
      taxProfile: { type: 'object (singleton)', fields: { salary: 'number', fdInterest: 'number', savingsInterest: 'number', otherIncome: 'number', ageGroup: 'under60|60to79|80plus', ded80C: 'number', dedNps: 'number', ded80D: 'number', ded80E: 'number', ded24b: 'number', dedHra: 'number' } },
      yearlyData: { type: 'array<object>', fields: { year: 'integer PK', mf: 'number', stocks: 'number', sip: 'number', fd: 'number', emergency: 'number', retirement: 'number', other: 'number' } },
      monthlyManual: { type: 'map<YYYY-MM, object>', fields: { mf: 'number', stocks: 'number', sip: 'number', fd: 'number', emergency: 'number', retirement: 'number', other: 'number' } },
      journal: { type: 'array<object>', fields: { id: 'string PK', date: 'YYYY-MM-DD', action: 'BUY|SELL|SIP|MF|PF|DEPOSIT|EMERGENCY', asset: 'string', qty: 'number', price: 'number', total: 'number', notes: 'string' } },
      netWorthHistory: { type: 'array<object>', fields: { ym: 'YYYY-MM PK', totalAssets: 'number', totalLiabilities: 'number', netWorth: 'number', updatedAt: 'ISO-8601' } }
    }
  };
}

function loadSnapshots() {
  try {
    const raw = localStorage.getItem(SNAPSHOTS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

function saveSnapshots(list) {
  try { localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(list.slice(0, MAX_SNAPSHOTS))); } catch (e) {}
}

function createSafetySnapshot(reason = 'Manual Snapshot', srcState = state) {
  const envelope = buildDbEnvelope(srcState);
  const snap = {
    id: genId('snap'),
    createdAt: envelope.updatedAt,
    reason,
    totalRecords: totalStateRecords(srcState),
    envelope
  };
  const list = [snap, ...loadSnapshots()].slice(0, MAX_SNAPSHOTS);
  saveSnapshots(list);
  renderSnapshotHistory();
  return snap;
}

function restoreSnapshotById(snapId) {
  const snap = loadSnapshots().find(s => s.id === snapId);
  if (!snap) { toast('Snapshot not found.', 'error'); return; }
  const restored = unpackDbEnvelope(snap.envelope);
  if (!restored) { toast('Snapshot data could not be read.', 'error'); return; }
  state = restored;
  saveState();
  renderAll();
  toast(`Restored snapshot: ${snap.reason}`);
}

function renderSnapshotHistory() {
  const box = document.getElementById('snapshotHistoryBox');
  if (!box) return;
  const list = loadSnapshots();
  if (!list.length) {
    box.innerHTML = `<div class="text-[11px] text-slate-400">No snapshots yet. One is auto-saved before any reset or import.</div>`;
    return;
  }
  box.innerHTML = `<div class="text-[11px] font-semibold text-slate-600 mb-1">Recovery Snapshots (${list.length}/${MAX_SNAPSHOTS})</div>` +
    list.map(s => {
      const dt = new Date(s.createdAt);
      const label = Number.isNaN(dt.getTime()) ? s.createdAt : dt.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
      return `
        <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
          <div class="min-w-0">
            <div class="text-[11px] font-semibold text-slate-700 truncate">${escapeHtml(s.reason)}</div>
            <div class="text-[10px] text-slate-400">${escapeHtml(label)} · ${s.totalRecords} records</div>
          </div>
          <button type="button" data-restore-snap="${escapeHtml(s.id)}" class="shrink-0 text-[10px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2 py-1 rounded">Restore</button>
        </div>
      `;
    }).join('');
}

function downloadJson(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

function exportJsonDatabase() {
  const today = new Date().toISOString().slice(0, 10);
  downloadJson(`foliosync_db_${today}.json`, buildDbEnvelope(state));
  toast('Exported persistent JSON database');
}

function downloadDatabaseSchema() {
  downloadJson(`foliosync_schema_v${DB_SCHEMA_VERSION}.json`, getDatabaseSchemaDoc());
  toast('Downloaded DB Schema blueprint (JSON)');
}

function handleJsonDbImport(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    let raw;
    try { raw = JSON.parse(String(ev.target.result || '')); }
    catch (e) { toast('Invalid JSON file.', 'error'); return; }
    const restored = unpackDbEnvelope(raw);
    if (!restored) { toast('Unrecognized JSON format. Upload a FolioSync JSON DB export.', 'error'); return; }
    const counts = Object.entries(countStateRecords(restored));
    const total = counts.reduce((a, [, n]) => a + n, 0);
    const versionTag = raw.schemaVersion ? `Schema v${raw.schemaVersion}` : 'Legacy JSON State';
    const gridHtml = counts.map(([k, n]) => `
      <div class="flex items-center justify-between px-3 py-1.5 rounded-lg ${n > 0 ? 'bg-indigo-50 border border-indigo-100' : 'bg-slate-50 border border-slate-100'}">
        <span class="text-xs font-medium text-slate-700">${escapeHtml(k)}</span>
        <span class="text-xs font-bold tabular-nums ${n > 0 ? 'text-indigo-700' : 'text-slate-400'}">${n}</span>
      </div>
    `).join('');
    openModal('Restore JSON Database', `
      <div class="space-y-4 text-xs">
        <div class="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
          <div>
            <div class="font-semibold text-slate-900">${escapeHtml(file.name)}</div>
            <div class="text-slate-500 mt-0.5">${escapeHtml(versionTag)} · ${total} total records</div>
          </div>
          <span class="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 font-semibold">Verified</span>
        </div>
        <div class="grid grid-cols-2 gap-1.5">${gridHtml}</div>
        <div class="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
          A safety snapshot of your current data will be saved automatically before restoring.
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
          <button type="button" id="confirmRestoreJsonBtn" class="px-4 py-2 rounded-lg text-white bg-indigo-600 hover:bg-indigo-700 font-semibold">Restore JSON Database</button>
        </div>
      </div>
    `, () => {
      document.getElementById('confirmRestoreJsonBtn').addEventListener('click', () => {
        createSafetySnapshot('Before JSON Restore', state);
        state = restored;
        saveState();
        closeModal();
        renderAll();
        toast(`Restored JSON database (${total} records)`);
      });
    });
  };
  reader.readAsText(file);
}

// Automated Monthly Net Worth History recorder (1 compact point per YYYY-MM)
function recordMonthlyNetWorth() {
  try {
    if (typeof calcTotals !== 'function' || typeof getTotalLiabilities !== 'function') return;
    const t = calcTotals();
    const totalAssets = Math.round(t.totalValue || 0);
    const totalLiabilities = Math.round(getTotalLiabilities() || 0);
    const netWorth = totalAssets - totalLiabilities;
    if (totalAssets === 0 && totalLiabilities === 0 && !(state.netWorthHistory || []).length) return;
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (!Array.isArray(state.netWorthHistory)) state.netWorthHistory = [];
    const existing = state.netWorthHistory.find(r => r.ym === ym);
    const entry = { ym, totalAssets, totalLiabilities, netWorth, updatedAt: now.toISOString() };
    if (existing) Object.assign(existing, entry);
    else state.netWorthHistory.push(entry);
    state.netWorthHistory.sort((a, b) => String(a.ym).localeCompare(String(b.ym)));
    if (state.netWorthHistory.length > 120) state.netWorthHistory = state.netWorthHistory.slice(-120);
  } catch (e) {}
}

// XIRR: True annualized money-weighted return (Newton-Raphson with bisection guard)
function calcXIRR(cashflows) {
  if (!Array.isArray(cashflows) || cashflows.length < 2) return null;
  const valid = cashflows
    .map(cf => ({ d: cf.date instanceof Date ? cf.date : new Date(cf.date), a: Number(cf.amount) || 0 }))
    .filter(cf => !Number.isNaN(cf.d.getTime()) && cf.a !== 0)
    .sort((a, b) => a.d - b.d);
  if (valid.length < 2) return null;
  const hasNeg = valid.some(c => c.a < 0);
  const hasPos = valid.some(c => c.a > 0);
  if (!hasNeg || !hasPos) return null;
  const t0 = valid[0].d.getTime();
  const totalDays = (valid[valid.length - 1].d.getTime() - t0) / 86400000;
  if (totalDays < 7) return null;

  const npv = r => valid.reduce((sum, c) => {
    const yrs = (c.d.getTime() - t0) / 31536000000;
    return sum + c.a / Math.pow(1 + r, yrs);
  }, 0);
  const dnpv = r => valid.reduce((sum, c) => {
    const yrs = (c.d.getTime() - t0) / 31536000000;
    return sum - (yrs * c.a) / Math.pow(1 + r, yrs + 1);
  }, 0);

  let rate = 0.12;
  for (let i = 0; i < 60; i++) {
    const f = npv(rate);
    if (Math.abs(f) < 1e-4) return Number.isFinite(rate) ? rate : null;
    const df = dnpv(rate);
    if (Math.abs(df) < 1e-9) break;
    const next = rate - f / df;
    if (!Number.isFinite(next) || next <= -0.99 || next > 5) break;
    if (Math.abs(next - rate) < 1e-6) return next;
    rate = next;
  }
  let lo = -0.95, hi = 3.0;
  let fLo = npv(lo), fHi = npv(hi);
  if (fLo * fHi > 0) return null;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-4 || (hi - lo) < 1e-6) return mid;
    if (fLo * fMid <= 0) { hi = mid; fHi = fMid; } else { lo = mid; fLo = fMid; }
  }
  return (lo + hi) / 2;
}

function computePortfolioXirr() {
  const flows = [];
  const today = new Date();
  const t = calcTotals();
  if (t.totalValue <= 0) return null;
  const seenAssetMonth = new Set();
  (state.journal || []).forEach(j => {
    if (!j.date || !j.total) return;
    const act = String(j.action || '').toUpperCase();
    const amt = Number(j.total) || 0;
    if (amt <= 0) return;
    seenAssetMonth.add(`${j.date.slice(0, 7)}_${(j.asset || '').toLowerCase()}`);
    if (act === 'SELL' || act === 'WITHDRAW') flows.push({ date: j.date, amount: amt });
    else flows.push({ date: j.date, amount: -amt });
  });
  (state.otherAssets || []).forEach(o => {
    if (!o.startDate || !(Number(o.principal) > 0)) return;
    if (seenAssetMonth.has(`${o.startDate.slice(0, 7)}_${(o.name || '').toLowerCase()}`)) return;
    flows.push({ date: o.startDate, amount: -Number(o.principal) });
  });
  (state.mutualFunds || []).forEach(m => {
    if (!m.startDate) return;
    if (Number(m.lumpsum) > 0 && !seenAssetMonth.has(`${m.startDate.slice(0, 7)}_${(m.name || '').toLowerCase()}`)) {
      flows.push({ date: m.startDate, amount: -Number(m.lumpsum) });
    }
    if (m.autoEstimateSip && Number(m.sip) > 0) {
      let [yy, mm] = m.startDate.slice(0, 7).split('-').map(Number);
      const curYm = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
      for (let step = 0; step < 240; step++) {
        const ym = `${yy}-${String(mm).padStart(2, '0')}`;
        if (ym > curYm) break;
        if (!seenAssetMonth.has(`${ym}_${(m.name || '').toLowerCase()}`)) flows.push({ date: `${ym}-05`, amount: -Number(m.sip) });
        mm++; if (mm > 12) { mm = 1; yy++; }
      }
    }
  });
  flows.push({ date: today, amount: t.totalValue });
  return calcXIRR(flows);
}

function computeMfXirr() {
  const flows = [];
  const today = new Date();
  const t = calcTotals();
  if (t.mfValue <= 0) return null;
  const seen = new Set();
  (state.journal || []).forEach(j => {
    const act = String(j.action || '').toUpperCase();
    if (!j.date || !(Number(j.total) > 0)) return;
    if (act === 'SIP' || act === 'MF') {
      seen.add(`${j.date.slice(0, 7)}_${(j.asset || '').toLowerCase()}`);
      flows.push({ date: j.date, amount: -Number(j.total) });
    }
  });
  (state.mutualFunds || []).forEach(m => {
    if (!m.startDate) return;
    if (Number(m.lumpsum) > 0 && !seen.has(`${m.startDate.slice(0, 7)}_${(m.name || '').toLowerCase()}`)) {
      flows.push({ date: m.startDate, amount: -Number(m.lumpsum) });
    }
    if (m.autoEstimateSip && Number(m.sip) > 0) {
      let [yy, mm] = m.startDate.slice(0, 7).split('-').map(Number);
      const curYm = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
      for (let step = 0; step < 240; step++) {
        const ym = `${yy}-${String(mm).padStart(2, '0')}`;
        if (ym > curYm) break;
        if (!seen.has(`${ym}_${(m.name || '').toLowerCase()}`)) flows.push({ date: `${ym}-05`, amount: -Number(m.sip) });
        mm++; if (mm > 12) { mm = 1; yy++; }
      }
    }
  });
  flows.push({ date: today, amount: t.mfValue });
  return calcXIRR(flows);
}

function saveState() {
  recordMonthlyNetWorth();
}

function getAllAssetTypes() {
  return [...new Set([...DEFAULT_ASSET_TYPES, ...(state.customAssetTypes || [])])];
}

// =========================================================================
// FORMATTING HELPERS
// =========================================================================
function isPrivacyModeOn() {
  try { return localStorage.getItem('foliosync_privacy_mode_v1') === '1'; } catch (e) { return false; }
}

function setPrivacyMode(on) {
  try { localStorage.setItem('foliosync_privacy_mode_v1', on ? '1' : '0'); } catch (e) {}
  document.body.classList.toggle('foliosync-privacy-on', Boolean(on));
  renderAll();
}

function fmtINR(val, forceExact = false) {
  if (isPrivacyModeOn()) return '₹•••••';
  const n = Number(val) || 0;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (state.compactFormat && !forceExact) {
    if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)}Cr`;
    if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)}L`;
    if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)}k`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

function fmtINRCompact(val) {
  if (isPrivacyModeOn()) return '₹•••';
  const n = Number(val) || 0;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(0)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

function fmtPct(val, showPlus = true) {
  const n = Number(val) || 0;
  return `${showPlus && n > 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function genId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function toast(msg, type = 'success') {
  const wrap = document.getElementById('toastContainer');
  const el = document.createElement('div');
  const colors = type === 'error' ? 'bg-rose-600 text-white' : type === 'info' ? 'bg-slate-900 text-white' : 'bg-emerald-600 text-white';
  el.className = `pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-lg transition-all duration-300 ${colors}`;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(8px)'; setTimeout(() => el.remove(), 300); }, 2800);
}

// =========================================================================
// CALCULATIONS
// =========================================================================
function getBucketKey(assetType) {
  if (assetType === 'FD') return 'FD';
  if (RETIREMENT_TYPES.includes(assetType)) return 'Retirement';
  if (assetType === 'Emergency Fund') return 'Emergency Fund';
  if (assetType === 'Bank Account' || assetType === 'Cash') return 'Bank & Cash';
  if (assetType === 'Gold / SGB' || assetType === 'Gold') return 'Gold / SGB';
  return 'Other / Custom';
}

function calcTotals() {
  const stockInvested = state.stocks.reduce((a, s) => a + s.qty * s.avgPrice, 0);
  const stockValue = state.stocks.reduce((a, s) => a + s.qty * s.currentPrice, 0);
  const mfInvested = state.mutualFunds.reduce((a, m) => a + m.units * m.avgNav, 0);
  const mfValue = state.mutualFunds.reduce((a, m) => a + m.units * m.currentNav, 0);
  const monthlySip = state.mutualFunds.reduce((a, m) => a + (Number(m.sip) || 0), 0);

  const buckets = {
    'FD': [0, 0],
    'Retirement': [0, 0],
    'Emergency Fund': [0, 0],
    'Bank & Cash': [0, 0],
    'Gold / SGB': [0, 0],
    'Other / Custom': [0, 0]
  };
  let otherInvested = 0, otherValue = 0;
  state.otherAssets.forEach(o => {
    const p = Number(o.principal) || 0;
    const v = Number(o.currentValue) || 0;
    otherInvested += p;
    otherValue += v;
    const k = getBucketKey(o.type);
    buckets[k][0] += p;
    buckets[k][1] += v;
  });

  const totalInvested = stockInvested + mfInvested + otherInvested;
  const totalValue = stockValue + mfValue + otherValue;
  const totalPnL = totalValue - totalInvested;
  const totalPnLPct = totalInvested > 0 ? (totalPnL / totalInvested) * 100 : 0;

  const weightedReturn = totalValue > 0
    ? (stockValue * 0.13 + mfValue * 0.12 + buckets['FD'][1] * 0.072 + buckets['Retirement'][1] * 0.082 + buckets['Emergency Fund'][1] * 0.055 + buckets['Bank & Cash'][1] * 0.035 + buckets['Gold / SGB'][1] * 0.08 + buckets['Other / Custom'][1] * 0.08) / totalValue
    : 0.10;

  return {
    stockInvested, stockValue,
    mfInvested, mfValue, monthlySip,
    otherInvested, otherValue, buckets,
    totalInvested, totalValue, totalPnL, totalPnLPct,
    weightedReturn
  };
}

function getLinkedBalance(linkedType, manualVal) {
  if (!linkedType || linkedType === 'MANUAL') return Number(manualVal) || 0;
  const t = calcTotals();
  if (linkedType === 'STOCKS') return t.stockValue;
  if (linkedType === 'MF') return t.mfValue;
  if (linkedType === 'FD') return t.buckets['FD'][1];
  if (linkedType === 'RETIREMENT') return t.buckets['Retirement'][1];
  return state.otherAssets
    .filter(a => a.type === linkedType)
    .reduce((sum, a) => sum + (Number(a.currentValue) || 0), 0);
}

const GOAL_INF_ON_KEY = 'foliosync_goal_inf_on';
const GOAL_INF_PCT_KEY = 'foliosync_goal_inf_pct';
const LAST_BACKUP_KEY = 'foliosync_last_backup_at';
let backupBannerDismissed = false;

function getGoalInflationPrefs() {
  let enabled = false;
  let rate = 6;
  try {
    enabled = localStorage.getItem(GOAL_INF_ON_KEY) === '1';
    const r = Number(localStorage.getItem(GOAL_INF_PCT_KEY));
    if (Number.isFinite(r) && r >= 0 && r <= 20) rate = r;
  } catch (e) {}
  return { enabled, rate };
}

function calcGoalMetrics(g) {
  const inf = getGoalInflationPrefs();
  const current = getLinkedBalance(g.linkedType, g.currentAmount);
  const baseTarget = Math.max(1, Number(g.targetAmount) || 1);
  const nowYear = new Date().getFullYear();
  const yearsLeft = Math.max(0.5, (Number(g.targetYear) || nowYear) - nowYear);
  const target = inf.enabled ? Math.round(baseTarget * Math.pow(1 + inf.rate / 100, yearsLeft)) : baseTarget;
  const pct = Math.min(100, (current / target) * 100);
  const months = Math.round(yearsLeft * 12);
  const rMonthly = (Number(g.expectedReturn) || 0) / 100 / 12;
  const pmt = Number(g.monthlyContribution) || 0;

  const fvCurrent = current * Math.pow(1 + rMonthly, months);
  const fvSip = rMonthly > 0 ? pmt * ((Math.pow(1 + rMonthly, months) - 1) / rMonthly) : pmt * months;
  const projected = fvCurrent + fvSip;
  const gap = target - projected;

  // Required monthly saving to hit target
  const remaining = Math.max(0, target - fvCurrent);
  const reqMonthly = months > 0
    ? (rMonthly > 0 ? remaining / ((Math.pow(1 + rMonthly, months) - 1) / rMonthly) : remaining / months)
    : 0;

  return { current, baseTarget, target, inflationOn: inf.enabled, inflationRate: inf.rate, pct, yearsLeft, projected, gap, reqMonthly, onTrack: projected >= target };
}

function calcFdMaturity(asset) {
  if (!asset.startDate || !asset.maturityDate || !asset.rate || ['Bank Account', 'Cash', 'Emergency Fund', 'Gold / SGB', 'Real Estate', 'Crypto'].includes(asset.type)) {
    return Number(asset.currentValue) || Number(asset.principal) || 0;
  }
  const start = new Date(asset.startDate);
  const end = new Date(asset.maturityDate);
  const years = Math.max(0, (end - start) / (1000 * 60 * 60 * 24 * 365.25));
  const n = asset.type === 'FD' ? 4 : 1;
  return (Number(asset.principal) || 0) * Math.pow(1 + (Number(asset.rate) / 100) / n, n * years);
}

function calcDaysToMaturity(dateStr) {
  if (!dateStr) return null;
  return Math.ceil((new Date(dateStr) - new Date()) / (1000 * 60 * 60 * 24));
}

function calcAlignment(newCash = 0, tolerance = 2) {
  const currentStockTotal = state.stocks.reduce((a, s) => a + s.qty * s.currentPrice, 0);
  const targetPool = currentStockTotal + Math.max(0, Number(newCash) || 0);
  const totalTargetWeight = state.stocks.reduce((a, s) => a + (Number(s.targetWeight) || 0), 0);

  const rows = state.stocks.map(s => {
    const value = s.qty * s.currentPrice;
    const currentWeight = currentStockTotal > 0 ? (value / currentStockTotal) * 100 : 0;
    const targetWeight = Number(s.targetWeight) || 0;
    const drift = currentWeight - targetWeight;
    const idealValue = targetPool * (targetWeight / 100);
    const diffValue = idealValue - value;
    const sharesDiff = s.currentPrice > 0 ? Math.round(diffValue / s.currentPrice) : 0;

    let signal = 'HOLD';
    if (drift <= -tolerance || (newCash > 0 && sharesDiff > 0)) signal = 'BUY';
    else if (drift >= tolerance) signal = 'SELL';

    if (signal === 'BUY' && sharesDiff <= 0 && newCash <= 0) signal = 'HOLD';
    if (signal === 'SELL' && sharesDiff >= 0) signal = 'HOLD';

    return {
      ...s, value, currentWeight, targetWeight, drift, idealValue, diffValue,
      sharesToTrade: signal === 'HOLD' ? 0 : sharesDiff,
      orderValue: signal === 'HOLD' ? 0 : Math.abs(sharesDiff * s.currentPrice),
      signal
    };
  });

  return { currentStockTotal, targetPool, totalTargetWeight, rows };
}

// =========================================================================
// CHART HELPER & NAVIGATION
// =========================================================================
function renderChart(id, config) {
  const canvas = document.getElementById(id);
  if (!canvas) return;
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(canvas.getContext('2d'), config);
}

const TAB_TITLES = {
  overview: 'Portfolio Overview',
  stocks: 'Stock Portfolio',
  mf: 'Mutual Funds & SIPs',
  assets: 'Accounts & Flexible Assets (PF, EPF, PPF, NPS, FD)',
  income: 'Income Distribution & Strategy',
  goals: 'Financial Goals Planner',
  yearly: 'Year-Wise & Month-Wise Split',
  align: 'Buy / Sell Alignment Planner',
  insurance: 'Insurance Policies',
  liabilities: 'Liabilities & Loans',
  tax: 'Income Tax Planner (FY 2026-27)',
  journal: 'Transaction Journal & CSV Sync'
};

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  const panel = document.getElementById(`tab-${tab}`);
  if (panel) panel.classList.remove('hidden');

  document.querySelectorAll('#sidebarNav .nav-item, #mobileNav .mobile-nav-item, #mobileDrawerNav .nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  const drawer = document.getElementById('mobileDrawerOverlay');
  if (drawer) drawer.classList.add('hidden');
  const titleEl = document.getElementById('pageTitle');
  if (titleEl) titleEl.textContent = TAB_TITLES[tab] || 'FolioSync';
  renderAll();
  if (tab === 'income') {
    setTimeout(() => { try { renderIncome(); } catch (e) {} }, 0);
  }
}

function updateBadges() {
  const badge = document.getElementById('dataModeBadge');
  const mobileBadge = document.getElementById('mobileModeBadge');
  const fmtBtn = document.getElementById('toggleFormatBtn');
  const mobFmtBtn = document.getElementById('mobileToggleFormatBtn');

  if (fmtBtn) fmtBtn.textContent = state.compactFormat ? 'Compact (L/Cr)' : 'Exact (₹)';
  if (mobFmtBtn) mobFmtBtn.textContent = state.compactFormat ? 'L/Cr' : '₹';

  // Cleanly remove top mode / sync pills from view
  if (badge) badge.remove();
  if (mobileBadge) mobileBadge.remove();
}

function safeRender(name, fn) {
  try {
    fn();
  } catch (err) {
    console.error(`[FolioSync] Render error in ${name}:`, err);
  }
}

function refreshIcons() { if (window.lucide) lucide.createIcons(); }

function renderAll() {
  safeRender('badges', updateBadges);
  safeRender('overview', renderOverview);
  safeRender('stocks', renderStocks);
  safeRender('mutualFunds', renderMutualFunds);
  safeRender('otherAssets', renderOtherAssets);
  safeRender('income', renderIncome);
  safeRender('goals', renderGoals);
  safeRender('yearly', renderYearly);
  safeRender('alignment', renderAlignment);
  safeRender('insurance', renderInsurance);
  safeRender('liabilities', renderLiabilities);
  safeRender('tax', renderTax);
  safeRender('journal', renderJournal);
  safeRender('icons', () => { if (window.lucide) lucide.createIcons(); });
}

// =========================================================================
// RENDER: OVERVIEW
// =========================================================================

// =========================================================================
// PROTECTION & NOMINEE READINESS AUDIT + BACKUP REMINDER + FAMILY PDF
// =========================================================================
function recordBackupTimestamp() {
  try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch (e) {}
  renderBackupStatus();
}

function getBackupDaysAgo() {
  try {
    const raw = localStorage.getItem(LAST_BACKUP_KEY);
    if (!raw) return null;
    const ms = Date.now() - new Date(raw).getTime();
    return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 86400000)) : null;
  } catch (e) { return null; }
}

function renderBackupStatus() {
  const days = getBackupDaysAgo();
  const statusEl = document.getElementById('lastBackupStatus');
  if (statusEl) {
    statusEl.textContent = days === null
      ? 'No backup downloaded in this browser yet.'
      : days === 0
        ? 'Last backup: today'
        : `Last backup: ${days} day${days === 1 ? '' : 's'} ago`;
  }
  const banner = document.getElementById('backupReminderBanner');
  const textEl = document.getElementById('backupReminderText');
  const hasData = (state.stocks.length + state.mutualFunds.length + state.otherAssets.length + (state.insurances || []).length) > 0;
  if (banner && textEl) {
    const needsReminder = hasData && !backupBannerDismissed && (days === null || days >= 30);
    banner.classList.toggle('hidden', !needsReminder);
    if (needsReminder) {
      textEl.textContent = days === null
        ? 'Backup reminder: Download a safe off-site copy (SQL + CSV) of your portfolio.'
        : `Backup reminder: It has been ${days} days since your last backup.`;
    }
  }
}

async function downloadSqlBackup() {
  if (typeof getDirectToken !== 'function' || !getDirectToken()) {
    toast('Sign in to download SQL backup.', 'error');
    return false;
  }
  try {
    const res = await fetch('/api/backup/sql', {
      headers: { Authorization: `Bearer ${getDirectToken()}` },
      cache: 'no-store'
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const today = new Date().toISOString().slice(0, 10);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `foliosync_sql_backup_${today}.sql`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    recordBackupTimestamp();
    return true;
  } catch (e) {
    toast(`SQL backup failed: ${e.message}`, 'error');
    return false;
  }
}

async function downloadBackupBundle() {
  exportPortfolioCsv();
  const ok = await downloadSqlBackup();
  recordBackupTimestamp();
  toast(ok ? 'Downloaded SQL + CSV backup bundle!' : 'CSV exported (SQL backup unavailable).');
}

function renderReadinessAudit() {
  const grid = document.getElementById('readinessAuditGrid');
  const missBox = document.getElementById('readinessMissingBox');
  if (!grid || !missBox) return;

  // 1. Emergency Runway
  const emergencyBal = (state.otherAssets || [])
    .filter(o => String(o.type || '').toLowerCase().includes('emergency') || String(o.tag || '').toLowerCase().includes('emergency'))
    .reduce((sum, o) => sum + (Number(o.currentValue) || Number(o.principal) || 0), 0);
  const strategies = [...(state.incomeStrategies || [])].sort((a, b) => String(b.effectiveFrom || '').localeCompare(String(a.effectiveFrom || '')));
  const activeStrat = strategies[0] || null;
  const monthlyExpense = activeStrat ? ((Number(activeStrat.monthlyIncome) || 0) * ((Number(activeStrat.expensePct) || 0) / 100)) : 0;
  const runwayMonths = monthlyExpense > 0 ? (emergencyBal / monthlyExpense) : null;
  const runwayCls = runwayMonths === null ? 'text-slate-600' : runwayMonths >= 6 ? 'text-emerald-600' : runwayMonths >= 3 ? 'text-amber-600' : 'text-rose-600';
  const runwayNote = runwayMonths === null
    ? 'Add monthly income strategy to compute'
    : runwayMonths >= 6 ? 'Healthy (target 6+ mo)' : runwayMonths >= 3 ? 'Build toward 6 months' : 'Urgent: below 3 months';

  // 2. Nominee Coverage
  const nomineeItems = [
    ...(state.stocks || []).map(x => ({ kind: 'Stock', name: x.symbol, nominee: (x.nominee || '').trim() })),
    ...(state.mutualFunds || []).map(x => ({ kind: 'MF', name: x.name, nominee: (x.nominee || '').trim() })),
    ...(state.otherAssets || []).map(x => ({ kind: 'Asset', name: x.name, nominee: (x.nominee || '').trim() })),
    ...(state.insurances || []).map(x => ({ kind: 'Insurance', name: x.name, nominee: (x.nominee || '').trim() })),
  ];
  const withNom = nomineeItems.filter(x => Boolean(x.nominee)).length;
  const missingNom = nomineeItems.filter(x => !x.nominee);
  const nomPct = nomineeItems.length ? Math.round((withNom / nomineeItems.length) * 100) : 100;
  const nomCls = nomPct === 100 ? 'text-emerald-600' : nomPct >= 50 ? 'text-amber-600' : 'text-rose-600';

  // 3. Insurance Protection
  const ins = state.insurances || [];
  const healthCount = ins.filter(p => /health|mediclaim|critical/i.test(p.type || '')).length;
  const termCount = ins.filter(p => /term|life/i.test(p.type || '')).length;
  const annualPrem = ins.reduce((s, p) => s + (Number(p.monthlyPremium) || 0) * 12, 0);

  grid.innerHTML = `
    <div class="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <div class="text-[11px] font-semibold uppercase text-slate-500">Emergency Runway</div>
      <div class="text-xl font-bold mt-1 tabular-nums ${runwayCls}">${runwayMonths === null ? '—' : `${runwayMonths.toFixed(1)} mo`}</div>
      <div class="text-[11px] text-slate-500 mt-1">${fmtINR(emergencyBal)} · ${runwayNote}</div>
    </div>
    <div class="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <div class="text-[11px] font-semibold uppercase text-slate-500">Nominee Coverage</div>
      <div class="text-xl font-bold mt-1 tabular-nums ${nomCls}">${withNom} / ${nomineeItems.length} <span class="text-xs font-semibold">(${nomPct}%)</span></div>
      <div class="text-[11px] text-slate-500 mt-1">${missingNom.length ? `${missingNom.length} item${missingNom.length === 1 ? '' : 's'} missing nominee` : 'All tracked items have nominees'}</div>
    </div>
    <div class="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <div class="text-[11px] font-semibold uppercase text-slate-500">Insurance Policies</div>
      <div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${ins.length} <span class="text-xs font-medium text-slate-500">(${healthCount} Health · ${termCount} Term/Life)</span></div>
      <div class="text-[11px] text-slate-500 mt-1">Annual premium: ${fmtINR(annualPrem)}</div>
    </div>
  `;

  if (missingNom.length > 0) {
    const sample = missingNom.slice(0, 6).map(x => `${escapeHtml(x.kind)}: ${escapeHtml(x.name)}`).join(', ');
    const extra = missingNom.length > 6 ? ` +${missingNom.length - 6} more` : '';
    missBox.classList.remove('hidden');
    missBox.innerHTML = `<strong>Missing Nominee:</strong> ${sample}${extra}`;
  } else {
    missBox.classList.add('hidden');
  }
  renderBackupStatus();
}

function openFamilyInventoryPrint() {
  const t = calcTotals();
  const totalDebt = getTotalLiabilities();
  const today = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const row = (cells) => `<tr>${cells.map(c => `<td>${escapeHtml(c || '—')}</td>`).join('')}</tr>`;
  const stockRows = (state.stocks || []).map(s => row([s.symbol, s.name, String(s.qty), fmtINR(s.qty * s.currentPrice), s.nominee])).join('') || '<tr><td colspan="5">None recorded</td></tr>';
  const mfRows = (state.mutualFunds || []).map(m => row([m.name, m.amc, m.folioNo, fmtINR(m.units * m.currentNav), m.nominee])).join('') || '<tr><td colspan="5">None recorded</td></tr>';
  const assetRows = (state.otherAssets || []).map(o => row([o.name, o.type, o.institution, o.folioNo, fmtINR(o.currentValue || o.principal), o.maturityDate, o.nominee])).join('') || '<tr><td colspan="7">None recorded</td></tr>';
  const insRows = (state.insurances || []).map(p => row([p.name, p.type, p.policyNo, p.holder, fmtINR((Number(p.monthlyPremium) || 0) * 12) + '/yr', p.nominee])).join('') || '<tr><td colspan="6">None recorded</td></tr>';
  const liabRows = (state.liabilities || []).map(l => row([l.name, l.lender, l.type, fmtINR(l.outstanding), fmtINR(l.emi) + '/mo'])).join('') || '<tr><td colspan="5">None recorded</td></tr>';

  const doc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>FolioSync Family Inventory (${today})</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 28px; font-size: 12px; line-height: 1.45; }
    h1 { margin: 0 0 4px; font-size: 20px; }
    h2 { margin: 22px 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 4px; }
    .meta { color: #64748b; font-size: 11px; margin-bottom: 16px; }
    .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi small { display: block; color: #64748b; font-size: 10px; text-transform: uppercase; }
    .kpi strong { font-size: 16px; }
    table { width: 100%; border-collapse: collapse; margin-top: 4px; font-size: 11px; }
    th, td { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; font-weight: 600; color: #334155; }
    .note { margin-top: 22px; font-size: 10px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 8px; }
    @media print { body { margin: 14px; } button { display: none; } }
  </style>
</head>
<body>
  <div style="display:flex;justify-content:space-between;align-items:center;">
    <div>
      <h1>FolioSync — Family Financial Inventory</h1>
      <div class="meta">Generated on ${escapeHtml(today)} · Strictly confidential · Contains no passwords, PINs, or login credentials</div>
    </div>
    <button onclick="window.print()" style="padding:8px 14px;background:#0f172a;color:#fff;border:0;border-radius:6px;cursor:pointer;font-weight:600;">Print / Save PDF</button>
  </div>
  <div class="kpis">
    <div class="kpi"><small>Total Assets</small><strong>${escapeHtml(fmtINR(t.totalValue))}</strong></div>
    <div class="kpi"><small>Total Liabilities</small><strong>${escapeHtml(fmtINR(totalDebt))}</strong></div>
    <div class="kpi"><small>Net Worth</small><strong>${escapeHtml(fmtINR(t.totalValue - totalDebt))}</strong></div>
  </div>
  <h2>Stocks / Demat Holdings</h2>
  <table><thead><tr><th>Symbol</th><th>Company</th><th>Qty</th><th>Current Value</th><th>Nominee</th></tr></thead><tbody>${stockRows}</tbody></table>
  <h2>Mutual Funds</h2>
  <table><thead><tr><th>Fund</th><th>AMC</th><th>Folio No.</th><th>Current Value</th><th>Nominee</th></tr></thead><tbody>${mfRows}</tbody></table>
  <h2>Bank / FD / EPF / PPF / NPS &amp; Other Assets</h2>
  <table><thead><tr><th>Account</th><th>Type</th><th>Institution</th><th>Folio / Acc No.</th><th>Value</th><th>Maturity</th><th>Nominee</th></tr></thead><tbody>${assetRows}</tbody></table>
  <h2>Insurance Policies</h2>
  <table><thead><tr><th>Policy</th><th>Type</th><th>Policy No.</th><th>Holder</th><th>Annual Premium</th><th>Nominee</th></tr></thead><tbody>${insRows}</tbody></table>
  <h2>Loans &amp; Liabilities</h2>
  <table><thead><tr><th>Loan</th><th>Lender</th><th>Type</th><th>Outstanding</th><th>EMI</th></tr></thead><tbody>${liabRows}</tbody></table>
  <div class="note">Store printed or PDF copies securely (e.g. encrypted drive or family safe). Passwords, OTPs, and PINs are intentionally excluded from this document.</div>
</body>
</html>`;
  const w = window.open('', '_blank', 'width=960,height=720');
  if (!w) { toast('Allow pop-ups to open the printable Family Inventory PDF.', 'error'); return; }
  w.document.open();
  w.document.write(doc);
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 250);
}

function renderOverview() {
  const t = calcTotals();
  const isEmpty = state.stocks.length === 0 && state.mutualFunds.length === 0 && state.otherAssets.length === 0;
  document.getElementById('overviewEmptyBanner').classList.toggle('hidden', !isEmpty);

  const pnlColor = t.totalPnL >= 0 ? 'text-emerald-600' : 'text-rose-600';
  const pnlBg = t.totalPnL >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700';

  document.getElementById('overviewKpis').innerHTML = `
    <div class="card p-5">
      <div class="flex items-center justify-between text-xs font-medium text-slate-500"><span>Total Save & Invested</span><i data-lucide="piggy-bank" class="w-4 h-4 text-slate-400"></i></div>
      <div class="text-2xl font-bold text-slate-900 mt-2 tabular-nums">${fmtINR(t.totalInvested)}</div>
      <div class="text-xs text-slate-500 mt-1">Active SIP: <span class="font-semibold text-slate-700">${fmtINR(t.monthlySip)}/mo</span></div>
    </div>
    <div class="card p-5">
      <div class="flex items-center justify-between text-xs font-medium text-slate-500"><span>Total Gain / Loss</span><i data-lucide="activity" class="w-4 h-4 text-slate-400"></i></div>
      <div class="text-2xl font-bold ${pnlColor} mt-2 tabular-nums">${t.totalPnL >= 0 ? '+' : ''}${fmtINR(t.totalPnL)}</div>
      <div class="mt-1 flex flex-wrap items-center gap-1.5"><span class="inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-full ${pnlBg} tabular-nums">${fmtPct(t.totalPnLPct)} overall</span>${(() => { const xr = computePortfolioXirr(); return xr !== null ? `<span class="inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 tabular-nums" title="Money-weighted annualized return from dated cashflows">XIRR ${(xr * 100).toFixed(1)}%</span>` : ''; })()}</div>
    </div>
    <div class="card p-5">
      <div class="flex items-center justify-between text-xs font-medium text-slate-500"><span>Total Net Worth</span><i data-lucide="wallet" class="w-4 h-4 text-slate-400"></i></div>
      <div class="text-2xl font-bold text-slate-900 mt-2 tabular-nums">${fmtINR(t.totalValue - getTotalLiabilities())}</div>
      <div class="text-xs text-slate-500 mt-1">net assets (${fmtINR(t.totalValue)}) − net debt (${fmtINR(getTotalLiabilities())})</div>
    </div>
    <div class="card p-5">
      <div class="flex items-center justify-between text-xs font-medium text-slate-500"><span>Goals On Track</span><i data-lucide="target" class="w-4 h-4 text-slate-400"></i></div>
      <div class="text-2xl font-bold text-indigo-600 mt-2 tabular-nums">${state.goals.filter(g => calcGoalMetrics(g).onTrack).length} / ${state.goals.length}</div>
      <div class="text-xs text-slate-500 mt-1">Est. blended yield: ${(t.weightedReturn * 100).toFixed(1)}%</div>
    </div>
  `;

  const classes = [
    { label: 'Stocks', inv: t.stockInvested, val: t.stockValue, color: '#4f46e5', tab: 'stocks' },
    { label: 'Mutual Funds', inv: t.mfInvested, val: t.mfValue, color: '#7c3aed', tab: 'mf' },
    { label: 'PF / EPF / PPF / NPS', inv: t.buckets['Retirement'][0], val: t.buckets['Retirement'][1], color: '#0d9488', tab: 'assets' },
    { label: 'Fixed Deposits', inv: t.buckets['FD'][0], val: t.buckets['FD'][1], color: '#d97706', tab: 'assets' },
    { label: 'Emergency Fund', inv: t.buckets['Emergency Fund'][0], val: t.buckets['Emergency Fund'][1], color: '#10b981', tab: 'assets' },
    { label: 'Bank & Cash', inv: t.buckets['Bank & Cash'][0], val: t.buckets['Bank & Cash'][1], color: '#0284c7', tab: 'assets' },
    { label: 'Gold / SGB', inv: t.buckets['Gold / SGB'][0], val: t.buckets['Gold / SGB'][1], color: '#eab308', tab: 'assets' },
    { label: 'Other / Custom', inv: t.buckets['Other / Custom'][0], val: t.buckets['Other / Custom'][1], color: '#64748b', tab: 'assets' }
  ];

  document.getElementById('overviewBreakdownBody').innerHTML = classes.filter(c => c.val > 0 || c.inv > 0 || ['Stocks','Mutual Funds','Fixed Deposits','PF / EPF / PPF / NPS'].includes(c.label)).map(c => {
    const gain = c.val - c.inv;
    const pct = c.inv > 0 ? (gain / c.inv) * 100 : 0;
    const share = t.totalValue > 0 ? (c.val / t.totalValue) * 100 : 0;
    return `
      <tr class="hover:bg-slate-50/80 transition-colors cursor-pointer" data-goto-tab="${c.tab}">
        <td class="py-2.5 pr-3"><div class="flex items-center gap-2.5"><span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${c.color}"></span><span class="font-semibold text-slate-900">${c.label}</span></div></td>
        <td class="py-2.5 px-2 text-right tabular-nums text-slate-600">${fmtINR(c.inv)}</td>
        <td class="py-2.5 px-2 text-right tabular-nums font-semibold text-slate-900">${fmtINR(c.val)}</td>
        <td class="py-2.5 px-2 text-right tabular-nums font-medium ${gain >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${gain >= 0 ? '+' : ''}${fmtINR(gain)} <span class="text-[11px] opacity-80">(${fmtPct(pct)})</span></td>
        <td class="py-2.5 pl-2 text-right tabular-nums text-slate-700 font-medium">${share.toFixed(1)}%</td>
      </tr>
    `;
  }).join('');

  const nonZero = classes.filter(c => c.val > 0);
  renderChart('assetDonutChart', {
    type: 'doughnut',
    data: {
      labels: nonZero.length ? nonZero.map(c => c.label) : ['No Assets'],
      datasets: [{ data: nonZero.length ? nonZero.map(c => c.val) : [1], backgroundColor: nonZero.length ? nonZero.map(c => c.color) : ['#e2e8f0'], borderWidth: 2, borderColor: '#fff' }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '64%',
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => nonZero.length ? ` ${ctx.label}: ${fmtINR(ctx.parsed)} (${((ctx.parsed / t.totalValue) * 100).toFixed(1)}%)` : ' Add holdings' } }
      }
    }
  });

  document.getElementById('assetLegend').innerHTML = nonZero.map(c => `
    <div class="flex items-center justify-between gap-1.5">
      <span class="flex items-center gap-1.5 truncate text-slate-600"><span class="w-2 h-2 rounded-full shrink-0" style="background:${c.color}"></span><span class="truncate">${c.label}</span></span>
      <span class="font-semibold text-slate-900 tabular-nums">${t.totalValue > 0 ? ((c.val / t.totalValue) * 100).toFixed(1) : '0.0'}%</span>
    </div>
  `).join('') || '<span class="text-slate-400 col-span-2">No assets added yet.</span>';

  // Projection Chart
  const years = state.projYears || 5;
  const labels = [], projVals = [], contribVals = [];
  const monthlyRate = t.weightedReturn / 12;
  let runningVal = t.totalValue, runningContrib = t.totalInvested;
  const startYear = new Date().getFullYear();

  for (let y = 0; y <= years; y++) {
    labels.push(`${startYear + y}`);
    projVals.push(Math.round(runningVal));
    contribVals.push(Math.round(runningContrib));
    for (let m = 0; m < 12; m++) {
      runningVal = runningVal * (1 + monthlyRate) + t.monthlySip;
      runningContrib += t.monthlySip;
    }
  }

  document.querySelectorAll('#projHorizonBtns button').forEach(btn => {
    const active = Number(btn.dataset.years) === years;
    btn.className = active ? 'px-2.5 py-1 text-xs font-semibold rounded-md bg-white text-slate-900 shadow-sm' : 'px-2.5 py-1 text-xs font-semibold rounded-md text-slate-600 hover:text-slate-900';
  });

  renderChart('growthLineChart', {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'Projected Value', data: projVals, borderColor: '#4f46e5', backgroundColor: 'rgba(79,70,229,0.08)', fill: true, tension: 0.35, borderWidth: 2.5, pointRadius: 3 },
        { label: 'Contributions', data: contribVals, borderColor: '#94a3b8', borderDash: [5, 5], fill: false, tension: 0.2, borderWidth: 2, pointRadius: 2 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'top', align: 'end', labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${fmtINR(ctx.parsed.y)}` } } },
      scales: { y: { grid: { color: '#f1f5f9' }, ticks: { font: { size: 11 }, callback: v => v >= 1e7 ? `${(v/1e7).toFixed(1)}Cr` : v >= 1e5 ? `${(v/1e5).toFixed(0)}L` : `₹${v}` } }, x: { grid: { display: false }, ticks: { font: { size: 11 } } } }
    }
  });

  document.getElementById('projSummaryText').textContent = `Assuming ${(t.weightedReturn * 100).toFixed(1)}% blended return + ${fmtINR(t.monthlySip)}/mo SIP`;
  document.getElementById('projEndValueText').textContent = `${years}Y Est.: ${fmtINR(projVals[projVals.length - 1] || 0)}`;

  // Goals preview
  document.getElementById('overviewGoalsPreview').innerHTML = state.goals.slice(0, 3).map(g => {
    const m = calcGoalMetrics(g);
    return `
      <div class="space-y-1">
        <div class="flex justify-between text-xs">
          <span class="font-semibold text-slate-800 truncate pr-2">${escapeHtml(g.name)}</span>
          <span class="font-bold tabular-nums ${m.onTrack ? 'text-emerald-600' : 'text-amber-600'}">${m.pct.toFixed(0)}%</span>
        </div>
        <div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
          <div class="h-full rounded-full ${m.onTrack ? 'bg-emerald-500' : 'bg-amber-500'}" style="width:${m.pct}%"></div>
        </div>
      </div>
    `;
  }).join('') || '<p class="text-xs text-slate-400">No goals set yet.</p>';

  // Stock Alerts
  const alerts = [...calcAlignment(0, 2).rows].filter(r => r.signal !== 'HOLD').sort((a, b) => Math.abs(b.drift) - Math.abs(a.drift)).slice(0, 3);
  // Render Monthly Net Worth History line chart (always render at least current month point)
  recordMonthlyNetWorth();
  const totalDebtNow = getTotalLiabilities();
  const curNetWorthNow = Math.round((t.totalValue || 0) - totalDebtNow);
  const curAssetsNow = Math.round(t.totalValue || 0);
  const nowObj = new Date();
  const curYmLabel = `${nowObj.getFullYear()}-${String(nowObj.getMonth() + 1).padStart(2, '0')}`;
  let nwHist = (state.netWorthHistory || []).slice().sort((a, b) => String(a.ym).localeCompare(String(b.ym)));
  if (!nwHist.length) {
    nwHist = [{ ym: curYmLabel, totalAssets: curAssetsNow, totalLiabilities: Math.round(totalDebtNow), netWorth: curNetWorthNow }];
  }
  const nwBadge = document.getElementById('nwHistoryBadge');
  if (nwBadge) nwBadge.textContent = `${nwHist.length} mo recorded`;
  renderChart('netWorthHistoryChart', {
    type: 'line',
    data: {
      labels: nwHist.map(r => r.ym),
      datasets: [
        { label: 'Net Worth', data: nwHist.map(r => Number(r.netWorth) || 0), borderColor: '#4f46e5', backgroundColor: 'rgba(79,70,229,0.12)', fill: true, tension: 0.35, pointRadius: nwHist.length > 1 ? 3.5 : 6, pointHoverRadius: 7 },
        { label: 'Total Assets', data: nwHist.map(r => Number(r.totalAssets) || 0), borderColor: '#10b981', borderDash: [4, 4], tension: 0.35, pointRadius: nwHist.length > 1 ? 2.5 : 5, pointHoverRadius: 6 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${fmtINR(ctx.parsed.y)}` } } },
      scales: { y: { beginAtZero: true, ticks: { callback: v => fmtINRCompact(v) }, grid: { color: '#f1f5f9' } }, x: { grid: { display: false } } }
    }
  });

  document.getElementById('overviewAlignmentAlerts').innerHTML = alerts.length
    ? alerts.map(a => `
        <div class="flex items-center justify-between p-2 rounded-lg border ${a.signal === 'BUY' ? 'bg-emerald-50/60 border-emerald-200/70' : 'bg-rose-50/60 border-rose-200/70'}">
          <div><div class="text-xs font-bold text-slate-900">${escapeHtml(a.symbol)}</div><div class="text-[11px] text-slate-600">Cur ${a.currentWeight.toFixed(1)}% vs Tgt ${a.targetWeight.toFixed(1)}%</div></div>
          <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${a.signal === 'BUY' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">${a.signal === 'BUY' ? `BUY +${Math.abs(a.sharesToTrade)}` : `TRIM -${Math.abs(a.sharesToTrade)}`}</span>
        </div>
      `).join('')
    : `<div class="p-3 text-center rounded-lg bg-slate-50 text-xs text-slate-500">${state.stocks.length ? 'All stocks within ±2% drift.' : 'Add stocks for alignment signals.'}</div>`;
  renderReadinessAudit();
  refreshIcons();
}

// =========================================================================
// RENDER: STOCKS TAB
// =========================================================================
function renderStocks() {
  const t = calcTotals();
  const pnl = t.stockValue - t.stockInvested;
  const pnlPct = t.stockInvested > 0 ? (pnl / t.stockInvested) * 100 : 0;
  const sectors = [...new Set(state.stocks.map(s => s.sector))].sort();

  document.getElementById('stocksKpis').innerHTML = `
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Stock Value</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(t.stockValue)}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Invested Capital</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(t.stockInvested)}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Unrealized P&L</div><div class="text-xl font-bold mt-1 tabular-nums ${pnl >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${pnl >= 0 ? '+' : ''}${fmtINR(pnl)} (${fmtPct(pnlPct)})</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Diversification</div><div class="text-xl font-bold text-slate-900 mt-1">${state.stocks.length} <span class="text-xs font-medium text-slate-500">stocks / ${sectors.length} sectors</span></div></div>
  `;

  const sectorSel = document.getElementById('stockSectorFilter');
  const prevSector = sectorSel.value || 'ALL';
  sectorSel.innerHTML = `<option value="ALL">All Sectors</option>` + sectors.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
  if (sectors.includes(prevSector)) sectorSel.value = prevSector;

  const q = (document.getElementById('stockSearch').value || '').trim().toLowerCase();
  const sf = sectorSel.value;
  const sigf = document.getElementById('stockSignalFilter').value;

  const filtered = calcAlignment(0, 2).rows.filter(s => {
    if (q && !s.symbol.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) return false;
    if (sf !== 'ALL' && s.sector !== sf) return false;
    if (sigf !== 'ALL' && s.signal !== sigf) return false;
    return true;
  });

  document.getElementById('stocksTableBody').innerHTML = filtered.length
    ? filtered.map(s => {
        const inv = s.qty * s.avgPrice;
        const gain = s.value - inv;
        const gainPct = inv > 0 ? (gain / inv) * 100 : 0;
        const badgeCls = s.signal === 'BUY' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : s.signal === 'SELL' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-100 text-slate-600 border-slate-200';
        return `
          <tr class="hover:bg-slate-50/80 transition-colors">
            <td class="py-3 pr-3"><div class="font-bold text-slate-900">${escapeHtml(s.symbol)}</div><div class="text-[11px] text-slate-500 truncate max-w-[160px]">${escapeHtml(s.name)} · ${escapeHtml(s.sector)}</div>${s.nominee ? `<div class="text-[10px] text-slate-400">Nom: ${escapeHtml(s.nominee)}</div>` : ''}</td>
            <td class="py-3 px-2 text-right tabular-nums font-medium text-slate-700">${s.qty}</td>
            <td class="py-3 px-2 text-right tabular-nums text-slate-600">${fmtINR(s.avgPrice, true)}</td>
            <td class="py-3 px-2 text-right tabular-nums font-semibold text-slate-900">${fmtINR(s.currentPrice, true)}</td>
            <td class="py-3 px-2 text-right tabular-nums font-semibold text-slate-900">${fmtINR(s.value)}</td>
            <td class="py-3 px-2 text-right tabular-nums font-medium ${gain >= 0 ? 'text-emerald-600' : 'text-rose-600'}"><div>${gain >= 0 ? '+' : ''}${fmtINR(gain)}</div><div class="text-[10px]">${fmtPct(gainPct)}</div></td>
            <td class="py-3 px-2 text-right tabular-nums"><div class="font-semibold text-slate-900">${s.currentWeight.toFixed(1)}%</div><div class="text-[10px] text-slate-500">Tgt ${s.targetWeight.toFixed(1)}%</div></td>
            <td class="py-3 px-2 text-center"><span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeCls}">${s.signal}</span></td>
            <td class="py-3 pl-2 text-right whitespace-nowrap">
              <button data-edit-stock="${s.id}" class="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md" title="Edit Stock"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button>
              <button data-delete-stock="${s.id}" class="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md" title="Delete Stock"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></button>
            </td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="9" class="py-8 text-center text-slate-400">No stocks match your filter. Click "+ Add Stock" to get started.</td></tr>`;

  const secMap = {};
  state.stocks.forEach(s => { secMap[s.sector] = (secMap[s.sector] || 0) + s.qty * s.currentPrice; });
  const secLabels = Object.keys(secMap).sort((a, b) => secMap[b] - secMap[a]);
  renderChart('sectorBarChart', {
    type: 'bar',
    data: { labels: secLabels.length ? secLabels : ['None'], datasets: [{ label: 'Sector %', data: secLabels.length ? secLabels.map(k => t.stockValue > 0 ? Number(((secMap[k] / t.stockValue) * 100).toFixed(1)) : 0) : [0], backgroundColor: '#4f46e5', borderRadius: 6, barThickness: 20 }] },
    options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${ctx.parsed.x}% of stocks` } } }, scales: { x: { grid: { color: '#f1f5f9' }, ticks: { callback: v => `${v}%`, font: { size: 11 } } }, y: { grid: { display: false }, ticks: { font: { size: 11 } } } } }
  });
  refreshIcons();
}

// =========================================================================
// RENDER: MUTUAL FUNDS TAB
// =========================================================================
function renderMutualFunds() {
  const t = calcTotals();
  const pnl = t.mfValue - t.mfInvested;
  const pnlPct = t.mfInvested > 0 ? (pnl / t.mfInvested) * 100 : 0;

  const totalLumpsum = state.mutualFunds.reduce((sum, m) => sum + (Number(m.lumpsum) || 0), 0);

  document.getElementById('mfKpis').innerHTML = `
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">MF Corpus</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(t.mfValue)}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Invested</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(t.mfInvested)}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Total P&L</div><div class="text-xl font-bold mt-1 tabular-nums ${pnl >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${pnl >= 0 ? '+' : ''}${fmtINR(pnl)} (${fmtPct(pnlPct)})</div>${(() => { const mx = computeMfXirr(); return mx !== null ? `<div class="text-[11px] font-semibold text-indigo-600 mt-0.5 tabular-nums">XIRR: ${(mx * 100).toFixed(1)}% p.a.</div>` : ''; })()}</div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">SIP / mo · Lump Sum</div><div class="text-lg font-bold text-violet-600 mt-1 tabular-nums">${fmtINR(t.monthlySip)} <span class="text-xs font-medium text-amber-700">/ ${fmtINR(totalLumpsum)}</span></div></div>
  `;

  const catFilter = document.getElementById('mfCategoryFilter').value || 'ALL';
  const filtered = state.mutualFunds.filter(m => catFilter === 'ALL' || m.category === catFilter);
  document.getElementById('mfCountLabel').textContent = `${filtered.length} fund${filtered.length === 1 ? '' : 's'}`;

  document.getElementById('mfTableBody').innerHTML = filtered.length
    ? filtered.map(m => {
        const inv = m.units * m.avgNav, val = m.units * m.currentNav, gain = val - inv, gainPct = inv > 0 ? (gain / inv) * 100 : 0;
        const mode = m.investType || (m.sip > 0 && m.lumpsum > 0 ? 'Both' : (m.lumpsum > 0 ? 'Lump Sum' : 'SIP'));
        return `
          <tr class="hover:bg-slate-50/80 transition-colors">
            <td class="py-3 pr-3"><div class="font-bold text-slate-900">${escapeHtml(m.name)}</div><div class="text-[11px] text-slate-500">${escapeHtml(m.amc)}</div>${(m.folioNo || m.nominee) ? `<div class="text-[10px] text-slate-400">${m.folioNo ? `Folio: ${escapeHtml(m.folioNo)}` : ''}${m.folioNo && m.nominee ? ' · ' : ''}${m.nominee ? `Nom: ${escapeHtml(m.nominee)}` : ''}</div>` : ''}</td>
            <td class="py-3 px-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-violet-50 text-violet-700">${escapeHtml(m.category)}</span></td>
            <td class="py-3 px-2 text-right tabular-nums text-slate-700">${m.units.toFixed(1)}</td>
            <td class="py-3 px-2 text-right tabular-nums"><span class="text-slate-500">₹${m.avgNav.toFixed(1)}</span> / <span class="font-semibold text-slate-900">₹${m.currentNav.toFixed(1)}</span></td>
            <td class="py-3 px-2 text-right tabular-nums font-semibold text-slate-900">${fmtINR(val)}</td>
            <td class="py-3 px-2 text-right tabular-nums font-medium ${gain >= 0 ? 'text-emerald-600' : 'text-rose-600'}"><div>${gain >= 0 ? '+' : ''}${fmtINR(gain)}</div><div class="text-[10px]">${fmtPct(gainPct)}</div></td>
            <td class="py-3 px-2 text-right tabular-nums">
              <span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold mb-0.5 ${mode === 'Lump Sum' ? 'bg-amber-50 text-amber-700' : mode === 'Both' ? 'bg-emerald-50 text-emerald-700' : 'bg-violet-50 text-violet-700'}">${escapeHtml(mode)}</span>
              ${m.sip > 0 ? `<div class="text-[11px] font-medium text-violet-700">SIP ${fmtINR(m.sip)}/mo</div>` : ''}
              ${m.lumpsum > 0 ? `<div class="text-[11px] font-medium text-amber-700">LS ${fmtINR(m.lumpsum)}</div>` : ''}
              ${!(m.sip > 0) && !(m.lumpsum > 0) ? '<div class="text-slate-400">—</div>' : ''}
              ${m.startDate ? `<div class="text-[10px] text-slate-400 mt-0.5">From ${escapeHtml(m.startDate)}${m.autoEstimateSip ? ' · Auto-SIP' : ''}</div>` : ''}
            </td>
            <td class="py-3 pl-2 text-right whitespace-nowrap">
              <button data-edit-mf="${m.id}" class="p-1.5 text-slate-500 hover:text-violet-600 hover:bg-violet-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button>
              <button data-delete-mf="${m.id}" class="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></button>
            </td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="8" class="py-8 text-center text-slate-400">No mutual funds found. Click "+ Add Mutual Fund" to add one.</td></tr>`;

  const catMap = {};
  state.mutualFunds.forEach(m => { catMap[m.category] = (catMap[m.category] || 0) + m.units * m.currentNav; });
  const catLabels = Object.keys(catMap);
  renderChart('mfCategoryChart', {
    type: 'doughnut',
    data: { labels: catLabels.length ? catLabels : ['No Funds'], datasets: [{ data: catLabels.length ? catLabels.map(k => catMap[k]) : [1], backgroundColor: ['#7c3aed', '#4f46e5', '#0d9488', '#d97706', '#0284c7'], borderWidth: 2, borderColor: '#fff' }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'right', labels: { boxWidth: 10, font: { size: 11 } } } } }
  });
  updateSipCalc();
}

let sipCalcMode = 'sip'; // 'sip' | 'lumpsum'

function initEnhancedSipCalc() {
  const monthlyInput = document.getElementById('sipCalcMonthly');
  if (!monthlyInput) return;
  const monthlyBlock = monthlyInput.closest('div');
  if (!monthlyBlock || !monthlyBlock.parentElement) return;
  const parent = monthlyBlock.parentElement;

  if (!document.getElementById('sipCalcModeBar')) {
    const modeBar = document.createElement('div');
    modeBar.id = 'sipCalcModeBar';
    modeBar.className = 'flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200 w-fit mb-3';
    modeBar.innerHTML = `
      <button type="button" data-sip-mode="sip" class="px-3 py-1 text-[11px] font-semibold rounded-md bg-white text-slate-900 shadow-sm transition-all">SIP</button>
      <button type="button" data-sip-mode="lumpsum" class="px-3 py-1 text-[11px] font-semibold rounded-md text-slate-600 hover:text-slate-900 transition-all">Lump Sum</button>
    `;
    parent.insertBefore(modeBar, monthlyBlock);
    modeBar.querySelectorAll('[data-sip-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        sipCalcMode = btn.dataset.sipMode;
        syncSipCalcModeUI();
        updateSipCalc();
      });
    });
  }

  if (!document.getElementById('sipCalcStepUpWrap')) {
    const stepWrap = document.createElement('div');
    stepWrap.id = 'sipCalcStepUpWrap';
    stepWrap.className = 'space-y-1';
    stepWrap.innerHTML = `
      <div class="flex justify-between text-xs">
        <span class="font-medium text-slate-600">Annual Step-Up</span>
        <span id="sipCalcStepUpVal" class="font-bold text-violet-700 tabular-nums">0%</span>
      </div>
      <input id="sipCalcStepUp" type="range" min="0" max="30" step="1" value="0" class="w-full accent-violet-600" />
    `;
    const yearsInput = document.getElementById('sipCalcYears');
    const yearsBlock = yearsInput ? yearsInput.closest('div') : null;
    if (yearsBlock && yearsBlock.nextSibling) {
      parent.insertBefore(stepWrap, yearsBlock.nextSibling);
    } else {
      parent.appendChild(stepWrap);
    }
  }

  syncSipCalcModeUI();
}

function syncSipCalcModeUI() {
  const bar = document.getElementById('sipCalcModeBar');
  if (bar) {
    bar.querySelectorAll('[data-sip-mode]').forEach(btn => {
      const active = btn.dataset.sipMode === sipCalcMode;
      btn.className = active
        ? 'px-3 py-1 text-[11px] font-semibold rounded-md bg-white text-slate-900 shadow-sm transition-all'
        : 'px-3 py-1 text-[11px] font-semibold rounded-md text-slate-600 hover:text-slate-900 transition-all';
    });
  }
  const stepWrap = document.getElementById('sipCalcStepUpWrap');
  if (stepWrap) {
    stepWrap.classList.toggle('hidden', sipCalcMode !== 'sip');
  }
  const monthlyInput = document.getElementById('sipCalcMonthly');
  if (monthlyInput) {
    const block = monthlyInput.closest('div');
    const labelSpan = block ? block.querySelector('span:first-child') : null;
    if (labelSpan) {
      labelSpan.textContent = sipCalcMode === 'lumpsum' ? 'Lump Sum Investment' : 'Monthly SIP';
    }
    if (sipCalcMode === 'lumpsum') {
      monthlyInput.max = '10000000';
      monthlyInput.step = '1000';
    } else {
      monthlyInput.max = '200000';
      monthlyInput.step = '500';
      if (Number(monthlyInput.value) > 200000) monthlyInput.value = '200000';
    }
  }
}

function updateSipCalc() {
  initEnhancedSipCalc();
  const monthlyEl = document.getElementById('sipCalcMonthly');
  const rateEl = document.getElementById('sipCalcRate');
  const yearsEl = document.getElementById('sipCalcYears');
  const stepEl = document.getElementById('sipCalcStepUp');
  if (!monthlyEl || !rateEl || !yearsEl) return;

  const p = Number(monthlyEl.value) || 0;
  const rAnnual = Number(rateEl.value) || 0;
  const years = Math.max(1, Number(yearsEl.value) || 1);
  const stepUpPct = stepEl ? (Number(stepEl.value) || 0) : 0;

  let inv = 0;
  let fv = 0;
  if (sipCalcMode === 'lumpsum') {
    inv = p;
    fv = p * Math.pow(1 + rAnnual / 100, years);
  } else {
    const i = rAnnual / 100 / 12;
    for (let y = 0; y < years; y++) {
      const mAmt = p * Math.pow(1 + stepUpPct / 100, y);
      for (let m = 0; m < 12; m++) {
        inv += mAmt;
        fv = (fv + mAmt) * (1 + i);
      }
    }
  }

  document.getElementById('sipCalcMonthlyVal').textContent = fmtINR(p, true);
  document.getElementById('sipCalcRateVal').textContent = `${rAnnual}%`;
  document.getElementById('sipCalcYearsVal').textContent = `${years} yr${years > 1 ? 's' : ''}`;
  const stepValEl = document.getElementById('sipCalcStepUpVal');
  if (stepValEl) stepValEl.textContent = `${stepUpPct}% / yr`;
  document.getElementById('sipCalcInvested').textContent = fmtINR(inv);
  document.getElementById('sipCalcGain').textContent = fmtINR(fv - inv);
  document.getElementById('sipCalcTotal').textContent = fmtINR(fv);
  refreshIcons();
}

// =========================================================================
// RENDER: ACCOUNTS & FLEXIBLE ASSETS (PF, EPF, PPF, NPS, FD, BANKS, CUSTOM)
// =========================================================================
function renderOtherAssets() {
  const t = calcTotals();
  document.getElementById('assetsKpis').innerHTML = `
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">PF / EPF / PPF / NPS</div><div class="text-xl font-bold text-teal-600 mt-1 tabular-nums">${fmtINR(t.buckets['Retirement'][1])}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Fixed Deposits</div><div class="text-xl font-bold text-amber-600 mt-1 tabular-nums">${fmtINR(t.buckets['FD'][1])}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Emergency & Banks</div><div class="text-xl font-bold text-sky-600 mt-1 tabular-nums">${fmtINR(t.buckets['Emergency Fund'][1] + t.buckets['Bank & Cash'][1])}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Gold & Custom</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(t.buckets['Gold / SGB'][1] + t.buckets['Other / Custom'][1])}</div></div>
  `;

  const usedTypes = [...new Set(state.otherAssets.map(a => a.type))];
  const pillTypes = ['ALL', ...usedTypes];
  if (!pillTypes.includes(currentAssetFilter)) currentAssetFilter = 'ALL';

  document.getElementById('assetTypePills').innerHTML = pillTypes.map(type => {
    const active = type === currentAssetFilter;
    return `<button data-type="${escapeHtml(type)}" class="px-3 py-1.5 rounded-lg text-xs font-semibold ${active ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">${type === 'ALL' ? 'All Accounts' : escapeHtml(type)}</button>`;
  }).join('');

  const filtered = state.otherAssets.filter(a => currentAssetFilter === 'ALL' || a.type === currentAssetFilter);

  const getTypeBadge = (type) => {
    if (type === 'FD') return 'bg-amber-50 text-amber-700';
    if (RETIREMENT_TYPES.includes(type)) return 'bg-teal-50 text-teal-700';
    if (type === 'Emergency Fund') return 'bg-emerald-50 text-emerald-700';
    if (type === 'Bank Account' || type === 'Cash') return 'bg-sky-50 text-sky-700';
    if (type === 'Gold / SGB') return 'bg-yellow-50 text-yellow-700';
    return 'bg-slate-100 text-slate-700';
  };

  document.getElementById('assetsTableBody').innerHTML = filtered.length
    ? filtered.map(a => {
        const matVal = calcFdMaturity(a);
        const days = calcDaysToMaturity(a.maturityDate);
        const matLabel = days === null
          ? `<span class="text-slate-500">${escapeHtml(a.tag || 'Open / Liquid')}</span>`
          : days < 0
          ? '<span class="text-rose-600 font-semibold">Matured</span>'
          : days <= 90
          ? `<span class="text-amber-600 font-semibold">${days}d left</span>`
          : `${a.maturityDate}`;
        return `
          <tr class="hover:bg-slate-50/80 transition-colors">
            <td class="py-3 pr-3"><div class="font-bold text-slate-900">${escapeHtml(a.name)}</div><div class="text-[11px] text-slate-500">${escapeHtml(a.institution || '—')}${a.tag ? ` · ${escapeHtml(a.tag)}` : ''}</div>${(a.folioNo || a.nominee) ? `<div class="text-[10px] text-slate-400">${a.folioNo ? `Ref: ${escapeHtml(a.folioNo)}` : ''}${a.folioNo && a.nominee ? ' · ' : ''}${a.nominee ? `Nom: ${escapeHtml(a.nominee)}` : ''}</div>` : ''}</td>
            <td class="py-3 px-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${getTypeBadge(a.type)}">${escapeHtml(a.type)}</span></td>
            <td class="py-3 px-2 text-right tabular-nums text-slate-600">${fmtINR(a.principal)}</td>
            <td class="py-3 px-2 text-right tabular-nums font-semibold text-slate-900">${fmtINR(a.currentValue)}</td>
            <td class="py-3 px-2 text-right tabular-nums text-slate-700">${a.rate ? `${a.rate}%` : '—'}</td>
            <td class="py-3 px-2 text-slate-600 whitespace-nowrap">${matLabel}</td>
            <td class="py-3 px-2 text-right tabular-nums font-semibold text-slate-900">${fmtINR(matVal)}</td>
            <td class="py-3 pl-2 text-right whitespace-nowrap">
              <button data-edit-asset="${a.id}" class="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button>
              <button data-delete-asset="${a.id}" class="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></button>
            </td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="8" class="py-8 text-center text-slate-400">No accounts yet. Click "+ Add Account / Asset" to add PF, EPF, PPF, NPS, FD, Bank Account, or any custom investment.</td></tr>`;
  refreshIcons();
}

// =========================================================================
// RENDER: GOALS PLANNER
// =========================================================================
function renderGoals() {
  const inf = getGoalInflationPrefs();
  const infChk = document.getElementById('goalInflationToggle');
  const infInp = document.getElementById('goalInflationRate');
  if (infChk) infChk.checked = inf.enabled;
  if (infInp) infInp.value = inf.rate;

  const totalTarget = state.goals.reduce((s, g) => s + calcGoalMetrics(g).target, 0);
  const totalCurrent = state.goals.reduce((s, g) => s + calcGoalMetrics(g).current, 0);
  const overallPct = totalTarget > 0 ? (totalCurrent / totalTarget) * 100 : 0;

  document.getElementById('goalsKpis').innerHTML = `
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">${inf.enabled ? `Future Target (${inf.rate}% inf.)` : 'Total Goal Target'}</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(totalTarget)}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Currently Allocated</div><div class="text-xl font-bold text-indigo-600 mt-1 tabular-nums">${fmtINR(totalCurrent)}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Overall Readiness</div><div class="text-xl font-bold text-emerald-600 mt-1 tabular-nums">${overallPct.toFixed(1)}% <span class="text-xs font-medium text-slate-500">(${state.goals.filter(g => calcGoalMetrics(g).onTrack).length}/${state.goals.length} on track)</span></div></div>
  `;

  document.getElementById('goalsCardsGrid').innerHTML = state.goals.length
    ? state.goals.map(g => {
        const m = calcGoalMetrics(g);
        const linkLabel = g.linkedType === 'MANUAL' ? 'Manual Tracking' : g.linkedType === 'RETIREMENT' ? 'Auto: PF/EPF/PPF/NPS' : `Auto: ${g.linkedType}`;
        return `
          <div class="card p-5 space-y-4">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <h3 class="text-sm font-bold text-slate-900">${escapeHtml(g.name)}</h3>
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${m.onTrack ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}">${m.onTrack ? 'On Track' : 'Needs Boost'}</span>
                </div>
                <p class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(g.category)} · Target Year ${g.targetYear} · ${escapeHtml(linkLabel)}</p>
              </div>
              <div class="flex items-center gap-1">
                <button data-edit-goal="${g.id}" class="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button>
                <button data-delete-goal="${g.id}" class="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></button>
              </div>
            </div>

            <div>
              <div class="flex justify-between text-xs mb-1.5">
                <span class="font-semibold text-slate-700 tabular-nums">${fmtINR(m.current)} <span class="text-slate-400 font-normal">of ${fmtINR(m.target)}${m.inflationOn ? ` <span class="text-[10px]">(today ${fmtINR(m.baseTarget)})</span>` : ''}</span></span>
                <span class="font-bold text-slate-900 tabular-nums">${m.pct.toFixed(1)}%</span>
              </div>
              <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full rounded-full transition-all ${m.onTrack ? 'bg-emerald-500' : 'bg-indigo-600'}" style="width:${m.pct}%"></div>
              </div>
            </div>

            <div class="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px]">
              <div><div class="text-slate-500">Monthly Plan</div><div class="font-bold text-slate-900 tabular-nums">${fmtINR(g.monthlyContribution)}</div></div>
              <div><div class="text-slate-500">Projected @ ${g.targetYear}</div><div class="font-bold tabular-nums ${m.onTrack ? 'text-emerald-600' : 'text-amber-600'}">${fmtINR(m.projected)}</div></div>
              <div><div class="text-slate-500">Req. / Month</div><div class="font-bold text-slate-900 tabular-nums">${fmtINR(m.reqMonthly)}</div></div>
            </div>
          </div>
        `;
      }).join('')
    : `<div class="card p-8 text-center text-sm text-slate-400 md:col-span-2">No goals added yet. Click "+ Add Goal" to start aligning your investments.</div>`;

  renderChart('goalsBarChart', {
    type: 'bar',
    data: {
      labels: state.goals.map(g => g.name.length > 18 ? g.name.slice(0, 18) + '…' : g.name),
      datasets: [
        { label: 'Current Balance', data: state.goals.map(g => calcGoalMetrics(g).current), backgroundColor: '#4f46e5', borderRadius: 4 },
        { label: inf.enabled ? `Future Target (${inf.rate}%)` : 'Target Amount', data: state.goals.map(g => calcGoalMetrics(g).target), backgroundColor: '#e2e8f0', borderRadius: 4 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${fmtINR(ctx.parsed.y)}` } } },
      scales: { y: { grid: { color: '#f1f5f9' }, ticks: { callback: v => v >= 1e7 ? `${(v/1e7).toFixed(1)}Cr` : v >= 1e5 ? `${(v/1e5).toFixed(0)}L` : `₹${v}`, font: { size: 10 } } }, x: { grid: { display: false }, ticks: { font: { size: 11 } } } }
    }
  });
}

// =========================================================================
// RENDER: YEAR-WISE INVESTMENT SPLIT
// =========================================================================
const YEARLY_KEYS = [
  { key: 'mf', label: 'MF (Lump)', color: '#7c3aed' },
  { key: 'stocks', label: 'Stocks', color: '#4f46e5' },
  { key: 'sip', label: 'SIP', color: '#ec4899' },
  { key: 'fd', label: 'FD', color: '#d97706' },
  { key: 'emergency', label: 'Emergency', color: '#10b981' },
  { key: 'retirement', label: 'PF/EPF/NPS', color: '#0d9488' },
  { key: 'other', label: 'Bank', color: '#64748b' }
];

function yearlyRowTotal(r) {
  return YEARLY_KEYS.reduce((s, k) => s + (Number(r[k.key]) || 0), 0);
}


// =========================================================================
// RENDER: INCOME DISTRIBUTION & STRATEGY
// =========================================================================
function getCurrentYm() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function syncIncomeMonthInputToCurrent() {
  const simEl = document.getElementById('incomeSimMonth');
  if (simEl && !simEl.dataset.fsUserPicked) {
    simEl.value = getCurrentYm();
  }
}

function normalizeYmKey(val) {
  const s = String(val || '').trim();
  const m = /^(\d{4}-\d{2})/.exec(s);
  return m ? m[1] : s;
}

function getActiveStrategy(ym) {
  const targetYm = normalizeYmKey(ym);
  const sorted = [...(state.incomeStrategies || [])]
    .filter(st => st && typeof st === 'object')
    .sort((a, b) => normalizeYmKey(a.effectiveFrom).localeCompare(normalizeYmKey(b.effectiveFrom)));
  if (!sorted.length) return null;
  const applicable = sorted.filter(st => normalizeYmKey(st.effectiveFrom) <= targetYm);
  return applicable.length ? applicable[applicable.length - 1] : sorted[sorted.length - 1];
}

function getMonthBucketTotals(ym) {
  const normYm = normalizeYmKey(ym);
  const yearNum = Number(String(normYm || '').slice(0, 4));
  const breakdown = buildYearMonthBreakdown();
  const yObj = breakdown.find(y => y.year === yearNum);
  if (!yObj) return emptyBuckets();
  const mObj = yObj.months.find(m => m.ym === normYm);
  return mObj ? { ...emptyBuckets(), ...mObj.total } : emptyBuckets();
}

function getActualMonthInvestment(ym) {
  const b = getMonthBucketTotals(ym);
  return (Number(b.sip) || 0) + (Number(b.mf) || 0) + (Number(b.stocks) || 0) + (Number(b.fd) || 0);
}

function getActualMonthEmergency(ym) {
  const b = getMonthBucketTotals(ym);
  return (Number(b.emergency) || 0) + (Number(b.other) || 0);
}

function renderIncome() {
  try { localStorage.removeItem('foliosync_strategies_cache_v1'); } catch (e) {}
  if (!Array.isArray(state.incomeStrategies)) state.incomeStrategies = [];

  const simEl = document.getElementById('incomeSimMonth');
  const _defaultYm = getCurrentYm();
  if (simEl && !simEl.dataset.fsUserPicked && simEl.value !== _defaultYm) {
    simEl.value = _defaultYm;
  }
  let simMonth = simEl ? (normalizeYmKey(simEl.value) || _defaultYm) : _defaultYm;
  if (simEl && !simEl.dataset.fsUserPicked) {
    const strats = (state.incomeStrategies || []).filter(Boolean);
    if (strats.length) {
      const hasMatch = strats.some(st => normalizeYmKey(st.effectiveFrom) <= normalizeYmKey(simMonth));
      if (!hasMatch) {
        const latest = [...strats].sort((a, b) => normalizeYmKey(b.effectiveFrom).localeCompare(normalizeYmKey(a.effectiveFrom)))[0];
        const latestYm = normalizeYmKey(latest.effectiveFrom);
        if (/^\d{4}-\d{2}$/.test(latestYm)) {
          simEl.value = latestYm;
          simMonth = latestYm;
        }
      }
    }
  }
  const _smParts = String(simMonth).split('-');
  const _smLabel = (_smParts.length === 2 && MONTH_NAMES[Number(_smParts[1]) - 1])
    ? `${MONTH_NAMES[Number(_smParts[1]) - 1]} ${_smParts[0]}`
    : simMonth;
  const active = getActiveStrategy(simMonth);
  const t = calcTotals();
  const actualThisMonth = getActualMonthInvestment(simMonth);

  const actualEmergencyThisMonth = getActualMonthEmergency(simMonth);
  const inc = active ? (Number(active.monthlyIncome) || 0) : 0;
  const expAmt = active ? inc * ((Number(active.expensePct) || 0) / 100) : 0;
  const saveAmt = active ? inc * ((Number(active.savePct) || 0) / 100) : 0;
  const invAmt = active ? inc * ((Number(active.investPct) || 0) / 100) : 0;

  const activeSipTotal = t.monthlySip;
  const goalsMonthly = state.goals.reduce((sum, g) => sum + (Number(g.monthlyContribution) || 0), 0);

  document.getElementById('incomeKpis').innerHTML = `
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Monthly Income (${simMonth})</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${active ? fmtINR(inc) : '—'}</div><div class="text-[11px] text-slate-400 mt-0.5">${active ? escapeHtml(active.name) : 'No strategy scheduled yet'}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Expense Budget (${active ? active.expensePct : 0}%)</div><div class="text-xl font-bold text-rose-600 mt-1 tabular-nums">${active ? fmtINR(expAmt) : '—'}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Save / Buffer (${active ? active.savePct : 0}%)</div><div class="text-xl font-bold text-amber-600 mt-1 tabular-nums">${active ? fmtINR(saveAmt) : '—'}</div><div class="text-[11px] text-slate-500 mt-0.5">Emergency+Bank (${_smLabel}): <span class="font-semibold">${fmtINR(actualEmergencyThisMonth)}</span></div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Invest Target (${active ? active.investPct : 0}%)</div><div class="text-xl font-bold text-emerald-600 mt-1 tabular-nums">${active ? fmtINR(invAmt) : '—'}</div><div class="text-[11px] text-slate-500 mt-0.5">SIP+MF+Stocks+FD (${_smLabel}): <span class="font-semibold">${fmtINR(actualThisMonth)}</span></div></div>
  `;

  document.getElementById('activeStrategySubtitle').textContent = active ? `${active.name} (from ${active.effectiveFrom})` : `No strategy covers ${simMonth}`;
  document.getElementById('activeStrategyBadge').textContent = active ? `${active.expensePct}/${active.savePct}/${active.investPct}` : 'None';

  renderChart('incomeDonutChart', {
    type: 'doughnut',
    data: {
      labels: active ? ['Expenses', 'Save / Buffer', 'Investments'] : ['No Strategy'],
      datasets: [{ data: active ? [expAmt, saveAmt, invAmt] : [1], backgroundColor: active ? ['#f43f5e', '#f59e0b', '#10b981'] : ['#e2e8f0'], borderWidth: 2, borderColor: '#fff' }]
    },
    options: { responsive: true, maintainAspectRatio: false, cutout: '64%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: ctx => active ? ` ${ctx.label}: ${fmtINR(ctx.parsed)}/mo` : ' Schedule a strategy for this month' } } } }
  });

  document.getElementById('incomeActiveBreakdown').innerHTML = active
    ? `
      <div class="flex justify-between"><span class="text-slate-600">Expenses (${active.expensePct}%)</span><span class="font-bold text-rose-600 tabular-nums">${fmtINR(expAmt)}</span></div>
      <div class="flex justify-between"><span class="text-slate-600">Save / Emergency (${active.savePct}%)</span><span class="font-bold text-amber-600 tabular-nums">${fmtINR(saveAmt)}</span></div>
      <div class="flex justify-between"><span class="text-slate-600">Investments (${active.investPct}%)</span><span class="font-bold text-emerald-600 tabular-nums">${fmtINR(invAmt)}</span></div>
    `
    : `<p class="text-slate-400 text-center py-2">No strategy active for ${simMonth}.</p>`;

  const statusBadge = document.getElementById('incomeAlignStatusBadge');
  if (!active) {
    statusBadge.className = 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600';
    statusBadge.textContent = `No Strategy (${simMonth})`;
  } else if (actualThisMonth === 0) {
    statusBadge.className = 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600';
    statusBadge.textContent = 'No actuals logged yet';
  } else if (Math.abs(actualThisMonth - invAmt) <= inc * 0.03) {
    statusBadge.className = 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700';
    statusBadge.textContent = 'On Target';
  } else if (actualThisMonth < invAmt) {
    statusBadge.className = 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-700';
    statusBadge.textContent = `Short by ${fmtINR(invAmt - actualThisMonth)}`;
  } else {
    statusBadge.className = 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-700';
    statusBadge.textContent = `Exceeded by +${fmtINR(actualThisMonth - invAmt)}`;
  }

  const _mB = getMonthBucketTotals(simMonth);
  const _savePct = saveAmt > 0 ? Math.min(100, (actualEmergencyThisMonth / saveAmt) * 100) : 0;
  const _invPct = invAmt > 0 ? Math.min(100, (actualThisMonth / invAmt) * 100) : 0;
  document.getElementById('incomeAlignmentCards').innerHTML = `
    <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
      <div class="flex items-center justify-between gap-2">
        <div class="text-[11px] font-semibold text-slate-500 uppercase">Save / Emergency</div>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">${escapeHtml(_smLabel)}</span>
      </div>
      <div class="text-lg font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(actualEmergencyThisMonth)} <span class="text-xs font-normal text-slate-500">/ ${active ? fmtINR(saveAmt) : '—'}</span></div>
      <div class="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mt-2">
        <div class="h-full rounded-full ${actualEmergencyThisMonth >= saveAmt && saveAmt > 0 ? 'bg-emerald-600' : 'bg-amber-500'}" style="width:${_savePct}%"></div>
      </div>
      <div class="text-[11px] text-slate-500 mt-1.5">Emergency: <span class="font-semibold text-slate-700">${fmtINR(_mB.emergency)}</span> · Bank: <span class="font-semibold text-slate-700">${fmtINR(_mB.other)}</span></div>
    </div>
    <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
      <div class="flex items-center justify-between gap-2">
        <div class="text-[11px] font-semibold text-slate-500 uppercase">Investment</div>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">${escapeHtml(_smLabel)}</span>
      </div>
      <div class="text-lg font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(actualThisMonth)} <span class="text-xs font-normal text-slate-500">/ ${active ? fmtINR(invAmt) : '—'}</span></div>
      <div class="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mt-2">
        <div class="h-full rounded-full ${actualThisMonth >= invAmt && invAmt > 0 ? 'bg-emerald-600' : 'bg-indigo-600'}" style="width:${_invPct}%"></div>
      </div>
      <div class="text-[11px] text-slate-500 mt-1.5">SIP: <span class="font-semibold text-slate-700">${fmtINR(_mB.sip)}</span> · MF: <span class="font-semibold text-slate-700">${fmtINR(_mB.mf)}</span> · Stocks: <span class="font-semibold text-slate-700">${fmtINR(_mB.stocks)}</span> · FD: <span class="font-semibold text-slate-700">${fmtINR(_mB.fd)}</span></div>
    </div>
  `;

  // Timeline chart: Planned Invest Target (only when strategy applies!) vs Actual Logged Investment (only when > 0!)
  const simYear = Number(simMonth.slice(0, 4)) || 2027;
  const monthLabels = MONTH_NAMES.map(m => `${m} ${String(simYear).slice(2)}`);
  const tPlannedInv = [], tActualInv = [];
  for (let m = 1; m <= 12; m++) {
    const ym = `${simYear}-${String(m).padStart(2, '0')}`;
    const st = getActiveStrategy(ym);
    tPlannedInv.push(st ? Math.round(st.monthlyIncome * st.investPct / 100) : 0);
    tActualInv.push(Math.round(getActualMonthInvestment(ym)));
  }

  renderChart('incomeTimelineChart', {
    type: 'bar',
    data: {
      labels: monthLabels,
      datasets: [
        { label: 'Planned Invest Target', data: tPlannedInv, backgroundColor: '#cbd5e1', borderRadius: 4 },
        { label: 'Actual Invested (Logged)', data: tActualInv, backgroundColor: '#10b981', borderRadius: 4 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11 } } },
        tooltip: { callbacks: { label: ctx => ctx.parsed.y > 0 ? ` ${ctx.dataset.label}: ${fmtINR(ctx.parsed.y)}` : ` ${ctx.dataset.label}: No data (₹0)` } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 10 } } },
        y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { callback: v => v >= 1e5 ? `${(v/1e5).toFixed(1)}L` : `₹${v}`, font: { size: 10 } } }
      }
    }
  });

  const sortedStrats = [...(state.incomeStrategies || [])].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  document.getElementById('strategiesTableBody').innerHTML = sortedStrats.length
    ? sortedStrats.map(st => {
        const invT = st.monthlyIncome * st.investPct / 100;
        const isActive = active && st.id === active.id;
        return `
          <tr class="${isActive ? 'bg-indigo-50/50' : 'hover:bg-slate-50'}">
            <td class="py-3 pr-3 font-bold text-slate-900">${escapeHtml(st.effectiveFrom)} ${isActive ? '<span class="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">Active</span>' : ''}</td>
            <td class="py-3 px-2"><div class="font-semibold text-slate-900">${escapeHtml(st.name)}</div><div class="text-[11px] text-slate-500">${escapeHtml(st.notes || '—')}</div></td>
            <td class="py-3 px-2 text-right tabular-nums font-semibold text-slate-900">${fmtINR(st.monthlyIncome)}</td>
            <td class="py-3 px-2 text-right tabular-nums text-rose-600 font-medium">${st.expensePct}%</td>
            <td class="py-3 px-2 text-right tabular-nums text-amber-600 font-medium">${st.savePct}%</td>
            <td class="py-3 px-2 text-right tabular-nums text-emerald-600 font-bold">${st.investPct}%</td>
            <td class="py-3 px-2 text-right tabular-nums font-bold text-emerald-700">${fmtINR(invT)}</td>
            <td class="py-3 pl-2 text-right whitespace-nowrap">
              <button data-edit-strategy="${st.id}" class="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button>
              <button data-delete-strategy="${st.id}" class="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></button>
            </td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="8" class="py-6 text-center text-slate-400">No strategies scheduled yet. Click "+ Add / Schedule Strategy" to create one.</td></tr>`;
}


// Strict date/month validation (prevents 5-digit years like 20255 or invalid calendar dates)
const FS_MIN_YEAR = 1990;
const FS_MAX_YEAR = 2100;

function isValidIsoDate(str) {
  if (typeof str !== 'string') return false;
  const s = str.trim();
  const m = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < FS_MIN_YEAR || y > FS_MAX_YEAR) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && (dt.getUTCMonth() + 1) === mo && dt.getUTCDate() === d;
}

function isValidYearMonthStr(str) {
  if (typeof str !== 'string') return false;
  const s = str.trim();
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  return y >= FS_MIN_YEAR && y <= FS_MAX_YEAR;
}

function requireValidDateInput(val, label = 'Date', required = false) {
  const s = String(val || '').trim();
  if (!s) {
    if (required) {
      toast(`${label} is required (YYYY-MM-DD, year ${FS_MIN_YEAR}-${FS_MAX_YEAR}).`, 'error');
      return null;
    }
    return '';
  }
  if (!isValidIsoDate(s)) {
    toast(`Invalid ${label}: "${s}". Use a valid 4-digit year (${FS_MIN_YEAR}-${FS_MAX_YEAR}).`, 'error');
    return null;
  }
  return s;
}

function requireValidMonthInput(val, label = 'Month', required = false) {
  const s = String(val || '').trim();
  if (!s) {
    if (required) {
      toast(`${label} is required (YYYY-MM, year ${FS_MIN_YEAR}-${FS_MAX_YEAR}).`, 'error');
      return null;
    }
    return '';
  }
  if (!isValidYearMonthStr(s)) {
    toast(`Invalid ${label}: "${s}". Use a valid 4-digit year (${FS_MIN_YEAR}-${FS_MAX_YEAR}).`, 'error');
    return null;
  }
  return s;
}

function openStrategyModal(existing = null) {
  const st = existing || { name: 'New Strategy', effectiveFrom: getCurrentYm(), monthlyIncome: 140000, expensePct: 50, savePct: 20, investPct: 30, notes: '' };
  openModal(existing ? 'Edit Income Strategy' : 'Schedule Income Strategy', `
    <form id="strategyForm" class="space-y-3 text-xs">
      <div><label class="block font-semibold text-slate-700 mb-1">Strategy Name *</label><input name="name" required value="${escapeHtml(st.name)}" placeholder="e.g. 2027 Appraisal Plan" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Effective From Month *</label><input name="effectiveFrom" type="month" min="1990-01" max="2100-12" required value="${escapeHtml(st.effectiveFrom)}" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Monthly Income (₹) *</label><input name="monthlyIncome" type="number" required min="1000" step="any" value="${st.monthlyIncome}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div><label class="block font-semibold text-rose-600 mb-1">Expense %</label><input name="expensePct" type="number" required min="0" max="100" value="${st.expensePct}" class="w-full border border-slate-300 rounded-lg px-2 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-amber-600 mb-1">Save %</label><input name="savePct" type="number" required min="0" max="100" value="${st.savePct}" class="w-full border border-slate-300 rounded-lg px-2 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-emerald-600 mb-1">Invest %</label><input name="investPct" type="number" required min="0" max="100" value="${st.investPct}" class="w-full border border-slate-300 rounded-lg px-2 py-2 tabular-nums" /></div>
      </div>
      <p class="text-[11px] text-slate-500">Percentages should total 100%.</p>
      <div><label class="block font-semibold text-slate-700 mb-1">Notes</label><input name="notes" value="${escapeHtml(st.notes || '')}" placeholder="e.g. Shifting higher into equity" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      <div class="flex justify-end gap-2 pt-3">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-slate-900 font-semibold">${existing ? 'Save Strategy' : 'Schedule Strategy'}</button>
      </div>
    </form>
  `, () => {
    document.getElementById('strategyForm').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const effYm = requireValidMonthInput(fd.get('effectiveFrom'), 'Effective From Month', true);
      if (!effYm) return;
      const ep = Number(fd.get('expensePct')) || 0, sp = Number(fd.get('savePct')) || 0, ip = Number(fd.get('investPct')) || 0;
      if (Math.abs((ep + sp + ip) - 100) > 0.5) {
        toast(`Percentages total ${ep + sp + ip}% — please adjust to equal 100%.`, 'error');
        return;
      }
      const isEdit = Boolean(existing && existing.id);
      const item = { id: isEdit ? existing.id : genId('inc'), name: fd.get('name').trim(), effectiveFrom: effYm, monthlyIncome: Number(fd.get('monthlyIncome')), expensePct: ep, savePct: sp, investPct: ip, notes: fd.get('notes').trim() };
      if (isEdit) state.incomeStrategies = state.incomeStrategies.map(x => x.id === existing.id ? item : x);
      else { state.incomeStrategies.push(item); state.isSample = false; }
      const simEl = document.getElementById('incomeSimMonth');
      if (simEl) { simEl.value = item.effectiveFrom; simEl.dataset.fsUserPicked = '1'; }
      (isEdit ? crudUpdate('income-strategies', item.id, item) : crudCreate('income-strategies', item));
      closeModal(); renderAll(); toast(`${isEdit ? 'Updated' : 'Scheduled'} "${item.name}" from ${item.effectiveFrom}`);
    });
  });
}

// =========================================================================
// AUTO-EXTRACT YEAR & MONTH AGGREGATION FROM JOURNAL + PORTFOLIO
// =========================================================================
function emptyBuckets() { return { mf: 0, stocks: 0, sip: 0, fd: 0, emergency: 0, retirement: 0, other: 0 }; }

function classifyJournalEntry(j) {
  const act = (j.action || '').toUpperCase();
  const name = (j.asset || '').toLowerCase();
  if (act === 'BUY') return 'stocks';
  if (act === 'SIP') return 'sip';
  if (act === 'MF') return 'mf';
  if (act === 'PF' || act === 'EPF' || act === 'PPF' || act === 'NPS' || name.includes('epf') || name.includes('ppf') || name.includes('nps')) return 'retirement';
  if (act === 'EMERGENCY' || name.includes('emergency')) return 'emergency';
  if (act === 'DEPOSIT' && name.includes('fd')) return 'fd';
  if (act === 'DEPOSIT') return 'other';
  return null;
}

const MONTHLY_OVERRIDE_KEY = 'foliosync_monthly_override_v1';
function loadLocalMonthlyOverrides() {
  try {
    const raw = localStorage.getItem(MONTHLY_OVERRIDE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) { return {}; }
}
function saveLocalMonthlyOverrides(map) {
  try { localStorage.setItem(MONTHLY_OVERRIDE_KEY, JSON.stringify(map || {})); } catch (e) {}
}


const PF_CONTRIB_KEY = 'foliosync_pf_contrib_v1';
function loadPfContribMap() {
  try {
    const raw = localStorage.getItem(PF_CONTRIB_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) { return {}; }
}
function savePfContribMap(map) {
  try { localStorage.setItem(PF_CONTRIB_KEY, JSON.stringify(map || {})); } catch (e) {}
}
function getPfContribMeta(assetId) {
  const map = loadPfContribMap();
  return (assetId && map[assetId]) ? map[assetId] : { monthlyPf: 0, autoEstimatePf: false, collectiveAmt: 0 };
}
function setPfContribMeta(assetId, meta) {
  if (!assetId) return;
  const map = loadPfContribMap();
  map[assetId] = {
    monthlyPf: Math.max(0, Number(meta.monthlyPf) || 0),
    autoEstimatePf: Boolean(meta.autoEstimatePf),
    collectiveAmt: Math.max(0, Number(meta.collectiveAmt) || 0)
  };
  savePfContribMap(map);
}

const HIDDEN_YEARS_KEY = 'foliosync_hidden_years_v1';
function getHiddenYears() {
  try {
    const arr = JSON.parse(localStorage.getItem(HIDDEN_YEARS_KEY) || '[]');
    return new Set(Array.isArray(arr) ? arr.map(Number).filter(n => Number.isInteger(n)) : []);
  } catch (e) { return new Set(); }
}
function hideYearRow(y) {
  const s = getHiddenYears(); s.add(Number(y));
  try { localStorage.setItem(HIDDEN_YEARS_KEY, JSON.stringify([...s])); } catch (e) {}
}
function unhideYearRow(y) {
  const s = getHiddenYears();
  if (s.delete(Number(y))) {
    try { localStorage.setItem(HIDDEN_YEARS_KEY, JSON.stringify([...s])); } catch (e) {}
  }
}

function buildYearMonthBreakdown() {
  if (!state.monthlyOverride || typeof state.monthlyOverride !== 'object') {
    state.monthlyOverride = {};
  }
  const _localOv = loadLocalMonthlyOverrides();
  Object.keys(_localOv).forEach(ym => {
    if (!Object.prototype.hasOwnProperty.call(state.monthlyOverride, ym)) {
      state.monthlyOverride[ym] = _localOv[ym];
    }
  });
  const autoMap = {}; // 'YYYY-MM' -> buckets
  const isValidYm = ym => typeof ym === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(ym);
  const isValidYear = y => Number.isInteger(y) && y >= 1990 && y <= 2100;
  const addVal = (ym, key, val) => {
    if (!isValidYm(ym) || !key || !val) return;
    const num = Number(val);
    if (!Number.isFinite(num) || num === 0) return;
    if (!autoMap[ym]) autoMap[ym] = emptyBuckets();
    autoMap[ym][key] += num;
  };

  if (state.autoExtractYearly !== false) {
    const now = new Date();
    const curYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    // 1. Extract from Transaction Journal
    (state.journal || []).forEach(j => {
      if (!j.date || j.date.length < 7) return;
      const key = classifyJournalEntry(j);
      if (key) addVal(j.date.slice(0, 7), key, j.total);
    });
    // 2. Extract from otherAssets (uses startDate, or current month if blank; principal, or currentValue if principal is 0)
    //    For accumulating accounts (EPF/PPF/NPS/Bank/Emergency), if any monthly Journal entries exist for that account,
    //    skip dumping the full cumulative balance into one month so monthly variable deposits drive the breakdown cleanly.
    const journalAssets = new Set((state.journal || []).map(j => `${(j.date || '').slice(0, 7)}_${(j.asset || '').toLowerCase()}`));
    const journalAssetNames = new Set((state.journal || []).map(j => String(j.asset || '').trim().toLowerCase()).filter(Boolean));
    const retTypesLower = RETIREMENT_TYPES.map(t => String(t).toLowerCase());
    const accumulatingTypesLower = new Set([...retTypesLower, 'bank & cash', 'bank', 'savings', 'emergency fund', 'emergency', 'cash']);
    (state.otherAssets || []).forEach(o => {
      const nameLow = String(o.name || '').trim().toLowerCase();
      const rawYm = (o.startDate && o.startDate.length >= 7) ? o.startDate.slice(0, 7) : '';
      const ym = isValidYm(rawYm) ? rawYm : curYm;
      if (journalAssets.has(`${ym}_${nameLow}`)) return;
      const typeLow = String(o.type || '').trim().toLowerCase();
      const isAccumulating = accumulatingTypesLower.has(typeLow);
      if (isAccumulating && nameLow && journalAssetNames.has(nameLow)) return;
      let key = 'other';
      if (typeLow === 'fd' || typeLow === 'fixed deposit') key = 'fd';
      else if (retTypesLower.includes(typeLow)) key = 'retirement';
      else if (typeLow === 'emergency fund' || typeLow === 'emergency') key = 'emergency';
      const pfMeta = getPfContribMeta(o.id);
      const isRet = retTypesLower.includes(typeLow);
      if (isRet && (pfMeta.monthlyPf > 0 || pfMeta.collectiveAmt > 0)) {
        // Optional collective / opening amount on startDate month
        if (pfMeta.collectiveAmt > 0) {
          addVal(ym, 'retirement', pfMeta.collectiveAmt);
        }
        // Auto-estimate monthly PF contribution from startDate through current month (skips months already logged in Journal)
        if (pfMeta.autoEstimatePf && pfMeta.monthlyPf > 0 && o.startDate && o.startDate.length >= 7 && isValidYm(rawYm)) {
          let [yy, mm] = rawYm.split('-').map(Number);
          let steps = 0;
          while (steps < 240) {
            const iterYm = `${yy}-${String(mm).padStart(2, '0')}`;
            if (iterYm > curYm) break;
            if (!journalAssets.has(`${iterYm}_${nameLow}`)) {
              addVal(iterYm, 'retirement', pfMeta.monthlyPf);
            }
            mm++;
            if (mm > 12) { mm = 1; yy++; }
            steps++;
          }
        }
      } else {
        const amt = Number(o.principal) > 0 ? Number(o.principal) : (Number(o.currentValue) || 0);
        addVal(ym, key, amt);
      }
    });
    // 3. Extract from Mutual Funds (Lump Sum on startDate/current month + optional SIP auto-estimation)
    const journalSipMonths = new Set(
      (state.journal || [])
        .filter(j => (j.action || '').toUpperCase() === 'SIP' && j.date && j.date.length >= 7)
        .map(j => `${j.date.slice(0, 7)}_${(j.asset || '').toLowerCase()}`)
    );
    const hasBulkSipMonth = new Set(
      (state.journal || [])
        .filter(j => (j.action || '').toUpperCase() === 'SIP' && j.date && j.date.length >= 7 && /all active sip/i.test(j.asset || ''))
        .map(j => j.date.slice(0, 7))
    );
    (state.mutualFunds || []).forEach(m => {
      const rawStartYm = (m.startDate && m.startDate.length >= 7) ? m.startDate.slice(0, 7) : '';
      const startYm = isValidYm(rawStartYm) ? rawStartYm : curYm;
      const nameLow = (m.name || '').toLowerCase();
      // Lump Sum placed in startDate month (unless already logged in Journal)
      if (Number(m.lumpsum) > 0 && !journalAssets.has(`${startYm}_${nameLow}`)) {
        addVal(startYm, 'mf', Number(m.lumpsum));
      }
      // Optional SIP monthly estimation from startDate through current month (capped at 240 months)
      if (m.autoEstimateSip && Number(m.sip) > 0 && m.startDate && m.startDate.length >= 7) {
        let [yy, mm] = startYm.split('-').map(Number);
        if (!yy || !mm) return;
        let steps = 0;
        while (steps < 240) {
          const ym = `${yy}-${String(mm).padStart(2, '0')}`;
          if (ym > curYm) break;
          const alreadyLogged = hasBulkSipMonth.has(ym) || journalSipMonths.has(`${ym}_${nameLow}`);
          if (!alreadyLogged) addVal(ym, 'sip', Number(m.sip));
          mm++;
          if (mm > 12) { mm = 1; yy++; }
          steps++;
        }
      }
    });
  }

  // Collect only valid numeric years (prevents NaN rows from malformed CSV dates)
  const yearsSet = new Set();
  (state.yearlyData || []).forEach(r => { const y = Number(r.year); if (isValidYear(y)) yearsSet.add(y); });
  Object.keys(autoMap).forEach(ym => { if (isValidYm(ym)) yearsSet.add(Number(ym.slice(0, 4))); });
  Object.keys(state.monthlyManual || {}).forEach(ym => { if (isValidYm(ym)) yearsSet.add(Number(ym.slice(0, 4))); });
  Object.keys(state.monthlyOverride || {}).forEach(ym => { if (isValidYm(ym)) yearsSet.add(Number(ym.slice(0, 4))); });
  if (!yearsSet.size && !getHiddenYears().has(new Date().getFullYear())) yearsSet.add(new Date().getFullYear());

  const hiddenYrs = getHiddenYears();
  const years = [...yearsSet].filter(y => !hiddenYrs.has(y)).sort((a, b) => a - b);
  const result = years.map(year => {
    const months = [];
    const yAuto = emptyBuckets();
    const yMan = emptyBuckets();
    const legacy = (state.yearlyData || []).find(r => Number(r.year) === year);

    for (let m = 1; m <= 12; m++) {
      const ym = `${year}-${String(m).padStart(2, '0')}`;
      const a = autoMap[ym] || emptyBuckets();
      const mn = (state.monthlyManual && state.monthlyManual[ym]) || emptyBuckets();
      const ov = (state.monthlyOverride && Object.prototype.hasOwnProperty.call(state.monthlyOverride, ym)) ? state.monthlyOverride[ym] : null;
      const tot = emptyBuckets();
      YEARLY_KEYS.forEach(k => {
        if (ov) {
          tot[k.key] = Number(ov[k.key]) || 0;
          yMan[k.key] += tot[k.key];
        } else {
          yAuto[k.key] += a[k.key] || 0;
          yMan[k.key] += mn[k.key] || 0;
          tot[k.key] = (a[k.key] || 0) + (mn[k.key] || 0);
        }
      });
      months.push({ ym, monthName: MONTH_NAMES[m - 1], auto: ov ? emptyBuckets() : a, manual: mn, overridden: Boolean(ov), total: tot });
    }

    // Combined year totals: merge per bucket so auto/manual data updates live without wiping imported yearly baselines in other buckets.
    // If any month in this year was explicitly overridden, trust the monthly totals directly (including 0).
    const combined = emptyBuckets();
    const hasOverrideInYear = months.some(m => m.overridden);
    const hasDetailed = YEARLY_KEYS.some(k => (yAuto[k.key] + yMan[k.key]) > 0);
    YEARLY_KEYS.forEach(k => {
      const detailedVal = (yAuto[k.key] || 0) + (yMan[k.key] || 0);
      combined[k.key] = (hasOverrideInYear || detailedVal > 0) ? detailedVal : (legacy ? (Number(legacy[k.key]) || 0) : 0);
    });

    return { year, months, combined, hasDetailed, autoSum: yearlyRowTotal(yAuto), manualSum: yearlyRowTotal(yMan) };
  });
  return result;
}


function syncYearToMysql(targetYear = null) {
  const rows = buildYearMonthBreakdown();
  const list = targetYear ? rows.filter(r => r.year === Number(targetYear)) : rows;
  list.forEach(y => {
    if (!Number.isInteger(y.year) || y.year < 1990 || y.year > 2100) return;
    const payload = { year: y.year, ...emptyBuckets() };
    YEARLY_KEYS.forEach(k => { payload[k.key] = Math.round((Number(y.combined[k.key]) || 0) * 100) / 100; });
    if (!Array.isArray(state.yearlyData)) state.yearlyData = [];
    const existing = state.yearlyData.find(r => Number(r.year) === y.year);
    if (existing) Object.assign(existing, payload);
    else state.yearlyData.push(payload);
    if (typeof crudUpsertKey === 'function') crudUpsertKey('yearly-data', y.year, payload);
  });
  state.yearlyData.sort((a, b) => Number(a.year) - Number(b.year));
}

function applyContributionToMonthOverride(dateStr, kind, amount, opts = {}) {
  const ym = String(dateStr || '').slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return;
  if (!state.monthlyOverride || !Object.prototype.hasOwnProperty.call(state.monthlyOverride, ym)) return;

  const ov = { ...emptyBuckets(), ...state.monthlyOverride[ym] };
  if (kind === 'STOCK_DEMAT') {
    const bought = Math.max(0, Number(opts.bought) || 0);
    const uninvested = Math.max(0, Number(opts.uninvested) || 0);
    const logCash = Boolean(opts.logCash);
    ov.stocks = (Number(ov.stocks) || 0) + bought;
    if (logCash && uninvested > 0) {
      ov.other = (Number(ov.other) || 0) + uninvested;
    }
  } else {
    const bucketMap = {
      PF: 'retirement',
      EMERGENCY: 'emergency',
      FD: 'fd',
      BANK: 'other'
    };
    const bucketKey = bucketMap[kind] || 'other';
    ov[bucketKey] = (Number(ov[bucketKey]) || 0) + (Math.max(0, Number(amount) || 0));
  }

  state.monthlyOverride[ym] = ov;
  if (typeof saveLocalMonthlyOverrides === 'function') {
    saveLocalMonthlyOverrides(state.monthlyOverride);
  }
}

function openContributionModal() {
  const today = new Date().toISOString().slice(0, 10);
  const getAccountsForType = kind => {
    const retLow = RETIREMENT_TYPES.map(t => String(t).toLowerCase());
    if (kind === 'PF') return (state.otherAssets || []).filter(o => retLow.includes(String(o.type || '').trim().toLowerCase()));
    if (kind === 'EMERGENCY') return (state.otherAssets || []).filter(o => ['emergency fund', 'emergency'].includes(String(o.type || '').trim().toLowerCase()));
    if (kind === 'FD') return (state.otherAssets || []).filter(o => ['fd', 'fixed deposit'].includes(String(o.type || '').trim().toLowerCase()));
    if (kind === 'BANK') return (state.otherAssets || []).filter(o => {
      const t = String(o.type || '').trim().toLowerCase();
      return !retLow.includes(t) && !['emergency fund', 'emergency', 'fd', 'fixed deposit'].includes(t);
    });
    return [];
  };

  openModal('Log Monthly Contribution / Demat Flow', `
    <form id="contributionForm" class="space-y-3 text-xs">
      <p class="text-slate-600">Record variable monthly additions to EPF/PPF/NPS, Bank/Emergency accounts, or split a Stock Demat deposit into actual shares bought + uninvested cash.</p>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Contribution Type *</label>
          <select name="kind" id="contribKind" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white font-semibold">
            <option value="PF">EPF / PPF / NPS (Retirement)</option>
            <option value="BANK">Bank / Savings / Other</option>
            <option value="EMERGENCY">Emergency Fund</option>
            <option value="STOCK_DEMAT">Stock Demat Deposit / SIP</option>
            <option value="FD">Fixed Deposit (FD)</option>
          </select>
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Date *</label>
          <input name="date" type="date" min="1990-01-01" max="2100-12-31" required value="${today}" class="w-full border border-slate-300 rounded-lg px-3 py-2" />
        </div>
      </div>

      <div id="contribAccountWrap">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Linked Account (optional)</label>
            <select name="accountId" id="contribAccountSel" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"></select>
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Account / Label *</label>
            <input name="assetName" id="contribAssetName" required placeholder="e.g. EPF, HDFC Savings" class="w-full border border-slate-300 rounded-lg px-3 py-2" />
          </div>
        </div>
        <div class="mt-3">
          <label class="block font-semibold text-slate-700 mb-1">Amount Added This Month (₹) *</label>
          <input name="amount" id="contribAmount" type="number" min="1" step="any" value="5000" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" />
        </div>
        <label class="mt-2.5 flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
          <input name="updateBalance" id="contribUpdateBalance" type="checkbox" checked class="w-4 h-4 accent-emerald-600 rounded" />
          Also add this amount to the linked account's Principal &amp; Current Value
        </label>
      </div>

      <div id="contribStockWrap" class="hidden space-y-2.5 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Demat Deposit / SIP (₹) *</label>
            <input name="dematDeposit" id="contribDematDeposit" type="number" min="0" step="any" value="5000" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white tabular-nums" />
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Actual Shares Bought (₹) *</label>
            <input name="sharesBought" id="contribSharesBought" type="number" min="0" step="any" value="4700" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white tabular-nums" />
          </div>
        </div>
        <div id="contribUninvestedHint" class="text-[11px] font-semibold text-indigo-700">Uninvested Demat Cash: ₹300</div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Stock / Demat Label</label>
          <input name="dematLabel" id="contribDematLabel" value="Demat SIP" placeholder="e.g. Zerodha SIP / INFY" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white" />
        </div>
        <label class="flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
          <input name="logUninvestedCash" id="contribLogCash" type="checkbox" checked class="w-4 h-4 accent-indigo-600 rounded" />
          Log uninvested cash as a Demat Cash deposit (Other bucket)
        </label>
      </div>

      <div>
        <label class="block font-semibold text-slate-700 mb-1">Notes (optional)</label>
        <input name="notes" placeholder="e.g. Monthly contribution / bonus top-up" class="w-full border border-slate-300 rounded-lg px-3 py-2" />
      </div>

      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-emerald-600 hover:bg-emerald-700 font-semibold">Save Contribution</button>
      </div>
    </form>
  `, () => {
    const kindSel = document.getElementById('contribKind');
    const accWrap = document.getElementById('contribAccountWrap');
    const stockWrap = document.getElementById('contribStockWrap');
    const accSel = document.getElementById('contribAccountSel');
    const nameInp = document.getElementById('contribAssetName');
    const depInp = document.getElementById('contribDematDeposit');
    const boughtInp = document.getElementById('contribSharesBought');
    const hintEl = document.getElementById('contribUninvestedHint');

    const syncAccounts = () => {
      const kind = kindSel.value;
      const isStock = kind === 'STOCK_DEMAT';
      accWrap.classList.toggle('hidden', isStock);
      stockWrap.classList.toggle('hidden', !isStock);
      if (isStock) {
        nameInp.removeAttribute('required');
        return;
      }
      nameInp.setAttribute('required', 'required');
      const list = getAccountsForType(kind);
      accSel.innerHTML = `<option value="">-- Custom / New --</option>` + list.map(o => `<option value="${o.id}">${escapeHtml(o.name)} (${fmtINR(o.currentValue)})</option>`).join('');
      if (list.length) {
        accSel.value = list[0].id;
        nameInp.value = list[0].name;
      } else {
        nameInp.value = kind === 'PF' ? 'EPF' : (kind === 'EMERGENCY' ? 'Emergency Fund' : (kind === 'FD' ? 'Fixed Deposit' : 'Savings Bank'));
      }
    };

    const syncHint = () => {
      const dep = Number(depInp.value) || 0;
      const bought = Number(boughtInp.value) || 0;
      const diff = dep - bought;
      if (diff > 0) {
        hintEl.textContent = `Uninvested Demat Cash: ${fmtINR(diff)} (kept aside from share purchase)`;
        hintEl.className = 'text-[11px] font-semibold text-indigo-700';
      } else if (diff < 0) {
        hintEl.textContent = `Shares bought exceed deposit by ${fmtINR(Math.abs(diff))} (funded from prior cash)`;
        hintEl.className = 'text-[11px] font-semibold text-amber-700';
      } else {
        hintEl.textContent = '100% of Demat deposit deployed into shares';
        hintEl.className = 'text-[11px] font-semibold text-emerald-700';
      }
    };

    accSel.addEventListener('change', () => {
      const o = (state.otherAssets || []).find(x => x.id === accSel.value);
      if (o) nameInp.value = o.name;
    });
    kindSel.addEventListener('change', syncAccounts);
    depInp.addEventListener('input', syncHint);
    boughtInp.addEventListener('input', syncHint);
    syncAccounts();
    syncHint();

    const contribForm = document.getElementById('contributionForm');
    if (contribForm.dataset.fsBound === '1') return;
    contribForm.dataset.fsBound = '1';
    let contribSubmitting = false;
    contribForm.addEventListener('submit', e => {
      if (contribSubmitting) { e.preventDefault(); return; }
      contribSubmitting = true;
      e.preventDefault();
      const fd = new FormData(e.target);
      const kind = fd.get('kind');
      const date = requireValidDateInput(fd.get('date'), 'Date', true);
      if (!date) { contribSubmitting = false; return; }
      const yr = Number(date.slice(0, 4));
      const notes = (fd.get('notes') || '').trim();
      state.isSample = false;

      if (kind === 'STOCK_DEMAT') {
        const dep = Math.max(0, Number(fd.get('dematDeposit')) || 0);
        const bought = Math.max(0, Number(fd.get('sharesBought')) || 0);
        const label = (fd.get('dematLabel') || '').trim() || 'Demat SIP';
        const logCash = document.getElementById('contribLogCash').checked;
        if (dep <= 0 && bought <= 0) { contribSubmitting = false; toast('Enter a deposit or share purchase amount.', 'error'); return; }
        if (bought > 0) {
          const buyEntry = { id: genId('j'), date, action: 'BUY', asset: label, qty: 1, price: bought, total: bought, notes: notes || `Shares bought (Deposit: ₹${dep})` };
          state.journal.unshift(buyEntry);
          crudCreate('journal', buyEntry);
        }
        const uninvested = Math.round((dep - bought) * 100) / 100;
        if (uninvested > 0 && logCash) {
          const cashEntry = { id: genId('j'), date, action: 'DEPOSIT', asset: `${label} Cash`, qty: 1, price: uninvested, total: uninvested, notes: notes || `Uninvested Demat cash from ₹${dep} deposit` };
          state.journal.unshift(cashEntry);
          crudCreate('journal', cashEntry);
        }
        applyContributionToMonthOverride(date, 'STOCK_DEMAT', bought, {
          bought,
          uninvested,
          logCash
        });
        unhideYearRow(yr);
        expandedYears.add(yr);
        syncYearToMysql(yr);
        syncCurrentNetWorth();
        closeModal(); renderAll();
        toast(uninvested > 0 && logCash ? `Logged ${fmtINR(bought)} stocks + ${fmtINR(uninvested)} Demat cash` : `Logged ${fmtINR(bought)} stock purchase`);
        return;
      }

      const amount = Math.max(0, Number(fd.get('amount')) || 0);
      if (amount <= 0) { contribSubmitting = false; toast('Enter an amount greater than 0.', 'error'); return; }
      const assetName = (fd.get('assetName') || '').trim();
      const accountId = fd.get('accountId') || '';
      const updateBal = document.getElementById('contribUpdateBalance').checked;
      const actionMap = { PF: 'PF', EMERGENCY: 'EMERGENCY', FD: 'DEPOSIT', BANK: 'DEPOSIT' };
      const jEntry = { id: genId('j'), date, action: actionMap[kind] || 'DEPOSIT', asset: assetName, qty: 1, price: amount, total: amount, notes: notes || 'Monthly contribution' };
      state.journal.unshift(jEntry);
      crudCreate('journal', jEntry);

      if (updateBal && accountId) {
        const oa = (state.otherAssets || []).find(x => x.id === accountId);
        if (oa) {
          oa.principal = Math.round(((Number(oa.principal) || 0) + amount) * 100) / 100;
          oa.currentValue = Math.round(((Number(oa.currentValue) || 0) + amount) * 100) / 100;
          crudUpdate('other-assets', oa.id, oa);
        }
      }

      applyContributionToMonthOverride(date, kind, amount);
      unhideYearRow(yr);
      expandedYears.add(yr);
      syncYearToMysql(yr);
      syncCurrentNetWorth();
      closeModal(); renderAll();
      toast(`Logged ${fmtINR(amount)} contribution to ${assetName} (${date})`);
    });
  });
}

function openMonthlyManualModal(defaultYm = new Date().toISOString().slice(0, 7)) {
  const breakdown = buildYearMonthBreakdown();
  const findMonthObj = ym => {
    const yr = Number(ym.slice(0, 4));
    const yObj = breakdown.find(x => x.year === yr);
    return yObj ? yObj.months.find(x => x.ym === ym) : null;
  };
  const getInitialValues = ym => {
    if (state.monthlyOverride && Object.prototype.hasOwnProperty.call(state.monthlyOverride, ym)) {
      return { ...emptyBuckets(), ...state.monthlyOverride[ym] };
    }
    const mObj = findMonthObj(ym);
    if (mObj) return { ...emptyBuckets(), ...mObj.total };
    return { ...emptyBuckets(), ...((state.monthlyManual && state.monthlyManual[ym]) || {}) };
  };

  const initialVals = getInitialValues(defaultYm);

  openModal('Edit Month Split', `
    <form id="monthlyManualForm" class="space-y-3 text-xs">
      <div>
        <label class="block font-semibold text-slate-700 mb-1">Month *</label>
        <input name="ym" id="manualYmInput" type="month" min="1990-01" max="2100-12" required value="${defaultYm}" class="w-full border border-slate-300 rounded-lg px-3 py-2" />
      </div>
      <p class="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
        Updates this month's record with the amounts you enter below.
      </p>
      <div id="manualBucketFields" class="grid grid-cols-2 gap-2.5">
        ${YEARLY_KEYS.map(k => `
          <div><label class="block font-semibold text-slate-700 mb-1">${k.label} (₹)</label><input name="${k.key}" type="number" min="0" step="any" value="${initialVals[k.key] || 0}" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 tabular-nums" /></div>
        `).join('')}
      </div>
      <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-indigo-600 font-semibold">Save Month</button>
      </div>
    </form>
  `, () => {
    const form = document.getElementById('monthlyManualForm');
    const ymInput = document.getElementById('manualYmInput');

    ymInput.addEventListener('change', () => {
      const vals = getInitialValues(ymInput.value);
      YEARLY_KEYS.forEach(k => {
        const inp = form.elements[k.key];
        if (inp) inp.value = vals[k.key] || 0;
      });
    });

    form.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const ym = requireValidMonthInput(fd.get('ym'), 'Month', true);
      if (!ym) return;
      const entry = emptyBuckets();
      YEARLY_KEYS.forEach(k => entry[k.key] = Math.max(0, Number(fd.get(k.key)) || 0));

      if (!state.monthlyOverride) state.monthlyOverride = {};
      if (!state.monthlyManual) state.monthlyManual = {};

      const hadManual = Boolean(Object.prototype.hasOwnProperty.call(state.monthlyManual, ym));
      state.monthlyOverride[ym] = entry;
      if (hadManual) delete state.monthlyManual[ym];
      saveLocalMonthlyOverrides(state.monthlyOverride);
      if (hadManual && typeof crudDelete === 'function') crudDelete('monthly-manual', ym);

      unhideYearRow(Number(ym.slice(0, 4)));
      expandedYears.add(Number(ym.slice(0, 4)));
      state.isSample = false;
      syncYearToMysql(Number(ym.slice(0, 4)));
      closeModal(); renderYearly();
      toast(`Updated ${ym} totals`);
    });
  });
  refreshIcons();
}

function renderYearly() {
  const toggle = document.getElementById('autoExtractToggle');
  if (toggle) toggle.checked = state.autoExtractYearly !== false;

  const data = buildYearMonthBreakdown();
  const grandTotal = data.reduce((a, y) => a + yearlyRowTotal(y.combined), 0);
  const latest = data.length ? data[data.length - 1] : null;
  const latestTot = latest ? yearlyRowTotal(latest.combined) : 0;
  const avgYearly = data.length ? grandTotal / data.length : 0;
  const totalAuto = data.reduce((a, y) => a + y.autoSum, 0);

  document.getElementById('yearlySourceBadge').textContent = state.autoExtractYearly !== false
    ? `Auto-extracted ${fmtINR(totalAuto)} from Journal/Accounts`
    : 'Manual / Baseline Only';

  document.getElementById('yearlyKpis').innerHTML = `
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Cumulative Invested</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(grandTotal)}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">${latest ? `${latest.year} Total` : 'Latest Year'}</div><div class="text-xl font-bold text-indigo-600 mt-1 tabular-nums">${fmtINR(latestTot)}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Avg. Yearly Savings</div><div class="text-xl font-bold text-emerald-600 mt-1 tabular-nums">${fmtINR(avgYearly)}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Auto-Extracted</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(totalAuto)}</div></div>
  `;

  // Update chart mode buttons & focus year selector
  document.querySelectorAll('#yearlyChartModeBtns button').forEach(btn => {
    const active = btn.dataset.ymode === yearlyChartMode;
    btn.className = active ? 'px-2.5 py-1 text-xs font-semibold rounded-md bg-white text-slate-900 shadow-sm' : 'px-2.5 py-1 text-xs font-semibold rounded-md text-slate-600';
  });
  const focusSel = document.getElementById('yearlyFocusYearSelect');
  const prevFocus = focusSel.value || (latest ? String(latest.year) : '2026');
  focusSel.innerHTML = data.map(y => `<option value="${y.year}">${y.year}</option>`).join('');
  if (data.some(y => String(y.year) === prevFocus)) focusSel.value = prevFocus;
  focusSel.classList.toggle('hidden', yearlyChartMode !== 'months');

  if (yearlyChartMode === 'years') {
    document.getElementById('yearlyChartTitle').textContent = 'Year-Wise Contribution Breakdown';
    renderChart('yearlyStackedChart', {
      type: 'bar',
      data: {
        labels: data.map(y => y.year),
        datasets: YEARLY_KEYS.map(k => ({ label: k.label, data: data.map(y => y.combined[k.key] || 0), backgroundColor: k.color, borderRadius: 2 }))
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${fmtINR(ctx.parsed.y)}` } } },
        scales: { x: { stacked: true, grid: { display: false }, ticks: { font: { size: 11 } } }, y: { stacked: true, grid: { color: '#f1f5f9' }, ticks: { callback: v => v >= 1e5 ? `${(v/1e5).toFixed(0)}L` : `₹${v}`, font: { size: 11 } } } }
      }
    });
  } else {
    const focusYearObj = data.find(y => String(y.year) === focusSel.value) || latest;
    document.getElementById('yearlyChartTitle').textContent = `Month-by-Month Breakdown (${focusYearObj ? focusYearObj.year : ''})`;
    renderChart('yearlyStackedChart', {
      type: 'bar',
      data: {
        labels: MONTH_NAMES,
        datasets: YEARLY_KEYS.map(k => ({ label: k.label, data: focusYearObj ? focusYearObj.months.map(m => m.total[k.key] || 0) : Array(12).fill(0), backgroundColor: k.color, borderRadius: 2 }))
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${fmtINR(ctx.parsed.y)}` } } },
        scales: { x: { stacked: true, grid: { display: false }, ticks: { font: { size: 11 } } }, y: { stacked: true, grid: { color: '#f1f5f9' }, ticks: { callback: v => v >= 1e5 ? `${(v/1e5).toFixed(1)}L` : `₹${v}`, font: { size: 11 } } } }
      }
    });
  }

  // Mix selector
  const sel = document.getElementById('yearlyMixSelect');
  const prevSel = sel.value || 'ALL';
  sel.innerHTML = `<option value="ALL">All Years</option>` + data.map(y => `<option value="${y.year}">${y.year}</option>`).join('');
  if (prevSel === 'ALL' || data.some(y => String(y.year) === prevSel)) sel.value = prevSel;
  updateYearlyMixDonut();

  // Expandable Year -> 12 Months table
  let html = '';
  data.forEach((y, idx) => {
    const rowTot = yearlyRowTotal(y.combined);
    const prevTot = idx > 0 ? yearlyRowTotal(data[idx - 1].combined) : 0;
    const yoy = idx > 0 && prevTot > 0 ? ((rowTot - prevTot) / prevTot) * 100 : null;
    const isOpen = expandedYears.has(y.year);
    const srcTag = y.autoSum > 0 && y.manualSum > 0 ? 'Auto+Man' : y.autoSum > 0 ? 'Auto' : 'Manual';

    html += `
      <tr class="bg-white hover:bg-slate-50 cursor-pointer font-semibold" data-toggle-year="${y.year}">
        <td class="py-2.5 pr-2 text-slate-900 whitespace-nowrap">
          <span class="inline-block w-4 text-slate-400">${isOpen ? '▾' : '▸'}</span>${y.year}
          <span class="ml-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 uppercase">${srcTag}</span>
        </td>
        ${YEARLY_KEYS.map(k => `<td class="py-2.5 px-1.5 text-right tabular-nums text-slate-800">${y.combined[k.key] > 0 ? fmtINR(y.combined[k.key]) : '—'}</td>`).join('')}
        <td class="py-2.5 px-2 text-right font-bold text-slate-900 tabular-nums">${fmtINR(rowTot)}</td>
        <td class="py-2.5 px-2 text-right tabular-nums text-[11px] ${yoy === null ? 'text-slate-400' : yoy >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${yoy === null ? '—' : fmtPct(yoy)}</td>
        <td class="py-2.5 pl-2 text-right"><button type="button" data-delete-year="${y.year}" class="p-1.5 inline-flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors" title="Delete year row" aria-label="Delete year ${y.year}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></button></td>
      </tr>
    `;
    if (isOpen) {
      y.months.forEach(m => {
        const mtot = yearlyRowTotal(m.total);
        html += `
          <tr class="bg-slate-50/60 text-[11px] ${mtot === 0 ? 'text-slate-400' : 'text-slate-700'}">
            <td class="py-1.5 pr-2 pl-7 whitespace-nowrap">${m.monthName} ${y.year}</td>
            ${YEARLY_KEYS.map(k => `<td class="py-1.5 px-1.5 text-right tabular-nums">${m.total[k.key] > 0 ? fmtINR(m.total[k.key]) : '—'}</td>`).join('')}
            <td class="py-1.5 px-2 text-right font-semibold tabular-nums">${mtot > 0 ? fmtINR(mtot) : '—'}</td>
            <td class="py-1.5 px-2 text-right">—</td>
            <td class="py-1.5 pl-2 text-right"><button data-edit-ym="${m.ym}" class="text-indigo-600 hover:underline font-semibold" title="Edit/add manual override">Edit</button></td>
          </tr>
        `;
      });
    }
  });

  document.getElementById('yearlyTableBody').innerHTML = html || `<tr><td colspan="11" class="py-8 text-center text-slate-400">No data yet. Log trades in Journal or click "+ Add Year".</td></tr>`;

  const colTotals = YEARLY_KEYS.map(k => data.reduce((sum, y) => sum + (y.combined[k.key] || 0), 0));
  document.getElementById('yearlyTableFoot').innerHTML = data.length ? `
    <tr>
      <td class="py-2.5 pr-2">All Years Total</td>
      ${colTotals.map(v => `<td class="py-2.5 px-1.5 text-right tabular-nums">${fmtINR(v)}</td>`).join('')}
      <td class="py-2.5 px-2 text-right tabular-nums">${fmtINR(grandTotal)}</td>
      <td colspan="2"></td>
    </tr>
  ` : '';
}

function updateYearlyMixDonut() {
  const selVal = document.getElementById('yearlyMixSelect').value || 'ALL';
  const data = buildYearMonthBreakdown();
  const bucketSums = YEARLY_KEYS.map(k => {
    if (selVal === 'ALL') return data.reduce((sum, y) => sum + (y.combined[k.key] || 0), 0);
    const match = data.find(y => String(y.year) === selVal);
    return match ? (match.combined[k.key] || 0) : 0;
  });
  const total = bucketSums.reduce((a, b) => a + b, 0);

  renderChart('yearlyMixDonut', {
    type: 'doughnut',
    data: { labels: YEARLY_KEYS.map(k => k.label), datasets: [{ data: total > 0 ? bucketSums : [1], backgroundColor: total > 0 ? YEARLY_KEYS.map(k => k.color) : ['#e2e8f0'], borderWidth: 2, borderColor: '#fff' }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => total > 0 ? ` ${ctx.label}: ${fmtINR(ctx.parsed)} (${((ctx.parsed / total) * 100).toFixed(1)}%)` : ' No data' } } } }
  });

  document.getElementById('yearlyMixLegend').innerHTML = YEARLY_KEYS.map((k, idx) => {
    const pct = total > 0 ? ((bucketSums[idx] / total) * 100).toFixed(1) : '0.0';
    return `<div class="flex items-center justify-between gap-1"><span class="flex items-center gap-1.5 truncate text-slate-600"><span class="w-2 h-2 rounded-full shrink-0" style="background:${k.color}"></span>${k.label}</span><span class="font-semibold text-slate-900 tabular-nums">${pct}%</span></div>`;
  }).join('');
  refreshIcons();
}

// =========================================================================
// RENDER: BUY / SELL ALIGNMENT PLANNER
// =========================================================================
function renderAlignment() {
  const newCash = Number(document.getElementById('alignNewCash').value) || 0;
  const tolerance = Number(document.getElementById('alignTolerance').value) || 2;
  const align = calcAlignment(newCash, tolerance);

  const totEl = document.getElementById('alignTotalWeightVal');
  const hintEl = document.getElementById('alignWeightHint');
  totEl.textContent = `${align.totalTargetWeight.toFixed(1)}%`;

  const isBalanced = Math.abs(align.totalTargetWeight - 100) < 0.15 || state.stocks.length === 0;
  totEl.className = `text-xl font-bold tabular-nums ${isBalanced ? 'text-emerald-600' : 'text-rose-600'}`;
  hintEl.className = isBalanced ? 'text-xs font-medium text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full' : 'text-xs font-medium text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full';
  hintEl.textContent = isBalanced ? 'Balanced' : `${align.totalTargetWeight > 100 ? 'Over' : 'Under'} by ${Math.abs(100 - align.totalTargetWeight).toFixed(1)}%`;

  let totalBuyVal = 0, totalSellVal = 0;
  document.getElementById('alignTableBody').innerHTML = align.rows.length
    ? align.rows.map(r => {
        if (r.signal === 'BUY') totalBuyVal += r.orderValue;
        if (r.signal === 'SELL') totalSellVal += r.orderValue;
        const actionBadge = r.signal === 'BUY' ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">BUY</span>' : r.signal === 'SELL' ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">SELL</span>' : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">HOLD</span>';
        return `
          <tr class="hover:bg-slate-50/80 transition-colors">
            <td class="py-2.5 pr-2"><div class="font-bold text-slate-900">${escapeHtml(r.symbol)}</div><div class="text-[10px] text-slate-500">LTP ${fmtINR(r.currentPrice, true)} · ${r.qty} qty</div></td>
            <td class="py-2.5 px-2 text-right tabular-nums text-slate-700 font-medium">${r.currentWeight.toFixed(1)}%</td>
            <td class="py-2.5 px-2 text-center"><input type="number" step="any" min="0" max="100" value="${r.targetWeight}" data-target-stock="${r.id}" class="w-16 text-center text-xs font-semibold border border-slate-300 rounded-md py-1 tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500" /></td>
            <td class="py-2.5 px-2 text-right tabular-nums font-medium ${r.drift > 0 ? 'text-rose-600' : r.drift < 0 ? 'text-emerald-600' : 'text-slate-400'}">${fmtPct(r.drift)}</td>
            <td class="py-2.5 px-2 text-center">${actionBadge}</td>
            <td class="py-2.5 px-2 text-right tabular-nums font-bold ${r.sharesToTrade > 0 ? 'text-emerald-700' : r.sharesToTrade < 0 ? 'text-rose-700' : 'text-slate-400'}">${r.sharesToTrade > 0 ? `+${r.sharesToTrade}` : r.sharesToTrade < 0 ? `${r.sharesToTrade}` : '—'}</td>
            <td class="py-2.5 pl-2 text-right tabular-nums font-semibold text-slate-900">${r.orderValue > 0 ? fmtINR(r.orderValue) : '—'}</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="7" class="py-8 text-center text-slate-400">Add stocks in the Stocks tab to align your buys and sells.</td></tr>`;

  renderChart('alignBarChart', {
    type: 'bar',
    data: { labels: align.rows.map(r => r.symbol), datasets: [{ label: 'Current %', data: align.rows.map(r => Number(r.currentWeight.toFixed(1))), backgroundColor: '#94a3b8', borderRadius: 4 }, { label: 'Target %', data: align.rows.map(r => Number(r.targetWeight.toFixed(1))), backgroundColor: '#4f46e5', borderRadius: 4 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11 } } } }, scales: { y: { grid: { color: '#f1f5f9' }, ticks: { callback: v => `${v}%`, font: { size: 10 } } }, x: { grid: { display: false }, ticks: { font: { size: 10 } } } } }
  });

  document.getElementById('alignSummaryFooter').innerHTML = `
    <div class="flex justify-between"><span class="text-slate-500">Est. Total Buys</span><span class="font-bold text-emerald-600 tabular-nums">${fmtINR(totalBuyVal)}</span></div>
    <div class="flex justify-between"><span class="text-slate-500">Est. Total Sells</span><span class="font-bold text-rose-600 tabular-nums">${fmtINR(totalSellVal)}</span></div>
    <div class="flex justify-between pt-1 border-t border-slate-100"><span class="text-slate-700 font-medium">Net Cash Needed</span><span class="font-bold text-slate-900 tabular-nums">${fmtINR(totalBuyVal - totalSellVal)}</span></div>
  `;
}



// =========================================================================
// RENDER & MODAL: INSURANCE POLICIES
// =========================================================================
const INS_TYPES = ['Health Insurance', 'Term Life Insurance', 'Accidental', 'Critical Illness'];

function renderInsurance() {
  const list = state.insurances || [];
  const monthlyTotal = list.reduce((s, p) => s + (Number(p.monthlyPremium) || 0), 0);
  const healthAnnual = list.filter(p => p.type === 'Health Insurance').reduce((s, p) => s + (Number(p.monthlyPremium) || 0) * 12, 0);

  document.getElementById('insKpis').innerHTML = `
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Active Policies</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${list.length}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Monthly Premium Total</div><div class="text-xl font-bold text-indigo-600 mt-1 tabular-nums">${fmtINR(monthlyTotal)}</div><div class="text-[11px] text-slate-400 mt-0.5">${fmtINR(monthlyTotal * 12)} / year</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Health 80D Eligible</div><div class="text-xl font-bold text-emerald-600 mt-1 tabular-nums">${fmtINR(healthAnnual)}</div><div class="text-[11px] text-slate-400 mt-0.5">Auto-syncs to Income Tax</div></div>
  `;

  document.getElementById('insTableBody').innerHTML = list.length
    ? list.map(p => `
        <tr class="hover:bg-slate-50/80">
          <td class="py-3 pr-3"><div class="font-bold text-slate-900">${escapeHtml(p.name)}</div><div class="text-[11px] text-slate-500">${p.policyNo ? `#${escapeHtml(p.policyNo)}` : 'Policy No. not set'}</div></td>
          <td class="py-3 px-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700">${escapeHtml(p.type)}</span></td>
          <td class="py-3 px-2 text-slate-700"><div>${escapeHtml(p.holder || 'Self')} / ${escapeHtml(p.member || '—')}</div>${p.nominee ? `<div class="text-[10px] text-slate-400">Nom: ${escapeHtml(p.nominee)}</div>` : ''}</td>
          <td class="py-3 px-2 text-slate-600">${escapeHtml(p.purchaseDate || '—')}</td>
          <td class="py-3 px-2 text-right tabular-nums font-semibold text-slate-900">${fmtINR(p.monthlyPremium)}</td>
          <td class="py-3 px-2 text-right tabular-nums text-slate-700">${fmtINR((Number(p.monthlyPremium) || 0) * 12)}</td>
          <td class="py-3 pl-2 text-right whitespace-nowrap">
            <button data-edit-ins="${p.id}" class="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button>
            <button data-delete-ins="${p.id}" class="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></button>
          </td>
        </tr>
      `).join('')
    : `<tr><td colspan="7" class="py-8 text-center text-slate-400">No insurance policies added yet. Click "+ Add Policy".</td></tr>`;
}

function openInsModal(existing = null) {
  const p = existing || { name: '', type: 'Health Insurance', holder: 'Self', member: '', policyNo: '', purchaseDate: '', monthlyPremium: 0, nominee: '' };
  openModal(existing ? 'Edit Insurance Policy' : 'Add Insurance Policy', `
    <form id="insForm" class="space-y-3 text-xs">
      <div><label class="block font-semibold text-slate-700 mb-1">Policy Name *</label><input name="name" required value="${escapeHtml(p.name)}" placeholder="e.g. HDFC Ergo Optima Secure" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Policy Type</label><select name="type" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white">${INS_TYPES.map(t => `<option value="${t}" ${p.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Policy No.</label><input name="policyNo" value="${escapeHtml(p.policyNo || '')}" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Policy Holder</label><input name="holder" value="${escapeHtml(p.holder || '')}" placeholder="e.g. Self" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Member Covered</label><input name="member" value="${escapeHtml(p.member || '')}" placeholder="e.g. Family / Parents" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Purchase Date</label><input name="purchaseDate" type="date" min="1990-01-01" max="2100-12-31" value="${escapeHtml(p.purchaseDate || '')}" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Monthly Premium (₹) *</label><input name="monthlyPremium" type="number" required min="0" step="any" value="${p.monthlyPremium}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
      </div>
      <div><label class="block font-semibold text-slate-700 mb-1">Nominee (optional)</label><input name="nominee" value="${escapeHtml(p.nominee || '')}" placeholder="e.g. Spouse / Parent name" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      <div class="flex justify-end gap-2 pt-3">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-slate-900 font-semibold">${existing ? 'Save Policy' : 'Add Policy'}</button>
      </div>
    </form>
  `, () => {
    document.getElementById('insForm').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const pDate = requireValidDateInput(fd.get('purchaseDate'), 'Purchase Date', false);
      if (pDate === null) return;
      const item = { id: existing ? existing.id : genId('ins'), name: fd.get('name').trim(), type: fd.get('type'), policyNo: fd.get('policyNo').trim(), holder: fd.get('holder').trim(), member: fd.get('member').trim(), purchaseDate: pDate, monthlyPremium: Number(fd.get('monthlyPremium')) || 0, nominee: (fd.get('nominee') || '').trim() };
      if (!state.insurances) state.insurances = [];
      if (existing) state.insurances = state.insurances.map(x => x.id === existing.id ? item : x);
      else { state.insurances.push(item); state.isSample = false; }
      (existing ? crudUpdate('insurances', item.id, item) : crudCreate('insurances', item));
      closeModal(); renderInsurance(); toast(`${existing ? 'Updated' : 'Added'} ${item.name}`);
    });
  });
}

// =========================================================================
// RENDER: LIABILITIES & LOANS
// =========================================================================
function getTotalLiabilities() {
  return (state.liabilities || []).reduce((sum, l) => sum + (Number(l.outstanding) || 0), 0);
}

function calcEmi(p, annualRate, months) {
  if (!p || !months) return 0;
  const r = (annualRate || 0) / 100 / 12;
  if (r === 0) return Math.round(p / months);
  return Math.round(p * r * Math.pow(1 + r, months) / (Math.pow(1 + r, months) - 1));
  refreshIcons();
}

function renderLiabilities() {
  const list = state.liabilities || [];
  const totalOut = list.reduce((s, l) => s + (Number(l.outstanding) || 0), 0);
  const totalEmi = list.reduce((s, l) => s + (Number(l.emi) || 0), 0);
  const totalAnnInt = list.reduce((s, l) => s + ((Number(l.outstanding) || 0) * ((Number(l.rate) || 0) / 100)), 0);
  const t = calcTotals();
  const netWorth = t.totalValue - totalOut;

  document.getElementById('liabKpis').innerHTML = `
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Total Outstanding Debt</div><div class="text-xl font-bold text-rose-600 mt-1 tabular-nums">${fmtINR(totalOut)}</div><div class="text-[11px] text-slate-400 mt-0.5">${list.length} active loan${list.length === 1 ? '' : 's'}</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Monthly EMI Outflow</div><div class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${fmtINR(totalEmi)}</div><div class="text-[11px] text-slate-400 mt-0.5">${fmtINR(totalEmi * 12)} / year</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">Est. Annual Interest</div><div class="text-xl font-bold text-amber-600 mt-1 tabular-nums">${fmtINR(totalAnnInt)}</div><div class="text-[11px] text-indigo-600 mt-0.5">80E/24(b) links to Tax</div></div>
    <div class="card p-4"><div class="text-[11px] font-semibold uppercase text-slate-500">True Net Worth</div><div class="text-xl font-bold ${netWorth >= 0 ? 'text-emerald-600' : 'text-rose-600'} mt-1 tabular-nums">${fmtINR(netWorth)}</div><div class="text-[11px] text-slate-400 mt-0.5">Assets minus Liabilities</div></div>
  `;

  const used = ['ALL', ...new Set(list.map(l => l.type))];
  if (!used.includes(currentLiabFilter)) currentLiabFilter = 'ALL';
  document.getElementById('liabTypePills').innerHTML = used.map(tp => `
    <button data-liab-type="${escapeHtml(tp)}" class="px-3 py-1 rounded-lg text-xs font-semibold ${tp === currentLiabFilter ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">${tp === 'ALL' ? 'All Loans' : escapeHtml(tp)}</button>
  `).join('');

  const filtered = list.filter(l => currentLiabFilter === 'ALL' || l.type === currentLiabFilter);
  document.getElementById('liabTableBody').innerHTML = filtered.length
    ? filtered.map(l => {
        const annInt = (Number(l.outstanding) || 0) * ((Number(l.rate) || 0) / 100);
        const paidPct = l.principal > 0 ? Math.max(0, Math.min(100, ((l.principal - l.outstanding) / l.principal) * 100)) : 0;
        const taxBadge = l.type === 'Education Loan'
          ? '<span class="ml-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">80E</span>'
          : l.type === 'Home Loan'
          ? '<span class="ml-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">24(b)</span>'
          : '';
        return `
          <tr class="hover:bg-slate-50/80 transition-colors">
            <td class="py-3 pr-3"><div class="font-bold text-slate-900">${escapeHtml(l.name)}</div><div class="text-[11px] text-slate-500">${escapeHtml(l.lender || '—')} · ${l.remainingMonths || 0} mo left</div></td>
            <td class="py-3 px-2 whitespace-nowrap"><span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700">${escapeHtml(l.type)}</span>${taxBadge}</td>
            <td class="py-3 px-2 text-right tabular-nums font-bold text-slate-900">${fmtINR(l.outstanding)}</td>
            <td class="py-3 px-2 text-right tabular-nums text-slate-700">${Number(l.rate || 0).toFixed(2)}%</td>
            <td class="py-3 px-2 text-right tabular-nums font-semibold text-slate-900">${fmtINR(l.emi)}</td>
            <td class="py-3 px-2 text-right tabular-nums text-amber-700 font-medium">${fmtINR(annInt)}</td>
            <td class="py-3 px-2 text-right tabular-nums"><div class="font-semibold text-emerald-700">${paidPct.toFixed(0)}%</div><div class="w-14 h-1.5 bg-slate-100 rounded-full ml-auto mt-0.5 overflow-hidden"><div class="h-full bg-emerald-500 rounded-full" style="width:${paidPct}%"></div></div></td>
            <td class="py-3 pl-2 text-right whitespace-nowrap">
              <button data-edit-liab="${l.id}" class="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button>
              <button data-delete-liab="${l.id}" class="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></button>
            </td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="8" class="py-8 text-center text-slate-400">No loans tracked. Click "+ Add Loan / Liability" to add an Education Loan, Home Loan, or EMI.</td></tr>`;

  const typeMap = {};
  list.forEach(l => { typeMap[l.type] = (typeMap[l.type] || 0) + (Number(l.outstanding) || 0); });
  const labels = Object.keys(typeMap);
  const colors = ['#6366f1', '#f43f5e', '#f59e0b', '#0d9488', '#64748b'];

  renderChart('liabDonutChart', {
    type: 'doughnut',
    data: { labels: labels.length ? labels : ['No Debt'], datasets: [{ data: labels.length ? labels.map(k => typeMap[k]) : [1], backgroundColor: labels.length ? colors.slice(0, labels.length) : ['#e2e8f0'], borderWidth: 2, borderColor: '#fff' }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '64%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => labels.length ? ` ${ctx.label}: ${fmtINR(ctx.parsed)}` : ' Zero debt!' } } } }
  });

  document.getElementById('liabLegend').innerHTML = labels.map((k, idx) => `
    <div class="flex items-center justify-between"><span class="flex items-center gap-1.5 text-slate-600"><span class="w-2 h-2 rounded-full" style="background:${colors[idx % colors.length]}"></span>${escapeHtml(k)}</span><span class="font-semibold tabular-nums text-slate-900">${fmtINR(typeMap[k])}</span></div>
  `).join('') || '<span class="text-slate-400">Debt free!</span>';

  renderChart('netWorthBarChart', {
    type: 'bar',
    data: { labels: ['Assets', 'Liabilities', 'Net Worth'], datasets: [{ data: [t.totalValue, totalOut, Math.max(0, netWorth)], backgroundColor: ['#4f46e5', '#f43f5e', '#10b981'], borderRadius: 6 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${fmtINR(ctx.parsed.y)}` } } }, scales: { y: { grid: { color: '#f1f5f9' }, ticks: { callback: v => v >= 1e5 ? `${(v/1e5).toFixed(0)}L` : `₹${v}`, font: { size: 10 } } }, x: { grid: { display: false }, ticks: { font: { size: 11 } } } } }
  });

  const debtRatio = t.totalValue > 0 ? ((totalOut / t.totalValue) * 100).toFixed(1) : '0.0';
  document.getElementById('netWorthSummaryNote').textContent = `Debt-to-Asset Ratio: ${debtRatio}% (healthy is typically under 30–35%).`;
}

function openLiabModal(existing = null) {
  const l = existing || { name: '', lender: '', type: 'Education Loan', principal: 500000, outstanding: 500000, rate: 8.5, emi: 10258, remainingMonths: 60 };
  openModal(existing ? `Edit ${existing.name}` : 'Add Loan / Liability', `
    <form id="liabForm" class="space-y-3 text-xs">
      <div><label class="block font-semibold text-slate-700 mb-1">Loan Name *</label><input name="name" required value="${escapeHtml(l.name)}" placeholder="e.g. MBA Education Loan" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Loan Type</label><select name="type" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white">${LIAB_TYPES.map(tp => `<option value="${tp}" ${l.type === tp ? 'selected' : ''}>${tp}</option>`).join('')}</select></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Bank / Lender</label><input name="lender" value="${escapeHtml(l.lender || '')}" placeholder="e.g. SBI, HDFC" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Original Principal (₹) *</label><input name="principal" type="number" required min="0" step="any" value="${l.principal}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Outstanding Balance (₹) *</label><input name="outstanding" type="number" required min="0" step="any" value="${l.outstanding}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div><label class="block font-semibold text-slate-700 mb-1">Rate (% p.a.)</label><input name="rate" type="number" required min="0" max="45" step="any" value="${l.rate}" class="w-full border border-slate-300 rounded-lg px-2 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Months Left</label><input name="remainingMonths" type="number" min="1" max="360" value="${l.remainingMonths}" class="w-full border border-slate-300 rounded-lg px-2 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Monthly EMI (₹)</label><input name="emi" id="liabEmiInput" type="number" min="0" step="any" value="${l.emi}" class="w-full border border-slate-300 rounded-lg px-2 py-2 tabular-nums" /></div>
      </div>
      <button type="button" id="liabAutoCalcEmiBtn" class="text-[11px] font-semibold text-indigo-600 hover:underline">Auto-calculate EMI from Outstanding, Rate & Months Left</button>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-slate-900 font-semibold">${existing ? 'Save Loan' : 'Add Loan'}</button>
      </div>
    </form>
  `, () => {
    const form = document.getElementById('liabForm');
    document.getElementById('liabAutoCalcEmiBtn').addEventListener('click', () => {
      const out = Number(form.outstanding.value) || 0;
      const rate = Number(form.rate.value) || 0;
      const mo = Number(form.remainingMonths.value) || 1;
      document.getElementById('liabEmiInput').value = calcEmi(out, rate, mo);
    });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const tp = fd.get('type');
      const item = {
        id: existing ? existing.id : genId('l'),
        name: fd.get('name').trim(),
        lender: fd.get('lender').trim(),
        type: tp,
        principal: Number(fd.get('principal')) || 0,
        outstanding: Number(fd.get('outstanding')) || 0,
        rate: Number(fd.get('rate')) || 0,
        remainingMonths: Number(fd.get('remainingMonths')) || 0,
        emi: Number(fd.get('emi')) || 0,
        taxTag: tp === 'Education Loan' ? '80E / Sec 129' : tp === 'Home Loan' ? '24(b)' : 'None'
      };
      if (!state.liabilities) state.liabilities = [];
      if (existing) state.liabilities = state.liabilities.map(x => x.id === existing.id ? item : x);
      else { state.liabilities.push(item); state.isSample = false; }
      (existing ? crudUpdate('liabilities', item.id, item) : crudCreate('liabilities', item));
      syncCurrentNetWorth();
      closeModal(); renderAll(); toast(`${existing ? 'Updated' : 'Added'} ${item.name}`);
    });
  });
}

// =========================================================================
// RENDER: INCOME TAX PLANNER (FY 2026-27 / AY 2027-28)
// =========================================================================
function calcSlabTax(taxable, slabs) {
  let tax = 0, prev = 0;
  for (const [limit, rate] of slabs) {
    if (taxable > prev) {
      const slice = Math.min(taxable, limit) - prev;
      tax += slice * rate;
      prev = limit;
    } else break;
  }
  return tax;
}

function calcSurcharge(tax, taxable, isNew) {
  if (taxable > 50000000) return tax * (isNew ? 0.25 : 0.37);
  if (taxable > 20000000) return tax * 0.25;
  if (taxable > 10000000) return tax * 0.15;
  if (taxable > 5000000) return tax * 0.10;
  return 0;
}

function computeTaxes(tp) {
  const grossIncome = (Number(tp.salary) || 0) + (Number(tp.fdInterest) || 0) + (Number(tp.savingsInterest) || 0) + (Number(tp.otherIncome) || 0);

  // NEW REGIME (FY 2026-27, Sec 202(1) Income-tax Act 2025 / 115BAC)
  const newStd = Math.min(Number(tp.salary) || 0, 75000);
  const newTaxable = Math.max(0, grossIncome - newStd);
  const newSlabs = [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]];
  const newBaseTax = calcSlabTax(newTaxable, newSlabs);
  let newRebate = 0;
  if (newTaxable <= 1200000) {
    newRebate = Math.min(newBaseTax, 60000);
  } else {
    const excess = newTaxable - 1200000;
    if (newBaseTax > excess) newRebate = newBaseTax - excess;
  }
  const newAfterRebate = Math.max(0, newBaseTax - newRebate);
  const newSurcharge = calcSurcharge(newAfterRebate, newTaxable, true);
  const newCess = (newAfterRebate + newSurcharge) * 0.04;
  const newTotal = Math.round(newAfterRebate + newSurcharge + newCess);

  // OLD REGIME (FY 2026-27)
  const oldStd = Math.min(Number(tp.salary) || 0, 50000);
  const d80c = Math.min(150000, Number(tp.ded80C) || 0);
  const dNps = Math.min(50000, Number(tp.dedNps) || 0);
  const d80d = Math.min(100000, Number(tp.ded80D) || 0);
  const d80e = Math.max(0, Number(tp.ded80E) || 0);
  const d24b = Math.min(200000, Number(tp.ded24b) || 0);
  const dHra = Math.max(0, Number(tp.dedHra) || 0);
  const dInterest = tp.ageGroup === 'under60'
    ? Math.min(10000, Number(tp.savingsInterest) || 0)
    : Math.min(50000, (Number(tp.savingsInterest) || 0) + (Number(tp.fdInterest) || 0));

  const oldChapter6A = d80c + dNps + d80d + d80e + d24b + dHra + dInterest;
  const oldTaxable = Math.max(0, grossIncome - oldStd - oldChapter6A);

  const oldEx = tp.ageGroup === 'supersenior' ? 500000 : tp.ageGroup === 'senior' ? 300000 : 250000;
  const oldSlabs = tp.ageGroup === 'supersenior'
    ? [[500000, 0], [1000000, 0.20], [Infinity, 0.30]]
    : [[oldEx, 0], [500000, 0.05], [1000000, 0.20], [Infinity, 0.30]];

  const oldBaseTax = calcSlabTax(oldTaxable, oldSlabs);
  const oldRebate = oldTaxable <= 500000 ? Math.min(oldBaseTax, 12500) : 0;
  const oldAfterRebate = Math.max(0, oldBaseTax - oldRebate);
  const oldSurcharge = calcSurcharge(oldAfterRebate, oldTaxable, false);
  const oldCess = (oldAfterRebate + oldSurcharge) * 0.04;
  const oldTotal = Math.round(oldAfterRebate + oldSurcharge + oldCess);

  return {
    grossIncome,
    new: { std: newStd, deductions: 0, taxable: newTaxable, baseTax: newBaseTax, rebate: newRebate, surcharge: newSurcharge, cess: newCess, total: newTotal },
    old: { std: oldStd, deductions: oldChapter6A, dInterest, taxable: oldTaxable, baseTax: oldBaseTax, rebate: oldRebate, surcharge: oldSurcharge, cess: oldCess, total: oldTotal }
  };
}

function syncTaxFromPortfolio() {
  const fdInt = (state.otherAssets || [])
    .filter(a => a.type === 'FD')
    .reduce((s, a) => s + (Number(a.principal) || 0) * ((Number(a.rate) || 0) / 100), 0);
  const savInt = (state.otherAssets || [])
    .filter(a => ['Bank Account', 'Cash', 'Emergency Fund'].includes(a.type))
    .reduce((s, a) => s + (Number(a.currentValue) || 0) * ((Number(a.rate) || 0) / 100), 0);
  const eduInt = (state.liabilities || [])
    .filter(l => l.type === 'Education Loan')
    .reduce((s, l) => s + (Number(l.outstanding) || 0) * ((Number(l.rate) || 0) / 100), 0);
  const homeInt = (state.liabilities || [])
    .filter(l => l.type === 'Home Loan')
    .reduce((s, l) => s + (Number(l.outstanding) || 0) * ((Number(l.rate) || 0) / 100), 0);

  const activeSt = getActiveStrategy(getCurrentYm()) || (state.incomeStrategies && state.incomeStrategies[0]);
  const estSalary = activeSt ? activeSt.monthlyIncome * 12 : (state.taxProfile.salary || 0);

  state.taxProfile = {
    ...state.taxProfile,
    salary: Math.round(estSalary),
    fdInterest: Math.round(fdInt),
    savingsInterest: Math.round(savInt),
    ded80E: Math.round(eduInt),
    ded80D: Math.min(100000, Math.round((state.insurances || []).filter(p => p.type === 'Health Insurance').reduce((s, p) => s + (Number(p.monthlyPremium) || 0) * 12, 0)) || state.taxProfile.ded80D || 0),
    ded24b: Math.min(200000, Math.round(homeInt))
  };
  saveState();
  renderTax();
  toast('Synced interest earned, salary & 80E/24(b) loan interest from portfolio!');
  refreshIcons();
}

function renderTax() {
  const tp = state.taxProfile || {};
  const ids = [
    ['taxSalary', 'salary'], ['taxFdInterest', 'fdInterest'], ['taxSavingsInterest', 'savingsInterest'],
    ['taxOtherIncome', 'otherIncome'], ['taxDed80C', 'ded80C'], ['taxDedNps', 'dedNps'],
    ['taxDed80D', 'ded80D'], ['taxDed80E', 'ded80E'], ['taxDed24b', 'ded24b'], ['taxDedHra', 'dedHra']
  ];
  ids.forEach(([elId, key]) => {
    const el = document.getElementById(elId);
    if (el && document.activeElement !== el) el.value = tp[key] || 0;
  });
  const ageEl = document.getElementById('taxAgeGroup');
  if (ageEl) ageEl.value = tp.ageGroup || 'under60';

  const res = computeTaxes(tp);
  const diff = res.old.total - res.new.total;
  const best = diff >= 0 ? 'New Regime' : 'Old Regime';
  const savings = Math.abs(diff);
  const bestTax = Math.min(res.new.total, res.old.total);
  const effRate = res.grossIncome > 0 ? (bestTax / res.grossIncome) * 100 : 0;
  const monthlyTakeHome = Math.max(0, (res.grossIncome - bestTax) / 12);

  document.getElementById('taxHeroBanner').innerHTML = `
    <div>
      <div class="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300 bg-emerald-500/15 px-2.5 py-0.5 rounded-full">
        Recommended: ${best}
      </div>
      <div class="text-2xl sm:text-3xl font-bold mt-2 tabular-nums">
        ${savings > 0 ? `Save ${fmtINR(savings)} / year` : 'Both Regimes Equal'}
      </div>
      <p class="text-xs text-slate-300 mt-1">Lowest tax payable: <span class="font-semibold text-white">${fmtINR(bestTax)}</span> (${effRate.toFixed(1)}% effective rate)</p>
    </div>
    <div class="flex flex-wrap gap-3">
      <div class="bg-white/10 rounded-xl px-4 py-2.5 text-right">
        <div class="text-[10px] text-slate-300 uppercase font-semibold">Est. Net Annual</div>
        <div class="text-base font-bold tabular-nums">${fmtINR(res.grossIncome - bestTax)}</div>
      </div>
      <div class="bg-white/10 rounded-xl px-4 py-2.5 text-right">
        <div class="text-[10px] text-slate-300 uppercase font-semibold">Est. Monthly Post-Tax</div>
        <div class="text-base font-bold text-emerald-300 tabular-nums">${fmtINR(monthlyTakeHome)}</div>
      </div>
    </div>
  `;

  const row = (label, nVal, oVal, bold = false, accent = '') => `
    <tr class="${bold ? 'bg-slate-50 font-bold text-slate-900' : ''}">
      <td class="py-2.5 pr-3 ${bold ? 'font-bold' : 'text-slate-600'}">${label}</td>
      <td class="py-2.5 px-3 text-right tabular-nums ${accent}">${nVal}</td>
      <td class="py-2.5 pl-3 text-right tabular-nums ${accent}">${oVal}</td>
    </tr>
  `;

  document.getElementById('taxComparisonBody').innerHTML = [
    row('Gross Total Income (incl. Interest)', fmtINR(res.grossIncome), fmtINR(res.grossIncome)),
    row('Standard Deduction', `− ${fmtINR(res.new.std)}`, `− ${fmtINR(res.old.std)}`),
    row('Other Deductions (80C/NPS/80D/80E/24b/HRA/80TTA)', '₹0', `− ${fmtINR(res.old.deductions)}`),
    row('Net Taxable Income', fmtINR(res.new.taxable), fmtINR(res.old.taxable), true),
    row('Tax on Slabs', fmtINR(res.new.baseTax), fmtINR(res.old.baseTax)),
    row('Rebate u/s 87A / Marginal Relief', `− ${fmtINR(res.new.rebate)}`, `− ${fmtINR(res.old.rebate)}`),
    row('Surcharge', fmtINR(res.new.surcharge), fmtINR(res.old.surcharge)),
    row('Health & Education Cess (4%)', fmtINR(res.new.cess), fmtINR(res.old.cess)),
    row('Final Tax Payable', fmtINR(res.new.total), fmtINR(res.old.total), true, 'text-indigo-700 text-sm')
  ].join('');

  renderChart('taxCompareChart', {
    type: 'bar',
    data: {
      labels: ['New Regime', 'Old Regime'],
      datasets: [{
        label: 'Total Tax (₹)',
        data: [res.new.total, res.old.total],
        backgroundColor: [res.new.total <= res.old.total ? '#10b981' : '#94a3b8', res.old.total < res.new.total ? '#10b981' : '#94a3b8'],
        borderRadius: 8,
        barThickness: 48
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${fmtINR(ctx.parsed.y)}` } } },
      scales: { y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { callback: v => v >= 1e5 ? `${(v/1e5).toFixed(1)}L` : `₹${v}`, font: { size: 10 } } }, x: { grid: { display: false }, ticks: { font: { size: 11, weight: 'bold' } } } }
    }
  });
}


// =========================================================================
// RENDER: JOURNAL
// =========================================================================
function renderJournal() {
  renderSnapshotHistory();
  const badgeCls = { BUY: 'bg-emerald-100 text-emerald-700', SELL: 'bg-rose-100 text-rose-700', SIP: 'bg-violet-100 text-violet-700', DEPOSIT: 'bg-amber-100 text-amber-700' };
  if (Array.isArray(state.journal) && state.journal.length > 1) {
    const seenJ = new Set();
    state.journal = state.journal.filter(j => {
      if (!j || !j.id) return true;
      if (seenJ.has(j.id)) return false;
      seenJ.add(j.id);
      return true;
    });
  }
  document.getElementById('journalTableBody').innerHTML = state.journal.length
    ? state.journal.map(j => `
        <tr class="hover:bg-slate-50/80 transition-colors">
          <td class="py-2.5 pr-2 text-slate-500 whitespace-nowrap">${escapeHtml(j.date)}</td>
          <td class="py-2.5 px-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${badgeCls[j.action] || 'bg-slate-100 text-slate-700'}">${escapeHtml(j.action)}</span></td>
          <td class="py-2.5 px-2 font-semibold text-slate-900">${escapeHtml(j.asset)}</td>
          <td class="py-2.5 px-2 text-right tabular-nums text-slate-700">${j.qty}</td>
          <td class="py-2.5 px-2 text-right tabular-nums text-slate-600">${fmtINR(j.price, true)}</td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold text-slate-900">${fmtINR(j.total)}</td>
          <td class="py-2.5 pl-2 text-slate-500 truncate max-w-[180px]">${escapeHtml(j.notes || '—')}</td>
        </tr>
      `).join('')
    : `<tr><td colspan="7" class="py-8 text-center text-slate-400">No transactions recorded yet.</td></tr>`;
}

// =========================================================================
// MODALS
// =========================================================================
function openModal(title, html, onBind) {
  document.getElementById('modalTitle').textContent = title;
  const bodyEl = document.getElementById('modalBody');
  const freshBody = bodyEl.cloneNode(false);
  freshBody.innerHTML = html;
  bodyEl.parentNode.replaceChild(freshBody, bodyEl);
  document.getElementById('modalOverlay').classList.remove('hidden');
  if (onBind) onBind();
  if (window.lucide) lucide.createIcons();
}
function closeModal() { document.getElementById('modalOverlay').classList.add('hidden'); }

function openQuickAddChooser() {
  openModal('Add to FolioSync', `
    <div class="grid grid-cols-1 gap-2.5">
      <button data-pick="stock" class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 text-left">
        <div class="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center"><i data-lucide="trending-up" class="w-4 h-4"></i></div>
        <div><div class="text-sm font-bold text-slate-900">Stock (NSE / BSE)</div><div class="text-xs text-slate-500">Quantity, avg price, LTP & target weight</div></div>
      </button>
      <button data-pick="mf" class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-violet-400 hover:bg-violet-50/40 text-left">
        <div class="w-9 h-9 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center"><i data-lucide="pie-chart" class="w-4 h-4"></i></div>
        <div><div class="text-sm font-bold text-slate-900">Mutual Fund / SIP</div><div class="text-xs text-slate-500">Units, NAV, category & monthly SIP</div></div>
      </button>
      <button data-pick="asset" class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/40 text-left">
        <div class="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center"><i data-lucide="landmark" class="w-4 h-4"></i></div>
        <div><div class="text-sm font-bold text-slate-900">PF, EPF, PPF, NPS, FD, Bank or Custom</div><div class="text-xs text-slate-500">Any account type with bank, rate & maturity</div></div>
      </button>
      <button data-pick="goal" class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/40 text-left">
        <div class="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center"><i data-lucide="target" class="w-4 h-4"></i></div>
        <div><div class="text-sm font-bold text-slate-900">Financial Goal</div><div class="text-xs text-slate-500">Emergency fund, home, retirement or custom goal</div></div>
      </button>
      <button data-pick="trade" class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50 text-left">
        <div class="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center"><i data-lucide="arrow-left-right" class="w-4 h-4"></i></div>
        <div><div class="text-sm font-bold text-slate-900">Log Buy / Sell Trade</div><div class="text-xs text-slate-500">Auto-updates avg buy price & journal</div></div>
      </button>
    </div>
  `, () => {
    document.querySelectorAll('#modalBody [data-pick]').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.pick;
        if (p === 'stock') openStockModal();
        else if (p === 'mf') openMfModal();
        else if (p === 'asset') openAssetModal();
        else if (p === 'goal') openGoalModal();
        else if (p === 'trade') openTradeModal();
      });
    });
  });
}

function openStockModal(existing = null) {
  const s = existing || { symbol: '', name: '', sector: 'Equity', qty: 10, avgPrice: 500, currentPrice: 0, targetWeight: 10, nominee: '' };
  openModal(existing ? `Edit ${existing.symbol}` : 'Add Stock', `
    <form id="stockForm" class="space-y-3 text-xs">
      <div class="rounded-lg border border-indigo-100 bg-indigo-50/40 p-2.5 space-y-2">
        <label class="block font-semibold text-slate-700">Search &amp; Select Stock (NSE / BSE) *</label>
        <div class="flex items-center gap-2">
          <input id="stockCatalogSearchInput" type="text" value="${escapeHtml(existing ? `${s.symbol} - ${s.name}` : '')}" placeholder="Type company or ticker (e.g. Reliance, TCS, HDFC)..." class="flex-1 border border-slate-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <button type="button" id="stockCatalogSearchBtn" class="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold whitespace-nowrap">Search</button>
        </div>
        <div id="stockCatalogResults" class="hidden max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100"></div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Symbol *</label><input name="symbol" id="stockSymbolInput" required value="${escapeHtml(s.symbol)}" placeholder="e.g. RELIANCE" class="w-full border border-slate-300 rounded-lg px-3 py-2 uppercase bg-slate-50" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Sector</label><input name="sector" id="stockSectorInput" value="${escapeHtml(s.sector)}" placeholder="e.g. IT" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-slate-50" /></div>
      </div>
      <div><label class="block font-semibold text-slate-700 mb-1">Company Name</label><input name="name" id="stockNameInput" value="${escapeHtml(s.name)}" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-slate-50" /></div>

      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Quantity (Shares) *</label><input name="qty" type="number" required min="0.001" step="any" value="${s.qty}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Avg Buy Price (₹) *</label><input name="avgPrice" id="stockAvgPriceInput" type="number" required min="0.01" step="any" value="${s.avgPrice}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div>
          <div class="flex items-center justify-between mb-1">
            <label class="font-semibold text-slate-700">Current LTP (Auto) *</label>
            <button type="button" id="stockManualLtpBtn" class="text-[10px] text-indigo-600 hover:underline font-semibold">Edit manually</button>
          </div>
          <input name="currentPrice" id="stockCurrentPriceInput" type="number" required min="0.01" step="any" readonly value="${s.currentPrice || ''}" placeholder="Auto-fetched" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums bg-slate-100 text-slate-700 font-semibold" />
        </div>
        <div><label class="block font-semibold text-slate-700 mb-1">Target Weight (%)</label><input name="targetWeight" type="number" min="0" max="100" step="any" value="${s.targetWeight}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
      </div>

      ${!existing ? `
      <div class="rounded-lg border border-indigo-100 bg-indigo-50/40 px-3 py-2.5 space-y-2">
        <div class="grid grid-cols-2 gap-3 items-end">
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Purchase Date (optional)</label>
            <input name="buyDate" type="date" min="1990-01-01" max="2100-12-31" value="" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" />
          </div>
          <label class="flex items-center gap-2 text-[11px] font-medium text-slate-700 pb-1.5 cursor-pointer">
            <input name="logBuyToJournal" type="checkbox" checked class="w-4 h-4 accent-indigo-600 rounded" />
            Log BUY in Journal &amp; Year-Wise
          </label>
        </div>
      </div>` : ''}
      <details class="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2" ${s.nominee ? 'open' : ''}>
        <summary class="cursor-pointer font-semibold text-slate-600 text-[11px] select-none">Optional Details (Nominee)</summary>
        <div class="pt-2">
          <label class="block font-semibold text-slate-700 mb-1">Nominee Name</label>
          <input name="nominee" value="${escapeHtml(s.nominee || '')}" placeholder="e.g. Spouse / Parent name" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white" />
        </div>
      </details>
      <div class="flex justify-end gap-2 pt-3">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-slate-900 hover:bg-slate-800 font-semibold">${existing ? 'Save' : 'Add Stock'}</button>
      </div>
    </form>
  `, () => {
    const searchInp = document.getElementById('stockCatalogSearchInput');
    const searchBtn = document.getElementById('stockCatalogSearchBtn');
    const resBox = document.getElementById('stockCatalogResults');
    const symInp = document.getElementById('stockSymbolInput');
    const nameInp = document.getElementById('stockNameInput');
    const secInp = document.getElementById('stockSectorInput');
    const ltpInp = document.getElementById('stockCurrentPriceInput');
    const avgInp = document.getElementById('stockAvgPriceInput');
    const manualLtpBtn = document.getElementById('stockManualLtpBtn');

    if (manualLtpBtn) {
      manualLtpBtn.addEventListener('click', () => {
        ltpInp.readOnly = false;
        ltpInp.classList.remove('bg-slate-100', 'text-slate-700');
        ltpInp.classList.add('bg-white');
        ltpInp.focus();
      });
    }

    const runStockSearch = async () => {
      const q = (searchInp.value || '').trim();
      if (q.length < 2) { toast('Enter at least 2 letters to search stocks.', 'error'); return; }
      searchBtn.disabled = true;
      searchBtn.textContent = 'Searching…';
      resBox.classList.remove('hidden');
      resBox.innerHTML = '<div class="p-2 text-[11px] text-slate-500">Searching stocks…</div>';
      try {
        const data = await directApi(`/api/market/stock-search?q=${encodeURIComponent(q)}`);
        const list = data.results || [];
        if (!list.length) {
          resBox.innerHTML = '<div class="p-2 text-[11px] text-slate-500">No matching NSE/BSE stocks found.</div>';
        } else {
          resBox.innerHTML = list.map(r => `
            <button type="button" data-pick-sym="${escapeHtml(r.symbol)}" data-pick-name="${escapeHtml(r.name)}" data-pick-sec="${escapeHtml(r.sector || 'Equity')}" data-pick-px="${r.price || 0}" class="w-full text-left px-2.5 py-2 hover:bg-indigo-50 transition-colors flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="font-bold text-slate-900 text-[11px]">${escapeHtml(r.symbol)}</div>
                <div class="text-[10px] text-slate-500 truncate">${escapeHtml(r.name)}</div>
              </div>
              <span class="text-[10px] font-semibold text-indigo-700 bg-indigo-100 px-1.5 py-0.5 rounded shrink-0">${escapeHtml(r.sector || 'NSE')}</span>
            </button>
          `).join('');
          resBox.querySelectorAll('[data-pick-sym]').forEach(btn => {
            btn.addEventListener('click', async () => {
              const sym = btn.dataset.pickSym;
              symInp.value = sym;
              nameInp.value = btn.dataset.pickName;
              secInp.value = btn.dataset.pickSec || 'Equity';
              resBox.classList.add('hidden');
              ltpInp.placeholder = 'Fetching live LTP…';
              try {
                const pxData = await directApi(`/api/market/stock-price/${encodeURIComponent(sym)}`);
                if (pxData.price > 0) {
                  ltpInp.value = pxData.price;
                  if (!existing) avgInp.value = pxData.price;
                  toast(`Selected ${sym} • Live LTP ₹${pxData.price}`);
                }
              } catch (err) {
                ltpInp.readOnly = false;
                ltpInp.classList.remove('bg-slate-100');
                ltpInp.classList.add('bg-white');
                toast(`Selected ${sym} — enter LTP manually if offline.`, 'info');
              }
            });
          });
        }
      } catch (err) {
        resBox.innerHTML = `<div class="p-2 text-[11px] text-rose-600">${escapeHtml(err.message || 'Search failed')}</div>`;
      } finally {
        searchBtn.disabled = false;
        searchBtn.textContent = 'Search';
      }
    };

    searchBtn.addEventListener('click', runStockSearch);
    let _stkDebounce = null;
    searchInp.addEventListener('input', () => {
      if (_stkDebounce) clearTimeout(_stkDebounce);
      if (searchInp.value.trim().length >= 3) {
        _stkDebounce = setTimeout(runStockSearch, 350);
      }
    });

    document.getElementById('stockForm').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const ltpVal = Number(fd.get('currentPrice')) || Number(fd.get('avgPrice')) || 0;
      const item = { id: existing ? existing.id : genId('st'), symbol: fd.get('symbol').trim().toUpperCase(), name: fd.get('name').trim() || fd.get('symbol').trim().toUpperCase(), sector: fd.get('sector').trim() || 'Other', qty: Number(fd.get('qty')), avgPrice: Number(fd.get('avgPrice')), currentPrice: ltpVal, targetWeight: Number(fd.get('targetWeight')) || 0, nominee: (fd.get('nominee') || '').trim() };
      if (existing) state.stocks = state.stocks.map(x => x.id === existing.id ? item : x);
      else { state.stocks.push(item); state.isSample = false; }
      (existing ? crudUpdate('stocks', item.id, item) : crudCreate('stocks', item));
      if (!existing) {
        const buyDate = requireValidDateInput(fd.get('buyDate'), 'Purchase Date', false);
        if (buyDate === null) return;
        const shouldLog = fd.get('logBuyToJournal') === 'on';
        const totalAmt = item.qty * item.avgPrice;
        if (buyDate && shouldLog && totalAmt > 0) {
          const jEntry = { id: genId('j'), date: buyDate, action: 'BUY', asset: item.symbol, qty: item.qty, price: item.avgPrice, total: totalAmt, notes: 'Initial stock purchase' };
          state.journal.unshift(jEntry);
          crudCreate('journal', jEntry);
          const yr = Number(buyDate.slice(0, 4));
          if (yr >= 1990 && yr <= 2100) syncYearToMysql(yr);
        }
      }
      syncCurrentNetWorth();
      closeModal(); renderAll(); toast(`${existing ? 'Updated' : 'Added'} ${item.symbol}`);
    });
  });
}

function inferAmcFromScheme(schemeName, metaStr = '') {
  const metaPart = String(metaStr || '').split('|')[0].trim();
  if (metaPart && !/^open ended|^close ended|^interval/i.test(metaPart)) {
    return metaPart;
  }
  const nm = String(schemeName || '').trim();
  if (!nm) return 'Direct';
  const knownAmcs = [
    '360 ONE', 'Aditya Birla Sun Life', 'Axis', 'Bajaj Finserv', 'Bandhan',
    'Bank of India', 'Baroda BNP Paribas', 'SBI', 'HDFC', 'ICICI Prudential',
    'Kotak', 'Nippon India', 'DSP', 'Mirae Asset', 'Motilal Oswal',
    'PGIM India', 'PPFAS', 'Parag Parikh', 'Quant', 'Tata', 'UTI',
    'Franklin Templeton', 'HSBC', 'Invesco India', 'JM Financial',
    'LIC', 'Mahindra Manulife', 'NJ', 'Navi', ' Edelweiss', 'Edelweiss',
    'Canara Robeco', 'Sundaram', 'Taurus', 'Trust', 'Union', 'WhiteOak', 'Zerodha'
  ];
  const low = nm.toLowerCase();
  for (const amc of knownAmcs) {
    const t = amc.trim().toLowerCase();
    if (low.startsWith(t + ' ') || low.includes(' ' + t + ' ')) {
      return amc.trim();
    }
  }
  const firstTwo = nm.split(/\s+/).slice(0, 2).join(' ');
  return firstTwo || 'Direct';
}

function openMfModal(existing = null) {
  const m = existing || { name: '', amc: '', category: 'Equity', investType: 'SIP', units: 100, avgNav: 50, currentNav: 0, sip: 5000, lumpsum: 0, startDate: '', autoEstimateSip: false, folioNo: '', nominee: '', schemeCode: '' };
  const currentType = m.investType || (m.sip > 0 && m.lumpsum > 0 ? 'Both' : (m.lumpsum > 0 ? 'Lump Sum' : 'SIP'));
  openModal(existing ? 'Edit Mutual Fund' : 'Add Mutual Fund', `
    <form id="mfForm" class="space-y-3 text-xs">
      <div class="rounded-lg border border-violet-100 bg-violet-50/40 p-2.5 space-y-2">
        <div class="flex items-center justify-between">
          <label class="font-semibold text-slate-700">Search &amp; Select AMFI Mutual Fund *</label>
        </div>
        <div class="flex items-center gap-2">
          <input name="name" id="mfNameInput" required value="${escapeHtml(m.name)}" placeholder="Type fund name (e.g. Parag Parikh Flexi Cap Direct Growth)..." class="flex-1 border border-slate-300 rounded-lg px-3 py-2 bg-white" />
          <button type="button" id="mfFindSchemeBtn" class="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold whitespace-nowrap">Search</button>
        </div>
        <div id="mfSchemeSearchResults" class="hidden max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100"></div>
        <input type="hidden" name="schemeCode" id="mfSchemeCodeInput" value="${escapeHtml(m.schemeCode || '')}" />
        <div id="mfSelectedCodeBadge" class="${m.schemeCode ? '' : 'hidden'} text-[10px] font-semibold text-violet-700">AMFI Scheme Code: <span id="mfCodeText" class="tabular-nums">${escapeHtml(m.schemeCode || '')}</span> (Auto-updates NAV)</div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">AMC</label><input name="amc" id="mfAmcInput" value="${escapeHtml(m.amc)}" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Category</label><select name="category" id="mfCatSelect" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white">${['Equity', 'Index', 'ELSS', 'Hybrid', 'Debt'].map(c => `<option value="${c}" ${m.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Investment Mode</label>
          <select id="mfInvestTypeSelect" name="investType" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white">
            ${['SIP', 'Lump Sum', 'Both'].map(t => `<option value="${t}" ${currentType === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
        <div><label class="block font-semibold text-slate-700 mb-1">Units *</label><input name="units" type="number" required min="0.001" step="any" value="${m.units}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div id="mfSipField"><label class="block font-semibold text-slate-700 mb-1">Monthly SIP (₹)</label><input name="sip" type="number" min="0" step="any" value="${m.sip || 0}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
        <div id="mfLumpsumField"><label class="block font-semibold text-slate-700 mb-1">Lump Sum Amount (₹)</label><input name="lumpsum" type="number" min="0" step="any" value="${m.lumpsum || 0}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Avg Purchase NAV (₹) *</label><input name="avgNav" id="mfAvgNavInput" type="number" required min="0.01" step="any" value="${m.avgNav}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Current NAV (₹) *</label>
          <input name="currentNav" id="mfCurrentNavInput" type="number" required min="0.01" step="any" value="${m.currentNav || ''}" placeholder="Auto-fetched" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums bg-white text-slate-900 font-semibold" />
        </div>
      </div>
      <div class="grid grid-cols-1 gap-2 pt-1 border-t border-slate-100">
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Investment / SIP Start Date <span class="font-normal text-slate-400">(optional — used for Year-Wise Split)</span></label>
          <input name="startDate" type="date" min="1990-01-01" max="2100-12-31" value="${escapeHtml(m.startDate || '')}" class="w-full border border-slate-300 rounded-lg px-3 py-2" />
        </div>
        <label id="mfAutoSipWrap" class="flex items-start gap-2 text-[11px] text-slate-600 cursor-pointer bg-violet-50/60 border border-violet-100 rounded-lg px-3 py-2">
          <input name="autoEstimateSip" type="checkbox" ${m.autoEstimateSip ? 'checked' : ''} class="mt-0.5 accent-violet-600" />
          <span><strong>Auto-estimate monthly SIP installments</strong> in Year-Wise Split from start date up to current month (skips months already logged in Journal).</span>
        </label>
        <details class="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2" ${(m.folioNo || m.nominee) ? 'open' : ''}>
          <summary class="cursor-pointer font-semibold text-slate-600 text-[11px] select-none">Optional Details (Folio No. &amp; Nominee)</summary>
          <div class="grid grid-cols-2 gap-2.5 pt-2">
            <div><label class="block font-semibold text-slate-700 mb-1">Folio Number</label><input name="folioNo" value="${escapeHtml(m.folioNo || '')}" placeholder="e.g. 12345678/90" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" /></div>
            <div><label class="block font-semibold text-slate-700 mb-1">Nominee</label><input name="nominee" value="${escapeHtml(m.nominee || '')}" placeholder="e.g. Spouse / Parent" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" /></div>
          </div>
        </details>
      </div>
      <div class="flex justify-end gap-2 pt-3">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-violet-600 hover:bg-violet-700 font-semibold">${existing ? 'Save' : 'Add Fund'}</button>
      </div>
    </form>
  `, () => {
    const typeSel = document.getElementById('mfInvestTypeSelect');
    const sipWrap = document.getElementById('mfSipField');
    const lsWrap = document.getElementById('mfLumpsumField');
    const autoSipWrap = document.getElementById('mfAutoSipWrap');
    const syncFields = () => {
      sipWrap.classList.toggle('hidden', typeSel.value === 'Lump Sum');
      lsWrap.classList.toggle('hidden', typeSel.value === 'SIP');
      if (autoSipWrap) autoSipWrap.classList.toggle('hidden', typeSel.value === 'Lump Sum');
    };
    typeSel.addEventListener('change', syncFields);
    syncFields();

    const findBtn = document.getElementById('mfFindSchemeBtn');
    const nameInp = document.getElementById('mfNameInput');
    const amcInp = document.getElementById('mfAmcInput');
    const codeInp = document.getElementById('mfSchemeCodeInput');
    const codeBadge = document.getElementById('mfSelectedCodeBadge');
    const codeText = document.getElementById('mfCodeText');
    const navInp = document.getElementById('mfCurrentNavInput');
    const avgNavInp = document.getElementById('mfAvgNavInput');
    const resBox = document.getElementById('mfSchemeSearchResults');

    let _mfDebounce = null;
    let _mfSearchSeq = 0;

    const clearMfResults = () => {
      if (_mfDebounce) { clearTimeout(_mfDebounce); _mfDebounce = null; }
      resBox.innerHTML = '';
      resBox.classList.add('hidden');
    };

    const runMfSearch = async () => {
      const q = (nameInp.value || '').trim();
      if (q.length < 2) {
        clearMfResults();
        return;
      }
      const seq = ++_mfSearchSeq;
      findBtn.disabled = true;
      findBtn.textContent = 'Searching…';
      resBox.classList.remove('hidden');
      resBox.innerHTML = '<div class="p-2 text-[11px] text-slate-500">Searching AMFI catalog…</div>';
      try {
        const data = await directApi(`/api/market/mf-search?q=${encodeURIComponent(q)}`);
        if (seq !== _mfSearchSeq) return;
        if (!(nameInp.value || '').trim()) { clearMfResults(); return; }
        const list = data.results || [];
        if (!list.length) {
          resBox.innerHTML = '<div class="p-2 text-[11px] text-slate-500">No AMFI matches found. Try shorter keywords.</div>';
        } else {
          resBox.innerHTML = list.map(r => `<button type="button" data-pick-code="${escapeHtml(r.schemeCode)}" data-pick-name="${escapeHtml(r.schemeName)}" data-pick-nav="${r.nav || 0}" data-pick-meta="${escapeHtml(r.meta || '')}" class="w-full text-left px-2.5 py-2 hover:bg-violet-50 transition-colors flex items-center justify-between gap-2"><span class="text-[11px] text-slate-800 truncate">${escapeHtml(r.schemeName)}</span><span class="text-[10px] font-bold text-violet-700 bg-violet-100 px-1.5 py-0.5 rounded shrink-0 tabular-nums">${r.nav > 0 ? '₹' + Number(r.nav).toFixed(2) : escapeHtml(r.schemeCode)}</span></button>`).join('');
          resBox.querySelectorAll('[data-pick-code]').forEach(btn => {
            btn.addEventListener('click', async () => {
              const code = btn.dataset.pickCode;
              const pickedName = btn.dataset.pickName;
              const cachedNav = Number(btn.dataset.pickNav) || 0;
              const metaStr = btn.dataset.pickMeta || '';
              codeInp.value = code;
              nameInp.value = pickedName;
              amcInp.value = inferAmcFromScheme(pickedName, metaStr);
              if (codeBadge && codeText) {
                codeText.textContent = code;
                codeBadge.classList.remove('hidden');
              }
              clearMfResults();
              if (cachedNav > 0) {
                navInp.value = cachedNav;
                if (!existing) avgNavInp.value = cachedNav;
              }
              try {
                const navData = await directApi(`/api/market/mf-nav/${encodeURIComponent(code)}`);
                if (navData.nav > 0) {
                  navInp.value = navData.nav;
                  if (!existing && !cachedNav) avgNavInp.value = navData.nav;
                  toast(`Selected ${pickedName} • NAV ₹${navData.nav}${navData.date ? ' (' + navData.date + ')' : ''}`);
                }
              } catch (err) {
                toast(`Scheme ${code} selected.`);
              }
            });
          });
        }
      } catch (err) {
        if (seq !== _mfSearchSeq) return;
        resBox.innerHTML = `<div class="p-2 text-[11px] text-rose-600">${escapeHtml(err.message || 'Search failed')}</div>`;
      } finally {
        if (seq === _mfSearchSeq) {
          findBtn.disabled = false;
          findBtn.textContent = 'Search';
        }
      }
    };

    if (findBtn) findBtn.addEventListener('click', runMfSearch);
    nameInp.addEventListener('input', () => {
      const trimmed = (nameInp.value || '').trim();
      if (!trimmed) {
        _mfSearchSeq++;
        codeInp.value = '';
        if (codeBadge) codeBadge.classList.add('hidden');
        clearMfResults();
        return;
      }
      if (trimmed.length < 2) {
        _mfSearchSeq++;
        clearMfResults();
        return;
      }
      if (_mfDebounce) clearTimeout(_mfDebounce);
      if (trimmed.length >= 3) {
        _mfDebounce = setTimeout(runMfSearch, 350);
      }
    });

    document.getElementById('mfForm').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const startDateVal = requireValidDateInput(fd.get('startDate'), 'Start Date', false);
      if (startDateVal === null) return;
      const investType = fd.get('investType');
      const curNavVal = Number(fd.get('currentNav')) || Number(fd.get('avgNav')) || 0;
      const item = {
        id: existing ? existing.id : genId('mf'),
        name: fd.get('name').trim(),
        amc: fd.get('amc').trim() || inferAmcFromScheme(fd.get('name').trim()),
        category: fd.get('category'),
        investType,
        units: Number(fd.get('units')),
        avgNav: Number(fd.get('avgNav')),
        currentNav: curNavVal,
        sip: investType === 'Lump Sum' ? 0 : (Number(fd.get('sip')) || 0),
        lumpsum: investType === 'SIP' ? 0 : (Number(fd.get('lumpsum')) || 0),
        startDate: startDateVal,
        autoEstimateSip: investType === 'Lump Sum' ? false : Boolean(fd.get('autoEstimateSip')),
        folioNo: (fd.get('folioNo') || '').trim(),
        nominee: (fd.get('nominee') || '').trim(),
        schemeCode: (fd.get('schemeCode') || '').trim()
      };
      if (existing) state.mutualFunds = state.mutualFunds.map(x => x.id === existing.id ? item : x);
      else { state.mutualFunds.push(item); state.isSample = false; }
      (existing ? crudUpdate('mutual-funds', item.id, item) : crudCreate('mutual-funds', item));
      syncCurrentNetWorth();
      syncYearToMysql(item.startDate && /^\d{4}/.test(item.startDate) ? Number(item.startDate.slice(0, 4)) : new Date().getFullYear());
      closeModal(); renderAll(); toast(`${existing ? 'Updated' : 'Added'} ${item.name}`);
    });
  });
}

function openAssetModal(existing = null) {
  const types = getAllAssetTypes();
  const a = existing || { name: '', institution: '', type: 'FD', principal: 100000, currentValue: 100000, rate: 7.2, startDate: new Date().toISOString().slice(0, 10), maturityDate: '', tag: '', folioNo: '', nominee: '' };
  openModal(existing ? 'Edit Account / Asset' : 'Add Account / Investment', `
    <form id="assetForm" class="space-y-3 text-xs">
      <div><label class="block font-semibold text-slate-700 mb-1">Account / Instrument Name *</label><input name="name" required value="${escapeHtml(a.name)}" placeholder="e.g. HDFC Salary A/c, EPF, SBI PPF, NPS" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Category *</label>
          <select name="type" id="assetTypeSelect" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white">
            ${types.map(t => `<option value="${escapeHtml(t)}" ${a.type === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
            <option value="__CUSTOM__">+ Create Custom Category...</option>
          </select>
        </div>
        <div><label class="block font-semibold text-slate-700 mb-1">Bank / Institution</label><input name="institution" value="${escapeHtml(a.institution)}" placeholder="e.g. EPFO, HDFC, SBI" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      </div>
      <div id="customTypeInputWrap" class="hidden">
        <label class="block font-semibold text-indigo-700 mb-1">New Custom Category Name *</label>
        <input name="customTypeName" id="customTypeNameInput" placeholder="e.g. Sukanya Samriddhi, US Stocks, LIC" class="w-full border border-indigo-300 rounded-lg px-3 py-2 bg-indigo-50/40" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Invested / Principal (₹) *</label><input name="principal" type="number" required min="0" step="any" value="${a.principal}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Current Value (₹) *</label><input name="currentValue" type="number" required min="0" step="any" value="${a.currentValue}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div><label class="block font-semibold text-slate-700 mb-1">Rate (% p.a.)</label><input name="rate" type="number" min="0" max="30" step="any" value="${a.rate}" class="w-full border border-slate-300 rounded-lg px-2.5 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Start Date</label><input name="startDate" type="date" min="1990-01-01" max="2100-12-31" value="${a.startDate || ''}" class="w-full border border-slate-300 rounded-lg px-2 py-2" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Maturity Date</label><input name="maturityDate" type="date" min="1990-01-01" max="2100-12-31" value="${a.maturityDate || ''}" class="w-full border border-slate-300 rounded-lg px-2 py-2" /></div>
      </div>
      <div id="assetPfSection" class="hidden rounded-lg border border-teal-200 bg-teal-50/50 p-3 space-y-2.5">
        <div class="text-[11px] font-bold text-teal-800 uppercase tracking-wide">PF Monthly Contribution Settings</div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Monthly PF Contribution (₹)</label>
            <input name="monthlyPf" id="assetMonthlyPf" type="number" min="0" step="any" value="${getPfContribMeta(a.id).monthlyPf || 0}" placeholder="e.g. 3600" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white tabular-nums" />
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Optional Collective Amount (₹)</label>
            <input name="collectiveAmt" id="assetCollectiveAmt" type="number" min="0" step="any" value="${getPfContribMeta(a.id).collectiveAmt || 0}" placeholder="Opening / lump sum" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white tabular-nums" />
          </div>
        </div>
        <label class="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer">
          <input name="autoEstimatePf" id="assetAutoEstimatePf" type="checkbox" ${getPfContribMeta(a.id).autoEstimatePf ? 'checked' : ''} class="mt-0.5 accent-teal-600" />
          <span><strong>Show monthly PF contribution each month</strong> in Year-Wise Split from Start Date up to current month (skips months already logged in Journal).</span>
        </label>
      </div>
      <div><label class="block font-semibold text-slate-700 mb-1">Label / Tag (optional)</label><input name="tag" value="${escapeHtml(a.tag || '')}" placeholder="e.g. Retirement, Salary, Joint, Emergency" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      <details class="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2" ${(a.folioNo || a.nominee) ? 'open' : ''}>
        <summary class="cursor-pointer font-semibold text-slate-600 text-[11px] select-none">Optional Details (Folio / Account No. &amp; Nominee)</summary>
        <div class="grid grid-cols-2 gap-2.5 pt-2">
          <div><label class="block font-semibold text-slate-700 mb-1">Folio / Account / PRAN</label><input name="folioNo" value="${escapeHtml(a.folioNo || '')}" placeholder="Account or Folio No." class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" /></div>
          <div><label class="block font-semibold text-slate-700 mb-1">Nominee</label><input name="nominee" value="${escapeHtml(a.nominee || '')}" placeholder="e.g. Spouse / Parent" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" /></div>
        </div>
      </details>
      <div class="flex justify-end gap-2 pt-3">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-amber-600 hover:bg-amber-700 font-semibold">${existing ? 'Save' : 'Add Account'}</button>
      </div>
    </form>
  `, () => {
    const sel = document.getElementById('assetTypeSelect');
    const wrap = document.getElementById('customTypeInputWrap');
    const pfSec = document.getElementById('assetPfSection');
    const syncPfSec = () => {
      const valLow = String(sel.value || '').trim().toLowerCase();
      const isRet = RETIREMENT_TYPES.map(t => t.toLowerCase()).includes(valLow);
      if (pfSec) pfSec.classList.toggle('hidden', !isRet);
    };
    sel.addEventListener('change', () => {
      wrap.classList.toggle('hidden', sel.value !== '__CUSTOM__');
      syncPfSec();
    });
    syncPfSec();
    document.getElementById('assetForm').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      let type = fd.get('type');
      if (type === '__CUSTOM__') {
        const custom = (fd.get('customTypeName') || '').trim();
        if (!custom) { toast('Enter a custom category name.', 'error'); return; }
        type = custom;
        if (!state.customAssetTypes.includes(custom) && !DEFAULT_ASSET_TYPES.includes(custom)) {
          state.customAssetTypes.push(custom);
          crudCreate('custom-asset-types', { name: custom });
        }
      }
      const aStart = requireValidDateInput(fd.get('startDate'), 'Start Date', false);
      if (aStart === null) return;
      const aMat = requireValidDateInput(fd.get('maturityDate'), 'Maturity Date', false);
      if (aMat === null) return;
      const item = { id: existing ? existing.id : genId('oa'), name: fd.get('name').trim(), type, institution: fd.get('institution').trim(), principal: Number(fd.get('principal')), currentValue: Number(fd.get('currentValue')), rate: Number(fd.get('rate')) || 0, startDate: aStart, maturityDate: aMat, tag: fd.get('tag').trim(), folioNo: (fd.get('folioNo') || '').trim(), nominee: (fd.get('nominee') || '').trim() };
      const isRetType = RETIREMENT_TYPES.map(t => t.toLowerCase()).includes(String(type || '').trim().toLowerCase());
      if (isRetType) {
        setPfContribMeta(item.id, {
          monthlyPf: Math.max(0, Number(fd.get('monthlyPf')) || 0),
          collectiveAmt: Math.max(0, Number(fd.get('collectiveAmt')) || 0),
          autoEstimatePf: Boolean(fd.get('autoEstimatePf'))
        });
      }
      if (existing) state.otherAssets = state.otherAssets.map(x => x.id === existing.id ? item : x);
      else { state.otherAssets.push(item); state.isSample = false; }
      (existing ? crudUpdate('other-assets', item.id, item) : crudCreate('other-assets', item));
      syncCurrentNetWorth();
      syncYearToMysql(item.startDate && /^\d{4}/.test(item.startDate) ? Number(item.startDate.slice(0, 4)) : new Date().getFullYear());
      closeModal(); renderAll(); toast(`${existing ? 'Updated' : 'Added'} ${item.name}`);
    });
  });
}

function openCustomTypeModal() {
  openModal('Create Custom Investment Category', `
    <form id="customCatForm" class="space-y-3 text-xs">
      <p class="text-slate-600">Create any category (e.g., Sukanya Samriddhi, US Stocks, LIC, Sovereign Bonds, Rental Property) to track in FolioSync.</p>
      <input name="catName" required placeholder="Category name..." class="w-full border border-slate-300 rounded-lg px-3 py-2" />
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-slate-900 font-semibold">Add Category</button>
      </div>
    </form>
  `, () => {
    document.getElementById('customCatForm').addEventListener('submit', e => {
      e.preventDefault();
      const name = new FormData(e.target).get('catName').trim();
      if (name && !getAllAssetTypes().includes(name)) {
        state.customAssetTypes.push(name);
        crudCreate('custom-asset-types', { name });
        closeModal(); renderAll();
        toast(`Added "${name}" category — ready to use in Add Account.`);
      } else {
        toast('Category already exists.', 'info');
      }
    });
  });
}

function openGoalModal(existing = null) {
  const linkOptions = [
    { val: 'MANUAL', label: 'Manual Amount' },
    { val: 'Emergency Fund', label: 'Auto-link: Emergency Fund' },
    { val: 'RETIREMENT', label: 'Auto-link: PF / EPF / PPF / NPS' },
    { val: 'FD', label: 'Auto-link: Fixed Deposits' },
    { val: 'MF', label: 'Auto-link: Mutual Funds' },
    { val: 'STOCKS', label: 'Auto-link: Stocks' },
    { val: 'Gold / SGB', label: 'Auto-link: Gold / SGB' }
  ];
  const g = existing || { name: '', category: 'Custom', targetAmount: 1000000, currentAmount: 100000, linkedType: 'MANUAL', monthlyContribution: 15000, targetYear: new Date().getFullYear() + 5, expectedReturn: 10 };
  openModal(existing ? 'Edit Goal' : 'Add Financial Goal', `
    <form id="goalForm" class="space-y-3 text-xs">
      <div><label class="block font-semibold text-slate-700 mb-1">Goal Name *</label><input name="name" required value="${escapeHtml(g.name)}" placeholder="e.g. Child Higher Education" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Category</label><select name="category" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white">${['Emergency', 'House', 'Retirement', 'Education', 'Vehicle', 'Travel', 'Custom'].map(c => `<option value="${c}" ${g.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Link Portfolio Source</label><select name="linkedType" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white">${linkOptions.map(o => `<option value="${o.val}" ${g.linkedType === o.val ? 'selected' : ''}>${o.label}</option>`).join('')}</select></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Target Amount (₹) *</label><input name="targetAmount" type="number" required min="1000" step="any" value="${g.targetAmount}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Current (if Manual) (₹)</label><input name="currentAmount" type="number" min="0" step="any" value="${g.currentAmount}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div><label class="block font-semibold text-slate-700 mb-1">Monthly (₹)</label><input name="monthlyContribution" type="number" min="0" step="any" value="${g.monthlyContribution}" class="w-full border border-slate-300 rounded-lg px-2 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Target Year</label><input name="targetYear" type="number" min="2026" max="2070" value="${g.targetYear}" class="w-full border border-slate-300 rounded-lg px-2 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Est. Return %</label><input name="expectedReturn" type="number" min="0" max="20" step="any" value="${g.expectedReturn}" class="w-full border border-slate-300 rounded-lg px-2 py-2 tabular-nums" /></div>
      </div>
      <div class="flex justify-end gap-2 pt-3">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-slate-900 font-semibold">${existing ? 'Save Goal' : 'Add Goal'}</button>
      </div>
    </form>
  `, () => {
    document.getElementById('goalForm').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const item = { id: existing ? existing.id : genId('g'), name: fd.get('name').trim(), category: fd.get('category'), linkedType: fd.get('linkedType'), targetAmount: Number(fd.get('targetAmount')), currentAmount: Number(fd.get('currentAmount')) || 0, monthlyContribution: Number(fd.get('monthlyContribution')) || 0, targetYear: Number(fd.get('targetYear')), expectedReturn: Number(fd.get('expectedReturn')) || 0 };
      if (existing) state.goals = state.goals.map(x => x.id === existing.id ? item : x);
      else { state.goals.push(item); state.isSample = false; }
      (existing ? crudUpdate('goals', item.id, item) : crudCreate('goals', item));
      closeModal(); renderAll(); toast(`${existing ? 'Updated' : 'Added'} goal: ${item.name}`);
    });
  });
}

function openTradeModal() {
  if (!state.stocks.length) { toast('Add a stock first before logging a trade.', 'error'); return openStockModal(); }
  openModal('Log Stock Buy / Sell Trade', `
    <form id="tradeForm" class="space-y-3 text-xs">
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Action</label><select name="action" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white font-semibold"><option value="BUY">BUY</option><option value="SELL">SELL</option></select></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Date</label><input name="date" type="date" min="1990-01-01" max="2100-12-31" value="${new Date().toISOString().slice(0, 10)}" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      </div>
      <div><label class="block font-semibold text-slate-700 mb-1">Stock</label><select name="stockId" id="tradeStockSelect" class="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white">${state.stocks.map(s => `<option value="${s.id}">${escapeHtml(s.symbol)} (Held: ${s.qty}, LTP: ₹${s.currentPrice})</option>`).join('')}</select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block font-semibold text-slate-700 mb-1">Quantity *</label><input name="qty" type="number" required min="1" step="any" value="5" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
        <div><label class="block font-semibold text-slate-700 mb-1">Price (₹) *</label><input name="price" id="tradePriceInput" type="number" required min="0.01" step="any" value="${state.stocks[0].currentPrice}" class="w-full border border-slate-300 rounded-lg px-3 py-2 tabular-nums" /></div>
      </div>
      <div><label class="block font-semibold text-slate-700 mb-1">Notes</label><input name="notes" placeholder="e.g. Monthly rebalancing" class="w-full border border-slate-300 rounded-lg px-3 py-2" /></div>
      <div class="flex justify-end gap-2 pt-3">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg text-white bg-emerald-600 font-semibold">Record Trade</button>
      </div>
    </form>
  `, () => {
    const sel = document.getElementById('tradeStockSelect');
    sel.addEventListener('change', () => { const st = state.stocks.find(x => x.id === sel.value); if (st) document.getElementById('tradePriceInput').value = st.currentPrice; });
    document.getElementById('tradeForm').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const action = fd.get('action'), qty = Number(fd.get('qty')), price = Number(fd.get('price'));
      const st = state.stocks.find(x => x.id === fd.get('stockId'));
      if (!st) return;
      if (action === 'SELL' && qty > st.qty) { toast(`Only ${st.qty} shares of ${st.symbol} held.`, 'error'); return; }
      if (action === 'BUY') { const cost = st.qty * st.avgPrice + qty * price; st.qty += qty; st.avgPrice = cost / st.qty; }
      else st.qty -= qty;
      st.currentPrice = price;
      const tDate = requireValidDateInput(fd.get('date'), 'Trade Date', true);
      if (!tDate) return;
      const jEntry = { id: genId('j'), date: tDate, action, asset: st.symbol, qty, price, total: qty * price, notes: fd.get('notes').trim() || 'Manual trade' };
      state.journal.unshift(jEntry);
      state.isSample = false;
      crudUpdate('stocks', st.id, st);
      crudCreate('journal', jEntry);
      if (jEntry.date && /^\d{4}/.test(jEntry.date)) syncYearToMysql(Number(jEntry.date.slice(0, 4)));
      syncCurrentNetWorth();
      closeModal(); renderAll(); toast(`${action} ${qty} ${st.symbol} @ ₹${price} logged`);
    });
  });
}

// =========================================================================
// UNIFIED CSV EXPORT & DISASTER-RECOVERY IMPORT
// =========================================================================
const CSV_BACKUP_HEADER = [
  'Section', 'ID',
  'Field1', 'Field2', 'Field3', 'Field4', 'Field5', 'Field6',
  'Field7', 'Field8', 'Field9', 'Field10', 'Field11', 'Field12', 'Field13'
];
const CSV_BACKUP_FORMAT_TAG = 'foliosync_backup_v1';
const CSV_KNOWN_SECTIONS = new Set([
  'META', 'CUSTOM_ASSET_TYPE', 'STOCK', 'MUTUAL_FUND', 'OTHER_ASSET',
  'GOAL', 'INCOME_STRATEGY', 'INSURANCE', 'LIABILITY', 'TAX_PROFILE',
  'YEARLY_DATA', 'MONTHLY_MANUAL', 'JOURNAL', 'NET_WORTH_HISTORY'
]);

function padCsvRow(arr, len = 15) {
  const out = arr.slice(0, len);
  while (out.length < len) out.push('');
  return out;
}

function downloadCsv(filename, rows) {
  const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

// RFC-4180 CSV parser: safely handles quoted commas, escaped quotes (""), CRLF/LF, and Excel BOM
function parseCsvRows(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { cell += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { cell += ch; }
    } else {
      if (ch === '"') { inQuotes = true; }
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\r' && next === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
      else if (ch === '\n' || ch === '\r') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else { cell += ch; }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter(r => r.some(c => String(c).trim() !== ''));
}

function exportPortfolioCsv() {
  const rows = [CSV_BACKUP_HEADER];
  const today = new Date().toISOString().slice(0, 10);

  rows.push(padCsvRow(['META', CSV_BACKUP_FORMAT_TAG, today, state.isSample ? '1' : '0', state.compactFormat ? '1' : '0', state.projYears ?? 5, state.autoExtractYearly !== false ? '1' : '0']));
  (state.customAssetTypes || []).forEach(t => rows.push(padCsvRow(['CUSTOM_ASSET_TYPE', '', t])));
  (state.stocks || []).forEach(s => rows.push(padCsvRow(['STOCK', s.id, s.symbol, s.name, s.sector, s.qty, s.avgPrice, s.currentPrice, s.targetWeight, s.nominee || ''])));
  (state.mutualFunds || []).forEach(m => rows.push(padCsvRow(['MUTUAL_FUND', m.id, m.name, m.amc, m.category, m.units, m.avgNav, m.currentNav, m.sip, m.investType || (m.sip > 0 && m.lumpsum > 0 ? 'Both' : (m.lumpsum > 0 ? 'Lump Sum' : 'SIP')), m.lumpsum || 0, m.startDate || '', m.autoEstimateSip ? '1' : '0', m.folioNo || '', m.nominee || ''])));
  (state.otherAssets || []).forEach(o => rows.push(padCsvRow(['OTHER_ASSET', o.id, o.name, o.institution, o.type, o.principal, o.currentValue, o.rate, o.startDate, o.maturityDate, o.tag, o.folioNo || '', o.nominee || ''])));
  (state.goals || []).forEach(g => rows.push(padCsvRow(['GOAL', g.id, g.name, g.category, g.targetAmount, g.currentAmount, g.linkedType, g.monthlyContribution, g.targetYear, g.expectedReturn])));
  (state.incomeStrategies || []).forEach(inc => rows.push(padCsvRow(['INCOME_STRATEGY', inc.id, inc.name, inc.effectiveFrom, inc.monthlyIncome, inc.expensePct, inc.savePct, inc.investPct, inc.notes])));
  (state.insurances || []).forEach(ins => rows.push(padCsvRow(['INSURANCE', ins.id, ins.name, ins.type, ins.policyNo, ins.holder, ins.member, ins.purchaseDate, ins.monthlyPremium, ins.nominee || ''])));
  (state.liabilities || []).forEach(l => rows.push(padCsvRow(['LIABILITY', l.id, l.name, l.lender, l.type, l.principal, l.outstanding, l.rate, l.emi, l.remainingMonths, l.taxTag])));

  const tp = state.taxProfile || {};
  rows.push(padCsvRow(['TAX_PROFILE', 'tax', tp.salary || 0, tp.fdInterest || 0, tp.savingsInterest || 0, tp.otherIncome || 0, tp.ageGroup || 'under60', tp.ded80C || 0, tp.dedNps || 0, tp.ded80D || 0, tp.ded80E || 0, tp.ded24b || 0, tp.dedHra || 0]));

  (state.yearlyData || []).forEach(y => rows.push(padCsvRow(['YEARLY_DATA', y.year, y.year, y.mf || 0, y.stocks || 0, y.sip || 0, y.fd || 0, y.emergency || 0, y.retirement || 0, y.other || 0])));
  Object.entries(state.monthlyManual || {}).forEach(([ym, m]) => rows.push(padCsvRow(['MONTHLY_MANUAL', ym, ym, m.mf || 0, m.stocks || 0, m.sip || 0, m.fd || 0, m.emergency || 0, m.retirement || 0, m.other || 0])));
  Object.entries(state.monthlyOverride || {}).forEach(([ym, m]) => rows.push(padCsvRow(['MONTHLY_OVERRIDE', ym, ym, m.mf || 0, m.stocks || 0, m.sip || 0, m.fd || 0, m.emergency || 0, m.retirement || 0, m.other || 0])));
  (state.journal || []).forEach(j => rows.push(padCsvRow(['JOURNAL', j.id, j.date, j.action, j.asset, j.qty, j.price, j.total, j.notes])));
  (state.netWorthHistory || []).forEach(n => rows.push(padCsvRow(['NET_WORTH_HISTORY', n.ym, n.ym, n.totalAssets, n.totalLiabilities, n.netWorth, n.updatedAt || ''])));

  downloadCsv(`foliosync_full_backup_${today}.csv`, rows);
  recordBackupTimestamp();
  toast('Full backup CSV exported (all sections)');
}

function parseFullBackupCsv(rows) {
  if (!rows || rows.length < 2) return null;
  const header0 = String(rows[0][0] || '').trim().toUpperCase();
  const hasKnownSection = rows.slice(1).some(r => CSV_KNOWN_SECTIONS.has(String(r[0] || '').trim().toUpperCase()));
  if (header0 !== 'SECTION' || !hasKnownSection) return null;

  const restored = getEmptyState();
  restored.incomeStrategies = [];
  restored.yearlyData = [];
  restored.monthlyManual = {};
  restored.isSample = false;

  const metaInfo = { exportedAt: '' };
  let hasTaxRow = false;

  const toNum = (v, fb = 0) => {
    const n = Number(String(v ?? '').replace(/,/g, '').trim());
    return Number.isFinite(n) ? n : fb;
  };
  const toStr = (v, fb = '') => String(v ?? fb).trim();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const sec = toStr(r[0]).toUpperCase();
    const id = toStr(r[1]);
    switch (sec) {
      case 'META':
        metaInfo.exportedAt = toStr(r[2]);
        restored.isSample = toStr(r[3]) === '1';
        restored.compactFormat = toStr(r[4]) === '1';
        restored.projYears = toNum(r[5], 5) || 5;
        restored.autoExtractYearly = toStr(r[6]) !== '0';
        break;
      case 'CUSTOM_ASSET_TYPE': {
        const cat = toStr(r[2]);
        if (cat && !restored.customAssetTypes.includes(cat)) restored.customAssetTypes.push(cat);
        break;
      }
      case 'STOCK':
        if (toStr(r[2])) {
          restored.stocks.push({
            id: id || genId('st'), symbol: toStr(r[2]).toUpperCase(), name: toStr(r[3]) || toStr(r[2]).toUpperCase(),
            sector: toStr(r[4]) || 'Other', qty: toNum(r[5]), avgPrice: toNum(r[6]), currentPrice: toNum(r[7]), targetWeight: toNum(r[8]), nominee: toStr(r[9])
          });
        }
        break;
      case 'MUTUAL_FUND':
        if (toStr(r[2])) {
          const sip = toNum(r[8]);
          const lumpsum = toNum(r[10]);
          const investType = toStr(r[9]) || (sip > 0 && lumpsum > 0 ? 'Both' : (lumpsum > 0 ? 'Lump Sum' : 'SIP'));
          restored.mutualFunds.push({
            id: id || genId('mf'), name: toStr(r[2]), amc: toStr(r[3]), category: toStr(r[4]) || 'Equity',
            units: toNum(r[5]), avgNav: toNum(r[6]), currentNav: toNum(r[7]), sip, investType, lumpsum,
            startDate: toStr(r[11]), autoEstimateSip: toStr(r[12]) === '1', folioNo: toStr(r[13]), nominee: toStr(r[14])
          });
        }
        break;
      case 'OTHER_ASSET':
        if (toStr(r[2])) {
          restored.otherAssets.push({
            id: id || genId('oa'), name: toStr(r[2]), institution: toStr(r[3]), type: toStr(r[4]) || 'Other',
            principal: toNum(r[5]), currentValue: toNum(r[6]), rate: toNum(r[7]),
            startDate: toStr(r[8]), maturityDate: toStr(r[9]), tag: toStr(r[10]), folioNo: toStr(r[11]), nominee: toStr(r[12])
          });
        }
        break;
      case 'GOAL':
        if (toStr(r[2])) {
          restored.goals.push({
            id: id || genId('g'), name: toStr(r[2]), category: toStr(r[3]) || 'General',
            targetAmount: toNum(r[4]), currentAmount: toNum(r[5]), linkedType: toStr(r[6]) || 'MANUAL',
            monthlyContribution: toNum(r[7]), targetYear: toNum(r[8], new Date().getFullYear() + 5), expectedReturn: toNum(r[9], 8)
          });
        }
        break;
      case 'INCOME_STRATEGY':
        if (toStr(r[2])) {
          restored.incomeStrategies.push({
            id: id || genId('inc'), name: toStr(r[2]), effectiveFrom: toStr(r[3]) || getCurrentYm(),
            monthlyIncome: toNum(r[4]), expensePct: toNum(r[5]), savePct: toNum(r[6]), investPct: toNum(r[7]), notes: toStr(r[8])
          });
        }
        break;
      case 'INSURANCE':
        if (toStr(r[2])) {
          restored.insurances.push({
            id: id || genId('ins'), name: toStr(r[2]), type: toStr(r[3]) || 'Health Insurance',
            policyNo: toStr(r[4]), holder: toStr(r[5]), member: toStr(r[6]), purchaseDate: toStr(r[7]), monthlyPremium: toNum(r[8]), nominee: toStr(r[9])
          });
        }
        break;
      case 'LIABILITY':
        if (toStr(r[2])) {
          restored.liabilities.push({
            id: id || genId('l'), name: toStr(r[2]), lender: toStr(r[3]), type: toStr(r[4]) || 'Personal Loan',
            principal: toNum(r[5]), outstanding: toNum(r[6]), rate: toNum(r[7]), emi: toNum(r[8]),
            remainingMonths: toNum(r[9]), taxTag: toStr(r[10]) || 'None'
          });
        }
        break;
      case 'TAX_PROFILE':
        hasTaxRow = true;
        restored.taxProfile = {
          salary: toNum(r[2]), fdInterest: toNum(r[3]), savingsInterest: toNum(r[4]), otherIncome: toNum(r[5]),
          ageGroup: toStr(r[6]) || 'under60', ded80C: toNum(r[7]), dedNps: toNum(r[8]),
          ded80D: toNum(r[9]), ded80E: toNum(r[10]), ded24b: toNum(r[11]), dedHra: toNum(r[12])
        };
        break;
      case 'YEARLY_DATA': {
        const yr = toNum(r[2] || id);
        if (yr > 1900) {
          restored.yearlyData.push({
            year: yr, mf: toNum(r[3]), stocks: toNum(r[4]), sip: toNum(r[5]),
            fd: toNum(r[6]), emergency: toNum(r[7]), retirement: toNum(r[8]), other: toNum(r[9])
          });
        }
        break;
      }
      case 'MONTHLY_MANUAL': {
        const ym = toStr(r[2] || id);
        if (/^\d{4}-\d{2}$/.test(ym)) {
          restored.monthlyManual[ym] = {
            mf: toNum(r[3]), stocks: toNum(r[4]), sip: toNum(r[5]),
            fd: toNum(r[6]), emergency: toNum(r[7]), retirement: toNum(r[8]), other: toNum(r[9])
          };
        }
        break;
      }
      case 'MONTHLY_OVERRIDE': {
        const ym = toStr(r[2] || id);
        if (/^\d{4}-\d{2}$/.test(ym)) {
          restored.monthlyOverride[ym] = {
            mf: toNum(r[3]), stocks: toNum(r[4]), sip: toNum(r[5]),
            fd: toNum(r[6]), emergency: toNum(r[7]), retirement: toNum(r[8]), other: toNum(r[9])
          };
        }
        break;
      }
      case 'NET_WORTH_HISTORY': {
        const ym = toStr(r[2] || id);
        if (/^\d{4}-\d{2}$/.test(ym)) {
          restored.netWorthHistory.push({
            ym, totalAssets: toNum(r[3]), totalLiabilities: toNum(r[4]), netWorth: toNum(r[5]), updatedAt: toStr(r[6])
          });
        }
        break;
      }
      case 'JOURNAL':
        if (toStr(r[2]) || toStr(r[4])) {
          restored.journal.push({
            id: id || genId('j'), date: toStr(r[2]), action: toStr(r[3]) || 'BUY',
            asset: toStr(r[4]), qty: toNum(r[5]), price: toNum(r[6]), total: toNum(r[7]), notes: toStr(r[8])
          });
        }
        break;
    }
  }

  if (!restored.yearlyData.length) {
    restored.yearlyData = [{ year: new Date().getFullYear(), mf: 0, stocks: 0, sip: 0, fd: 0, emergency: 0, retirement: 0, other: 0 }];
  }

  return {
    state: restored,
    exportedAt: metaInfo.exportedAt,
    counts: [
      ['Stocks', restored.stocks.length],
      ['Mutual Funds', restored.mutualFunds.length],
      ['Accounts & Assets', restored.otherAssets.length],
      ['Goals', restored.goals.length],
      ['Income Strategies', restored.incomeStrategies.length],
      ['Insurance Policies', restored.insurances.length],
      ['Liabilities & Loans', restored.liabilities.length],
      ['Tax Profile', hasTaxRow ? 1 : 0],
      ['Yearly Rows', restored.yearlyData.length],
      ['Monthly Manual Rows', Object.keys(restored.monthlyManual).length],
      ['Journal Entries', restored.journal.length],
      ['Custom Asset Types', restored.customAssetTypes.length]
    ]
  };
}

function openImportPreviewModal(filename, parsed) {
  const totalItems = parsed.counts.reduce((acc, [, n]) => acc + n, 0);
  const gridHtml = parsed.counts.map(([label, n]) => `
    <div class="flex items-center justify-between px-3 py-2 rounded-lg ${n > 0 ? 'bg-emerald-50 border border-emerald-100' : 'bg-slate-50 border border-slate-100'}">
      <span class="text-xs font-medium text-slate-700">${escapeHtml(label)}</span>
      <span class="text-xs font-bold tabular-nums ${n > 0 ? 'text-emerald-700' : 'text-slate-400'}">${n}</span>
    </div>
  `).join('');

  openModal('Restore Full Backup CSV', `
    <div class="space-y-4 text-xs">
      <div class="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
        <div>
          <div class="font-semibold text-slate-900">${escapeHtml(filename)}</div>
          <div class="text-slate-500 mt-0.5">${parsed.exportedAt ? `Backup date: ${escapeHtml(parsed.exportedAt)}` : 'FolioSync unified CSV format'} · ${totalItems} total records</div>
        </div>
        <span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold">Verified</span>
      </div>
      <div class="grid grid-cols-2 gap-2">${gridHtml}</div>
      <div class="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
        Restoring replaces your current browser data across all sections with the uploaded backup. Export your current CSV first if you want a safety copy.
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
        <button type="button" id="confirmRestoreBackupBtn" class="px-4 py-2 rounded-lg text-white bg-emerald-600 hover:bg-emerald-700 font-semibold">Replace All Data &amp; Restore</button>
      </div>
    </div>
  `, () => {
    document.getElementById('confirmRestoreBackupBtn').addEventListener('click', () => {
      createSafetySnapshot('Before CSV Restore', state);
      state = parsed.state;
      if (Array.isArray(state.yearlyData)) {
        state.yearlyData.sort((a, b) => Number(a.year) - Number(b.year));
      }
      saveState();
      closeModal();
      renderAll();
      toast(`Restored ${totalItems} records (previous state snapshotted)`);
    });
  });
}

function triggerFullBackupImport() {
  const input = document.getElementById('globalRestoreCsvInput');
  if (input) { input.value = ''; input.click(); }
}

function handleFullBackupImport(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const rows = parseCsvRows(ev.target.result);
    if (rows.length < 2) { toast('CSV file appears empty.', 'error'); return; }
    const parsed = parseFullBackupCsv(rows);
    if (parsed) {
      openImportPreviewModal(file.name, parsed);
      return;
    }
    // Friendly fallback if user selected a legacy Stocks-Only CSV
    const h0 = String(rows[0][0] || '').trim().toUpperCase();
    if (h0 === 'SYMBOL') {
      importStocksRows(rows);
      return;
    }
    toast('Unrecognized CSV format. Upload a FolioSync exported backup CSV or Stock Template CSV.', 'error');
  };
  reader.readAsText(file);
}

function exportJournalCsv() {
  const rows = [['Date', 'Action', 'Asset', 'Qty', 'Price', 'Total', 'Notes']];
  state.journal.forEach(j => rows.push([j.date, j.action, j.asset, j.qty, j.price, j.total, j.notes]));
  downloadCsv('foliosync_journal.csv', rows);
  toast('Trade journal exported to CSV');
}

function exportYearlyCsv() {
  const data = buildYearMonthBreakdown();
  const rows = [['Period', ...YEARLY_KEYS.map(k => k.label), 'Total']];
  data.forEach(y => {
    rows.push([`${y.year} (TOTAL)`, ...YEARLY_KEYS.map(k => y.combined[k.key] || 0), yearlyRowTotal(y.combined)]);
    y.months.forEach(m => {
      const mt = yearlyRowTotal(m.total);
      if (mt > 0) rows.push([`${m.ym}`, ...YEARLY_KEYS.map(k => m.total[k.key] || 0), mt]);
    });
  });
  downloadCsv('foliosync_year_month_split.csv', rows);
  toast('Year-wise & month-wise split exported');
}

function importStocksRows(rows) {
  let added = 0;
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i].map(c => String(c ?? '').trim());
    if (cols.length >= 6 && cols[0]) {
      const sym = cols[0].toUpperCase();
      const item = { id: genId('st'), symbol: sym, name: cols[1] || sym, sector: cols[2] || 'Other', qty: Number(cols[3]) || 1, avgPrice: Number(cols[4]) || 1, currentPrice: Number(cols[5]) || Number(cols[4]) || 1, targetWeight: Number(cols[6]) || 5 };
      const existing = state.stocks.find(s => s.symbol === sym);
      if (existing) Object.assign(existing, item, { id: existing.id });
      else state.stocks.push(item);
      added++;
    }
  }
  if (added > 0) { state.isSample = false; saveState(); renderAll(); toast(`Imported ${added} stock${added === 1 ? '' : 's'}`); }
  else toast('No valid stock rows found.', 'error');
}

// =========================================================================
// MODULAR BROKER IMPORTERS (Groww Stocks CSV ready; extensible for Zerodha/CAS)
// =========================================================================
function findColIdx(headerCells, patterns) {
  const norm = headerCells.map(h => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, ''));
  for (const pat of patterns) {
    const idx = norm.findIndex(h => h.includes(pat));
    if (idx >= 0) return idx;
  }
  return -1;
}

function parseGrowwStocksCsv(rows) {
  let hdrIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const line = rows[i].map(c => String(c || '').toLowerCase()).join('|');
    if ((line.includes('stock name') || line.includes('symbol') || line.includes('company')) && (line.includes('qty') || line.includes('quantity') || line.includes('shares'))) {
      hdrIdx = i;
      break;
    }
  }
  if (hdrIdx < 0) return { error: 'Could not detect Groww Stocks header row (expected Stock Name/Symbol & Quantity columns).' };

  const hdr = rows[hdrIdx];
  const symIdx = findColIdx(hdr, ['symbol', 'tradingsymbol', 'ticker', 'stockname', 'companyname']);
  const nameIdx = findColIdx(hdr, ['stockname', 'companyname', 'name', 'symbol']);
  const qtyIdx = findColIdx(hdr, ['quantity', 'qty', 'netqty', 'shares']);
  const avgIdx = findColIdx(hdr, ['averagebuyprice', 'avgbuyprice', 'buyprice', 'avgprice', 'averageprice']);
  const ltpIdx = findColIdx(hdr, ['closingprice', 'currentprice', 'ltp', 'marketprice']);
  const invValIdx = findColIdx(hdr, ['buyvalue', 'investedvalue', 'invested']);
  const curValIdx = findColIdx(hdr, ['closingvalue', 'currentvalue']);

  const cleanNum = v => {
    const n = Number(String(v ?? '').replace(/[₹,\s]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };

  const parsed = [];
  for (let i = hdrIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const rawSym = symIdx >= 0 ? String(r[symIdx] || '').trim() : '';
    const rawName = nameIdx >= 0 ? String(r[nameIdx] || '').trim() : rawSym;
    if (!rawSym && !rawName) continue;
    if (/^(total|summary|disclaimer)/i.test(rawName)) continue;

    const qty = qtyIdx >= 0 ? cleanNum(r[qtyIdx]) : 0;
    if (qty <= 0) continue;

    let avgPrice = avgIdx >= 0 ? cleanNum(r[avgIdx]) : 0;
    if (avgPrice <= 0 && invValIdx >= 0) avgPrice = cleanNum(r[invValIdx]) / qty;

    let currentPrice = ltpIdx >= 0 ? cleanNum(r[ltpIdx]) : 0;
    if (currentPrice <= 0 && curValIdx >= 0) currentPrice = cleanNum(r[curValIdx]) / qty;
    if (currentPrice <= 0) currentPrice = avgPrice;

    const symbol = (rawSym.length <= 20 && !rawSym.includes(' ') ? rawSym : rawName.split(/\s+/)[0]).toUpperCase().replace(/[^A-Z0-9&-]/g, '');
    if (!symbol) continue;

    const exists = state.stocks.find(s => s.symbol === symbol || (s.name && s.name.toLowerCase() === rawName.toLowerCase()));
    parsed.push({
      symbol: exists ? exists.symbol : symbol,
      name: rawName || symbol,
      sector: exists ? exists.sector : 'Other',
      qty,
      avgPrice: Number(avgPrice.toFixed(2)),
      currentPrice: Number(currentPrice.toFixed(2)),
      targetWeight: exists ? exists.targetWeight : 5,
      nominee: exists ? (exists.nominee || '') : '',
      isUpdate: Boolean(exists)
    });
  }
  return { items: parsed };
}

const BROKER_IMPORTERS = {
  groww: { label: 'Groww (Stocks)', parser: parseGrowwStocksCsv }
};

function handleGrowwStocksImport(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const rows = parseCsvRows(ev.target.result);
    if (rows.length < 2) { toast('Groww CSV appears empty.', 'error'); return; }
    const res = BROKER_IMPORTERS.groww.parser(rows);
    if (res.error) { toast(res.error, 'error'); return; }
    if (!res.items.length) { toast('No valid stock holdings found in this Groww CSV.', 'error'); return; }

    const newCount = res.items.filter(x => !x.isUpdate).length;
    const updCount = res.items.filter(x => x.isUpdate).length;
    const previewRows = res.items.slice(0, 12).map(x => `
      <tr class="border-b border-slate-100">
        <td class="py-1.5 pr-2 font-semibold text-slate-900">${escapeHtml(x.symbol)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums">${x.qty}</td>
        <td class="py-1.5 px-2 text-right tabular-nums">₹${x.avgPrice.toFixed(1)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums">₹${x.currentPrice.toFixed(1)}</td>
        <td class="py-1.5 pl-2 text-right"><span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${x.isUpdate ? 'bg-indigo-50 text-indigo-700' : 'bg-emerald-50 text-emerald-700'}">${x.isUpdate ? 'Update' : 'New'}</span></td>
      </tr>
    `).join('');

    openModal('Import Groww Stocks CSV', `
      <div class="space-y-3 text-xs">
        <div class="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
          Detected <strong>${res.items.length} stocks</strong> (${newCount} new · ${updCount} updates) from <strong>${escapeHtml(file.name)}</strong>. A safety snapshot is saved automatically before importing.
        </div>
        <div class="max-h-56 overflow-y-auto border border-slate-200 rounded-lg px-2.5 py-1">
          <table class="w-full text-left text-[11px]">
            <thead><tr class="text-slate-500 border-b border-slate-200"><th class="py-1.5 pr-2">Symbol</th><th class="py-1.5 px-2 text-right">Qty</th><th class="py-1.5 px-2 text-right">Avg</th><th class="py-1.5 px-2 text-right">LTP</th><th class="py-1.5 pl-2 text-right">Action</th></tr></thead>
            <tbody>${previewRows}</tbody>
          </table>
          ${res.items.length > 12 ? `<div class="text-[10px] text-slate-400 py-1.5 text-center">…and ${res.items.length - 12} more stocks</div>` : ''}
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 font-semibold">Cancel</button>
          <button type="button" id="confirmGrowwImportBtn" class="px-4 py-2 rounded-lg text-white bg-emerald-600 hover:bg-emerald-700 font-semibold">Import ${res.items.length} Stocks</button>
        </div>
      </div>
    `, () => {
      document.getElementById('confirmGrowwImportBtn').addEventListener('click', () => {
        createSafetySnapshot('Before Groww Import', state);
        res.items.forEach(item => {
          const existing = state.stocks.find(s => s.symbol === item.symbol);
          const { isUpdate, ...cleanItem } = item;
          if (existing) Object.assign(existing, cleanItem, { id: existing.id });
          else state.stocks.push({ id: genId('st'), ...cleanItem });
        });
        state.isSample = false;
        saveState();
        closeModal();
        renderAll();
        toast(`Imported ${res.items.length} stocks from Groww`);
      });
    });
  };
  reader.readAsText(file);
}

function handleCsvImport(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const rows = parseCsvRows(ev.target.result);
    if (rows.length < 2) { toast('CSV file appears empty.', 'error'); return; }
    const parsed = parseFullBackupCsv(rows);
    if (parsed) { openImportPreviewModal(file.name, parsed); return; }
    importStocksRows(rows);
  };
  reader.readAsText(file);
}

// =========================================================================
// EVENT LISTENERS
// =========================================================================
document.addEventListener('click', e => {
  const tabBtn = e.target.closest('[data-tab]'); if (tabBtn) { switchTab(tabBtn.dataset.tab); return; }
  const gotoBtn = e.target.closest('[data-goto-tab]'); if (gotoBtn) { switchTab(gotoBtn.dataset.gotoTab); return; }
  const modalOpen = e.target.closest('[data-open-modal]');
  if (modalOpen) {
    const m = modalOpen.dataset.openModal;
    if (m === 'stock') openStockModal(); else if (m === 'mf') openMfModal(); else if (m === 'asset') openAssetModal();
    return;
  }

  const rPx = e.target.closest('.js-refresh-live-prices'); if (rPx) { refreshLivePrices(); return; }
  const editSt = e.target.closest('[data-edit-stock]'); if (editSt) { const s = state.stocks.find(x => x.id === editSt.dataset.editStock); if (s) openStockModal(s); return; }
  const delSt = e.target.closest('[data-delete-stock]'); if (delSt) { const id = delSt.dataset.deleteStock; state.stocks = state.stocks.filter(x => x.id !== id); state.isSample = false; crudDelete('stocks', id); syncCurrentNetWorth(); renderAll(); toast('Stock removed'); return; }

  const editMf = e.target.closest('[data-edit-mf]'); if (editMf) { const m = state.mutualFunds.find(x => x.id === editMf.dataset.editMf); if (m) openMfModal(m); return; }
  const delMf = e.target.closest('[data-delete-mf]'); if (delMf) { const id = delMf.dataset.deleteMf; state.mutualFunds = state.mutualFunds.filter(x => x.id !== id); state.isSample = false; crudDelete('mutual-funds', id); syncCurrentNetWorth(); renderAll(); toast('Mutual fund removed'); return; }

  const editOa = e.target.closest('[data-edit-asset]'); if (editOa) { const a = state.otherAssets.find(x => x.id === editOa.dataset.editAsset); if (a) openAssetModal(a); return; }
  const delOa = e.target.closest('[data-delete-asset]'); if (delOa) { const id = delOa.dataset.deleteAsset; const removed = state.otherAssets.find(x => x.id === id); state.otherAssets = state.otherAssets.filter(x => x.id !== id); state.isSample = false; crudDelete('other-assets', id); syncCurrentNetWorth(); if (removed) syncYearToMysql(removed.startDate && /^\d{4}/.test(removed.startDate) ? Number(removed.startDate.slice(0, 4)) : new Date().getFullYear()); renderAll(); toast('Account removed'); return; }

  const editGoal = e.target.closest('[data-edit-goal]'); if (editGoal) { const g = state.goals.find(x => x.id === editGoal.dataset.editGoal); if (g) openGoalModal(g); return; }
  const delGoal = e.target.closest('[data-delete-goal]'); if (delGoal) { const id = delGoal.dataset.deleteGoal; state.goals = state.goals.filter(x => x.id !== id); state.isSample = false; crudDelete('goals', id); renderAll(); toast('Goal removed'); return; }

  const delYr = e.target.closest('[data-delete-year]');
  if (delYr) {
    e.stopPropagation();
    const yrRaw = delYr.dataset.deleteYear;
    const yrNum = Number(yrRaw);
    const isValid = Number.isInteger(yrNum) && yrNum >= 1990 && yrNum <= 2100;
    state.yearlyData = (state.yearlyData || []).filter(r => String(r.year) !== yrRaw && (isValid ? Number(r.year) !== yrNum : Number.isInteger(Number(r.year))));
    if (state.monthlyManual) {
      Object.keys(state.monthlyManual).forEach(ym => {
        const matches = isValid ? ym.startsWith(`${yrNum}-`) : !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym);
        if (matches) {
          delete state.monthlyManual[ym];
          if (isValid && /^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) crudDelete('monthly-manual', ym);
        }
      });
    }
    // Clear monthly overrides for this year (in memory & localStorage) so re-adding doesn't accumulate stale totals
    if (state.monthlyOverride) {
      let ovChanged = false;
      Object.keys(state.monthlyOverride).forEach(ym => {
        const matches = isValid ? ym.startsWith(`${yrNum}-`) : !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym);
        if (matches) {
          delete state.monthlyOverride[ym];
          ovChanged = true;
        }
      });
      if (ovChanged && typeof saveLocalMonthlyOverrides === 'function') {
        saveLocalMonthlyOverrides(state.monthlyOverride);
      }
    }
    // Clear journal entries for this year so deleting & re-adding a contribution never double-counts
    if (isValid && Array.isArray(state.journal)) {
      const yrPrefix = `${yrNum}-`;
      const toDelete = state.journal.filter(j => j && typeof j.date === 'string' && j.date.startsWith(yrPrefix));
      if (toDelete.length) {
        state.journal = state.journal.filter(j => !(j && typeof j.date === 'string' && j.date.startsWith(yrPrefix)));
        toDelete.forEach(j => { if (j.id) crudDelete('journal', j.id); });
      }
    }
    state.isSample = false;
    if (isValid) {
      hideYearRow(yrNum);
      crudDelete('yearly-data', yrNum);
      expandedYears.delete(yrNum);
    }
    renderAll();
    toast(isValid ? `Deleted year ${yrNum} (re-add anytime with + Add Year)` : 'Removed invalid year row');
    return;
  }
  const togYr = e.target.closest('[data-toggle-year]'); if (togYr) { const y = Number(togYr.dataset.toggleYear); if (expandedYears.has(y)) expandedYears.delete(y); else expandedYears.add(y); renderYearly(); return; }
  const editYm = e.target.closest('[data-edit-ym]'); if (editYm) { openMonthlyManualModal(editYm.dataset.editYm); return; }
  const ymBtn = e.target.closest('#yearlyChartModeBtns button'); if (ymBtn) { yearlyChartMode = ymBtn.dataset.ymode; renderYearly(); return; }

  const editStrat = e.target.closest('[data-edit-strategy]'); if (editStrat) { const st = state.incomeStrategies.find(x => x.id === editStrat.dataset.editStrategy); if (st) openStrategyModal(st); return; }
  const delStrat = e.target.closest('[data-delete-strategy]');
  if (delStrat) {
    const id = delStrat.dataset.deleteStrategy;
    state.incomeStrategies = (state.incomeStrategies || []).filter(x => x.id !== id);
    state.isSample = false;
    try { localStorage.removeItem('foliosync_strategies_cache_v1'); } catch (err) {}
    crudDelete('income-strategies', id);
    renderAll();
    toast('Strategy removed');
    return;
  }
  const rSnap = e.target.closest('[data-restore-snap]'); if (rSnap) { restoreSnapshotById(rSnap.dataset.restoreSnap); return; }
  const presetBtn = e.target.closest('[data-preset]');
  if (presetBtn) {
    const [ep, sp, ip, label] = presetBtn.dataset.preset.split(',');
    const simMonth = document.getElementById('incomeSimMonth').value || getCurrentYm();
    const actSt = getActiveStrategy(simMonth);
    const curInc = actSt ? actSt.monthlyIncome : 140000;
    openStrategyModal({ name: label, effectiveFrom: simMonth, monthlyIncome: curInc, expensePct: Number(ep), savePct: Number(sp), investPct: Number(ip), notes: 'Created from preset' });
    return;
  }

  const projBtn = e.target.closest('#projHorizonBtns button'); if (projBtn) { state.projYears = Number(projBtn.dataset.years); crudPatchSettings({ projYears: state.projYears }); renderOverview(); return; }
  const typeBtn = e.target.closest('#assetTypePills button'); if (typeBtn) { currentAssetFilter = typeBtn.dataset.type; renderOtherAssets(); return; }
  const liabTypeBtn = e.target.closest('#liabTypePills button'); if (liabTypeBtn) { currentLiabFilter = liabTypeBtn.dataset.liabType; renderLiabilities(); return; }
  const editLiab = e.target.closest('[data-edit-liab]'); if (editLiab) { const l = state.liabilities.find(x => x.id === editLiab.dataset.editLiab); if (l) openLiabModal(l); return; }
  const delLiab = e.target.closest('[data-delete-liab]'); if (delLiab) { const id = delLiab.dataset.deleteLiab; state.liabilities = state.liabilities.filter(x => x.id !== id); state.isSample = false; crudDelete('liabilities', id); syncCurrentNetWorth(); renderAll(); toast('Loan removed'); return; }
  const editIns = e.target.closest('[data-edit-ins]'); if (editIns) { const p = (state.insurances || []).find(x => x.id === editIns.dataset.editIns); if (p) openInsModal(p); return; }
  const delIns = e.target.closest('[data-delete-ins]'); if (delIns) { const id = delIns.dataset.deleteIns; state.insurances = (state.insurances || []).filter(x => x.id !== id); state.isSample = false; crudDelete('insurances', id); renderInsurance(); toast('Policy removed'); return; }
});

document.addEventListener('input', e => {
  if (e.target.matches('[data-target-stock]')) {
    const st = state.stocks.find(x => x.id === e.target.dataset.targetStock);
    if (st) { st.targetWeight = Math.max(0, Number(e.target.value) || 0); crudUpdateDebounced(`stock_${st.id}`, () => crudUpdate('stocks', st.id, st)); }
  }
  if (e.target.matches('[data-year][data-ykey]')) {
    const yr = Number(e.target.dataset.year);
    const row = state.yearlyData.find(r => r.year === yr);
    if (row) { row[e.target.dataset.ykey] = Math.max(0, Number(e.target.value) || 0); state.isSample = false; crudUpdateDebounced(`year_${yr}`, () => crudUpsertKey('yearly-data', yr, row)); }
  }
  if (e.target.id === 'stockSearch') renderStocks();
  if (e.target.id === 'incomeSimMonth') { e.target.dataset.fsUserPicked = '1'; renderIncome(); }
  if (['alignNewCash', 'alignTolerance'].includes(e.target.id)) renderAlignment();
  if (['sipCalcMonthly', 'sipCalcRate', 'sipCalcYears', 'sipCalcStepUp'].includes(e.target.id)) updateSipCalc();
  const taxMap = { taxSalary: 'salary', taxFdInterest: 'fdInterest', taxSavingsInterest: 'savingsInterest', taxOtherIncome: 'otherIncome', taxDed80C: 'ded80C', taxDedNps: 'dedNps', taxDed80D: 'ded80D', taxDed80E: 'ded80E', taxDed24b: 'ded24b', taxDedHra: 'dedHra' };
  if (taxMap[e.target.id]) { state.taxProfile[taxMap[e.target.id]] = Math.max(0, Number(e.target.value) || 0); crudUpdateDebounced('tax_profile', () => crudUpsertTaxProfile()); renderTax(); }
});

document.addEventListener('change', e => {
  if (e.target.matches('[data-target-stock]')) renderAlignment();
  if (e.target.matches('[data-year][data-ykey]')) renderYearly();
  if (['stockSectorFilter', 'stockSignalFilter'].includes(e.target.id)) renderStocks();
  if (e.target.id === 'mfCategoryFilter') renderMutualFunds();
  if (e.target.id === 'yearlyMixSelect') updateYearlyMixDonut();
  if (e.target.id === 'yearlyFocusYearSelect') renderYearly();
  if (e.target.id === 'autoExtractToggle') { state.autoExtractYearly = e.target.checked; crudPatchSettings({ autoExtractYearly: state.autoExtractYearly }); renderYearly(); toast(e.target.checked ? 'Auto-extract enabled' : 'Showing manual baseline only'); }
  if (e.target.id === 'incomeSimMonth') { e.target.dataset.fsUserPicked = '1'; renderIncome(); }
  if (e.target.id === 'taxAgeGroup') { state.taxProfile.ageGroup = e.target.value; crudUpsertTaxProfile(); renderTax(); }
  if (e.target.id === 'importCsvInput') { handleCsvImport(e.target.files[0]); e.target.value = ''; }
  if (e.target.id === 'globalRestoreCsvInput') { handleFullBackupImport(e.target.files[0]); e.target.value = ''; }
  if (e.target.id === 'globalRestoreJsonInput') { handleJsonDbImport(e.target.files[0]); e.target.value = ''; }
  if (e.target.id === 'growwStockCsvInput') { handleGrowwStocksImport(e.target.files[0]); e.target.value = ''; }
});

document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
document.getElementById('modalOverlay').addEventListener('click', e => { if (e.target.id === 'modalOverlay') closeModal(); });
document.getElementById('sidebarAddBtn').addEventListener('click', openQuickAddChooser);
document.getElementById('mobileAddBtn').addEventListener('click', openQuickAddChooser);
document.getElementById('addCustomTypeBtn').addEventListener('click', openCustomTypeModal);
document.getElementById('addGoalBtn').addEventListener('click', () => openGoalModal());
document.getElementById('addStrategyBtn').addEventListener('click', () => openStrategyModal());
document.getElementById('addInsBtn').addEventListener('click', () => openInsModal());
document.getElementById('addLiabBtn').addEventListener('click', () => openLiabModal());
document.getElementById('taxAutoSyncBtn').addEventListener('click', syncTaxFromPortfolio);
const logContribBtn = document.getElementById('logContributionBtn');
if (logContribBtn) logContribBtn.addEventListener('click', openContributionModal);
document.getElementById('addMonthlyManualBtn').addEventListener('click', () => openMonthlyManualModal(new Date().toISOString().slice(0, 7)));
document.getElementById('addYearRowBtn').addEventListener('click', () => {
  const validYears = (state.yearlyData || []).map(r => Number(r.year)).filter(y => Number.isInteger(y) && y >= 1990 && y <= 2100);
  const nextYear = validYears.length ? Math.max(...validYears) + 1 : new Date().getFullYear();
  const newRow = { year: nextYear, mf: 0, stocks: 0, sip: 0, fd: 0, emergency: 0, retirement: 0, other: 0 };
  unhideYearRow(newRow.year);
  state.yearlyData.push(newRow);
  state.isSample = false;
  crudUpsertKey('yearly-data', nextYear, newRow);
  renderYearly();
  toast(`Added year ${nextYear}`);
});
document.getElementById('topLogTradeBtn').addEventListener('click', openTradeModal);
document.getElementById('journalLogBtn').addEventListener('click', openTradeModal);
document.getElementById('importGrowwStocksBtn').addEventListener('click', () => { const el = document.getElementById('growwStockCsvInput'); if (el) { el.value = ''; el.click(); } });
document.getElementById('topImportCsvBtn').addEventListener('click', triggerFullBackupImport);
document.getElementById('importFullBackupCsvBtn').addEventListener('click', triggerFullBackupImport);
document.getElementById('topExportCsvBtn').addEventListener('click', exportPortfolioCsv);
document.getElementById('exportPortfolioCsvBtn').addEventListener('click', exportPortfolioCsv);
document.getElementById('exportJsonDbBtn').addEventListener('click', exportJsonDatabase);
document.getElementById('importJsonDbBtn').addEventListener('click', () => {
  const input = document.getElementById('globalRestoreJsonInput');
  if (input) { input.value = ''; input.click(); }
});
document.getElementById('downloadSchemaBtn').addEventListener('click', downloadDatabaseSchema);
document.getElementById('saveSnapshotBtn').addEventListener('click', () => {
  createSafetySnapshot('Manual Snapshot', state);
  toast('Saved recovery snapshot');
});
document.getElementById('exportJournalCsvBtn').addEventListener('click', exportJournalCsv);
document.getElementById('exportYearlyCsvBtn').addEventListener('click', exportYearlyCsv);
document.getElementById('downloadTemplateCsvBtn').addEventListener('click', () => {
  downloadCsv('stock_import_template.csv', [['Symbol', 'Name', 'Sector', 'Qty', 'AvgPrice', 'CurrentPrice', 'TargetWeight'], ['WIPRO', 'Wipro Ltd.', 'IT', 50, 290, 310, 8], ['LT', 'Larsen & Toubro', 'Infra', 10, 3200, 3650, 12]]);
  toast('Template CSV downloaded');
});

function toggleCompact() { state.compactFormat = !state.compactFormat; crudPatchSettings({ compactFormat: state.compactFormat }); renderAll(); }
document.getElementById('toggleFormatBtn').addEventListener('click', toggleCompact);
document.getElementById('mobileToggleFormatBtn').addEventListener('click', toggleCompact);

function loadSampleConfirm() {
  toast('Sample data is disabled in production. Add your own holdings to begin.', 'info');
}
function clearAllConfirm() {
  const c = countStateRecords(state);
  const total = totalStateRecords(state);
  openModal('Confirm Start Fresh (Protected)', `
    <div class="space-y-4 text-xs">
      <p class="text-sm text-slate-600">This will clear <strong>${total} records</strong> (${c.stocks} stocks, ${c.mutualFunds} MFs, ${c.otherAssets} accounts, ${c.journal} journal entries) from the active workspace.</p>
      <div class="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
        <strong>Safety net active:</strong> A JSON recovery snapshot is saved automatically before clearing, so you can undo this anytime from <strong>Journal &amp; CSV → Recovery Snapshots</strong>.
      </div>
      <button type="button" id="modalPreClearBackupBtn" class="w-full flex items-center justify-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold py-2 rounded-lg transition-colors">
        <i data-lucide="download" class="w-3.5 h-3.5"></i> Download JSON Backup First
      </button>
      <div>
        <label class="block font-semibold text-slate-700 mb-1">Type <span class="font-mono text-rose-600">RESET</span> to confirm:</label>
        <input id="resetConfirmInput" type="text" autocomplete="off" placeholder="Type RESET" class="w-full border border-slate-300 rounded-lg px-3 py-2 font-mono uppercase focus:outline-none focus:border-rose-500" />
      </div>
      <div class="flex justify-end gap-2 pt-1">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg font-semibold text-slate-600 bg-slate-100">Cancel</button>
        <button type="button" id="confirmClearBtn" disabled class="px-4 py-2 rounded-lg font-semibold text-white bg-rose-600 disabled:opacity-40 disabled:cursor-not-allowed">Clear All &amp; Start Fresh</button>
      </div>
    </div>
  `, () => {
    const inp = document.getElementById('resetConfirmInput');
    const btn = document.getElementById('confirmClearBtn');
    const bkp = document.getElementById('modalPreClearBackupBtn');
    if (bkp) bkp.addEventListener('click', exportJsonDatabase);
    if (inp && btn) {
      inp.addEventListener('input', () => {
        btn.disabled = inp.value.trim().toUpperCase() !== 'RESET';
      });
    }
    if (btn) btn.addEventListener('click', () => {
      createSafetySnapshot('Before Clear All', state);
      state = getEmptyState(); saveState(); closeModal(); renderAll();
      toast('Workspace cleared. Undo anytime via Recovery Snapshots.');
    });
  });
}

['sidebarLoadSample', 'emptyLoadSampleBtn', 'journalLoadSampleBtn'].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener('click', loadSampleConfirm); });
['sidebarClearAll', 'journalClearAllBtn'].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener('click', clearAllConfirm); });

document.getElementById('alignNormalizeBtn').addEventListener('click', () => {
  const sum = state.stocks.reduce((a, s) => a + (Number(s.targetWeight) || 0), 0);
  if (sum <= 0) return;
  state.stocks.forEach(s => s.targetWeight = Number((((Number(s.targetWeight) || 0) / sum) * 100).toFixed(1)));
  saveState(); renderAlignment(); toast('Target weights normalized to 100%');
});
document.getElementById('alignEqualBtn').addEventListener('click', () => {
  if (!state.stocks.length) return;
  const eq = Number((100 / state.stocks.length).toFixed(1));
  state.stocks.forEach(s => s.targetWeight = eq);
  saveState(); renderAlignment(); toast('Set equal target weights');
});
document.getElementById('alignExecuteBtn').addEventListener('click', () => {
  const newCash = Number(document.getElementById('alignNewCash').value) || 0;
  const tol = Number(document.getElementById('alignTolerance').value) || 2;
  const actionable = calcAlignment(newCash, tol).rows.filter(r => r.signal !== 'HOLD' && r.sharesToTrade !== 0);
  if (!actionable.length) { toast('No trades needed — portfolio is aligned.', 'info'); return; }
  const today = new Date().toISOString().slice(0, 10);
  actionable.forEach(r => {
    const st = state.stocks.find(s => s.id === r.id); if (!st) return;
    const absQty = Math.abs(r.sharesToTrade);
    if (r.signal === 'BUY') { const cost = st.qty * st.avgPrice + absQty * st.currentPrice; st.qty += absQty; st.avgPrice = cost / st.qty; }
    else st.qty = Math.max(0, st.qty - absQty);
    state.journal.unshift({ id: genId('j'), date: today, action: r.signal, asset: st.symbol, qty: absQty, price: st.currentPrice, total: absQty * st.currentPrice, notes: 'Auto-aligned via Rebalancer' });
  });
  document.getElementById('alignNewCash').value = 0;
  state.isSample = false; saveState(); renderAll(); toast(`Applied ${actionable.length} aligned trades!`);
});


// =========================================================================
// ENCRYPTED ADMIN VAULT (AES-256-GCM + PBKDF2 + First-Time Setup + Auto-Lock)
// =========================================================================

// =========================================================================
// MOBILE DRAWER & SIGN-OUT CONTROLS
// =========================================================================
let lockDashboard = function() {};
const mDrawer = document.getElementById('mobileDrawerOverlay');
document.getElementById('mobileDrawerOpenBtn').addEventListener('click', () => mDrawer.classList.remove('hidden'));
document.getElementById('mobileDrawerCloseBtn').addEventListener('click', () => mDrawer.classList.add('hidden'));
mDrawer.addEventListener('click', e => { if (e.target === mDrawer) mDrawer.classList.add('hidden'); });
document.getElementById('drawerImportBtn').addEventListener('click', () => { mDrawer.classList.add('hidden'); triggerFullBackupImport(); });
document.getElementById('drawerExportBtn').addEventListener('click', () => { mDrawer.classList.add('hidden'); exportPortfolioCsv(); });
document.getElementById('drawerLogoutBtn').addEventListener('click', () => { mDrawer.classList.add('hidden'); lockDashboard(); });
document.getElementById('sidebarLogoutBtn').addEventListener('click', () => lockDashboard());
document.getElementById('mobileLogoutBtn').addEventListener('click', () => lockDashboard());

// Inflation-Adjusted Goals listeners
const gInfChk = document.getElementById('goalInflationToggle');
if (gInfChk) gInfChk.addEventListener('change', e => {
  try { localStorage.setItem(GOAL_INF_ON_KEY, e.target.checked ? '1' : '0'); } catch (err) {}
  renderGoals();
});
const gInfInp = document.getElementById('goalInflationRate');
if (gInfInp) gInfInp.addEventListener('input', e => {
  const val = Math.max(0, Math.min(20, Number(e.target.value) || 0));
  try { localStorage.setItem(GOAL_INF_PCT_KEY, String(val)); } catch (err) {}
  renderGoals();
});

// Family Inventory PDF, Backup Bundle & Reminder Banner listeners
const famBtn1 = document.getElementById('overviewFamilyPdfBtn');
if (famBtn1) famBtn1.addEventListener('click', openFamilyInventoryPrint);
const famBtn2 = document.getElementById('journalFamilyPdfBtn');
if (famBtn2) famBtn2.addEventListener('click', openFamilyInventoryPrint);
const bndBtn = document.getElementById('bundleBackupBtn');
if (bndBtn) bndBtn.addEventListener('click', downloadBackupBundle);
const bnrBtn = document.getElementById('bannerBackupNowBtn');
if (bnrBtn) bnrBtn.addEventListener('click', downloadBackupBundle);
const bnrDismiss = document.getElementById('bannerDismissBackupBtn');
if (bnrDismiss) bnrDismiss.addEventListener('click', () => {
  backupBannerDismissed = true;
  renderBackupStatus();
});


async function refreshLivePrices() {
  const btns = [...document.querySelectorAll('.js-refresh-live-prices')];
  const setLoading = (loading, text = 'Refresh Prices') => {
    btns.forEach(b => {
      b.disabled = loading;
      const lbl = b.querySelector('.js-refresh-label');
      if (lbl) lbl.textContent = text;
      const svg = b.querySelector('svg');
      if (svg) svg.classList.toggle('animate-spin', loading);
    });
  };

  setLoading(true, 'Checking…');
  try {
    // Step 1: Fetch preview (dry_run=true) without modifying DB or UI state
    const preview = await directApi('/api/market/refresh-prices?dry_run=true', { method: 'POST' });
    const stockUpdates = preview.stocks || [];
    const mfUpdates = preview.mutualFunds || [];
    const skippedStocks = preview.skippedStocks || [];
    const skippedFunds = preview.skippedFunds || [];

    if (!stockUpdates.length && !mfUpdates.length) {
      toast('No matching live prices found to update.', 'info');
      return;
    }

    const fmtDiff = (oldV, newV) => {
      const o = Number(oldV) || 0;
      const n = Number(newV) || 0;
      if (o <= 0) return '<span class="text-slate-400">—</span>';
      const pct = ((n - o) / o) * 100;
      const cls = pct > 0 ? 'text-emerald-600' : pct < 0 ? 'text-rose-600' : 'text-slate-500';
      return `<span class="${cls} font-semibold tabular-nums">${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%</span>`;
    };

    const stockRowsHtml = stockUpdates.map(u => `
      <label class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 cursor-pointer">
        <input type="checkbox" class="mt-0.5 accent-indigo-600 js-confirm-stk-upd" data-id="${escapeHtml(u.id)}" data-price="${u.currentPrice}" checked />
        <div class="flex-1 min-w-0">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-slate-900 truncate">${escapeHtml(u.symbol)} <span class="text-[10px] font-medium text-slate-400">${escapeHtml(u.ticker || '')}</span></span>
            ${fmtDiff(u.oldPrice, u.currentPrice)}
          </div>
          <div class="text-[11px] text-slate-600 mt-0.5 tabular-nums">
            ${fmtINR(u.oldPrice, true)} → <strong class="text-slate-900">${fmtINR(u.currentPrice, true)}</strong>
          </div>
        </div>
      </label>
    `).join('');

    const mfRowsHtml = mfUpdates.map(u => `
      <label class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 cursor-pointer">
        <input type="checkbox" class="mt-0.5 accent-violet-600 js-confirm-mf-upd" data-id="${escapeHtml(u.id)}" data-nav="${u.currentNav}" data-code="${escapeHtml(u.schemeCode || '')}" checked />
        <div class="flex-1 min-w-0">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-slate-900 truncate">${escapeHtml(u.name)}</span>
            ${fmtDiff(u.oldNav, u.currentNav)}
          </div>
          <div class="text-[11px] text-slate-600 mt-0.5 tabular-nums">
            ₹${Number(u.oldNav || 0).toFixed(2)} → <strong class="text-slate-900">₹${Number(u.currentNav || 0).toFixed(2)}</strong>
            ${u.schemeCode ? `<span class="text-slate-400"> · Code ${escapeHtml(u.schemeCode)}</span>` : ''}
            ${u.date ? `<span class="text-slate-400"> · ${escapeHtml(u.date)}</span>` : ''}
          </div>
        </div>
      </label>
    `).join('');

    const skippedHtml = (skippedStocks.length || skippedFunds.length)
      ? `<div class="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
          <strong>Skipped (no match found):</strong> ${escapeHtml([...skippedStocks, ...skippedFunds].join(', '))}
        </div>`
      : '';

    openModal('Confirm Live Price Updates', `
      <div class="space-y-3.5 text-xs">
        <p class="text-slate-600">Review the matched stocks and mutual funds below. Uncheck any item that looks incorrect before applying.</p>
        ${stockUpdates.length ? `
          <div class="space-y-1.5">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Stocks (${stockUpdates.length})</div>
            <div class="space-y-1.5 max-h-48 overflow-y-auto">${stockRowsHtml}</div>
          </div>` : ''}
        ${mfUpdates.length ? `
          <div class="space-y-1.5">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Mutual Funds (${mfUpdates.length})</div>
            <div class="space-y-1.5 max-h-48 overflow-y-auto">${mfRowsHtml}</div>
          </div>` : ''}
        ${skippedHtml}
        <div class="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Cancel</button>
          <button type="button" id="confirmApplyLivePricesBtn" class="px-4 py-2 rounded-lg text-white bg-emerald-600 hover:bg-emerald-700 font-semibold">Apply Selected Updates</button>
        </div>
      </div>
    `, () => {
      document.getElementById('confirmApplyLivePricesBtn').addEventListener('click', () => {
        let appliedStocks = 0;
        let appliedMfs = 0;

        document.querySelectorAll('.js-confirm-stk-upd:checked').forEach(chk => {
          const id = chk.dataset.id;
          const px = Number(chk.dataset.price);
          const st = (state.stocks || []).find(x => x.id === id);
          if (st && px > 0) {
            st.currentPrice = px;
            if (typeof crudUpdate === 'function') crudUpdate('stocks', st.id, st);
            appliedStocks++;
          }
        });

        document.querySelectorAll('.js-confirm-mf-upd:checked').forEach(chk => {
          const id = chk.dataset.id;
          const nav = Number(chk.dataset.nav);
          const code = chk.dataset.code || '';
          const mf = (state.mutualFunds || []).find(x => x.id === id);
          if (mf && nav > 0) {
            mf.currentNav = nav;
            if (code && !mf.schemeCode) mf.schemeCode = code;
            if (typeof crudUpdate === 'function') crudUpdate('mutual-funds', mf.id, mf);
            appliedMfs++;
          }
        });

        if (appliedStocks > 0 || appliedMfs > 0) {
          if (typeof syncCurrentNetWorth === 'function') syncCurrentNetWorth();
          renderAll();
          toast(`Updated ${appliedStocks} stock(s) & ${appliedMfs} mutual fund(s).`);
        } else {
          toast('No items selected to update.', 'info');
        }
        closeModal();
      });
    });
  } catch (err) {
    toast(err.message || 'Could not fetch live prices right now.', 'error');
  } finally {
    setLoading(false);
  }
}


// =========================================================================
// SETTINGS HUB (CLEAN MENU -> SUB-MODALS)
// =========================================================================
const JOURNAL_DOWNLOAD_BTN_IDS = [
  'exportPortfolioCsvBtn',
  'exportJsonDbBtn',
  'downloadSchemaBtn',
  'exportJournalCsvBtn',
  'downloadTemplateCsvBtn',
  'bundleBackupBtn',
  'journalFamilyPdfBtn',
  'topExportCsvBtn',
  'drawerExportBtn',
  // Import & recovery buttons moved into Settings -> Data & Recovery
  'topImportCsvBtn',
  'importFullBackupCsvBtn',
  'importJsonDbBtn',
  'importGrowwStocksBtn',
  'saveSnapshotBtn',
  'drawerImportBtn'
];

const DANGER_BTN_IDS = [
  'sidebarLoadSample',
  'sidebarClearAll',
  'journalLoadSampleBtn',
  'journalClearAllBtn',
  'emptyLoadSampleBtn'
];

const STANDALONE_LOGOUT_BTN_IDS = [
  'sidebarLogoutBtn',
  'drawerLogoutBtn',
  'mobileLogoutBtn'
];

const VISIBLE_MODULES_KEY = 'foliosync_visible_modules_v1';
const OPTIONAL_MODULES_META = [
  { key: 'align', tab: 'align', title: 'Buy / Sell Alignment', desc: 'Target weight rebalancing & trade signals' },
  { key: 'yearly', tab: 'yearly', title: 'Year-Wise Split', desc: 'Annual & monthly contribution breakdown' },
  { key: 'liabilities', tab: 'liabilities', title: 'Liabilities & Loans', desc: 'Education, home, car loans & EMIs' },
  { key: 'tax', tab: 'tax', title: 'Income Tax (FY 26-27)', desc: 'New vs Old regime comparison' },
  { key: 'insurance', tab: 'insurance', title: 'Insurance Policies', desc: 'Health, term life & 80D tracking' }
];

function getVisibleModulesMap() {
  const defaults = { align: true, yearly: true, liabilities: true, tax: true, insurance: true };
  try {
    const raw = localStorage.getItem(VISIBLE_MODULES_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch (e) {
    return defaults;
  }
}

function saveVisibleModulesMap(map) {
  try { localStorage.setItem(VISIBLE_MODULES_KEY, JSON.stringify(map)); } catch (e) {}
}

function applyVisibleModules() {
  const map = getVisibleModulesMap();
  OPTIONAL_MODULES_META.forEach(m => {
    document.querySelectorAll(`[data-tab="${m.tab}"]`).forEach(el => {
      el.classList.toggle('hidden', !map[m.key]);
    });
  });
  const activeMeta = OPTIONAL_MODULES_META.find(m => m.tab === currentTab);
  if (activeMeta && !map[activeMeta.key]) {
    switchTab('overview');
  }
}

function downloadStockTemplateCsv() {
  downloadCsv('stock_import_template.csv', [
    ['Symbol', 'Name', 'Sector', 'Qty', 'AvgPrice', 'CurrentPrice', 'TargetWeight'],
    ['WIPRO', 'Wipro Ltd.', 'IT', 50, 290, 310, 8],
    ['LT', 'Larsen & Toubro', 'Infra', 10, 3200, 3650, 12]
  ]);
  toast('Stock import template downloaded');
}

function openSettingsControlsModal() {
  const isAdmin = getCurrentUserRole() === 'admin';
  openModal('Settings — Controls', `
    <div class="space-y-3 text-xs">
      <div class="flex items-center gap-1.5 border-b border-slate-200 pb-2">
        <button type="button" id="settingsTabOverviewBtn" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-semibold">General</button>
        <button type="button" id="settingsTabControlsBtn" class="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold">Controls</button>
      </div>

      ${isAdmin ? `
        <div class="p-3.5 rounded-xl border border-violet-200 bg-violet-50/50 space-y-2.5">
          <div class="flex items-center justify-between gap-3">
            <div>
              <div class="text-sm font-bold text-slate-900">AMFI Mutual Fund Catalog Sync</div>
              <div class="text-[11px] text-slate-600">Admin control: download and cache AMFI schemes &amp; EOD NAVs into MySQL (<code>market_catalog</code>).</div>
            </div>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-100 text-violet-800 shrink-0">Admin</span>
          </div>
          <div class="flex justify-end">
            <button type="button" id="controlsSyncAmfiBtn" class="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold">Sync AMFI DB</button>
          </div>
        </div>
      ` : `
        <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
          No admin sync controls available for standard user accounts.
        </div>
      `}

      <div class="flex justify-start pt-2 border-t border-slate-100">
        <button type="button" id="controlsBackBtn" class="px-3.5 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Back</button>
      </div>
    </div>
  `, () => {
    document.getElementById('settingsTabOverviewBtn').addEventListener('click', openSettingsModal);
    document.getElementById('controlsBackBtn').addEventListener('click', openSettingsModal);
    const syncBtn = document.getElementById('controlsSyncAmfiBtn');
    if (syncBtn) syncBtn.addEventListener('click', () => syncAmfiCatalogAdmin(syncBtn));
  });
}

function openSettingsModal() {
  if (typeof refreshUserRole === 'function') {
    refreshUserRole().then(role => {
      const hasTab = Boolean(document.getElementById('settingsTabControlsBtn'));
      if (role === 'admin' && !hasTab && !document.getElementById('modalOverlay').classList.contains('hidden')) {
        openSettingsModalInner();
      }
    });
  }
  openSettingsModalInner();
}

function openSettingsModalInner() {
  const privacyOn = isPrivacyModeOn();
  const isAdmin = getCurrentUserRole() === 'admin';
  openModal('Settings', `
    <div class="space-y-2.5 text-xs">
      <div class="flex items-center gap-1.5 border-b border-slate-200 pb-2">
        <button type="button" id="settingsTabOverviewBtn" class="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold">General</button>
        ${isAdmin ? '<button type="button" id="settingsTabControlsBtn" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-semibold">Controls</button>' : ''}
      </div>

      <button type="button" id="settingsOpenProfileBtn" class="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-left transition-colors">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <i data-lucide="user" class="w-4 h-4"></i>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold text-slate-900">Profile</div>
            <div class="text-[11px] text-slate-500 truncate">Signed in as <span class="font-semibold text-slate-700">${escapeHtml(getCurrentUsername() || 'User')}</span></div>
          </div>
        </div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400 shrink-0"></i>
      </button>

      <!-- Privacy Mode quick toggle -->
      <div class="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <i data-lucide="${privacyOn ? 'eye-off' : 'eye'}" class="w-4 h-4"></i>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold text-slate-900">Privacy Mode</div>
            <div class="text-[11px] text-slate-500">Hide ₹ figures on screen<span class="hidden sm:inline"> · Shortcut: <kbd class="px-1 py-0.5 bg-white border border-slate-200 rounded text-[10px]">Shift+H</kbd></span></div>
          </div>
        </div>
        <button type="button" id="settingsPrivacyToggle" role="switch" aria-checked="${privacyOn ? 'true' : 'false'}" class="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 ${privacyOn ? 'bg-indigo-600' : 'bg-slate-300'}">
          <span class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 ${privacyOn ? 'translate-x-6' : 'translate-x-1'}"></span>
        </button>
      </div>

      <button type="button" id="settingsOpenModulesBtn" class="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-violet-300 hover:bg-violet-50/40 text-left transition-colors">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-lg bg-violet-50 text-violet-700 flex items-center justify-center shrink-0">
            <i data-lucide="layout-grid" class="w-4 h-4"></i>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold text-slate-900">Modules &amp; Navigation</div>
          </div>
        </div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400 shrink-0"></i>
      </button>

      <button type="button" id="settingsOpenDataBtn" class="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-amber-300 hover:bg-amber-50/40 text-left transition-colors">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <i data-lucide="database-backup" class="w-4 h-4"></i>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold text-slate-900">Import, Recovery &amp; Snapshots</div>
          </div>
        </div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400 shrink-0"></i>
      </button>

      <button type="button" id="settingsOpenDownloadsBtn" class="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 text-left transition-colors">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <i data-lucide="download" class="w-4 h-4"></i>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold text-slate-900">Export &amp; Backups</div>
          </div>
        </div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400 shrink-0"></i>
      </button>

      <button type="button" id="settingsOpenPwBtn" class="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-left transition-colors">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
            <i data-lucide="key-round" class="w-4 h-4"></i>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold text-slate-900">Change Password</div>
          </div>
        </div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400 shrink-0"></i>
      </button>

      <div class="pt-2 mt-2 border-t border-slate-100 space-y-2">
        <button type="button" id="settingsSignOutBtn" class="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-yellow-200/80 bg-yellow-50/40 hover:bg-yellow-50 text-left transition-colors">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-9 h-9 rounded-lg bg-yellow-100 text-orange-700 flex items-center justify-center shrink-0">
              <i data-lucide="lock" class="w-4 h-4"></i>
            </div>
            <div class="min-w-0">
              <div class="text-sm font-bold text-slate-900">Logout</div>
            </div>
          </div>
          <i data-lucide="log-out" class="w-4 h-4 text-yellow-500 shrink-0"></i>
        </button>
        <button type="button" id="settingsDeleteAccountBtn" class="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-rose-300 bg-rose-50/70 hover:bg-rose-100/70 text-left transition-colors">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-9 h-9 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0">
              <i data-lucide="trash-2" class="w-4 h-4"></i>
            </div>
            <div class="min-w-0">
              <div class="text-sm font-bold text-rose-800">Delete Account</div>
            </div>
          </div>
          <i data-lucide="chevron-right" class="w-4 h-4 text-rose-600 shrink-0"></i>
        </button>
      </div>
    </div>
  `, () => {
    const privBtn = document.getElementById('settingsPrivacyToggle');
    if (privBtn) {
      syncPrivacyToggleVisual(privBtn, isPrivacyModeOn());
      privBtn.addEventListener('click', () => {
        const next = !isPrivacyModeOn();
        setPrivacyMode(next);
        const updatedBtn = document.getElementById('settingsPrivacyToggle') || privBtn;
        syncPrivacyToggleVisual(updatedBtn, next);
        toast(next ? 'Privacy Mode enabled (amounts masked)' : 'Privacy Mode disabled');
      });
    }
    const ctrlTabBtn = document.getElementById('settingsTabControlsBtn');
    if (ctrlTabBtn) ctrlTabBtn.addEventListener('click', openSettingsControlsModal);
    document.getElementById('settingsOpenModulesBtn').addEventListener('click', openModulesModal);
    document.getElementById('settingsOpenDataBtn').addEventListener('click', openDataRecoveryModal);
    document.getElementById('settingsOpenDownloadsBtn').addEventListener('click', openDownloadsModal);
    const _profBtn = document.getElementById('settingsOpenProfileBtn'); if (_profBtn) _profBtn.addEventListener('click', openProfileModal);
    document.getElementById('settingsOpenPwBtn').addEventListener('click', openChangePasswordModal);
    document.getElementById('settingsSignOutBtn').addEventListener('click', () => {
      closeModal();
      lockDashboard();
    });
    const delAccBtn = document.getElementById('settingsDeleteAccountBtn');
    if (delAccBtn) delAccBtn.addEventListener('click', openDeleteAccountModal);
  });
}

function getCurrentUsername() {
  try {
    return window.__FS_USERNAME || localStorage.getItem('foliosync_username_v1') || '';
  } catch (e) {
    return '';
  }
}

function openProfileModal() {
  const curName = getCurrentUsername();
  const curRole = getCurrentUserRole();
  openModal('Profile', `
    <form id="settingsProfileForm" class="space-y-4 text-xs">
      <div class="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
        <div class="w-10 h-10 rounded-full bg-indigo-600 text-white font-bold text-sm flex items-center justify-center uppercase shrink-0">
          ${escapeHtml((curName || 'U').slice(0, 1))}
        </div>
        <div class="min-w-0">
          <div class="text-sm font-bold text-slate-900 truncate" id="profileCurUsernameDisplay">${escapeHtml(curName || '—')}</div>
          <div class="text-[11px] text-slate-500">Account Role: <span class="font-semibold capitalize text-slate-700">${escapeHtml(curRole)}</span></div>
        </div>
      </div>

      <div id="profileErr" class="hidden text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"></div>
      <div id="profileOk" class="hidden text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2"></div>

      <div>
        <label class="block font-semibold text-slate-700 mb-1">Change Username</label>
        <input id="profileNewUsername" type="text" required minlength="3" maxlength="32" value="${escapeHtml(curName)}" placeholder="Enter new username" class="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        <p class="text-[10px] text-slate-400 mt-1">3–32 chars, lowercase letters, numbers, '.', '_' or '-' (no spaces).</p>
      </div>

      <div class="flex items-center justify-between pt-2 border-t border-slate-100">
        <button type="button" id="profileBackToSettingsBtn" class="px-3.5 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Back</button>
        <button type="submit" id="profileSaveUsernameBtn" class="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Save</button>
      </div>
    </form>
  `, () => {
    document.getElementById('profileBackToSettingsBtn').addEventListener('click', openSettingsModal);
    const form = document.getElementById('settingsProfileForm');
    const inp = document.getElementById('profileNewUsername');
    const errEl = document.getElementById('profileErr');
    const okEl = document.getElementById('profileOk');
    const saveBtn = document.getElementById('profileSaveUsernameBtn');
    const dispEl = document.getElementById('profileCurUsernameDisplay');

    form.addEventListener('submit', async e => {
      e.preventDefault();
      errEl.classList.add('hidden');
      okEl.classList.add('hidden');
      const new_username = (inp.value || '').trim().toLowerCase();
      if (new_username.length < 3 || new_username.length > 32) {
        errEl.textContent = 'Username must be between 3 and 32 characters.';
        errEl.classList.remove('hidden');
        return;
      }
      if (new_username === (getCurrentUsername() || '').toLowerCase()) {
        errEl.textContent = 'New username is the same as your current username.';
        errEl.classList.remove('hidden');
        return;
      }
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
      try {
        const res = await directApi('/api/auth/change-username', {
          method: 'POST',
          body: JSON.stringify({ new_username })
        });
        if (res && res.access_token && typeof setDirectToken === 'function') {
          setDirectToken(res.access_token);
        }
        const savedName = (res && res.username) ? res.username : new_username;
        window.__FS_USERNAME = savedName;
        try { localStorage.setItem('foliosync_username_v1', savedName); } catch (err) {}
        if (dispEl) dispEl.textContent = savedName;
        inp.value = savedName;
        okEl.textContent = `Username updated to "${savedName}".`;
        okEl.classList.remove('hidden');
        toast(`Username updated to ${savedName}`);
      } catch (err) {
        errEl.textContent = err.message || 'Could not update username.';
        errEl.classList.remove('hidden');
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Username';
      }
    });
  });
}

function openDeleteAccountModal() {
  openModal('Delete Account Permanently', `
    <div class="space-y-4 text-xs">
      <div class="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1.5">
        <div class="font-bold text-sm text-rose-800">Warning: This action cannot be undone</div>
        <p class="leading-relaxed">
          Deleting your account will <strong>permanently wipe out all of your data</strong> — including stocks, mutual funds, accounts &amp; assets, goals, income strategies, insurance policies, liabilities, tax profile, yearly/monthly splits, transaction journal, and net worth history.
        </p>
        <p class="font-semibold text-rose-800">Once deleted, this data cannot be recovered.</p>
      </div>

      <div id="deleteAccErr" class="hidden text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"></div>

      <div>
        <label class="block font-semibold text-slate-700 mb-1">Type <span class="font-mono text-rose-700">DELETE</span> to confirm permanent account deletion:</label>
        <input id="deleteAccConfirmInput" type="text" autocomplete="off" placeholder="Type DELETE" class="w-full border border-slate-300 rounded-lg px-3 py-2 font-mono uppercase focus:outline-none focus:ring-2 focus:ring-rose-500" />
      </div>

      <div class="flex items-center justify-between pt-2 border-t border-slate-100">
        <button type="button" id="delAccBackBtn" class="px-3.5 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Back</button>
        <button type="button" id="confirmDeleteAccBtn" disabled class="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed">Permanently Delete Account</button>
      </div>
    </div>
  `, () => {
    document.getElementById('delAccBackBtn').addEventListener('click', openSettingsModal);
    const inp = document.getElementById('deleteAccConfirmInput');
    const confirmBtn = document.getElementById('confirmDeleteAccBtn');
    const errEl = document.getElementById('deleteAccErr');

    inp.addEventListener('input', () => {
      confirmBtn.disabled = inp.value.trim().toUpperCase() !== 'DELETE';
    });

    confirmBtn.addEventListener('click', async () => {
      errEl.classList.add('hidden');
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Deleting…';
      try {
        await directApi('/api/auth/account', { method: 'DELETE' });
        try { localStorage.clear(); } catch (e) {}
        closeModal();
        if (typeof lockDashboard === 'function') lockDashboard();
        toast('Account and all data permanently deleted.');
      } catch (err) {
        errEl.textContent = err.message || 'Could not delete account. Please try again.';
        errEl.classList.remove('hidden');
        confirmBtn.disabled = inp.value.trim().toUpperCase() !== 'DELETE';
        confirmBtn.textContent = 'Permanently Delete Account';
      }
    });
  });
}

function openModulesModal() {
  const map = getVisibleModulesMap();
  openModal('Modules & Navigation', `
    <div class="space-y-3 text-xs">
      <p class="text-slate-600">Toggle optional tabs on or off. Hidden tabs keep all their saved data intact and can be turned back on anytime.</p>
      <div class="space-y-2">
        ${OPTIONAL_MODULES_META.map(m => `
          <label class="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer hover:bg-slate-50">
            <div>
              <div class="font-bold text-slate-900">${m.title}</div>
              <div class="text-[11px] text-slate-500">${m.desc}</div>
            </div>
            <input type="checkbox" data-vis-mod="${m.key}" ${map[m.key] ? 'checked' : ''} class="w-4 h-4 accent-indigo-600 rounded shrink-0" />
          </label>
        `).join('')}
      </div>
      <div class="flex justify-start pt-2 border-t border-slate-100">
        <button type="button" id="modBackToSettingsBtn" class="px-3.5 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Back</button>
      </div>
    </div>
  `, () => {
    document.getElementById('modBackToSettingsBtn').addEventListener('click', openSettingsModal);
    document.querySelectorAll('[data-vis-mod]').forEach(chk => {
      chk.addEventListener('change', () => {
        const cur = getVisibleModulesMap();
        cur[chk.dataset.visMod] = chk.checked;
        saveVisibleModulesMap(cur);
        applyVisibleModules();
        toast(`${chk.checked ? 'Shown' : 'Hidden'} ${chk.dataset.visMod} tab`);
      });
    });
  });
}

function openDataRecoveryModal() {
  const snaps = loadSnapshots();
  const snapHtml = snaps.length
    ? snaps.map(s => {
        const dt = new Date(s.createdAt);
        const label = Number.isNaN(dt.getTime()) ? s.createdAt : dt.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
        return `
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80">
            <div class="min-w-0">
              <div class="font-semibold text-slate-800 truncate">${escapeHtml(s.reason)}</div>
              <div class="text-[10px] text-slate-500">${escapeHtml(label)} · ${s.totalRecords} records</div>
            </div>
            <button type="button" data-settings-restore-snap="${escapeHtml(s.id)}" class="shrink-0 text-[10px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-md">Restore</button>
          </div>
        `;
      }).join('')
    : '<div class="text-[11px] text-slate-400 p-2.5 rounded-lg bg-slate-50 border border-slate-100">No snapshots yet. Automatic snapshots are saved before any import or reset.</div>';

  openModal('Import, Recovery & Snapshots', `
    <div class="space-y-4 text-xs">
      <!-- Import & Restore -->
      <div class="space-y-2">
        <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Import &amp; Restore</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button type="button" id="setImpFullCsvBtn" class="px-3 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-left">Restore Full Backup (.csv)</button>
          <button type="button" id="setImpGrowwBtn" class="px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-left">Import Groww Stocks (.csv)</button>
          ${window.__FS_DEV_MODE ? '<button type="button" id="setImpJsonBtn" class="px-3 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-left sm:col-span-2">Restore JSON Database (Dev)</button>' : ''}
        </div>
      </div>

      <!-- Recovery Snapshots -->
      <div class="space-y-2 pt-2 border-t border-slate-100">
        <div class="flex items-center justify-between">
          <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Recovery Snapshots (${snaps.length}/${MAX_SNAPSHOTS})</div>
          <button type="button" id="setCreateSnapBtn" class="text-[11px] font-semibold text-indigo-600 hover:underline">+ Save Snapshot</button>
        </div>
        <div class="space-y-1.5 max-h-44 overflow-y-auto">${snapHtml}</div>
      </div>

      <div class="flex justify-start pt-2 border-t border-slate-100">
        <button type="button" id="dataBackToSettingsBtn" class="px-3.5 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Back</button>
      </div>
    </div>
  `, () => {
    document.getElementById('dataBackToSettingsBtn').addEventListener('click', openSettingsModal);
    document.getElementById('setImpFullCsvBtn').addEventListener('click', triggerFullBackupImport);
    const _impJsonBtn = document.getElementById('setImpJsonBtn');
    if (_impJsonBtn) _impJsonBtn.addEventListener('click', () => {
      const inp = document.getElementById('globalRestoreJsonInput');
      if (inp) { inp.value = ''; inp.click(); }
    });
    document.getElementById('setImpGrowwBtn').addEventListener('click', () => {
      const inp = document.getElementById('growwStockCsvInput');
      if (inp) { inp.value = ''; inp.click(); }
    });
    document.getElementById('setCreateSnapBtn').addEventListener('click', () => {
      createSafetySnapshot('Manual Snapshot', state);
      toast('Saved recovery snapshot');
      openDataRecoveryModal();
    });
    document.querySelectorAll('[data-settings-restore-snap]').forEach(btn => {
      btn.addEventListener('click', () => {
        restoreSnapshotById(btn.dataset.settingsRestoreSnap);
        closeModal();
      });
    });
  });
}


// Client-side username & password validation (mirrors backend rules)
function validatePasswordClient(pw, username = '') {
  const s = String(pw || '');
  if (s.length < 8) return 'New password must be at least 8 characters.';
  if (s.length > 128) return 'New password must be 128 characters or fewer.';
  if (s !== s.trim()) return 'Password cannot start or end with spaces.';
  if (new Set(s).size < 3) return 'Password is too simple. Use a mix of different characters.';
  if (!/[A-Za-z]/.test(s) || !/[0-9]/.test(s)) return 'Password must include at least one letter and one number.';
  const low = s.toLowerCase();
  const common = ['password','password1','password123','12345678','123456789','1234567890','qwerty123','admin123','letmein123','welcome123','abc12345','iloveyou','pass@123','admin@123','test@123','user@123'];
  if (common.includes(low)) return 'This password is too common. Please choose a stronger one.';
  if (username && low.includes(String(username).toLowerCase())) return 'Password cannot contain your username.';
  return null;
}

function openChangePasswordModal() {
  openModal('Change Password', `
    <form id="settingsChangePasswordForm" class="space-y-3 text-xs">
      <div id="settingsPwErr" class="hidden text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"></div>
      <div id="settingsPwOk" class="hidden text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2"></div>
      <div>
        <label class="block font-semibold text-slate-700 mb-1">Current Password *</label>
        <input id="setCurPw" name="currentPassword" type="password" required autocomplete="current-password" class="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
      </div>
      <div>
        <label class="block font-semibold text-slate-700 mb-1">New Password (min 8 characters) *</label>
        <input id="setNewPw" name="newPassword" type="password" required minlength="8" autocomplete="new-password" class="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
      </div>
      <div>
        <label class="block font-semibold text-slate-700 mb-1">Confirm New Password *</label>
        <input id="setConfirmPw" name="confirmPassword" type="password" required minlength="8" autocomplete="new-password" class="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
      </div>
      <div class="flex items-center justify-between pt-3 border-t border-slate-100">
        <button type="button" id="pwBackToSettingsBtn" class="px-3.5 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Back</button>
        <button type="submit" id="setPwSubmitBtn" class="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold transition-colors">Save New Password</button>
      </div>
    </form>
  `, () => {
    document.getElementById('pwBackToSettingsBtn').addEventListener('click', openSettingsModal);
    const pwForm = document.getElementById('settingsChangePasswordForm');
    const errEl = document.getElementById('settingsPwErr');
    const okEl = document.getElementById('settingsPwOk');
    const submitBtn = document.getElementById('setPwSubmitBtn');
    pwForm.addEventListener('submit', async e => {
      e.preventDefault();
      errEl.classList.add('hidden');
      okEl.classList.add('hidden');
      const current_password = document.getElementById('setCurPw').value;
      const new_password = document.getElementById('setNewPw').value;
      const confirm_password = document.getElementById('setConfirmPw').value;

      const pwErr = validatePasswordClient(new_password);
      if (pwErr) {
        errEl.textContent = pwErr;
        errEl.classList.remove('hidden');
        return;
      }
      if (new_password === current_password) {
        errEl.textContent = 'New password must be different from your current password.';
        errEl.classList.remove('hidden');
        return;
      }
      if (new_password !== confirm_password) {
        errEl.textContent = 'New password and confirmation do not match.';
        errEl.classList.remove('hidden');
        return;
      }
      if (typeof directApi !== 'function') {
        errEl.textContent = 'Backend API connection is unavailable.';
        errEl.classList.remove('hidden');
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving…';
      try {
        const res = await directApi('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({ current_password, new_password })
        });
        if (res && res.access_token && typeof setDirectToken === 'function') {
          setDirectToken(res.access_token);
        }
        pwForm.reset();
        okEl.textContent = 'Password updated successfully.';
        okEl.classList.remove('hidden');
        toast('Password updated successfully.');
      } catch (err) {
        errEl.textContent = err.message || 'Could not update password.';
        errEl.classList.remove('hidden');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Save New Password';
      }
    });
  });
}

function openDownloadsModal() {
  openModal('Export & Backups', `
    <div class="space-y-4 text-xs">
      <div class="space-y-2">
        <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Complete Backups</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button type="button" id="setDlFullCsvBtn" class="px-3 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-left sm:col-span-2">Full Portfolio Backup (.csv)</button>
          ${window.__FS_DEV_MODE ? `
            <button type="button" id="setDlBundleBtn" class="px-3 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-left">SQL + CSV Bundle (Dev)</button>
            <button type="button" id="setDlSqlBtn" class="px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-left">MySQL Backup (.sql) (Dev)</button>
            <button type="button" id="setDlJsonBtn" class="px-3 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold text-left sm:col-span-2">Full Portfolio (.json) (Dev)</button>
          ` : ''}
        </div>
      </div>

      <div class="space-y-2 pt-2 border-t border-slate-100">
        <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Reports &amp; Templates</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button type="button" id="setDlJournalCsvBtn" class="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-left">Transaction Journal (.csv)</button>
          <button type="button" id="setDlYearlyCsvBtn" class="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-left">Year &amp; Month Split (.csv)</button>
          <button type="button" id="setDlTemplateCsvBtn" class="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-left">Stock Import Template (.csv)</button>
          ${window.__FS_DEV_MODE ? '<button type="button" id="setDlSchemaBtn" class="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-left">Database Schema (.json) (Dev)</button>' : ''}
          <button type="button" id="setDlFamilyPdfBtn" class="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-left sm:col-span-2">Family Financial Inventory (Printable PDF)</button>
        </div>
      </div>

      <div class="flex justify-start pt-2 border-t border-slate-100">
        <button type="button" id="dlBackToSettingsBtn" class="px-3.5 py-2 rounded-lg text-slate-600 bg-slate-100 hover:bg-slate-200 font-semibold">Back</button>
      </div>
    </div>
  `, () => {
    document.getElementById('dlBackToSettingsBtn').addEventListener('click', openSettingsModal);
    const bind = (id, fn) => {
      const el = document.getElementById(id);
      if (el && typeof fn === 'function') el.addEventListener('click', fn);
    };
    bind('setDlBundleBtn', downloadBackupBundle);
    bind('setDlSqlBtn', downloadSqlBackup);
    bind('setDlFullCsvBtn', exportPortfolioCsv);
    bind('setDlJsonBtn', exportJsonDatabase);
    bind('setDlJournalCsvBtn', exportJournalCsv);
    bind('setDlYearlyCsvBtn', exportYearlyCsv);
    bind('setDlTemplateCsvBtn', downloadStockTemplateCsv);
    bind('setDlSchemaBtn', downloadDatabaseSchema);
    bind('setDlFamilyPdfBtn', openFamilyInventoryPrint);
  });
}

function initSettingsAndCleanJournalUI() {
  // 1. Hide scattered download, import, and danger-zone buttons
  [...JOURNAL_DOWNLOAD_BTN_IDS, ...DANGER_BTN_IDS, ...STANDALONE_LOGOUT_BTN_IDS].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });

  // 2. Place a single Settings button in the desktop sidebar
  const sidebarLogout = document.getElementById('sidebarLogoutBtn');
  if (sidebarLogout && !document.getElementById('sidebarSettingsBtn')) {
    const btn = document.createElement('button');
    btn.id = 'sidebarSettingsBtn';
    btn.type = 'button';
    btn.className = 'w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors';
    btn.innerHTML = '<i data-lucide="settings" class="w-4 h-4"></i><span>Settings</span>';
    btn.addEventListener('click', openSettingsModal);
    sidebarLogout.parentElement.insertBefore(btn, sidebarLogout);
  }

  // 3. Place a single Settings button in the mobile drawer
  const drawerLogout = document.getElementById('drawerLogoutBtn');
  if (drawerLogout && !document.getElementById('drawerSettingsBtn')) {
    const btn = document.createElement('button');
    btn.id = 'drawerSettingsBtn';
    btn.type = 'button';
    btn.className = 'w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100';
    btn.innerHTML = '<i data-lucide="settings" class="w-4 h-4"></i><span>Settings</span>';
    btn.addEventListener('click', () => {
      const drawer = document.getElementById('mobileDrawerOverlay');
      if (drawer) drawer.classList.add('hidden');
      openSettingsModal();
    });
    drawerLogout.parentElement.insertBefore(btn, drawerLogout);
  }

  // 4. Keyboard shortcut: Shift+H toggles Privacy Mode
  if (!window.__fsPrivacyKeyBound) {
    window.__fsPrivacyKeyBound = true;
    document.addEventListener('keydown', e => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.shiftKey && (e.key === 'H' || e.key === 'h')) {
        const next = !isPrivacyModeOn();
        setPrivacyMode(next);
        toast(next ? 'Privacy Mode enabled (Shift+H)' : 'Privacy Mode disabled (Shift+H)');
      }
    });
  }

  // 5. Re-apply module visibility after every renderAll
  applyVisibleModules();
  if (window.lucide) lucide.createIcons();
}

const _baseRenderAllForSettings = renderAll;
renderAll = function() {
  _baseRenderAllForSettings();
  applyVisibleModules();
};

window.__FS_DEV_MODE = false;
fetch('/api/health', { cache: 'no-store' })
  .then(r => r.json())
  .then(d => { window.__FS_DEV_MODE = Boolean(d && d.devMode); })
  .catch(() => {});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initSettingsAndCleanJournalUI);
} else {
  initSettingsAndCleanJournalUI();
}

// =========================================================================
// MOBILE, TABLET & DESKTOP RESPONSIVE LAYER (NO HTML EDITS REQUIRED)
// =========================================================================
function injectResponsiveStyles() {
  if (document.getElementById('fsResponsiveStyles')) return;
  const style = document.createElement('style');
  style.id = 'fsResponsiveStyles';
  style.textContent = `
    /* Prevent horizontal page overflow on mobile & tablet */
    html, body {
      max-width: 100vw;
      overflow-x: hidden;
      -webkit-text-size-adjust: 100%;
    }

    /* Tables: independent smooth touch scroll on mobile/tablet */
    .overflow-x-auto, .table-wrap {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      overscroll-behavior-x: contain;
    }

    /* Chart containers: ensure canvas never overflows its card */
    canvas {
      max-width: 100% !important;
    }

    /* Tablet (<= 1024px) */
    @media (max-width: 1024px) {
      .card {
        padding: 1rem;
      }
      table {
        font-size: 0.78rem;
      }
    }

    /* Mobile (<= 768px) */
    @media (max-width: 768px) {
      /* Tighter card padding & spacing so content isn't oversized */
      .card {
        padding: 0.875rem !important;
        border-radius: 0.875rem !important;
      }
      .card .text-2xl {
        font-size: 1.25rem !important;
        line-height: 1.7rem !important;
      }
      .card .text-xl {
        font-size: 1.1rem !important;
        line-height: 1.5rem !important;
      }
      #pageTitle {
        font-size: 1rem !important;
      }

      /* Tables: compact cells & readable horizontal scroll */
      table {
        min-width: 560px;
        font-size: 0.75rem !important;
      }
      table th, table td {
        padding: 0.5rem 0.45rem !important;
      }

      /* Charts: balanced height on phone screens */
      canvas {
        max-height: 240px !important;
      }

      /* Modals: comfortable mobile fit with internal scroll */
      #modalOverlay > div {
        width: calc(100% - 1.5rem) !important;
        max-width: 100% !important;
        max-height: 88vh !important;
        overflow-y: auto !important;
        margin: 0.75rem !important;
      }

      /* Form inputs: prevent iOS zoom on focus */
      input, select, textarea {
        font-size: 16px !important;
      }
      input.w-16 {
        font-size: 0.75rem !important;
      }

      /* Bottom/top padding for mobile nav comfort */
      main, .tab-panel {
        padding-bottom: 4.5rem;
      }
    }

    /* Small phones (<= 480px) */
    @media (max-width: 480px) {
      .card {
        padding: 0.75rem !important;
      }
      .card .text-2xl {
        font-size: 1.15rem !important;
      }
      .grid.grid-cols-2 {
        gap: 0.5rem !important;
      }
      canvas {
        max-height: 210px !important;
      }
    }
  `;
  document.head.appendChild(style);
}

// Enhance Chart.js defaults for crisp responsive rendering across phone/tablet/desktop
function applyResponsiveChartDefaults() {
  if (typeof Chart === 'undefined' || !Chart.defaults) return;
  const isMobile = window.innerWidth <= 768;
  Chart.defaults.responsive = true;
  Chart.defaults.maintainAspectRatio = false;
  if (Chart.defaults.font) {
    Chart.defaults.font.size = isMobile ? 10 : 11;
  }
  if (Chart.defaults.plugins && Chart.defaults.plugins.legend && Chart.defaults.plugins.legend.labels) {
    Chart.defaults.plugins.legend.labels.boxWidth = isMobile ? 8 : 10;
    Chart.defaults.plugins.legend.labels.padding = isMobile ? 8 : 12;
  }
}

// Resize charts smoothly on orientation change / window resize
let __fsResizeTimer = null;
window.addEventListener('resize', () => {
  if (__fsResizeTimer) clearTimeout(__fsResizeTimer);
  __fsResizeTimer = setTimeout(() => {
    applyResponsiveChartDefaults();
    Object.values(charts || {}).forEach(ch => {
      if (ch && typeof ch.resize === 'function') {
        try { ch.resize(); } catch (e) {}
      }
    });
  }, 200);
});

// Make tables wrap cleanly in scrollable containers if any table lacks one
function ensureScrollableTables() {
  document.querySelectorAll('table').forEach(tbl => {
    const parent = tbl.parentElement;
    if (!parent) return;
    if (!parent.classList.contains('overflow-x-auto') && !parent.classList.contains('table-wrap')) {
      const wrap = document.createElement('div');
      wrap.className = 'overflow-x-auto';
      parent.insertBefore(wrap, tbl);
      wrap.appendChild(tbl);
    }
  });
}

// Run automatically on boot and after every renderAll
const _origRenderAllResp = renderAll;
renderAll = function() {
  applyResponsiveChartDefaults();
  _origRenderAllResp();
  ensureScrollableTables();
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    injectResponsiveStyles();
    applyResponsiveChartDefaults();
    ensureScrollableTables();
  });
} else {
  injectResponsiveStyles();
  applyResponsiveChartDefaults();
  ensureScrollableTables();
}

// =========================================================================
// GROWW-STYLE MOBILE APP CARD VIEW (STOCKS, MUTUAL FUNDS & ASSETS)
// Desktop keeps full multi-column tables; mobile (<= 768px) shows clean
// tappable rows (name + value/P&L) that open a detail/edit sheet.
// =========================================================================
function injectGrowwMobileStyles() {
  if (document.getElementById('fsGrowwMobileStyles')) return;
  const style = document.createElement('style');
  style.id = 'fsGrowwMobileStyles';
  style.textContent = `
    .fs-mobile-list { display: none; }
    @media (max-width: 768px) {
      #tab-stocks .overflow-x-auto,
      #tab-mf .overflow-x-auto,
      #tab-assets .overflow-x-auto {
        display: none !important;
      }
      .fs-mobile-list {
        display: flex !important;
        flex-direction: column;
        gap: 0.625rem;
      }
      .fs-mcard {
        width: 100%;
        text-align: left;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 0.875rem;
        padding: 0.85rem 0.95rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        transition: background 0.15s, border-color 0.15s, transform 0.1s;
        cursor: pointer;
      }
      .fs-mcard:active {
        background: #f8fafc;
        border-color: #cbd5e1;
        transform: scale(0.99);
      }
      .fs-mcard-left {
        min-width: 0;
        flex: 1;
      }
      .fs-mcard-title {
        font-size: 0.875rem;
        font-weight: 700;
        color: #0f172a;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .fs-mcard-sub {
        font-size: 0.72rem;
        color: #64748b;
        margin-top: 2px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .fs-mcard-right {
        text-align: right;
        flex-shrink: 0;
      }
      .fs-mcard-val {
        font-size: 0.875rem;
        font-weight: 700;
        color: #0f172a;
        font-variant-numeric: tabular-nums;
      }
      .fs-mcard-pnl {
        font-size: 0.72rem;
        font-weight: 600;
        margin-top: 2px;
        font-variant-numeric: tabular-nums;
      }
    }
  `;
  document.head.appendChild(style);
}

function getOrCreateMobileList(tbodyId, listId) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return null;
  const table = tbody.closest('table');
  if (!table) return null;
  const scrollWrap = table.closest('.overflow-x-auto') || table.parentElement;
  let list = document.getElementById(listId);
  if (!list) {
    list = document.createElement('div');
    list.id = listId;
    list.className = 'fs-mobile-list';
    scrollWrap.parentElement.insertBefore(list, scrollWrap.nextSibling);
  }
  return list;
}

function openStockDetailSheet(stockId) {
  const s = (state.stocks || []).find(x => x.id === stockId);
  if (!s) return;
  const inv = s.qty * s.avgPrice;
  const val = s.qty * s.currentPrice;
  const pnl = val - inv;
  const pnlPct = inv > 0 ? (pnl / inv) * 100 : 0;
  const alignRow = calcAlignment(0, 2).rows.find(r => r.id === s.id);
  const sig = alignRow ? alignRow.signal : 'HOLD';
  const curW = alignRow ? alignRow.currentWeight.toFixed(1) : '0.0';
  const sigCls = sig === 'BUY' ? 'bg-emerald-100 text-emerald-700' : sig === 'SELL' ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600';

  openModal(s.symbol, `
    <div class="space-y-4 text-xs">
      <div class="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
        <div>
          <div class="text-sm font-bold text-slate-900">${escapeHtml(s.name)}</div>
          <div class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(s.sector)}${s.nominee ? ` · Nominee: ${escapeHtml(s.nominee)}` : ''}</div>
        </div>
        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold ${sigCls}">${sig}</span>
      </div>

      <div class="grid grid-cols-2 gap-2.5">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Current Value</div>
          <div class="text-base font-bold text-slate-900 mt-0.5 tabular-nums">${fmtINR(val)}</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Unrealized P&amp;L</div>
          <div class="text-base font-bold mt-0.5 tabular-nums ${pnl >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${pnl >= 0 ? '+' : ''}${fmtINR(pnl)} <span class="text-[11px]">(${fmtPct(pnlPct)})</span></div>
        </div>
      </div>

      <div class="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5">
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Quantity Held</span><span class="font-bold text-slate-900 tabular-nums">${s.qty} shares</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Avg Buy Price</span><span class="font-semibold text-slate-900 tabular-nums">${fmtINR(s.avgPrice, true)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Current LTP</span><span class="font-semibold text-slate-900 tabular-nums">${fmtINR(s.currentPrice, true)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Invested Capital</span><span class="font-semibold text-slate-900 tabular-nums">${fmtINR(inv)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Weight (Cur / Target)</span><span class="font-semibold text-slate-900 tabular-nums">${curW}% / ${Number(s.targetWeight || 0).toFixed(1)}%</span></div>
      </div>

      <div class="grid grid-cols-2 gap-2.5 pt-1">
        <button type="button" id="mSheetEditStockBtn" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Edit Details</button>
        <button type="button" id="mSheetDelStockBtn" class="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold">Delete Stock</button>
      </div>
    </div>
  `, () => {
    document.getElementById('mSheetEditStockBtn').addEventListener('click', () => openStockModal(s));
    document.getElementById('mSheetDelStockBtn').addEventListener('click', () => {
      state.stocks = state.stocks.filter(x => x.id !== s.id);
      state.isSample = false;
      crudDelete('stocks', s.id);
      syncCurrentNetWorth();
      closeModal();
      renderAll();
      toast('Stock removed');
    });
  });
}

function openMfDetailSheet(mfId) {
  const m = (state.mutualFunds || []).find(x => x.id === mfId);
  if (!m) return;
  const inv = m.units * m.avgNav;
  const val = m.units * m.currentNav;
  const pnl = val - inv;
  const pnlPct = inv > 0 ? (pnl / inv) * 100 : 0;
  const mode = m.investType || (m.sip > 0 && m.lumpsum > 0 ? 'Both' : (m.lumpsum > 0 ? 'Lump Sum' : 'SIP'));

  openModal('Fund Details', `
    <div class="space-y-4 text-xs">
      <div class="pb-3 border-b border-slate-100">
        <div class="text-sm font-bold text-slate-900">${escapeHtml(m.name)}</div>
        <div class="flex flex-wrap items-center gap-1.5 mt-1.5">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-violet-50 text-violet-700">${escapeHtml(m.category)}</span>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700">${escapeHtml(mode)}</span>
          ${m.amc ? `<span class="text-[11px] text-slate-500">${escapeHtml(m.amc)}</span>` : ''}
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2.5">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Current Value</div>
          <div class="text-base font-bold text-slate-900 mt-0.5 tabular-nums">${fmtINR(val)}</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Total Returns</div>
          <div class="text-base font-bold mt-0.5 tabular-nums ${pnl >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${pnl >= 0 ? '+' : ''}${fmtINR(pnl)} <span class="text-[11px]">(${fmtPct(pnlPct)})</span></div>
        </div>
      </div>

      <div class="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5">
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Invested Amount</span><span class="font-semibold text-slate-900 tabular-nums">${fmtINR(inv)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Units Held</span><span class="font-semibold text-slate-900 tabular-nums">${Number(m.units || 0).toFixed(2)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Avg NAV / Current NAV</span><span class="font-semibold text-slate-900 tabular-nums">₹${Number(m.avgNav || 0).toFixed(2)} / ₹${Number(m.currentNav || 0).toFixed(2)}</span></div>
        ${m.sip > 0 ? `<div class="flex justify-between py-2.5"><span class="text-slate-500">Monthly SIP</span><span class="font-semibold text-violet-700 tabular-nums">${fmtINR(m.sip)}/mo</span></div>` : ''}
        ${m.lumpsum > 0 ? `<div class="flex justify-between py-2.5"><span class="text-slate-500">Lump Sum</span><span class="font-semibold text-amber-700 tabular-nums">${fmtINR(m.lumpsum)}</span></div>` : ''}
        ${m.startDate ? `<div class="flex justify-between py-2.5"><span class="text-slate-500">Start Date</span><span class="font-semibold text-slate-900">${escapeHtml(m.startDate)}</span></div>` : ''}
        ${m.folioNo ? `<div class="flex justify-between py-2.5"><span class="text-slate-500">Folio No.</span><span class="font-semibold text-slate-900">${escapeHtml(m.folioNo)}</span></div>` : ''}
        ${m.nominee ? `<div class="flex justify-between py-2.5"><span class="text-slate-500">Nominee</span><span class="font-semibold text-slate-900">${escapeHtml(m.nominee)}</span></div>` : ''}
      </div>

      <div class="grid grid-cols-2 gap-2.5 pt-1">
        <button type="button" id="mSheetEditMfBtn" class="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-semibold">Edit Details</button>
        <button type="button" id="mSheetDelMfBtn" class="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold">Delete Fund</button>
      </div>
    </div>
  `, () => {
    document.getElementById('mSheetEditMfBtn').addEventListener('click', () => openMfModal(m));
    document.getElementById('mSheetDelMfBtn').addEventListener('click', () => {
      state.mutualFunds = state.mutualFunds.filter(x => x.id !== m.id);
      state.isSample = false;
      crudDelete('mutual-funds', m.id);
      syncCurrentNetWorth();
      closeModal();
      renderAll();
      toast('Mutual fund removed');
    });
  });
}

function openAssetDetailSheet(assetId) {
  const a = (state.otherAssets || []).find(x => x.id === assetId);
  if (!a) return;
  const matVal = calcFdMaturity(a);
  const days = calcDaysToMaturity(a.maturityDate);
  const matLabel = days === null ? (a.tag || 'Open / Liquid') : days < 0 ? 'Matured' : `${a.maturityDate} (${days}d left)`;

  openModal('Account Details', `
    <div class="space-y-4 text-xs">
      <div class="pb-3 border-b border-slate-100">
        <div class="text-sm font-bold text-slate-900">${escapeHtml(a.name)}</div>
        <div class="flex flex-wrap items-center gap-1.5 mt-1.5">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700">${escapeHtml(a.type)}</span>
          ${a.institution ? `<span class="text-[11px] text-slate-500">${escapeHtml(a.institution)}</span>` : ''}
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2.5">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Current Value</div>
          <div class="text-base font-bold text-slate-900 mt-0.5 tabular-nums">${fmtINR(a.currentValue)}</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Maturity Est.</div>
          <div class="text-base font-bold text-emerald-700 mt-0.5 tabular-nums">${fmtINR(matVal)}</div>
        </div>
      </div>

      <div class="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5">
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Invested / Principal</span><span class="font-semibold text-slate-900 tabular-nums">${fmtINR(a.principal)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Interest Rate</span><span class="font-semibold text-slate-900 tabular-nums">${a.rate ? `${a.rate}% p.a.` : '—'}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Maturity / Status</span><span class="font-semibold text-slate-900">${escapeHtml(matLabel)}</span></div>
        ${a.startDate ? `<div class="flex justify-between py-2.5"><span class="text-slate-500">Start Date</span><span class="font-semibold text-slate-900">${escapeHtml(a.startDate)}</span></div>` : ''}
        ${a.folioNo ? `<div class="flex justify-between py-2.5"><span class="text-slate-500">Ref / Account No.</span><span class="font-semibold text-slate-900">${escapeHtml(a.folioNo)}</span></div>` : ''}
        ${a.nominee ? `<div class="flex justify-between py-2.5"><span class="text-slate-500">Nominee</span><span class="font-semibold text-slate-900">${escapeHtml(a.nominee)}</span></div>` : ''}
      </div>

      <div class="grid grid-cols-2 gap-2.5 pt-1">
        <button type="button" id="mSheetEditAssetBtn" class="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold">Edit Details</button>
        <button type="button" id="mSheetDelAssetBtn" class="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold">Delete Account</button>
      </div>
    </div>
  `, () => {
    document.getElementById('mSheetEditAssetBtn').addEventListener('click', () => openAssetModal(a));
    document.getElementById('mSheetDelAssetBtn').addEventListener('click', () => {
      state.otherAssets = state.otherAssets.filter(x => x.id !== a.id);
      state.isSample = false;
      crudDelete('other-assets', a.id);
      syncCurrentNetWorth();
      closeModal();
      renderAll();
      toast('Account removed');
    });
  });
}

function renderMobileGrowwLists() {
  // 1. Stocks
  const stList = getOrCreateMobileList('stocksTableBody', 'stocksMobileList');
  if (stList) {
    const q = (document.getElementById('stockSearch')?.value || '').trim().toLowerCase();
    const sf = document.getElementById('stockSectorFilter')?.value || 'ALL';
    const sigf = document.getElementById('stockSignalFilter')?.value || 'ALL';
    const filtered = calcAlignment(0, 2).rows.filter(s => {
      if (q && !s.symbol.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) return false;
      if (sf !== 'ALL' && s.sector !== sf) return false;
      if (sigf !== 'ALL' && s.signal !== sigf) return false;
      return true;
    });
    stList.innerHTML = filtered.length
      ? filtered.map(s => {
          const inv = s.qty * s.avgPrice;
          const gain = s.value - inv;
          const gainPct = inv > 0 ? (gain / inv) * 100 : 0;
          return `
            <button type="button" class="fs-mcard" data-open-stock-sheet="${s.id}">
              <div class="fs-mcard-left">
                <div class="fs-mcard-title">${escapeHtml(s.symbol)}</div>
                <div class="fs-mcard-sub">${escapeHtml(s.name)}</div>
              </div>
              <div class="fs-mcard-right">
                <div class="fs-mcard-val">${fmtINR(s.value)}</div>
                <div class="fs-mcard-pnl ${gain >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${fmtPct(gainPct)}</div>
              </div>
            </button>
          `;
        }).join('')
      : `<div class="p-6 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">No stocks found.</div>`;
    stList.querySelectorAll('[data-open-stock-sheet]').forEach(btn => {
      btn.addEventListener('click', () => openStockDetailSheet(btn.dataset.openStockSheet));
    });
  }

  // 2. Mutual Funds
  const mfList = getOrCreateMobileList('mfTableBody', 'mfMobileList');
  if (mfList) {
    const catFilter = document.getElementById('mfCategoryFilter')?.value || 'ALL';
    const filtered = state.mutualFunds.filter(m => catFilter === 'ALL' || m.category === catFilter);
    mfList.innerHTML = filtered.length
      ? filtered.map(m => {
          const inv = m.units * m.avgNav;
          const val = m.units * m.currentNav;
          const gain = val - inv;
          const gainPct = inv > 0 ? (gain / inv) * 100 : 0;
          return `
            <button type="button" class="fs-mcard" data-open-mf-sheet="${m.id}">
              <div class="fs-mcard-left">
                <div class="fs-mcard-title">${escapeHtml(m.name)}</div>
                <div class="fs-mcard-sub">${escapeHtml(m.category)}${m.sip > 0 ? ` · SIP ${fmtINR(m.sip)}/mo` : ''}</div>
              </div>
              <div class="fs-mcard-right">
                <div class="fs-mcard-val">${fmtINR(val)}</div>
                <div class="fs-mcard-pnl ${gain >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${fmtPct(gainPct)}</div>
              </div>
            </button>
          `;
        }).join('')
      : `<div class="p-6 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">No mutual funds found.</div>`;
    mfList.querySelectorAll('[data-open-mf-sheet]').forEach(btn => {
      btn.addEventListener('click', () => openMfDetailSheet(btn.dataset.openMfSheet));
    });
  }

  // 3. Assets / Accounts
  const oaList = getOrCreateMobileList('assetsTableBody', 'assetsMobileList');
  if (oaList) {
    const filtered = state.otherAssets.filter(a => currentAssetFilter === 'ALL' || a.type === currentAssetFilter);
    oaList.innerHTML = filtered.length
      ? filtered.map(a => `
          <button type="button" class="fs-mcard" data-open-asset-sheet="${a.id}">
            <div class="fs-mcard-left">
              <div class="fs-mcard-title">${escapeHtml(a.name)}</div>
              <div class="fs-mcard-sub">${escapeHtml(a.type)}${a.institution ? ` · ${escapeHtml(a.institution)}` : ''}</div>
            </div>
            <div class="fs-mcard-right">
              <div class="fs-mcard-val">${fmtINR(a.currentValue)}</div>
              <div class="fs-mcard-pnl text-slate-500">${a.rate ? `${a.rate}% p.a.` : 'Tap for details'}</div>
            </div>
          </button>
        `).join('')
      : `<div class="p-6 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">No accounts found.</div>`;
    oaList.querySelectorAll('[data-open-asset-sheet]').forEach(btn => {
      btn.addEventListener('click', () => openAssetDetailSheet(btn.dataset.openAssetSheet));
    });
  }
}

const _origRenderAllGroww = renderAll;
renderAll = function() {
  _origRenderAllGroww();
  renderMobileGrowwLists();
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    injectGrowwMobileStyles();
    renderMobileGrowwLists();
  });
} else {
  injectGrowwMobileStyles();
  renderMobileGrowwLists();
}

// =========================================================================
// EXTENDED GROWW-STYLE MOBILE APP VIEW + RESPONSIVE FONTS & DATE PICKERS
// Covers: Insurance, Liabilities/Loans, Income Strategies, Journal, Alignment,
//         plus mobile-friendly typography & native date/month pickers.
// =========================================================================
function injectExtendedMobileStyles() {
  if (document.getElementById('fsExtendedMobileStyles')) return;
  const style = document.createElement('style');
  style.id = 'fsExtendedMobileStyles';
  style.textContent = `
    @media (max-width: 768px) {
      /* Hide wide multi-column tables on mobile for sections with card lists */
      #tab-ins .overflow-x-auto,
      #tab-insurance .overflow-x-auto,
      #tab-liab .overflow-x-auto,
      #tab-liabilities .overflow-x-auto,
      #tab-income .overflow-x-auto,
      #tab-journal .overflow-x-auto,
      #tab-align .overflow-x-auto {
        display: none !important;
      }

      /* Responsive typography across headings, labels, badges */
      h1, h2, h3 {
        line-height: 1.25 !important;
      }
      .text-3xl { font-size: 1.4rem !important; line-height: 1.8rem !important; }
      .text-2xl { font-size: 1.2rem !important; line-height: 1.6rem !important; }
      .text-xl  { font-size: 1.05rem !important; line-height: 1.4rem !important; }
      .text-lg  { font-size: 0.95rem !important; line-height: 1.35rem !important; }

      /* Mobile-friendly native date & month pickers (no overflow, easy tap) */
      input[type="date"],
      input[type="month"] {
        width: 100% !important;
        max-width: 100% !important;
        min-height: 42px !important;
        font-size: 16px !important;
        padding: 0.5rem 0.7rem !important;
        -webkit-appearance: none;
        appearance: none;
        box-sizing: border-box !important;
        background-color: #ffffff;
      }
      input[type="date"]::-webkit-date-and-time-value,
      input[type="month"]::-webkit-date-and-time-value {
        text-align: left;
      }

      /* Ensure Goals cards & filter rows stack comfortably on mobile */
      #goalsCardsGrid {
        grid-template-columns: 1fr !important;
        gap: 0.75rem !important;
      }
      #goalsCardsGrid .card {
        padding: 0.875rem !important;
      }
      #goalsCardsGrid .grid-cols-3 {
        gap: 0.4rem !important;
      }
      #goalsCardsGrid .grid-cols-3 > div {
        font-size: 0.68rem !important;
      }
      #incomeSimMonth {
        width: 100% !important;
      }
    }

    @media (max-width: 480px) {
      .fs-mcard {
        padding: 0.75rem 0.85rem !important;
        border-radius: 0.75rem !important;
      }
      .fs-mcard-title { font-size: 0.82rem !important; }
      .fs-mcard-val   { font-size: 0.82rem !important; }
      .fs-mcard-sub,
      .fs-mcard-pnl   { font-size: 0.68rem !important; }
    }
  `;
  document.head.appendChild(style);
}

// --- Detail Sheets ---
function openInsDetailSheet(insId) {
  const p = (state.insurances || []).find(x => x.id === insId);
  if (!p) return;
  const annual = (Number(p.monthlyPremium) || 0) * 12;
  openModal('Policy Details', `
    <div class="space-y-4 text-xs">
      <div class="pb-3 border-b border-slate-100">
        <div class="text-sm font-bold text-slate-900">${escapeHtml(p.name)}</div>
        <div class="flex flex-wrap items-center gap-1.5 mt-1.5">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700">${escapeHtml(p.type)}</span>
          ${p.policyNo ? `<span class="text-[11px] text-slate-500">#${escapeHtml(p.policyNo)}</span>` : ''}
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2.5">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Monthly Premium</div>
          <div class="text-base font-bold text-slate-900 mt-0.5 tabular-nums">${fmtINR(p.monthlyPremium)}</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Annual Premium</div>
          <div class="text-base font-bold text-indigo-700 mt-0.5 tabular-nums">${fmtINR(annual)}</div>
        </div>
      </div>
      <div class="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5">
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Holder</span><span class="font-semibold text-slate-900">${escapeHtml(p.holder || 'Self')}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Member Covered</span><span class="font-semibold text-slate-900">${escapeHtml(p.member || '—')}</span></div>
        ${p.purchaseDate ? `<div class="flex justify-between py-2.5"><span class="text-slate-500">Purchase Date</span><span class="font-semibold text-slate-900">${escapeHtml(p.purchaseDate)}</span></div>` : ''}
        ${p.nominee ? `<div class="flex justify-between py-2.5"><span class="text-slate-500">Nominee</span><span class="font-semibold text-slate-900">${escapeHtml(p.nominee)}</span></div>` : ''}
      </div>
      <div class="grid grid-cols-2 gap-2.5 pt-1">
        <button type="button" id="mSheetEditInsBtn" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Edit Policy</button>
        <button type="button" id="mSheetDelInsBtn" class="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold">Delete Policy</button>
      </div>
    </div>
  `, () => {
    document.getElementById('mSheetEditInsBtn').addEventListener('click', () => openInsModal(p));
    document.getElementById('mSheetDelInsBtn').addEventListener('click', () => {
      state.insurances = (state.insurances || []).filter(x => x.id !== p.id);
      state.isSample = false;
      crudDelete('insurances', p.id);
      closeModal(); renderInsurance(); toast('Policy removed');
    });
  });
}

function openLiabDetailSheet(liabId) {
  const l = (state.liabilities || []).find(x => x.id === liabId);
  if (!l) return;
  const annInt = (Number(l.outstanding) || 0) * ((Number(l.rate) || 0) / 100);
  const paidPct = l.principal > 0 ? Math.max(0, Math.min(100, ((l.principal - l.outstanding) / l.principal) * 100)) : 0;
  openModal('Loan Details', `
    <div class="space-y-4 text-xs">
      <div class="pb-3 border-b border-slate-100">
        <div class="text-sm font-bold text-slate-900">${escapeHtml(l.name)}</div>
        <div class="flex flex-wrap items-center gap-1.5 mt-1.5">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700">${escapeHtml(l.type)}</span>
          ${l.lender ? `<span class="text-[11px] text-slate-500">${escapeHtml(l.lender)}</span>` : ''}
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2.5">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Outstanding</div>
          <div class="text-base font-bold text-rose-600 mt-0.5 tabular-nums">${fmtINR(l.outstanding)}</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Monthly EMI</div>
          <div class="text-base font-bold text-slate-900 mt-0.5 tabular-nums">${fmtINR(l.emi)}</div>
        </div>
      </div>
      <div class="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5">
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Original Principal</span><span class="font-semibold text-slate-900 tabular-nums">${fmtINR(l.principal)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Interest Rate</span><span class="font-semibold text-slate-900 tabular-nums">${Number(l.rate || 0).toFixed(2)}% p.a.</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Est. Annual Interest</span><span class="font-semibold text-amber-700 tabular-nums">${fmtINR(annInt)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Months Left</span><span class="font-semibold text-slate-900 tabular-nums">${l.remainingMonths || 0} mo</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Paid Off</span><span class="font-semibold text-emerald-700 tabular-nums">${paidPct.toFixed(0)}%</span></div>
      </div>
      <div class="grid grid-cols-2 gap-2.5 pt-1">
        <button type="button" id="mSheetEditLiabBtn" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Edit Loan</button>
        <button type="button" id="mSheetDelLiabBtn" class="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold">Delete Loan</button>
      </div>
    </div>
  `, () => {
    document.getElementById('mSheetEditLiabBtn').addEventListener('click', () => openLiabModal(l));
    document.getElementById('mSheetDelLiabBtn').addEventListener('click', () => {
      state.liabilities = (state.liabilities || []).filter(x => x.id !== l.id);
      state.isSample = false;
      crudDelete('liabilities', l.id);
      syncCurrentNetWorth();
      closeModal(); renderAll(); toast('Loan removed');
    });
  });
}

function openStrategyDetailSheet(stratId) {
  const st = (state.incomeStrategies || []).find(x => x.id === stratId);
  if (!st) return;
  const inc = Number(st.monthlyIncome) || 0;
  openModal('Strategy Details', `
    <div class="space-y-4 text-xs">
      <div class="pb-3 border-b border-slate-100">
        <div class="text-sm font-bold text-slate-900">${escapeHtml(st.name)}</div>
        <div class="text-[11px] text-slate-500 mt-0.5">Effective from ${escapeHtml(st.effectiveFrom)}</div>
      </div>
      <div class="grid grid-cols-2 gap-2.5">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-[10px] uppercase font-semibold text-slate-500">Monthly Income</div>
          <div class="text-base font-bold text-slate-900 mt-0.5 tabular-nums">${fmtINR(inc)}</div>
        </div>
        <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-100">
          <div class="text-[10px] uppercase font-semibold text-emerald-700">Invest Target</div>
          <div class="text-base font-bold text-emerald-700 mt-0.5 tabular-nums">${fmtINR(inc * (Number(st.investPct) || 0) / 100)}</div>
        </div>
      </div>
      <div class="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5">
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Expenses (${st.expensePct}%)</span><span class="font-semibold text-rose-600 tabular-nums">${fmtINR(inc * (Number(st.expensePct) || 0) / 100)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Save / Buffer (${st.savePct}%)</span><span class="font-semibold text-amber-600 tabular-nums">${fmtINR(inc * (Number(st.savePct) || 0) / 100)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Invest (${st.investPct}%)</span><span class="font-semibold text-emerald-600 tabular-nums">${fmtINR(inc * (Number(st.investPct) || 0) / 100)}</span></div>
        ${st.notes ? `<div class="py-2.5 text-slate-600">${escapeHtml(st.notes)}</div>` : ''}
      </div>
      <div class="grid grid-cols-2 gap-2.5 pt-1">
        <button type="button" id="mSheetEditStratBtn" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Edit Strategy</button>
        <button type="button" id="mSheetDelStratBtn" class="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold">Delete</button>
      </div>
    </div>
  `, () => {
    document.getElementById('mSheetEditStratBtn').addEventListener('click', () => openStrategyModal(st));
    document.getElementById('mSheetDelStratBtn').addEventListener('click', () => {
      state.incomeStrategies = (state.incomeStrategies || []).filter(x => x.id !== st.id);
      state.isSample = false;
      try { localStorage.removeItem('foliosync_strategies_cache_v1'); } catch (err) {}
      crudDelete('income-strategies', st.id);
      closeModal(); renderAll(); toast('Strategy removed');
    });
  });
}

function openJournalDetailSheet(jId) {
  const j = (state.journal || []).find(x => x.id === jId);
  if (!j) return;
  openModal('Transaction Details', `
    <div class="space-y-3 text-xs">
      <div class="pb-3 border-b border-slate-100 flex items-center justify-between">
        <div>
          <div class="text-sm font-bold text-slate-900">${escapeHtml(j.asset)}</div>
          <div class="text-[11px] text-slate-500">${escapeHtml(j.date)}</div>
        </div>
        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">${escapeHtml(j.action)}</span>
      </div>
      <div class="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5">
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Quantity</span><span class="font-semibold text-slate-900 tabular-nums">${j.qty}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Price</span><span class="font-semibold text-slate-900 tabular-nums">${fmtINR(j.price, true)}</span></div>
        <div class="flex justify-between py-2.5"><span class="text-slate-500">Total Amount</span><span class="font-bold text-slate-900 tabular-nums">${fmtINR(j.total)}</span></div>
        ${j.notes ? `<div class="py-2.5 text-slate-600">${escapeHtml(j.notes)}</div>` : ''}
      </div>
      <button type="button" onclick="closeModal()" class="w-full py-2.5 rounded-xl bg-slate-900 text-white font-semibold">Close</button>
    </div>
  `);
}

function renderExtendedMobileLists() {
  // 1. Insurance Policies
  const insList = getOrCreateMobileList('insTableBody', 'insMobileList');
  if (insList) {
    const items = state.insurances || [];
    insList.innerHTML = items.length
      ? items.map(p => `
          <button type="button" class="fs-mcard" data-open-ins-sheet="${p.id}">
            <div class="fs-mcard-left">
              <div class="fs-mcard-title">${escapeHtml(p.name)}</div>
              <div class="fs-mcard-sub">${escapeHtml(p.type)} · ${escapeHtml(p.holder || 'Self')}</div>
            </div>
            <div class="fs-mcard-right">
              <div class="fs-mcard-val">${fmtINR(p.monthlyPremium)}/mo</div>
              <div class="fs-mcard-pnl text-slate-500">${fmtINR((Number(p.monthlyPremium) || 0) * 12)}/yr</div>
            </div>
          </button>
        `).join('')
      : `<div class="p-6 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">No insurance policies added yet.</div>`;
    insList.querySelectorAll('[data-open-ins-sheet]').forEach(btn => {
      btn.addEventListener('click', () => openInsDetailSheet(btn.dataset.openInsSheet));
    });
  }

  // 2. Liabilities & Loans
  const liabList = getOrCreateMobileList('liabTableBody', 'liabMobileList');
  if (liabList) {
    const filtered = (state.liabilities || []).filter(l => currentLiabFilter === 'ALL' || l.type === currentLiabFilter);
    liabList.innerHTML = filtered.length
      ? filtered.map(l => `
          <button type="button" class="fs-mcard" data-open-liab-sheet="${l.id}">
            <div class="fs-mcard-left">
              <div class="fs-mcard-title">${escapeHtml(l.name)}</div>
              <div class="fs-mcard-sub">${escapeHtml(l.type)}${l.lender ? ` · ${escapeHtml(l.lender)}` : ''}</div>
            </div>
            <div class="fs-mcard-right">
              <div class="fs-mcard-val text-rose-600">${fmtINR(l.outstanding)}</div>
              <div class="fs-mcard-pnl text-slate-500">EMI ${fmtINR(l.emi)}</div>
            </div>
          </button>
        `).join('')
      : `<div class="p-6 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">No loans tracked.</div>`;
    liabList.querySelectorAll('[data-open-liab-sheet]').forEach(btn => {
      btn.addEventListener('click', () => openLiabDetailSheet(btn.dataset.openLiabSheet));
    });
  }

  // 3. Income Strategy Timeline
  const stratList = getOrCreateMobileList('strategiesTableBody', 'strategiesMobileList');
  if (stratList) {
    const sorted = [...(state.incomeStrategies || [])].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    stratList.innerHTML = sorted.length
      ? sorted.map(st => {
          const invT = (Number(st.monthlyIncome) || 0) * (Number(st.investPct) || 0) / 100;
          return `
            <button type="button" class="fs-mcard" data-open-strat-sheet="${st.id}">
              <div class="fs-mcard-left">
                <div class="fs-mcard-title">${escapeHtml(st.name)}</div>
                <div class="fs-mcard-sub">From ${escapeHtml(st.effectiveFrom)} · ${st.expensePct}/${st.savePct}/${st.investPct}</div>
              </div>
              <div class="fs-mcard-right">
                <div class="fs-mcard-val">${fmtINR(st.monthlyIncome)}</div>
                <div class="fs-mcard-pnl text-emerald-600">Invest ${fmtINR(invT)}</div>
              </div>
            </button>
          `;
        }).join('')
      : `<div class="p-6 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">No strategies scheduled yet.</div>`;
    stratList.querySelectorAll('[data-open-strat-sheet]').forEach(btn => {
      btn.addEventListener('click', () => openStrategyDetailSheet(btn.dataset.openStratSheet));
    });
  }

  // 4. Transaction Journal
  const jList = getOrCreateMobileList('journalTableBody', 'journalMobileList');
  if (jList) {
    const items = state.journal || [];
    jList.innerHTML = items.length
      ? items.map(j => `
          <button type="button" class="fs-mcard" data-open-journal-sheet="${j.id}">
            <div class="fs-mcard-left">
              <div class="fs-mcard-title">${escapeHtml(j.asset)}</div>
              <div class="fs-mcard-sub">${escapeHtml(j.action)} · ${escapeHtml(j.date)}</div>
            </div>
            <div class="fs-mcard-right">
              <div class="fs-mcard-val">${fmtINR(j.total)}</div>
              <div class="fs-mcard-pnl text-slate-500">Qty ${j.qty}</div>
            </div>
          </button>
        `).join('')
      : `<div class="p-6 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">No transactions recorded yet.</div>`;
    jList.querySelectorAll('[data-open-journal-sheet]').forEach(btn => {
      btn.addEventListener('click', () => openJournalDetailSheet(btn.dataset.openJournalSheet));
    });
  }

  // 5. Buy / Sell Alignment
  const alignList = getOrCreateMobileList('alignTableBody', 'alignMobileList');
  if (alignList) {
    const newCash = Number(document.getElementById('alignNewCash')?.value) || 0;
    const tol = Number(document.getElementById('alignTolerance')?.value) || 2;
    const rows = calcAlignment(newCash, tol).rows;
    alignList.innerHTML = rows.length
      ? rows.map(r => {
          const sigCls = r.signal === 'BUY' ? 'text-emerald-600' : r.signal === 'SELL' ? 'text-rose-600' : 'text-slate-500';
          return `
            <button type="button" class="fs-mcard" data-open-align-sheet="${r.id}">
              <div class="fs-mcard-left">
                <div class="fs-mcard-title">${escapeHtml(r.symbol)}</div>
                <div class="fs-mcard-sub">Cur ${r.currentWeight.toFixed(1)}% · Tgt ${r.targetWeight.toFixed(1)}%</div>
              </div>
              <div class="fs-mcard-right">
                <div class="fs-mcard-val ${sigCls}">${r.signal}${r.sharesToTrade ? ` ${r.sharesToTrade > 0 ? '+' : ''}${r.sharesToTrade}` : ''}</div>
                <div class="fs-mcard-pnl text-slate-500">${r.orderValue > 0 ? fmtINR(r.orderValue) : 'On target'}</div>
              </div>
            </button>
          `;
        }).join('')
      : `<div class="p-6 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">Add stocks to view alignment signals.</div>`;
    alignList.querySelectorAll('[data-open-align-sheet]').forEach(btn => {
      btn.addEventListener('click', () => openStockDetailSheet(btn.dataset.openAlignSheet));
    });
  }
}

const _origRenderAllExt = renderAll;
renderAll = function() {
  _origRenderAllExt();
  renderExtendedMobileLists();
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    injectExtendedMobileStyles();
    renderExtendedMobileLists();
  });
} else {
  injectExtendedMobileStyles();
  renderExtendedMobileLists();
}

// =========================================================================
// ALPHABETICAL NAME SORTING WITH SMALL ARROW ICON (A→Z / Z→A)
// Covers: Stocks, Mutual Funds, Accounts & Assets, Goals, Insurance,
//         Liabilities/Loans, Income Strategies, and Buy/Sell Alignment
// Works on both desktop tables and Groww-style mobile card lists.
// =========================================================================
const FS_SORT_KEY = 'foliosync_name_sort_dirs_v1';
const FS_SORT_SECTIONS = [
  { key: 'stocks',      tabId: 'tab-stocks',      tbodyId: 'stocksTableBody',     mobileId: 'stocksMobileList',     label: 'Name' },
  { key: 'mf',          tabId: 'tab-mf',          tbodyId: 'mfTableBody',         mobileId: 'mfMobileList',         label: 'Fund Name' },
  { key: 'assets',      tabId: 'tab-assets',      tbodyId: 'assetsTableBody',     mobileId: 'assetsMobileList',     label: 'Account' },
  { key: 'goals',       tabId: 'tab-goals',       gridId:  'goalsCardsGrid',                                        label: 'Goal Name' },
  { key: 'insurance',   tabId: 'tab-insurance',   tbodyId: 'insTableBody',        mobileId: 'insMobileList',        label: 'Policy Name' },
  { key: 'liabilities', tabId: 'tab-liabilities', tbodyId: 'liabTableBody',       mobileId: 'liabMobileList',       label: 'Loan Name' },
  { key: 'income',      tabId: 'tab-income',      tbodyId: 'strategiesTableBody', mobileId: 'strategiesMobileList', label: 'Strategy' },
  { key: 'align',       tabId: 'tab-align',       tbodyId: 'alignTableBody',      mobileId: 'alignMobileList',      label: 'Symbol' }
];

function getSortDirs() {
  const defaults = {};
  FS_SORT_SECTIONS.forEach(s => { defaults[s.key] = 'asc'; });
  try {
    const raw = localStorage.getItem(FS_SORT_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch (e) {
    return defaults;
  }
}

function setSortDir(sectionKey, dir) {
  const map = getSortDirs();
  map[sectionKey] = dir;
  try { localStorage.setItem(FS_SORT_KEY, JSON.stringify(map)); } catch (e) {}
}

function injectNameSortStyles() {
  if (document.getElementById('fsNameSortStyles')) return;
  const style = document.createElement('style');
  style.id = 'fsNameSortStyles';
  style.textContent = `
    .fs-sort-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      padding: 0.25rem 0.55rem;
      border-radius: 0.5rem;
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      color: #334155;
      font-size: 0.7rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s, color 0.15s;
      white-space: nowrap;
      line-height: 1.2;
    }
    .fs-sort-btn:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
      color: #0f172a;
    }
    .fs-sort-arrow {
      display: inline-block;
      font-size: 0.72rem;
      line-height: 1;
      color: #4f46e5;
      transition: transform 0.18s ease;
    }
    .fs-sort-bar {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      margin-bottom: 0.45rem;
    }
    th.fs-sortable-th {
      cursor: pointer;
      user-select: none;
    }
    th.fs-sortable-th:hover {
      color: #0f172a;
    }
  `;
  document.head.appendChild(style);
}

function getRowSortText(el) {
  const titleEl = el.querySelector('.fs-mcard-title, .font-bold, h3');
  return (titleEl ? titleEl.textContent : el.textContent || '').trim().toLowerCase();
}

function sortDomChildrenByName(container, selector, dir) {
  if (!container) return;
  const items = Array.from(container.querySelectorAll(selector));
  if (items.length <= 1) return;
  items.sort((a, b) => {
    const cmp = getRowSortText(a).localeCompare(getRowSortText(b), undefined, { numeric: true, sensitivity: 'base' });
    return dir === 'desc' ? -cmp : cmp;
  });
  items.forEach(item => container.appendChild(item));
}

function updateSortButtonsUI() {
  const dirs = getSortDirs();
  FS_SORT_SECTIONS.forEach(sec => {
    const dir = dirs[sec.key] || 'asc';
    const arrow = dir === 'desc' ? '↓' : '↑';
    const labelText = dir === 'desc' ? 'Z–A' : 'A–Z';

    const btn = document.getElementById(`fsSortBtn_${sec.key}`);
    if (btn) {
      btn.innerHTML = `<span>${sec.label}: ${labelText}</span><span class="fs-sort-arrow" aria-hidden="true">${arrow}</span>`;
      btn.setAttribute('aria-label', `Sort ${sec.label} ${dir === 'desc' ? 'ascending' : 'descending'}`);
    }

    const thArrow = document.getElementById(`fsThArrow_${sec.key}`);
    if (thArrow) {
      thArrow.textContent = arrow;
    }
  });
}

function applyAllNameSorts() {
  const dirs = getSortDirs();
  FS_SORT_SECTIONS.forEach(sec => {
    const dir = dirs[sec.key] || 'asc';

    // Desktop table tbody
    if (sec.tbodyId) {
      const tbody = document.getElementById(sec.tbodyId);
      if (tbody) {
        const rows = tbody.querySelectorAll('tr');
        // Skip empty-state single colspan rows
        if (rows.length > 1) {
          sortDomChildrenByName(tbody, ':scope > tr', dir);
        }
      }
      // Make first column header clickable with small arrow indicator
      const table = tbody ? tbody.closest('table') : null;
      const firstTh = table ? table.querySelector('thead th') : null;
      if (firstTh && !firstTh.dataset.fsSortBound) {
        firstTh.dataset.fsSortBound = '1';
        firstTh.classList.add('fs-sortable-th');
        const span = document.createElement('span');
        span.id = `fsThArrow_${sec.key}`;
        span.className = 'fs-sort-arrow ml-1';
        span.textContent = dir === 'desc' ? '↓' : '↑';
        firstTh.appendChild(span);
        firstTh.addEventListener('click', () => toggleSectionSort(sec.key));
      }
    }

    // Groww-style mobile card list
    if (sec.mobileId) {
      const mList = document.getElementById(sec.mobileId);
      if (mList) {
        sortDomChildrenByName(mList, ':scope > button.fs-mcard', dir);
      }
    }

    // Goals card grid
    if (sec.gridId) {
      const grid = document.getElementById(sec.gridId);
      if (grid) {
        sortDomChildrenByName(grid, ':scope > .card', dir);
      }
    }
  });

  ensureSectionSortButtons();
  updateSortButtonsUI();
}

function ensureSectionSortButtons() {
  FS_SORT_SECTIONS.forEach(sec => {
    if (document.getElementById(`fsSortBar_${sec.key}`)) return;
    let target = null;
    if (sec.mobileId) {
      const mList = document.getElementById(sec.mobileId);
      if (mList && mList.parentElement) target = mList;
    } else if (sec.gridId) {
      const grid = document.getElementById(sec.gridId);
      if (grid && grid.parentElement) target = grid;
    }
    if (!target || !target.parentElement) return;

    const bar = document.createElement('div');
    bar.id = `fsSortBar_${sec.key}`;
    bar.className = 'fs-sort-bar';
    const btn = document.createElement('button');
    btn.id = `fsSortBtn_${sec.key}`;
    btn.type = 'button';
    btn.className = 'fs-sort-btn';
    btn.addEventListener('click', () => toggleSectionSort(sec.key));
    bar.appendChild(btn);

    // Place right before the table's scroll container or the grid
    const anchor = sec.tbodyId
      ? (document.getElementById(sec.tbodyId)?.closest('.overflow-x-auto') || target)
      : target;
    anchor.parentElement.insertBefore(bar, anchor);
  });
}

function toggleSectionSort(sectionKey) {
  const dirs = getSortDirs();
  const next = dirs[sectionKey] === 'asc' ? 'desc' : 'asc';
  setSortDir(sectionKey, next);
  applyAllNameSorts();
}

const _origRenderAllSort = renderAll;
renderAll = function() {
  _origRenderAllSort();
  applyAllNameSorts();
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    injectNameSortStyles();
    applyAllNameSorts();
  });
} else {
  injectNameSortStyles();
  applyAllNameSorts();
}

// =========================================================================
// MOBILE POLISH PATCH:
// 1. Password visibility eye-toggle on ALL password inputs (Sign-In / Login / Change Password)
// 2. Compact mobile modal sizing (fixes Mutual Fund & form modal overflow),
//    tighter mobile font sizes, input fields, and placeholder values.
// =========================================================================
function injectMobilePolishStyles() {
  if (document.getElementById('fsMobilePolishStyles')) return;
  const style = document.createElement('style');
  style.id = 'fsMobilePolishStyles';
  style.textContent = `
    /* Password visibility toggle wrapper */
    .fs-pw-wrap {
      position: relative;
      display: flex;
      align-items: center;
      width: 100%;
    }
    .fs-pw-wrap > input {
      padding-right: 2.5rem !important;
      width: 100%;
    }
    .fs-pw-toggle {
      position: absolute;
      right: 0.5rem;
      top: 50%;
      transform: translateY(-50%);
      background: transparent;
      border: 0;
      padding: 0.25rem;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: #64748b;
      cursor: pointer;
      border-radius: 0.375rem;
      line-height: 1;
    }
    .fs-pw-toggle:hover,
    .fs-pw-toggle:active {
      color: #0f172a;
      background: rgba(15, 23, 42, 0.05);
    }

    @media (max-width: 768px) {
      /* Compact modals so Mutual Fund & other forms never break/overflow */
      #modalOverlay {
        padding: 0.5rem !important;
        align-items: flex-end !important;
      }
      #modalOverlay > div {
        width: 100% !important;
        max-width: 100% !important;
        max-height: 86vh !important;
        margin: 0 !important;
        border-radius: 1rem 1rem 0.5rem 0.5rem !important;
        overflow-y: auto !important;
        -webkit-overflow-scrolling: touch;
      }
      #modalTitle {
        font-size: 0.9rem !important;
        line-height: 1.25rem !important;
      }
      #modalBody {
        padding: 0.75rem !important;
        font-size: 0.72rem !important;
      }
      /* Stack 2-col grids cleanly inside narrow modals where needed */
      #modalBody form .grid-cols-2,
      #modalBody form .grid-cols-3 {
        gap: 0.45rem !important;
      }
      #modalBody form label {
        font-size: 0.68rem !important;
        margin-bottom: 0.2rem !important;
      }
      #modalBody form input,
      #modalBody form select,
      #modalBody form textarea,
      #authModal input,
      #loginModal input {
        font-size: 0.78rem !important;
        padding: 0.42rem 0.55rem !important;
        min-height: 36px !important;
        border-radius: 0.5rem !important;
      }
      #modalBody form input[type="checkbox"],
      #modalBody form input[type="radio"] {
        min-height: auto !important;
        padding: 0 !important;
        width: 0.95rem !important;
        height: 0.95rem !important;
      }
      #modalBody form input::placeholder,
      #modalBody form textarea::placeholder,
      input::placeholder {
        font-size: 0.7rem !important;
        color: #94a3b8;
      }
      /* Compact date/month inputs inside mobile modals */
      #modalBody form input[type="date"],
      #modalBody form input[type="month"] {
        min-height: 36px !important;
        font-size: 0.75rem !important;
        padding: 0.35rem 0.5rem !important;
      }
      /* Compact buttons inside modals */
      #modalBody button {
        font-size: 0.72rem !important;
        padding: 0.45rem 0.75rem !important;
      }
      /* Compact AMFI search row in Mutual Fund modal */
      #mfFindSchemeBtn {
        padding: 0.42rem 0.65rem !important;
        font-size: 0.7rem !important;
      }
    }
  `;
  document.head.appendChild(style);
}

function attachPasswordToggles(root = document) {
  const inputs = root.querySelectorAll('input[type="password"]');
  inputs.forEach(inp => {
    if (inp.dataset.fsPwBound) return;
    inp.dataset.fsPwBound = '1';

    const wrap = document.createElement('div');
    wrap.className = 'fs-pw-wrap';
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fs-pw-toggle';
    btn.setAttribute('aria-label', 'Show password');
    btn.title = 'Show / hide password';
    const eyeSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>';
    const eyeOffSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';
    btn.innerHTML = eyeSvg;

    btn.addEventListener('click', () => {
      const showing = inp.type === 'text';
      inp.type = showing ? 'password' : 'text';
      btn.innerHTML = showing ? eyeSvg : eyeOffSvg;
      btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      inp.focus();
    });

    wrap.appendChild(btn);
  });
}

// Observe DOM so dynamically rendered Sign-In, Register & Change Password modals get the eye toggle automatically
function initPasswordToggleObserver() {
  attachPasswordToggles(document);
  if (window.__fsPwObserver) return;
  window.__fsPwObserver = new MutationObserver(mutations => {
    for (const m of mutations) {
      if (m.addedNodes && m.addedNodes.length) {
        attachPasswordToggles(document);
        break;
      }
    }
  });
  window.__fsPwObserver.observe(document.body, { childList: true, subtree: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    injectMobilePolishStyles();
    initPasswordToggleObserver();
  });
} else {
  injectMobilePolishStyles();
  initPasswordToggleObserver();
}

// =========================================================================
// FINAL MOBILE & UX POLISH PATCH:
// 1. Overview "Rebalance" link stays in Overview/Portfolio instead of forcing Buy/Sell stock alignment
// 2. Remove top Custom / Sync / Your Portfolio pills cleanly
// 3. Fix mobile modal height (dvh + safe-area padding) so mobile browser bars never clip bottom buttons
// 4. Smooth, comfortable mobile font sizes & placeholder sizing
// =========================================================================
function injectFinalMobileModalFix() {
  if (document.getElementById('fsFinalMobileModalFix')) return;
  const style = document.createElement('style');
  style.id = 'fsFinalMobileModalFix';
  style.textContent = `
    /* Hide any remaining sync / custom / portfolio status pills in the header */
    #dataModeBadge, #mobileModeBadge, #directSyncStatus, #syncStatusBadge, .js-sync-pill {
      display: none !important;
    }

    @media (max-width: 768px) {
      /* Proper mobile modal height using dvh so browser bottom/top bars never clip content */
      #modalOverlay {
        height: 100dvh !important;
        max-height: 100dvh !important;
        padding: 0.75rem 0.65rem calc(0.75rem + env(safe-area-inset-bottom, 0px)) !important;
        align-items: center !important;
        justify-content: center !important;
        box-sizing: border-box !important;
      }
      #modalOverlay > div {
        width: 100% !important;
        max-width: 100% !important;
        max-height: calc(100dvh - 2.5rem - env(safe-area-inset-bottom, 0px)) !important;
        display: flex !important;
        flex-direction: column !important;
        border-radius: 1rem !important;
        overflow: hidden !important;
        margin: 0 !important;
      }
      #modalOverlay > div > div:first-child {
        flex-shrink: 0 !important;
        padding: 0.7rem 0.9rem !important;
      }
      #modalBody {
        flex: 1 1 auto !important;
        overflow-y: auto !important;
        -webkit-overflow-scrolling: touch !important;
        padding: 0.75rem 0.9rem 1rem !important;
        font-size: 0.72rem !important;
      }

      /* Smooth, easy-on-the-eye compact fonts in modals */
      #modalTitle {
        font-size: 0.92rem !important;
        font-weight: 700 !important;
      }
      #modalBody .text-sm { font-size: 0.78rem !important; line-height: 1.1rem !important; }
      #modalBody .text-xs { font-size: 0.7rem !important; line-height: 1rem !important; }
      #modalBody form label {
        font-size: 0.68rem !important;
        font-weight: 600 !important;
      }
      #modalBody form input,
      #modalBody form select,
      #modalBody form textarea {
        font-size: 0.76rem !important;
        padding: 0.4rem 0.55rem !important;
        min-height: 36px !important;
        line-height: 1.2 !important;
      }
      #modalBody form input::placeholder {
        font-size: 0.68rem !important;
      }
      /* Prevent Purchase Date field from clipping dd/mm/yyyy on narrow phones */
      #modalBody form input[type="date"] {
        font-size: 0.72rem !important;
        padding: 0.35rem 0.45rem !important;
        min-width: 0 !important;
      }
    }
  `;
  document.head.appendChild(style);
}

function cleanupHeaderPillsAndRebalanceLink() {
  // 1. Remove any stray top pills
  ['dataModeBadge', 'mobileModeBadge', 'directSyncStatus', 'syncStatusBadge'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.remove();
  });

  // 2. Keep Overview's Stock Alignment "Planner" link routing to the Buy / Sell Alignment tab
  const ovPanel = document.getElementById('tab-overview');
  if (ovPanel) {
    ovPanel.querySelectorAll('[data-goto-tab="align"]').forEach(el => {
      el.setAttribute('data-goto-tab', 'align');
    });
  }
}

const _origRenderAllFinalFix = renderAll;
renderAll = function() {
  _origRenderAllFinalFix();
  cleanupHeaderPillsAndRebalanceLink();
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    injectFinalMobileModalFix();
    cleanupHeaderPillsAndRebalanceLink();
  });
} else {
  injectFinalMobileModalFix();
  cleanupHeaderPillsAndRebalanceLink();
}

// =========================================================================
// SMOOTH MOBILE TYPOGRAPHY & CONTROLS PATCH (ENTIRE APP + MODALS + DATES)
// Overrides earlier 16px iOS-zoom rule with smooth, comfortable mobile sizing
// across KPI cards, top nav, filter bars, inputs, date/month fields, and modals.
// =========================================================================
function injectSmoothMobileTypography() {
  if (document.getElementById('fsSmoothMobileTypography')) return;
  const style = document.createElement('style');
  style.id = 'fsSmoothMobileTypography';
  style.textContent = `
    @media (max-width: 768px) {
      /* Base & top bar */
      body {
        font-size: 13px !important;
      }
      #pageTitle,
      header h1,
      header .font-bold {
        font-size: 0.92rem !important;
      }
      #mobileNav .mobile-nav-item,
      #mobileDrawerNav .nav-item,
      nav button,
      nav a {
        font-size: 0.74rem !important;
      }

      /* KPI cards across Stocks, MF, Overview, Assets, Goals, Insurance, Loans, Tax */
      .card {
        padding: 0.72rem !important;
        border-radius: 0.75rem !important;
      }
      .card .text-2xl,
      .card .text-xl,
      .card .text-lg {
        font-size: 0.98rem !important;
        line-height: 1.25rem !important;
      }
      .card .text-xs {
        font-size: 0.68rem !important;
        line-height: 0.95rem !important;
      }
      .card .text-\[11px\],
      .card .text-\[10px\] {
        font-size: 0.62rem !important;
        line-height: 0.85rem !important;
      }

      /* Search inputs, dropdown controls, date & month inputs in ALL sections */
      main input:not([type="checkbox"]):not([type="radio"]),
      main select,
      main textarea,
      .tab-panel input:not([type="checkbox"]):not([type="radio"]),
      .tab-panel select,
      .tab-panel textarea {
        font-size: 0.78rem !important;
        line-height: 1.15rem !important;
        padding: 0.42rem 0.58rem !important;
        min-height: 36px !important;
        border-radius: 0.55rem !important;
      }
      main input[type="date"],
      main input[type="month"],
      .tab-panel input[type="date"],
      .tab-panel input[type="month"] {
        font-size: 0.75rem !important;
        min-height: 36px !important;
        padding: 0.36rem 0.5rem !important;
      }
      main input::placeholder,
      main textarea::placeholder,
      .tab-panel input::placeholder,
      .tab-panel textarea::placeholder {
        font-size: 0.72rem !important;
      }

      /* Action buttons & sort pills in every section */
      main button,
      .tab-panel button,
      .fs-sort-btn {
        font-size: 0.72rem !important;
        padding: 0.42rem 0.65rem !important;
      }
      .fs-sort-btn {
        padding: 0.24rem 0.5rem !important;
        font-size: 0.66rem !important;
      }

      /* Filter bar wrapping so MF category dropdown never overlaps Add Mutual Fund */
      #tab-mf .flex.flex-wrap,
      #tab-stocks .flex.flex-wrap,
      #tab-assets .flex.flex-wrap {
        gap: 0.45rem !important;
      }

      /* Groww-style mobile cards */
      .fs-mcard {
        padding: 0.68rem 0.78rem !important;
        border-radius: 0.75rem !important;
      }
      .fs-mcard-title {
        font-size: 0.8rem !important;
        line-height: 1.05rem !important;
      }
      .fs-mcard-sub {
        font-size: 0.65rem !important;
        line-height: 0.9rem !important;
      }
      .fs-mcard-val {
        font-size: 0.8rem !important;
        line-height: 1.05rem !important;
      }
      .fs-mcard-pnl {
        font-size: 0.65rem !important;
        line-height: 0.9rem !important;
      }

      /* Modals: smooth, readable compact sizing */
      #modalTitle {
        font-size: 0.88rem !important;
      }
      #modalBody,
      #modalBody .text-sm,
      #modalBody .text-xs {
        font-size: 0.72rem !important;
        line-height: 1.02rem !important;
      }
      #modalBody input:not([type="checkbox"]):not([type="radio"]),
      #modalBody select,
      #modalBody textarea,
      #modalBody input[type="date"],
      #modalBody input[type="month"] {
        font-size: 0.75rem !important;
        min-height: 34px !important;
        padding: 0.36rem 0.52rem !important;
      }
    }
  `;
  document.head.appendChild(style);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', injectSmoothMobileTypography);
} else {
  injectSmoothMobileTypography();
}

// =========================================================================
// UNIVERSAL MOBILE MODAL FIX (DATE PICKERS, SELECT DROPDOWNS & 3-COL GRIDS)
// Fixes clipped date/month pickers (e.g. 26-12-2026 / dd-mm-yyyy) and
// truncated <select> dropdown labels inside ALL modals on mobile (<= 768px).
// =========================================================================
function injectUniversalModalFix() {
  if (document.getElementById('fsUniversalModalFix')) return;
  const style = document.createElement('style');
  style.id = 'fsUniversalModalFix';
  style.textContent = `
    @media (max-width: 768px) {
      /* 3-column date/rate rows inside modals become 2-col or stacked so dates never clip */
      #modalBody form .grid-cols-3 {
        grid-template-columns: 1fr !important;
        gap: 0.55rem !important;
      }
      /* 2-column rows with date or long dropdowns stack cleanly */
      #modalBody form .grid-cols-2:has(input[type="date"]),
      #modalBody form .grid-cols-2:has(input[type="month"]),
      #modalBody form .grid-cols-2:has(select) {
        grid-template-columns: 1fr !important;
        gap: 0.55rem !important;
      }

      /* Date & month inputs: full width, compact readable font, no clipping */
      #modalBody form input[type="date"],
      #modalBody form input[type="month"] {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        font-size: 0.78rem !important;
        padding: 0.42rem 0.55rem !important;
        min-height: 38px !important;
        box-sizing: border-box !important;
      }

      /* Select dropdowns: full width, clean ellipsis, never cramped next to arrow */
      #modalBody form select {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        font-size: 0.78rem !important;
        padding: 0.42rem 1.85rem 0.42rem 0.6rem !important;
        min-height: 38px !important;
        text-overflow: ellipsis !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        box-sizing: border-box !important;
      }

      /* Shorten overly long <option> labels inside modals on narrow screens */
      #modalBody form select option {
        font-size: 0.85rem;
      }
    }
  `;
  document.head.appendChild(style);
}

function normalizeModalControlsForMobile() {
  if (window.innerWidth > 768) return;
  const modalBody = document.getElementById('modalBody');
  if (!modalBody) return;
  modalBody.querySelectorAll('input[type="number"][step]').forEach(inp => {
    inp.setAttribute('step', 'any');
  });

  // Shorten verbose option labels on mobile so they remain readable in dropdowns
  const optionReplacements = [
    ['EPF / PPF / NPS (Retirement)', 'EPF / PPF / NPS'],
    ['Stock Demat Deposit / SIP', 'Stock Demat / SIP'],
    ['Fixed Deposit (FD)', 'Fixed Deposit'],
  ];

  modalBody.querySelectorAll('select option').forEach(opt => {
    const raw = (opt.textContent || '').trim();
    for (const [full, shortTxt] of optionReplacements) {
      if (raw === full) {
        opt.textContent = shortTxt;
        break;
      }
    }
    // Trim trailing parenthetical notes on very long option labels
    if (opt.textContent.length > 30 && opt.textContent.includes('(')) {
      const trimmed = opt.textContent.replace(/\s*\([^)]*\)\s*$/, '').trim();
      if (trimmed.length >= 4) opt.textContent = trimmed;
    }
  });
}

if (window.__fsModalFixObserver) {
  window.__fsModalFixObserver.disconnect();
}
window.__fsModalFixObserver = new MutationObserver(() => {
  const overlay = document.getElementById('modalOverlay');
  if (overlay && !overlay.classList.contains('hidden')) {
    normalizeModalControlsForMobile();
  }
});

function bootUniversalModalFix() {
  injectUniversalModalFix();
  const overlay = document.getElementById('modalOverlay');
  if (overlay) {
    window.__fsModalFixObserver.observe(overlay, { attributes: true, attributeFilter: ['class'] });
  }
  const body = document.getElementById('modalBody');
  if (body) {
    window.__fsModalFixObserver.observe(body, { childList: true, subtree: true });
  }
  normalizeModalControlsForMobile();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootUniversalModalFix);
} else {
  bootUniversalModalFix();
}

// =========================================================================
// PRIVACY TOGGLE SWITCH MOBILE VISUAL FIX
// Prevents `main button { padding: ... !important }` from stretching the switch
// and explicitly animates the knob via transform/background-color.
// =========================================================================
function syncPrivacyToggleVisual(btn, isOn) {
  if (!btn) return;
  const active = Boolean(isOn);
  btn.setAttribute('aria-checked', active ? 'true' : 'false');
  btn.dataset.fsChecked = active ? '1' : '0';
  btn.style.setProperty('width', '44px', 'important');
  btn.style.setProperty('min-width', '44px', 'important');
  btn.style.setProperty('max-width', '44px', 'important');
  btn.style.setProperty('height', '24px', 'important');
  btn.style.setProperty('min-height', '24px', 'important');
  btn.style.setProperty('padding', '2px', 'important');
  btn.style.setProperty('border-radius', '9999px', 'important');
  btn.style.setProperty('background-color', active ? '#4f46e5' : '#cbd5e1', 'important');
  btn.style.setProperty('display', 'inline-flex', 'important');
  btn.style.setProperty('align-items', 'center', 'important');
  btn.style.setProperty('justify-content', 'flex-start', 'important');
  btn.style.setProperty('position', 'relative', 'important');

  let knob = btn.querySelector('span');
  if (!knob) {
    knob = document.createElement('span');
    btn.appendChild(knob);
  }
  knob.style.setProperty('width', '20px', 'important');
  knob.style.setProperty('height', '20px', 'important');
  knob.style.setProperty('border-radius', '9999px', 'important');
  knob.style.setProperty('background-color', '#ffffff', 'important');
  knob.style.setProperty('display', 'block', 'important');
  knob.style.setProperty('flex-shrink', '0', 'important');
  knob.style.setProperty('box-shadow', '0 1px 3px rgba(15,23,42,0.28)', 'important');
  knob.style.setProperty('transition', 'transform 0.18s ease', 'important');
  knob.style.setProperty('transform', active ? 'translateX(20px)' : 'translateX(0px)', 'important');
}

function injectPrivacyToggleFixStyles() {
  if (document.getElementById('fsPrivacyToggleFixStyles')) return;
  const style = document.createElement('style');
  style.id = 'fsPrivacyToggleFixStyles';
  style.textContent = `
    #settingsPrivacyToggle,
    button#settingsPrivacyToggle[role="switch"] {
      width: 44px !important;
      min-width: 44px !important;
      max-width: 44px !important;
      height: 24px !important;
      min-height: 24px !important;
      max-height: 24px !important;
      padding: 2px !important;
      border-radius: 9999px !important;
      position: relative !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: flex-start !important;
      box-sizing: border-box !important;
      background-color: #cbd5e1;
      transition: background-color 0.18s ease;
    }
    #settingsPrivacyToggle[aria-checked="true"],
    #settingsPrivacyToggle[data-fs-checked="1"] {
      background-color: #4f46e5 !important;
    }
    #settingsPrivacyToggle > span {
      width: 20px !important;
      height: 20px !important;
      border-radius: 9999px !important;
      background-color: #ffffff !important;
      display: block !important;
      flex-shrink: 0 !important;
      box-shadow: 0 1px 3px rgba(15,23,42,0.28);
      transition: transform 0.18s ease;
      transform: translateX(0px);
    }
    #settingsPrivacyToggle[aria-checked="true"] > span,
    #settingsPrivacyToggle[data-fs-checked="1"] > span {
      transform: translateX(20px) !important;
    }
  `;
  document.head.appendChild(style);
}

// Hook openSettingsModal / MutationObserver so the switch always gets exact geometry on mobile & desktop
const _fsSwitchObserver = new MutationObserver(() => {
  const btn = document.getElementById('settingsPrivacyToggle');
  if (btn && !btn.dataset.fsSwitchSynced) {
    btn.dataset.fsSwitchSynced = '1';
    syncPrivacyToggleVisual(btn, isPrivacyModeOn());
  }
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    injectPrivacyToggleFixStyles();
    _fsSwitchObserver.observe(document.body, { childList: true, subtree: true });
  });
} else {
  injectPrivacyToggleFixStyles();
  _fsSwitchObserver.observe(document.body, { childList: true, subtree: true });
}

function injectConsistentPlaceholderStyles() {
  if (document.getElementById('fsConsistentPhStyles')) return;
  const style = document.createElement('style');
  style.id = 'fsConsistentPhStyles';
  style.textContent = `
    input::placeholder,
    textarea::placeholder {
      font-size: 0.78rem !important;
      color: #94a3b8 !important;
      opacity: 1 !important;
    }
    @media (max-width: 768px) {
      input::placeholder,
      textarea::placeholder {
        font-size: 0.78rem !important;
      }
    }
  `;
  document.head.appendChild(style);
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', injectConsistentPlaceholderStyles);
} else {
  injectConsistentPlaceholderStyles();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', syncIncomeMonthInputToCurrent);
} else {
  syncIncomeMonthInputToCurrent();
}

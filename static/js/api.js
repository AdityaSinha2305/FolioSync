// =========================================================================
// DIRECT MYSQL MODE — Every action reads & writes straight to FastAPI/MySQL
// =========================================================================
const DIRECT_TOKEN_KEY = 'foliosync_jwt_token_v1';
let directSaveTimer = null;
let directSyncInFlight = false;
let directPendingSync = false;

function getDirectToken() {
  try {
    return localStorage.getItem(DIRECT_TOKEN_KEY) || '';
  } catch (e) {
    return '';
  }
}

function setDirectToken(token) {
  try {
    localStorage.setItem(DIRECT_TOKEN_KEY, token);
  } catch (e) {}
}

function clearDirectToken() {
  window.__FS_USERNAME = '';
  try {
    localStorage.removeItem(DIRECT_TOKEN_KEY);
    localStorage.removeItem('foliosync_username_v1');
  } catch (e) {}
}

function setMysqlBadge(text, tone = 'ok') {
  const el = document.getElementById('mysqlSyncBadge');
  if (!el) return;
  const cls = tone === 'saving'
    ? 'bg-amber-50 text-amber-700 border-amber-200'
    : tone === 'err'
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : 'bg-emerald-50 text-emerald-700 border-emerald-200';
  const dot = tone === 'saving' ? 'bg-amber-500 animate-pulse' : tone === 'err' ? 'bg-rose-500' : 'bg-emerald-500';
  el.className = `inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${cls}`;
  el.innerHTML = `<span class="w-1.5 h-1.5 rounded-full ${dot}"></span> ${escapeHtml(text)}`;
}

function formatApiError(data, fallback = 'Request failed') {
  if (!data) return fallback;
  if (typeof data.detail === 'string') return data.detail;
  if (Array.isArray(data.detail)) {
    return data.detail
      .map(err => {
        const field = Array.isArray(err.loc) ? err.loc[err.loc.length - 1] : '';
        return field ? `${field}: ${err.msg}` : (err.msg || JSON.stringify(err));
      })
      .join(' | ');
  }
  if (typeof data.detail === 'object') {
    return data.detail.msg || JSON.stringify(data.detail);
  }
  return fallback;
}

async function refreshUserRole() {
  if (!getDirectToken()) return 'user';
  try {
    const me = await directApi('/api/auth/me');
    if (me && me.username) {
      window.__FS_USERNAME = String(me.username);
      try { localStorage.setItem('foliosync_username_v1', String(me.username)); } catch (e) {}
    }
    const role = (me && me.role) ? String(me.role).toLowerCase() : 'user';
    window.__FS_USER_ROLE = role;
    try { localStorage.setItem('foliosync_user_role_v1', role); } catch (e) {}
    return role;
  } catch (e) {
    return 'user';
  }
}

async function directApi(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const tok = getDirectToken();
  if (tok) headers['Authorization'] = `Bearer ${tok}`;
  const res = await fetch(path, { ...opts, headers, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(formatApiError(data, `HTTP ${res.status}`));
    err.status = res.status;
    throw err;
  }
  return data;
}

const crudTimers = {};
function crudUpdateDebounced(key, fn, delayMs = 350) {
  if (crudTimers[key]) clearTimeout(crudTimers[key]);
  setMysqlBadge('Saving…', 'saving');
  crudTimers[key] = setTimeout(fn, delayMs);
}

async function crudRequest(method, path, bodyObj = undefined) {
  if (!getDirectToken()) return null;
  setMysqlBadge('Saving…', 'saving');
  try {
    const opts = { method };
    if (bodyObj !== undefined) opts.body = JSON.stringify(bodyObj);
    const res = await directApi(path, opts);
    setMysqlBadge('Synced', 'ok');
    return res;
  } catch (e) {
    if (e.status === 401) {
      clearDirectToken();
      setMysqlBadge('Session Expired', 'err');
      showDirectMysqlAuth('login');
      toast('Session expired — please sign in again.', 'error');
    } else {
      setMysqlBadge('Sync Error', 'err');
      toast(`Could not save: ${e.message}`, 'error');
    }
    return null;
  }
}

const crudCreate = (entity, item) => crudRequest('POST', `/api/${entity}`, item);
const crudUpdate = (entity, id, item) => crudRequest('PUT', `/api/${entity}/${encodeURIComponent(id)}`, item);
const crudDelete = (entity, id) => crudRequest('DELETE', `/api/${entity}/${encodeURIComponent(id)}`);
const crudUpsertKey = (entity, key, item) => crudRequest('PUT', `/api/${entity}/${encodeURIComponent(key)}`, item);
const crudPatchSettings = (patch) => crudRequest('PATCH', '/api/settings', patch);
const crudUpsertTaxProfile = () => crudRequest('PUT', '/api/tax-profile', state.taxProfile);

function syncCurrentNetWorth() {
  recordMonthlyNetWorth();
  const hist = state.netWorthHistory || [];
  if (!hist.length) return;
  const latest = hist[hist.length - 1];
  if (latest && latest.ym) crudUpsertKey('net-worth-history', latest.ym, latest);
}

async function pushStateDirectToMysql() {
  if (!getDirectToken()) return;
  if (directSyncInFlight) { directPendingSync = true; return; }
  directSyncInFlight = true;
  setMysqlBadge('Saving…', 'saving');
  try {
    await directApi('/api/portfolio', { method: 'PUT', body: JSON.stringify(buildDbEnvelope(state)) });
    setMysqlBadge('Synced', 'ok');
  } catch (e) {
    if (e.status === 401) {
      clearDirectToken();
      setMysqlBadge('Session Expired', 'err');
      showDirectMysqlAuth('login');
      toast('Session expired — please sign in again.', 'error');
    } else {
      setMysqlBadge('Sync Error', 'err');
      toast(`Could not save: ${e.message}`, 'error');
    }
  } finally {
    directSyncInFlight = false;
    if (directPendingSync) {
      directPendingSync = false;
      pushStateDirectToMysql();
    }
  }
}

// Override saveState() so every change persists directly to MySQL
saveState = function() {
  recordMonthlyNetWorth();
  if (directSaveTimer) clearTimeout(directSaveTimer);
  setMysqlBadge('Saving…', 'saving');
  directSaveTimer = setTimeout(pushStateDirectToMysql, 200);
};

// Replace Auth Gate with single Direct MySQL Sign-In / Register screen
function showDirectMysqlAuth(mode = 'login') {
  const overlay = document.getElementById('authOverlay');
  const loginForm = document.getElementById('authLoginForm');
  const setupForm = document.getElementById('authSetupForm');
  const titleEl = document.getElementById('authHeaderTitle');
  const subEl = document.getElementById('authHeaderSubtitle');
  const bootEl = document.getElementById('authBootLoader');
  if (bootEl) bootEl.classList.add('hidden');
  overlay.classList.remove('hidden');

  if (mode === 'register') {
    loginForm.classList.add('hidden');
    setupForm.classList.remove('hidden');
    titleEl.textContent = 'Create your account';
    subEl.textContent = 'Start tracking your wealth with FolioSync';
    setupForm.innerHTML = `
      <div id="directRegErr" class="hidden text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"></div>
      <div><label class="block text-xs font-semibold text-slate-700 mb-1">Username (min 3 chars)</label><input id="dRegUser" type="text" required minlength="3" autocomplete="username" class="w-full text-sm border border-slate-300 rounded-lg px-3 py-2.5" /></div>
      <div><label class="block text-xs font-semibold text-slate-700 mb-1">Password (min 8 chars)</label><input id="dRegPass" type="password" required minlength="8" autocomplete="new-password" class="w-full text-sm border border-slate-300 rounded-lg px-3 py-2.5" /></div>
      <button type="submit" class="w-full bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold py-2.5 rounded-lg">Create Account</button>
      <div class="text-center text-xs text-slate-500 pt-1">Already have an account? <button type="button" id="switchToLoginBtn" class="text-indigo-600 font-semibold hover:underline">Sign In</button></div>
    `;
    document.getElementById('switchToLoginBtn').addEventListener('click', () => showDirectMysqlAuth('login'));
    setupForm.onsubmit = async e => {
      e.preventDefault();
      const errEl = document.getElementById('directRegErr');
      errEl.classList.add('hidden');
      const username = document.getElementById('dRegUser').value.trim();
      const password = document.getElementById('dRegPass').value;
      const useSample = false;
      try {
        const d = await directApi('/api/auth/register', { method: 'POST', body: JSON.stringify({ username, password }) });
        setDirectToken(d.access_token);
        if (d && d.username) {
          window.__FS_USERNAME = String(d.username);
          try { localStorage.setItem('foliosync_username_v1', String(d.username)); } catch (e) {}
        }
        state = useSample ? getSampleState() : getEmptyState();
        recordMonthlyNetWorth();
        await pushStateDirectToMysql();
        renderAll();
        overlay.classList.add('hidden');
        toast(`Account created! Welcome, ${d.username}.`);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    };
  } else {
    setupForm.classList.add('hidden');
    loginForm.classList.remove('hidden');
    titleEl.textContent = 'Welcome back';
    subEl.textContent = 'Sign in to your FolioSync account';
    loginForm.innerHTML = `
      <div id="directLoginErr" class="hidden text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"></div>
      <div><label class="block text-xs font-semibold text-slate-700 mb-1">Username</label><input id="dLoginUser" type="text" required autocomplete="username" class="w-full text-sm border border-slate-300 rounded-lg px-3 py-2.5" /></div>
      <div><label class="block text-xs font-semibold text-slate-700 mb-1">Password</label><input id="dLoginPass" type="password" required autocomplete="current-password" class="w-full text-sm border border-slate-300 rounded-lg px-3 py-2.5" /></div>
      <button type="submit" class="w-full bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold py-2.5 rounded-lg">Sign In</button>
      <div class="text-center text-xs text-slate-500 pt-1">New here? <button type="button" id="switchToRegBtn" class="text-indigo-600 font-semibold hover:underline">Create Account</button></div>
    `;
    document.getElementById('switchToRegBtn').addEventListener('click', () => showDirectMysqlAuth('register'));
    loginForm.onsubmit = async e => {
      e.preventDefault();
      const errEl = document.getElementById('directLoginErr');
      errEl.classList.add('hidden');
      const username = document.getElementById('dLoginUser').value.trim();
      const password = document.getElementById('dLoginPass').value;
      try {
        const d = await directApi('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
        setDirectToken(d.access_token);
        if (d && d.username) {
          window.__FS_USERNAME = String(d.username);
          try { localStorage.setItem('foliosync_username_v1', String(d.username)); } catch (e) {}
        }
        await refreshUserRole();
        const env = await directApi('/api/portfolio');
        state = unpackDbEnvelope(env) || getEmptyState();
        setMysqlBadge('Synced', 'ok');
        renderAll();
        overlay.classList.add('hidden');
        toast(`Signed in as ${d.username}`);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    };
  }
  if (window.lucide) lucide.createIcons();
}

lockDashboard = function() {
  if (directSaveTimer) { clearTimeout(directSaveTimer); directSaveTimer = null; }
  clearDirectToken();
  state = getEmptyState();
  showDirectMysqlAuth('login');
};

// Boot directly from MySQL persistent session if token exists
(async () => {
  if (getDirectToken()) {
    try {
      await refreshUserRole();
      const env = await directApi('/api/portfolio');
      const loaded = unpackDbEnvelope(env);
      if (!loaded) console.warn('[FolioSync] Portfolio envelope could not be unpacked:', env);
      state = loaded || getEmptyState();
      setMysqlBadge('Synced', 'ok');
      renderAll();
      document.getElementById('authOverlay').classList.add('hidden');
      return;
    } catch (e) {
      if (e.status === 401) {
        clearDirectToken();
      } else {
        setMysqlBadge('Offline', 'err');
        toast(`Could not load portfolio: ${e.message}`, 'error');
        document.getElementById('authOverlay').classList.add('hidden');
        renderAll();
        return;
      }
    }
  }
  showDirectMysqlAuth('login');
})();

  

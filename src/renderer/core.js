'use strict';
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const Q = String.fromCharCode(34), AP = String.fromCharCode(39);
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
  ESC[Q] = '&quot;'; ESC[AP] = '&#39;';
  const ESC_RE = new RegExp('[&<>' + Q + AP + ']', 'g');
  const esc = s => String(s == null ? '' : s).replace(ESC_RE, c => ESC[c]);
  const num = v => Number(v) || 0;
  const sum = a => a.reduce((x, y) => x + y, 0);
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const dt = s => new Date(String(s || '').slice(0, 10) + 'T00:00:00');

  const prefs = {
    get(k, d) { try { const v = localStorage.getItem('toshis.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('toshis.' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  };

  async function call(channel, payload) {
    const r = await window.toshis.call(channel, payload);
    if (!r || !r.ok) throw new Error((r && r.error) || 'Error');
    return r.data;
  }

  const S = {
    status: null, user: null, view: 'dashboard', storeId: prefs.get('storeId', null),
    year: new Date().getFullYear(), search: '', filter: '', skipCloud: false, roleEdit: 'accountant',
    data: { stores: [], orders: [], customers: [], payments: [], supplies: [], assets: [], expenses: [], catalog: [], categories: [] },
    users: [], roles: null, activity: [],
    sync: { pending: 0, sharedDir: null, last: null },
    lang: prefs.get('lang', 'en'), currency: prefs.get('currency', 'IQD'), rate: prefs.get('rate', 1500),
    report: { kind: 'sales', from: new Date().getFullYear() + '-01-01', to: today() }
  };
  const has = p => !!(S.user && S.user.permissions && S.user.permissions.indexOf(p) >= 0);
  const mine = type => S.data[type].filter(r => r.storeId === S.storeId);
  const store = () => S.data.stores.find(s => s.id === S.storeId) || null;

  function money(iqd) {
    const v = num(iqd);
    if (S.currency === 'USD') return '$' + (v / (num(S.rate) || 1500)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return Math.round(v).toLocaleString('en-US') + ' IQD';
  }

  // A monthly expense counts once for every month from its start date up to the current month.
  function expenseForMonth(e, y, m) {
    const amt = num(e.amount), d = dt(e.date);
    if (isNaN(d.getTime())) return 0;
    if (!e.monthly) return (d.getFullYear() === y && d.getMonth() === m) ? amt : 0;
    const idx = y * 12 + m, start = d.getFullYear() * 12 + d.getMonth(), n = new Date();
    return (idx >= start && idx <= n.getFullYear() * 12 + n.getMonth()) ? amt : 0;
  }

  // ---------- small UI helpers ----------
  function toast(msg, isErr) {
    const el = $('#toast'); if (!el) return;
    el.textContent = msg; el.className = 'toast' + (isErr ? ' error' : ''); el.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { el.hidden = true; }, 3500);
  }
  function openModal(html, wide) {
    $('#modalRoot').innerHTML = `<div class='overlay'><div class='modal' style='width:${wide ? 800 : 560}px'>${html}</div></div>`;
  }
  const closeModal = () => { $('#modalRoot').innerHTML = ''; };
  function readForm(scope) {
    const o = {};
    document.querySelectorAll(scope + ' [name]').forEach(el => { o[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
    return o;
  }
  const fld = (label, name, val, extra) => `<div class='field'><label>${esc(label)}</label><input class='input' name='${name}' value='${esc(val)}' ${extra || ''}></div>`;
  const sel = (label, name, opts, val) => `<div class='field'><label>${esc(label)}</label><select class='input' name='${name}'>${opts.map(o => `<option value='${esc(o[0])}'${String(o[0]) === String(val) ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select></div>`;
  const modalButtons = (saveAct) => `<div class='actions'><button class='btn' data-act='closeModal'>${esc(t('cancel'))}</button><button class='btn primary' data-act='${saveAct}'>${esc(t('save'))}</button></div>`;
  function askDelete(type, id) {
    openModal(`<h3>${esc(t('confirmDelete'))}</h3><div class='actions'><button class='btn' data-act='closeModal'>${esc(t('cancel'))}</button><button class='btn danger' data-act='doDelete' data-type='${type}' data-id='${esc(id)}'>${esc(t('delete'))}</button></div>`);
  }

  const V = {}, acts = {}, changes = {};
  const NAV = [
    ['dashboard', '◧', 'dashboard.view'], ['orders', '▤', 'orders.view'], ['customers', '☺', 'customers.view'],
    ['inventory', '▣', 'inventory.view'], ['expenses', '$', 'expenses.view'], ['reports', '▥', 'reports.view'],
    ['activity', '◷', 'activity.view'], ['users', '⚿', 'users.view'], ['settings', '⚙', null]
  ];

  const langSelect = () => `<select class='input' style='width:auto' data-change='lang'><option value='en'${S.lang === 'en' ? ' selected' : ''}>English</option><option value='ar'${S.lang === 'ar' ? ' selected' : ''}>العربية</option><option value='ckb'${S.lang === 'ckb' ? ' selected' : ''}>کوردی</option></select>`;
  const currencySelect = () => `<select class='input' style='width:auto' data-change='currency'><option value='IQD'${S.currency === 'IQD' ? ' selected' : ''}>IQD</option><option value='USD'${S.currency === 'USD' ? ' selected' : ''}>USD</option></select>`;
  const cloudLine = () => (S.status && S.status.sharedDir) ? `<span class='dot ok'></span> ${esc(t('cloudOn'))}` : `<span class='dot'></span> ${esc(t('cloudOff'))}`;

  function badge() {
    const sd = S.status && S.status.sharedDir;
    if (!sd) return `<span id='syncBadge' class='badge warn'>${esc(t('localOnly'))}</span>`;
    if (num(S.sync && S.sync.pending) > 0) return `<span id='syncBadge' class='badge warn'>${esc(t('offline'))} - ${num(S.sync.pending)} ${esc(t('waiting'))}</span>`;
    return `<span id='syncBadge' class='badge'>${esc(t('synced'))}</span>`;
  }

  function noStore() {
    return `<div class='card empty'><h3>${esc(t('noStore'))}</h3><p>${esc(t('noStoreText'))}</p>${has('stores.manage') ? `<button class='btn primary' data-act='openStore'>${esc(t('addStore'))}</button>` : ''}</div>`;
  }

  // ---------- first-run and sign-in screens ----------
  function viewConnect() {
    return `<div class='login-wrap'><div class='login-card'><img src='logo.svg' alt=''><h1>${esc(t('welcome'))}</h1><p>${esc(t('connectText'))}</p>
      <button class='btn primary block' data-act='chooseFolder'>${esc(t('chooseFolder'))}</button>
      <p style='margin-top:14px'><button class='btn small' data-act='skipCloud'>${esc(t('continueLocal'))}</button></p>
      <div style='margin-top:12px'>${langSelect()}</div></div></div>`;
  }
  function viewSetup() {
    return `<div class='login-wrap'><div class='login-card' id='authForm'><img src='logo.svg' alt=''><h1>${esc(t('setupTitle'))}</h1><p>${esc(t('setupText'))}</p>
      ${fld(t('fullName'), 'fullName', '')}${fld(t('username'), 'username', '')}${fld(t('password'), 'password', '', `type='password'`)}${fld(t('password2'), 'password2', '', `type='password'`)}
      <button class='btn primary block' data-act='setup'>${esc(t('createAdmin'))}</button>
      ${S.status.sharedDir ? `<p class='sub' style='margin-top:14px;font-size:12px'>${esc(t('setupWarn'))}</p><button class='btn small' data-act='recheck'>${esc(t('recheck'))}</button>` : ''}
      <div class='cloud-status'>${cloudLine()}</div><div style='margin-top:12px'>${langSelect()}</div></div></div>`;
  }
  function viewLogin() {
    return `<div class='login-wrap'><div class='login-card' id='authForm'><img src='logo.svg' alt=''><h1>${esc(t('welcomeBack'))}</h1><p>Toshis</p>
      ${fld(t('username'), 'username', '')}${fld(t('password'), 'password', '', `type='password'`)}
      <button class='btn primary block' data-act='signIn'>${esc(t('signIn'))}</button>
      <div class='cloud-status'>${cloudLine()}</div><div style='margin-top:12px'>${langSelect()}</div></div></div>`;
  }

  // ---------- main layout ----------
  function viewShell() {
    const items = NAV.filter(n => !n[2] || has(n[2]));
    if (!items.some(n => n[0] === S.view)) S.view = items.length ? items[0][0] : 'settings';
    return `<div class='shell'>
      <aside class='sidebar'><div class='brand'><img src='logo.svg' alt=''>Toshis</div>
        <nav class='nav'>${items.map(n => `<button class='${S.view === n[0] ? 'active' : ''}' data-act='nav' data-v='${n[0]}'><span class='ico'>${n[1]}</span>${esc(t(n[0]))}</button>`).join('')}</nav>
        <div class='foot'>${esc(S.user.fullName || S.user.username)}</div></aside>
      <div class='main'><header class='topbar'>
        <select class='input' style='width:auto;min-width:170px' data-change='store'>${S.data.stores.map(s => `<option value='${esc(s.id)}'${s.id === S.storeId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
        <span class='grow'></span>${badge()}${langSelect()}${currencySelect()}
        <span class='badge role'>${esc(t(S.user.role))}</span>
        <button class='btn small' data-act='signOut'>${esc(t('signOut'))}</button></header>
        <section class='content'>${V[S.view] ? V[S.view]() : ''}</section></div></div>`;
  }

  function render(resetScroll) {
    window.LANG = S.lang;
    document.documentElement.lang = S.lang === 'ckb' ? 'ku' : S.lang;
    document.documentElement.dir = S.lang === 'en' ? 'ltr' : 'rtl';
    const ae = document.activeElement, keepId = ae && ae.id, pos = ae && ae.selectionStart;
    const old = $('.content'), top = old ? old.scrollTop : 0;
    const root = $('#app');
    if (!S.status) root.innerHTML = `<div class='login-wrap'><div class='login-card'><img src='logo.svg' alt=''></div></div>`;
    else if (!S.user && !S.status.sharedDir && !S.skipCloud) root.innerHTML = viewConnect();
    else if (!S.user && S.status.needsSetup) root.innerHTML = viewSetup();
    else if (!S.user) root.innerHTML = viewLogin();
    else root.innerHTML = viewShell();
    const nc = $('.content');
    if (nc && top && !resetScroll) nc.scrollTop = top;
    if (keepId) {
      const n = document.getElementById(keepId);
      if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* not a text box */ } }
    }
  }

  // ---------- loading data ----------
  async function refreshStatus() {
    S.status = await call('app:status');
    S.user = S.status.signedIn || null;
    if (S.user && S.user.disabled) { await call('auth:signOut'); S.user = null; }
    try { S.sync = await call('sync:state'); } catch (e) { /* ignore */ }
  }
  async function loadData() {
    if (!S.user) return;
    const defs = [['stores', 'dashboard.view'], ['orders', 'orders.view'], ['customers', 'customers.view'], ['payments', 'orders.view'], ['supplies', 'inventory.view'], ['assets', 'inventory.view'], ['expenses', 'expenses.view'], ['catalog', 'orders.view'], ['categories', 'dashboard.view']];
    await Promise.all(defs.map(async d => { S.data[d[0]] = has(d[1]) ? await call('data:list', { type: d[0] }).catch(() => []) : []; }));
    if (!S.data.stores.some(s => s.id === S.storeId)) S.storeId = S.data.stores.length ? S.data.stores[0].id : null;
    prefs.set('storeId', S.storeId);
    if (S.view === 'users' && has('users.view')) {
      S.users = await call('users:list').catch(() => S.users);
      S.roles = await call('roles:get').catch(() => S.roles);
    }
    if (S.view === 'activity' && has('activity.view')) S.activity = await call('activity:list').catch(() => S.activity);
  }
  async function refreshAll(resetScroll) { await refreshStatus(); await loadData(); render(resetScroll); }

  // ---------- actions ----------
  Object.assign(acts, {
    async chooseFolder() {
      const p = await call('sync:chooseFolder');
      if (p) { await refreshAll(); toast(t('folderChosen')); }
    },
    skipCloud() { S.skipCloud = true; render(); },
    async recheck() { await call('sync:now'); await refreshAll(); },
    async setup() {
      const f = readForm('#authForm');
      if (f.password !== f.password2) throw new Error(t('pwMismatch'));
      await call('auth:setup', { username: f.username, password: f.password, fullName: f.fullName });
      S.view = 'settings'; await refreshAll(true);
    },
    async signIn() {
      const f = readForm('#authForm');
      await call('auth:signIn', { username: f.username, password: f.password });
      S.view = 'dashboard'; await refreshAll(true);
    },
    async signOut() { await call('auth:signOut'); S.user = null; closeModal(); await refreshStatus(); render(true); },
    async nav(el) { S.view = el.dataset.v; S.search = ''; S.filter = ''; await refreshAll(true); },
    closeModal() { closeModal(); },
    async doDelete(el) {
      await call('data:delete', { type: el.dataset.type, id: el.dataset.id });
      closeModal(); await refreshAll(); toast(t('saved'));
    }
  });
  Object.assign(changes, {
    store(el) { S.storeId = el.value; prefs.set('storeId', S.storeId); render(true); },
    lang(el) { S.lang = el.value; prefs.set('lang', S.lang); render(); },
    currency(el) { S.currency = el.value; prefs.set('currency', S.currency); render(); },
    year(el) { S.year = Number(el.value); render(); },
    filter(el) { S.filter = el.value; render(); }
  });

  document.addEventListener('click', async ev => {
    const el = ev.target.closest('[data-act]');
    if (!el || !acts[el.dataset.act]) return;
    try { await acts[el.dataset.act](el); } catch (e) { toast(e.message, true); }
  });
  document.addEventListener('change', ev => {
    const el = ev.target.closest('[data-change]');
    if (el && changes[el.dataset.change]) changes[el.dataset.change](el);
  });
  document.addEventListener('input', ev => { if (ev.target.id === 'q') { S.search = ev.target.value; render(); } });
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && ev.target.closest('#authForm')) { const b = $('#authForm [data-act]'); if (b) b.click(); }
  });

  window.TS = { S, V, acts, changes, call, esc, num, sum, today, dt, prefs, has, mine, store, money, toast, openModal, closeModal, readForm, fld, sel, modalButtons, askDelete, noStore, expenseForMonth, refreshAll, render, langSelect, currencySelect };

  window.addEventListener('load', async () => {
    window.LANG = S.lang;
    try { await refreshAll(); } catch (e) { toast(e.message, true); }
    let timer = null;
    window.toshis.on('data:changed', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const before = S.status && S.status.needsSetup;
        try { await refreshStatus(); } catch (e) { return; }
        // Do not wipe what someone is typing on the sign-in screens.
        if (!S.user && before === S.status.needsSetup) return;
        await loadData(); render();
      }, 300);
    });
    window.toshis.on('sync:update', p => { S.sync = p; const b = $('#syncBadge'); if (b) b.outerHTML = badge(); });
  });
})();

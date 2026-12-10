'use strict';
(function () {
  const TS = window.TS;
  const { S, V, acts, changes, call, esc, num, sum, today, dt, prefs, has, mine, store, money, toast, openModal, closeModal, readForm, fld, sel, modalButtons, askDelete, noStore, expenseForMonth, refreshAll, render, langSelect, currencySelect, paidOf, owedOf, custName, owedBy } = TS;

  const ALL_PERMS = ['dashboard.view', 'profit.view', 'orders.view', 'orders.create', 'orders.edit', 'orders.delete', 'customers.view', 'customers.create', 'customers.edit', 'customers.delete', 'payments.record', 'inventory.view', 'inventory.edit', 'expenses.view', 'expenses.create', 'expenses.edit', 'expenses.delete', 'reports.view', 'reports.export', 'users.view', 'users.manage', 'activity.view', 'settings.manage', 'stores.manage'];
  const permLabel = p => p.split('.').join(' > ');
  const table = (head, body) => `<div class='table-wrap'><table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
  const noData = () => `<div class='empty'>${esc(t('noData'))}</div>`;

  async function saveGeneric(type, f, fields) {
    if (!f.id) fields.storeId = S.storeId;
    await call('data:save', { type, id: f.id || null, fields });
    closeModal(); await refreshAll(); toast(t('saved'));
  }

  // ---------- inventory: supplies and assets ----------
  V.inventory = function () {
    if (!store()) return noStore();
    const canEdit = has('inventory.edit');
    const bar = s => {
      const q = num(s.quantity), m = num(s.minQty), pct = Math.min(100, q / Math.max(1, m * 3) * 100);
      return `<div class='bar ${q <= m ? 'critical' : (q <= m * 2 ? 'low' : '')}'><i style='width:${pct}%'></i></div>`;
    };
    const sup = mine('supplies').sort((a, b) => String(a.name).localeCompare(String(b.name))).map(s => `<tr><td>${esc(s.name)}</td><td>${num(s.quantity)} ${esc(s.unit || '')}</td><td style='min-width:120px'>${bar(s)}</td><td>${num(s.minQty)}</td><td>${canEdit ? `<button class='btn small' data-act='openSupply' data-id='${esc(s.id)}'>${esc(t('edit'))}</button> <button class='btn small danger' data-act='delSupply' data-id='${esc(s.id)}'>${esc(t('delete'))}</button>` : ''}</td></tr>`).join('');
    const ast = mine('assets').sort((a, b) => String(b.date).localeCompare(String(a.date))).map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.date)}</td><td>${money(a.price)}</td><td>${canEdit ? `<button class='btn small' data-act='openAsset' data-id='${esc(a.id)}'>${esc(t('edit'))}</button> <button class='btn small danger' data-act='delAsset' data-id='${esc(a.id)}'>${esc(t('delete'))}</button>` : ''}</td></tr>`).join('');
    return `<div class='page-title'><h2>${esc(t('inventory'))}</h2></div>
      <div class='card'><div class='page-title'><h3>${esc(t('supplies'))}</h3>${canEdit ? `<button class='btn primary small' data-act='openSupply'>+ ${esc(t('addSupply'))}</button>` : ''}</div>${sup ? table([t('name'), t('quantity'), '', t('minQty'), ''], sup) : noData()}</div>
      <div class='card' style='margin-top:16px'><div class='page-title'><h3>${esc(t('assets'))}</h3>${canEdit ? `<button class='btn primary small' data-act='openAsset'>+ ${esc(t('addAsset'))}</button>` : ''}</div>${ast ? table([t('name'), t('date'), t('purchasePrice'), ''], ast) : noData()}</div>`;
  };
  acts.openSupply = function (el) {
    const id = el && el.dataset ? el.dataset.id : null;
    const s = id ? S.data.supplies.find(x => x.id === id) : { name: '', quantity: 0, minQty: 5, unit: '' };
    if (!s) return;
    openModal(`<h3>${esc(id ? t('editSupply') : t('addSupply'))}</h3><input type='hidden' name='id' value='${esc(id || '')}'>
      ${fld(t('name'), 'name', s.name)}<div class='row2'>${fld(t('quantity'), 'quantity', s.quantity, `type='number' min='0'`)}${fld(t('unit'), 'unit', s.unit || '')}</div>${fld(t('minQty'), 'minQty', s.minQty, `type='number' min='0'`)}${modalButtons('saveSupply')}`);
  };
  acts.saveSupply = async function () {
    const f = readForm('#modalRoot');
    if (!String(f.name).trim()) throw new Error(t('needName'));
    await saveGeneric('supplies', f, { name: String(f.name).trim(), quantity: num(f.quantity), minQty: num(f.minQty), unit: f.unit });
  };
  acts.delSupply = el => askDelete('supplies', el.dataset.id);
  acts.openAsset = function (el) {
    const id = el && el.dataset ? el.dataset.id : null;
    const a = id ? S.data.assets.find(x => x.id === id) : { name: '', price: '', date: today() };
    if (!a) return;
    openModal(`<h3>${esc(id ? t('editAsset') : t('addAsset'))}</h3><input type='hidden' name='id' value='${esc(id || '')}'>
      ${fld(t('name'), 'name', a.name)}<div class='row2'>${fld(t('purchasePrice'), 'price', a.price, `type='number' min='0'`)}${fld(t('date'), 'date', a.date, `type='date'`)}</div>${modalButtons('saveAsset')}`);
  };
  acts.saveAsset = async function () {
    const f = readForm('#modalRoot');
    if (!String(f.name).trim()) throw new Error(t('needName'));
    await saveGeneric('assets', f, { name: String(f.name).trim(), price: num(f.price), date: f.date });
  };
  acts.delAsset = el => askDelete('assets', el.dataset.id);

  // ---------- expenses ----------
  V.expenses = function () {
    if (!store()) return noStore();
    const rows = mine('expenses').sort((a, b) => String(b.date).localeCompare(String(a.date))).map(e => `<tr><td>${esc(e.title)}</td><td>${esc(e.category || '')}</td><td>${esc(e.date)}</td><td>${money(e.amount)}</td><td><span class='pill ${e.monthly ? 'amber' : ''}'>${esc(e.monthly ? t('monthly') : t('oneOff'))}</span></td>
      <td>${has('expenses.edit') ? `<button class='btn small' data-act='openExpense' data-id='${esc(e.id)}'>${esc(t('edit'))}</button> ` : ''}${has('expenses.delete') ? `<button class='btn small danger' data-act='delExpense' data-id='${esc(e.id)}'>${esc(t('delete'))}</button>` : ''}</td></tr>`).join('');
    return `<div class='page-title'><h2>${esc(t('expenses'))}</h2>${has('expenses.create') ? `<button class='btn primary' data-act='openExpense'>+ ${esc(t('addExpense'))}</button>` : ''}</div>
      <div class='card'>${rows ? table([t('title'), t('category'), t('date'), t('amount'), '', ''], rows) : noData()}</div>`;
  };
  acts.openExpense = function (el) {
    const id = el && el.dataset ? el.dataset.id : null;
    const e = id ? S.data.expenses.find(x => x.id === id) : { title: '', category: '', amount: '', date: today(), monthly: false };
    if (!e) return;
    openModal(`<h3>${esc(id ? t('editExpense') : t('addExpense'))}</h3><input type='hidden' name='id' value='${esc(id || '')}'>
      ${fld(t('title'), 'title', e.title)}<div class='row2'>${fld(t('category'), 'category', e.category || '')}${fld(t('amount'), 'amount', e.amount, `type='number' min='0'`)}</div>
      <div class='row2'>${fld(t('date'), 'date', e.date, `type='date'`)}${sel(t('monthly'), 'monthly', [['no', t('oneOff')], ['yes', t('monthly')]], e.monthly ? 'yes' : 'no')}</div>${modalButtons('saveExpense')}`);
  };
  acts.saveExpense = async function () {
    const f = readForm('#modalRoot');
    if (!String(f.title).trim()) throw new Error(t('needName'));
    if (num(f.amount) <= 0) throw new Error(t('needAmount'));
    await saveGeneric('expenses', f, { title: String(f.title).trim(), category: f.category, amount: num(f.amount), date: f.date, monthly: f.monthly === 'yes' });
  };
  acts.delExpense = el => askDelete('expenses', el.dataset.id);

  // ---------- reports ----------
  function buildReport() {
    const r = S.report;
    const inR = d => { const s = String(d || '').slice(0, 10); return s >= r.from && s <= r.to; };
    const orders = mine('orders').filter(o => inR(o.date));
    if (r.kind === 'pnl' && has('profit.view')) {
      const rev = sum(orders.map(o => num(o.total))), oc = sum(orders.map(o => num(o.cost)));
      const a = dt(r.from), b = dt(r.to);
      let ex = 0;
      mine('expenses').forEach(e => {
        if (!e.monthly) { if (inR(e.date)) ex += num(e.amount); return; }
        for (let i = a.getFullYear() * 12 + a.getMonth(); i <= b.getFullYear() * 12 + b.getMonth(); i++) ex += expenseForMonth(e, Math.floor(i / 12), i % 12);
      });
      const as = sum(mine('assets').filter(x => inR(x.date)).map(x => num(x.price)));
      return { title: t('pnl'), head: [t('item'), t('amount')], rows: [[t('revenue'), money(rev)], [t('orderCosts'), money(oc)], [t('expenses'), money(ex)], [t('assets'), money(as)], [t('profit'), money(rev - oc - ex - as)]] };
    }
    if (r.kind === 'debts') {
      const rows = mine('customers').map(c => [c.name, c.phone || '', owedBy(c)]).filter(x => x[2] > 0).map(x => [x[0], x[1], money(x[2])]);
      return { title: t('debts'), head: [t('customer'), t('phone'), t('owed')], rows };
    }
    if (r.kind === 'items') {
      const g = {};
      orders.forEach(o => { const k = String(o.item); const x = g[k] || (g[k] = { q: 0, t: 0 }); x.q += num(o.quantity); x.t += num(o.total); });
      return { title: t('bestItems'), head: [t('item'), t('quantity'), t('total')], rows: Object.keys(g).sort((a, b) => g[b].q - g[a].q).map(k => [k, g[k].q, money(g[k].t)]) };
    }
    const g = {};
    orders.forEach(o => { const n = custName(o); const x = g[n] || (g[n] = { c: 0, t: 0, p: 0 }); x.c++; x.t += num(o.total); x.p += paidOf(o); });
    return { title: t('salesByCustomer'), head: [t('customer'), t('count'), t('total'), t('paid'), t('owed')], rows: Object.keys(g).map(n => [n, g[n].c, money(g[n].t), money(g[n].p), money(Math.max(0, g[n].t - g[n].p))]) };
  }
  function toCsv(rep) {
    const Q = String.fromCharCode(34), cell = c => Q + String(c).split(Q).join(Q + Q) + Q;
    const lines = [rep.head].concat(rep.rows).map(r => r.map(cell).join(','));
    return String.fromCharCode(0xFEFF) + lines.join(String.fromCharCode(13, 10));
  }
  V.reports = function () {
    if (!store()) return noStore();
    const kinds = [['sales', t('salesByCustomer')], ['items', t('bestItems')], ['debts', t('debts')]];
    if (has('profit.view')) kinds.unshift(['pnl', t('pnl')]);
    if (!kinds.some(k => k[0] === S.report.kind)) S.report.kind = kinds[0][0];
    const rep = buildReport();
    return `<div class='page-title'><h2>${esc(t('reports'))}</h2><div>${has('reports.export') ? `<button class='btn' data-act='exportCsv'>${esc(t('exportCsv'))}</button> <button class='btn primary' data-act='pdfReport'>${esc(t('savePdf'))}</button>` : ''}</div></div>
      <div class='toolbar'><select class='input' name='kind' data-change='rep'>${kinds.map(k => `<option value='${k[0]}'${S.report.kind === k[0] ? ' selected' : ''}>${esc(k[1])}</option>`).join('')}</select>
        <input class='input' type='date' name='from' value='${esc(S.report.from)}' data-change='rep'><input class='input' type='date' name='to' value='${esc(S.report.to)}' data-change='rep'></div>
      <div id='printArea' class='card'><h3>${esc(rep.title)}</h3><div class='sub' style='margin-bottom:10px'>${esc(store().name)} - ${esc(S.report.from)} / ${esc(S.report.to)}</div>${rep.rows.length ? table(rep.head, rep.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')) : noData()}</div>`;
  };
  changes.rep = function (el) { S.report[el.name] = el.value; render(); };
  acts.exportCsv = async function () {
    const p = await call('file:save', { defaultName: 'toshis-report.csv', text: toCsv(buildReport()) });
    if (p) toast(t('saved'));
  };
  acts.pdfReport = async function () {
    const p = await call('print:pdf', { defaultName: 'toshis-report.pdf' });
    if (p) toast(t('saved'));
  };

  // ---------- activity log ----------
  V.activity = function () {
    const rows = S.activity.slice(0, 500).map(a => `<tr><td>${esc(new Date(a.at).toLocaleString())}</td><td>${esc(a.byName)}</td><td>${esc(a.summary)}</td></tr>`).join('');
    return `<div class='page-title'><h2>${esc(t('activity'))}</h2></div><div class='card'>${rows ? table([t('when'), t('who'), t('what')], rows) : noData()}</div>`;
  };

  // ---------- users and roles ----------
  const canTouch = u => S.user.role === 'superadmin' ? u.role !== 'superadmin' : (u.role === 'accountant' || u.role === 'viewer');
  V.users = function () {
    const canManage = has('users.manage');
    const sname = id => { const s = S.data.stores.find(x => x.id === id); return s ? s.name : ''; };
    const rows = S.users.map(u => `<tr><td>${esc(u.fullName)}</td><td>${esc(u.username)}</td><td><span class='pill'>${esc(t(u.role))}</span></td>
      <td>${u.role === 'superadmin' ? esc(t('allStores')) : esc((u.stores || []).map(sname).filter(Boolean).join(', '))}</td>
      <td><span class='pill ${u.disabled ? 'red' : 'green'}'>${esc(u.disabled ? t('disabledLbl') : t('active'))}</span></td><td>${u.lastActive ? esc(new Date(u.lastActive).toLocaleString()) : '-'}</td>
      <td style='white-space:nowrap'>${canManage && canTouch(u) ? `<button class='btn small' data-act='openUser' data-id='${esc(u.id)}'>${esc(t('edit'))}</button> <button class='btn small' data-act='openReset' data-id='${esc(u.id)}'>${esc(t('resetPassword'))}</button> <button class='btn small' data-act='toggleUser' data-id='${esc(u.id)}'>${esc(u.disabled ? t('enable') : t('disable'))}</button> <button class='btn small danger' data-act='askRemoveUser' data-id='${esc(u.id)}'>${esc(t('remove'))}</button>` : ''}</td></tr>`).join('');
    let roleCard = '';
    if (has('permissions.manage')) {
      const role = S.roleEdit || 'accountant', cur = (S.roles && S.roles[role]) || [];
      roleCard = `<div class='card' style='margin-top:16px'><h3>${esc(t('rolePerms'))}</h3>
        <div class='toolbar'><select class='input' data-change='roleEdit'>${['admin', 'accountant', 'viewer'].map(r => `<option value='${r}'${r === role ? ' selected' : ''}>${esc(t(r))}</option>`).join('')}</select><button class='btn primary' data-act='saveRole'>${esc(t('save'))}</button></div>
        <div class='perm-grid' id='roleForm'>${ALL_PERMS.map(p => `<label><input type='checkbox' name='${p}'${cur.indexOf(p) >= 0 ? ' checked' : ''}> ${esc(permLabel(p))}</label>`).join('')}</div></div>`;
    }
    return `<div class='page-title'><h2>${esc(t('users'))}</h2>${canManage ? `<button class='btn primary' data-act='openUser'>+ ${esc(t('addUser'))}</button>` : ''}</div>
      <div class='card'>${rows ? table([t('fullName'), t('username'), t('role'), t('stores'), t('status'), t('lastActive'), ''], rows) : noData()}</div>${roleCard}`;
  };
  changes.roleEdit = function (el) { S.roleEdit = el.value; render(); };
  acts.saveRole = async function () {
    const f = readForm('#roleForm');
    await call('roles:set', { role: S.roleEdit || 'accountant', permissions: ALL_PERMS.filter(p => f[p]) });
    await refreshAll(); toast(t('saved'));
  };
  acts.openUser = function (el) {
    const id = el && el.dataset ? el.dataset.id : null;
    const u = id ? S.users.find(x => x.id === id) : { role: 'accountant', stores: [], grant: [], deny: [], fullName: '' };
    if (!u) return;
    const roles = S.user.role === 'superadmin' ? ['admin', 'accountant', 'viewer'] : ['accountant', 'viewer'];
    const pstate = p => ((u.grant || []).indexOf(p) >= 0 ? 'grant' : ((u.deny || []).indexOf(p) >= 0 ? 'deny' : ''));
    openModal(`<h3>${esc(id ? t('editUser') : t('addUser'))}</h3><input type='hidden' name='id' value='${esc(id || '')}'>
      <div class='row2'>${fld(t('fullName'), 'fullName', u.fullName || '')}${id ? '' : fld(t('username'), 'username', '')}</div>
      ${id ? '' : fld(t('password'), 'password', '', `type='password'`)}
      ${sel(t('role'), 'role', roles.map(r => [r, t(r)]), u.role)}
      <div class='field'><label>${esc(t('storesAccess'))}</label><div class='perm-grid' id='storeChecks'>${S.data.stores.map(s => `<label><input type='checkbox' name='${esc(s.id)}'${(u.stores || []).indexOf(s.id) >= 0 ? ' checked' : ''}> ${esc(s.name)}</label>`).join('')}</div></div>
      <div class='field'><label>${esc(t('extraPerms'))}</label><div class='perm-grid' id='permSel'>${ALL_PERMS.map(p => `<label>${esc(permLabel(p))} <select class='input' style='padding:3px' name='${p}'><option value=''>${esc(t('permDefault'))}</option><option value='grant'${pstate(p) === 'grant' ? ' selected' : ''}>${esc(t('permAllow'))}</option><option value='deny'${pstate(p) === 'deny' ? ' selected' : ''}>${esc(t('permBlock'))}</option></select></label>`).join('')}</div></div>
      ${modalButtons('saveUser')}`, true);
  };
  acts.saveUser = async function () {
    const f = readForm('#modalRoot'), st = readForm('#storeChecks'), ps = readForm('#permSel');
    const stores = S.data.stores.map(s => s.id).filter(i => st[i]);
    const grant = ALL_PERMS.filter(p => ps[p] === 'grant'), deny = ALL_PERMS.filter(p => ps[p] === 'deny');
    if (f.id) await call('users:update', { id: f.id, data: { fullName: f.fullName, role: f.role, stores, grant, deny } });
    else await call('users:add', { fullName: f.fullName, username: f.username, password: f.password, role: f.role, stores, grant, deny });
    closeModal(); await refreshAll(); toast(t('saved'));
  };
  acts.openReset = function (el) {
    openModal(`<h3>${esc(t('resetPassword'))}</h3><input type='hidden' name='id' value='${esc(el.dataset.id)}'>${fld(t('newPassword'), 'password', '', `type='password'`)}${modalButtons('saveReset')}`);
  };
  acts.saveReset = async function () {
    const f = readForm('#modalRoot');
    await call('users:reset', { id: f.id, password: f.password });
    closeModal(); toast(t('saved'));
  };
  acts.toggleUser = async function (el) {
    const u = S.users.find(x => x.id === el.dataset.id);
    if (!u) return;
    await call('users:update', { id: u.id, data: { disabled: !u.disabled } });
    await refreshAll(); toast(t('saved'));
  };
  acts.askRemoveUser = function (el) {
    openModal(`<h3>${esc(t('confirmDelete'))}</h3><div class='actions'><button class='btn' data-act='closeModal'>${esc(t('cancel'))}</button><button class='btn danger' data-act='doRemoveUser' data-id='${esc(el.dataset.id)}'>${esc(t('remove'))}</button></div>`);
  };
  acts.doRemoveUser = async function (el) {
    await call('users:remove', { id: el.dataset.id });
    closeModal(); await refreshAll(); toast(t('saved'));
  };

  // ---------- stores ----------
  acts.openStore = function (el) {
    const id = el && el.dataset ? el.dataset.id : null;
    const s = id ? S.data.stores.find(x => x.id === id) : { name: '', phone: '' };
    if (!s) return;
    openModal(`<h3>${esc(id ? t('editStore') : t('addStore'))}</h3><input type='hidden' name='id' value='${esc(id || '')}'>${fld(t('storeName'), 'name', s.name)}${fld(t('phone'), 'phone', s.phone || '')}${modalButtons('saveStore')}`);
  };
  acts.saveStore = async function () {
    const f = readForm('#modalRoot');
    if (!String(f.name).trim()) throw new Error(t('needName'));
    const saved = await call('data:save', { type: 'stores', id: f.id || null, fields: { name: String(f.name).trim(), phone: f.phone } });
    if (!f.id && saved) S.storeId = saved.id;
    closeModal(); await refreshAll(); toast(t('saved'));
  };

  // ---------- settings ----------
  V.settings = function () {
    const sh = S.sync && S.sync.sharedDir, canSet = has('settings.manage');
    const storeRows = S.data.stores.map(s => `<tr><td>${esc(s.name)}</td><td>${esc(s.phone || '')}</td><td>${has('stores.manage') ? `<button class='btn small' data-act='openStore' data-id='${esc(s.id)}'>${esc(t('edit'))}</button>` : ''}</td></tr>`).join('');
    return `<div class='page-title'><h2>${esc(t('settings'))}</h2></div>
      <div class='grid cols-2'>
        <div class='card'><h3>${esc(t('cloud'))}</h3><p>${sh ? esc(sh) : esc(t('noFolder'))}</p><p class='sub'>${esc(t('pendingN'))}: ${num(S.sync && S.sync.pending)}</p>
          <div class='toolbar'>${canSet ? `<button class='btn primary' data-act='chooseFolder'>${esc(t('chooseFolder'))}</button>` : ''}<button class='btn' data-act='syncNow'>${esc(t('syncNow'))}</button>${canSet ? `<button class='btn' data-act='backup'>${esc(t('backupNow'))}</button>` : ''}</div></div>
        <div class='card'><h3>${esc(t('preferences'))}</h3>
          <div class='field'><label>${esc(t('language'))}</label>${langSelect()}</div>
          <div class='field'><label>${esc(t('currency'))}</label>${currencySelect()}</div>
          <div class='field'><label>${esc(t('rate'))}</label><input class='input' type='number' value='${num(S.rate)}' data-change='rate'></div>
          <button class='btn' data-act='openPw'>${esc(t('changePassword'))}</button></div>
        <div class='card' style='grid-column:1/-1'><div class='page-title'><h3>${esc(t('stores'))}</h3>${has('stores.manage') ? `<button class='btn primary small' data-act='openStore'>+ ${esc(t('addStore'))}</button>` : ''}</div>${storeRows ? table([t('storeName'), t('phone'), ''], storeRows) : noData()}</div>
      </div>`;
  };
  changes.rate = function (el) { S.rate = num(el.value) || 1500; prefs.set('rate', S.rate); render(); };
  acts.syncNow = async function () { await call('sync:now'); await refreshAll(); toast(t('synced')); };
  acts.backup = async function () { const n = await call('backup:create'); toast(t('backupDone') + ': ' + n); };
  acts.openPw = function () {
    openModal(`<h3>${esc(t('changePassword'))}</h3>${fld(t('oldPassword'), 'oldPassword', '', `type='password'`)}${fld(t('newPassword'), 'newPassword', '', `type='password'`)}${modalButtons('savePw')}`);
  };
  acts.savePw = async function () {
    const f = readForm('#modalRoot');
    await call('auth:changePassword', { oldPassword: f.oldPassword, newPassword: f.newPassword });
    closeModal(); toast(t('saved'));
  };
})();

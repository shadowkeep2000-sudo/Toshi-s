'use strict';
(function () {
  const TS = window.TS;
  const { S, V, acts, changes, call, esc, num, sum, today, dt, has, mine, store, money, toast, openModal, closeModal, readForm, fld, sel, modalButtons, askDelete, noStore, expenseForMonth, refreshAll } = TS;

  const paidOf = o => sum(S.data.payments.filter(p => p.orderId === o.id).map(p => num(p.amount)));
  const owedOf = o => Math.max(0, num(o.total) - paidOf(o));
  const custName = o => { const c = S.data.customers.find(x => x.id === o.customerId); return c ? c.name : (o.customerName || '-'); };
  const ordersOf = c => mine('orders').filter(o => o.customerId === c.id);
  const owedBy = c => sum(ordersOf(c).map(owedOf));
  Object.assign(TS, { paidOf, owedOf, custName, ordersOf, owedBy });

  const byDateDesc = (a, b) => String(b.date).localeCompare(String(a.date));
  const statusPill = s => `<span class='pill ${s === 'delivered' ? 'green' : (s === 'working' ? 'amber' : '')}'>${esc(t(s || 'pending'))}</span>`;
  const THEMES = [['clean', 'themeClean'], ['aura', 'themeAura'], ['grid', 'themeGrid'], ['warm', 'themeWarm']];

  function nextNumber() {
    const n = mine('orders').map(o => parseInt(String(o.number).split('').filter(ch => ch >= '0' && ch <= '9').join(''), 10)).filter(x => x > 0);
    return 'INV-' + (n.length ? Math.max(...n) + 1 : 1001);
  }

  // ---------- dashboard ----------
  function chartSvg(rev, cost, showCost) {
    const W = 560, H = 200, pad = 16, max = Math.max(1, ...rev, ...(showCost ? cost : [0]));
    const bw = (W - pad * 2) / 12;
    let g = '';
    for (let m = 0; m < 12; m++) {
      const x = pad + m * bw, h1 = rev[m] / max * (H - 36), h2 = showCost ? cost[m] / max * (H - 36) : 0;
      const w = showCost ? bw / 2 - 4 : bw - 8;
      g += `<rect x='${x + 3}' y='${H - 20 - h1}' width='${w}' height='${h1}' rx='3' fill='#8b5cf6'/>`;
      if (showCost) g += `<rect x='${x + bw / 2 + 1}' y='${H - 20 - h2}' width='${w}' height='${h2}' rx='3' fill='#fb7185'/>`;
      g += `<text x='${x + bw / 2}' y='${H - 6}' font-size='10' text-anchor='middle' fill='#6b6880'>${m + 1}</text>`;
    }
    return `<svg viewBox='0 0 ${W} ${H}' width='100%'>${g}</svg>`;
  }

  V.dashboard = function () {
    if (!store()) return noStore();
    const y = S.year, rev = Array(12).fill(0), cost = Array(12).fill(0), canProfit = has('profit.view');
    mine('orders').forEach(o => { const d = dt(o.date); if (d.getFullYear() === y) { rev[d.getMonth()] += num(o.total); cost[d.getMonth()] += num(o.cost); } });
    mine('assets').forEach(a => { const d = dt(a.date); if (d.getFullYear() === y) cost[d.getMonth()] += num(a.price); });
    mine('expenses').forEach(e => { for (let m = 0; m < 12; m++) cost[m] += expenseForMonth(e, y, m); });
    const R = sum(rev), C = sum(cost), P = R - C, M = R ? P / R * 100 : 0;
    const low = mine('supplies').filter(s => num(s.quantity) <= num(s.minQty));
    const debtors = mine('customers').map(c => ({ c, owed: owedBy(c) })).filter(x => x.owed > 0);
    const yrs = []; for (let i = 0; i < 5; i++) yrs.push(new Date().getFullYear() - i);
    const latest = mine('orders').slice().sort(byDateDesc).slice(0, 6);
    const stat = (label, value, cls) => `<div class='card stat'><div class='label'>${esc(label)}</div><div class='value ${cls || ''}'>${value}</div></div>`;
    const alertHtml = (low.length || debtors.length)
      ? low.map(s => `<div style='margin-bottom:8px'><span class='pill amber'>${esc(t('lowStock'))}</span> ${esc(s.name)}: ${num(s.quantity)}</div>`).join('')
        + debtors.map(x => `<div style='margin-bottom:8px'><span class='pill red'>${esc(t('owed'))}</span> ${esc(x.c.name)} ${esc(t('owesMsg'))} ${money(x.owed)}</div>`).join('')
      : `<div class='empty'>${esc(t('noAlerts'))}</div>`;
    const latestHtml = latest.length
      ? `<div class='table-wrap'><table><thead><tr><th>${esc(t('orderNo'))}</th><th>${esc(t('customer'))}</th><th>${esc(t('total'))}</th><th>${esc(t('status'))}</th></tr></thead><tbody>${latest.map(o => `<tr><td>${esc(o.number)}</td><td>${esc(custName(o))}</td><td>${money(o.total)}</td><td>${statusPill(o.status)}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class='empty'>${esc(t('noData'))}</div>`;
    return `<div class='page-title'><div><h2>${esc(t('dashboard'))}</h2><div class='sub'>${esc(store().name)}</div></div>
      <select class='input' style='width:auto' data-change='year'>${yrs.map(v => `<option${v === y ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class='grid cols-4'>${stat(t('revenue'), money(R))}${canProfit ? stat(t('costs'), money(C)) + stat(t('profit'), money(P), P >= 0 ? 'profit' : 'loss') + stat(t('margin'), M.toFixed(1) + '%') : stat(t('orders'), mine('orders').length)}</div>
      <div class='grid cols-2' style='margin-top:16px'>
        <div class='card'><h3>${esc(t('revenue'))}${canProfit ? ' / ' + esc(t('costs')) : ''}</h3>${chartSvg(rev, cost, canProfit)}</div>
        <div class='card'><h3>${esc(t('alerts'))}</h3>${alertHtml}</div></div>
      <div class='card' style='margin-top:16px'><h3>${esc(t('latestOrders'))}</h3>${latestHtml}</div>`;
  };

  // ---------- orders ----------
  V.orders = function () {
    if (!store()) return noStore();
    const q = S.search.toLowerCase();
    const rows = mine('orders').filter(o => (!S.filter || o.status === S.filter) && (!q || (String(o.number) + ' ' + custName(o) + ' ' + String(o.item)).toLowerCase().indexOf(q) >= 0)).sort(byDateDesc);
    const body = rows.map(o => `<tr><td>${esc(o.number)}</td><td>${esc(o.date)}</td><td>${esc(custName(o))}</td><td>${esc(o.item)} x ${num(o.quantity)}</td><td>${money(o.total)}</td><td>${money(paidOf(o))}</td>
      <td>${owedOf(o) > 0 ? `<span class='pill red'>${money(owedOf(o))}</span>` : `<span class='pill green'>${esc(t('paid'))}</span>`}</td><td>${statusPill(o.status)}</td>
      <td style='white-space:nowrap'><button class='btn small' data-act='invoice' data-id='${esc(o.id)}'>${esc(t('invoice'))}</button>
      ${has('payments.record') && owedOf(o) > 0 ? `<button class='btn small' data-act='pay' data-id='${esc(o.id)}'>${esc(t('pay'))}</button>` : ''}
      ${has('orders.edit') ? `<button class='btn small' data-act='openOrder' data-id='${esc(o.id)}'>${esc(t('edit'))}</button>` : ''}
      ${has('orders.delete') ? `<button class='btn small danger' data-act='delOrder' data-id='${esc(o.id)}'>${esc(t('delete'))}</button>` : ''}</td></tr>`).join('');
    return `<div class='page-title'><h2>${esc(t('orders'))}</h2>${has('orders.create') ? `<button class='btn primary' data-act='openOrder'>+ ${esc(t('newOrder'))}</button>` : ''}</div>
      <div class='toolbar'><input id='q' class='input' placeholder='${esc(t('search'))}' value='${esc(S.search)}'>
        <select class='input' data-change='filter'><option value=''>${esc(t('all'))}</option>${['pending', 'working', 'delivered'].map(s => `<option value='${s}'${S.filter === s ? ' selected' : ''}>${esc(t(s))}</option>`).join('')}</select></div>
      <div class='card'>${rows.length ? `<div class='table-wrap'><table><thead><tr><th>${esc(t('orderNo'))}</th><th>${esc(t('date'))}</th><th>${esc(t('customer'))}</th><th>${esc(t('item'))}</th><th>${esc(t('total'))}</th><th>${esc(t('paid'))}</th><th>${esc(t('owed'))}</th><th>${esc(t('status'))}</th><th>${esc(t('actions'))}</th></tr></thead><tbody>${body}</tbody></table></div>` : `<div class='empty'>${esc(t('noData'))}</div>`}</div>`;
  };


  // ---------- item suggestions ----------
  // Names come from the saved suggestion list, supplies, and past orders. Hidden names never appear.
  function itemSuggestions() {
    const hidden = new Set(mine('catalog').filter(c => c.hidden).map(c => String(c.name).trim().toLowerCase()));
    const seen = new Set(), out = [];
    const add = n => { const k = String(n || '').trim(); const key = k.toLowerCase(); if (k && !seen.has(key) && !hidden.has(key)) { seen.add(key); out.push(k); } };
    mine('catalog').filter(c => !c.hidden).forEach(c => add(c.name));
    mine('supplies').forEach(x => add(x.name));
    mine('orders').forEach(o => add(o.item));
    return out.sort((a, b) => a.localeCompare(b));
  }
  TS.itemSuggestions = itemSuggestions;

  acts.openOrder = function (el) {
    const id = el && el.dataset ? el.dataset.id : null;
    const o = id ? S.data.orders.find(x => x.id === id) : { number: nextNumber(), date: today(), quantity: 1, unitPrice: '', cost: 0, status: 'pending', theme: 'clean', item: '', customerId: '', customerName: '', notes: '' };
    if (!o) return;
    const custs = [['', t('walkIn')]].concat(mine('customers').map(c => [c.id, c.name]));
    openModal(`<h3>${esc(id ? t('editOrder') : t('newOrder'))}</h3><input type='hidden' name='id' value='${esc(id || '')}'>
      <div class='row2'>${fld(t('orderNo'), 'number', o.number)}${fld(t('date'), 'date', o.date, `type='date'`)}</div>
      <div class='row2'>${sel(t('customer'), 'customerId', custs, o.customerId)}${fld(t('customerName'), 'customerName', o.customerName)}</div>
      ${fld(t('item'), 'item', o.item, `list='itemList' autocomplete='off'`)}<datalist id='itemList'>${itemSuggestions().map(n => `<option value='${esc(n)}'>`).join('')}</datalist>
      <div class='row2'>${fld(t('quantity'), 'quantity', o.quantity, `type='number' min='1'`)}${fld(t('unitPrice'), 'unitPrice', o.unitPrice, `type='number' min='0'`)}</div>
      <div class='row2'>${fld(t('orderCost'), 'cost', o.cost, `type='number' min='0'`)}${sel(t('status'), 'status', [['pending', t('pending')], ['working', t('working')], ['delivered', t('delivered')]], o.status)}</div>
      ${sel(t('theme'), 'theme', THEMES.map(x => [x[0], t(x[1])]), o.theme)}${fld(t('notes'), 'notes', o.notes)}${modalButtons('saveOrder')}`);
  };
  acts.saveOrder = async function () {
    const f = readForm('#modalRoot');
    if (!String(f.item).trim()) throw new Error(t('needItem'));
    const qty = num(f.quantity), price = num(f.unitPrice);
    const fields = { number: f.number, date: f.date, customerId: f.customerId, customerName: f.customerName, item: String(f.item).trim(), quantity: qty, unitPrice: price, total: qty * price, cost: num(f.cost), status: f.status, theme: f.theme, notes: f.notes };
    if (!f.id) fields.storeId = S.storeId;
    await call('data:save', { type: 'orders', id: f.id || null, fields });
    // Using a name that was deleted from the suggestions brings it back.
    const hid = mine('catalog').find(c => c.hidden && String(c.name).trim().toLowerCase() === fields.item.toLowerCase());
    if (hid && has('orders.edit')) await call('data:save', { type: 'catalog', id: hid.id, fields: { hidden: false } });
    closeModal(); await refreshAll(); toast(t('saved'));
  };
  acts.delOrder = el => askDelete('orders', el.dataset.id);

  // ---------- payments ----------
  acts.pay = function (el) {
    const o = S.data.orders.find(x => x.id === el.dataset.id);
    if (!o) return;
    openModal(`<h3>${esc(t('recordPayment'))} - ${esc(o.number)}</h3><p>${esc(t('owed'))}: <b>${money(owedOf(o))}</b></p>
      <input type='hidden' name='orderId' value='${esc(o.id)}'>${fld(t('amount'), 'amount', owedOf(o), `type='number' min='0'`)}${fld(t('date'), 'date', today(), `type='date'`)}${modalButtons('savePay')}`);
  };
  acts.savePay = async function () {
    const f = readForm('#modalRoot'), o = S.data.orders.find(x => x.id === f.orderId);
    if (!o) return;
    if (num(f.amount) <= 0) throw new Error(t('needAmount'));
    await call('data:save', { type: 'payments', id: null, fields: { storeId: o.storeId, orderId: o.id, customerId: o.customerId, amount: num(f.amount), date: f.date } });
    closeModal(); await refreshAll(); toast(t('saved'));
  };

  // ---------- invoices ----------
  function invoiceHtml(o) {
    const st = store(), c = S.data.customers.find(x => x.id === o.customerId);
    return `<div id='printArea' class='invoice inv-${esc(o.theme || 'clean')}'>
      <div style='display:flex;justify-content:space-between;align-items:center;gap:16px'>
        <div style='display:flex;align-items:center;gap:10px'><img src='logo.svg' width='42' height='42' alt=''><div><div style='font-weight:800;font-size:20px'>${esc(st ? st.name : 'Toshis')}</div><div style='color:#6b6880;font-size:12px'>${esc((st && st.phone) || '')}</div></div></div>
        <div style='text-align:end'><div style='font-weight:800;font-size:18px'>${esc(t('invoice'))}</div><div>${esc(o.number)}</div><div style='color:#6b6880'>${esc(o.date)}</div></div></div>
      <hr style='border:0;border-top:1px solid #e8e6f2;margin:18px 0'>
      <div style='margin-bottom:14px'><b>${esc(t('customer'))}:</b> ${esc(custName(o))}${c && c.phone ? ' - ' + esc(c.phone) : ''}</div>
      <table><thead><tr><th>${esc(t('item'))}</th><th>${esc(t('quantity'))}</th><th>${esc(t('unitPrice'))}</th><th>${esc(t('total'))}</th></tr></thead>
      <tbody><tr><td>${esc(o.item)}</td><td>${num(o.quantity)}</td><td>${money(o.unitPrice)}</td><td>${money(o.total)}</td></tr></tbody></table>
      <div style='margin-top:16px;text-align:end;line-height:1.9'><div>${esc(t('total'))}: <b>${money(o.total)}</b></div><div>${esc(t('paid'))}: ${money(paidOf(o))}</div><div style='font-size:17px'>${esc(t('owed'))}: <b>${money(owedOf(o))}</b></div></div>
      ${o.notes ? `<p style='color:#6b6880'>${esc(o.notes)}</p>` : ''}</div>`;
  }
  acts.invoice = function (el) {
    const o = S.data.orders.find(x => x.id === el.dataset.id);
    if (!o) return;
    openModal(`<div class='no-print' style='display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap'>
      <select class='input' style='width:auto' data-change='theme'>${THEMES.map(x => `<option value='${x[0]}'${(o.theme || 'clean') === x[0] ? ' selected' : ''}>${esc(t(x[1]))}</option>`).join('')}</select>
      <button class='btn primary' data-act='printNow'>${esc(t('print'))}</button>
      ${has('reports.export') ? `<button class='btn' data-act='pdfNow' data-name='${esc(o.number)}.pdf'>${esc(t('savePdf'))}</button>` : ''}
      <button class='btn' data-act='closeModal'>${esc(t('close'))}</button></div>${invoiceHtml(o)}`, true);
  };
  acts.printNow = function () { window.print(); };
  acts.pdfNow = async function (el) { const p = await call('print:pdf', { defaultName: el.dataset.name }); if (p) toast(t('saved')); };
  changes.theme = function (el) { const a = document.getElementById('printArea'); if (a) a.className = 'invoice inv-' + el.value; };

  // ---------- customers ----------
  V.customers = function () {
    if (!store()) return noStore();
    const q = S.search.toLowerCase();
    const rows = mine('customers').filter(c => !q || (String(c.name) + ' ' + String(c.phone || '')).toLowerCase().indexOf(q) >= 0).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const body = rows.map(c => { const os = ordersOf(c), owed = owedBy(c); return `<tr><td>${esc(c.name)}</td><td>${esc(c.phone || '')}</td><td>${os.length}</td><td>${money(sum(os.map(o => num(o.total))))}</td>
      <td>${owed > 0 ? `<span class='pill red'>${money(owed)}</span>` : `<span class='pill green'>0</span>`}</td>
      <td style='white-space:nowrap'><button class='btn small' data-act='statement' data-id='${esc(c.id)}'>${esc(t('statement'))}</button>
      ${has('customers.edit') ? `<button class='btn small' data-act='openCustomer' data-id='${esc(c.id)}'>${esc(t('edit'))}</button>` : ''}
      ${has('customers.delete') ? `<button class='btn small danger' data-act='delCustomer' data-id='${esc(c.id)}'>${esc(t('delete'))}</button>` : ''}</td></tr>`; }).join('');
    return `<div class='page-title'><h2>${esc(t('customers'))}</h2>${has('customers.create') ? `<button class='btn primary' data-act='openCustomer'>+ ${esc(t('addCustomer'))}</button>` : ''}</div>
      <div class='toolbar'><input id='q' class='input' placeholder='${esc(t('search'))}' value='${esc(S.search)}'></div>
      <div class='card'>${rows.length ? `<div class='table-wrap'><table><thead><tr><th>${esc(t('name'))}</th><th>${esc(t('phone'))}</th><th>${esc(t('count'))}</th><th>${esc(t('ordered'))}</th><th>${esc(t('owed'))}</th><th>${esc(t('actions'))}</th></tr></thead><tbody>${body}</tbody></table></div>` : `<div class='empty'>${esc(t('noData'))}</div>`}</div>`;
  };
  acts.openCustomer = function (el) {
    const id = el && el.dataset ? el.dataset.id : null;
    const c = id ? S.data.customers.find(x => x.id === id) : { name: '', phone: '', notes: '' };
    if (!c) return;
    openModal(`<h3>${esc(id ? t('editCustomer') : t('addCustomer'))}</h3><input type='hidden' name='id' value='${esc(id || '')}'>
      ${fld(t('name'), 'name', c.name)}${fld(t('phone'), 'phone', c.phone || '')}${fld(t('notes'), 'notes', c.notes || '')}${modalButtons('saveCustomer')}`);
  };
  acts.saveCustomer = async function () {
    const f = readForm('#modalRoot');
    if (!String(f.name).trim()) throw new Error(t('needName'));
    const fields = { name: String(f.name).trim(), phone: f.phone, notes: f.notes };
    if (!f.id) fields.storeId = S.storeId;
    await call('data:save', { type: 'customers', id: f.id || null, fields });
    closeModal(); await refreshAll(); toast(t('saved'));
  };
  acts.delCustomer = el => askDelete('customers', el.dataset.id);
  acts.statement = function (el) {
    const c = S.data.customers.find(x => x.id === el.dataset.id);
    if (!c) return;
    const os = ordersOf(c).sort(byDateDesc);
    openModal(`<h3>${esc(c.name)} - ${esc(t('statement'))}</h3>
      <div class='table-wrap'><table><thead><tr><th>${esc(t('orderNo'))}</th><th>${esc(t('date'))}</th><th>${esc(t('total'))}</th><th>${esc(t('paid'))}</th><th>${esc(t('owed'))}</th><th></th></tr></thead>
      <tbody>${os.map(o => `<tr><td>${esc(o.number)}</td><td>${esc(o.date)}</td><td>${money(o.total)}</td><td>${money(paidOf(o))}</td><td>${money(owedOf(o))}</td><td>${has('payments.record') && owedOf(o) > 0 ? `<button class='btn small' data-act='pay' data-id='${esc(o.id)}'>${esc(t('pay'))}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <p style='text-align:end'>${esc(t('balance'))}: <b>${money(owedBy(c))}</b></p>
      <div class='actions'><button class='btn' data-act='closeModal'>${esc(t('close'))}</button></div>`, true);
  };
})();

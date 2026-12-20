'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store } = require('./store');
const { Auth } = require('./auth');

let win = null;
let store = null;
let auth = null;

// Only one copy of the app may run on a computer.
if (!app.requestSingleInstanceLock()) { app.quit(); }

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1024, minHeight: 680,
    title: 'Toshis',
    backgroundColor: '#f6f5fb',
    icon: path.join(__dirname, '..', 'renderer', 'logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Links open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

// Wrap a handler so errors reach the screen as a friendly message.
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try { return { ok: true, data: await fn(...args) }; }
    catch (e) { return { ok: false, error: String(e.message || e) }; }
  });
}

function scopedStoreId(storeId) {
  auth.requireStore(storeId);
  return storeId;
}

function registerHandlers() {
  // ----- start-up and sign in -----
  handle('app:status', () => ({
    needsSetup: auth.needsSetup(),
    signedIn: auth.publicUser(auth.current()),
    sharedDir: store.sharedDir,
    deviceId: store.deviceId
  }));
  handle('auth:setup', (d) => auth.createSuperAdmin(d.username, d.password, d.fullName));
  handle('auth:signIn', (d) => auth.signIn(d.username, d.password));
  handle('auth:signOut', () => { auth.signOut(); return true; });
  handle('auth:changePassword', (d) => auth.changeOwnPassword(d.oldPassword, d.newPassword));

  // ----- users and permissions -----
  handle('users:list', () => auth.listUsers());
  handle('users:add', (d) => auth.addUser(d));
  handle('users:update', (d) => auth.updateUser(d.id, d.data));
  handle('users:reset', (d) => auth.resetPassword(d.id, d.password));
  handle('users:remove', (d) => auth.removeUser(d.id));
  handle('roles:get', () => { auth.require('users.view'); return auth.rolePermissions(); });
  handle('roles:set', (d) => auth.setRolePermissions(d.role, d.permissions));

  // ----- generic data, always checked -----
  // Each data type maps to the permission needed to see or change it.
  const RULES = {
    stores:    { view: 'dashboard.view',  edit: 'stores.manage',    del: 'stores.manage' },
    orders:    { view: 'orders.view',     edit: 'orders.edit',      del: 'orders.delete', create: 'orders.create' },
    customers: { view: 'customers.view',  edit: 'customers.edit',   del: 'customers.delete', create: 'customers.create' },
    payments:  { view: 'orders.view',     edit: 'payments.record',  del: 'orders.delete', create: 'payments.record' },
    supplies:  { view: 'inventory.view',  edit: 'inventory.edit',   del: 'inventory.edit', create: 'inventory.edit' },
    assets:    { view: 'inventory.view',  edit: 'inventory.edit',   del: 'inventory.edit', create: 'inventory.edit' },
    expenses:  { view: 'expenses.view',   edit: 'expenses.edit',    del: 'expenses.delete', create: 'expenses.create' },
    categories:{ view: 'dashboard.view',  edit: 'inventory.edit',   del: 'inventory.edit',  create: 'inventory.edit' },
    catalog:   { view: 'orders.view',     edit: 'orders.edit',      del: 'orders.edit',     create: 'orders.create' }
  };

  handle('data:list', (d) => {
    const rule = RULES[d.type];
    if (!rule) throw new Error('Unknown data type.');
    const me = auth.require(rule.view);
    let rows = store.list(d.type);
    if (d.type === 'stores') {
      rows = rows.filter(s => me.role === 'superadmin' || (me.stores || []).includes(s.id));
    } else {
      // Only rows of stores this user may open.
      rows = rows.filter(r => me.role === 'superadmin' || (me.stores || []).includes(r.storeId));
    }
    return rows.map(({ _fieldTimes, ...r }) => r);
  });

  handle('data:save', (d) => {
    const rule = RULES[d.type];
    if (!rule) throw new Error('Unknown data type.');
    const isNew = !d.id;
    const me = auth.require(isNew && rule.create ? rule.create : rule.edit);
    const id = d.id || store.newId();
    const fields = Object.assign({}, d.fields);
    delete fields.id; delete fields.passwordHash;
    if (d.type !== 'stores') {
      const existing = store.get(d.type, id);
      const sid = existing ? existing.storeId : fields.storeId;
      scopedStoreId(sid);
      if (existing) delete fields.storeId; // a record never moves to another store
    }
    const saved = store.put(d.type, id, fields, me.id);
    if (d.type === 'stores' && isNew && me.role !== 'superadmin') {
      // the creator is added to the new store after it is saved
      store.put('users', me.id, { stores: (me.stores || []).concat(id) }, me.id);
    }
    return saved;
  });

  handle('data:delete', (d) => {
    const rule = RULES[d.type];
    if (!rule) throw new Error('Unknown data type.');
    const me = auth.require(rule.del);
    const existing = store.get(d.type, d.id);
    if (!existing) return true;
    if (d.type !== 'stores') scopedStoreId(existing.storeId);
    else auth.requireStore(d.id);
    store.remove(d.type, d.id, me.id);
    return true;
  });

  // ----- activity log -----
  handle('activity:list', () => {
    auth.require('activity.view');
    const names = {};
    store.list('users').forEach(u => { names[u.id] = u.fullName || u.username; });
    return store.list('activity')
      .sort((a, b) => b.at - a.at).slice(0, 2000)
      .map(a => ({ ...a, byName: names[a.by] || a.by }));
  });

  // ----- sync and Google Drive folder -----
  handle('sync:now', () => { auth.current(); return store.sync(); });
  handle('sync:state', () => ({
    sharedDir: store.sharedDir,
    pending: store.pendingCount(),
    last: store.lastSync || null
  }));
  handle('sync:chooseFolder', async () => {
    // Before anyone signs in, a new computer must be able to join the shared folder.
    if (auth.current()) auth.require('settings.manage');
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose the shared Google Drive folder for Toshis',
      properties: ['openDirectory', 'createDirectory']
    });
    if (r.canceled || !r.filePaths[0]) return null;
    store.setSharedDir(r.filePaths[0]);
    return r.filePaths[0];
  });

  // ----- backups -----
  handle('backup:create', async () => {
    auth.require('settings.manage');
    return makeBackup(true);
  });
  handle('backup:list', () => {
    auth.require('settings.manage');
    const dir = path.join(app.getPath('userData'), 'backups');
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort().reverse().slice(0, 30);
  });

  // ----- saving files from the screens (PDF, Excel) -----
  handle('file:save', async (d) => {
    auth.current();
    const r = await dialog.showSaveDialog(win, { defaultPath: d.defaultName });
    if (r.canceled || !r.filePath) return null;
    const buf = d.base64 ? Buffer.from(d.base64, 'base64') : Buffer.from(String(d.text || ''), 'utf8');
    fs.writeFileSync(r.filePath, buf);
    return r.filePath;
  });
  handle('print:pdf', async (d) => {
    auth.require('reports.export');
    const r = await dialog.showSaveDialog(win, { defaultPath: d.defaultName || 'toshis.pdf' });
    if (r.canceled || !r.filePath) return null;
    const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
    fs.writeFileSync(r.filePath, pdf);
    return r.filePath;
  });
}

// A backup is one file holding everything, saved on this computer and, if set, in the Drive folder.
function makeBackup(manual) {
  const stamp = new Date().toISOString().slice(0, 10);
  const everything = {};
  Object.keys(store.state.entities).forEach(type => {
    if (type === 'activity') return;
    everything[type] = store.list(type).map(({ _fieldTimes, ...r }) => r);
  });
  const json = JSON.stringify({ app: 'toshis', made: Date.now(), data: everything }, null, 1);
  const dir = path.join(app.getPath('userData'), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const name = 'toshis-backup-' + stamp + '.json';
  fs.writeFileSync(path.join(dir, name), json);
  if (store.sharedDir) {
    try {
      const sd = path.join(store.sharedDir, 'backups');
      fs.mkdirSync(sd, { recursive: true });
      fs.writeFileSync(path.join(sd, name), json);
    } catch (e) { /* offline, fine */ }
  }
  // Keep only the newest 30 backups on this computer.
  fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort().reverse().slice(30)
    .forEach(n => { try { fs.unlinkSync(path.join(dir, n)); } catch (e) { /* ignore */ } });
  return name;
}

app.whenReady().then(() => {
  store = new Store(path.join(app.getPath('userData'), 'toshis-data'));
  auth = new Auth(store);
  registerHandlers();
  createWindow();

  // Sync every 15 seconds and tell the screens when something new arrived.
  store.onChange(() => { if (win && !win.isDestroyed()) win.webContents.send('data:changed'); });
  setInterval(() => {
    const r = store.sync();
    if (win && !win.isDestroyed()) win.webContents.send('sync:update', {
      sharedDir: store.sharedDir, pending: store.pendingCount(), last: r
    });
  }, 15000);

  // One automatic backup per day, checked when the app opens and every hour after.
  const dailyBackup = () => {
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const file = path.join(app.getPath('userData'), 'backups', 'toshis-backup-' + stamp + '.json');
      if (!fs.existsSync(file)) makeBackup(false);
    } catch (e) { /* ignore */ }
  };
  dailyBackup();
  setInterval(dailyBackup, 60 * 60 * 1000);
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => { app.quit(); });

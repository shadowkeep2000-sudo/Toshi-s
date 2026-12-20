'use strict';
const bcrypt = require('bcryptjs');
const perms = require('./permissions');

class Auth {
  constructor(store) {
    this.store = store;
    this.currentUserId = null;
  }

  // ---------- role permission table (editable by the Super Admin) ----------
  rolePermissions() {
    const saved = this.store.get('settings', 'rolePermissions');
    return (saved && saved.value) || perms.DEFAULT_ROLE_PERMISSIONS;
  }

  // ---------- first launch ----------
  needsSetup() {
    return !this.store.list('users').some(u => u.role === 'superadmin');
  }

  createSuperAdmin(username, password, fullName) {
    if (!this.needsSetup()) throw new Error('A Super Admin already exists.');
    this._checkNewCredentials(username, password);
    const id = this.store.newId();
    this.store.put('users', id, {
      username: username.trim().toLowerCase(),
      fullName: (fullName || username).trim(),
      passwordHash: bcrypt.hashSync(password, 10),
      role: 'superadmin', stores: [], grant: [], deny: [], disabled: false
    }, 'setup');
    this.currentUserId = id;
    return this.publicUser(this.store.get('users', id));
  }

  // ---------- sign in ----------
  signIn(username, password) {
    const name = String(username || '').trim().toLowerCase();
    const user = this.store.list('users').find(u => u.username === name);
    // Same message for every failure, so nobody can guess which usernames exist.
    const fail = new Error('Wrong username or password.');
    if (!user || user.disabled) throw fail;
    if (!bcrypt.compareSync(String(password || ''), user.passwordHash)) throw fail;
    this.currentUserId = user.id;
    this.store.put('users', user.id, { lastActive: Date.now() }, user.id);
    return this.publicUser(this.store.get('users', user.id));
  }

  signOut() { this.currentUserId = null; }

  current() {
    return this.currentUserId ? this.store.get('users', this.currentUserId) : null;
  }

  // Never send the password hash to the screens.
  publicUser(u) {
    if (!u) return null;
    const { passwordHash, _fieldTimes, ...safe } = u;
    safe.permissions = perms.effectivePermissions(u, this.rolePermissions());
    return safe;
  }

  // ---------- permission checks ----------
  require(permission) {
    const me = this.current();
    if (!me || me.disabled) throw new Error('Please sign in again.');
    if (!perms.can(me, this.rolePermissions(), permission)) {
      throw new Error('You do not have permission to do that.');
    }
    return me;
  }

  requireStore(storeId) {
    const me = this.current();
    if (!me || !perms.canAccessStore(me, storeId)) throw new Error('You do not have access to this store.');
    return me;
  }

  // ---------- user management ----------
  listUsers() {
    this.require('users.view');
    return this.store.list('users').map(u => this.publicUser(u));
  }

  addUser(data) {
    const me = this.require('users.manage');
    const makingSuper = data.role === 'superadmin';
    if (makingSuper && me.role !== 'superadmin') throw new Error('Only a Super Admin can create another Super Admin.');
    if (!makingSuper && !perms.canManageRole(me, data.role)) throw new Error('You cannot create a user with that role.');
    this._checkNewCredentials(data.username, data.password);
    const id = this.store.newId();
    this.store.put('users', id, {
      username: data.username.trim().toLowerCase(),
      fullName: (data.fullName || data.username).trim(),
      passwordHash: bcrypt.hashSync(data.password, 10),
      role: data.role,
      stores: this._cleanList(data.stores),
      grant: this._cleanPerms(data.grant),
      deny: this._cleanPerms(data.deny),
      disabled: false
    }, me.id);
    return this.publicUser(this.store.get('users', id));
  }

  updateUser(id, data) {
    const me = this.require('users.manage');
    const target = this.store.get('users', id);
    if (!target) throw new Error('User not found.');
    const isSuper = me.role === 'superadmin';
    if (!isSuper && !perms.canManageRole(me, target.role)) throw new Error('You cannot change this user.');
    const fields = {};
    if (data.fullName !== undefined) fields.fullName = String(data.fullName).trim();
    if (data.username !== undefined) {
      if (!isSuper) throw new Error('Only a Super Admin can change a username.');
      const name = String(data.username).trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(name)) throw new Error('Username must be 3 to 30 letters, numbers, dots, dashes or underscores.');
      if (this.store.list('users').some(u => u.username === name && u.id !== id)) throw new Error('That username is taken.');
      fields.username = name;
    }
    if (data.role !== undefined && data.role !== target.role) {
      if (data.role === 'superadmin' || target.role === 'superadmin') {
        if (!isSuper) throw new Error('Only a Super Admin can change that role.');
        if (target.role === 'superadmin' && this._superCount() <= 1) throw new Error('There must always be at least one Super Admin.');
      } else if (!perms.canManageRole(me, data.role)) throw new Error('You cannot give that role.');
      fields.role = data.role;
    }
    if (data.stores !== undefined) fields.stores = this._cleanList(data.stores);
    if (data.grant !== undefined) fields.grant = this._cleanPerms(data.grant);
    if (data.deny !== undefined) fields.deny = this._cleanPerms(data.deny);
    if (data.disabled !== undefined) {
      if (data.disabled && target.role === 'superadmin' && (this._superCount() <= 1 || me.id === id)) throw new Error('You cannot disable the last active Super Admin or yourself.');
      fields.disabled = !!data.disabled;
    }
    this.store.put('users', id, fields, me.id);
    return this.publicUser(this.store.get('users', id));
  }

  resetPassword(id, newPassword) {
    const me = this.require('users.manage');
    const target = this.store.get('users', id);
    if (!target) throw new Error('User not found.');
    if (me.role !== 'superadmin' && !perms.canManageRole(me, target.role) && me.id !== id) throw new Error('You cannot reset this password.');
    this._checkPassword(newPassword);
    this.store.put('users', id, { passwordHash: bcrypt.hashSync(newPassword, 10) }, me.id);
    return true;
  }

  changeOwnPassword(oldPassword, newPassword) {
    const me = this.current();
    if (!me) throw new Error('Please sign in again.');
    if (!bcrypt.compareSync(String(oldPassword || ''), me.passwordHash)) throw new Error('Your current password is wrong.');
    this._checkPassword(newPassword);
    this.store.put('users', me.id, { passwordHash: bcrypt.hashSync(newPassword, 10) }, me.id);
    return true;
  }

  removeUser(id) {
    const me = this.require('users.manage');
    const target = this.store.get('users', id);
    if (!target) throw new Error('User not found.');
    if (me.id === id) throw new Error('You cannot remove yourself.');
    if (target.role === 'superadmin') {
      if (me.role !== 'superadmin') throw new Error('You cannot remove this user.');
      if (this._superCount() <= 1) throw new Error('There must always be at least one Super Admin.');
    } else if (!perms.canManageRole(me, target.role)) throw new Error('You cannot remove this user.');
    this.store.remove('users', id, me.id);
    return true;
  }

  // ---------- role permission editing (Super Admin only) ----------
  setRolePermissions(role, list) {
    const me = this.require('permissions.manage');
    if (!['admin', 'accountant', 'viewer'].includes(role)) throw new Error('That role cannot be edited.');
    const table = Object.assign({}, this.rolePermissions());
    table[role] = this._cleanPerms(list).filter(p => p !== 'permissions.manage');
    this.store.put('settings', 'rolePermissions', { value: table }, me.id);
    return table;
  }

  _superCount() { return this.store.list('users').filter(u => u.role === 'superadmin' && !u.disabled).length; }

  // ---------- helpers ----------
  _checkNewCredentials(username, password) {
    const name = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(name)) {
      throw new Error('Username must be 3 to 30 letters, numbers, dots, dashes or underscores.');
    }
    if (this.store.list('users').some(u => u.username === name)) throw new Error('That username is taken.');
    this._checkPassword(password);
  }

  _checkPassword(password) {
    if (String(password || '').length < 6) throw new Error('Password must be at least 6 characters.');
  }

  _cleanList(list) { return Array.isArray(list) ? list.map(String) : []; }
  _cleanPerms(list) { return this._cleanList(list).filter(p => perms.PERMISSIONS.includes(p)); }
}

module.exports = { Auth };

'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class Store {
  constructor(localDir) {
    this.localDir = localDir;                 // this computer's private copy
    this.sharedDir = null;                    // the Google Drive folder, once chosen
    this.deviceId = null;
    this.state = { entities: {}, meta: {} };  // entities[type][id] = { id, ...fields, _updated, _deleted }
    this.applied = new Set();                 // record file names already merged
    this.listeners = [];
    fs.mkdirSync(path.join(localDir, 'records'), { recursive: true });
    this._loadDeviceId();
    this._loadSnapshot();
    this._replayLocalRecords();
  }

  // ---------- setup ----------
  _loadDeviceId() {
    const f = path.join(this.localDir, 'device.json');
    if (fs.existsSync(f)) {
      this.deviceId = JSON.parse(fs.readFileSync(f, 'utf8')).deviceId;
    } else {
      this.deviceId = crypto.randomBytes(6).toString('hex');
      fs.writeFileSync(f, JSON.stringify({ deviceId: this.deviceId }));
    }
  }

  setSharedDir(dir) {
    this.sharedDir = dir;
    fs.mkdirSync(path.join(dir, 'records'), { recursive: true });
    const cfg = path.join(this.localDir, 'config.json');
    fs.writeFileSync(cfg, JSON.stringify({ sharedDir: dir }));
    this.sync();
  }

  getSavedSharedDir() {
    const cfg = path.join(this.localDir, 'config.json');
    if (!fs.existsSync(cfg)) return null;
    try { return JSON.parse(fs.readFileSync(cfg, 'utf8')).sharedDir || null; } catch (e) { return null; }
  }

  onChange(fn) { this.listeners.push(fn); }
  _emit() { this.listeners.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } }); }

  // ---------- reading ----------
  list(type) {
    const bucket = this.state.entities[type] || {};
    return Object.values(bucket).filter(e => !e._deleted);
  }
  get(type, id) {
    const e = (this.state.entities[type] || {})[id];
    return e && !e._deleted ? e : null;
  }

  // ---------- writing ----------
  // Save or update an entity. Only the fields you pass are changed.
  put(type, id, fields, actor) {
    const rec = {
      op: 'put', type, id, fields,
      at: Date.now(), by: actor || 'system', device: this.deviceId
    };
    this._writeRecord(rec);
    return this.get(type, id);
  }

  remove(type, id, actor) {
    const rec = { op: 'delete', type, id, at: Date.now(), by: actor || 'system', device: this.deviceId };
    this._writeRecord(rec);
  }

  newId() {
    return Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
  }

  _writeRecord(rec) {
    const name = rec.at + '-' + this.deviceId + '-' + crypto.randomBytes(3).toString('hex') + '.json';
    const data = JSON.stringify(rec);
    fs.writeFileSync(path.join(this.localDir, 'records', name), data);
    this._apply(rec, name);
    this._saveSnapshotSoon();
    // Try to share it straight away. If offline, sync() will retry later.
    this._pushOne(name, data);
    this._emit();
  }

  _pushOne(name, data) {
    if (!this.sharedDir) return false;
    try {
      const dest = path.join(this.sharedDir, 'records', name);
      if (!fs.existsSync(dest)) fs.writeFileSync(dest, data);
      return true;
    } catch (e) { return false; }
  }

  // ---------- merging ----------
  _apply(rec, name) {
    if (this.applied.has(name)) return;
    this.applied.add(name);
    const bucket = this.state.entities[rec.type] || (this.state.entities[rec.type] = {});
    let cur = bucket[rec.id];
    if (rec.op === 'delete') {
      if (!cur) cur = bucket[rec.id] = { id: rec.id, _fieldTimes: {} };
      if (!cur._deletedAt || rec.at >= cur._deletedAt) { cur._deleted = true; cur._deletedAt = rec.at; }
      return;
    }
    if (!cur) cur = bucket[rec.id] = { id: rec.id, _fieldTimes: {} };
    // A put newer than a delete brings the item back.
    if (cur._deleted && rec.at > (cur._deletedAt || 0)) { cur._deleted = false; }
    for (const key of Object.keys(rec.fields || {})) {
      const t = cur._fieldTimes[key] || 0;
      if (rec.at >= t) { cur[key] = rec.fields[key]; cur._fieldTimes[key] = rec.at; }
    }
    cur._updated = Math.max(cur._updated || 0, rec.at);
    if (!cur._created) cur._created = rec.at;
    if (!cur._createdBy) cur._createdBy = rec.by;
    // Keep a readable activity trail.
    this._logActivity(rec);
  }

  _logActivity(rec) {
    if (rec.type === 'activity') return;
    const bucket = this.state.entities.activity || (this.state.entities.activity = {});
    const id = rec.at + '-' + rec.device + '-' + rec.type + '-' + rec.id;
    if (bucket[id]) return;
    bucket[id] = {
      id, at: rec.at, by: rec.by, action: rec.op, type: rec.type, targetId: rec.id,
      summary: this._summaryOf(rec), _fieldTimes: {}
    };
  }

  _summaryOf(rec) {
    const f = rec.fields || {};
    const label = f.name || f.title || f.number || f.username || rec.id;
    return (rec.op === 'delete' ? 'Deleted ' : 'Saved ') + rec.type + ' ' + label;
  }

  // Copy new records both ways between the computer and the shared folder.
  sync() {
    const result = { ok: true, pulled: 0, pushed: 0, waiting: 0 };
    const localRec = path.join(this.localDir, 'records');
    try {
      // Push everything we have that the shared folder does not.
      if (this.sharedDir) {
        const sharedRec = path.join(this.sharedDir, 'records');
        fs.mkdirSync(sharedRec, { recursive: true });
        const have = new Set(fs.readdirSync(sharedRec));
        for (const name of fs.readdirSync(localRec)) {
          if (!have.has(name)) {
            if (this._pushOne(name, fs.readFileSync(path.join(localRec, name), 'utf8'))) result.pushed++;
            else result.waiting++;
          }
        }
        // Pull everything the shared folder has that we do not.
        const mine = new Set(fs.readdirSync(localRec));
        for (const name of fs.readdirSync(sharedRec)) {
          if (!name.endsWith('.json') || mine.has(name)) continue;
          try {
            const data = fs.readFileSync(path.join(sharedRec, name), 'utf8');
            const rec = JSON.parse(data);
            fs.writeFileSync(path.join(localRec, name), data);
            this._apply(rec, name);
            result.pulled++;
          } catch (e) { /* file still downloading, try next time */ }
        }
      }
    } catch (e) {
      result.ok = false;
      result.error = String(e.message || e);
    }
    if (result.pulled) { this._saveSnapshotSoon(); this._emit(); }
    this.lastSync = { at: Date.now(), ...result };
    return this.lastSync;
  }

  pendingCount() {
    if (!this.sharedDir) return 0;
    try {
      const have = new Set(fs.readdirSync(path.join(this.sharedDir, 'records')));
      return fs.readdirSync(path.join(this.localDir, 'records')).filter(n => !have.has(n)).length;
    } catch (e) {
      return fs.readdirSync(path.join(this.localDir, 'records')).length;
    }
  }

  // ---------- local speed-up ----------
  _loadSnapshot() { /* the full replay below is the source of truth */ }
  _saveSnapshotSoon() { /* reserved for large data sets */ }

  _replayLocalRecords() {
    const dir = path.join(this.localDir, 'records');
    const names = fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort();
    for (const name of names) {
      try { this._apply(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')), name); }
      catch (e) { /* skip a damaged file */ }
    }
    const saved = this.getSavedSharedDir();
    if (saved && fs.existsSync(saved)) this.sharedDir = saved;
  }
}

module.exports = { Store };

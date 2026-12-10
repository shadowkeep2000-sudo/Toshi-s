'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED = [
  'app:status', 'auth:setup', 'auth:signIn', 'auth:signOut', 'auth:changePassword',
  'users:list', 'users:add', 'users:update', 'users:reset', 'users:remove',
  'roles:get', 'roles:set',
  'data:list', 'data:save', 'data:delete',
  'activity:list',
  'sync:now', 'sync:state', 'sync:chooseFolder',
  'backup:create', 'backup:list',
  'file:save', 'print:pdf'
];

contextBridge.exposeInMainWorld('toshis', {
  call: (channel, payload) => {
    if (!ALLOWED.includes(channel)) return Promise.resolve({ ok: false, error: 'Not allowed.' });
    return ipcRenderer.invoke(channel, payload);
  },
  on: (channel, fn) => {
    if (!['data:changed', 'sync:update'].includes(channel)) return;
    ipcRenderer.on(channel, (_e, payload) => fn(payload));
  }
});

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED = new Set([
  'app:getState',
  'launch:preview',
  'launch:start',
  'launch:stop',
  'ports:save',
  'ports:delete',
  'ports:restore',
  'ports:addFromCatalog',
  'ports:uninstall',
  'ports:setActive',
  'ports:detect',
  'ports:openOwnLauncher',
  'ports:openFolder',
  'game:save',
  'detect:game',
  'runners:import',
  'settings:save',
  'catalog:install',
  'security:scanStatus',
  'updates:check',
  'portwatch:refresh',
  'updates:notes',
  'updates:translate',
  'logs:get',
  'hardware:refresh',
  'advisor:estimate',
  'saves:overview',
  'saves:inspectSource',
  'saves:import',
  'saves:backup',
  'saves:restore',
  'saves:repair',
  'saves:deleteBackup',
  'saves:clear',
  'saves:backups',
  'saves:openFolder',
  'mods:state',
  'mods:refreshIndex',
  'mods:library',
  'mods:detail',
  'mods:translate',
  'mods:install',
  'mods:pickLocal',
  'mods:installLocal',
  'mods:setEnabled',
  'mods:uninstall',
  'mods:toggleExternal',
  'mods:adopt',
  'mods:openFolder',
  'history:clear',
  'app:exportReport',
  'app:openPath',
  'app:reveal',
  'app:reset',
  'window:minimize',
  'window:toggle-maximize',
  'window:close',
  'window:is-maximized',
  'shell:openExternal',
  'dialog:pickFolder',
  'dialog:gameFolder',
  'dialog:gameExe',
  'dialog:portFolder',
  'dialog:portExe',
  'ports:editorMeta',
  'config:export',
  'config:import',
]);

contextBridge.exposeInMainWorld('paddock', {
  invoke(channel, payload) {
    if (!ALLOWED.has(channel)) {
      return Promise.resolve({ __error: `Canal no permitido: ${channel}` });
    }
    return ipcRenderer.invoke(channel, payload);
  },
  trace(label) {
    ipcRenderer.send('trace:mark', String(label || ''));
  },
  onEvent(callback) {
    const listener = (_event, payload) => {
      try {
        callback(payload);
      } catch (err) {
        console.error('Error en evento de Paddock:', err);
      }
    };
    ipcRenderer.on('paddock:event', listener);
    return () => ipcRenderer.removeListener('paddock:event', listener);
  },
});

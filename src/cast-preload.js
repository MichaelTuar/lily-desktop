'use strict';

// Preload for the cast picker window ("Who are you talking to?").
// Exposes only the cast operations; contextIsolation stays ON, nodeIntegration OFF.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lilyCast', {
  list: () => ipcRenderer.invoke('character:list'),
  choose: (id) => ipcRenderer.invoke('character:choose', String(id || '')),
  close: () => ipcRenderer.invoke('character:close-picker'),
  setPickerOnLaunch: (on) => ipcRenderer.invoke('character:set-picker-on-launch', !!on),
  pickAvatar: () => ipcRenderer.invoke('character:pick-avatar'),
  pickVoice: () => ipcRenderer.invoke('character:pick-voice'),
  saveCustom: (payload) => ipcRenderer.invoke('character:save-custom', payload || {}),
  deleteCustom: (id) => ipcRenderer.invoke('character:delete-custom', String(id || '')),
});

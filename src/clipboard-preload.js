'use strict';

// The clipboard window's only bridge: two invoke calls, nothing else.
// contextIsolation stays ON, nodeIntegration stays OFF — the page can read
// and save the notes and absolutely nothing else.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clipboardLoad', () => ipcRenderer.invoke('clipboard:load'));
contextBridge.exposeInMainWorld('clipboardSave', (payload) => ipcRenderer.invoke('clipboard:save', payload));

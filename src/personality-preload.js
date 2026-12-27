'use strict';

// The personality window's only bridge: two invoke calls, nothing else.
// contextIsolation stays ON, nodeIntegration stays OFF — the page can read
// and save the persona and absolutely nothing else.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('personaLoad', () => ipcRenderer.invoke('persona:load'));
contextBridge.exposeInMainWorld('personaSave', (payload) => ipcRenderer.invoke('persona:save', payload));

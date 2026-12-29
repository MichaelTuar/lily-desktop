'use strict';

// Preload bridge: the renderer never gets Node access. It can only call the
// handful of pet-window operations exposed here.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lilyDesktop', {
  ready: (info) => ipcRenderer.send('pet:ready', info),
  failed: (message) => ipcRenderer.send('pet:failed', String(message)),
  log: (message) => ipcRenderer.send('pet:log', String(message)),

  // Pointer interactivity (click-through on transparent pixels).
  setInteractive: (value) => ipcRenderer.send('pet:set-interactive', !!value),

  // Dragging the avatar moves the window (main process tracks the cursor).
  dragStart: () => ipcRenderer.send('pet:drag-start'),
  dragEnd: () => ipcRenderer.send('pet:drag-end'),

  // Native right-click menu + keyboard shortcuts.
  showMenu: () => ipcRenderer.send('pet:show-menu'),
  shortcut: (action) => ipcRenderer.send('pet:shortcut', String(action)),
  // Custom size: Ctrl + wheel sends +1 (bigger) / -1 (smaller) steps.
  customScale: (direction) => ipcRenderer.send('pet:custom-scale', Number(direction) || 0),
  // Desk props: clicking the lamp asks the main process to cycle Lighting.
  deskAction: (action) => ipcRenderer.send('pet:desk-action', String(action)),

  // Last-picked VRM avatar (read once at startup so the saved model loads).
  getSavedVrm: () => ipcRenderer.sendSync('pet:get-saved-vrm') || '',
  // Orbiting mode: saved turn angle (read once at startup, saved after a drag).
  getOrbitState: () => ipcRenderer.sendSync('pet:orbit-get') || { enabled: false, yaw: 0 },
  setOrbitYaw: (yaw) => ipcRenderer.send('pet:orbit-yaw-set', Number(yaw) || 0),
  // Head turn (orbit mode): set yaw (turn) and pitch (up/down), both in radians.
  setHeadRotation: (yaw, pitch) => ipcRenderer.send('pet:head-set', Number(yaw) || 0, Number(pitch) || 0),

  // Main -> renderer commands (pose, mood, size, etc. for later features).
  sendCommand: (cmd) => ipcRenderer.send('pet:command', cmd),
  // Send a chat request to the main process (which talks to Ollama).
  chat: (payload) => ipcRenderer.send('pet:chat', payload),
  // Ask the floating chat window to send a message (used by window.lily.sendMessage).
  sendChat: (text) => ipcRenderer.send('pet:chat-window-send', String(text == null ? '' : text)),
  onCommand: (fn) => {
    const listener = (_event, cmd) => { try { fn(cmd); } catch (e) {} };
    ipcRenderer.on('pet:command', listener);
    return () => ipcRenderer.removeListener('pet:command', listener);
  },
});

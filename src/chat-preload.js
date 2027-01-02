'use strict';

// Preload for the floating chat window. Exposes only chat-specific operations.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lilyChat', {
  // Ask the main process to generate a reply via Ollama (fallback path).
  sendMessage: (payload) => ipcRenderer.invoke('chat:send', payload),
  // List locally installed Ollama models for the model picker.
  getModels: () => ipcRenderer.invoke('chat:get-models'),
  // Drive Lily's talking animation in the avatar window.
  setSpeaking: (value) => ipcRenderer.send('chat:speaking', !!value),
  // Temporary mood reaction when a message carries an emotional signal.
  reactMood: (mood) => ipcRenderer.send('chat:mood-react', String(mood || '')),
  // Let an active reaction mood settle back to baseline after a reply lands.
  moodSettle: () => ipcRenderer.send('chat:mood-settle'),
  // Persist chat messages to data/chat-history.jsonl (main writes the file).
  logMessage: (entry) => ipcRenderer.send('chat:log-message', entry || {}),
  // Recent conversation history for restoring this window.
  loadHistory: () => ipcRenderer.invoke('chat:load-history'),
  // ---- Focus Mode (study timer): the clock lives in the main process ----
  getStudyState: () => ipcRenderer.invoke('study:get-state'),
  studyStart: () => ipcRenderer.send('study:start'),
  studyPause: () => ipcRenderer.send('study:pause'),
  studyResume: () => ipcRenderer.send('study:resume'),
  studyReset: () => ipcRenderer.send('study:reset'),
  studyAdjust: (deltaMin) => ipcRenderer.send('study:adjust', Number(deltaMin) || 0),
  studyNote: (text) => ipcRenderer.send('study:note', String(text == null ? '' : text)),
  onStudyState: (fn) => {
    const listener = (_event, state) => { try { fn(state); } catch (e) {} };
    ipcRenderer.on('study:state', listener);
    return () => ipcRenderer.removeListener('study:state', listener);
  },
  onStudyAnnounce: (fn) => {
    const listener = (_event, payload) => { try { fn(payload || {}); } catch (e) {} };
    ipcRenderer.on('study:announce', listener);
    return () => ipcRenderer.removeListener('study:announce', listener);
  },
  // Her mood, mirrored from the main process (mood->voice delivery).
  onMoodState: (fn) => {
    const listener = (_event, state) => { try { fn(state || {}); } catch (e) {} };
    ipcRenderer.on('mood:state', listener);
    return () => ipcRenderer.removeListener('mood:state', listener);
  },
  // Pushed announcements (launch greeting, clock nudges) - same speak path.
  onLilyAnnounce: (fn) => {
    const listener = (_event, payload) => { try { fn(payload || {}); } catch (e) {} };
    ipcRenderer.on('lily:announce', listener);
    return () => ipcRenderer.removeListener('lily:announce', listener);
  },
  // Voice + mute state for the main process (giggle SFX: which voice to use
  // and whether she is muted). Pushed on load, voice change, and mute toggle.
  setVoiceState: (payload) => ipcRenderer.send('chat:voice-state', payload || {}),
  // The user's message carried laugh words - ask for a giggle from the avatar.
  giggle: () => ipcRenderer.send('chat:giggle'),
  resetPosition: () => ipcRenderer.send('chat:reset-position'),
  // Native file picker -> copies a custom voice clip into the voices folder.
  addVoice: () => ipcRenderer.invoke('voice:add'),
  getVoices: () => ipcRenderer.invoke('voice:list'),
  openVoicesFolder: () => ipcRenderer.send('voice:open-folder'),
  // Read a file the user attached in the chat (bytes only, never a path).
  extractAttachment: (payload) => ipcRenderer.invoke('chat:extract-attachment', payload),
  // ---- Lily's extras (✨ button): Desk Drawer / roommates prefs ----
  // Only whitelisted ids/booleans are honoured on the main side.
  getExtrasPrefs: () => ipcRenderer.invoke('extras:get-prefs'),
  setExtrasPrefs: (prefs) => ipcRenderer.invoke('extras:set-prefs', prefs || {}),
  // Build "Our Year with Lily" in data/ and open it (private, offline HTML).
  makeYearKeepsake: () => ipcRenderer.invoke('keepsake:year'),
  // ---- Cast: which friend is active + live character switches ----
  getCharacter: () => ipcRenderer.invoke('character:get'),
  openCastPicker: () => ipcRenderer.invoke('character:open-picker'),
  getPickerOnLaunch: () => ipcRenderer.invoke('character:get-picker-on-launch'),
  setPickerOnLaunch: (on) => ipcRenderer.invoke('character:set-picker-on-launch', !!on),
  onCharacterChanged: (fn) => {
    const listener = (_event, info) => { try { fn(info || {}); } catch (e) {} };
    ipcRenderer.on('character:changed', listener);
    return () => ipcRenderer.removeListener('character:changed', listener);
  },
  log: (message) => ipcRenderer.send('chat:log', String(message)),
  onSendText: (fn) => {
    const listener = (_event, text) => { try { fn(text); } catch (e) {} };
    ipcRenderer.on('chat:send-text', listener);
    return () => ipcRenderer.removeListener('chat:send-text', listener);
  },
});

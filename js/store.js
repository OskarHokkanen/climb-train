// Persistence: the whole app state lives in one IndexedDB record.
// Falls back to localStorage, then to memory, if IndexedDB is unavailable.

import { seedState, SCHEMA_VERSION } from './seed.js';

const DB_NAME = 'climbtrain';
const STORE = 'kv';
const KEY = 'state';
const LS_KEY = 'climbtrain-state';

let state = null;
let backend = 'memory';
let db = null;
let saveTimer = null;
const listeners = new Set();

function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('no idb'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGet() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(KEY);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function idbPut(value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function migrate(s) {
  const base = seedState();
  s = s || base;
  s.exercises ||= [];
  s.workouts ||= [];
  s.sessions ||= [];
  s.bodyweight ||= [];
  s.settings = { ...base.settings, ...(s.settings || {}) };
  s.active ??= null;
  s.version = SCHEMA_VERSION;
  return s;
}

export async function loadState() {
  let loaded = null;
  try {
    db = await openDB();
    loaded = await idbGet();
    backend = 'indexeddb';
  } catch {
    try {
      const raw = localStorage.getItem(LS_KEY);
      loaded = raw ? JSON.parse(raw) : null;
      backend = 'localstorage';
    } catch {
      backend = 'memory';
    }
  }
  state = migrate(loaded || seedState());
  if (!loaded) await persistNow();
  // Ask the browser not to evict our data (best effort)
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  } catch {}
  return state;
}

export const getState = () => state;
export const getBackend = () => backend;

async function persistNow() {
  try {
    if (backend === 'indexeddb') await idbPut(JSON.parse(JSON.stringify(state)));
    else if (backend === 'localstorage') localStorage.setItem(LS_KEY, JSON.stringify(state));
  } catch (e) {
    console.error('Save failed', e);
    window.dispatchEvent(new CustomEvent('save-error', { detail: e }));
  }
}

// Call after mutating state. Saves (debounced) and notifies listeners.
export function commit({ silent = false } = {}) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 250);
  if (!silent) listeners.forEach((fn) => fn(state));
}

export function flush() {
  clearTimeout(saveTimer);
  return persistNow();
}

export function replaceState(newState) {
  state = migrate(newState);
  commit();
  return flush();
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Save before the app is backgrounded/closed (important on iOS)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush();
});
window.addEventListener('pagehide', () => flush());

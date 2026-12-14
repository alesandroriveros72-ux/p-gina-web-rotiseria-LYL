// Núcleo compartido: eventos, ajustes guardados, utilidades de DOM y de tiempo.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const TAU = Math.PI * 2;
export const COARSE = matchMedia('(pointer: coarse)').matches;

export function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'html') n.innerHTML = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(c));
  return n;
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// --- bus de eventos ---
const listeners = new Map();
export const bus = {
  on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); return () => listeners.get(ev).delete(fn); },
  emit(ev, data) { (listeners.get(ev) || []).forEach(fn => { try { fn(data); } catch (e) { console.error(ev, e); } }); }
};

// --- almacenamiento (mismas claves "sc_" que la primera versión) ---
try { // trae lo que se haya guardado con la versión intermedia (prefijo nx_)
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('nx_') && localStorage.getItem('sc_' + k.slice(3)) == null) localStorage.setItem('sc_' + k.slice(3), localStorage.getItem(k));
  }
} catch (_) {}
export const store = {
  get(k, def) { try { const v = localStorage.getItem('sc_' + k); return v == null ? def : JSON.parse(v); } catch (_) { return def; } },
  set(k, v) { try { localStorage.setItem('sc_' + k, JSON.stringify(v)); } catch (_) {} }
};

// --- ajustes ---
const DEFAULTS = {
  userName: '',
  aiName: 'Cerebro',
  model: 'claude-opus-5-5',
  effort: 'low',
  fast: false,
  webSearch: true,
  conn: 'proxy',          // 'proxy' (función de Netlify) o 'key' (clave propia en este dispositivo)
  proxyToken: '',
  apiKey: '',
  voice: '',
  voiceRate: 1.08,
  speak: true,
  lang: 'es-AR',
  wake: false,            // escuchar siempre la palabra de activación
  clap: false,            // despertar con doble aplauso
  city: '',
  lat: null, lon: null,
  visionMemory: true,
  visionEvery: 5,         // minutos entre capturas
  deskCam: true,          // usar la cámara de fondo en el escritorio holográfico
  visor: true,
  rainAlert: true,
  batteryAlert: true,
  sysNotif: true,
  sound: true
};
export const settings = Object.assign({}, DEFAULTS, store.get('settings', {}));
if (settings.aiName === 'Nexo') settings.aiName = DEFAULTS.aiName; // nombre de la versión intermedia
export function setSetting(k, v) { settings[k] = v; store.set('settings', settings); bus.emit('settings', { k, v }); }
export function resetSettings() { Object.keys(settings).forEach(k => delete settings[k]); Object.assign(settings, DEFAULTS); store.set('settings', settings); bus.emit('settings', {}); }

// --- tiempo ---
export const fmtTime = (d = new Date(), sec = false) => d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: sec ? '2-digit' : undefined, hour12: false });
export const fmtDate = (d = new Date()) => d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
export function fmtDur(ms) {
  ms = Math.max(0, ms); const s = Math.round(ms / 1000), hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60;
  const p = n => String(n).padStart(2, '0');
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${p(mm)}:${p(ss)}`;
}
export function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'recién';
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return new Date(ts).toLocaleDateString('es-AR');
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const vibrate = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (_) {} };

// --- sonidos cortos sintetizados (sin archivos) ---
let actx = null;
export function audioCtx() {
  if (!actx) { const C = window.AudioContext || window.webkitAudioContext; if (C) actx = new C(); }
  if (actx && actx.state === 'suspended') actx.resume();
  return actx;
}
export function chime(kind = 'notif') {
  if (!settings.sound) return;
  const a = audioCtx(); if (!a) return;
  const seqs = {
    notif: [[880, 0, .09], [1320, .1, .14]],
    alarm: [[988, 0, .12], [740, .16, .12], [988, .32, .12], [740, .48, .12], [988, .64, .25]],
    on: [[523, 0, .07], [784, .07, .07], [1046, .14, .12]],
    off: [[784, 0, .07], [523, .08, .12]],
    tick: [[1600, 0, .025]],
    err: [[220, 0, .18]]
  };
  const t0 = a.currentTime + .01;
  for (const [f, at, dur] of seqs[kind] || seqs.notif) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(.16, t0 + at + .012); g.gain.exponentialRampToValueAtTime(.0008, t0 + at + dur);
    o.connect(g).connect(a.destination); o.start(t0 + at); o.stop(t0 + at + dur + .05);
  }
}

// --- aviso breve en el centro (nombre del modo, etc.) ---
let flashT;
export function flash(text) {
  const el = $('#toast'); if (!el) return;
  el.textContent = text; el.classList.add('show');
  clearTimeout(flashT); flashT = setTimeout(() => el.classList.remove('show'), 1200);
}

// Segundo Cerebro: une el holograma de partículas con los apartados, las manos, la voz, el asistente y los avisos.
import { $, $$, h, bus, store, settings, setSetting, fmtTime, fmtDur, chime, flash, sleep, COARSE } from './core.js';
import { ICON } from './icons.js';
import { createHologram } from './particles.js';
import { createDesk, createRadial } from './desk.js';
import { createHands } from './hands.js';
import { createNotify } from './notify.js';
import { createEarth } from './earth.js';
import { createVoice } from './voice.js';
import { createAssistant } from './assistant.js';
import { registerPanels, createMusic } from './panels.js';
import { weather, wmo, news, memory, notes } from './services.js';

const t0 = Date.now();
const app = { bus };
window.cerebro = app; // útil para depurar desde la consola
const body = document.body;

/* ---------- mensajes ---------- */
let msgT;
const ui = app.ui = {
  message(html, ms = 6000) {
    const el = $('#msg'); el.innerHTML = html; el.classList.add('show'); clearTimeout(msgT);
    if (ms) msgT = setTimeout(() => el.classList.remove('show'), ms);
  },
  openRadial: (x, y) => radial.openAt(x, y),
  radialOpen: () => radial.isOpen()
};
$('#msg').addEventListener('click', () => $('#msg').classList.remove('show'));
bus.on('ui:message', m => ui.message(m));

const holo = app.holo = createHologram();
if (!holo) throw new Error('sin WebGL');
const desk = app.desk = createDesk();
const notify = app.notify = createNotify();
const voice = app.voice = createVoice();
const music = app.music = createMusic(holo);
const hands = app.hands = createHands(holo, desk, ui);
const earth = app.earth = createEarth(holo, ui);

// el taller 3D se carga recién cuando se usa (three.js pesa)
let studioP = null;
const loadStudio = () => (studioP ||= import('./studio3d.js').then(m => m.createStudio(app)).catch(e => { studioP = null; ui.message('No pude abrir el taller 3D.'); throw e; }));
app.studio = { open: () => loadStudio().then(s => s.open()), close: () => studioP && studioP.then(s => s.close()), apply: a => loadStudio().then(s => s.apply(a)), get isOpen() { return body.classList.contains('studio-on'); } };

/* ---------- modos (abajo) y cuadrado (arriba), como en la primera versión ---------- */
const modeBtns = $$('#modes button');
modeBtns.forEach(b => b.addEventListener('click', () => holo.setMode(b.dataset.mode)));
const markMode = m => modeBtns.forEach(b => b.classList.toggle('on', b.dataset.mode === m));
bus.on('holo:mode', markMode); markMode(holo.mode);
bus.emit('holo:mode', holo.mode); // por si arrancó en la Tierra
$('#sqMode').addEventListener('click', () => holo.square.next());
$('#sqReset').addEventListener('click', () => holo.square.reset());
bus.on('holo:square', st => { $('#sqMode span').textContent = st; });

/* ---------- respuesta del asistente + voz ---------- */
const cap = $('#caption'); let capT;
function caption(text, keep) {
  cap.textContent = text; cap.classList.toggle('show', !!text); clearTimeout(capT);
  if (text && !keep) capT = setTimeout(() => cap.classList.remove('show'), 8000);
  if (text) cap.scrollTop = cap.scrollHeight;
}
cap.addEventListener('click', () => cap.classList.remove('show'));
app.say = text => { if (text) voice.say(text); };
let capTxt = '';
bus.on('ai:start', () => { body.classList.add('thinking'); capTxt = ''; caption('Pensando…', true); });
bus.on('ai:delta', d => { capTxt += d; body.classList.remove('thinking'); caption(capTxt, true); holo.setLevel(.25); });
bus.on('ai:done', t => { body.classList.remove('thinking'); caption(t || ''); });
bus.on('ai:error', m => { body.classList.remove('thinking'); caption(m); chime('err'); });
bus.on('ai:tool', n => { holo.setLevel(.5); flash(n.replace(/_/g, ' ')); });
bus.on('voice:beat', () => holo.setLevel(.55));
bus.on('speaking', s => body.classList.toggle('speaking', s));

/* ---------- barra del asistente ---------- */
const cmd = $('#cmd'), askBtn = $('#askBtn');
const assistant = app.assistant = createAssistant(app);
function setAsk(on) {
  body.classList.toggle('ask-on', on); askBtn.classList.toggle('on', on);
  if (on && !COARSE) setTimeout(() => cmd.focus(), 50); else if (!on) cmd.blur();
}
app.setAsk = setAsk;
askBtn.addEventListener('click', () => setAsk(!body.classList.contains('ask-on')));
function submit() { const v = cmd.value.trim(); if (!v) return; cmd.value = ''; if (COARSE) cmd.blur(); wake(); assistant.ask(v); }
$('#sendBtn').addEventListener('click', submit);
cmd.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
bus.on('voice:interim', t => { if (t) { cmd.value = t; cmd.classList.add('live'); } else cmd.classList.remove('live'); });
bus.on('voice:command', t => { cmd.value = ''; cmd.classList.remove('live'); wake(); assistant.ask(t); });
bus.on('listening', () => holo.setLevel(.4));
bus.on('wake', () => { wake(); chime('on'); holo.burst(.03); });
bus.on('clap2', () => { if (asleep) wake(true); else { chime('on'); setAsk(true); voice.listenOnce(t => bus.emit('voice:interim', t)); } });
addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if (e.key === '/' && !typing) { e.preventDefault(); setAsk(true); cmd.focus(); }
  if (e.key === 'Escape') { if (!$('#sheet').classList.contains('gone')) closeSheet(); else if (body.classList.contains('ask-on')) setAsk(false); }
});

/* ---------- herramientas (lo que Claude puede hacer) ---------- */
const parseHM = s => { const m = String(s).match(/(\d{1,2})[:.h ]?(\d{2})?/); if (!m) return null; const d = new Date(); d.setHours(+m[1], +(m[2] || 0), 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); return d.getTime(); };
app.tools = {
  abrir_panel: ({ panel }) => (desk.open(panel) ? `Panel ${panel} abierto.` : `No existe el panel ${panel}.`),
  cerrar_panel: ({ panel }) => { if (panel === 'todos') { desk.closeAll(); return 'Todos cerrados.'; } return desk.close(panel) ? `Panel ${panel} cerrado.` : `El panel ${panel} no estaba abierto.`; },
  holograma: ({ forma, cuadrado, tamano_cuadrado, zoom }) => {
    if (forma) holo.setMode(forma);
    if (cuadrado === 'reiniciar') holo.square.reset(); else if (cuadrado) holo.square.setState(['editar', 'fijo', 'oculto'].indexOf(cuadrado));
    if (tamano_cuadrado) holo.square.setSize(tamano_cuadrado);
    if (zoom) holo.setZoom(zoom);
    return { forma: holo.mode, cuadrado: holo.square.state };
  },
  temporizador: ({ segundos, etiqueta }) => {
    if (segundos < 1) throw new Error('el tiempo tiene que ser mayor a cero');
    const s = notify.schedule({ kind: 'timer', label: etiqueta || '', at: Date.now() + segundos * 1000, dur: segundos * 1000 });
    flash('⏱ ' + fmtDur(segundos * 1000)); return { id: s.id, termina: fmtTime(new Date(s.at), true) };
  },
  recordatorio: ({ texto, en_minutos, a_las }) => {
    const at = a_las ? parseHM(a_las) : Date.now() + (en_minutos ?? 10) * 60000;
    if (!at) throw new Error('hora inválida');
    const s = notify.schedule({ kind: 'reminder', label: texto, at }); return { id: s.id, cuando: new Date(at).toLocaleString('es-AR') };
  },
  alarma: ({ a_las, etiqueta }) => { const at = parseHM(a_las); if (!at) throw new Error('hora inválida'); const s = notify.schedule({ kind: 'alarm', label: etiqueta || '', at }); return { id: s.id, suena: new Date(at).toLocaleString('es-AR') }; },
  cancelar_aviso: ({ etiqueta_o_id }) => {
    if (etiqueta_o_id === 'todos') { notify.sched().slice().forEach(s => notify.cancel(s.id)); return 'Cancelé todo.'; }
    return notify.cancel(etiqueta_o_id) ? 'Cancelado.' : 'No encontré ese aviso. Programados: ' + JSON.stringify(notify.sched().map(s => ({ id: s.id, tipo: s.kind, etiqueta: s.label })));
  },
  notificar: ({ titulo, mensaje }) => { notify.notify({ title: titulo, body: mensaje || '', sys: true }); return 'Notificación mostrada.'; },
  notas: ({ accion, texto, id }) => {
    if (accion === 'agregar') { if (!texto) throw new Error('falta el texto'); const n = notes.add(texto); bus.emit('notes'); return { id: n.id }; }
    if (accion === 'borrar') { notes.remove(id); bus.emit('notes'); return 'Borrada.'; }
    return notes.all().slice(0, 30).map(n => ({ id: n.id, texto: n.text, cuando: new Date(n.ts).toLocaleString('es-AR') }));
  },
  tierra: async ({ accion, lugar, desde, hasta }) => {
    if (accion === 'salir') { holo.setMode('red'); return 'Salí de la vista Tierra.'; }
    if (accion === 'distancia') { if (!desde || !hasta) throw new Error('faltan los dos lugares'); const r = await earth.measure(desde, hasta); if (!r) throw new Error('no encontré alguno de los lugares'); return r; }
    if (!lugar) throw new Error('falta el lugar');
    const c = await earth.go(lugar); if (!c) throw new Error('no encontré ese lugar');
    const info = await new Promise(res => { const off = bus.on('earth:info', d => { off(); res(d.info); }); setTimeout(() => { off(); res(null); }, 5000); });
    return { lugar: c.name, pais: c.country, lat: c.lat, lon: c.lon, ...(info ? { hora_local: new Date(Date.now() + info.offset * 1000).toISOString().slice(11, 16), temperatura: info.temp, viento_kmh: info.wind, humedad: info.hum, cielo: wmo(info.code)[0] } : {}) };
  },
  clima: async ({ lugar }) => {
    let place = null;
    if (lugar) { const g = await earth.find(lugar); if (!g) throw new Error('no encontré ese lugar'); place = { lat: g.lat, lon: g.lon, name: g.name }; }
    else desk.open('clima');
    const w = await weather(place);
    return { lugar: w.place, ahora: `${Math.round(w.temp)}°C, ${wmo(w.code)[0]}`, sensacion: Math.round(w.feels), humedad: w.hum, viento_kmh: Math.round(w.wind),
      proximas_horas: w.hours.slice(0, 8).map(x => `${x.t.slice(11, 16)} ${Math.round(x.temp)}° lluvia ${x.rain}%`), dias: w.days.map(d => `${d.t}: ${Math.round(d.min)}–${Math.round(d.max)}° ${wmo(d.code)[0]}, lluvia ${d.rain}%`) };
  },
  noticias: async ({ tema }) => { desk.open('noticias', { tema }); const it = await news(tema || ''); return it.slice(0, 10).map(i => `${i.title} (${i.source || ''})`); },
  estado_sistema: async () => app.sysInfo(),
  camara: async ({ accion }) => {
    if (accion === 'encender') return (await hands.start()) ? 'Cámara encendida.' : 'No se pudo encender la cámara.';
    if (accion === 'apagar') { hands.stop(); return 'Cámara apagada.'; }
    if (!hands.on) { const ok = await hands.start(); if (!ok) throw new Error('no se pudo encender la cámara'); await sleep(900); }
    const img = hands.snapshot(640);
    if (!img) throw new Error('la cámara todavía no tiene imagen');
    memory.add(img, 'mirar'); bus.emit('vision:new');
    return { image: img, blocks: [{ type: 'text', text: `Foto de ahora (${fmtTime(new Date(), true)}):` }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.split(',')[1] } }] };
  },
  memoria_visual: async ({ objeto, cantidad }) => {
    const n = Math.max(1, Math.min(8, cantidad || 6));
    const list = await memory.list(40);
    if (!list.length) return 'No hay fotos guardadas todavía. La cámara tiene que estar prendida un rato con la memoria visual activada.';
    // repartir las fotos en el tiempo: las más recientes y algunas más viejas
    const pick = list.length <= n ? list : [...list.slice(0, Math.ceil(n / 2)), ...Array.from({ length: Math.floor(n / 2) }, (_, i) => list[Math.floor((i + 1) * (list.length - 1) / Math.floor(n / 2))])];
    const blocks = [{ type: 'text', text: `Buscando: ${objeto}. ${pick.length} fotos de la memoria (de más nueva a más vieja), cada una con su hora:` }];
    [...new Set(pick)].sort((a, b) => b.ts - a.ts).forEach(s => {
      blocks.push({ type: 'text', text: `Foto del ${new Date(s.ts).toLocaleString('es-AR')}:` });
      blocks.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.data.split(',')[1] } });
    });
    return { blocks };
  },
  diseno_3d: input => app.studio.apply(input),
  modo: ({ escritorio, dormir, voz, escucha_continua }) => {
    if (escritorio != null) setDesk(escritorio);
    if (dormir != null) sleepMode(dormir);
    if (voz != null) setSetting('speak', voz);
    if (escucha_continua != null) setSetting('wake', escucha_continua);
    return { escritorio: body.classList.contains('desk'), dormido: asleep, voz: settings.speak, escucha_continua: settings.wake };
  },
  musica: ({ accion }) => {
    if (accion === 'abrir' || !music.count) { desk.open('musica'); if (!music.count) return 'Abrí el reproductor: el usuario tiene que cargar canciones con el botón Cargar.'; }
    if (accion === 'play') music.play(); else if (accion === 'pausa') music.pause(); else if (accion === 'siguiente') music.next(); else if (accion === 'anterior') music.prev();
    return 'ok';
  }
};

app.state = () => ({ panels: desk.openIds(), mode: holo.mode, cam: hands.on, desk: body.classList.contains('desk'), studio: app.studio.isOpen, sched: notify.sched().length });

let batt = null;
if (navigator.getBattery) navigator.getBattery().then(b => { batt = b; const upd = () => bus.emit('battery', b); ['levelchange', 'chargingchange'].forEach(e => b.addEventListener(e, upd)); upd(); }).catch(() => {});
app.sysInfo = async () => {
  const mem = performance.memory, c = navigator.connection;
  let storagePct = null; try { const e = await navigator.storage.estimate(); storagePct = e.quota ? Math.round(e.usage / e.quota * 1000) / 10 : null; } catch (_) {}
  return {
    battery: batt ? Math.round(batt.level * 100) : null, charging: batt ? batt.charging : null,
    fps: holo.fps, memPct: mem ? Math.round(mem.usedJSHeapSize / mem.jsHeapSizeLimit * 100) : null,
    storagePct, online: navigator.onLine, net: c ? `${c.effectiveType || ''}${c.downlink ? ' · ' + c.downlink + ' Mb/s' : ''}` : '',
    cores: navigator.hardwareConcurrency || null, ram: navigator.deviceMemory || null,
    screen: `${screen.width}×${screen.height}`, uptime: fmtDur(Date.now() - t0), particles: holo.N,
    panels: desk.openIds(), cam: hands.on, mode: holo.mode, timers: notify.sched().map(s => ({ tipo: s.kind, etiqueta: s.label, vence: new Date(s.at).toLocaleTimeString('es-AR') }))
  };
};

registerPanels(app);

/* ---------- apartados ---------- */
const toggleEarth = () => holo.setMode(holo.mode === 'tierra' ? 'red' : 'tierra');
const toggleStudio = () => (app.studio.isOpen ? app.studio.close() : app.studio.open());
const TILES = [
  ['chat', 'Asistente', ICON.spark],
  ['reloj', 'Reloj y alarmas', ICON.clock],
  ['avisos', 'Avisos', ICON.bell],
  ['clima', 'Clima', ICON.weather],
  ['noticias', 'Noticias', ICON.news],
  ['notas', 'Notas', ICON.notes],
  ['musica', 'Música', ICON.music],
  ['vision', 'Memoria visual', ICON.eye],
  ['sistema', 'Sistema', ICON.system],
  ['holograma', 'Holograma', ICON.holo],
  ['v-tierra', 'Planeta Tierra', ICON.globe, toggleEarth, () => holo.mode === 'tierra'],
  ['v-taller', 'Taller 3D', ICON.cube, toggleStudio, () => app.studio.isOpen],
  ['v-desk', 'Escritorio con cámara', ICON.desk, () => setDesk(!body.classList.contains('desk')), () => body.classList.contains('desk')],
  ['v-sleep', 'Dormir', ICON.sleep, () => sleepMode(true), () => asleep],
  ['ajustes', 'Ajustes', ICON.gear],
  ['v-close', 'Cerrar todo', ICON.x3, () => { desk.closeAll(); if (holo.mode === 'tierra') holo.setMode('red'); app.studio.close(); }, () => false]
];
const sheet = $('#sheet'), tilesEl = $('#tiles');
TILES.forEach(([id, label, icon, action]) => tilesEl.append(h('button', {
  class: 'tile', 'data-tile': id, onclick: () => { closeSheet(); (action || (() => desk.toggle(id)))(); }
}, h('span', { html: icon }), h('span', {}, label))));
function markTiles() {
  TILES.forEach(([id, , , action, isOn]) => tilesEl.querySelector(`[data-tile="${id}"]`).classList.toggle('on', isOn ? isOn() : !action && desk.isOpen(id)));
}
function openSheet() { markTiles(); sheet.classList.remove('gone'); $('#appsBtn').classList.add('on'); }
function closeSheet() { sheet.classList.add('gone'); $('#appsBtn').classList.remove('on'); }
app.openSheet = openSheet;
$('#appsBtn').addEventListener('click', () => (sheet.classList.contains('gone') ? openSheet() : closeSheet()));
$('#sheetClose').addEventListener('click', closeSheet);
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
$('#bellBtn').addEventListener('click', () => desk.toggle('avisos'));
const markRail = () => { $('#bellBtn').classList.toggle('on', desk.isOpen('avisos')); };
bus.on('panel:open', markRail); bus.on('panel:close', markRail);

// menú en círculo: con la mano abierta quieta o con clic derecho en el fondo
const radial = createRadial([
  { label: 'Asistente', icon: ICON.spark, action: () => { setAsk(true); voice.listenOnce(t => bus.emit('voice:interim', t)); } },
  { label: 'Reloj', icon: ICON.clock, action: () => desk.open('reloj') },
  { label: 'Clima', icon: ICON.weather, action: () => desk.open('clima') },
  { label: 'Noticias', icon: ICON.news, action: () => desk.open('noticias') },
  { label: 'Tierra', icon: ICON.globe, action: toggleEarth },
  { label: 'Taller', icon: ICON.cube, action: () => app.studio.open() },
  { label: 'Apartados', icon: ICON.apps, action: openSheet },
  { label: 'Cerrar todo', icon: ICON.x3, action: () => { desk.closeAll(); if (holo.mode === 'tierra') holo.setMode('red'); app.studio.close(); } }
]);
addEventListener('contextmenu', e => { if (e.target.closest('#gl, #sq')) { e.preventDefault(); radial.openAt(e.clientX, e.clientY); } });

// cuenta regresiva del próximo temporizador debajo de los botones de la derecha
function tickRail() {
  const next = notify.sched()[0];
  $('#railTimer').textContent = next ? (next.kind === 'timer' ? fmtDur(next.at - Date.now()) : '⏰ ' + fmtTime(new Date(next.at))) : '';
}
setInterval(tickRail, 500); tickRail();
addEventListener('offline', () => notify.notify({ title: 'Sin conexión', body: 'Perdí internet. Los comandos simples siguen funcionando.', level: 'warn' }));

/* ---------- escritorio (cámara de fondo con los apartados alrededor) ---------- */
async function setDesk(on) {
  body.classList.toggle('desk', on); store.set('desk', on);
  if (on) {
    if (!hands.on && settings.deskCam) await hands.start();
    if (!desk.openIds().length) ['reloj', 'sistema', 'clima', 'noticias'].forEach(p => desk.open(p));
    holo.setZoom(.8);
  } else holo.setZoom(1);
  flash(on ? 'Escritorio' : 'Holograma');
}
app.setDesk = setDesk;

/* ---------- dormir / despertar ---------- */
let asleep = false;
function sleepMode(on) {
  asleep = on; body.classList.toggle('asleep', on);
  holo.setDim(on ? .18 : 1); holo.setSpin(on ? .3 : 1);
  if (on) { voice.hush(); chime('off'); }
}
function wake(loud) {
  if (!asleep) return;
  sleepMode(false); holo.burst(.06); chime('on');
  if (loud) greet(true);
}
app.sleep = sleepMode;
$('#sleepVeil').addEventListener('click', () => wake(true));

/* ---------- memoria visual: guardar fotos mientras la cámara está prendida ---------- */
let lastSnap = 0;
app.vision = {
  async capture(note = 'auto') { const img = hands.snapshot(448, .6); if (!img) return false; await memory.add(img, note); lastSnap = Date.now(); bus.emit('vision:new'); return true; }
};
setInterval(() => { if (hands.on && settings.visionMemory && Date.now() - lastSnap > settings.visionEvery * 60000) app.vision.capture(); }, 15000);
bus.on('cam', on => { if (on && settings.visionMemory) setTimeout(() => app.vision.capture(), 3000); });

/* ---------- alertas automáticas ---------- */
let battWarned = false;
bus.on('battery', b => {
  if (!settings.batteryAlert) return;
  if (b.level <= .15 && !b.charging && !battWarned) { battWarned = true; notify.notify({ title: 'Batería baja', body: `Queda ${Math.round(b.level * 100)}%. Conectá el cargador.`, level: 'warn', speak: true }); }
  if (b.charging || b.level > .25) battWarned = false;
});
async function rainCheck() {
  if (!settings.rainAlert) return;
  try {
    const w = await weather(); const soon = w.hours.slice(1, 4).find(x => x.rain >= 60);
    const key = soon ? soon.t : null;
    if (soon && store.get('rainWarned') !== key) { store.set('rainWarned', key); notify.notify({ title: 'Se viene lluvia', body: `${soon.rain}% de probabilidad a las ${soon.t.slice(11, 16)}.`, level: 'warn' }); }
  } catch (_) {}
}
setInterval(rainCheck, 30 * 60000);

/* ---------- inicio ---------- */
function greet(short) {
  const hr = new Date().getHours(), part = hr < 6 ? 'Buenas noches' : hr < 13 ? 'Buen día' : hr < 20 ? 'Buenas tardes' : 'Buenas noches';
  const n = settings.userName ? `, ${settings.userName}` : '';
  const s = short ? `Acá estoy${n}.` : `${part}${n}. Soy ${settings.aiName}: tocá ✨ para hablarme o escribirme.`;
  caption(s); app.say(s);
}
// la voz y el sonido se habilitan con el primer toque (lo exigen los navegadores)
document.addEventListener('pointerdown', () => voice.unlock(), { once: true, capture: true });

const hint = $('#hint');
const closeHint = () => { hint.classList.add('gone'); store.set('seen', 1); };
$('#start').addEventListener('click', () => { const first = !store.get('seen'); closeHint(); voice.unlock(); chime('on'); holo.burst(.05); if (first) greet(); });
$('#help').addEventListener('click', () => hint.classList.remove('gone'));
if (store.get('seen')) hint.classList.add('gone');

desk.restore();
if (store.get('desk')) setDesk(true);
if (settings.wake) voice.startWake();
if (settings.clap) voice.startClap();
setTimeout(rainCheck, 8000);

if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

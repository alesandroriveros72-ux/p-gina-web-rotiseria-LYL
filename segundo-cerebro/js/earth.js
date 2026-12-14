// Vista Tierra: el holograma se vuelve un planeta. Buscar lugares, ver hora y clima, medir distancias.
import { $, h, bus, esc } from './core.js';
import { ICON } from './icons.js';
import { llToVec, EARTH_R } from './particles.js';
import { geocode, placeInfo, localTime, distanceKm, flightTime, wmo } from './services.js';

export const CITIES = [
  ['Buenos Aires', -34.60, -58.38], ['Córdoba', -31.42, -64.18], ['Rosario', -32.95, -60.65], ['Mendoza', -32.89, -68.83],
  ['Santiago', -33.45, -70.67], ['Montevideo', -34.90, -56.16], ['Lima', -12.05, -77.04], ['Bogotá', 4.71, -74.07],
  ['Ciudad de México', 19.43, -99.13], ['São Paulo', -23.55, -46.63], ['Río de Janeiro', -22.91, -43.17], ['Caracas', 10.48, -66.90],
  ['Nueva York', 40.71, -74.01], ['Los Ángeles', 34.05, -118.24], ['Miami', 25.76, -80.19], ['Toronto', 43.65, -79.38],
  ['Madrid', 40.42, -3.70], ['Barcelona', 41.39, 2.17], ['Londres', 51.51, -0.13], ['París', 48.86, 2.35], ['Roma', 41.90, 12.50],
  ['Berlín', 52.52, 13.40], ['Moscú', 55.76, 37.62], ['Estambul', 41.01, 28.98], ['El Cairo', 30.04, 31.24], ['Lagos', 6.52, 3.38],
  ['Johannesburgo', -26.20, 28.05], ['Dubái', 25.20, 55.27], ['Bombay', 19.08, 72.88], ['Singapur', 1.35, 103.82],
  ['Pekín', 39.90, 116.41], ['Seúl', 37.57, 126.98], ['Tokio', 35.68, 139.69], ['Sídney', -33.87, 151.21], ['Auckland', -36.85, 174.76]
].map(([name, lat, lon]) => ({ name, lat, lon }));

export function createEarth(holo, ui) {
  const layer = $('#earthUI'), labels = $('#earthLabels');
  let active = false, sel = null, pair = [], measuring = false, custom = [];

  const card = h('div', { class: 'earth-card hud-block' });
  const bar = h('div', { class: 'earth-bar hud-block' },
    h('span', { class: 'earth-ico', html: ICON.search }),
    h('input', { class: 'earth-q', placeholder: 'Ir a… (ciudad o país)', enterkeyhint: 'go', 'aria-label': 'Buscar lugar' }),
    h('button', { class: 'chip earth-measure', title: 'Medir distancia', onclick: () => toggleMeasure() }, h('span', { html: ICON.ruler }), h('span', {}, 'Distancia')),
    h('button', { class: 'chip', title: 'Salir de la Tierra', onclick: () => holo.setMode('red') }, h('span', { html: ICON.close })));
  layer.append(bar, card);
  const q = bar.querySelector('input');
  q.addEventListener('keydown', e => { if (e.key === 'Enter' && q.value.trim()) { go(q.value.trim()); q.blur(); } });

  const labelEls = new Map();
  function allPlaces() { return CITIES.concat(custom); }
  function ensureLabels() {
    allPlaces().forEach(c => {
      if (labelEls.has(c.name)) return;
      const el = h('button', { class: 'city', 'data-click': '', onclick: () => select(c) }, h('i'), h('span', {}, c.name));
      labels.append(el); labelEls.set(c.name, el); c.v = llToVec(c.lat, c.lon, EARTH_R * 1.02);
    });
  }

  function overlay() {
    const seg = [];
    const pts = sel ? [sel] : [];
    pair.forEach(p => pts.push(p));
    pts.forEach(p => { // aguja vertical sobre el lugar
      const a = llToVec(p.lat, p.lon, EARTH_R), b = llToVec(p.lat, p.lon, EARTH_R * 1.12); seg.push(...a, ...b);
    });
    if (pair.length === 2) { // arco de gran círculo
      const [A, B] = pair, va = llToVec(A.lat, A.lon, 1), vb = llToVec(B.lat, B.lon, 1);
      const dot = Math.min(1, Math.max(-1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2])), om = Math.acos(dot), steps = 64;
      let prev = null;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, s = Math.sin(om) || 1, wa = Math.sin((1 - t) * om) / s, wb = Math.sin(t * om) / s;
        const lift = EARTH_R * (1.01 + Math.sin(Math.PI * t) * Math.min(.35, om * .18));
        const p = [0, 1, 2].map(k => (va[k] * wa + vb[k] * wb) * lift);
        if (prev) seg.push(...prev, ...p);
        prev = p;
      }
    }
    holo.setOverlay(seg, [1, .78, .35], .95);
  }

  async function select(c, fromVoice) {
    if (measuring) {
      pair.push(c); if (pair.length > 2) pair = [c];
      if (pair.length === 2) showDistance(); else card.innerHTML = `<b>Distancia</b><p>Elegí el segundo lugar (tocá una ciudad o buscala).</p>`;
      overlay(); holo.focusLatLon(c.lat, c.lon, 1.6);
      return;
    }
    sel = c; overlay();
    holo.focusLatLon(c.lat, c.lon, 2.3);
    labelEls.forEach((el, n) => el.classList.toggle('sel', n === c.name));
    card.classList.add('show');
    card.innerHTML = `<div class="ec-head"><span>${ICON.pin}</span><b>${esc(c.name)}</b>${c.country ? `<small>${esc(c.country)}</small>` : ''}</div>
      <div class="ec-coords">${c.lat.toFixed(2)}° ${c.lat >= 0 ? 'N' : 'S'} · ${Math.abs(c.lon).toFixed(2)}° ${c.lon >= 0 ? 'E' : 'O'}</div>
      <div class="ec-grid"><div><small>Hora local</small><b class="ec-time">…</b></div><div><small>Temp.</small><b class="ec-temp">…</b></div>
      <div><small>Viento</small><b class="ec-wind">…</b></div><div><small>Humedad</small><b class="ec-hum">…</b></div></div><div class="ec-sky"></div>`;
    try {
      const i = await placeInfo(c.lat, c.lon);
      if (sel !== c) return;
      c.offset = i.offset;
      card.querySelector('.ec-time').textContent = localTime(i.offset);
      card.querySelector('.ec-temp').textContent = Math.round(i.temp) + '°C';
      card.querySelector('.ec-wind').textContent = Math.round(i.wind) + ' km/h';
      card.querySelector('.ec-hum').textContent = i.hum + '%';
      const [d, e] = wmo(i.code); card.querySelector('.ec-sky').textContent = `${e} ${d}`;
      bus.emit('earth:info', { place: c, info: i });
    } catch (_) { card.querySelector('.ec-sky').textContent = 'Sin datos del clima (¿sin conexión?)'; }
    return c;
  }

  function showDistance() {
    const [a, b] = pair, km = distanceKm(a, b);
    card.classList.add('show');
    card.innerHTML = `<div class="ec-head"><span>${ICON.ruler}</span><b>${esc(a.name)} → ${esc(b.name)}</b></div>
      <div class="ec-dist">${Math.round(km).toLocaleString('es-AR')} km</div><div class="ec-coords">≈ ${flightTime(km)} de vuelo directo</div>`;
    return { km, flight: flightTime(km) };
  }
  function toggleMeasure(onOff) {
    measuring = onOff == null ? !measuring : onOff; pair = [];
    bar.querySelector('.earth-measure').classList.toggle('on', measuring);
    card.classList.toggle('show', measuring);
    if (measuring) card.innerHTML = `<b>Distancia</b><p>Elegí dos lugares (tocá o pellizcá las ciudades, o buscalas).</p>`;
    overlay();
  }

  async function find(name) {
    const n = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const hit = allPlaces().find(c => c.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') === n);
    if (hit) return hit;
    const g = await geocode(name);
    if (!g) return null;
    const c = { name: g.name, country: g.country, lat: g.lat, lon: g.lon };
    if (!allPlaces().some(x => x.name === c.name)) { custom.push(c); ensureLabels(); }
    return c;
  }
  async function go(name) {
    if (holo.mode !== 'tierra') holo.setMode('tierra');
    const c = await find(name);
    if (!c) { ui.message(`No encontré “${esc(name)}”.`); return null; }
    await select(c);
    return c;
  }
  async function measure(a, b) {
    if (holo.mode !== 'tierra') holo.setMode('tierra');
    const A = await find(a), B = await find(b);
    if (!A || !B) return null;
    measuring = true; bar.querySelector('.earth-measure').classList.add('on'); pair = [A, B]; overlay();
    const mid = { lat: (A.lat + B.lat) / 2, lon: (A.lon + B.lon) / 2 }; holo.focusLatLon(mid.lat, mid.lon, 1.25);
    return { from: A.name, to: B.name, ...showDistance() };
  }

  // etiquetas que siguen al globo
  bus.on('holo:frame', () => {
    if (!active) return;
    const shown = [];
    const items = allPlaces().map(c => ({ c, el: labelEls.get(c.name), p: holo.project(c.v) })).filter(o => o.el);
    // primero el elegido y los más cercanos a la cámara; si un nombre se encima con otro, se ve solo el punto
    items.sort((a, b) => (b.c === sel) - (a.c === sel) || a.p.depth - b.p.depth);
    items.forEach(({ c, el, p }) => {
      const vis = p.facing && p.x > -40 && p.x < innerWidth + 40;
      el.style.transform = `translate(${p.x}px, ${p.y}px)`;
      el.classList.toggle('hide', !vis);
      if (!vis) return;
      const w = c.name.length * 6.6 + 14, box = [p.x, p.y - 7, p.x + w, p.y + 7];
      const clash = shown.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
      el.classList.toggle('dot', clash && c !== sel);
      if (!clash || c === sel) shown.push(box);
    });
  });
  bus.on('holo:mode', m => {
    active = m === 'tierra';
    document.body.classList.toggle('earth', active);
    if (active) { ensureLabels(); overlay(); if (!sel) holo.setZoom(1.15); }
    else { card.classList.remove('show'); measuring = false; pair = []; sel = null; }
  });

  return { go, measure, select, toggleMeasure, find, get active() { return active; } };
}

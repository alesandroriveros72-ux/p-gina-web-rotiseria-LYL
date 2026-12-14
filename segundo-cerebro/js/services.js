// Datos de afuera: clima y lugares (Open-Meteo, sin clave), noticias, y la memoria visual (IndexedDB).
import { settings, setSetting, store } from './core.js';

/* ---------- clima ---------- */
const WMO = {
  0: ['Despejado', '☀️'], 1: ['Mayormente despejado', '🌤️'], 2: ['Parcialmente nublado', '⛅'], 3: ['Nublado', '☁️'],
  45: ['Niebla', '🌫️'], 48: ['Niebla con escarcha', '🌫️'], 51: ['Llovizna leve', '🌦️'], 53: ['Llovizna', '🌦️'], 55: ['Llovizna intensa', '🌧️'],
  56: ['Llovizna helada', '🌧️'], 57: ['Llovizna helada', '🌧️'], 61: ['Lluvia leve', '🌦️'], 63: ['Lluvia', '🌧️'], 65: ['Lluvia fuerte', '🌧️'],
  66: ['Lluvia helada', '🌧️'], 67: ['Lluvia helada', '🌧️'], 71: ['Nieve leve', '🌨️'], 73: ['Nieve', '🌨️'], 75: ['Nieve fuerte', '❄️'], 77: ['Granizo fino', '🌨️'],
  80: ['Chaparrones', '🌦️'], 81: ['Chaparrones', '🌧️'], 82: ['Chaparrones fuertes', '⛈️'], 85: ['Nevadas', '🌨️'], 86: ['Nevadas fuertes', '❄️'],
  95: ['Tormenta', '⛈️'], 96: ['Tormenta con granizo', '⛈️'], 99: ['Tormenta con granizo', '⛈️']
};
export const wmo = c => WMO[c] || ['—', '🌡️'];

export async function geocode(name) {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=es&format=json`);
  const j = await r.json();
  const g = j.results && j.results[0];
  if (!g) return null;
  return { name: g.name, country: g.country || '', admin: g.admin1 || '', lat: g.latitude, lon: g.longitude, tz: g.timezone };
}

function geolocate() {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lon: p.coords.longitude }), () => res(null), { timeout: 8000, maximumAge: 36e5 });
  });
}

export async function myPlace() {
  if (settings.lat != null && settings.lon != null) return { lat: settings.lat, lon: settings.lon, name: settings.city || 'Tu ubicación' };
  if (settings.city) { const g = await geocode(settings.city); if (g) { setSetting('lat', g.lat); setSetting('lon', g.lon); return g; } }
  const p = await geolocate();
  if (p) { setSetting('lat', p.lat); setSetting('lon', p.lon); return { ...p, name: 'Tu ubicación' }; }
  return { lat: -34.6037, lon: -58.3816, name: 'Buenos Aires' };
}

let wxCache = null;
export async function weather(place, force = false) {
  place = place || await myPlace();
  const key = place.lat.toFixed(2) + ',' + place.lon.toFixed(2);
  if (!force && wxCache && wxCache.key === key && Date.now() - wxCache.t < 6e5) return wxCache.data;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}` +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day' +
    '&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset' +
    '&forecast_days=5&timezone=auto';
  const j = await (await fetch(url)).json();
  const nowIso = j.current.time, hi = Math.max(0, j.hourly.time.indexOf(nowIso.slice(0, 13) + ':00'));
  const data = {
    place: place.name, lat: place.lat, lon: place.lon, tz: j.timezone, offset: j.utc_offset_seconds,
    temp: j.current.temperature_2m, feels: j.current.apparent_temperature, hum: j.current.relative_humidity_2m,
    wind: j.current.wind_speed_10m, code: j.current.weather_code, isDay: j.current.is_day,
    hours: j.hourly.time.slice(hi, hi + 12).map((t, i) => ({ t, temp: j.hourly.temperature_2m[hi + i], rain: j.hourly.precipitation_probability[hi + i], code: j.hourly.weather_code[hi + i] })),
    days: j.daily.time.map((t, i) => ({ t, code: j.daily.weather_code[i], max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i], rain: j.daily.precipitation_probability_max[i] })),
    sunrise: j.daily.sunrise[0], sunset: j.daily.sunset[0]
  };
  wxCache = { key, t: Date.now(), data };
  return data;
}

// clima actual + hora local de cualquier lugar (para la vista Tierra)
export async function placeInfo(lat, lon) {
  const j = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`)).json();
  return { temp: j.current.temperature_2m, hum: j.current.relative_humidity_2m, wind: j.current.wind_speed_10m, code: j.current.weather_code, offset: j.utc_offset_seconds, tz: j.timezone };
}
export function localTime(offsetSec) {
  const d = new Date(Date.now() + offsetSec * 1000);
  return d.toISOString().slice(11, 16);
}

/* ---------- distancia ---------- */
export function distanceKm(a, b) {
  const R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
export function flightTime(km) { // avión comercial ~820 km/h + 30 min de despegue y aterrizaje
  const m = Math.round(km / 820 * 60 + 30);
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/* ---------- noticias ---------- */
let newsCache = {};
export async function news(topic = '') {
  const k = topic || '_';
  if (newsCache[k] && Date.now() - newsCache[k].t < 6e5) return newsCache[k].items;
  let items = [];
  try {
    const r = await fetch('/api/news' + (topic ? '?q=' + encodeURIComponent(topic) : ''));
    if (r.ok && (r.headers.get('content-type') || '').includes('json')) items = (await r.json()).items || [];
  } catch (_) {}
  if (!items.length) { // respaldo sin servidor: portada de Hacker News (en inglés)
    try {
      const q = topic ? `search?query=${encodeURIComponent(topic)}&tags=story&hitsPerPage=20` : 'search?tags=front_page&hitsPerPage=20';
      const j = await (await fetch('https://hn.algolia.com/api/v1/' + q)).json();
      items = j.hits.map(x => ({ title: x.title, link: x.url || `https://news.ycombinator.com/item?id=${x.objectID}`, source: 'Hacker News', date: x.created_at }));
    } catch (_) {}
  }
  newsCache[k] = { t: Date.now(), items };
  return items;
}

/* ---------- memoria visual (fotos de la cámara guardadas en el dispositivo) ---------- */
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('nexo', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('snaps', { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('snaps', mode), s = t.objectStore('snaps'); const out = fn(s); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); };
export const memory = {
  async add(data, note = '') {
    await tx('readwrite', s => s.add({ ts: Date.now(), data, note }));
    const all = await this.list(1000);
    if (all.length > 240) await tx('readwrite', s => { all.slice(240).forEach(x => s.delete(x.id)); });
  },
  async list(n = 50) { const all = await tx('readonly', s => s.getAll()); return (all || []).sort((a, b) => b.ts - a.ts).slice(0, n); },
  async clear() { await tx('readwrite', s => s.clear()); },
  async remove(id) { await tx('readwrite', s => s.delete(id)); }
};

/* ---------- notas ---------- */
export const notes = {
  all: () => store.get('notes', []),
  add(text) { const n = notes.all(); const it = { id: Date.now(), text, ts: Date.now() }; n.unshift(it); store.set('notes', n); return it; },
  remove(id) { store.set('notes', notes.all().filter(x => x.id !== id)); },
  set(list) { store.set('notes', list); }
};

// Notificaciones: avisos dentro de la app, centro de avisos, notificaciones del sistema
// y programador de temporizadores / alarmas / recordatorios (se guardan aunque recargues).
import { $, h, bus, store, settings, chime, vibrate, fmtTime } from './core.js';
import { ICON } from './icons.js';

export function createNotify() {
  const box = $('#toasts'), badge = $('#bellBadge');
  let items = store.get('notifs', []);
  let sched = store.get('sched', []);
  const save = () => { store.set('notifs', items.slice(0, 60)); store.set('sched', sched); };

  function updateBadge() {
    const n = items.filter(i => !i.read).length;
    badge.textContent = n > 9 ? '9+' : n; badge.classList.toggle('show', n > 0);
  }

  async function sysNotify(title, body, tag) {
    if (!settings.sysNotif || !('Notification' in window) || Notification.permission !== 'granted') return;
    const opts = { body, tag: tag || 'nx' + Date.now(), icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', renotify: true, vibrate: [120, 60, 120] };
    try {
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg) return reg.showNotification(title, opts);
      new Notification(title, opts);
    } catch (e) { console.warn('notificación', e); }
  }

  function notify({ title, body = '', level = 'info', sticky = false, sys, speak = false, actions } = {}) {
    const it = { id: 'n' + Date.now() + Math.random().toString(36).slice(2, 6), title, body, level, ts: Date.now(), read: false };
    items.unshift(it); items = items.slice(0, 60); save(); updateBadge();
    chime(level === 'alarm' ? 'alarm' : level === 'error' ? 'err' : 'notif');
    if (level === 'alarm') vibrate([300, 120, 300, 120, 300]); else vibrate(30);
    const t = h('div', { class: `toast lv-${level}` },
      h('span', { class: 'toast-ico', html: level === 'alarm' ? ICON.clock : ICON.bell }),
      h('div', { class: 'toast-txt' }, h('b', {}, title), body ? h('p', {}, body) : null),
      h('button', { class: 'toast-x', html: ICON.close, 'aria-label': 'Cerrar', onclick: () => dismiss() }));
    if (actions) { const row = h('div', { class: 'toast-act' }); actions.forEach(a => row.append(h('button', { onclick: () => { a.run(); dismiss(); } }, a.label))); t.querySelector('.toast-txt').append(row); }
    box.prepend(t);
    requestAnimationFrame(() => t.classList.add('show'));
    let alarmLoop = 0;
    if (level === 'alarm') alarmLoop = setInterval(() => chime('alarm'), 2600);
    const timer = sticky || level === 'alarm' ? 0 : setTimeout(dismiss, 6000);
    function dismiss() { clearTimeout(timer); clearInterval(alarmLoop); t.classList.remove('show'); setTimeout(() => t.remove(), 300); it.read = true; save(); updateBadge(); }
    if (sys || (sys !== false && (document.hidden || level === 'alarm'))) sysNotify(title, body, it.id);
    if (speak) bus.emit('say', body ? `${title}. ${body}` : title);
    bus.emit('notifs', items);
    if (level === 'alarm') setTimeout(() => { clearInterval(alarmLoop); }, 60000);
    return it.id;
  }

  // ---- programador ----
  function schedule({ kind = 'timer', label = '', at, dur }) {
    const s = { id: 's' + Date.now() + Math.random().toString(36).slice(2, 5), kind, label, at, dur, created: Date.now() };
    sched.push(s); sched.sort((a, b) => a.at - b.at); save(); bus.emit('sched', sched);
    return s;
  }
  function cancel(id) { const n = sched.length; sched = sched.filter(s => s.id !== id && s.label.toLowerCase() !== String(id).toLowerCase()); save(); bus.emit('sched', sched); return n !== sched.length; }
  function fire(s, late) {
    const title = s.kind === 'timer' ? 'Temporizador terminado' : s.kind === 'alarm' ? 'Alarma' : 'Recordatorio';
    const body = (s.label || '') + (late ? ` (era para las ${fmtTime(new Date(s.at))})` : '');
    notify({ title, body, level: s.kind === 'reminder' ? 'warn' : 'alarm', speak: true, sys: true });
  }
  function tick() {
    const now = Date.now(); let changed = false;
    sched = sched.filter(s => { if (s.at <= now) { fire(s, now - s.at > 60000); changed = true; return false; } return true; });
    if (changed) { save(); bus.emit('sched', sched); }
    bus.emit('sched:tick', sched);
  }
  setInterval(tick, 500);
  setTimeout(tick, 1500); // dispara lo que venció mientras la página estaba cerrada

  async function requestPermission() {
    if (!('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'default') { try { return await Notification.requestPermission(); } catch (_) { return 'denied'; } }
    return Notification.permission;
  }
  function markRead() { items.forEach(i => (i.read = true)); save(); updateBadge(); bus.emit('notifs', items); }
  function clear() { items = []; save(); updateBadge(); bus.emit('notifs', items); }
  updateBadge();

  return { notify, schedule, cancel, requestPermission, markRead, clear, list: () => items, sched: () => sched };
}

// Escritorio holográfico: paneles flotantes que se abren, se mueven (dedo, mouse o mano) y se cierran.
import { $, h, clamp, bus, store, vibrate, chime, COARSE } from './core.js';
import { ICON } from './icons.js';

export function createDesk() {
  const layer = $('#panels');
  const defs = new Map();      // id -> definición
  const open = new Map();      // id -> { el, api }
  let z = 10;
  const saved = store.get('panels', {});

  function register(id, def) { defs.set(id, { id, ...def }); }

  // posición inicial: en la columna de su lado, debajo de los paneles que ya están abiertos ahí
  function defaultPos(id, w) {
    const W = innerWidth, H = innerHeight, d = defs.get(id), side = W < 700 ? 'center' : (d.side || 'left');
    const x = side === 'right' ? W - w - 18 : side === 'center' ? (W - w) / 2 : 18;
    const top = 64, bottomLimit = H - 200;
    const same = [...open.values()].map(p => p.el).filter(el => Math.abs((el._x || 0) - x) < 60);
    let y = top;
    if (W >= 700) {
      const bottoms = same.map(el => (el._y || 0) + el.offsetHeight);
      const lowest = bottoms.length ? Math.max(...bottoms) : 0;
      y = lowest ? lowest + 10 : top;
      if (y > bottomLimit) y = top + (same.length % 5) * 36; // ya no entra: en cascada
    } else y = top + 6 + (same.length % 4) * 30;
    return { x: Math.max(6, x + (W < 700 ? (same.length % 3 - 1) * 10 : 0)), y };
  }

  function openPanel(id, opts = {}) {
    const d = defs.get(id); if (!d) return false;
    if (open.has(id)) { const p = open.get(id); front(p.el); p.el.classList.remove('minimized'); pulse(p.el); if (p.api && p.api.onOpen) p.api.onOpen(opts); return true; }
    const w = Math.min(d.w || 320, innerWidth - 12);
    const head = h('div', { class: 'panel-head' },
      h('span', { class: 'panel-ico', html: d.icon || '' }),
      h('span', { class: 'panel-title' }, d.title),
      h('button', { class: 'panel-btn', 'aria-label': 'Cerrar', title: 'Cerrar', html: ICON.close, onclick: e => { e.stopPropagation(); close(id); } })
    );
    const body = h('div', { class: 'panel-body' });
    const el = h('section', { class: 'panel opening', 'data-id': id, style: { width: w + 'px' } }, h('i', { class: 'corner tl' }), h('i', { class: 'corner br' }), head, body);
    layer.append(el);
    const pos = saved[id] && saved[id].x != null && innerWidth >= 700 ? saved[id] : defaultPos(id, w);
    place(el, pos.x, pos.y);
    front(el);
    const api = d.build ? d.build(body, el, opts) || {} : {};
    open.set(id, { el, api });
    requestAnimationFrame(() => el.classList.remove('opening'));
    dragByPointer(el, head);
    remember();
    chime('tick');
    bus.emit('panel:open', id);
    if (api.onOpen) api.onOpen(opts);
    return true;
  }
  function pulse(el) { el.classList.remove('ping'); void el.offsetWidth; el.classList.add('ping'); }

  function close(id, crushed = false) {
    const p = open.get(id); if (!p) return false;
    open.delete(id);
    if (p.api && p.api.onClose) try { p.api.onClose(); } catch (_) {}
    p.el.classList.add(crushed ? 'crushed' : 'closing');
    setTimeout(() => p.el.remove(), 320);
    remember();
    if (crushed) vibrate(15);
    chime('off');
    bus.emit('panel:close', id);
    return true;
  }
  function closeAll() { [...open.keys()].forEach(id => close(id)); }
  function toggle(id) { return open.has(id) ? close(id) : openPanel(id); }
  function front(el) { el.style.zIndex = ++z; }
  function place(el, x, y) {
    const w = el.offsetWidth || 300;
    x = clamp(x, -w + 60, innerWidth - 60); y = clamp(y, 0, innerHeight - 40);
    el.style.transform = `translate(${x}px, ${y}px)`; el._x = x; el._y = y;
  }
  function moveBy(el, dx, dy) { place(el, (el._x || 0) + dx, (el._y || 0) + dy); }
  function save(el) { saved[el.dataset.id] = { x: el._x, y: el._y }; remember(); }
  function remember() {
    Object.keys(saved).forEach(k => { saved[k].open = open.has(k); });
    open.forEach((_, k) => { saved[k] = saved[k] || {}; saved[k].open = true; });
    store.set('panels', saved);
  }

  // arrastrar con mouse / dedo desde la barra del panel; tirarlo fuera de la pantalla lo cierra
  function dragByPointer(el, head) {
    let st = null;
    head.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      head.setPointerCapture(e.pointerId); front(el);
      st = { id: e.pointerId, x: e.clientX, y: e.clientY, vx: 0, vy: 0, t: performance.now() };
      el.classList.add('grabbed');
    });
    head.addEventListener('pointermove', e => {
      if (!st || e.pointerId !== st.id) return;
      const dx = e.clientX - st.x, dy = e.clientY - st.y, now = performance.now(), dt = Math.max(1, now - st.t);
      st.vx = st.vx * .5 + dx / dt * 8; st.vy = st.vy * .5 + dy / dt * 8;
      st.x = e.clientX; st.y = e.clientY; st.t = now;
      moveBy(el, dx, dy);
    });
    const end = e => {
      if (!st || e.pointerId !== st.id) return;
      el.classList.remove('grabbed');
      const r = el.getBoundingClientRect();
      const visW = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) / r.width;
      if (visW < .4 || Math.abs(st.vx) > 60) close(el.dataset.id, true); else save(el);
      st = null;
    };
    head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
    el.addEventListener('pointerdown', () => front(el), true);
  }

  function restore() {
    Object.entries(saved).forEach(([id, s]) => { if (s.open && defs.has(id)) openPanel(id); });
  }
  addEventListener('resize', () => open.forEach(p => place(p.el, p.el._x, p.el._y)));

  return {
    register, open: openPanel, close, closeAll, toggle, front, moveBy, save, restore,
    isOpen: id => open.has(id),
    openIds: () => [...open.keys()],
    api: id => open.get(id)?.api,
    defs: () => [...defs.values()]
  };
}

// Dock inferior (íconos) y menú radial (aparece en la mano abierta o con clic derecho / mantener en el fondo)
export function createDock(items) {
  const dock = $('#dock');
  items.forEach(it => {
    const b = h('button', { class: 'dock-btn', 'data-dock': it.id, title: it.label, 'aria-label': it.label, onclick: it.action },
      h('span', { class: 'dock-ico', html: it.icon }), h('span', { class: 'dock-lbl' }, it.label));
    dock.append(b);
  });
  bus.on('panel:open', id => dock.querySelector(`[data-dock="${id}"]`)?.classList.add('on'));
  bus.on('panel:close', id => dock.querySelector(`[data-dock="${id}"]`)?.classList.remove('on'));
  bus.on('view', v => dock.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v)));
  return dock;
}

export function createRadial(items) {
  let el = null, timer = 0;
  function openAt(x, y) {
    closeR();
    const R = COARSE ? 92 : 104, n = items.length;
    x = clamp(x, R + 34, innerWidth - R - 34); y = clamp(y, R + 34, innerHeight - R - 34);
    el = h('div', { class: 'radial', style: { left: x + 'px', top: y + 'px' } }, h('div', { class: 'radial-ring' }), h('div', { class: 'radial-core' }, '✕'));
    el.querySelector('.radial-core').addEventListener('click', closeR);
    items.forEach((it, i) => {
      const a = -Math.PI / 2 + i / n * Math.PI * 2;
      const b = h('button', { class: 'radial-item', style: { transform: `translate(${Math.cos(a) * R}px, ${Math.sin(a) * R}px)`, transitionDelay: i * 25 + 'ms' }, onclick: () => { closeR(); it.action(); } },
        h('span', { html: it.icon }), h('small', {}, it.label));
      el.append(b);
    });
    document.body.append(el);
    requestAnimationFrame(() => el && el.classList.add('show'));
    clearTimeout(timer); timer = setTimeout(closeR, 6000);
    chime('on');
  }
  function closeR() { if (!el) return; const e = el; el = null; e.classList.remove('show'); setTimeout(() => e.remove(), 250); }
  document.addEventListener('pointerdown', e => { if (el && !e.target.closest('.radial')) closeR(); }, true);
  return { openAt, close: closeR, isOpen: () => !!el };
}

// Taller 3D: diseñar con piezas básicas (en milímetros) y exportar a STL / OBJ / GLB para descargar.
// No manda nada a ninguna impresora.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { TransformControls } from 'three/addons/TransformControls.js';
import { STLExporter } from 'three/addons/STLExporter.js';
import { OBJExporter } from 'three/addons/OBJExporter.js';
import { GLTFExporter } from 'three/addons/GLTFExporter.js';
import { $, h, bus, store, clamp, esc } from './core.js';
import { ICON } from './icons.js';

const TYPES = {
  cubo: { label: 'Cubo', def: [40, 40, 40] },
  esfera: { label: 'Esfera', def: [40, 40, 40] },
  cilindro: { label: 'Cilindro', def: [30, 50, 30] },
  cono: { label: 'Cono', def: [40, 50, 40] },
  toro: { label: 'Toro', def: [50, 15, 50] },
  piramide: { label: 'Pirámide', def: [40, 40, 40] },
  capsula: { label: 'Cápsula', def: [20, 50, 20] },
  tubo: { label: 'Tubo', def: [30, 50, 30] }
};
const geoCache = {};
function unitGeo(t) { // geometrías de tamaño 1×1×1 centradas; el tamaño real va en la escala
  if (geoCache[t]) return geoCache[t];
  let g;
  switch (t) {
    case 'esfera': g = new THREE.SphereGeometry(.5, 48, 32); break;
    case 'cilindro': g = new THREE.CylinderGeometry(.5, .5, 1, 48); break;
    case 'cono': g = new THREE.ConeGeometry(.5, 1, 48); break;
    case 'toro': g = new THREE.TorusGeometry(.35, .15, 24, 64); g.rotateX(Math.PI / 2); g.scale(1, 1 / .3, 1); break;
    case 'piramide': g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4); g.rotateY(Math.PI / 4); break;
    case 'capsula': g = new THREE.CapsuleGeometry(.25, .5, 8, 24); g.scale(2, 1, 2); break;
    case 'tubo': {
      const s = new THREE.Shape(); s.absarc(0, 0, .5, 0, Math.PI * 2, false);
      const hole = new THREE.Path(); hole.absarc(0, 0, .36, 0, Math.PI * 2, true); s.holes.push(hole);
      g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 48 }); g.rotateX(-Math.PI / 2); g.translate(0, -.5, 0); break;
    }
    default: g = new THREE.BoxGeometry(1, 1, 1);
  }
  g.computeVertexNormals();
  return (geoCache[t] = g);
}
const D2R = Math.PI / 180;

export function createStudio(app) {
  const root = h('div', { id: 'studio', class: 'studio' });
  document.body.append(root);
  const W = () => innerWidth, H = () => innerHeight;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(W(), H());
  renderer.setClearColor(0x000000, 0);
  root.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, W() / H(), 1, 5000);
  camera.position.set(190, 170, 240);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.target.set(0, 25, 0); orbit.enableDamping = true; orbit.update();
  scene.add(new THREE.HemisphereLight(0xbfefff, 0x1a1030, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(120, 260, 160); scene.add(sun);
  const rim = new THREE.DirectionalLight(0x8a6bff, .8); rim.position.set(-200, 80, -150); scene.add(rim);
  const grid = new THREE.GridHelper(300, 30, 0x5ef2ff, 0x1b4a63); grid.material.transparent = true; grid.material.opacity = .45; scene.add(grid);
  const grid2 = new THREE.GridHelper(300, 300, 0x0f2a3a, 0x0f2a3a); grid2.material.transparent = true; grid2.material.opacity = .25; grid2.position.y = -.05; scene.add(grid2);
  const axes = new THREE.AxesHelper(40); axes.position.y = .1; scene.add(axes);
  const group = new THREE.Group(); scene.add(group);

  const tc = new TransformControls(camera, renderer.domElement);
  tc.setTranslationSnap(1); tc.setRotationSnap(5 * D2R); tc.setScaleSnap(.5);
  const tcHelper = tc.getHelper ? tc.getHelper() : tc; scene.add(tcHelper);
  tc.addEventListener('dragging-changed', e => { orbit.enabled = !e.value; if (!e.value) { normalizeScale(sel); commit(); } });
  tc.addEventListener('objectChange', () => { syncProps(); });

  let sel = null, holoLook = store.get('studio_holo', true), name = store.get('design_name', 'mi-diseño');
  const undoS = [], redoS = [];

  /* ---------- UI ---------- */
  const tb = h('div', { class: 'st-top hud-block' },
    h('span', { class: 'st-title', html: ICON.cube }),
    h('input', { class: 'st-name', value: name, 'aria-label': 'Nombre del diseño', onchange: e => { name = e.target.value.trim() || 'diseño'; store.set('design_name', name); } }),
    btn('undo', 'Deshacer', undo), btn('redo', 'Rehacer', redo),
    btn('save', 'Guardar', () => saveAs()), btn('folder', 'Abrir guardado', () => toggleList()),
    h('div', { class: 'st-exp' }, h('button', { class: 'chip', onclick: () => exportAs('stl') }, h('span', { html: ICON.download }), 'STL'),
      h('button', { class: 'chip', onclick: () => exportAs('obj') }, 'OBJ'), h('button', { class: 'chip', onclick: () => exportAs('glb') }, 'GLB')),
    btn('close', 'Cerrar el taller', () => close()));
  const add = h('div', { class: 'st-add hud-block' }, ...Object.entries(TYPES).map(([k, v]) => h('button', { class: 'chip', onclick: () => { addObj({ tipo: k }); commit(); } }, h('span', { html: ICON.plus }), v.label)));
  const modes = h('div', { class: 'st-modes hud-block' },
    modeBtn('translate', ICON.move, 'Mover'), modeBtn('rotate', ICON.rotate, 'Rotar'), modeBtn('scale', ICON.scale, 'Escalar'),
    btn('copy', 'Duplicar', () => { if (sel) { const o = serialize1(sel); o.x += 10; o.z += 10; select(addObj(o)); commit(); } }),
    btn('trash', 'Borrar', () => { if (sel) { group.remove(sel); select(null); commit(); } }),
    h('button', { class: 'chip st-holo' + (holoLook ? ' on' : ''), onclick: e => { holoLook = !holoLook; store.set('studio_holo', holoLook); e.currentTarget.classList.toggle('on', holoLook); group.children.forEach(styleMesh); } }, 'Holo'));
  const props = h('div', { class: 'st-props hud-block' });
  const list = h('div', { class: 'st-list hud-block' });
  const hint = h('div', { class: 'st-hint' }, 'Medidas en mm · tocá una pieza para elegirla · arrastrá el fondo para girar la vista');
  root.append(tb, add, modes, props, list, hint);
  function btn(icon, label, fn) { return h('button', { class: 'chip', title: label, 'aria-label': label, onclick: fn }, h('span', { html: ICON[icon] })); }
  function modeBtn(m, icon, label) { return h('button', { class: 'chip st-mode' + (m === 'translate' ? ' on' : ''), 'data-m': m, title: label, onclick: () => setTMode(m) }, h('span', { html: icon }), h('small', {}, label)); }
  function setTMode(m) { tc.setMode(m); modes.querySelectorAll('.st-mode').forEach(b => b.classList.toggle('on', b.dataset.m === m)); }

  /* ---------- objetos ---------- */
  function styleMesh(m) {
    const c = new THREE.Color(m.userData.color || '#5ef2ff');
    m.material.color = c; m.material.emissive = c.clone().multiplyScalar(holoLook ? .35 : .05);
    m.material.transparent = holoLook; m.material.opacity = holoLook ? .82 : 1;
    m.material.metalness = .15; m.material.roughness = .45;
    if (m.userData.edges) m.userData.edges.visible = holoLook;
  }
  function addObj(o) {
    const tipo = TYPES[o.tipo] ? o.tipo : 'cubo', d = TYPES[tipo].def;
    const mat = new THREE.MeshStandardMaterial();
    const m = new THREE.Mesh(unitGeo(tipo), mat);
    const ax = clamp(+o.ancho || d[0], .5, 2000), al = clamp(+o.alto || d[1], .5, 2000), pr = clamp(+o.profundo || d[2], .5, 2000);
    m.scale.set(ax, al, pr);
    m.position.set(+o.x || 0, o.y != null ? +o.y : al / 2, +o.z || 0);
    m.rotation.set((+o.rot_x || 0) * D2R, (+o.rot_y || 0) * D2R, (+o.rot_z || 0) * D2R);
    m.userData = { tipo, color: /^#[0-9a-f]{3,8}$/i.test(o.color || '') ? o.color : '#5ef2ff', nombre: o.nombre || TYPES[tipo].label };
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(unitGeo(tipo), 25), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .35 }));
    m.add(edges); m.userData.edges = edges;
    styleMesh(m); group.add(m);
    refreshList();
    return m;
  }
  function normalizeScale(m) { if (!m) return; ['x', 'y', 'z'].forEach(k => { m.scale[k] = Math.max(.5, Math.abs(m.scale[k])); }); }
  function serialize1(m) {
    return { tipo: m.userData.tipo, nombre: m.userData.nombre, color: m.userData.color, x: +m.position.x.toFixed(2), y: +m.position.y.toFixed(2), z: +m.position.z.toFixed(2),
      ancho: +m.scale.x.toFixed(2), alto: +m.scale.y.toFixed(2), profundo: +m.scale.z.toFixed(2),
      rot_x: +(m.rotation.x / D2R).toFixed(1), rot_y: +(m.rotation.y / D2R).toFixed(1), rot_z: +(m.rotation.z / D2R).toFixed(1) };
  }
  const serialize = () => group.children.filter(c => c.isMesh).map(serialize1);
  function load(objs) { select(null); [...group.children].forEach(c => group.remove(c)); (objs || []).forEach(addObj); refreshList(); }
  function commit() { const s = JSON.stringify(serialize()); if (undoS[undoS.length - 1] !== s) { undoS.push(s); if (undoS.length > 60) undoS.shift(); redoS.length = 0; } store.set('design_current', JSON.parse(s)); refreshList(); syncProps(); }
  function undo() { if (undoS.length < 2) return; redoS.push(undoS.pop()); load(JSON.parse(undoS[undoS.length - 1])); store.set('design_current', JSON.parse(undoS[undoS.length - 1])); }
  function redo() { if (!redoS.length) return; const s = redoS.pop(); undoS.push(s); load(JSON.parse(s)); store.set('design_current', JSON.parse(s)); }

  function select(m) {
    sel = m;
    if (m) tc.attach(m); else tc.detach();
    syncProps(); refreshList();
  }
  function syncProps() {
    if (!sel) { props.innerHTML = '<p class="st-empty">Elegí una pieza para ver y cambiar sus medidas.</p>'; return; }
    const o = serialize1(sel);
    if (props.dataset.for === sel.uuid && props.contains(document.activeElement)) { // no pisar lo que se está escribiendo
      props.querySelectorAll('input[data-k]').forEach(i => { if (i !== document.activeElement) i.value = o[i.dataset.k]; });
      return;
    }
    props.dataset.for = sel.uuid;
    const f = (k, label) => `<label><small>${label}</small><input data-k="${k}" type="number" step="1" value="${o[k]}"></label>`;
    props.innerHTML = `<div class="st-ph"><input class="st-pname" data-k="nombre" value="${esc(o.nombre)}"><input type="color" data-k="color" value="${esc(o.color.length === 7 ? o.color : '#5ef2ff')}"></div>
      <div class="st-row"><b>Tamaño (mm)</b>${f('ancho', 'Ancho')}${f('alto', 'Alto')}${f('profundo', 'Prof.')}</div>
      <div class="st-row"><b>Posición</b>${f('x', 'X')}${f('y', 'Y')}${f('z', 'Z')}</div>
      <div class="st-row"><b>Giro (°)</b>${f('rot_x', 'X')}${f('rot_y', 'Y')}${f('rot_z', 'Z')}</div>
      <button class="chip st-ground">Apoyar en el suelo</button>`;
    props.querySelectorAll('input[data-k]').forEach(i => i.addEventListener('change', () => {
      const k = i.dataset.k, v = i.type === 'number' ? +i.value : i.value;
      if (k === 'nombre') sel.userData.nombre = v;
      else if (k === 'color') { sel.userData.color = v; styleMesh(sel); }
      else if (k === 'ancho') sel.scale.x = Math.max(.5, v); else if (k === 'alto') sel.scale.y = Math.max(.5, v); else if (k === 'profundo') sel.scale.z = Math.max(.5, v);
      else if (k === 'x' || k === 'y' || k === 'z') sel.position[k] = v;
      else if (k.startsWith('rot_')) sel.rotation[k.slice(4)] = v * D2R;
      commit();
    }));
    props.querySelector('.st-ground').addEventListener('click', () => { const b = new THREE.Box3().setFromObject(sel); sel.position.y -= b.min.y; commit(); });
  }
  function refreshList() {
    const items = group.children.filter(c => c.isMesh);
    list.innerHTML = `<b>Piezas (${items.length})</b>`;
    items.forEach(m => list.append(h('button', { class: 'st-item' + (m === sel ? ' on' : ''), onclick: () => select(m) }, h('i', { style: { background: m.userData.color } }), m.userData.nombre)));
  }

  /* ---------- guardar / exportar ---------- */
  function saveAs(n) {
    n = n || name; const all = store.get('designs', {}); all[n] = serialize(); store.set('designs', all);
    app.notify.notify({ title: 'Diseño guardado', body: n, sys: false });
    return n;
  }
  let listOpen = false;
  function toggleList() {
    listOpen = !listOpen; const all = store.get('designs', {});
    let box = root.querySelector('.st-saved'); if (box) box.remove();
    if (!listOpen) return;
    box = h('div', { class: 'st-saved hud-block' }, h('b', {}, 'Diseños guardados'));
    const keys = Object.keys(all);
    if (!keys.length) box.append(h('p', {}, 'Todavía no guardaste ninguno.'));
    keys.forEach(k => box.append(h('div', { class: 'st-sv' },
      h('button', { class: 'st-item', onclick: () => { name = k; root.querySelector('.st-name').value = k; load(all[k]); commit(); toggleList(); } }, k),
      h('button', { class: 'chip', html: ICON.trash, 'aria-label': 'Borrar', onclick: () => { delete all[k]; store.set('designs', all); listOpen = false; toggleList(); } }))));
    root.append(box);
  }
  function download(blob, file) {
    const a = h('a', { href: URL.createObjectURL(blob), download: file }); document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function exportGroup() { // copia sin las aristas decorativas, en milímetros
    const g = new THREE.Group();
    group.children.filter(c => c.isMesh).forEach(m => { const c = new THREE.Mesh(m.geometry, new THREE.MeshStandardMaterial({ color: m.userData.color })); c.position.copy(m.position); c.rotation.copy(m.rotation); c.scale.copy(m.scale); c.name = m.userData.nombre; g.add(c); });
    g.updateMatrixWorld(true);
    return g;
  }
  async function exportAs(fmt = 'stl') {
    const n = (name || 'diseño').replace(/[^\w\-áéíóúñ ]/gi, '').trim() || 'diseño';
    if (!group.children.length) { app.ui.message('El diseño está vacío.'); return 'vacío'; }
    const g = exportGroup();
    if (fmt === 'obj') download(new Blob([new OBJExporter().parse(g)], { type: 'text/plain' }), n + '.obj');
    else if (fmt === 'glb') {
      const buf = await new GLTFExporter().parseAsync(g, { binary: true });
      download(new Blob([buf], { type: 'model/gltf-binary' }), n + '.glb');
    } else download(new Blob([new STLExporter().parse(g, { binary: true })], { type: 'model/stl' }), n + '.stl');
    app.notify.notify({ title: 'Archivo exportado', body: `${n}.${fmt} (en milímetros). Listo para descargar o abrir en tu programa de impresión cuando quieras.`, sys: false });
    return `${n}.${fmt}`;
  }

  /* ---------- selección con toque / mouse ---------- */
  const ray = new THREE.Raycaster(), v2 = new THREE.Vector2();
  function pick(x, y) {
    v2.set(x / W() * 2 - 1, -(y / H()) * 2 + 1); ray.setFromCamera(v2, camera);
    const hit = ray.intersectObjects(group.children.filter(c => c.isMesh), false)[0];
    return hit ? hit.object : null;
  }
  let down = null;
  renderer.domElement.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || tc.dragging) return;
    select(pick(e.clientX, e.clientY));
  });
  addEventListener('keydown', e => {
    if (!open || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { group.remove(sel); select(null); commit(); }
    if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { e.shiftKey ? redo() : undo(); }
    if (e.key === 'g') setTMode('translate'); if (e.key === 'r') setTMode('rotate'); if (e.key === 's' && !e.ctrlKey) setTMode('scale');
  });

  /* ---------- control con las manos ---------- */
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3();
  let handTwo = null;
  function handOverride(list) {
    const pinching = list.filter(s => s.pinch);
    list.forEach(st => {
      if (st.started) {
        const el = document.elementFromPoint(st.x, st.y);
        const b = el && el.closest('button, input, label');
        if (b && !b.closest('canvas')) st.st = { kind: 'press', el: b, sx: st.x, sy: st.y };
        else {
          const m = pick(st.x, st.y);
          if (m) { select(m); plane.constant = -m.position.y; st.st = { kind: 'move', m, off: null }; }
          else st.st = { kind: 'orbit' };
        }
      }
      if (st.ended && st.st) {
        if (st.st.kind === 'press' && Math.hypot(st.x - st.st.sx, st.y - st.st.sy) < 40) { if (/INPUT/.test(st.st.el.tagName)) st.st.el.focus(); else st.st.el.click(); }
        if (st.st.kind === 'move') commit();
        st.st = null;
      }
    });
    if (pinching.length >= 2) {
      const [a, b] = pinching, d = Math.hypot(a.x - b.x, a.y - b.y);
      if (handTwo) { const k = handTwo / d; camera.position.sub(orbit.target).multiplyScalar(clamp(k, .9, 1.1)).add(orbit.target); }
      handTwo = d; return true;
    }
    handTwo = null;
    pinching.forEach(st => {
      if (!st.st) return;
      const dx = st.x - st.px, dy = st.y - st.py;
      if (st.st.kind === 'orbit') {
        const off = camera.position.clone().sub(orbit.target), sph = new THREE.Spherical().setFromVector3(off);
        sph.theta -= dx * .008; sph.phi = clamp(sph.phi - dy * .008, .1, Math.PI / 2 - .02);
        camera.position.copy(orbit.target).add(new THREE.Vector3().setFromSpherical(sph)); camera.lookAt(orbit.target);
      } else if (st.st.kind === 'move') {
        v2.set(st.x / W() * 2 - 1, -(st.y / H()) * 2 + 1); ray.setFromCamera(v2, camera);
        if (ray.ray.intersectPlane(plane, hitP)) {
          if (!st.st.off) st.st.off = st.st.m.position.clone().sub(hitP);
          st.st.m.position.x = Math.round(hitP.x + st.st.off.x); st.st.m.position.z = Math.round(hitP.z + st.st.off.z); syncProps();
        }
      }
    });
    return true;
  }

  /* ---------- bucle ---------- */
  let open = false, raf = 0;
  function loop() { if (!open) return; orbit.update(); renderer.render(scene, camera); raf = requestAnimationFrame(loop); }
  function resize() { camera.aspect = W() / H(); camera.updateProjectionMatrix(); renderer.setSize(W(), H()); }
  addEventListener('resize', resize);

  function openS() {
    if (open) return; open = true; root.classList.add('show'); document.body.classList.add('studio-on');
    resize(); loop(); app.hands.setOverride(handOverride); bus.emit('view', 'studio'); app.holo.setDim(.35);
  }
  function close() {
    if (!open) return; open = false; cancelAnimationFrame(raf); root.classList.remove('show'); document.body.classList.remove('studio-on');
    app.hands.setOverride(null); select(null); bus.emit('view', null); app.holo.setDim(1);
  }

  // para el asistente
  async function apply({ accion, objetos, nombre, formato }) {
    if (accion === 'cerrar') { close(); return 'Taller cerrado.'; }
    openS();
    if (nombre) { name = nombre; root.querySelector('.st-name').value = nombre; store.set('design_name', nombre); }
    if (accion === 'limpiar') { load([]); commit(); return 'Diseño vacío.'; }
    if (accion === 'crear' || accion === 'agregar') {
      if (accion === 'crear') load([]);
      (objetos || []).slice(0, 80).forEach(addObj);
      commit(); fit();
      return { piezas: serialize().length };
    }
    if (accion === 'exportar') { const f = await exportAs(formato || 'stl'); return `Exportado ${f}. El archivo se descargó; no se envió a ninguna impresora.`; }
    return { abierto: true, piezas: serialize() };
  }
  function fit() {
    const b = new THREE.Box3().setFromObject(group); if (b.isEmpty()) return;
    const s = b.getSize(new THREE.Vector3()).length(), c = b.getCenter(new THREE.Vector3());
    orbit.target.copy(c); camera.position.copy(c).add(new THREE.Vector3(.75, .6, .95).normalize().multiplyScalar(Math.max(120, s * 1.6))); orbit.update();
  }

  load(store.get('design_current', [])); commit(); syncProps();
  return { open: openS, close, apply, exportAs, get isOpen() { return open; } };
}

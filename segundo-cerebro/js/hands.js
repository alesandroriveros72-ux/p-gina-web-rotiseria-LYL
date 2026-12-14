// Cámara + detector de manos (y de cara para el visor). Traduce los gestos en acciones:
// mover el holograma, tocar botones, arrastrar y cerrar paneles, menú radial.
import { $, clamp, TAU, bus, settings, vibrate, chime } from './core.js';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3';
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const CLICKABLE = 'button, a[href], input, select, textarea, label, [data-click], .chip, summary';

export function createHands(holo, desk, ui) {
  const camBtn = $('#camBtn'), camBox = $('#cam');
  const video = $('#camVideo'), bg = $('#bgcam');
  const camDraw = $('#camDraw'), camCtx = camDraw.getContext('2d');
  const fx = $('#handfx'), fxCtx = fx.getContext('2d');
  const camGest = $('#camGest'), visor = $('#visor');
  const cursors = [$('#hand0'), $('#hand1')];
  let landmarker = null, faceDet = null, vision = null, files = null;
  let stream = null, on = false, loading = false, lastVT = -1, two = null, frameN = 0;
  let override = null; // otro módulo (taller 3D) puede tomar los gestos
  const hs = new Map();
  let hoverEls = [null, null];

  const bgOn = () => on && document.body.classList.contains('desk') && settings.deskCam;

  async function loadVision() {
    if (vision) return;
    vision = await import(MP + '/vision_bundle.mjs');
    files = await vision.FilesetResolver.forVisionTasks(MP + '/wasm');
  }
  async function makeTask(Cls, opts) {
    try { return await Cls.createFromOptions(files, { ...opts, baseOptions: { ...opts.baseOptions, delegate: 'GPU' } }); }
    catch (_) { return await Cls.createFromOptions(files, { ...opts, baseOptions: { ...opts.baseOptions, delegate: 'CPU' } }); }
  }

  async function start() {
    if (loading || on) return on;
    if (!window.isSecureContext) { ui.message('La cámara solo funciona si la página se abre con <b>https</b>.'); return false; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { ui.message('Este navegador no permite usar la cámara.'); return false; }
    loading = true; camBtn.classList.add('busy');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } }, audio: false });
      video.srcObject = stream; bg.srcObject = stream;
      await video.play(); bg.play().catch(() => {});
      if (!landmarker) {
        ui.message('Cargando el detector de manos…', 0);
        await loadVision();
        landmarker = await makeTask(vision.HandLandmarker, {
          baseOptions: { modelAssetPath: HAND_MODEL }, runningMode: 'VIDEO', numHands: 2,
          minHandDetectionConfidence: .6, minHandPresenceConfidence: .5, minTrackingConfidence: .5
        });
      }
      on = true; camBtn.classList.add('on'); document.body.classList.add('cam-on');
      const vw = video.videoWidth || 4, vh = video.videoHeight || 3;
      camBox.style.height = Math.round(96 * vh / vw) + 'px';
      camDraw.width = 192; camDraw.height = Math.round(192 * vh / vw);
      ui.message('Cámara lista. Mostrá la mano: <b>pellizcá</b> para girar o tocar botones, <b>puño</b> para atraer (sobre un panel lo cierra), <b>V</b> para cambiar de forma.', 6000);
      resizeFx();
      requestAnimationFrame(loop);
      bus.emit('cam', true);
      if (settings.visor) loadFace();
      return true;
    } catch (err) {
      console.error(err); stop();
      const n = err && err.name;
      if (n === 'NotAllowedError' || n === 'SecurityError') ui.message(window.top !== window
        ? 'Acá adentro la cámara está bloqueada. Abrí la página desde tu propio sitio (https).'
        : 'No hay permiso para usar la cámara. Activalo en los ajustes del navegador para este sitio.', 9000);
      else if (n === 'NotFoundError' || n === 'OverconstrainedError') ui.message('No se encontró ninguna cámara.');
      else ui.message('No se pudo iniciar el detector de manos. Revisá la conexión y probá de nuevo.');
      return false;
    } finally { loading = false; camBtn.classList.remove('busy'); }
  }
  async function loadFace() {
    if (faceDet || !vision) return;
    try { faceDet = await makeTask(vision.FaceDetector, { baseOptions: { modelAssetPath: FACE_MODEL }, runningMode: 'VIDEO', minDetectionConfidence: .5 }); }
    catch (e) { console.warn('visor', e); }
  }
  function stop() {
    on = false; camBtn.classList.remove('on'); document.body.classList.remove('cam-on');
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null; video.srcObject = null; bg.srcObject = null; lastVT = -1;
    hs.forEach(st => release(st, true)); hs.clear(); two = null;
    holo.setFields([]); holo.setBusy(false);
    cursors.forEach(c => { c.className = 'hand'; });
    fxCtx.clearRect(0, 0, fx.width, fx.height); visor.classList.remove('show');
    setHover(0, null); setHover(1, null);
    bus.emit('cam', false);
  }
  camBtn.addEventListener('click', () => (on ? stop() : start()));
  document.addEventListener('visibilitychange', () => { if (document.hidden && on) stop(); });
  function resizeFx() { fx.width = innerWidth; fx.height = innerHeight; }
  addEventListener('resize', resizeFx);

  function loop() {
    if (!on) return;
    if (video.readyState >= 2 && video.currentTime !== lastVT) {
      lastVT = video.currentTime; frameN++;
      const ts = performance.now();
      let res = null;
      try { res = landmarker.detectForVideo(video, ts); } catch (e) { console.error(e); }
      if (res) handle(res);
      if (faceDet && settings.visor && bgOn() && frameN % 3 === 0) {
        try { drawVisor(faceDet.detectForVideo(video, ts + .1)); } catch (e) { /* sin visor */ }
      } else if (!bgOn()) visor.classList.remove('show');
    }
    requestAnimationFrame(loop);
  }

  /* ---------- coordenadas ---------- */
  // con la cámara de fondo: la misma proyección que el video (object-fit: cover, espejado)
  function coverMap(nx, ny) {
    const vw = video.videoWidth || 640, vh = video.videoHeight || 480, W = innerWidth, H = innerHeight;
    const s = Math.max(W / vw, H / vh), dw = vw * s, dh = vh * s;
    return [(W - dw) / 2 + (1 - nx) * dw, (H - dh) / 2 + ny * dh];
  }
  const gainMap = (nx, ny) => [clamp((.5 + (.5 - nx) * 1.35) * innerWidth, 0, innerWidth), clamp((.5 + (ny - .5) * 1.35) * innerHeight, 0, innerHeight)];
  const toScreen = p => (bgOn() ? coverMap(p.x, p.y) : gainMap(p.x, p.y));

  function analyze(lm, vw, vh) {
    const d = (i, j) => Math.hypot((lm[i].x - lm[j].x) * vw, (lm[i].y - lm[j].y) * vh);
    const size = d(0, 9) || 1;
    const ext = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([tip, pip]) => d(tip, 0) > d(pip, 0) * 1.12);
    const n = ext.filter(Boolean).length, pinchR = d(4, 8) / size;
    return {
      pinchR,
      fist: n === 0 && d(8, 9) / size < .9 && d(12, 9) / size < .9 && d(16, 9) / size < .9,
      open: n === 4 && pinchR > .5,
      peace: ext[0] && ext[1] && !ext[2] && !ext[3] && pinchR > .5,
      point: ext[0] && !ext[1] && !ext[2] && !ext[3] && pinchR > .45
    };
  }

  /* ---------- qué hay debajo de la mano ---------- */
  function elAt(x, y) {
    const e = document.elementFromPoint(x, y);
    return e && e.closest ? e : null;
  }
  function targetAt(x, y) {
    const e = elAt(x, y); if (!e) return { kind: 'holo' };
    const radial = e.closest('.radial');
    if (radial) { const b = e.closest('button'); return b ? { kind: 'press', el: b } : { kind: 'none' }; }
    const panel = e.closest('.panel');
    const click = e.closest(CLICKABLE);
    if (click && !click.classList.contains('panel-head')) return { kind: 'press', el: click, panel };
    if (e.closest('.panel-head')) return { kind: 'panel', panel };
    const sc = e.closest('[data-scroll], .scroll');
    if (sc) return { kind: 'scroll', el: sc, panel };
    if (panel) return { kind: 'panel', panel };
    if (e.closest('.hud-block')) return { kind: 'none' };
    return { kind: 'holo' };
  }
  function setHover(i, el) {
    if (hoverEls[i] === el) return;
    if (hoverEls[i] && !hoverEls.some((h, j) => j !== i && h === hoverEls[i])) hoverEls[i].classList.remove('hand-hover');
    hoverEls[i] = el; if (el) el.classList.add('hand-hover');
  }

  function release(st, silent) {
    if (st.grab) { holo.square.dragVisual(st.grab, false); st.grab = null; }
    if (st.target && st.target.kind === 'panel' && st.target.panel) {
      const p = st.target.panel; p.classList.remove('grabbed');
      if (!silent) {
        const r = p.getBoundingClientRect(), W = innerWidth, H = innerHeight;
        const visW = Math.max(0, Math.min(r.right, W) - Math.max(r.left, 0)), visH = Math.max(0, Math.min(r.bottom, H) - Math.max(r.top, 0));
        const vis = (visW * visH) / Math.max(1, r.width * r.height), speed = Math.hypot(st.vx2 || 0, st.vy2 || 0);
        if (vis < .45 || speed > 55) desk.close(p.dataset.id, true); else desk.save(p);
      }
    }
    if (st.target && st.target.el) st.target.el.classList.remove('hand-press');
    st.target = null;
  }

  function handle(res) {
    const vw = video.videoWidth || 640, vh = video.videoHeight || 480, now = performance.now();
    const lms = res.landmarks || [], hand = res.handedness || res.handednesses || [];
    const list = [], used = new Set();
    lms.forEach((lm, i) => {
      let key = (hand[i] && hand[i][0] && hand[i][0].categoryName) || 'm';
      if (used.has(key)) key += i; used.add(key);
      const a = analyze(lm, vw, vh);
      let st = hs.get(key);
      if (!st) { st = { key, pinch: false, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, fresh: true, peaceT: 0, peaceDone: false, grab: null, target: null, still: { x: 0, y: 0, t: now }, fistT: 0 }; hs.set(key, st); }
      st.seen = now; st.lm = lm;
      const was = st.pinch;
      st.pinch = !a.fist && (was ? a.pinchR < .55 : a.pinchR < .35);
      st.fist = a.fist; st.open = a.open && !st.pinch; st.peace = a.peace && !st.pinch; st.point = a.point && !st.pinch;
      const src = st.pinch ? { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 } : (st.fist || st.open) ? lm[9] : lm[8];
      const [sx, sy] = toScreen(src);
      if (st.fresh) { st.x = sx; st.y = sy; st.fresh = false; }
      st.px = st.x; st.py = st.y;
      st.x += (sx - st.x) * .55; st.y += (sy - st.y) * .55;
      if (was !== st.pinch) { st.px = st.x; st.py = st.y; }
      st.started = st.pinch && !was; st.ended = !st.pinch && was;
      st.vx2 = (st.vx2 || 0) * .6 + (st.x - st.px) * .4; st.vy2 = (st.vy2 || 0) * .6 + (st.y - st.py) * .4;
      list.push(st);
    });
    hs.forEach((st, k) => { if (now - st.seen > 250) { release(st, true); hs.delete(k); } });

    holo.setBusy(list.length > 0);
    let label = list.length ? 'mano' : '—';

    if (override && override(list, { now, toScreen })) {
      label = 'taller 3D';
      drawCursors(list); drawSkeleton(lms, list); camGest.textContent = label;
      return;
    }

    // soltar
    list.forEach(st => {
      if (!st.ended) return;
      const t = st.target;
      if (t && t.kind === 'press' && t.el) {
        if (Math.hypot(st.x - t.sx, st.y - t.sy) < 40) {
          vibrate(8); chime('tick');
          if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.el.tagName)) t.el.focus(); else t.el.click();
        }
      }
      if (t && t.kind === 'holo' && !two) holo.inertia(st.vx, st.vy);
      release(st);
    });

    const pinching = list.filter(s => s.pinch);
    // nuevos pellizcos: decidir qué agarra
    pinching.forEach(st => {
      if (!st.started) return;
      if (holo.square.editable()) { const hd = holo.square.nearestHandle(st.x, st.y, 48); if (hd) { st.grab = hd; holo.square.dragVisual(hd, true); st.target = { kind: 'square' }; return; } }
      const t = targetAt(st.x, st.y); t.sx = st.x; t.sy = st.y;
      st.target = t;
      if (t.kind === 'panel') { desk.front(t.panel); t.panel.classList.add('grabbed'); vibrate(6); }
      if (t.kind === 'press') { t.el.classList.add('hand-press'); if (t.panel) desk.front(t.panel); }
    });

    const holoPinch = pinching.filter(s => s.target && s.target.kind === 'holo');
    if (holoPinch.length >= 2) {
      const [a, b] = holoPinch;
      const d = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (two) {
        if (two.d > 20) holo.zoomBy(d / two.d);
        let da = ang - two.ang; if (da > Math.PI) da -= TAU; if (da < -Math.PI) da += TAU;
        holo.rotate((mx - two.mx) * .006, (my - two.my) * .006, -da);
      }
      two = { d, ang, mx, my };
      label = '🙌 zoom / rotar';
    } else two = null;

    pinching.forEach(st => {
      const dx = st.x - st.px, dy = st.y - st.py, t = st.target;
      if (!t) return;
      if (t.kind === 'square' && st.grab) { holo.square.moveHandle(st.grab, dx, dy); label = '🤏 cuadrado'; }
      else if (t.kind === 'panel') { desk.moveBy(t.panel, dx, dy); label = '🤏 mover panel'; }
      else if (t.kind === 'scroll') { t.el.scrollTop -= dy * 1.6; t.el.scrollLeft -= dx * 1.6; label = '🤏 desplazar'; }
      else if (t.kind === 'press') { label = '🤏 tocar'; if (Math.hypot(st.x - t.sx, st.y - t.sy) > 40) t.el.classList.remove('hand-press'); }
      else if (t.kind === 'holo' && !two) {
        const k = .0075; holo.rotate(dx * k, dy * k);
        st.vx = st.vx * .5 + dx * k * .25; st.vy = st.vy * .5 + dy * k * .25;
        label = '🤏 girar';
      }
    });

    // puño / mano abierta / V / menú
    const fields = [];
    list.forEach((st, i) => {
      if (st.pinch) { st.fistT = 0; return; }
      const e = elAt(st.x, st.y), overPanel = e && e.closest('.panel');
      if (st.fist) {
        if (overPanel) {
          if (!st.fistT) st.fistT = now;
          overPanel.classList.add('crushing'); overPanel.style.setProperty('--crush', clamp((now - st.fistT) / 650, 0, 1));
          if (now - st.fistT > 650) { st.fistT = 0; desk.close(overPanel.dataset.id, true); vibrate(20); }
          label = '✊ cerrar panel';
        } else { st.fistT = 0; fields.push({ x: st.x, y: st.y, r: 2.2, s: .022, sw: .8 }); if (!pinching.length) label = '✊ atraer'; }
      } else st.fistT = 0;
      document.querySelectorAll('.panel.crushing').forEach(p => { if (!list.some(s => s.fist && s.fistT && elAt(s.x, s.y)?.closest('.panel') === p)) { p.classList.remove('crushing'); p.style.removeProperty('--crush'); } });
      if (st.open) {
        if (!overPanel) fields.push({ x: st.x, y: st.y, r: 1.1, s: -.01, sw: 0 });
        if (Math.hypot(st.x - st.still.x, st.y - st.still.y) > 45) st.still = { x: st.x, y: st.y, t: now };
        else if (now - st.still.t > 1000 && !ui.radialOpen()) { ui.openRadial(st.x, st.y); st.still.t = now + 4000; vibrate(10); }
        if (!pinching.length && label === 'mano') label = '🖐️ quieta = menú';
      } else st.still = { x: st.x, y: st.y, t: now };
      if (st.peace && !overPanel) {
        if (!st.peaceT) st.peaceT = now;
        if (!st.peaceDone && now - st.peaceT > 600) { st.peaceDone = true; holo.nextMode(); }
        label = '✌️ cambiar forma';
      } else { st.peaceT = 0; st.peaceDone = false; }
      // resaltar lo que está debajo
      if (!st.pinch) { const t = targetAt(st.x, st.y); setHover(i, t.kind === 'press' ? t.el : t.kind === 'panel' ? t.panel.querySelector('.panel-head') : null); }
    });
    for (let i = list.length; i < 2; i++) setHover(i, null);
    holo.setFields(fields);
    drawCursors(list); drawSkeleton(lms, list);
    camGest.textContent = label;
    bus.emit('hands', list);
  }

  function drawCursors(list) {
    cursors.forEach((c, i) => {
      const st = list[i];
      if (!st) { c.className = 'hand'; return; }
      c.className = 'hand show' + (st.grab || (st.target && st.target.kind === 'panel') ? ' pinch grab' : st.pinch ? ' pinch' : st.fist ? ' fist' : st.open ? ' open' : '');
      c.style.transform = `translate(${st.x}px, ${st.y}px)`;
    });
  }
  function drawSkeleton(lms, list) {
    const big = bgOn();
    camBox.classList.toggle('show', on && !big);
    const ctx = big ? fxCtx : camCtx, cw = big ? fx.width : camDraw.width, ch = big ? fx.height : camDraw.height;
    fxCtx.clearRect(0, 0, fx.width, fx.height); camCtx.clearRect(0, 0, camDraw.width, camDraw.height);
    const map = big ? (p => coverMap(p.x, p.y)) : (p => [p.x * cw, p.y * ch]);
    lms.forEach((lm, i) => {
      const st = list[i];
      ctx.strokeStyle = ctx.fillStyle = st && st.pinch ? '#ffffff' : st && st.fist ? '#ff5fd2' : '#5ef2ff';
      ctx.lineWidth = big ? 1.5 : 2; ctx.globalAlpha = big ? .7 : 1;
      ctx.beginPath();
      BONES.forEach(([p, q]) => { const a = map(lm[p]), b = map(lm[q]); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); });
      ctx.stroke();
      lm.forEach(p => { const a = map(p); ctx.beginPath(); ctx.arc(a[0], a[1], big ? 3 : 2.2, 0, TAU); ctx.fill(); });
      ctx.globalAlpha = 1;
    });
  }

  // visor original: retícula con esquinas, anillo y datos alrededor de la cara
  function drawVisor(res) {
    const det = res && res.detections && res.detections[0];
    if (!det) { visor.classList.remove('show'); return; }
    const vw = video.videoWidth, vh = video.videoHeight, b = det.boundingBox;
    const [x1, y1] = coverMap(b.originX / vw, b.originY / vh), [x2, y2] = coverMap((b.originX + b.width) / vw, (b.originY + b.height) / vh);
    const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2 - Math.abs(y2 - y1) * .08, s = Math.abs(x2 - x1) * 1.35;
    visor.classList.add('show');
    visor.style.transform = `translate(${cx - s / 2}px, ${cy - s / 2}px)`;
    visor.style.width = visor.style.height = s + 'px';
  }

  function snapshot(maxW = 512, quality = .72) {
    if (!on || video.readyState < 2) return null;
    const vw = video.videoWidth, vh = video.videoHeight, w = Math.min(maxW, vw), hh = Math.round(vh * w / vw);
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    const x = c.getContext('2d'); x.translate(w, 0); x.scale(-1, 1); x.drawImage(video, 0, 0, w, hh);
    return c.toDataURL('image/jpeg', quality);
  }

  return {
    start, stop, snapshot,
    get on() { return on; },
    setOverride(fn) { override = fn; }
  };
}

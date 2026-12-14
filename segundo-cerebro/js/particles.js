// Motor del holograma: partículas en WebGL que se transforman entre formas.
// Red de nodos, cerebro, galaxias, cuadrado editable y planeta Tierra.
import { clamp, TAU, COARSE, bus, store, vibrate, flash } from './core.js';
import { LAND_B64 } from './land-data.js';

export const MODES = ['red', 'cerebro', 'galaxias', 'cuadrado', 'tierra'];
export const MODE_NAMES = { red: 'Red', cerebro: 'Cerebro', galaxias: 'Galaxias', cuadrado: 'Cuadrado', tierra: 'Tierra' };

/* ---------- utilidades matemáticas ---------- */
const fract = v => v - Math.floor(v);
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); }
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hsl(h, s, l) {
  h = fract(h);
  const k = n => (n + h * 12) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}
const qAxis = (ax, ay, az, ang) => { const s = Math.sin(ang / 2); return [ax * s, ay * s, az * s, Math.cos(ang / 2)]; };
const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
];
const qNorm = q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
function qSlerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map(v => -v); d = -d; }
  if (d > .9995) return qNorm(a.map((v, i) => v + (b[i] - v) * t));
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return a.map((v, i) => v * wa + b[i] * wb);
}
function qRotate(q, v) {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
function mat4FromQuat(q, out) {
  const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  out[0] = 1 - (yy + zz); out[1] = xy + wz; out[2] = xz - wy; out[3] = 0;
  out[4] = xy - wz; out[5] = 1 - (xx + zz); out[6] = yz + wx; out[7] = 0;
  out[8] = xz + wy; out[9] = yz - wx; out[10] = 1 - (xx + yy); out[11] = 0;
  out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
  return out;
}
function perspective(fovy, aspect, near, far, out) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect; out[5] = f; out[10] = (far + near) * nf; out[11] = -1; out[14] = 2 * far * near * nf;
  return out;
}

/* ---------- geografía ---------- */
export const EARTH_R = 1.65;
const D2R = Math.PI / 180;
export function llToVec(lat, lon, r = EARTH_R) {
  const p = lat * D2R, l = lon * D2R;
  return [r * Math.cos(p) * Math.sin(l), r * Math.sin(p), r * Math.cos(p) * Math.cos(l)];
}
export function sunLatLon(d = new Date()) {
  const start = Date.UTC(d.getUTCFullYear(), 0, 0), day = (d - start) / 864e5;
  const decl = -23.44 * Math.cos(TAU / 365 * (day + 10));
  const utcH = d.getUTCHours() + d.getUTCMinutes() / 60;
  let lon = (12 - utcH) * 15; if (lon > 180) lon -= 360; if (lon < -180) lon += 360;
  return [decl, lon];
}
function decodeLand() {
  const bin = atob(LAND_B64), n = bin.length >> 2, out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = bin.charCodeAt(i * 4) | bin.charCodeAt(i * 4 + 1) << 8, b = bin.charCodeAt(i * 4 + 2) | bin.charCodeAt(i * 4 + 3) << 8;
    out[i * 2] = (a << 16 >> 16) / 100; out[i * 2 + 1] = (b << 16 >> 16) / 100;
  }
  return out;
}

export function createHologram() {
  const canvas = document.getElementById('gl');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: 'high-performance' });
  if (!gl) { document.body.insertAdjacentHTML('beforeend', '<div class="nogl">Tu navegador no soporta WebGL</div>'); return null; }

  const N = COARSE ? 9000 : 14000;
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const FOV = 55 * D2R, TAN = Math.tan(FOV / 2);

  /* ---------- formas ---------- */
  const makeShape = () => ({ pos: new Float32Array(N * 3), col: new Float32Array(N * 3), size: new Float32Array(N), lines: null, lineAlpha: 0 });
  function pickWeighted(cum, r) { let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; } return lo; }
  function cumulative(ws) { const c = []; let s = 0; for (const w of ws) { s += w; c.push(s); } return c.map(v => v / s); }

  function genNetwork() {
    const R = mulberry32(11), S = makeShape();
    const nodes = [[0, 0, 0]], deg = [0], edges = [];
    const add = (p, parent) => { nodes.push(p); deg.push(0); const i = nodes.length - 1; edges.push([parent, i]); deg[parent]++; deg[i]++; return i; };
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * TAU + (R() - .5) * .45, e = (R() - .5) * 1.1, r = .85 + R() * .75;
      const p = [Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r * .8];
      const id = add(p, 0), kids = 2 + (R() * 3 | 0);
      for (let k = 0; k < kids; k++) {
        const l = Math.hypot(...p);
        const d = [p[0] / l + (R() - .5) * 1.3, p[1] / l + (R() - .5) * 1.3, p[2] / l + (R() - .5) * 1.3];
        const dl = Math.hypot(...d), len = .35 + R() * .55;
        const c = [p[0] + d[0] / dl * len, p[1] + d[1] / dl * len, p[2] + d[2] / dl * len];
        const cid = add(c, id);
        if (R() < .35) add([c[0] + (R() - .5) * .6, c[1] + (R() - .5) * .6, c[2] + (R() - .5) * .6], cid);
      }
    }
    const far = add([2.5, 1.35, -.3], 0);
    add([2.85, 1.05, -.1], far); add([2.3, 1.75, .1], far);
    for (let k = 0; k < 6; k++) { const a = 1 + (R() * (nodes.length - 1) | 0), b = 1 + (R() * (nodes.length - 1) | 0); if (a !== b) { edges.push([a, b]); deg[a]++; deg[b]++; } }
    const nodeCum = cumulative(deg.map(d => 1 + d * 1.5));
    const edgeCum = cumulative(edges.map(([a, b]) => Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1], nodes[a][2] - nodes[b][2])));
    const nodeHue = nodes.map(() => .5 + R() * .18);
    for (let i = 0; i < N; i++) {
      const o = i * 3; let p, c, sz;
      if (Math.random() < .38) {
        const ni = pickWeighted(nodeCum, Math.random()), n = nodes[ni], rad = .025 + .012 * deg[ni];
        p = [n[0] + gauss() * rad, n[1] + gauss() * rad, n[2] + gauss() * rad];
        const w = ni === 0 ? 1 : .8 + Math.random() * .2;
        c = ni === 0 ? [1, .95, .8] : hsl(nodeHue[ni], .6, .78).map(v => v * w);
        sz = .03 + Math.random() * .035 + (ni === 0 ? .03 : 0);
      } else {
        const [a, b] = edges[pickWeighted(edgeCum, Math.random())], t = Math.random(), A = nodes[a], B = nodes[b];
        p = [A[0] + (B[0] - A[0]) * t + gauss() * .008, A[1] + (B[1] - A[1]) * t + gauss() * .008, A[2] + (B[2] - A[2]) * t + gauss() * .008];
        c = hsl(.55 + Math.random() * .05, .7, .6).map(v => v * .55);
        sz = .018 + Math.random() * .012;
      }
      S.pos.set(p, o); S.col.set(c, o); S.size[i] = sz;
    }
    const L = new Float32Array(edges.length * 6);
    edges.forEach(([a, b], k) => { L.set(nodes[a], k * 6); L.set(nodes[b], k * 6 + 3); });
    S.lines = L; S.lineAlpha = .32; S.lineColor = [.7, .9, 1];
    return S;
  }

  function genBrain() {
    const S = makeShape(), SC = 1.45, OY = .4;
    for (let i = 0; i < N; i++) {
      const o = i * 3, u = Math.random();
      let x, y, z, hh, sz = .028 + Math.random() * .026, k = 1;
      if (u < .72) {
        let dx = gauss(), dy = gauss(), dz = gauss(); const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
        const r = .8 + .2 * Math.sqrt(Math.random());
        const fold = 1 + .075 * Math.sin(dx * 10 + dy * 14) * Math.sin(dz * 12 - dy * 8) + .045 * Math.sin(dz * 25 + dx * 19 + dy * 7);
        x = dx * 1.18 * r * fold; y = dy * .82 * r * fold; z = dz * .95 * r * fold;
        z += Math.sign(z) * .07;
        if (y < -.3) y = -.3 + (y + .3) * .45;
        if (x > .3 && y < -.1) y += (x - .3) * .25 * (-.1 - y);
        hh = .62 + Math.atan2(y, x) / TAU + z * .12; k = .7 + .3 * r;
      } else if (u < .8) {
        let dx = gauss(), dy = gauss(), dz = gauss(); const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
        const r = .75 + .25 * Math.random();
        x = -.72 + dx * .36 * r; y = -.42 + dy * .22 * r + .025 * Math.sin(dx * 40); z = dz * .55 * r;
        hh = .78 + x * .15; k = .85;
      } else if (u < .93) {
        const t = Math.random(), a = Math.random() * TAU;
        let cx = -.25 - .2 * Math.sin(t * 2.2), cy = -.25 - 1.3 * t;
        const rad = .13 * (1 - .5 * t);
        if (t > .88) { const q = (t - .88) / .12 * TAU * .9; cx += Math.sin(q) * .12; cy += (1 - Math.cos(q)) * .06; }
        x = cx + Math.cos(a) * rad * .8; y = cy + gauss() * .01; z = Math.sin(a) * rad;
        hh = .45 + t * .55; k = .9;
      } else {
        let dx = gauss(), dy = gauss(), dz = gauss(); const dl = Math.hypot(dx, dy, dz) || 1;
        const r = Math.cbrt(Math.random()) * .72;
        x = dx / dl * 1.1 * r; y = dy / dl * .7 * r; z = dz / dl * .85 * r;
        hh = Math.random(); k = .35; sz = .015;
      }
      S.pos[o] = x * SC; S.pos[o + 1] = (y + OY) * SC; S.pos[o + 2] = z * SC;
      const c = hsl(hh, .95, .6);
      S.col[o] = c[0] * k * 1.15; S.col[o + 1] = c[1] * k * 1.15; S.col[o + 2] = c[2] * k * 1.15;
      S.size[i] = sz;
    }
    return S;
  }

  function genGalaxies() {
    const R = mulberry32(5), S = makeShape(), centers = [];
    let tries = 0;
    while (centers.length < 9 && tries++ < 800) {
      const p = [(R() * 2 - 1) * 1.5, (R() * 2 - 1) * 1.25, (R() * 2 - 1) * .8];
      if (centers.every(c => Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) > .95)) centers.push(p);
    }
    const cl = centers.map((c, j) => ({
      c, hue: j / centers.length + R() * .05, size: .5 + R() * .35, arms: 2 + (R() * 2 | 0),
      twist: 2.5 + R() * 3, q: qMul(qAxis(1, 0, 0, 1.0 + (R() - .5) * .8), qAxis(0, 0, 1, (R() - .5) * 1.4))
    }));
    const links = [];
    centers.forEach((c, a) => {
      centers.map((d, b) => [b, Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2])]).filter(([b]) => b !== a)
        .sort((m, n) => m[1] - n[1]).slice(0, 2)
        .forEach(([b]) => { if (!links.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) links.push([a, b]); });
    });
    const cum = cumulative(cl.map(g => g.size * g.size));
    for (let i = 0; i < N; i++) {
      const o = i * 3, u = Math.random(); let p, c, sz;
      if (u < .87) {
        const g = cl[pickWeighted(cum, Math.random())];
        const rr = Math.pow(Math.random(), 1.5), r = rr * g.size, arm = (Math.random() * g.arms) | 0;
        const ang = arm / g.arms * TAU + rr * g.twist + gauss() * .45 * (.3 + rr);
        const w = qRotate(g.q, [Math.cos(ang) * r + gauss() * .035, gauss() * .04 * (1.2 - rr), Math.sin(ang) * r + gauss() * .035]);
        p = [w[0] + g.c[0], w[1] + g.c[1], w[2] + g.c[2]];
        if (rr < .07) { c = hsl(g.hue, .5, .85).map(v => v * .8); sz = .03 + Math.random() * .03; }
        else {
          const hh = g.hue + (Math.random() - .5) * .1 + (Math.random() < .12 ? .33 : 0);
          c = hsl(hh, .95, .5 + .2 * (1 - rr)).map(v => v * (1.05 - rr * .5));
          sz = .02 + Math.random() * .025;
        }
      } else if (u < .95) {
        const [a, b] = links[(Math.random() * links.length) | 0], t = Math.random(), A = centers[a], B = centers[b];
        p = [A[0] + (B[0] - A[0]) * t + gauss() * .015, A[1] + (B[1] - A[1]) * t + gauss() * .015, A[2] + (B[2] - A[2]) * t + gauss() * .015];
        c = [.45, .55, .85]; sz = .016;
      } else {
        let dx = gauss(), dy = gauss(), dz = gauss(); const dl = Math.hypot(dx, dy, dz) || 1, r = 1.5 + Math.random() * 1.6;
        p = [dx / dl * r, dy / dl * r, dz / dl * r]; c = [.35, .4, .6]; sz = .014 + Math.random() * .014;
      }
      S.pos.set(p, o); S.col.set(c, o); S.size[i] = sz;
    }
    const L = new Float32Array(links.length * 6);
    links.forEach(([a, b], k) => { L.set(centers[a], k * 6); L.set(centers[b], k * 6 + 3); });
    S.lines = L; S.lineAlpha = .22; S.lineColor = [.85, .85, 1];
    return S;
  }

  // Cuadrado: parámetros fijos por partícula; el destino se recalcula cada frame según el cuadrado en pantalla
  const sqKind = new Uint8Array(N), sqA = new Float32Array(N), sqB = new Float32Array(N), sqJ = new Float32Array(N * 3);
  const squareShape = makeShape();
  for (let i = 0; i < N; i++) {
    const u = Math.random(), o = i * 3;
    if (u < .78) { sqKind[i] = Math.random() * 4 | 0; sqA[i] = Math.random(); }
    else if (u < .88) sqKind[i] = 4 + (Math.random() * 4 | 0);
    else { sqKind[i] = 8; sqA[i] = Math.random(); sqB[i] = Math.random(); }
    const jit = sqKind[i] < 4 ? .018 : sqKind[i] < 8 ? .06 : .03;
    sqJ[o] = gauss() * jit; sqJ[o + 1] = gauss() * jit; sqJ[o + 2] = gauss() * jit * 2;
    let c, sz;
    if (sqKind[i] < 4) { c = hsl(.5 + (sqKind[i] + sqA[i]) / 4 * .42, .95, .6); sz = .02 + Math.random() * .02; }
    else if (sqKind[i] < 8) { c = [.9, 1, 1]; sz = .03 + Math.random() * .04; }
    else { c = hsl(.55 + Math.random() * .3, .8, .55).map(v => v * .28); sz = .014; }
    squareShape.col.set(c, o); squareShape.size[i] = sz;
  }

  // Tierra: continentes reales (puntos), océano, atmósfera; color según día/noche
  const earthKind = new Uint8Array(N), earthN = new Float32Array(N * 3), earthLight = new Uint8Array(N);
  function genEarth() {
    const S = makeShape(), land = decodeLand(), nl = land.length / 2;
    const nLand = Math.min(nl, Math.round(N * .66)), nOcean = Math.round(N * .26);
    const idx = Array.from({ length: nl }, (_, i) => i);
    for (let i = nl - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [idx[i], idx[j]] = [idx[j], idx[i]]; }
    for (let i = 0; i < N; i++) {
      const o = i * 3; let p, kind;
      if (i < nLand) {
        const k = idx[i % nl];
        p = llToVec(land[k * 2] + gauss() * .12, land[k * 2 + 1] + gauss() * .12, EARTH_R * (1.004 + Math.random() * .006));
        kind = 0; earthLight[i] = Math.random() < .16 ? 1 : 0;
        S.size[i] = .018 + Math.random() * .016;
      } else if (i < nLand + nOcean) {
        const t = (i - nLand + .5) / nOcean, y = 1 - 2 * t, r = Math.sqrt(1 - y * y), th = (i - nLand) * 2.399963;
        p = [Math.cos(th) * r * EARTH_R * .99, y * EARTH_R * .99, Math.sin(th) * r * EARTH_R * .99];
        kind = 1; S.size[i] = .014 + Math.random() * .01;
      } else {
        let dx = gauss(), dy = gauss(), dz = gauss(); const dl = Math.hypot(dx, dy, dz) || 1, r = EARTH_R * (1.03 + Math.random() * .07);
        p = [dx / dl * r, dy / dl * r, dz / dl * r]; kind = 2; S.size[i] = .012 + Math.random() * .012;
      }
      S.pos.set(p, o); earthKind[i] = kind;
      const l = Math.hypot(...p); earthN[o] = p[0] / l; earthN[o + 1] = p[1] / l; earthN[o + 2] = p[2] / l;
    }
    S.lineAlpha = 0;
    return S;
  }
  function lightEarth(S) {
    const s = llToVec(...sunLatLon(), 1);
    for (let i = 0; i < N; i++) {
      const o = i * 3, d = earthN[o] * s[0] + earthN[o + 1] * s[1] + earthN[o + 2] * s[2];
      const day = clamp((d + .12) / .3, 0, 1); let c;
      if (earthKind[i] === 0) {
        const dayC = [.25 + .2 * Math.random(), .95, .75], nightC = earthLight[i] ? [1, .72, .32] : [.2, .42, .9];
        const nk = earthLight[i] ? .85 : .55;
        c = dayC.map((v, j) => v * day + nightC[j] * nk * (1 - day));
      } else if (earthKind[i] === 1) {
        c = [.06 + .08 * day, .25 + .3 * day, .6 + .35 * day].map(v => v * .6);
      } else {
        c = [.25, .55, 1].map(v => v * (.18 + .3 * day));
      }
      S.col.set(c, o);
    }
  }

  const shapes = { red: genNetwork(), cerebro: genBrain(), galaxias: genGalaxies(), cuadrado: squareShape };
  let earthShape = null;
  const getShape = m => {
    if (m === 'tierra') { if (!earthShape) earthShape = genEarth(); lightEarth(earthShape); return earthShape; }
    return shapes[m];
  };

  /* ---------- estado ---------- */
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), tgt = new Float32Array(N * 3);
  const col = new Float32Array(N * 3), tcol = new Float32Array(N * 3);
  const size = new Float32Array(N), tsize = new Float32Array(N);
  const rnd = new Float32Array(N), kSp = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    rnd[i] = Math.random(); kSp[i] = .012 + Math.random() * .035;
    const o = i * 3, r = 4 + Math.random() * 5;
    let dx = gauss(), dy = gauss(), dz = gauss(); const dl = Math.hypot(dx, dy, dz) || 1;
    pos[o] = dx / dl * r; pos[o + 1] = dy / dl * r; pos[o + 2] = dz / dl * r; size[i] = .02;
  }

  /* ---------- WebGL ---------- */
  function compile(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  const pointProg = program(`
    attribute vec3 aPos; attribute vec3 aColor; attribute float aSize; attribute float aRand;
    uniform mat4 uProj; uniform mat4 uModel; uniform float uDist; uniform float uScale; uniform float uTime; uniform float uPulse;
    varying vec3 vColor; varying float vTw;
    void main(){
      vec4 w = uModel * vec4(aPos, 1.0); w.z -= uDist;
      gl_Position = uProj * w;
      float tw = 0.7 + 0.3 * sin(uTime * (1.2 + aRand * 2.5) + aRand * 60.0);
      gl_PointSize = clamp(aSize * uScale * (0.85 + 0.15 * tw) * (1.0 + uPulse * (0.6 + aRand)) / -w.z, 1.0, 80.0);
      vColor = aColor; vTw = tw;
    }`, `
    precision mediump float;
    uniform float uDim;
    varying vec3 vColor; varying float vTw;
    void main(){
      float d = length(gl_PointCoord - 0.5) * 2.0;
      if (d > 1.0) discard;
      float a = pow(1.0 - d, 2.0);
      float core = pow(max(1.0 - d * 2.4, 0.0), 2.0);
      gl_FragColor = vec4((vColor * a + vec3(core) * 0.45) * vTw * uDim, 1.0);
    }`);
  const lineProg = program(`
    attribute vec3 aPos; uniform mat4 uProj; uniform mat4 uModel; uniform float uDist;
    void main(){ vec4 w = uModel * vec4(aPos, 1.0); w.z -= uDist; gl_Position = uProj * w; }`, `
    precision mediump float; uniform vec3 uColor; uniform float uAlpha;
    void main(){ gl_FragColor = vec4(uColor * uAlpha, 1.0); }`);
  const loc = (p, n) => gl.getAttribLocation(p, n), uni = (p, n) => gl.getUniformLocation(p, n);
  const P = {
    aPos: loc(pointProg, 'aPos'), aColor: loc(pointProg, 'aColor'), aSize: loc(pointProg, 'aSize'), aRand: loc(pointProg, 'aRand'),
    uProj: uni(pointProg, 'uProj'), uModel: uni(pointProg, 'uModel'), uDist: uni(pointProg, 'uDist'), uScale: uni(pointProg, 'uScale'),
    uTime: uni(pointProg, 'uTime'), uPulse: uni(pointProg, 'uPulse'), uDim: uni(pointProg, 'uDim')
  };
  const Lp = { aPos: loc(lineProg, 'aPos'), uProj: uni(lineProg, 'uProj'), uModel: uni(lineProg, 'uModel'), uDist: uni(lineProg, 'uDist'), uColor: uni(lineProg, 'uColor'), uAlpha: uni(lineProg, 'uAlpha') };
  function buf(data, usage) { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage); return b; }
  const bPos = buf(pos, gl.DYNAMIC_DRAW), bCol = buf(col, gl.DYNAMIC_DRAW), bSize = buf(size, gl.DYNAMIC_DRAW), bRand = buf(rnd, gl.STATIC_DRAW);
  const bLines = gl.createBuffer(); let lineVerts = 0;
  const bOver = gl.createBuffer(); let overVerts = 0, overColor = [1, .8, .3], overAlpha = .9;

  const NS = 900, sPos = new Float32Array(NS * 3), sCol = new Float32Array(NS * 3), sSize = new Float32Array(NS), sRnd = new Float32Array(NS);
  for (let i = 0; i < NS; i++) {
    sPos[i * 3] = (Math.random() - .5) * 70; sPos[i * 3 + 1] = (Math.random() - .5) * 90; sPos[i * 3 + 2] = -15 - Math.random() * 45;
    const b = .25 + Math.random() * .45, c = hsl(.55 + Math.random() * .2, .5, .7);
    sCol.set([c[0] * b, c[1] * b, c[2] * b], i * 3); sSize[i] = .06 + Math.random() * .1; sRnd[i] = Math.random();
  }
  const bsPos = buf(sPos, gl.STATIC_DRAW), bsCol = buf(sCol, gl.STATIC_DRAW), bsSize = buf(sSize, gl.STATIC_DRAW), bsRnd = buf(sRnd, gl.STATIC_DRAW);
  function attr(l, b, n) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); }
  gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);

  /* ---------- cámara ---------- */
  let W = 1, H = 1, aspect = 1, baseDist = 8, zoom = 1, zoomT = 1, camDist = 12;
  let quat = qNorm(qMul(qAxis(1, 0, 0, .25), qAxis(0, 1, 0, -.4))), quatT = null;
  const angVel = { x: 0, y: 0 }, handRot = { x: 0, y: 0, z: 0 };
  let starYaw = 0, starPitch = 0, pulse = 0, level = 0, dim = 1, dimT = 1, spin = 1;
  const proj = new Float32Array(16), model = new Float32Array(16), starModel = new Float32Array(16);

  function resize() {
    W = window.innerWidth; H = window.innerHeight; aspect = W / H;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    gl.viewport(0, 0, canvas.width, canvas.height);
    perspective(FOV, aspect, .1, 200, proj);
    baseDist = Math.max(5.2, 2.15 / (TAN * Math.min(aspect, 1)));
    renderSquare();
  }
  function rotateWorld(ax, ay, az, ang) { if (ang) { quat = qNorm(qMul(qAxis(ax, ay, az, ang), quat)); } }
  function screenToLocal(px, py) {
    const nx = px / W * 2 - 1, ny = 1 - py / H * 2;
    return qRotate([-quat[0], -quat[1], -quat[2], quat[3]], [nx * camDist * TAN * aspect, ny * camDist * TAN, 0]);
  }
  // punto local -> pantalla; visible = de frente a la cámara (para esferas)
  function project(v) {
    const w = qRotate(quat, v), z = w[2] - camDist;
    const x = (proj[0] * w[0]) / -z, y = (proj[5] * w[1]) / -z;
    const toCam = [-w[0], -w[1], camDist - w[2]];
    const facing = (w[0] * toCam[0] + w[1] * toCam[1] + w[2] * toCam[2]) > 0;
    return { x: (x + 1) / 2 * W, y: (1 - y) / 2 * H, facing, depth: -z };
  }

  /* ---------- modos ---------- */
  let mode = 'red', lineStart = 0, cur = shapes.red;
  function setMode(m, announce = true) {
    if (!MODES.includes(m)) return false;
    mode = m; cur = getShape(m);
    if (m !== 'cuadrado') tgt.set(cur.pos);
    tcol.set(cur.col); tsize.set(cur.size);
    for (let i = 0; i < N * 3; i++) vel[i] += (Math.random() - .5) * .06;
    lineVerts = 0;
    if (cur.lines) { gl.bindBuffer(gl.ARRAY_BUFFER, bLines); gl.bufferData(gl.ARRAY_BUFFER, cur.lines, gl.STATIC_DRAW); lineVerts = cur.lines.length / 3; }
    if (m !== 'tierra') { overVerts = 0; quatT = null; }
    lineStart = performance.now();
    if (announce) { flash(MODE_NAMES[m]); vibrate(8); }
    store.set('mode', m);
    bus.emit('holo:mode', m);
    return true;
  }
  const nextMode = () => setMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length]);
  // la Tierra se reilumina cada minuto (día/noche)
  setInterval(() => { if (mode === 'tierra' && earthShape) { lightEarth(earthShape); tcol.set(earthShape.col); } }, 60000);

  /* ---------- gestos táctiles ---------- */
  const pointers = new Map();
  let fields = [], busy = false;
  let pinch = null, longTimer = 0, attract = null, lastTap = null, gestureMulti = false;
  canvas.addEventListener('pointerdown', e => {
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: false });
    angVel.x = angVel.y = 0; quatT = null;
    if (pointers.size === 1) {
      gestureMulti = false; clearTimeout(longTimer);
      longTimer = setTimeout(() => {
        const p = pointers.get(e.pointerId);
        if (p && !p.moved && pointers.size === 1) { attract = { x: p.x, y: p.y }; vibrate(15); }
      }, 380);
    } else if (pointers.size === 2) {
      gestureMulti = true; clearTimeout(longTimer); attract = null;
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(b.x - a.x, b.y - a.y), ang: Math.atan2(b.y - a.y, b.x - a.x) };
    }
  });
  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (Math.hypot(p.x - p.sx, p.y - p.sy) > 9) { p.moved = true; if (!attract) clearTimeout(longTimer); }
    if (pointers.size === 1) {
      if (attract) { attract.x = p.x; attract.y = p.y; return; }
      if (!p.moved) return;
      const k = .0065;
      rotateWorld(0, 1, 0, dx * k); rotateWorld(1, 0, 0, dy * k);
      angVel.x = angVel.x * .5 + dx * k * .5; angVel.y = angVel.y * .5 + dy * k * .5;
    } else if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      if (pinch.d > 0) zoomT = clamp(zoomT * d / pinch.d, .45, 4);
      let da = ang - pinch.ang; if (da > Math.PI) da -= TAU; if (da < -Math.PI) da += TAU;
      rotateWorld(0, 0, 1, -da);
      pinch.d = d; pinch.ang = ang;
    }
  });
  function endPointer(e) {
    const p = pointers.get(e.pointerId); if (!p) return;
    pointers.delete(e.pointerId); clearTimeout(longTimer);
    if (!p.moved && !gestureMulti && !attract && performance.now() - p.t < 300 && e.type === 'pointerup') {
      const now = performance.now();
      if (lastTap && now - lastTap.t < 330 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 45) { lastTap = null; nextMode(); }
      else { lastTap = { t: now, x: p.x, y: p.y }; shockwave(p.x, p.y); bus.emit('holo:tap', { x: p.x, y: p.y }); }
    }
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) attract = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomT = clamp(zoomT * Math.exp(-e.deltaY * .0012), .45, 4); }, { passive: false });

  function shockwave(px, py, strength = .22) {
    const c = screenToLocal(px, py), R = 1.4;
    for (let i = 0; i < N; i++) {
      const o = i * 3, dx = pos[o] - c[0], dy = pos[o + 1] - c[1], dz = pos[o + 2] - c[2], d = Math.hypot(dx, dy, dz);
      if (d < R && d > 1e-4) { const f = (1 - d / R) * strength / d; vel[o] += dx * f; vel[o + 1] += dy * f; vel[o + 2] += dz * f; }
    }
    vibrate(6);
  }
  function burst(strength = .08) { // empuje desde el centro (al despertar, al hablar fuerte)
    for (let i = 0; i < N; i++) { const o = i * 3; vel[o] += pos[o] * strength * (Math.random() + .3); vel[o + 1] += pos[o + 1] * strength * (Math.random() + .3); vel[o + 2] += pos[o + 2] * strength * (Math.random() + .3); }
  }

  /* ---------- cuadrado editable ---------- */
  const svg = document.getElementById('sq'), NS_SVG = 'http://www.w3.org/2000/svg';
  const sqFill = document.getElementById('sqFill'), gSides = document.getElementById('sqSides');
  const gLabels = document.getElementById('sqLabels'), gHandles = document.getElementById('sqHandles');
  const DEFAULT_SQ = [[-.27, -.27], [.27, -.27], [.27, .27], [-.27, .27]];
  let sq = JSON.parse(JSON.stringify(DEFAULT_SQ));
  try { const s = JSON.parse(localStorage.getItem('sc_square')); if (Array.isArray(s) && s.length === 4) sq = s; } catch (_) {}
  const el = (tag, attrs = {}, parent) => { const n = document.createElementNS(NS_SVG, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); parent && parent.appendChild(n); return n; };
  const sides = [0, 1, 2, 3].map(() => el('line', { class: 'sq-side' }, gSides));
  const labels = [0, 1, 2, 3].map(() => el('text', { class: 'sq-label' }, gLabels));
  const handles = [];
  function mkHandle(type, idx) {
    const g = el('g', { class: 'handle' }, gHandles);
    el('circle', { class: 'hit', r: 26 }, g);
    if (type === 'corner') el('circle', { class: 'knob', r: 9 }, g);
    else if (type === 'side') el('rect', { class: 'bar', x: -13, y: -3.5, width: 26, height: 7, rx: 3.5 }, g);
    else { el('circle', { class: 'knob', r: 7 }, g); el('path', { class: 'move', d: 'M-16 0H-11M11 0H16M0 -16V-11M0 11V16' }, g); }
    const hd = { type, idx, g }; handles.push(hd);
    g.addEventListener('pointerdown', ev => startDrag(ev, hd));
  }
  [0, 1, 2, 3].forEach(i => mkHandle('corner', i));
  [0, 1, 2, 3].forEach(i => mkHandle('side', i));
  mkHandle('move', 0);
  const M = () => Math.min(W, H);
  const toPx = c => [W / 2 + c[0] * M(), H / 2 + c[1] * M()];
  function renderSquare() {
    const p = sq.map(toPx);
    sqFill.setAttribute('points', p.map(v => v.join(',')).join(' '));
    const cx = p.reduce((s, v) => s + v[0], 0) / 4, cy = p.reduce((s, v) => s + v[1], 0) / 4;
    for (let i = 0; i < 4; i++) {
      const a = p[i], b = p[(i + 1) % 4], s = sides[i];
      s.setAttribute('x1', a[0]); s.setAttribute('y1', a[1]); s.setAttribute('x2', b[0]); s.setAttribute('y2', b[1]);
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let nx = mx - cx, ny = my - cy; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
      labels[i].setAttribute('x', mx + nx * 24); labels[i].setAttribute('y', my + ny * 24);
      labels[i].textContent = Math.round(len) + ' px';
    }
    handles.forEach(hd => {
      let x, y, rot = 0;
      if (hd.type === 'corner') [x, y] = p[hd.idx];
      else if (hd.type === 'side') { const a = p[hd.idx], b = p[(hd.idx + 1) % 4]; x = (a[0] + b[0]) / 2; y = (a[1] + b[1]) / 2; rot = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; }
      else { x = cx; y = cy; }
      hd.x = x; hd.y = y;
      hd.g.setAttribute('transform', `translate(${x},${y}) rotate(${rot})`);
    });
  }
  let drag = null;
  function startDrag(ev, hd) {
    ev.preventDefault(); ev.stopPropagation();
    try { hd.g.setPointerCapture(ev.pointerId); } catch {}
    drag = { hd, id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    dragVisual(hd, true);
  }
  function dragVisual(hd, on) {
    hd.g.classList.toggle('dragging', on); svg.classList.toggle('editing', on);
    const act = !on ? [] : hd.type === 'corner' ? [hd.idx, (hd.idx + 3) % 4] : hd.type === 'side' ? [hd.idx] : [0, 1, 2, 3];
    sides.forEach((s, i) => s.classList.toggle('active', act.includes(i)));
    if (on) vibrate(5); else saveSquare();
  }
  const saveSquare = () => { try { localStorage.setItem('sc_square', JSON.stringify(sq)); } catch (_) {} };
  const squareEditable = () => mode !== 'tierra' && !svg.classList.contains('locked') && !svg.classList.contains('hidden');
  function nearestHandle(x, y, maxDist) {
    let best = null, bd = maxDist;
    handles.forEach(hd => { const d = Math.hypot(hd.x - x, hd.y - y); if (d < bd) { bd = d; best = hd; } });
    return best;
  }
  svg.addEventListener('pointermove', ev => {
    if (!drag || ev.pointerId !== drag.id) return;
    moveHandle(drag.hd, ev.clientX - drag.x, ev.clientY - drag.y);
    drag.x = ev.clientX; drag.y = ev.clientY;
  });
  function moveHandle(hd, dxPx, dyPx) {
    const m = M(), idx = hd.type === 'corner' ? [hd.idx] : hd.type === 'side' ? [hd.idx, (hd.idx + 1) % 4] : [0, 1, 2, 3];
    const lx = (W / 2 - 12) / m, ly = (H / 2 - 12) / m;
    let ddx = dxPx / m, ddy = dyPx / m;
    idx.forEach(i => { ddx = clamp(sq[i][0] + ddx, -lx, lx) - sq[i][0]; ddy = clamp(sq[i][1] + ddy, -ly, ly) - sq[i][1]; });
    idx.forEach(i => { sq[i][0] += ddx; sq[i][1] += ddy; });
    renderSquare();
  }
  function endDrag(ev) { if (!drag || ev.pointerId !== drag.id) return; dragVisual(drag.hd, false); drag = null; }
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);
  const SQ_STATES = ['Editar', 'Fijo', 'Oculto'];
  let sqState = 0;
  function setSquareState(i) {
    sqState = ((i % 3) + 3) % 3;
    svg.classList.toggle('locked', sqState > 0); svg.classList.toggle('hidden', sqState === 2);
    bus.emit('holo:square', SQ_STATES[sqState]);
  }
  function resetSquare() {
    const from = JSON.parse(JSON.stringify(sq)), t0 = performance.now();
    (function anim(now) {
      const t = clamp((now - t0) / 350, 0, 1), e = 1 - Math.pow(1 - t, 3);
      sq = from.map((c, i) => [c[0] + (DEFAULT_SQ[i][0] - c[0]) * e, c[1] + (DEFAULT_SQ[i][1] - c[1]) * e]);
      renderSquare();
      if (t < 1) requestAnimationFrame(anim); else saveSquare();
    })(t0);
  }
  // tamaño en fracción del lado menor de la pantalla (0.1 .. 0.9), centrado
  function setSquareSize(f) {
    const s = clamp(f, .08, .95) / 2;
    sq = [[-s, -s], [s, -s], [s, s], [-s, s]]; renderSquare(); saveSquare();
  }
  function updateSquareTargets() {
    const c = sq.map(v => { const [px, py] = toPx(v); return screenToLocal(px, py); });
    for (let i = 0; i < N; i++) {
      const o = i * 3, k = sqKind[i]; let x, y, z;
      if (k < 4) { const a = c[k], b = c[(k + 1) % 4], t = sqA[i]; x = a[0] + (b[0] - a[0]) * t; y = a[1] + (b[1] - a[1]) * t; z = a[2] + (b[2] - a[2]) * t; }
      else if (k < 8) [x, y, z] = c[k - 4];
      else {
        const u = sqA[i], v = sqB[i], r = [0, 0, 0];
        for (let d = 0; d < 3; d++) { const top = c[0][d] + (c[1][d] - c[0][d]) * u, bot = c[3][d] + (c[2][d] - c[3][d]) * u; r[d] = top + (bot - top) * v; }
        [x, y, z] = r;
      }
      tgt[o] = x + sqJ[o]; tgt[o + 1] = y + sqJ[o + 1]; tgt[o + 2] = z + sqJ[o + 2];
    }
  }
  bus.on('holo:mode', m => svg.classList.toggle('off', m === 'tierra'));

  /* ---------- Tierra: enfocar, arcos, marcadores ---------- */
  function focusLatLon(lat, lon, z = 2.2) {
    quatT = qNorm(qMul(qAxis(1, 0, 0, lat * D2R), qAxis(0, 1, 0, -lon * D2R)));
    zoomT = z; angVel.x = angVel.y = 0;
  }
  function setOverlay(segments, color = [1, .8, .3], alpha = .9) {
    overColor = color; overAlpha = alpha;
    if (!segments || !segments.length) { overVerts = 0; return; }
    const arr = new Float32Array(segments); gl.bindBuffer(gl.ARRAY_BUFFER, bOver); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
    overVerts = arr.length / 3;
  }

  /* ---------- bucle ---------- */
  let last = performance.now(), fps = 60, fpsAcc = 0, fpsN = 0, fpsT = last;
  function frame(now) {
    const dtf = clamp((now - last) / 16.67, .25, 3); last = now;
    fpsAcc += now - (frame.prev || now); frame.prev = now; fpsN++;
    if (now - fpsT > 500) { fps = Math.round(1000 / (fpsAcc / fpsN || 16.7)); fpsAcc = 0; fpsN = 0; fpsT = now; }
    const t = now * .001;

    if (handRot.x || handRot.y || handRot.z) {
      const ax = handRot.x * .45, ay = handRot.y * .45, az = handRot.z * .45;
      rotateWorld(0, 1, 0, ax); rotateWorld(1, 0, 0, ay); rotateWorld(0, 0, 1, az);
      handRot.x -= ax; handRot.y -= ay; handRot.z -= az;
      if (Math.abs(handRot.x) + Math.abs(handRot.y) + Math.abs(handRot.z) < 1e-4) handRot.x = handRot.y = handRot.z = 0;
      quatT = null;
    }
    if (quatT) { quat = qSlerp(quat, quatT, .07 * dtf); }
    else if (!pointers.size) {
      rotateWorld(0, 1, 0, angVel.x * dtf); rotateWorld(1, 0, 0, angVel.y * dtf);
      const decay = Math.pow(.95, dtf); angVel.x *= decay; angVel.y *= decay;
      if (Math.abs(angVel.x) + Math.abs(angVel.y) < .002 && mode !== 'cuadrado' && !busy) rotateWorld(0, 1, 0, .0016 * dtf * spin);
    }
    starYaw += angVel.x * .05; starPitch += angVel.y * .05;
    zoom += (zoomT - zoom) * .15;
    camDist = camDist + (baseDist / zoom - camDist) * .12;
    dim += (dimT - dim) * .05;
    pulse += (level - pulse) * .25; level *= .9;

    if (mode === 'cuadrado') updateSquareTargets();

    const fl = [];
    if (attract) fl.push({ c: screenToLocal(attract.x, attract.y), r: 2.2, s: .02, sw: .8 });
    for (const f of fields) fl.push({ c: screenToLocal(f.x, f.y), r: f.r, s: f.s, sw: f.sw });
    const damp = Math.pow(.86, dtf), bt = t * .9, br = .012 * (1 + pulse * 4);
    for (let i = 0; i < N; i++) {
      const o = i * 3, r = rnd[i], k = kSp[i] * dtf;
      const bx = Math.sin(bt + r * 40) * br, by = Math.cos(bt * 1.1 + r * 33) * br, bz = Math.sin(bt * .8 + r * 27) * br;
      let vx = vel[o] + (tgt[o] + bx - pos[o]) * k, vy = vel[o + 1] + (tgt[o + 1] + by - pos[o + 1]) * k, vz = vel[o + 2] + (tgt[o + 2] + bz - pos[o + 2]) * k;
      for (let j = 0; j < fl.length; j++) {
        const F = fl[j], c = F.c, dx = c[0] - pos[o], dy = c[1] - pos[o + 1], dz = c[2] - pos[o + 2], d = Math.hypot(dx, dy, dz);
        if (d < F.r && d > .05) { const f = (1 - d / F.r) * F.s * dtf / d; vx += dx * f + dy * f * F.sw; vy += dy * f - dx * f * F.sw; vz += dz * f; }
      }
      vx *= damp; vy *= damp; vz *= damp;
      vel[o] = vx; vel[o + 1] = vy; vel[o + 2] = vz;
      pos[o] += vx * dtf; pos[o + 1] += vy * dtf; pos[o + 2] += vz * dtf;
    }
    const cl = 1 - Math.pow(1 - .045, dtf);
    for (let i = 0; i < N * 3; i++) col[i] += (tcol[i] - col[i]) * cl;
    for (let i = 0; i < N; i++) size[i] += (tsize[i] - size[i]) * cl;

    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(pointProg);
    gl.uniformMatrix4fv(P.uProj, false, proj);
    gl.uniform1f(P.uScale, canvas.height / (2 * TAN)); gl.uniform1f(P.uTime, t);
    gl.uniform1f(P.uDim, dim); gl.uniform1f(P.uPulse, 0);
    mat4FromQuat(qNorm(qMul(qAxis(1, 0, 0, starPitch), qAxis(0, 1, 0, starYaw))), starModel);
    gl.uniformMatrix4fv(P.uModel, false, starModel); gl.uniform1f(P.uDist, 0);
    attr(P.aPos, bsPos, 3); attr(P.aColor, bsCol, 3); attr(P.aSize, bsSize, 1); attr(P.aRand, bsRnd, 1);
    gl.drawArrays(gl.POINTS, 0, NS);

    mat4FromQuat(quat, model);
    gl.uniformMatrix4fv(P.uModel, false, model); gl.uniform1f(P.uDist, camDist); gl.uniform1f(P.uPulse, pulse);
    gl.bindBuffer(gl.ARRAY_BUFFER, bPos); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
    gl.bindBuffer(gl.ARRAY_BUFFER, bCol); gl.bufferSubData(gl.ARRAY_BUFFER, 0, col);
    gl.bindBuffer(gl.ARRAY_BUFFER, bSize); gl.bufferSubData(gl.ARRAY_BUFFER, 0, size);
    attr(P.aPos, bPos, 3); attr(P.aColor, bCol, 3); attr(P.aSize, bSize, 1); attr(P.aRand, bRand, 1);
    gl.drawArrays(gl.POINTS, 0, N);

    const la = lineVerts && cur.lines ? clamp((now - lineStart - 700) / 1200, 0, 1) * cur.lineAlpha * dim : 0;
    if (la > 0 || overVerts) {
      gl.disableVertexAttribArray(P.aColor); gl.disableVertexAttribArray(P.aSize); gl.disableVertexAttribArray(P.aRand);
      gl.useProgram(lineProg);
      gl.uniformMatrix4fv(Lp.uProj, false, proj); gl.uniformMatrix4fv(Lp.uModel, false, model); gl.uniform1f(Lp.uDist, camDist);
      if (la > 0) { gl.uniform3fv(Lp.uColor, cur.lineColor); gl.uniform1f(Lp.uAlpha, la); attr(Lp.aPos, bLines, 3); gl.drawArrays(gl.LINES, 0, lineVerts); }
      if (overVerts) { gl.uniform3fv(Lp.uColor, overColor); gl.uniform1f(Lp.uAlpha, overAlpha * (.75 + .25 * Math.sin(t * 3)) * dim); attr(Lp.aPos, bOver, 3); gl.drawArrays(gl.LINES, 0, overVerts); }
    }
    bus.emit('holo:frame', now);
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  resize();
  camDist = baseDist * 1.6;
  setMode(store.get('mode', 'red'), false);
  requestAnimationFrame(frame);

  return {
    N, MODES,
    get mode() { return mode; },
    get fps() { return fps; },
    get size() { return [W, H]; },
    setMode, nextMode, shockwave, burst, screenToLocal, project,
    rotate(dx, dy, dz = 0) { handRot.x += dx; handRot.y += dy; handRot.z += dz; },
    inertia(vx, vy) { angVel.x = vx; angVel.y = vy; },
    zoomBy(f) { zoomT = clamp(zoomT * f, .45, 4); },
    setZoom(z) { zoomT = clamp(z, .45, 4); },
    setFields(f) { fields = f; },
    setBusy(b) { busy = b; },
    setLevel(v) { level = Math.max(level, clamp(v, 0, 1.5)); },
    setDim(v) { dimT = v; },
    setSpin(v) { spin = v; },
    focusLatLon, setOverlay,
    square: { nearestHandle, moveHandle, dragVisual, editable: squareEditable, reset: resetSquare, setState: setSquareState, get state() { return SQ_STATES[sqState]; }, next: () => setSquareState(sqState + 1), setSize: setSquareSize }
  };
}

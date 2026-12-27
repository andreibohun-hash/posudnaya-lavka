'use strict';
/* ЯДРО */
// Правила «Слона в посудной лавке» без three и DOM: игра, симулятор и тесты исполняют один и тот же файл.
// Метры и секунды, оси three.js: x вправо, y вверх, −z — взгляд на старте.
const CFG = {
  TICK: 1 / 60,
  SVC: 12,                                        // сервизов, у каждого свой шкаф
  PER: { vase: 3, jug: 2, plate: 57, cup: 6, saucer: 6, teapot: 2, sugar: 2, bowl: 6, charger: 3, slonik: 1 },
  TIER: [2, 2, 0, 1, 1, 2, 2, 0, 1, 0, 1, 0],     // слой узора в куче: 2 — сверху
  CELL: 0.05,                                     // клетка поля высот кучи
  HAND: {
    R: [0.36, 0.43, 0.51, 0.60, 0.70, 0.82],      // радиус магнита по уровню «шире»
    RATE: [8, 10.5, 13.5, 17, 21, 26],               // осколков в секунду по уровню «сильнее»
    DEPTH: [0.045, 0.06, 0.08, 0.10, 0.13, 0.18],   // из-под какого слоя достаёт
    HOLD: 22,                                     // столько лишних держит рой, остальное сразу летит на полку
    UP: 0.27, SCALE: 0.6, WAIT: 1.0,              // высота роя над кучей, размер осколка в рое, сколько рой ждёт палец после отпускания
    SNAP: 5,                                      // первые осколки прыгают в руку сразу
  },
  FUSE: { GATHER: 0.24, FROMSHELF: 0.62, SNAP: 0.2, FLY: 0.5, FLYM: 0.11 },
  SHELF: { T: 0.55, TM: 0.1, GAP: 0.018 },
  ELE: { N: [60, 75, 95, 115, 140, 170], CD: 50, FIRST: 75, FLOW: 2.3, TIP: [0.02, 0.84, 0.76] },
  COIN: { plate: 6, saucer: 4, cup: 5, bowl: 6, teapot: 14, sugar: 8, jug: 8, vase: 12, charger: 12, slonik: 40, ROW: 25, SVC: 150 },
  COST: [60, 180, 420, 850, 1500],
  HELP: { NEAR: 14, MULT: 2.4, FEW: 4, ALL: 10 }, // последние осколки: с какого числа растёт радиус, сколько летят сами, сколько во всей лавке
  G: 7.5, SLOPE: 0.78, HOP: [0.35, 0.95],
  CAM: { FOV: 78, DEAD: 0.42, TURN: 1.35, WALK: 1.15, FAR: 2.05, NEAR: 1.12, PITCH: [-25, -12], LIM: [-52, 26], ACC: 7 },
};
const ST = { REST: 0, FALL: 1, HELD: 2, FUSE: 3, MOVE: 4, SHELF: 5, DONE: 6 };

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
function gauss(R) { return Math.sqrt(-2 * Math.log(1 - R() * 0.9999)) * Math.cos(6.2831853 * R()); }

// ---------- кватернионы [x, y, z, w] ----------
function qAxis(x, y, z, a) { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; }
function qMul(a, b) { return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]; }
function qRot(q, v) { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; }
function qLerp(a, b, t) { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, o = [0, 0, 0, 0]; let l = 0; for (let i = 0; i < 4; i++) { o[i] = a[i] + (b[i] * s - a[i]) * t; l += o[i] * o[i]; } l = 1 / Math.sqrt(l || 1); return [o[0] * l, o[1] * l, o[2] * l, o[3] * l]; }
function qArc(a, b) { const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; if (d < -0.9999) return [1, 0, 0, 0]; const q = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], 1 + d], l = 1 / Math.hypot(q[0], q[1], q[2], q[3]); return [q[0] * l, q[1] * l, q[2] * l, q[3] * l]; }

// ---------- шкаф: 88 мест ----------
function slotsOf(layout, shapes) {
  const C = layout.cab, S = C.shelves, H = {}, out = [], F = (n) => shapes.findIndex((s) => s.name === n), D = Math.PI / 180, up = [0, 0, 0, 1];
  shapes.forEach((s, i) => { H[s.name] = i; });
  const put = (n, u, y, w, q, stack) => { if (F(n) >= 0) out.push({ h: H[n], name: n, u, y, w, q: q || up, stack: stack || 0, row: S.reduce((r, v, k) => (v <= y + 0.01 ? k : r), 0) }); };
  const yaw = (a) => qAxis(0, 1, 0, a * D), stand = (n, u, y, w, tilt) => { const s = shapes[F(n)]; if (s) put(n, u, y + s.r * Math.sin((90 - tilt) * D) - s.h * Math.cos((90 - tilt) * D) + 0.002, w, qAxis(1, 0, 0, (90 - tilt) * D)); };
  for (let i = 0; i < 9; i++) stand('plate', -0.5 + i * 0.125, S[2], -0.105 + i * 0.0165, 13);                      // тарелки лицом, внахлёст
  for (let k = 0; k < 12; k++) for (let j = 0; j < 4; j++) put('plate', -0.495 + j * 0.33, S[1] + 0.001 + k * 0.0138, 0, yaw(k * 47 + j * 20), 1);   // четыре стопки по дюжине
  for (let i = 0; i < 3; i++) put('vase', [-0.46, 0, 0.46][i], S[0], -0.03, yaw([14, 0, -14][i]));
  for (const m of [-1, 1]) put('jug', m * 0.235, S[0], 0.06, yaw(m > 0 ? -24 : 204));
  for (let i = 0; i < 6; i++) put('saucer', -0.525 + i * 0.21, S[3], 0.012 * (i % 2 ? 1 : -1), yaw(0));
  for (let i = 0; i < 6; i++) put('cup', -0.525 + i * 0.21, S[3] + 0.0125, 0.012 * (i % 2 ? 1 : -1), yaw(-32 + (i * 7) % 15));
  for (const m of [-1, 1]) put('teapot', m * 0.46, S[4], -0.005, yaw(m > 0 ? -14 : 14));
  for (const m of [-1, 1]) put('sugar', m * 0.205, S[4], 0.035, yaw(m * 12));
  for (let i = 0; i < 6; i++) put('bowl', 0, S[4] + i * 0.0245, -0.03, yaw(i * 33), 1);
  for (let i = 0; i < 3; i++) stand('charger', [-0.45, 0, 0.45][i], S[5], i === 1 ? -0.075 : -0.1, 12);
  put('slonik', -0.225, S[5], 0.095, yaw(-22));
  return out;
}

// ---------- мир ----------
// data: { shapes, layout, mesh? ({ pos, idx } из crockery.bin), ground? (Uint16Array, 0,1 мм), colliders?, pile? (Float32Array N×7) }; o: { seed, save }
function makeWorld(data, o = {}) {
  const { shapes, layout } = data, seed = o.seed === undefined ? 1 : o.seed, R = mulberry32(seed * 7919 + 17), SL = slotsOf(layout, shapes), NS = SL.length, rm = layout.room;
  const T0 = [], types = []; shapes.forEach((s, h) => { T0.push(types.length); for (let p = 0; p < s.pieces; p++) { const l = s.lay[p]; types.push({ h, p, r: l.r, re: Math.min(l.r, Math.sqrt(l.a / Math.PI) * 1.12), up: l.up, t0: l.t[0], t1: l.t[1], a: l.a }); const T = types[types.length - 1], C = data.relief || (data.relief = []); Object.assign(T, C[types.length - 1] || (C[types.length - 1] = relief(T, data.mesh, s.lod && s.lod[p]))); } });
  const off = []; let PER = 0; for (const s of SL) { off.push(PER); PER += shapes[s.h].pieces; }
  const N = PER * CFG.SVC, W = {
    data, shapes, layout, SL, NS, T0, types, PER, off, N, seed, R, t: 0, tick: 0, ev: [],
    P: new Float32Array(N * 3), Q: new Float32Array(N * 4), P0: new Float32Array(N * 3), S: new Float32Array(N).fill(1), st: new Uint8Array(N), mv: new Uint8Array(N), hot: new Float32Array(N),
    svc: new Uint8Array(N), ty: new Uint8Array(N + 1), nx: new Float32Array(N + 1), ny: new Float32Array(N + 1), nz: new Float32Array(N + 1), hi: new Float32Array(N + 1), lo: new Float32Array(N + 1), cl: new Array(N).fill(null), F: new Float32Array(N * 3 + 3), iv: new Float32Array(N * 4 + 4), fl: new Uint8Array(N + 1), sh: new Uint8Array(N + 1), vw: new Array(N + 1).fill(null), rm: 0,
    gx: Math.round((rm.x[1] - rm.x[0]) / CFG.CELL), gz: Math.round((rm.z[1] - rm.z[0]) / CFG.CELL), x0: rm.x[0], z0: rm.z[0],
    mov: [], jobs: [], dirty: new Map(), hands: [], fingers: new Map(), rest: new Int32Array(CFG.SVC), restAll: 0, fused: 0, items: 0, itemsAll: NS * CFG.SVC, coins: 0, up: { wide: 0, deep: 0, ele: 0 },
    slot: [], part: [], done: new Uint8Array(CFG.SVC * NS), svcDone: new Uint8Array(CFG.SVC), svcItems: new Int32Array(CFG.SVC), rowLeft: new Int32Array(CFG.SVC * 6), skin: [], over: false, played: 0,
    cam: { x: layout.walk.start[0], y: layout.walk.eye, z: layout.walk.start[1], yaw: 0, pitch: -0.27, wy: 0, wp: 0, vx: 0, vz: 0, px: 0, pz: 0, pyaw: 0, ppitch: 0, go: null }, keys: { f: 0, s: 0, t: 0 },
    view: { asp: 390 / 844, fov: CFG.CAM.FOV, lift: 0.095 }, ele: { on: false, cd: CFG.ELE.FIRST, used: 0, svc: -1 }, touch: new Uint32Array(0), rev: 0, seen: new Uint8Array(N), gone: new Uint8Array(N), sum: 0,
  };
  W.Hg = new Float32Array(W.gx * W.gz); W.base = new Float32Array(W.gx * W.gz); W.cell = Array.from({ length: W.gx * W.gz }, () => []); W.bx = Math.ceil((rm.x[1] - rm.x[0]) / NEAR); W.bz = Math.ceil((rm.z[1] - rm.z[0]) / NEAR); W.bin = Array.from({ length: W.bx * W.bz }, () => []); for (const T of types) W.rm = Math.max(W.rm, T.r);
  for (let c = 0; c < CFG.SVC; c++) for (let k = 0; k < NS; k++) for (let p = 0; p < shapes[SL[k].h].pieces; p++) { const i = c * PER + off[k] + p; W.svc[i] = c; W.ty[i] = T0[SL[k].h] + p; }
  for (let c = 0; c < CFG.SVC; c++) for (const s of SL) W.rowLeft[c * 6 + s.row]++;
  // порядок заполнения мест по формам
  W.order = shapes.map((s, h) => SL.map((q, k) => k).filter((k) => SL[k].h === h));
  for (let c = 0; c < CFG.SVC; c++) { W.slot.push(Array.from({ length: NS }, () => ({ st: 0, mask: 0, id: [] }))); W.part.push(shapes.map(() => [])); }
  W.slotPose = (c, k) => { const s = SL[k], b = layout.cabs[c], a = b.yaw * Math.PI / 180, co = Math.cos(a), si = Math.sin(a); return { p: [b.p[0] + s.u * co + s.w * si, s.y, b.p[1] - s.u * si + s.w * co], q: qMul([0, Math.sin(a / 2), 0, Math.cos(a / 2)], s.q) }; };
  W.pose = []; for (let c = 0; c < CFG.SVC; c++) for (let k = 0; k < NS; k++) W.pose.push(W.slotPose(c, k));
  bases(W, data.ground, data.colliders || defaultColliders(layout));
  // узоры по шкафам: первая игра — как нарисовано, повтор — перетасовано
  W.skin = Array.from({ length: CFG.SVC }, (_, i) => i); if (o.shuffle) for (let i = CFG.SVC - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1));[W.skin[i], W.skin[j]] = [W.skin[j], W.skin[i]]; }
  if (data.pile && data.pile.length === N * 7) for (let i = 0; i < N; i++) { for (let k = 0; k < 3; k++) W.P[i * 3 + k] = data.pile[i * 7 + k]; for (let k = 0; k < 4; k++) W.Q[i * 4 + k] = data.pile[i * 7 + 3 + k]; }
  else pileUp(W);
  for (let k = 0; k < N * 3; k += 7) W.sum = (W.sum * 31 + Math.round(W.P[k] * 1e4)) | 0;      // примета кучи: позы из сейва годятся только к ней
  W.F.set(W.P); for (let i = 0; i < N; i++) { orient(W, i); if (data.pile && data.pile.length === N * 7) insert(W, i); W.rest[W.svc[i]]++; } W.restAll = N; W.P0.set(W.P);
  if (o.save) restore(W, o.save);
  return W;
}

// ---------- поле высот ----------
function defaultColliders(layout) { const e = layout.elephant; return [{ c: [e.p[0], 0.5, e.p[1]], h: [0.45, 0.5, 0.45], q: [0, 0, 0, 1] }, { c: [e.p[0], 0.14, e.p[1] + 0.5], h: [0.4, 0.14, 0.35], q: [0, 0, 0, 1] }, ...layout.cabs.map((c) => ({ c: [c.p[0], 0.6, c.p[1]], h: Math.abs(c.yaw) === 90 ? [0.18, 0.6, 0.71] : [0.71, 0.6, 0.18], q: [0, 0, 0, 1] }))]; }
function bases(W, ground, cols) {      // высота пола, ковра и мебели под кучей: из ground.bin, без него — по коробкам; там, где выше 0,8 м, куче не место
  const nx = W.gx * 2, nz = W.gz * 2, C = CFG.CELL / 2, real = ground && ground.length === nx * nz, n = new Uint8Array(W.gx * W.gz); W.solid = new Uint8Array(W.gx * W.gz); W.fine = new Float32Array(nx * nz);
  for (let gz = 0; gz < nz; gz++) for (let gx = 0; gx < nx; gx++) {
    const x = W.x0 + (gx + 0.5) * C, z = W.z0 + (gz + 0.5) * C; let h = real ? ground[gz * nx + gx] / 10000 : 0;
    if (!real) for (const b of cols) {
      const r = Math.hypot(b.h[0], b.h[1], b.h[2]); if (Math.abs(x - b.c[0]) > r || Math.abs(z - b.c[2]) > r) continue;
      const iq = [-b.q[0], -b.q[1], -b.q[2], b.q[3]], a = qRot(iq, [x - b.c[0], 3 - b.c[1], z - b.c[2]]), d = qRot(iq, [0, -1, 0]); let t0 = 0, t1 = 9;
      for (let k = 0; k < 3; k++) { if (Math.abs(d[k]) < 1e-6) { if (Math.abs(a[k]) > b.h[k]) t0 = 10; continue; } let u = (-b.h[k] - a[k]) / d[k], v = (b.h[k] - a[k]) / d[k]; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v); }
      if (t0 <= t1) h = Math.max(h, 3 - t0);
    }
    for (const s of W.layout.shadow || []) if (x > s.x[0] && x < s.x[1] && z > s.z[0] && z < s.z[1]) h = 9;      // за спиной слона не видно: туда ничего не падает
    const c = (gz >> 1) * W.gx + (gx >> 1); if (h > 0.8) { if (++n[c] > 1) W.solid[c] = 1; } else { W.fine[gz * nx + gx] = h; W.base[c] += h / 4; }
  }
  for (let c = 0; c < n.length; c++) { if (W.solid[c]) W.base[c] = 0; W.Hg[c] = W.base[c]; }
}
function floorY(W, x, z) { const r = W.layout.rug; return r && Math.abs(x - r.p[0]) < r.size[0] / 2 && Math.abs(z - r.p[1]) < r.size[1] / 2 ? 0.011 : 0; }

function cellAt(W, x, z) { const a = clamp(Math.floor((x - W.x0) / CFG.CELL), 0, W.gx - 1), b = clamp(Math.floor((z - W.z0) / CFG.CELL), 0, W.gz - 1); return b * W.gx + a; }
function topAt(W, x, z) { return W.Hg[cellAt(W, x, z)]; }
function topSmooth(W, x, z, r) { let s = 0, n = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { s += topAt(W, x + a * r, z + b * r); n++; } return s / n; }
function orient(W, i) { shape(W, i, W.ty[i], [W.Q[i * 4], W.Q[i * 4 + 1], W.Q[i * 4 + 2], W.Q[i * 4 + 3]]); }
function shape(W, i, ty, q) {  // куда смотрит плоскость куска, сколько в ней толщины вверх и вниз, как перейти от места в комнате к месту на его рельефе. Номер N — пробная поза
  const T = W.types[ty], n = qRot(q, T.up), f = n[1] < 0 ? -1 : 1, a = qRot(q, T.ea), b = qRot(q, T.eb), k = i * 4; let d = a[0] * b[2] - b[0] * a[2]; if (Math.abs(d) < 0.35) d = d < 0 ? -0.35 : 0.35; W.ty[i] = ty; W.vw[i] = null; W.sh[i] = n[1] * f < 0.6 ? 1 : 0;
  W.nx[i] = n[0] * f; W.ny[i] = Math.max(n[1] * f, 0.5); W.nz[i] = n[2] * f; W.hi[i] = (f > 0 ? T.t1 : T.t0) / W.ny[i]; W.lo[i] = (f > 0 ? T.t0 : T.t1) / W.ny[i]; W.fl[i] = f < 0 ? 1 : 0; W.iv[k] = b[2] / d; W.iv[k + 1] = -b[0] / d; W.iv[k + 2] = -a[2] / d; W.iv[k + 3] = a[0] / d;
}
function planeY(W, i, x, z) { return W.F[i * 3 + 1] - (W.nx[i] * (x - W.F[i * 3]) + W.nz[i] * (z - W.F[i * 3 + 2])) / W.ny[i]; }      // F — место покоя: у падающего куска это место, куда он летит
function footCells(W, x, z, r) {
  const c = CFG.CELL, a0 = Math.max(0, Math.floor((x - r - W.x0) / c)), a1 = Math.min(W.gx - 1, Math.floor((x + r - W.x0) / c)), b0 = Math.max(0, Math.floor((z - r - W.z0) / c)), b1 = Math.min(W.gz - 1, Math.floor((z + r - W.z0) / c)), o = [], r2 = (r + c * 0.2) * (r + c * 0.2);
  for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { const dx = W.x0 + (a + 0.5) * c - x, dz = W.z0 + (b + 0.5) * c - z; if (dx * dx + dz * dz <= r2) o.push(b * W.gx + a); }
  if (!o.length) o.push(cellAt(W, x, z)); return o;
}
function cx(W, c) { return W.x0 + (c % W.gx + 0.5) * CFG.CELL; }
function cz(W, c) { return W.z0 + (Math.floor(c / W.gx) + 0.5) * CFG.CELL; }
function reTop(W, c) { let h = W.base[c]; const x = cx(W, c), z = cz(W, c); for (const i of W.cell[c]) { const y = planeY(W, i, x, z) + W.hi[i]; if (y > h) h = y; } W.Hg[c] = h; }
function insert(W, i) { const x = W.F[i * 3], z = W.F[i * 3 + 2], C = footCells(W, x, z, W.types[W.ty[i]].re); W.cl[i] = C; for (const c of C) { W.cell[c].push(i); const y = planeY(W, i, cx(W, c), cz(W, c)) + W.hi[i]; if (y > W.Hg[c]) W.Hg[c] = y; } W.bin[binAt(W, x, z)].push(i); W.rev++; }
function remove(W, i) { const C = W.cl[i]; if (!C) return; W.cl[i] = null; const B = W.bin[binAt(W, W.F[i * 3], W.F[i * 3 + 2])], b = B.indexOf(i); if (b >= 0) { B[b] = B[B.length - 1]; B.pop(); } for (const c of C) { const L = W.cell[c], k = L.indexOf(i); if (k >= 0) { L[k] = L[L.length - 1]; L.pop(); } reTop(W, c); } W.rev++; }
function stack(W, i) {         // [кто лежит на куске, на ком лежит он, кто стоит рядом торчком и мог опираться боком] — по рельефу
  const x = W.F[i * 3], y = W.F[i * 3 + 1], z = W.F[i * 3 + 2], m = near(W, i, x, z), n = points(W, i, x, z, quat(W, i), 3), up = [], dn = [], by = [];
  for (let k = 0; k < m; k++) { const j = U.N[k]; let a = 0, b = 0; for (let s = 0; s < n && !(a && b); s++) if (surf(W, j, U.X[s], U.Z[s])) { if ((U.o[0] + U.o[1]) / 2 > y + U.R[s]) a = 1; else b = 1; } if (a) up.push(j); if (b) dn.push(j); if (W.sh[j] && !a) by.push(j); } return [up, dn, by];
}
function around(W, i) { const o = [], C = W.cl[i] || []; for (const c of C) { const x = cx(W, c), z = cz(W, c), y = planeY(W, i, x, z); for (const j of W.cell[c]) if (j !== i && o.indexOf(j) < 0 && planeY(W, j, x, z) > y) o.push(j); } return o; }      // кого заодно тряхнёт
function quat(W, i) { const k = i * 4; return [W.Q[k], W.Q[k + 1], W.Q[k + 2], W.Q[k + 3]]; }
function buried(W, i) { const C = W.cl[i]; if (!C) return 9; let s = 0; for (const c of C) s += Math.max(0, W.Hg[c] - planeY(W, i, cx(W, c), cz(W, c)) - W.hi[i]); return s / C.length; }
function open(W, i) { const C = W.cl[i]; if (!C) return 0; let s = 0; for (const c of C) if (W.Hg[c] - planeY(W, i, cx(W, c), cz(W, c)) - W.hi[i] < 0.004) s++; return s / C.length; }

// ---------- поза покоя ----------
// Рельеф осколка — высоты верха и низа его сетки на 24 × 24 клетках в плоскости куска, рядом — точки нижней и верхней стороны, разложенные равномерно. По ним кусок опускается до касания и ложится на три точки вокруг своего центра.
const RG = 24, NEAR = 0.2, PT = 52;
const U = { X: new Float64Array(2048), Z: new Float64Array(2048), R: new Float64Array(2048), L: new Float64Array(2048), S: new Float64Array(2048), H: new Float64Array(2055), A: new Float64Array(2055), B: new Float64Array(2055), N: new Int32Array(1024), o: new Float64Array(5), g: new Float64Array(2), q: new Float64Array(4), K: new Float64Array(2048), T: new Float64Array(9) };      // o — верх, низ и место на рельефе из surf; g — наклон из lean; q — прежняя поза: высота любой точки куска до того, как он тронулся; K — потолок
function relief(T, mesh, g) {
  const u = T.up, h = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], ea = cr(u, h), l = Math.hypot(ea[0], ea[1], ea[2]); for (let k = 0; k < 3; k++) ea[k] /= l; const eb = cr(u, ea), n = RG * RG, top = new Float32Array(n).fill(-9), low = new Float32Array(n).fill(9), V = []; let R = T.re;
  if (mesh && g) {
    R = 0; for (let k = 0; k < g.n; k++) { const o = (g.v + k) * 3, p = [mesh.pos[o], mesh.pos[o + 1], mesh.pos[o + 2]], a = dot(p, ea), b = dot(p, eb); V.push([a, b, dot(p, u)]); R = Math.max(R, Math.abs(a), Math.abs(b)); }
    const s = 2 * R / RG, at = (v) => (v + R) / s - 0.5;
    for (let k = 0; k < g.c; k += 3) {
      const [a, b, c] = [V[mesh.idx[g.i + k]], V[mesh.idx[g.i + k + 1]], V[mesh.idx[g.i + k + 2]]], d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(d) < 1e-10) continue;
      for (let y = Math.max(0, Math.ceil(at(Math.min(a[1], b[1], c[1])))); y <= Math.min(RG - 1, at(Math.max(a[1], b[1], c[1]))); y++) for (let x = Math.max(0, Math.ceil(at(Math.min(a[0], b[0], c[0])))); x <= Math.min(RG - 1, at(Math.max(a[0], b[0], c[0]))); x++) {
        const p = (x + 0.5) * s - R, q = (y + 0.5) * s - R, v = ((p - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (q - a[1])) / d, w = ((b[0] - a[0]) * (q - a[1]) - (p - a[0]) * (b[1] - a[1])) / d; if (v < -1e-4 || w < -1e-4 || v + w > 1.0001) continue;
        const e = a[2] + v * (b[2] - a[2]) + w * (c[2] - a[2]), i = y * RG + x; if (e > top[i]) top[i] = e; if (e < low[i]) low[i] = e;
      }
    }
  }
  const st = 2 * R / RG, ca = (i) => (i % RG + 0.5) * st - R, cb = (i) => (Math.floor(i / RG) + 0.5) * st - R; let rr = 0; if (!V.length) for (let i = 0; i < n; i++) if (Math.hypot(ca(i), cb(i)) < R) { top[i] = T.t1; low[i] = -T.t0; } for (let i = 0; i < n; i++) if (top[i] > -9) rr = Math.max(rr, Math.hypot(ca(i), cb(i)) + st * 0.7);
  // точки сторон: вершины, рёбра через сантиметр и клетки рельефа, из них PT самых разнесённых
  const ok = (p, up) => { const x = clamp(Math.floor((p[0] + R) / st), 0, RG - 1), y = clamp(Math.floor((p[1] + R) / st), 0, RG - 1); let t = -9, w = 9; for (let b = Math.max(0, y - 1); b <= Math.min(RG - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(RG - 1, x + 1); a++) { t = Math.max(t, top[b * RG + a]); w = Math.min(w, low[b * RG + a]); } return t < -8 || (up ? p[2] >= (t + w) / 2 : p[2] <= (t + w) / 2); };
  const side = (up) => {
    const L = V.filter((p) => ok(p, up)), P = []; if (g) for (let k = 0; k < g.c; k++) { const a = V[mesh.idx[g.i + k]], b = V[mesh.idx[g.i + (k % 3 === 2 ? k - 2 : k + 1)]], l = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), m = Math.floor(l / 0.012); if (m > 1 && ok(a, up) && ok(b, up)) for (let e = 1; e < m; e++) L.push([a[0] + (b[0] - a[0]) * e / m, a[1] + (b[1] - a[1]) * e / m, a[2] + (b[2] - a[2]) * e / m]); }
    for (let i = 0; i < n; i++) if (top[i] > -9) L.push([ca(i), cb(i), up ? top[i] : low[i]]); const d = new Float64Array(L.length).fill(9); let k = 0;
    while (P.length < PT * 3) { P.push(L[k][0], L[k][1], L[k][2]); let b = -1, m = 1e-6; for (let i = 0; i < L.length; i++) { const x = L[i][0] - L[k][0], y = L[i][1] - L[k][1], z = L[i][2] - L[k][2], e = x * x + y * y + z * z; if (e < d[i]) d[i] = e; if (d[i] > m) { m = d[i]; b = i; } } if (b < 0) break; k = b; } return Float32Array.from(P);
  };
  const lo = side(false), hi = side(true), all = new Float32Array(lo.length + hi.length); all.set(lo); all.set(hi, lo.length); const mid = []; for (let i = 0; i < n; i++) if (top[i] > -9 && i % RG % 2 && Math.floor(i / RG) % 2) mid.push(ca(i), cb(i), (top[i] + low[i]) / 2); return { ea, eb, st, R, rr: rr * rr, pr: rr, side: [lo, hi, all, Float32Array.from(mid)], tp: top, lw: low, t2: low.map((v) => v > 8 ? -9 : -v), l2: top.map((v) => v < -8 ? 9 : -v) };
}
function binAt(W, x, z) { return clamp(Math.floor((z - W.z0) / NEAR), 0, W.bz - 1) * W.bx + clamp(Math.floor((x - W.x0) / NEAR), 0, W.bx - 1); }
function near(W, i, x, z) {    // соседи, которых кусок может коснуться: номера в U.N
  const T = W.types[W.ty[i]], r = W.sh[i] ? T.r : T.pr, R = r + W.rm, a0 = Math.max(0, Math.floor((x - R - W.x0) / NEAR)), a1 = Math.min(W.bx - 1, Math.floor((x + R - W.x0) / NEAR)), b0 = Math.max(0, Math.floor((z - R - W.z0) / NEAR)), b1 = Math.min(W.bz - 1, Math.floor((z + R - W.z0) / NEAR)); let n = 0;
  for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) for (const j of W.bin[b * W.bx + a]) { if (j === i) continue; const dx = W.F[j * 3] - x, dz = W.F[j * 3 + 2] - z, q = r + (W.sh[j] ? W.types[W.ty[j]].r : W.types[W.ty[j]].pr); if (dx * dx + dz * dz < q * q && n < 1024) U.N[n++] = j; } return n;
}
function surf(W, j, x, z) {    // верх и низ куска j над точкой пола → U.o[0, 1], место на его рельефе → U.o[2, 3, 4]; 0 — его там нет, 1 — самый край, 2 — внутри
  const k = j * 3, F = W.F, dx = x - F[k], dz = z - F[k + 2], T = W.types[W.ty[j]]; if (dx * dx + dz * dz > T.rr) return 0;
  const v = j * 4, I = W.iv, st = T.st, R = T.R, A = I[v] * dx + I[v + 1] * dz, B = I[v + 2] * dx + I[v + 3] * dz, a = (A + R) / st - 0.5, b = (B + R) / st - 0.5; if (a < -0.5 || b < -0.5 || a >= RG - 0.5 || b >= RG - 0.5) return 0;
  const f = W.fl[j], top = f ? T.t2 : T.tp, low = f ? T.l2 : T.lw, c = ((b + 0.5) | 0) * RG + ((a + 0.5) | 0); let t = top[c], l = low[c], r = 1; if (t < -8) return 0;
  if (a >= 0 && b >= 0 && a < RG - 1 && b < RG - 1) { const a0 = a | 0, b0 = b | 0, e = b0 * RG + a0, t0 = top[e], t1 = top[e + 1], t2 = top[e + RG], t3 = top[e + RG + 1]; if (t0 > -8 && t1 > -8 && t2 > -8 && t3 > -8) { const u = a - a0, w = b - b0, k0 = (1 - u) * (1 - w), k1 = u * (1 - w), k2 = (1 - u) * w, k3 = u * w; r = 2; t = t0 * k0 + t1 * k1 + t2 * k2 + t3 * k3; l = low[e] * k0 + low[e + 1] * k1 + low[e + RG] * k2 + low[e + RG + 1] * k3; } }
  const ny = W.ny[j], y = F[k + 1] - (W.nx[j] * dx + W.nz[j] * dz) / ny, o = U.o; o[0] = y + t / ny; o[1] = y + l / ny; o[2] = A; o[3] = B; o[4] = f ? -l : l; return r;
}
function points(W, i, x, z, q, sd) {     // точки куска в позе q над (x, z): место на полу, высота относительно центра, прежняя высота. sd: 0 низ, 1 верх, 2 обе стороны, 3 середина
  const T = W.types[W.ty[i]], a = qRot(q, T.ea), b = qRot(q, T.eb), n = qRot(q, T.up), P = T.side[sd], q0 = U.q[0], q1 = U.q[1], q2 = U.q[2], q3 = U.q[3], X = U.X, Z = U.Z, R = U.R, L = U.L; let c = 0;
  for (let k = 0; k < P.length; k += 3) { const u = P[k], v = P[k + 1], t = P[k + 2]; X[c] = x + a[0] * u + b[0] * v + n[0] * t; Z[c] = z + a[2] * u + b[2] * v + n[2] * t; R[c] = a[1] * u + b[1] * v + n[1] * t; L[c] = q3 + q0 * u + q1 * v + q2 * t; c++; } return c;
}
function past(W, i, q, tol) { const T = W.types[W.ty[i]]; U.q[0] = qRot(q, T.ea)[1]; U.q[1] = qRot(q, T.eb)[1]; U.q[2] = qRot(q, T.up)[1]; U.q[3] = W.F[i * 3 + 1] + tol; }
function world(W, j) { if (W.vw[j]) return W.vw[j]; const T = W.types[W.ty[j]], q = quat(W, j), a = qRot(q, T.ea), b = qRot(q, T.eb), n = qRot(q, T.up), P = T.side[W.sh[j] ? 2 : 1 - W.fl[j]], o = new Float32Array(P.length), k0 = j * 3; for (let k = 0; k < P.length; k += 3) for (let c = 0; c < 3; c++) o[k + c] = W.F[k0 + c] + a[c] * P[k] + b[c] * P[k + 1] + n[c] * P[k + 2]; return W.vw[j] = o; }
function support(W, n, m) {    // U.S — высота опоры под точками куска: пол, мебель и то, что было ниже него. Дальше n дописаны вершины соседей, упёршиеся в его низ. Поза куска — в номере N
  const C = CFG.CELL / 2, nx = W.gx * 2, nz = W.gz * 2, N = W.N, F = W.F, x = F[N * 3], z = F[N * 3 + 2], rr = W.types[W.ty[N]].rr, st = W.sh[N], X = U.X, Z = U.Z, S = U.S, L = U.L, R = U.R, o = U.o, q0 = U.q[0], q1 = U.q[1], q2 = U.q[2], q3 = U.q[3];
  for (let s = 0; s < n; s++) { const a = Math.floor((X[s] - W.x0) / C), b = Math.floor((Z[s] - W.z0) / C), h = a < 0 || b < 0 || a >= nx || b >= nz ? 0 : W.fine[b * nx + a]; S[s] = h > L[s] + 0.02 ? floorY(W, X[s], Z[s]) : h; }
  let c = n; for (let k = 0; k < m; k++) {
    const j = U.N[k], jx = F[j * 3], jz = F[j * 3 + 2]; if (!W.sh[j]) { const q = W.types[W.ty[j]].rr; for (let s = 0; s < n; s++) { const dx = X[s] - jx, dz = Z[s] - jz; if (dx * dx + dz * dz < q && surf(W, j, X[s], Z[s]) > 1 && o[0] > S[s] && o[0] - Math.min((o[0] - o[1]) / 2, 0.004) < L[s]) S[s] = o[0]; } } if (st) continue;
    const V = world(W, j); for (let e = 0; e < V.length && c < 2040; e += 3) { const vx = V[e], vy = V[e + 1], vz = V[e + 2], dx = vx - x, dz = vz - z; if (dx * dx + dz * dz > rr || surf(W, N, vx, vz) < 2 || vy > q3 + q0 * o[2] + q1 * o[3] + q2 * o[4] + 0.003) continue; X[c] = vx; Z[c] = vz; R[c] = o[1]; S[c] = vy; c++; }
  } return c;
}
function trial(W, i, x, z, q) { shape(W, W.N, W.ty[i], q); const k = W.N * 3; W.F[k] = x; W.F[k + 1] = 0; W.F[k + 2] = z; }
function lean(n, x, z, gx, gz, own) {     // самая низкая плоскость куска: не ниже опоры ни в одной точке, а под грузом (own — сколько первых точек его собственные) и не выше прежнего ни в одной. Наклон → U.g, высота центра — ответ
  const A = U.A, B = U.B, H = U.H, K = U.K, t = U.T, D = 10, M = 40, lim = Math.max(CFG.SLOPE, Math.abs(gx), Math.abs(gz)); let top = -9; for (let s = 0; s < n; s++) { A[s] = U.X[s] - x; B[s] = U.Z[s] - z; H[s] = U.S[s] - U.R[s]; if (H[s] > top) top = H[s]; } for (let s = 0; s < own; s++) K[s] = Math.max(H[s], U.L[s] - U.R[s] - 0.0025);
  const add = (k, a, b, h) => { A[k] = a; B[k] = b; H[k] = h; }; add(n, D, 0, top - D * (lim + gx)); add(n + 1, -D, 0, top - D * (lim - gx)); add(n + 2, 0, D, top - D * (lim + gz)); add(n + 3, 0, -D, top - D * (lim - gz)); t[0] = 0; t[1] = 90; t[2] = -900; t[3] = 78; t[4] = -45; t[5] = -900; t[6] = -78; t[7] = -45; t[8] = -900;
  let c = -900, u = 0, v = 0; for (let r = 0; r < 60; r++) {      // треугольник вокруг центра поднимается, пока над ним есть точки
    const a1 = t[3] - t[0], b1 = t[4] - t[1], h1 = t[5] - t[2], a2 = t[6] - t[0], b2 = t[7] - t[1], h2 = t[8] - t[2], d = a1 * b2 - a2 * b1; if (Math.abs(d) < 1e-12) break; u = (h1 * b2 - h2 * b1) / d; v = (a1 * h2 - a2 * h1) / d; c = t[2] - u * t[0] - v * t[1];
    let f = -1e9, w = 0; for (let s = 0; s < n + 4; s++) { const o = H[s] - u * A[s] - v * B[s]; if (o > f) { f = o; w = s; } } let pa = A[w], pb = B[w], ph = H[w], g = 1e9, e = 0; for (let s = 0; s < own; s++) { const o = K[s] - u * A[s] - v * B[s]; if (o < g) { g = o; e = s; } }
    if (f > g) { pa += M * (pa - A[e]); pb += M * (pb - B[e]); ph += M * (ph - K[e]); f += M * (f - g); } if (f - c < 1e-5) break;
    const o = d < 0 ? -1 : 1, s1 = (t[0] * pb - t[1] * pa) * o, s2 = (t[3] * pb - t[4] * pa) * o, s3 = (t[6] * pb - t[7] * pa) * o, k = s1 <= 0 && s2 >= 0 ? 6 : s2 <= 0 && s3 >= 0 ? 0 : 3; t[k] = pa; t[k + 1] = pb; t[k + 2] = ph;      // новая точка вместо той, без которой центр остаётся внутри
  }
  U.g[0] = u; U.g[1] = v; return c;
}
function lay(W, i, x, z, q, load) {  // куда ляжет кусок, если отпустить его над (x, z): высота центра и поворот. Прежняя поза уже в U.q; load — на нём лежат другие
  const T = W.types[W.ty[i]], m = near(W, i, x, z), N = qRot(q, T.up), f = N[1] < 0 ? 1 : 0, s = f ? -1 : 1, up = N[1] * s, q0 = qMul(qArc([N[0] * s, N[1] * s, N[2] * s], [0, 1, 0]), q); let n = 0, own = 0, gx = 0, gz = 0, q1 = q0; if (up > 0.6) { gx = -N[0] * s / up; gz = -N[2] * s / up; q1 = q; }
  const probe = () => { trial(W, i, x, z, q1); own = points(W, i, x, z, q1, f); n = support(W, own, m); }; probe();
  for (let r = 0; r < 3; r++) { lean(n, x, z, gx, gz, load && up > 0.6 ? own : 0); const e = Math.abs(U.g[0]) + Math.abs(U.g[1]); gx += U.g[0]; gz += U.g[1]; const l = 1 / Math.hypot(gx, 1, gz); q1 = qMul(qArc([0, 1, 0], [-gx * l, l, -gz * l]), q0); probe(); if (e < 0.08) break; }
  let y = -9; for (let k = 0; k < n; k++) y = Math.max(y, U.S[k] - U.R[k]); return { y, q: q1 };
}
function sink(W, i, x, z, q) { const m = near(W, i, x, z); trial(W, i, x, z, q); const n = support(W, points(W, i, x, z, q, W.sh[i] ? 2 : W.fl[i]), m); let y = -9; for (let k = 0; k < n; k++) y = Math.max(y, U.S[k] - U.R[k]); return { y, q }; }      // осесть, не поворачиваясь
function clash(W, i, x, z, g) {       // в скольких точках кусок в позе g прошёл бы сквозь соседа, а не лёг сверху или снизу
  const m = near(W, i, x, z), n = points(W, i, x, z, g.q, 3); let c = 0; for (let k = 0; k < m; k++) { const j = U.N[k]; if (!W.sh[j]) for (let s = 0; s < n; s++) if (surf(W, j, U.X[s], U.Z[s]) > 1) { const y = g.y + U.R[s]; if (y < U.o[0] - 0.001 && y > U.o[1] + 0.001) c++; } } return c;
}
function steady(W, i) {        // держится ли на том, что осталось снизу: ниже лечь уже некуда
  const k = i * 3, q = quat(W, i), x = W.F[k], y = W.F[k + 1], z = W.F[k + 2], m = near(W, i, x, z); past(W, i, q, 0.004); trial(W, i, x, z, q); const own = points(W, i, x, z, q, W.sh[i] ? 2 : W.fl[i]), n = support(W, own, m), gx = -W.nx[i] / W.ny[i], gz = -W.nz[i] / W.ny[i];
  if (!W.sh[i]) return y - lean(n, x, z, gx, gz, 0) < 0.008 || (y - lean(n, x, z, gx, gz, own) < 0.008 && stack(W, i)[0].length > 0);
  if (stack(W, i)[0].length) { for (let s = 0; s < n; s++) if (y + U.R[s] - U.S[s] < 0.008) return true; return false; } past(W, i, q, 0.004); support(W, points(W, i, x, z, q, 2), near(W, i, x, z));
  for (let a = 0; a < 8; a++) { const p = Math.cos(a * 0.7854), r = Math.sin(a * 0.7854); let b = -9; for (let s = 0; s < n; s++) if (y + U.R[s] - U.S[s] < 0.008) b = Math.max(b, (U.X[s] - x) * p + (U.Z[s] - z) * r); if (b < -0.006) return false; } return true;      // стоит торчком: касания должны быть со всех сторон от центра
}
function settle(W, i, hop) {   // кусок потерял опору или его тряхнуло: подскок и новое место. Свободный может отскочить в сторону, придавленный только опускается
  const k = i * 3, X = W.P[k], Y = W.P[k + 1], Z = W.P[k + 2], q0 = quat(W, i), R = W.R, [up, , by] = stack(W, i), vy = hop || 0; let x = X, z = Z, g = null;
  if (!up.length) {
    const j = hop ? 0.05 : 0.015, l = Math.hypot(W.nx[i], W.nz[i]), tip = W.sh[i] ? W.types[W.ty[i]].re / (l || 1) : 0;      // стоял торчком — валится плашмя туда, куда наклонён
    for (const s of tip ? [0.9, 0.55, 0.2, -0.4] : [0]) {
      const x1 = X - W.nx[i] * tip * s + (R() - 0.5) * j, z1 = Z - W.nz[i] * tip * s + (R() - 0.5) * j; if (W.solid[cellAt(W, x1, z1)] || Math.abs(x1) > -W.x0 - 0.06 || Math.abs(z1) > -W.z0 - 0.06) continue;
      past(W, i, q0, 0.004 + Math.min(0.012, vy * vy / (4 * CFG.G))); const e = lay(W, i, x1, z1, qMul(qAxis(0, 1, 0, (R() - 0.5) * (hop ? 0.7 : 0.15)), q0), false); if (e.y < Y + 0.02 && !clash(W, i, x1, z1, e)) { x = x1; z = z1; g = e; break; }
    }
  }
  if (!g) { past(W, i, q0, 0.004); g = lay(W, i, x, z, q0, up.length > 0); const c = g.y > Y + 0.006 ? 99 : clash(W, i, x, z, g); if (c) { past(W, i, q0, 0.004); const e = sink(W, i, x, z, q0); if (c > 98 || clash(W, i, x, z, e) < c) g = e; } } const y1 = Math.min(g.y, Y + (up.length ? 0.006 : 0.02)), d = Math.max(0, Y - y1), v1 = Math.sqrt(vy * vy + 2 * CFG.G * d);
  remove(W, i); W.F[k] = x; W.F[k + 1] = y1; W.F[k + 2] = z; W.Q.set(g.q, i * 4); orient(W, i); insert(W, i); world(W, i); W.Q.set(q0, i * 4);      // для соседей он уже на новом месте, на экране ещё летит
  W.gone[i] = 1; W.st[i] = ST.FALL; W.mv[i] = 1; W.mov.push({ i, k: 'fall', a: [X, Y, Z], b: [x, y1, z], q0, q1: g.q, vy, t: 0, T: Math.max(0.07, (vy + v1) / CFG.G), hit: Math.max(vy, v1), bounce: 0 }); for (const j of up) nudge(W, j, 0.04); for (const j of by) nudge(W, j, 0.05);
}
function nudge(W, i, wait, hop) { if (W.st[i] > ST.FALL) return; const e = W.dirty.get(i); if (!e) W.dirty.set(i, [W.t + wait, hop || 0]); else if (hop > e[1]) { e[0] = Math.min(e[0], W.t + wait); e[1] = hop; } }      // очередь на проверку: когда и с каким подскоком
function pileUp(W) {           // запасная куча без Bullet: по одному сверху вниз
  const D = scatter(W, W.seed), ord = Array.from({ length: W.N }, (_, i) => i).sort((a, b) => D[a * 7 + 1] - D[b * 7 + 1]);
  for (const i of ord) { const x = D[i * 7], z = D[i * 7 + 2], g = (U.q[0] = U.q[1] = U.q[2] = 0, U.q[3] = 9, lay(W, i, x, z, [D[i * 7 + 3], D[i * 7 + 4], D[i * 7 + 5], D[i * 7 + 6]], false)); W.Q.set(g.q, i * 4); W.P.set([x, g.y, z], i * 3); W.F.set([x, g.y, z], i * 3); orient(W, i); insert(W, i); }
}
function scatter(W, seed) {    // где что разбилось: N × (x, y, z, кватернион). y — слои, чтобы при падении ничего не пересекалось
  const R = mulberry32(seed * 104729 + 3), L = W.layout, D = new Float32Array(W.N * 7), free = (x, z, m) => x > -3 + m && x < 3 - m && z > -3.4 + m && z < 3.4 - m && !W.solid[cellAt(W, x, z)], lay = new Float32Array(W.gx * W.gz), ids = [];
  for (let c = 0; c < CFG.SVC; c++) for (let s = 0; s < W.NS; s++) ids.push([c, s]); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1));[ids[i], ids[j]] = [ids[j], ids[i]]; }
  for (const q of ids) q.push(CFG.TIER[q[0]] + R() * 1.6); ids.sort((a, b) => a[2] - b[2]);      // слои: сверху четыре ярких узора, под ними открываются новые — шкафы закрываются по очереди, а не все в конце
  for (const [c, s] of ids) {
    const b = L.cabs[c], a = b.yaw * Math.PI / 180, big = W.shapes[W.SL[s].h].r; let x, z, n = 0;
    do { const r = R(), g = (c * 5 + 2) % 12; if (r < 0.26) { x = (g % 3 - 1) * 1.02 + gauss(R) * 0.26; z = Math.floor(g / 3) * 0.98 - 1.32 + gauss(R) * 0.26; } else if (r < 0.80) { const d = 0.36 + Math.abs(gauss(R)) * 0.95, u = gauss(R) * 0.62; x = b.p[0] + Math.sin(a) * d + Math.cos(a) * u; z = b.p[1] + Math.cos(a) * d - Math.sin(a) * u; } else { x = (R() * 2 - 1) * 2.55; z = (R() * 2 - 1) * 2.95; } } while (!free(x, z, 0.12) && ++n < 60);
    const P = W.shapes[W.SL[s].h].pieces, sp = 0.1 + big * 0.95;
    for (let p = 0; p < P; p++) {
      const i = c * W.PER + W.off[s] + p, T = W.types[W.ty[i]]; let X, Z; n = 0; do { X = x + gauss(R) * sp; Z = z + gauss(R) * sp; } while (!free(X, Z, 0.09) && ++n < 60); if (n >= 60) { X = x; Z = z; }
      let top = 0; const C = footCells(W, X, Z, T.r * 0.82); for (const q of C) top = Math.max(top, lay[q], W.base[q]); const th = T.t0 + T.t1 + 0.012; for (const q of C) lay[q] = top + th;
      const flat = qArc(T.up, [0, R() < 0.72 ? 1 : -1, 0]), q = qMul(qMul(qAxis(Math.cos(n = R() * 6.283), 0, Math.sin(n), (R() - 0.5) * 0.35), qAxis(0, 1, 0, R() * 6.283)), flat);
      D.set([X, top + th / 2 + 0.01, Z, q[0], q[1], q[2], q[3]], i * 7);
    }
  }
  return D;
}

// ---------- места на полках ----------
function shelfSlot(W, c, i) {  // куда лечь лишнему куску: недособранная вещь без него, иначе новое место
  const T = W.types[W.ty[i]], S = W.slot[c], L = W.part[c][T.h], bit = 1 << T.p; let k = L.find((k) => !(S[k].mask & bit)); if (k === undefined) { k = W.order[T.h].find((q) => S[q].st === 0); if (k === undefined) return -1; S[k].st = 1; L.push(k); }
  S[k].mask |= bit; S[k].id[T.p] = i; return k;
}
function piecePose(W, P, q, sc, i) { const s = W.shapes[W.types[W.ty[i]].h], a = s.at[W.types[W.ty[i]].p], r = qRot(q, a); return [P[0] + r[0] * sc, P[1] + r[1] * sc, P[2] + r[2] * sc]; }
function toShelf(W, i, wait) {
  const c = W.svc[i], k = shelfSlot(W, c, i); if (k < 0) return false; const g = W.pose[c * W.NS + k], b = piecePose(W, g.p, g.q, 1, i), a = [W.P[i * 3], W.P[i * 3 + 1], W.P[i * 3 + 2]], d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  W.st[i] = ST.MOVE; W.mv[i] = 1; W.mov.push({ i, k: 'shelf', a, b, q0: [W.Q[i * 4], W.Q[i * 4 + 1], W.Q[i * 4 + 2], W.Q[i * 4 + 3]], q1: g.q, s0: W.S[i], t: -(wait || 0), T: CFG.SHELF.T + d * CFG.SHELF.TM, up: 0.25 + d * 0.12 }); return true;
}

// ---------- руки ----------
function radius(W, h) { const n = W.rest[h.svc], H = CFG.HELP, m = n <= H.NEAR ? 1 + (H.NEAR - n) / H.NEAR * (H.MULT - 1) : 1; return CFG.HAND.R[W.up.wide] * m; }
function makeHand(W, svc, x, z, who) { const h = { svc, x, z, y: topAt(W, x, z) + CFG.HAND.UP, tx: x, tz: z, who, on: true, held: [], acc: CFG.HAND.SNAP, t: 0, idle: 0, off: 0, hint: null, seat: 0, got: 0, R: 0, left: who === 'ele' ? CFG.ELE.N[W.up.ele] : 1e9, calm: 0 }; W.hands.push(h); return h; }
function seen(W, nx, ny) {      // осколок ровно под пальцем: луч по настоящим сеткам → [номер, даль]
  const M = W.data.mesh, C = W.cam, d = rayDir(W, nx, ny); let best = 9, hit = -1; if (!M) return [hit, best];
  for (let i = 0; i < W.N; i++) {
    if (W.st[i] > ST.FALL) continue; const T = W.types[W.ty[i]], k = i * 3, x = W.P[k] - C.x, y = W.P[k + 1] - C.y, z = W.P[k + 2] - C.z, t = x * d[0] + y * d[1] + z * d[2], r = T.r + 0.01; if (t < 0 || t - r > best || x * x + y * y + z * z - t * t > r * r) continue;
    const g = W.shapes[T.h].lod[T.p], q = [-W.Q[i * 4], -W.Q[i * 4 + 1], -W.Q[i * 4 + 2], W.Q[i * 4 + 3]], o = qRot(q, [-x, -y, -z]), b = qRot(q, d), P = M.pos;
    for (let n = g.i; n < g.i + g.c; n += 3) {
      const A = (g.v + M.idx[n]) * 3, B = (g.v + M.idx[n + 1]) * 3, D = (g.v + M.idx[n + 2]) * 3, ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[D] - P[A], vy = P[D + 1] - P[A + 1], vz = P[D + 2] - P[A + 2];
      const px = b[1] * vz - b[2] * vy, py = b[2] * vx - b[0] * vz, pz = b[0] * vy - b[1] * vx, e = ux * px + uy * py + uz * pz; if (Math.abs(e) < 1e-12) continue;
      const tx = o[0] - P[A], ty = o[1] - P[A + 1], tz = o[2] - P[A + 2], u = (tx * px + ty * py + tz * pz) / e; if (u < 0 || u > 1) continue; const cx = ty * uz - tz * uy, cy = tz * ux - tx * uz, cz = tx * uy - ty * ux, v = (b[0] * cx + b[1] * cy + b[2] * cz) / e; if (v < 0 || u + v > 1) continue;
      const h = (vx * cx + vy * cy + vz * cz) / e; if (h > 0.05 && h < best) { best = h; hit = i; }
    }
  } return [hit, best];
}
function pickSvc(W, x, z, reach) {      // палец попал между осколками: ближайший видимый
  let best = -1, bd = 1e9; const n = Math.ceil(reach / CFG.CELL), seen = new Set(), gx = Math.floor((x - W.x0) / CFG.CELL), gz = Math.floor((z - W.z0) / CFG.CELL);
  for (let b = gz - n; b <= gz + n; b++) for (let a = gx - n; a <= gx + n; a++) { if (a < 0 || b < 0 || a >= W.gx || b >= W.gz) continue; for (const i of W.cell[b * W.gx + a]) { if (seen.has(i) || W.st[i] > ST.FALL) continue; seen.add(i); const d = Math.hypot(W.P[i * 3] - x, W.P[i * 3 + 2] - z); if (d > reach) continue; const o = open(W, i); if (o < 0.15) continue; const s = d - o * 0.045; if (s < bd) { bd = s; best = i; } } }
  return best;
}
function lift(W, h, i) {
  const [up, dn, by] = stack(W, i), all = around(W, i), R = W.R, b = buried(W, i); for (const j of up) if (all.indexOf(j) < 0) all.push(j); remove(W, i); W.dirty.delete(i); if (W.st[i] === ST.FALL) { const k = W.mov.findIndex((m) => m.i === i); if (k >= 0) W.mov.splice(k, 1); }
  W.st[i] = ST.HELD; W.mv[i] = 1; W.rest[W.svc[i]]--; W.restAll--; h.got++; h.left--;
  const m = { i, k: 'held', h, v: [(R() - 0.5) * 0.8, 1.1 + R() * 0.9, (R() - 0.5) * 0.8], w: [(R() - 0.5) * 14, (R() - 0.5) * 14, (R() - 0.5) * 14], t: 0, arr: false, seat: h.seat++ }; h.held.push(m); W.mov.push(m);
  for (const j of dn) nudge(W, j, 0.05); for (const j of by) nudge(W, j, 0.03); for (const j of all) nudge(W, j, 0, (CFG.HOP[0] + R() * (CFG.HOP[1] - CFG.HOP[0])) * (b > 0.02 ? 1 : 0.6)); W.ev.push({ e: 'lift', i, svc: W.svc[i], x: W.P[i * 3], y: W.P[i * 3 + 1], z: W.P[i * 3 + 2], ele: h.who === 'ele' });
}
function swarm(W, h, m) { const n = m.seat % 40, a = m.seat * 2.39996 + W.t * (1.5 + (m.seat % 3) * 0.5) * (m.seat % 2 ? 1 : -1), r = 0.045 + 0.033 * Math.sqrt(n), y = Math.sin(W.t * 2.1 + m.seat) * 0.018 + (m.seat % 5 - 2) * 0.02; return [h.x + Math.cos(a) * r, h.y + y, h.z + Math.sin(a) * r]; }
function stepHand(W, h, dt) {
  const H = CFG.HAND; h.t += dt; const ele = h.who === 'ele';
  if (h.on) {
    const f = h.finger; if (f) { const g = floorPoint(W, f.nx, f.ny + W.view.lift); h.tx = g[0]; h.tz = g[1]; }
    const k = 1 - Math.exp(-dt * 20); h.x += (h.tx - h.x) * k; h.z += (h.tz - h.z) * k; const top = ele ? h.y : topSmooth(W, h.x, h.z, 0.1) + H.UP; h.y += (top - h.y) * (1 - Math.exp(-dt * 9));
    h.R = ele ? 0 : radius(W, h);
    h.acc = Math.min(H.SNAP, h.acc + (ele ? CFG.ELE.N[W.up.ele] / CFG.ELE.FLOW : H.RATE[W.up.deep]) * dt);
    if (h.first >= 0) { const i = h.first; h.first = -1; if (W.st[i] <= ST.FALL) { h.acc--; lift(W, h, i); } }      // тронутый осколок прыгает первым
    if (h.acc >= 1 && h.left > 0 && W.tick % 2 === 0) {
      const few = W.rest[h.svc] <= CFG.HELP.FEW, r = ele ? 0.6 + h.t * 3.2 : radius(W, h), dep = ele || few ? 9 : H.DEPTH[W.up.deep], L = [], b0 = h.svc * W.PER;
      for (let i = b0; i < b0 + W.PER; i++) { if (W.st[i] > ST.FALL) continue; const d = Math.hypot(W.P[i * 3] - h.x, W.P[i * 3 + 2] - h.z); if (d > r && !few) continue; const b = W.st[i] === ST.FALL ? 0.01 : buried(W, i); if (b <= dep) L.push([d + b * 2.5, i]); }
      if (L.length) { L.sort((a, b) => a[0] - b[0]); h.idle = 0; for (let k = 0; k < L.length && h.acc >= 1 && h.left > 0; k++) { h.acc--; lift(W, h, L[k][1]); } } else h.idle += dt * 2;
      if (W.tick % 16 === 0) { h.hint = null; if (h.idle > 0.5 && !ele) { let bd = 1e9; for (let i = b0; i < b0 + W.PER; i++) if (W.st[i] === ST.REST) { const d = Math.hypot(W.P[i * 3] - h.x, W.P[i * 3 + 2] - h.z) + buried(W, i) * 6; if (d < bd) { bd = d; h.hint = i; } } } }
    }
    if (ele && (h.left <= 0 || h.t > 3.4 || (h.t > 1 && !W.rest[h.svc]))) release(W, h);
  } else { h.off += dt; if (h.off > (ele ? 0.7 : H.WAIT)) scatterHand(W, h); }
  // лишнее не копится: сверх меры сразу на полку
  if (h.held.length > H.HOLD * (ele ? 6 : 1)) { const cnt = {}; for (const m of h.held) if (m.arr) cnt[W.ty[m.i]] = (cnt[W.ty[m.i]] || 0) + 1; let bt = -1, bn = 1; for (const k in cnt) if (cnt[k] > bn) { bn = cnt[k]; bt = +k; } const m = h.held.find((m) => m.arr && (bt < 0 || W.ty[m.i] === bt)); if (m && h.calm <= 0) { drop(W, h, m); toShelf(W, m.i, 0); h.calm = CFG.SHELF.GAP * 2; } }
  h.calm -= dt; tryFuse(W, h);
}
function drop(W, h, m) { h.held.splice(h.held.indexOf(m), 1); W.mov.splice(W.mov.indexOf(m), 1); }
function release(W, h) { if (!h.on) return; h.on = false; h.off = 0; h.finger = null; }
function scatterHand(W, h) { let n = 0; for (const m of h.held.slice()) { drop(W, h, m); toShelf(W, m.i, n++ * CFG.SHELF.GAP); } h.dead = true; }

// ---------- сборка ----------
function tryFuse(W, h) {
  if (!h.held.length) return; const c = h.svc, by = {}; for (const m of h.held) if (m.arr) (by[W.ty[m.i]] = by[W.ty[m.i]] || []).push(m);
  for (let s = 0; s < W.shapes.length; s++) {
    const n = W.shapes[s].pieces, t0 = W.T0[s]; let any = false; for (let p = 0; p < n; p++) if (by[t0 + p]) { any = true; break; } if (!any) continue;
    for (; ;) {
      const L = W.part[c][s], k = L.length ? L[0] : -1, mask = k >= 0 ? W.slot[c][k].mask : 0; let own = true, mix = k >= 0; for (let p = 0; p < n; p++) { const q = by[t0 + p]; if (!q || !q.length) { own = false; if (!(mask >> p & 1)) mix = false; } }
      if (own) { const g = W.order[s].find((q) => W.slot[c][q].st === 0); const slot = g === undefined ? k : g; if (g === undefined && k < 0) return; job(W, h, s, slot, by, g === undefined); } else if (mix) job(W, h, s, k, by, true); else break;
    }
  }
}
function job(W, h, s, k, by, mix) {     // все куски вещи на руках: сойтись, вспыхнуть, улететь на место
  const c = h.svc, S = W.slot[c][k], n = W.shapes[s].pieces, t0 = W.T0[s], from = []; let shelf = false;
  for (let p = 0; p < n; p++) {
    let i; if (mix && (S.mask >> p & 1)) { i = S.id[p]; shelf = true; const q = W.mov.findIndex((m) => m.i === i); if (q >= 0) W.mov.splice(q, 1); } else { const m = by[t0 + p].shift(); i = m.i; drop(W, h, m); }
    W.st[i] = ST.FUSE; W.mv[i] = 1; from.push({ i, a: [W.P[i * 3], W.P[i * 3 + 1], W.P[i * 3 + 2]], q: [W.Q[i * 4], W.Q[i * 4 + 1], W.Q[i * 4 + 2], W.Q[i * 4 + 3]], s: W.S[i] });
  }
  if (mix) { const L = W.part[c][s]; L.splice(L.indexOf(k), 1); } S.st = 2; S.mask = 0; S.id = from.map((f) => f.i);
  let seat = 0; const busy = new Set(W.jobs.filter((j) => j.h === h && j.t < j.t2).map((j) => j.seat)); while (busy.has(seat)) seat++;
  const sh = W.shapes[s], flat = sh.name === 'plate' || sh.name === 'saucer' || sh.name === 'charger', T1 = shelf ? CFG.FUSE.FROMSHELF : CFG.FUSE.GATHER, g = W.pose[c * W.NS + k], j = { h, c, s, k, from, seat, flat, sc: Math.min(1, 0.27 / Math.max(sh.h, sh.r * 1.5)), t: 0, t1: T1, t2: T1 + CFG.FUSE.SNAP, P: [0, 0, 0], q: [0, 0, 0, 1], S: 1, to: g, ele: h.who === 'ele' };
  anchor(W, j); W.jobs.push(j); W.fused += n;
}
function anchor(W, j) {        // место сборки над рукой, лицом к игроку
  const h = j.h, C = W.cam, a = C.yaw, rx = Math.cos(a), rz = -Math.sin(a), n = j.seat, row = Math.floor(n / 5), u = [0, 1, -1, 2, -2][n % 5] * 0.21, up = (j.ele ? 0.52 : 0.3) + row * 0.24 - Math.abs(u) * 0.28; j.P = [h.x + rx * u, h.y + up, h.z + rz * u];
  const yaw = Math.atan2(C.x - j.P[0], C.z - j.P[2]), y = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]; j.q = j.flat ? qMul(y, qAxis(1, 0, 0, 1.05)) : qMul(y, qAxis(1, 0, 0, 0.18)); if (!j.flat) j.P[1] -= W.shapes[j.s].h * j.sc * 0.5;
}
function stepJob(W, j, dt) {
  j.t += dt; if (j.t < j.t2) anchor(W, j);
  if (j.t < j.t1) { const e = smooth(j.t / j.t1), sp = Math.sin(e * Math.PI) * 0.05; for (const f of j.from) { const b = piecePose(W, j.P, j.q, j.sc, f.i), a = f.a, q = qLerp(f.q, j.q, e), u = f.i % 7 - 3; W.P[f.i * 3] = a[0] + (b[0] - a[0]) * e + u * sp * 0.2; W.P[f.i * 3 + 1] = a[1] + (b[1] - a[1]) * e + sp * 2; W.P[f.i * 3 + 2] = a[2] + (b[2] - a[2]) * e; W.Q.set(q, f.i * 4); W.S[f.i] = f.s + (j.sc - f.s) * e; } return true; }
  if (!j.whole) { j.whole = true; for (const f of j.from) { W.st[f.i] = ST.DONE; W.mv[f.i] = 0; } W.ev.push({ e: 'fuse', svc: j.c, s: j.s, x: j.P[0], y: j.P[1], z: j.P[2], ele: j.ele, n: j.from.length }); }
  if (j.t < j.t2) { j.S = j.sc * (1 + 0.16 * Math.sin((j.t - j.t1) / CFG.FUSE.SNAP * Math.PI)); return true; }
  if (!j.T) { j.a = j.P.slice(); j.qa = j.q; const d = Math.hypot(j.to.p[0] - j.a[0], j.to.p[1] - j.a[1], j.to.p[2] - j.a[2]); j.T = CFG.FUSE.FLY + d * CFG.FUSE.FLYM; j.up = 0.12 + d * 0.13; const C = W.cam, ax = j.to.p[0] - j.a[0], az = j.to.p[2] - j.a[2], l2 = ax * ax + az * az || 1, u = clamp(((C.x - j.a[0]) * ax + (C.z - j.a[2]) * az) / l2, 0, 1); if (u > 0.08 && u < 0.97 && Math.hypot(j.a[0] + ax * u - C.x, j.a[2] + az * u - C.z) < 0.75) j.up += 0.95; }   // мимо головы, а не сквозь
  const t = clamp((j.t - j.t2) / j.T, 0, 1), e = t * t * (3 - 2 * t), l = 4 * t * (1 - t) * j.up; for (let k = 0; k < 3; k++) j.P[k] = j.a[k] + (j.to.p[k] - j.a[k]) * e + (k === 1 ? l : 0); j.q = qLerp(j.qa, j.to.q, smooth(t * 1.15)); j.S = j.sc + (1 - j.sc) * e;
  if (t < 1) return true; place(W, j.c, j.k, false); return false;
}
function place(W, c, k, quiet) {
  const nm = W.SL[k].name; W.done[c * W.NS + k] = 1; W.items++; W.svcItems[c]++; const v = CFG.COIN[nm], r = W.SL[k].row, full = --W.rowLeft[c * 6 + r] === 0; if (!quiet) { W.coins += v; W.ev.push({ e: 'place', svc: c, k, s: W.SL[k].h, coin: v, p: W.pose[c * W.NS + k].p }); if (full) { W.coins += CFG.COIN.ROW; W.ev.push({ e: 'row', svc: c, r, coin: CFG.COIN.ROW, last: W.svcItems[c] === W.NS }); } }
  if (W.svcItems[c] === W.NS && !W.svcDone[c]) { W.svcDone[c] = 1; if (!quiet) { W.coins += CFG.COIN.SVC; W.ev.push({ e: 'service', svc: c, coin: CFG.COIN.SVC }); } }
  if (W.items === W.itemsAll && !W.over) { W.over = true; if (!quiet) W.ev.push({ e: 'all' }); }
}

// ---------- камера и пальцы ----------
function setView(W, asp, lift) { W.view.asp = asp; W.view.lift = lift; W.view.fov = asp < 0.62 ? CFG.CAM.FOV : clamp(CFG.CAM.FOV - (asp - 0.62) * 24, 56, CFG.CAM.FOV); }
function rayDir(W, nx, ny) { const C = W.cam, t = Math.tan(W.view.fov * Math.PI / 360), x = nx * t * W.view.asp, y = ny * t, cp = Math.cos(C.pitch), sp = Math.sin(C.pitch), cy = Math.cos(C.yaw), sy = Math.sin(C.yaw), Y = y * cp + sp, Z = y * sp - cp, l = 1 / Math.hypot(x, Y, Z); return [(x * cy + Z * sy) * l, Y * l, (-x * sy + Z * cy) * l]; }
function project(W, x, y, z) { const C = W.cam, t = Math.tan(W.view.fov * Math.PI / 360), dx = x - C.x, dy = y - C.y, dz = z - C.z, cy = Math.cos(C.yaw), sy = Math.sin(C.yaw), X = dx * cy - dz * sy, Z = dx * sy + dz * cy, cp = Math.cos(C.pitch), sp = Math.sin(C.pitch), Y = dy * cp + Z * sp, D = dy * sp - Z * cp; return D > 0.05 ? [X / (D * t * W.view.asp), Y / (D * t), D] : null; }
function cast(W, nx, ny) {      // во что упёрся палец: куча, слон, стена
  const C = W.cam, d = rayDir(W, nx, ny), E = W.layout.elephant, rm = W.layout.room; for (let t = 0.3; t < 9; t += 0.035) {
    const x = C.x + d[0] * t, y = C.y + d[1] * t, z = C.z + d[2] * t; if (x < rm.x[0] + 0.02 || x > rm.x[1] - 0.02 || z < rm.z[0] + 0.02 || z > rm.z[1] - 0.02) return { k: 'wall', x, y, z, t };
    if (y < E.h && Math.hypot(x - E.p[0], z - E.p[1]) < E.r * (1 - 0.35 * y / E.h)) return { k: 'ele', x, y, z, t }; const c = cellAt(W, x, z); if (W.solid[c] && y < 2.5 && (Math.abs(x) > 2.6 || Math.abs(z) > 3)) return { k: 'wall', x, y, z, t }; if (y <= W.Hg[c]) return { k: 'pile', x, y: W.Hg[c], z, t };
  } return { k: 'wall', x: C.x, y: C.y, z: C.z, t: 9 };
}
function floorPoint(W, nx, ny) { const g = cast(W, nx, ny), rm = W.layout.room; let x = g.x, z = g.z; if (g.k !== 'pile') { const c = W.cam, l = Math.hypot(x - c.x, z - c.z) || 1; for (let k = 0; k < 40 && W.solid[cellAt(W, x, z)]; k++) { x -= (x - c.x) / l * 0.04; z -= (z - c.z) / l * 0.04; } } return [clamp(x, rm.x[0] + 0.1, rm.x[1] - 0.1), clamp(z, rm.z[0] + 0.1, rm.z[1] - 0.1)]; }
function pointerDown(W, id, nx, ny) {
  const g = cast(W, nx, ny), f = { id, nx, ny, x0: nx, y0: ny, t0: W.t, mode: 'look', moved: 0, hand: null, vx: 0, vy: 0, g }; W.fingers.set(id, f); W.cam.wy = W.cam.wp = 0; if (W.over) return f;
  const [hit, far] = seen(W, nx, ny), top = hit >= 0 && far < g.t + (g.k === 'pile' ? 0.4 : 0.1); if (top) { const d = rayDir(W, nx, ny); g.k = 'pile'; g.x = W.cam.x + d[0] * far; g.y = W.cam.y + d[1] * far; g.z = W.cam.z + d[2] * far; }      // видно осколок — берём именно его; за креслом или слоном он не в счёт
  if (g.k === 'ele' && g.y < 0.4 && pickSvc(W, g.x, g.z, 0.17) >= 0) g.k = 'pile';      // осколок у самых лап важнее, чем погладить
  if (g.k === 'ele') { f.mode = 'ele'; return f; }
  if (g.k === 'pile') {
    const d = Math.hypot(g.x - W.cam.x, g.z - W.cam.z), i = top ? hit : pickSvc(W, g.x, g.z, 0.13 + d * 0.06); let k = i; if (k < 0) k = pickSvc(W, g.x, g.z, 0.5);
    if (k >= 0) { const c = W.svc[k], old = W.hands.find((h) => !h.on && !h.dead && h.svc === c && h.who === 'you'); let h = old; if (old) { old.on = true; old.off = 0; old.acc = CFG.HAND.SNAP; } else h = makeHand(W, c, g.x, g.z, 'you'); h.tx = g.x; h.tz = g.z; h.finger = f; h.first = top ? hit : -1; f.mode = 'hand'; f.hand = h; W.ev.push({ e: 'pick', svc: c, i: k, x: g.x, y: g.y, z: g.z }); }
  } return f;
}
function pointerMove(W, id, nx, ny) {
  const f = W.fingers.get(id); if (!f) return; const dx = nx - f.nx, dy = ny - f.ny; f.moved += Math.hypot(dx * W.view.asp, dy); f.nx = nx; f.ny = ny;
  if (f.mode === 'look' || f.mode === 'ele') { const t = W.view.fov * Math.PI / 360, C = W.cam; if (f.mode === 'ele' && f.moved > 0.05) f.mode = 'look'; if (f.mode === 'look') { C.yaw += dx * Math.atan(Math.tan(t) * W.view.asp) * 1.25; C.pitch = clamp(C.pitch - dy * t * 1.1, CFG.CAM.LIM[0] * Math.PI / 180, CFG.CAM.LIM[1] * Math.PI / 180); f.ax = (f.ax || 0) + dx * Math.atan(Math.tan(t) * W.view.asp) * 1.25; f.ay = (f.ay || 0) - dy * t * 1.1; } }
}
function pointerUp(W, id) {
  const f = W.fingers.get(id); if (!f) return; W.fingers.delete(id); const tap = W.t - f.t0 < 0.3 && f.moved < 0.035;
  if (f.mode === 'hand' && f.hand) release(W, f.hand);
  if (f.mode === 'ele' && tap) W.ev.push({ e: 'pet' });
  if (f.mode === 'look') { if (tap) { const g = f.g, w = W.layout.walk, d = Math.hypot(g.x - W.cam.x, g.z - W.cam.z) || 1, k = Math.max(0, d - 1.45) / d; W.cam.go = [clamp(W.cam.x + (g.x - W.cam.x) * k, w.x[0], w.x[1]), clamp(W.cam.z + (g.z - W.cam.z) * k, w.z[0], w.z[1])]; } else { W.cam.wy = clamp(f.vx, -5, 5); W.cam.wp = clamp(f.vy, -3, 3); } }
}
function stepCam(W, dt) {
  const C = W.cam, K = CFG.CAM, w = W.layout.walk, D = Math.PI / 180; C.px = C.x; C.pz = C.z; C.pyaw = C.yaw; C.ppitch = C.pitch; let turn = 0, gx = 0, gz = 0, n = 0, ny = 0, look = false;
  for (const f of W.fingers.values()) {
    if (f.mode === 'look') { look = true; const k = 1 - Math.exp(-dt * 18); f.vx += ((f.ax || 0) / dt - f.vx) * k; f.vy += ((f.ay || 0) / dt - f.vy) * k; f.ax = f.ay = 0; }
    if (f.mode !== 'hand') continue; const e = clamp((Math.abs(f.nx) - K.DEAD) / (1 - K.DEAD), 0, 1); turn -= Math.sign(f.nx) * Math.pow(e, 1.25); const h = f.hand, dx = h.tx - C.x, dz = h.tz - C.z, d = Math.hypot(dx, dz) || 1, go = d > K.FAR ? clamp((d - K.FAR) / 0.8, 0, 1) : d < K.NEAR ? -clamp((K.NEAR - d) / 0.22, 0, 1) * 0.6 : 0; gx += dx / d * go; gz += dz / d * go; ny += f.ny; n++;
  }
  if (n) { turn /= n; gx /= n; gz /= n; ny /= n; const p = (K.PITCH[0] + (K.PITCH[1] - K.PITCH[0]) * smooth((ny + 0.95) / 0.85)) * D; C.pitch += (p - C.pitch) * (1 - Math.exp(-dt * 1.9)); C.go = null; }
  const kb = W.keys; if (kb.f || kb.s) { gx += -Math.sin(C.yaw) * kb.f + Math.cos(C.yaw) * kb.s; gz += -Math.cos(C.yaw) * kb.f - Math.sin(C.yaw) * kb.s; C.go = null; } if (kb.t) turn += kb.t;
  if (C.go && !n) { const dx = C.go[0] - C.x, dz = C.go[1] - C.z, d = Math.hypot(dx, dz); if (d < 0.04) C.go = null; else { const s = Math.min(1.3, d * 2.4); gx = dx / d * s; gz = dz / d * s; } }
  const k = 1 - Math.exp(-dt * K.ACC); C.vx += (gx * K.WALK - C.vx) * k; C.vz += (gz * K.WALK - C.vz) * k; C.x = clamp(C.x + C.vx * dt, w.x[0], w.x[1]); C.z = clamp(C.z + C.vz * dt, w.z[0], w.z[1]);
  C.tr = (C.tr || 0) + (turn * K.TURN - (C.tr || 0)) * k; C.yaw += C.tr * dt; if (!look) { C.yaw += C.wy * dt; C.pitch = clamp(C.pitch + C.wp * dt, K.LIM[0] * D, K.LIM[1] * D); const f = Math.exp(-dt * 4.5); C.wy *= f; C.wp *= f; }
}

// ---------- слон ----------
function inhaleSvc(W) { const live = W.hands.find((h) => h.on && h.who === 'you' && W.rest[h.svc] > 8); if (live) return live.svc; let b = -1, n = 1e9, m = -1, x = 0; for (let c = 0; c < CFG.SVC; c++) { const r = W.rest[c]; if (r >= 20 && r < n) { n = r; b = c; } if (r > x) { x = r; m = c; } } return b < 0 ? m : b; }     // без подсказки руки слон тянет тот узор, которому меньше всего до полного шкафа
function inhale(W) {            // вдох: осколки одного узора со всей лавки текут к хоботу
  if (W.ele.on || W.ele.cd > 0 || !W.restAll) return false; const c = inhaleSvc(W); if (c < 0) return false; const E = W.layout.elephant, t = CFG.ELE.TIP, h = makeHand(W, c, E.p[0] + t[0], E.p[1] + t[2], 'ele'); h.y = t[1]; W.ele.on = true; W.ele.svc = c; W.ele.used++; W.ele.cd = CFG.ELE.CD; W.ev.push({ e: 'inhale', svc: c }); return true;
}
function buy(W, id) { const l = W.up[id]; if (l === undefined || l >= CFG.COST.length || W.coins < CFG.COST[l]) return false; W.coins -= CFG.COST[l]; W.up[id]++; if (id === 'ele') W.ele.cd = Math.min(W.ele.cd, 6); W.ev.push({ e: 'buy', id, l: l + 1 }); return true; }

// ---------- такт ----------
function step(W) {
  const dt = CFG.TICK; W.t += dt; W.tick++; if (!W.over) W.played += dt; for (const m of W.mov) { const k = m.i * 3; W.P0[k] = W.P[k]; W.P0[k + 1] = W.P[k + 1]; W.P0[k + 2] = W.P[k + 2]; } for (const j of W.jobs) for (const f of j.from) { const k = f.i * 3; W.P0[k] = W.P[k]; W.P0[k + 1] = W.P[k + 1]; W.P0[k + 2] = W.P[k + 2]; }
  stepCam(W, dt); if (W.ele.cd > 0 && !W.ele.on) W.ele.cd = Math.max(0, W.ele.cd - dt);
  for (const h of W.hands) stepHand(W, h, dt); if (W.hands.some((h) => h.dead)) { if (W.hands.some((h) => h.dead && h.who === 'ele')) W.ele.on = false; W.hands = W.hands.filter((h) => !h.dead); }
  stepMov(W, dt); for (let k = W.jobs.length - 1; k >= 0; k--) if (!stepJob(W, W.jobs[k], dt)) W.jobs.splice(k, 1);
  if (W.dirty.size) { let n = 12; for (const [i, e] of W.dirty) if (e[0] <= W.t && W.st[i] !== ST.FALL) { W.dirty.delete(i); if (W.st[i] === ST.REST && (e[1] || !steady(W, i))) { settle(W, i, e[1]); n -= 4; } if (--n <= 0) break; } }      // за такт — дюжина проверок или три укладки: слабый телефон не должен дёрнуть кадр
  // самые последние в лавке приходят сами
  if (W.restAll && W.restAll <= CFG.HELP.ALL && W.tick % 50 === 0 && !W.ele.on) { for (let i = 0; i < W.N; i++) if (W.st[i] === ST.REST) { remove(W, i); W.st[i] = ST.REST; W.rest[W.svc[i]]--; W.restAll--; W.ev.push({ e: 'lift', i, svc: W.svc[i], x: W.P[i * 3], y: W.P[i * 3 + 1], z: W.P[i * 3 + 2], ele: true }); toShelf(W, i, 0); break; } }
  shelfFuse(W);
}
function stepMov(W, dt) {
  const L = W.mov; for (let n = L.length - 1; n >= 0; n--) {
    const m = L[n], i = m.i, k = i * 3; m.t += dt;
    if (m.k === 'fall') {
      const t = Math.min(m.t, m.T), u = t / m.T; W.P[k] = m.a[0] + (m.b[0] - m.a[0]) * u; W.P[k + 2] = m.a[2] + (m.b[2] - m.a[2]) * u; W.P[k + 1] = u >= 1 ? m.b[1] : Math.max(m.b[1], m.a[1] + m.vy * t - CFG.G * t * t / 2); W.Q.set(qLerp(m.q0, m.q1, smooth(u)), i * 4);
      if (m.t >= m.T) { const v = m.hit * 0.24; if (!m.bounce) W.ev.push({ e: 'land', i, v: m.hit, x: m.b[0], z: m.b[2] }); if (v > 0.14 && m.bounce < 2) { m.bounce++; m.a = m.b; m.q0 = m.q1; m.vy = v; m.hit = v; m.T = 2 * v / CFG.G; m.t = 0; } else { W.st[i] = ST.REST; W.mv[i] = 0; W.P[k] = m.b[0]; W.P[k + 1] = m.b[1]; W.P[k + 2] = m.b[2]; W.Q.set(m.q1, i * 4); L.splice(n, 1); } }
    } else if (m.k === 'held') {
      const h = m.h, g = swarm(W, h, m), ele = h.who === 'ele', w = ele ? 5 + m.t * 9 : 9 + Math.min(1, m.t * 3) * 9, z = 2 * 0.82 * w, v = m.v; let d = 0; for (let a = 0; a < 3; a++) { const e = g[a] - W.P[k + a]; d += e * e; v[a] += (e * w * w - v[a] * z) * dt; } const sp = Math.hypot(v[0], v[1], v[2]), lim = ele ? 6.5 : 9; if (sp > lim) for (let a = 0; a < 3; a++) v[a] *= lim / sp;
      for (let a = 0; a < 3; a++) W.P[k + a] += v[a] * dt; const f = Math.exp(-dt * 3); for (let a = 0; a < 3; a++) m.w[a] = m.w[a] * f + (a === 1 ? 1.6 : 0.5) * (1 - f); spin(W, i, m.w, dt); const s = ele ? 0.7 : CFG.HAND.SCALE; W.S[i] += (s - W.S[i]) * (1 - Math.exp(-dt * 8));
      if (!m.arr && (d < 0.03 || (!ele && m.t > 0.6))) { m.arr = true; W.ev.push({ e: 'arrive', i, svc: W.svc[i], n: h.held.length }); }
    } else if (m.k === 'shelf') {
      if (m.t < 0) { spin(W, i, [0.5, 1.6, 0.5], dt); continue; } const t = clamp(m.t / m.T, 0, 1), e = smooth(t), l = 4 * t * (1 - t) * m.up; for (let a = 0; a < 3; a++) W.P[k + a] = m.a[a] + (m.b[a] - m.a[a]) * e + (a === 1 ? l : 0); W.Q.set(qLerp(m.q0, m.q1, smooth(t * 1.1)), i * 4); W.S[i] = m.s0 + (1 - m.s0) * e;
      if (t >= 1) { W.st[i] = ST.SHELF; W.mv[i] = 0; W.S[i] = 1; L.splice(n, 1); W.ev.push({ e: 'shelf', i }); }
    }
  }
}
function spin(W, i, w, dt) { const q = i * 4, x = W.Q[q], y = W.Q[q + 1], z = W.Q[q + 2], s = W.Q[q + 3], h = dt / 2; let a = x + (w[0] * s + w[1] * z - w[2] * y) * h, b = y + (w[1] * s + w[2] * x - w[0] * z) * h, c = z + (w[2] * s + w[0] * y - w[1] * x) * h, d = s - (w[0] * x + w[1] * y + w[2] * z) * h; const l = 1 / Math.hypot(a, b, c, d); W.Q[q] = a * l; W.Q[q + 1] = b * l; W.Q[q + 2] = c * l; W.Q[q + 3] = d * l; }
function shelfFuse(W) {         // вещь доехала до полки целиком по частям: склеить на месте
  if (W.tick % 6) return; for (let c = 0; c < CFG.SVC; c++) for (let s = 0; s < W.shapes.length; s++) for (const k of W.part[c][s].slice()) { const S = W.slot[c][k], n = W.shapes[s].pieces; if (S.mask !== (1 << n) - 1 || S.id.some((i) => W.st[i] !== ST.SHELF)) continue; W.part[c][s].splice(W.part[c][s].indexOf(k), 1); S.st = 2; for (const i of S.id) W.st[i] = ST.DONE; W.fused += n; const g = W.pose[c * W.NS + k]; W.ev.push({ e: 'fuse', svc: c, s, x: g.p[0], y: g.p[1], z: g.p[2], n, shelf: true }); place(W, c, k, false); }
}

// ---------- сейв: что собрано, осколки на полках, монеты и где лежат сдвинутые осколки ----------
function packPose(W) {         // 16 байт на сдвинутый осколок: номер, место с шагом 0,1 мм, поворот
  const L = []; for (let i = 0; i < W.N; i++) if (W.st[i] <= ST.FALL && W.gone[i]) L.push(i); const a = new Uint16Array(L.length * 8), b = new Uint8Array(a.buffer); let o = 0, s = '';
  for (const i of L) { const k = i * 3, q = W.mov.length && W.st[i] === ST.FALL ? W.mov.find((m) => m.i === i).q1 : quat(W, i); a[o] = i; a[o + 1] = (W.F[k] - W.x0) * 9000 + 0.5; a[o + 2] = (W.F[k + 1] + 0.1) * 9000 + 0.5; a[o + 3] = (W.F[k + 2] - W.z0) * 9000 + 0.5; for (let c = 0; c < 4; c++) a[o + 4 + c] = q[c] * 32000 + 32768.5; o += 8; }
  for (let k = 0; k < b.length; k += 8190) s += btoa(String.fromCharCode.apply(null, b.subarray(k, k + 8190))); return s;
}
function readPose(W, s) {      // null — позы не от этой кучи или битые: тогда уцелевшее укладывается заново
  if (!s || s.sum !== W.sum || typeof s.pose !== 'string') return null; try {
    const t = atob(s.pose), b = new Uint8Array(t.length); if (t.length % 16) return null; for (let k = 0; k < b.length; k++) b[k] = t.charCodeAt(k); const a = new Uint16Array(b.buffer), o = [];
    for (let k = 0; k < a.length; k += 8) { const q = [0, 1, 2, 3].map((c) => (a[k + 4 + c] - 32768) / 32000), l = Math.hypot(q[0], q[1], q[2], q[3]); if (a[k] >= W.N || Math.abs(l - 1) > 0.02) return null; o.push([a[k], a[k + 1] / 9000 + W.x0, a[k + 2] / 9000 - 0.1, a[k + 3] / 9000 + W.z0, q.map((v) => v / l)]); } return o;
  } catch (e) { return null; }
}
function snapshot(W) {
  const b = new Uint8Array(Math.ceil(W.N / 8)); for (let i = 0; i < W.N; i++) if (W.st[i] > ST.FALL) b[i >> 3] |= 1 << (i & 7);
  const d = []; for (let c = 0; c < CFG.SVC; c++) for (let s = 0; s < W.shapes.length; s++) { let n = 0; for (const k of W.order[s]) if (W.slot[c][k].st === 2) n++; d.push(n); } let str = ''; for (const v of b) str += v.toString(16).padStart(2, '0');
  return { v: 1, n: W.N, seed: W.seed, got: str, d, coins: W.coins, up: { ...W.up }, played: Math.round(W.played), used: W.ele.used, cd: Math.round(W.ele.cd), cam: [W.cam.x, W.cam.z, W.cam.yaw].map((v) => +v.toFixed(3)), skin: W.skin, sum: W.sum, pose: packPose(W), due: [...W.dirty.keys()] };
}
function restore(W, s) {
  if (!s || s.v !== 1 || s.n !== W.N || s.got.length !== Math.ceil(W.N / 8) * 2) return false; const got = (i) => parseInt(s.got.substr((i >> 3) * 2, 2), 16) >> (i & 7) & 1, tk = {};
  const pose = readPose(W, s), near0 = new Set();
  for (let i = 0; i < W.N; i++) if (got(i)) { if (!pose) { const [up, , by] = stack(W, i); for (const j of up) near0.add(j); for (const j of by) near0.add(j); } remove(W, i); W.rest[W.svc[i]]--; W.restAll--; const k = W.svc[i] + ':' + W.ty[i]; (tk[k] = tk[k] || []).push(i); }
  let q = 0; for (let c = 0; c < CFG.SVC; c++) for (let h = 0; h < W.shapes.length; h++) { const n = s.d[q++], P = W.shapes[h].pieces; for (let j = 0; j < n; j++) { const k = W.order[h][j], S = W.slot[c][k]; S.st = 2; for (let p = 0; p < P; p++) { const i = (tk[c + ':' + (W.T0[h] + p)] || []).pop(); if (i === undefined) continue; S.id[p] = i; W.st[i] = ST.DONE; } W.fused += P; place(W, c, k, true); } }
  for (const k in tk) for (const i of tk[k]) { const c = W.svc[i], sl = shelfSlot(W, c, i); if (sl < 0) continue; const g = W.pose[c * W.NS + sl], b = piecePose(W, g.p, g.q, 1, i); W.P.set(b, i * 3); W.Q.set(g.q, i * 4); W.st[i] = ST.SHELF; W.S[i] = 1; }
  if (pose) { for (const [i, x, y, z, q] of pose) { if (W.st[i] !== ST.REST) continue; remove(W, i); W.F[i * 3] = x; W.F[i * 3 + 1] = y; W.F[i * 3 + 2] = z; W.P.set(W.F.subarray(i * 3, i * 3 + 3), i * 3); W.Q.set(q, i * 4); orient(W, i); insert(W, i); W.gone[i] = 1; } W.mov.length = 0; for (const i of s.due || []) if (W.st[i] === ST.REST) nudge(W, i, 0.1); }
  else {      // поз нет: то, что лежало на собранном, оседает снизу вверх, дальше — только задетые
    let L = [...near0].filter((i) => W.st[i] === ST.REST); for (let r = 0; r < 4 && L.length; r++) { L.sort((a, b) => W.F[a * 3 + 1] - W.F[b * 3 + 1]); for (const i of L) { W.dirty.delete(i); if (steady(W, i)) continue; settle(W, i, 0); const m = W.mov.pop(); W.P.set(m.b, i * 3); W.Q.set(m.q1, i * 4); W.st[i] = ST.REST; W.mv[i] = 0; } L = [...W.dirty.keys()]; } W.dirty.clear(); W.mov.length = 0;
  }
  W.coins = s.coins; Object.assign(W.up, s.up); W.played = s.played || 0; W.ele.used = s.used || 0; W.ele.cd = s.cd === undefined ? CFG.ELE.CD : s.cd; if (s.cam) { W.cam.x = s.cam[0]; W.cam.z = s.cam[1]; W.cam.yaw = s.cam[2]; } if (s.skin) W.skin = s.skin; W.P0.set(W.P); W.ev.length = 0; return true;
}
// состояние «собрано столько-то»: для проверок и чита. part(c) — доля готовых вещей сервиза 0…1
function fakeSave(W, part) {
  const s = snapshot(W), b = new Uint8Array(Math.ceil(W.N / 8)); s.d = []; let coins = 0; for (let c = 0; c < CFG.SVC; c++) for (let h = 0; h < W.shapes.length; h++) { const n = Math.round(W.order[h].length * clamp(part(c), 0, 1)); s.d.push(n); coins += n * CFG.COIN[W.shapes[h].name]; for (let j = 0; j < n; j++) { const k = W.order[h][j]; for (let p = 0; p < W.shapes[h].pieces; p++) { const i = c * W.PER + W.off[k] + p; b[i >> 3] |= 1 << (i & 7); } } }
  s.got = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join(''); s.coins = coins; s.cam = null; delete s.pose; return s;
}
/* КОНЕЦ ЯДРА */

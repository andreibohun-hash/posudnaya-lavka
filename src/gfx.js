'use strict';
/* Картинка: осколки и посуда экземплярами из одной общей сетки, позы — упакованные uvec4, карта высот кучи, швы, призраки, искры.
   makeGfx(THREE, canvas, W, D) → { render(alpha, dt), resize(), on(event), … }. Правил игры здесь нет. */
window.makeRenderer = function (THREE, canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false }); renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = true; renderer.setClearColor(0x05070c, 1); renderer.info.autoReset = false; return renderer;
};
window.makeGfx = function (THREE, renderer, W0, D) {
  const S = window.SHADERS, L = window.LIGHT, G3 = THREE.GLSL3; let W = W0;
  const gl = renderer.getContext(), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(78, 1, 0.06, 40); cam.rotation.order = 'YXZ'; scene.matrixWorldAutoUpdate = true;
  const M = D.meta, V = M.verts, bin = D.bin, NT = W.types.length, NS = W.NS, SVC = 12;
  const pos = new Float32Array(bin, 0, V * 3), uv = new Float32Array(bin, V * 12, V * 2), nor = new Int8Array(bin, V * 20, V * 4), raw = new Uint16Array(bin, V * 24, M.index), idx = new Uint16Array(M.index);
  const all = []; for (const s of M.shapes) all.push(...s.geo, ...s.lod, s.seam, s.seamf, s.whole, s.far); for (const g of all) for (let k = g.i; k < g.i + g.c; k++) idx[k] = raw[k] + g.v;
  const A = { position: new THREE.BufferAttribute(pos, 3), uv: new THREE.BufferAttribute(uv, 2), aN: new THREE.BufferAttribute(nor, 4, false) }, IDX = new THREE.BufferAttribute(idx, 1);

  // ---------- узоры: массив 12 слоёв, напрямую в видеопамять ----------
  const skins = new THREE.DataArrayTexture(null, 1, 1, 1);
  function loadSkins() {
    const size = D.skins[0].naturalWidth || D.skins[0].width, lv = Math.log2(size) + 1, t = gl.createTexture(); renderer.state.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, lv, gl.SRGB8_ALPHA8, size, size, SVC); D.skins.forEach((im, k) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, im)); gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    const p = renderer.properties.get(skins); p.__webglTexture = t; p.__webglInit = true; p.__version = skins.version; renderer.state.reset();
  }
  loadSkins();

  // ---------- материалы ----------
  const col = D.svc.map((s) => { const c = s.col.map((v) => Math.pow(v / 255, 2.2)), m = Math.max(...c, 0.02); return new THREE.Vector3(...c.map((v) => v / m)); });
  for (const k of ['uHTex', 'uHBox', 'uHMax', 'uHOn']) if (!L.uniforms[k]) L.uniforms[k] = { value: null }; L.uniforms.uHBox.value = new THREE.Vector4(-3, -3.4, 1 / 6, 1 / 6.8); L.uniforms.uHMax.value = 0.75; L.uniforms.uHOn.value = 1;      // карта высот кучи общая с полом комнаты
  const U = Object.assign({}, L.uniforms, {
    uSvc: { value: skins }, uDim: { value: 0 }, uT: { value: 0 }, uJolt: { value: 0 }, uCol: { value: col }, uGold: { value: [1, 1, 1, 0, 1, 0.8, 1, 0, 0, 1, 0, 0] },
    uKeyA: { value: new THREE.Vector4(0, 2.1, -3.6, 1) }, uKeyB: { value: new THREE.Vector4(0, 2.6, -0.2, 1) }, uKeyMix: { value: 0 }, uHand: { value: [new THREE.Vector4(0, -9, 0, 0), new THREE.Vector4(0, -9, 0, 0)] }, uRing: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] }, uHandCol: { value: new THREE.Vector3(1.0, 0.70, 0.40) },
  });
  const HEAD = 'precision highp float; precision highp int; precision highp sampler3D;\n', mat = (vs, fs, o = {}) => new THREE.RawShaderMaterial(Object.assign({ glslVersion: G3, vertexShader: HEAD + L.glsl + vs, fragmentShader: HEAD + L.glsl + fs, uniforms: U }, o));
  const mShard = mat(S.VS, S.FS), mGold = mat(S.VS, S.FS_GOLD), mGhost = mat(S.VS, S.FS_GHOST, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }), mHigh = mat(S.VS_H, S.FS_H, { side: THREE.DoubleSide });
  const mSpark = mat(S.VS_SPARK, S.FS_SPARK, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });

  // ---------- пулы экземпляров ----------
  const pools = []; function pool(cap, sc) { const a = new Uint32Array(cap * 8), p = { a, f: new Float32Array(a.buffer), ib: new THREE.InstancedInterleavedBuffer(a, 8, 1), used: 0, cap, reg: [], sc }; p.ib.setUsage(THREE.DynamicDrawUsage); pools.push(p); return p; }
  function region(p, g, cap, m, order) {
    const geo = new THREE.InstancedBufferGeometry(); for (const k in A) geo.setAttribute(k, A[k]); geo.setIndex(IDX); geo.setDrawRange(g.i, g.c); geo.setAttribute('iA', new THREE.InterleavedBufferAttribute(p.ib, 4, p.used * 8)); geo.setAttribute('iB', new THREE.InterleavedBufferAttribute(p.ib, 4, p.used * 8 + 4)); geo.instanceCount = 0; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 99);
    const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = order; mesh.visible = false; p.sc.add(mesh); const r = { start: p.used, cap, n: 0, mesh, geo, tri: g.c / 3 }; p.used += cap; p.reg.push(r); if (p.used > p.cap) throw new Error('пул мал'); return r;
  }
  const cnt = W.shapes.map((s, h) => W.order[h].length * SVC), sceneH = new THREE.Scene(), nearCap = (n) => Math.min(n, Math.ceil(n * 0.5) + 6);
  let need = 0; W.types.forEach((t) => { need += cnt[t.h] + nearCap(cnt[t.h]); }); const pSh = pool(need, scene), pIt = pool(cnt.reduce((a, b) => a + b * 4 + 2 * (b + SVC), 0) + 600, scene), pGh = pool(cnt.reduce((a, b) => a + b, 0), scene), pH = pool(W.N, sceneH);
  const rNear = W.types.map((t) => region(pSh, M.shapes[t.h].geo[t.p], nearCap(cnt[t.h]), mShard, 1)), rFar = W.types.map((t) => region(pSh, M.shapes[t.h].lod[t.p], cnt[t.h], mShard, 1)), rH = W.types.map((t) => region(pH, M.shapes[t.h].lod[t.p], cnt[t.h], mHigh, 0));
  const rWh = M.shapes.map((s, h) => region(pIt, s.whole, cnt[h] + SVC + 12, mShard, 2)), rFw = M.shapes.map((s, h) => region(pIt, s.far, cnt[h] + SVC + 12, mShard, 2)), rSe = M.shapes.map((s, h) => region(pIt, s.seam, cnt[h] + 12, mGold, 3)), rSf = M.shapes.map((s, h) => region(pIt, s.seamf, cnt[h] + 12, mGold, 3)), rGh = M.shapes.map((s, h) => region(pGh, s.far, cnt[h], mGhost, 20));
  const begin = (p) => { for (const r of p.reg) r.n = 0; }, end = (p) => { let any = false; for (const r of p.reg) { r.geo.instanceCount = r.n; r.mesh.visible = r.n > 0; any = any || r.n > 0; } p.ib.needsUpdate = true; return any; };
  const s16 = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767) & 0xffff, u8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  function put(p, r, x, y, z, s, layer, q0, q1, k) { if (r.n >= r.cap) return false; const o = (r.start + r.n++) * 8; p.f[o] = x; p.f[o + 1] = y; p.f[o + 2] = z; p.a[o + 3] = (Math.min(65535, Math.round(s * 16384)) | layer << 16) >>> 0; p.a[o + 4] = q0; p.a[o + 5] = q1; p.a[o + 6] = k; return true; }
  const pq = (a, o, half) => half ? (s16(a[o + 2]) | s16(a[o + 3]) << 16) >>> 0 : (s16(a[o]) | s16(a[o + 1]) << 16) >>> 0, pk = (x, y, z, w) => (u8(x) | u8(y) << 8 | u8(z) << 16 | u8(w) << 24) >>> 0;
  // упакованный поворот покоящихся осколков считается один раз
  let Q0 = new Uint32Array(W.N), Q1 = new Uint32Array(W.N), flash = new Float32Array(W.N); const slotQ = []; function repack() { Q0 = new Uint32Array(W.N); Q1 = new Uint32Array(W.N); flash = new Float32Array(W.N); for (let i = 0; i < W.N; i++) { Q0[i] = pq(W.Q, i * 4, 0); Q1[i] = pq(W.Q, i * 4, 1); } slotQ.length = 0; for (const p of W.pose) slotQ.push([pq(p.q, 0, 0), pq(p.q, 0, 1)]); } repack();

  // ---------- карта высот кучи: вид сверху, перерисовывается только тронутый прямоугольник ----------
  const HW = 768, HH = 870, rt = new THREE.WebGLRenderTarget(HW, HH, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: true }); U.uHTex.value = rt.texture;
  const camH = new THREE.Camera(); camH.matrixAutoUpdate = false; camH.projectionMatrix.set(2 / 6, 0, 0, 0, 0, 0, 2 / 6.8, 0, 0, -2, 0, 1, 0, 0, 0, 1); camH.projectionMatrixInverse.copy(camH.projectionMatrix).invert(); camH.matrixWorldInverse.identity(); camH.matrixWorldAutoUpdate = false;
  let box = [-3, -3.4, 3, 3.4], lastRev = -1, hWait = 0; const wasIn = new Uint8Array(W.N), hx = new Float32Array(W.N), hz = new Float32Array(W.N), hy = new Float32Array(W.N); const grow = (x, z, r) => { box[0] = Math.min(box[0], x - r); box[1] = Math.min(box[1], z - r); box[2] = Math.max(box[2], x + r); box[3] = Math.max(box[3], z + r); };
  function heights(dt) {
    hWait -= dt; if (hWait > 0) return; for (let i = 0; i < W.N; i++) { const inn = W.st[i] <= 1 ? 1 : 0, k = i * 3; if (!inn && !wasIn[i]) continue; const r = W.types[W.ty[i]].r + 0.01; if (inn !== wasIn[i]) { if (wasIn[i]) grow(hx[i], hz[i], r); if (inn) grow(W.P[k], W.P[k + 2], r); } else if (Math.abs(hy[i] - W.P[k + 1]) > 0.002 || Math.abs(hx[i] - W.P[k]) > 0.002 || Math.abs(hz[i] - W.P[k + 2]) > 0.002) { grow(hx[i], hz[i], r); grow(W.P[k], W.P[k + 2], r); } else continue; wasIn[i] = inn; hx[i] = W.P[k]; hy[i] = W.P[k + 1]; hz[i] = W.P[k + 2]; }
    if (box[2] < box[0]) return; hWait = 0.03; const x0 = Math.max(0, Math.floor((box[0] + 3) / 6 * HW) - 1), x1 = Math.min(HW, Math.ceil((box[2] + 3) / 6 * HW) + 1), z0 = Math.max(0, Math.floor((box[1] + 3.4) / 6.8 * HH) - 1), z1 = Math.min(HH, Math.ceil((box[3] + 3.4) / 6.8 * HH) + 1), wx0 = x0 / HW * 6 - 3, wx1 = x1 / HW * 6 - 3, wz0 = z0 / HH * 6.8 - 3.4, wz1 = z1 / HH * 6.8 - 3.4; box = [9, 9, -9, -9]; if (x1 <= x0 || z1 <= z0) return;
    begin(pH); for (let i = 0; i < W.N; i++) if (W.st[i] <= 1) { const k = i * 3, r = W.types[W.ty[i]].r, x = W.P[k], z = W.P[k + 2]; if (x + r < wx0 || x - r > wx1 || z + r < wz0 || z - r > wz1) continue; if (W.mv[i]) { Q0[i] = pq(W.Q, i * 4, 0); Q1[i] = pq(W.Q, i * 4, 1); } put(pH, rH[W.ty[i]], x, W.P[k + 1], z, 1, 0, Q0[i], Q1[i], 0); } end(pH);
    rt.scissorTest = true; rt.scissor.set(x0, z0, x1 - x0, z1 - z0); const cc = renderer.getClearColor(new THREE.Color()); renderer.setClearColor(0, 1); renderer.setRenderTarget(rt); renderer.render(sceneH, camH); renderer.setRenderTarget(null); renderer.setClearColor(cc, 1); stat.hCalls++;
  }

  // ---------- искры ----------
  const SN = 700, sA = new Float32Array(SN * 12).fill(-99), sib = new THREE.InstancedInterleavedBuffer(sA, 12, 1); sib.setUsage(THREE.DynamicDrawUsage); let sp = 0; { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);['iA', 'iB', 'iC'].forEach((n, k) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(sib, 4, k * 4))); g.instanceCount = SN; const m = new THREE.Mesh(g, mSpark); m.frustumCulled = false; m.renderOrder = 30; scene.add(m); }
  function spark(x, y, z, vx, vy, vz, size, life, kind, drag, grav, delay) { sA.set([x, y, z, U.uT.value + (delay || 0), vx, vy, vz, size, life, kind || 0, drag || 0, grav || 0], sp * 12); sp = (sp + 1) % SN; sib.needsUpdate = true; }
  const rnd = () => Math.random() - 0.5;
  function burst(x, y, z, n, v, size) { for (let k = 0; k < n; k++) spark(x + rnd() * 0.1, y + rnd() * 0.1, z + rnd() * 0.1, rnd() * v, rnd() * v + v * 0.25, rnd() * v, size * (0.5 + Math.random()), 0.5 + Math.random() * 0.6, 0, 2.2, 0.7); }
  function dust(x, y, z, n) { for (let k = 0; k < n; k++) spark(x + rnd() * 0.14, y, z + rnd() * 0.14, rnd() * 0.25, 0.08 + Math.random() * 0.12, rnd() * 0.25, 0.05 + Math.random() * 0.06, 0.6 + Math.random() * 0.5, 1, 1.8, 0); }

  // ---------- кадр ----------
  const glow = new Float32Array(SVC), seamHot = new Float32Array(SVC * NS), stat = { shards: 0, tris: 0, calls: 0, hCalls: 0 }, FP = new THREE.Matrix4(), pl = new Float32Array(24), hooks = []; let quality = 1, dim = 0, trail = 0;
  function planes() { const m = FP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements; for (let k = 0; k < 6; k++) { const s = k & 1 ? -1 : 1, r = k >> 1, a = m[3] + s * m[r], b = m[7] + s * m[4 + r], c = m[11] + s * m[8 + r], d = m[15] + s * m[12 + r], l = 1 / Math.hypot(a, b, c); pl[k * 4] = a * l; pl[k * 4 + 1] = b * l; pl[k * 4 + 2] = c * l; pl[k * 4 + 3] = d * l; } }
  const seen = (x, y, z, r) => { for (let k = 0; k < 24; k += 4) if (pl[k] * x + pl[k + 1] * y + pl[k + 2] * z + pl[k + 3] < -r) return false; return true; };
  function render(al, dt) {
    U.uT.value += dt; const C = W.cam, lerp = (a, b) => a + (b - a) * al; cam.position.set(lerp(C.px, C.x), C.y + (C.bob || 0), lerp(C.pz, C.z)); cam.rotation.set(lerp(C.ppitch, C.pitch), lerp(C.pyaw, C.yaw), 0); cam.fov = W.view.fov; cam.aspect = W.view.asp; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); planes(); const ex = cam.position.x, ey = cam.position.y, ez = cam.position.z;
    let live = 0; const act = new Uint8Array(SVC); for (const h of W.hands) if (h.on) { act[h.svc] = 1; live = 1; } for (let c = 0; c < SVC; c++) glow[c] += ((act[c] ? 1 : 0) - glow[c]) * (1 - Math.exp(-dt * (act[c] ? 9 : 4))); dim += (live - dim) * (1 - Math.exp(-dt * 5)); U.uDim.value = dim * 0.85;
    const P = W.P, Q = W.Q, near2 = 1.9 * 1.9 * quality; let nS = 0, tri = 0; begin(pSh);
    for (let i = 0; i < W.N; i++) {
      const st = W.st[i]; if (st === 6) continue; const k = i * 3, t = W.ty[i]; let x = P[k], y = P[k + 1], z = P[k + 2]; if (W.mv[i]) { const p0 = W.P0; x = lerp(p0[k], x); y = lerp(p0[k + 1], y); z = lerp(p0[k + 2], z); Q0[i] = pq(Q, i * 4, 0); Q1[i] = pq(Q, i * 4, 1); }
      const s = W.S[i]; if (!seen(x, y, z, W.types[t].r * s)) continue; const dx = x - ex, dy = y - ey, dz = z - ez, d = dx * dx + dy * dy + dz * dz, c = W.svc[i]; if (flash[i] > 0) flash[i] = Math.max(0, flash[i] - dt * 3); const K = pk(st > 1 && st < 4 ? 0.55 : st >= 4 ? 0 : glow[c] * 0.8, flash[i], st > 1 ? (st === 5 ? 0.86 : 1) : 0, (i * 37 % 97) / 97);
      if (!(d < near2 && put(pSh, rNear[t], x, y, z, s, W.skin[c], Q0[i], Q1[i], K))) put(pSh, rFar[t], x, y, z, s, W.skin[c], Q0[i], Q1[i], K); nS++;
    } end(pSh);
    begin(pIt); begin(pGh);
    for (let c = 0; c < SVC; c++) {
      const b = W.layout.cabs[c]; if (!seen(b.p[0], 1.35, b.p[1], 1.5)) continue; const sk = W.skin[c], G = glow[c], a = b.yaw * Math.PI / 180, e = W.layout.cab.emblem; const E = emblem[c]; const dE = (E.x - ex) ** 2 + (E.z - ez) ** 2; put(pIt, dE < 5 ? rWh[iSau] : rFw[iSau], E.x, e, E.z, 0.98, sk, E.q0, E.q1, pk(G, W.svcDone[c] ? 0.05 : 0, 1, 0));
      const gone = {}; for (let k = 0; k < NS; k++) {
        const o = c * NS + k, p = W.pose[o].p, h = W.SL[k].h, sr = Math.max(M.shapes[h].r, M.shapes[h].h) * 1.1; if (!seen(p[0], p[1] + sr * 0.4, p[2], sr)) continue; const d = (p[0] - ex) ** 2 + (p[1] - ey) ** 2 + (p[2] - ez) ** 2, q = slotQ[o];
        if (W.done[o]) { const hot = seamHot[o]; if (hot > 0) seamHot[o] = Math.max(0, hot - dt * 0.9); const nr = d < 3.2 * quality; put(pIt, nr ? rWh[h] : rFw[h], p[0], p[1], p[2], 1, sk, q[0], q[1], pk(G * 0.35, hot * 0.25, 0.9, 0)); put(pIt, nr ? rSe[h] : rSf[h], p[0], p[1], p[2], 1, sk, q[0], q[1], pk(0, hot, 0.9, 0)); }
        else if (W.slot[c][k].st < 2 || !W.done[o]) { if (W.SL[k].stack) { const g = h + ':' + Math.round(W.SL[k].u * 20); if (gone[g]) continue; gone[g] = 1; } put(pGh, rGh[h], p[0], p[1], p[2], 1, sk, q[0], q[1], pk(G, 0, 1, Math.max(0.25, Math.min(1, 1.55 - Math.sqrt(d) * 0.28)))); }
      }
    }
    for (const j of W.jobs) if (j.whole) { const h = j.s, x = j.P[0], y = j.P[1], z = j.P[2], q0 = pq(j.q, 0, 0), q1 = pq(j.q, 0, 1), f = Math.max(0, 1 - (j.t - j.t1) * 2.2), sk = W.skin[j.c]; put(pIt, rWh[h], x, y, z, j.S, sk, q0, q1, pk(0.3, f * 0.55, 1, 0)); put(pIt, rSe[h], x, y, z, j.S, sk, q0, q1, pk(0, Math.max(0.25, f * 1.2), 1, 0)); }
    if (warming) for (const r of pIt.reg.concat(pGh.reg)) if (!r.n) put(r.mesh.material === mGhost ? pGh : pIt, r, ex, 1, ez, 0, 0, 0, 0, 0);
    end(pIt); end(pGh);
    // руки: тёплый свет и круг магнита
    for (let k = 0; k < 2; k++) { const h = W.hands.filter((h) => h.who === 'you')[k], a = U.uHand.value[k], r = U.uRing.value[k]; const on = h && h.on ? 1 : 0; if (h) { a.x = h.x; a.y = h.y + 0.08; a.z = h.z; r.x = h.x; r.y = h.z; r.z += (h.R - r.z) * (1 - Math.exp(-dt * 12)); } a.w += (on * 0.8 - a.w) * (1 - Math.exp(-dt * 10)); r.w += (on - r.w) * (1 - Math.exp(-dt * 8)); if (!on && r.w < 0.02) r.z = 0; }
    // нечего брать рядом: золотая нитка искр к ближайшему такому же осколку
    if ((trail -= dt) < 0) { trail = 0.07; for (const h of W.hands) if (h.on && h.hint !== null && h.hint >= 0) { const k = h.hint * 3, dx = P[k] - h.x, dy = P[k + 1] + 0.12 - h.y, dz = P[k + 2] - h.z, l = Math.hypot(dx, dz) || 1, v = 1.7; spark(h.x + dx / l * 0.12 + rnd() * 0.05, h.y - 0.05 + rnd() * 0.05, h.z + dz / l * 0.12 + rnd() * 0.05, dx / l * v, dy / l * v, dz / l * v, 0.03, Math.min(1.6, l / v), 0, 0, 0); } }
    for (const f of hooks) f(dt, cam);
    renderer.info.reset(); heights(dt); renderer.render(scene, cam); stat.shards = nS; stat.tris = renderer.info.render.triangles; stat.calls = renderer.info.render.calls;
  }
  const iSau = M.shapes.findIndex((s) => s.name === 'saucer'), emblem = W.layout.cabs.map((b) => { const a = b.yaw * Math.PI / 180, w = W.layout.cab.d / 2 + 0.035, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)), v = [q.x, q.y, q.z, q.w]; return { x: b.p[0] + Math.sin(a) * w, z: b.p[1] + Math.cos(a) * w, q0: pq(v, 0, 0), q1: pq(v, 0, 1) }; });
  function on(e) {      // события ядра → искры, пыль, вспышки
    if (e.e === 'lift') { if (!e.ele || Math.random() < 0.3) dust(e.x, e.y, e.z, 1); flash[e.i] = 0.35; } else if (e.e === 'land' && e.v > 0.7) dust(e.x, W.P[e.i * 3 + 1], e.z, 1);
    else if (e.e === 'fuse') burst(e.x, e.y + 0.06, e.z, e.shelf ? 12 : 16 + e.n * 2, 1.1, 0.035); else if (e.e === 'place') { seamHot[e.svc * NS + e.k] = 1; burst(e.p[0], e.p[1] + 0.06, e.p[2], 7, 0.5, 0.022); }
    else if (e.e === 'row' || e.e === 'service') {     // полка или весь шкаф целы: по кромке бежит золотая искра, швы вспыхивают следом
      const b = W.layout.cabs[e.svc], a = b.yaw * Math.PI / 180, ux = Math.cos(a), uz = -Math.sin(a), f = W.layout.cab.d / 2 + 0.03, S = W.layout.cab.shelves; for (let r = 0; r < S.length; r++) if (e.e === 'service' || r === e.r) for (let n = 0; n < 34; n++) { const u = (n / 33 - 0.5) * (W.layout.cab.w - 0.1); spark(b.p[0] + ux * u + Math.sin(a) * f, S[r] + 0.012 + rnd() * 0.02, b.p[1] + uz * u + Math.cos(a) * f, rnd() * 0.12, 0.06 + Math.random() * 0.16, rnd() * 0.12, 0.03 + Math.random() * 0.03, 0.7 + Math.random() * 0.5, 0, 1.2, 0.25, n * 0.012 + (e.e === 'service' ? r * 0.11 : 0)); }
      for (let k = 0; k < NS; k++) if (e.e === 'service' || W.SL[k].row === e.r) seamHot[e.svc * NS + k] = Math.max(seamHot[e.svc * NS + k], 0.8);
    }
  }
  // прогрев: каждый материал и каждая текстура один раз рисуются до игры, даже то, что за спиной, — иначе первый поворот и первая сборка дёрнутся
  let warming = false; function warm(groups) { const L = []; for (const g of groups) g.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine) { L.push([o, o.frustumCulled, o.visible]); o.frustumCulled = false; o.visible = true; } }); warming = true; render(1, 0); warming = false; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); for (const [o, f, v] of L) { o.frustumCulled = f; o.visible = v; } }
  let dpr = 0; function resize(w, h, cap) { const r = Math.min(window.devicePixelRatio || 1, cap || 2); dpr = r; renderer.setPixelRatio(r); renderer.setSize(w, h, false); }
  function setWorld(w) { W = w; box = [-3, -3.4, 3, 3.4]; wasIn.fill(0); seamHot.fill(0); repack(); }
  return { renderer, scene, cam, U, render, warm, resize, on, spark, burst, dust, stat, hooks, setWorld, rt, glow, mat, put, get dpr() { return dpr; }, set quality(v) { quality = v; }, get quality() { return quality; } };
};

'use strict';
/* Комната лавки: стены, шкафы, пол, ковёр, мебель, вид за окном и в дыре, ореолы ламп, пылинки в свете фонаря.
     const room = makeRoom(THREE, renderer, U) — после LIGHT.load; room.group сразу в сцену, картинка появится, когда выполнится room.ready. U — униформы игры (свет руки, круг магнита), можно без них
     room.update(dt)                          — мерцание фонаря, пылинки, досчёт света
   Геометрия и карты — assets/room.* и assets/tex (см. assets/ROOM.md), свет собирает src/light.js. */
window.makeRoom = function (THREE, renderer, GU) {
  const LIGHT = window.LIGHT, U = LIGHT.uniforms, group = new THREE.Group(), gl = renderer.getContext(); group.name = 'room'; let info = LIGHT.info, time = 0, onLoad = null;
  const v4 = () => ({ value: [new THREE.Vector4(0, -9, 0, 0), new THREE.Vector4(0, -9, 0, 0)] }), own = { uT: { value: 0 }, uFlick: { value: 1 }, uPx: { value: 1 }, uCrumb: { value: null }, uHand: GU ? GU.uHand : v4(), uRing: GU ? GU.uRing : v4(), uHandCol: GU ? GU.uHandCol : { value: new THREE.Vector3() } }, HEAD = 'precision highp float; precision highp int; precision highp sampler3D; precision highp sampler2DArray;\n' + LIGHT.glsl;

  // ---------- шейдеры ----------
  const VS = `
in vec4 position, normal; in vec2 uv; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uP0; uniform float uPS, uUS; out vec3 vP, vN, vD; out vec2 vUv;
#ifdef LM
in vec2 aL; out vec2 vL; out float vK;
#else
in vec4 aA, aB; out vec3 vE;
#endif
#ifdef MATS
uniform vec4 uMat[MATS]; uniform vec2 uMat2[MATS]; flat out vec4 vT; flat out vec2 vX;
#endif
float lampAt(float i, vec2 xz) { return i < -.5 ? lampMask(xz) : uLamp[int(i + .5)]; }
void main() {
  vP = uP0 + position.xyz * uPS; vN = normal.xyz; vUv = uv * uUS; float lamp = lampAt(normal.w * 127., vP.xz); vD = volDir(vP + vN * .03); vD *= min(1., .85 / max(length(vD), 1e-3));
#ifdef MATS
  int m = int(position.w * 65535. + .5); vT = uMat[m]; vec2 x = uMat2[m]; vX = vec2(x.x, x.y < .5 ? 0. : x.y < 1.5 ? 6. * uG.y : x.y < 2.5 ? 7. * lamp : x.y < 3.5 ? 16. * uG.w : .22);
#endif
#ifdef LM
  vL = vec2(aL.x, 1. - aL.y); vK = lamp;
#else
  vE = aA.rgb * aA.rgb * SC.x * uG.x + warm(aB.x * aB.x * SC.y * uG.y, C_CHAND) + warm(aB.y * aB.y * SC.z * lamp, C_LAMP) + C_LANT * (aB.z * aB.z * SC.w * uG.w);
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;
  const FS = `
in vec3 vP, vN, vD; in vec2 vUv; out vec4 o; uniform vec3 cameraPosition;
` + window.SHADERS.HANDS + `
#ifdef LM
in vec2 vL; in float vK; uniform sampler2D uLA, uLB;
vec3 lightAt() { vec3 a = texture(uLA, vL).rgb, b = texture(uLB, vL).rgb; a *= a; b *= b; return a * SC.x * uG.x + warm(b.r * SC.y * uG.y, C_CHAND) + warm(b.g * SC.z * vK, C_LAMP) + C_LANT * (b.b * SC.w * uG.w); }
#else
in vec3 vE;
vec3 lightAt() { return vE; }
#endif
float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec3 bump(vec2 xy, vec2 uv, vec3 N, float flip) {      // нормаль из карты: базис по производным, правый у всех разверток
  vec3 a = dFdx(vP), b = dFdy(vP); vec2 c = dFdx(uv), d = dFdy(uv); vec3 p = cross(b, N), q = cross(N, a), T = p * c.x + q * d.x, B = p * c.y + q * d.y; float k = 1. / sqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); return normalize(T * (k * xy.x) + B * (k * xy.y * flip) + N);
}
float slope(vec3 n, vec3 N) { return clamp((1. + dot(vD, n)) / (1. + dot(vD, N)), .45, 1.7); }      // рельеф ловит преобладающий свет
vec3 shine(vec3 n, vec3 V, float rough, vec3 f0, float occ) { float nv = clamp(dot(n, V), 0., 1.); vec3 R = reflect(-V, n); vec3 F = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.); return envLight(vP, R, rough) * F * occ; }
void put(vec3 c) { o = vec4(tone(c) + (hash(gl_FragCoord.xy) - .5) / 255., 1.); }
`;
  const MAIN = `
uniform sampler2DArray uA, uN; flat in vec4 vT; flat in vec2 vX;
void main() {
  vec2 uv = vec2(vUv.x, -vUv.y); vec3 E = lightAt(), a = texture(uA, vec3(uv, vT.w)).rgb * vT.rgb, r = texture(uN, vec3(uv, vT.w)).rgb, N = normalize(vN), V = normalize(cameraPosition - vP), n = bump((r.xy * 2. - 1.) * .9, vUv, N, 1.); float occ = clamp(lum(E) * uExpo * 1.9, .04, 1.), rough = clamp(r.z + vX.x, .12, 1.); E *= slope(n, N); E += handLight(vP, n);
  if (vT.w > 5.5 && vT.w < 6.5) { put(a * E * .38 + shine(n, V, max(rough, .2), a, occ) * 1.05 + a * vX.y); return; }         // латунь и железо
  vec3 c = a * E; float f0 = vT.w > 1.5 && vT.w < 5.5 ? .02 : .04;
  if (vT.w > 4.5 && vT.w < 5.5) { float s = pow(1. - abs(dot(n, V)), 2.2); c = c * (.72 + 1.5 * s) + E * vec3(.030, .004, .006) * s; }       // бархат светлее на сгибах
  put(c + shine(n, V, rough, vec3(f0), occ) + a * vX.y);
}`;
  // фарфоровая крошка: альфа — порог, крошка исчезает по одной, когда кучу над ней разобрали
  const CRUMB = `
uniform sampler2D uCrumb; const vec3 RING = vec3(1., .74, .38) * .34;
vec4 crumbs(vec3 p) { if (uHOn < .5) return vec4(0.); float m = clamp(pileH((p.xz - uHBox.xy) * uHBox.zw, 4.6) * 11., 0., 1.), k = max(1. - m, .15); vec4 t = texture(uCrumb, p.xz * 1.15); t.a = smoothstep(k - .03, k + .07, t.a) * step(.01, m); return t; }`;
  const FLOOR = `
uniform sampler2D uA, uN;
` + CRUMB + `
void main() {
  vec2 uv = vec2(vUv.x, -vUv.y); vec3 E = lightAt(), a = texture(uA, uv).rgb, r = texture(uN, uv).rgb, N = vec3(0., 1., 0.), V = normalize(cameraPosition - vP), n = bump((r.xy * 2. - 1.) * .8, vUv, N, 1.); float sh = pileShade(vP), occ = clamp(lum(E) * uExpo * 1.9, .05, 1.) * sh * sh, rough = clamp(r.z, .2, 1.); E = E * slope(n, N) * sh + handLight(vP, n) * sh; vec4 k = crumbs(vP); a = mix(a, k.rgb, k.a); rough = mix(rough, .3, k.a);
  put(a * E + shine(n, V, rough, vec3(.045), occ) + RING * ringLight(vP));
}`;
  const RUG = `
uniform sampler2D uA, uN;
` + CRUMB + `
void main() {
  vec3 E = lightAt(), a = texture(uA, vec2(vUv.x, 1. - vUv.y)).rgb, r = texture(uN, vP.xz * 3.1).rgb, N = vec3(0., 1., 0.), V = normalize(cameraPosition - vP), n = normalize(vec3(r.x * 2. - 1., .9, -(r.y * 2. - 1.))); float sh = pileShade(vP), s = pow(1. - max(V.y, 0.), 3.);
  E = E * slope(n, N) * sh + handLight(vP, n) * sh; vec4 k = crumbs(vP); a = mix(a * (.94 + .5 * s) * (.82 + .36 * r.z), k.rgb, k.a); put(a * E + shine(N, V, mix(.95, .3, k.a), vec3(mix(.012, .04, k.a)), sh * .6) + RING * ringLight(vP));
}`;
  const PROPS = `
uniform sampler2D uA, uN;
void main() {
  vec3 E = lightAt(), a = pow(texture(uA, vUv).rgb, vec3(.78)), r = texture(uN, vUv).rgb, N = normalize(vN), V = normalize(cameraPosition - vP); if (!gl_FrontFacing) N = -N; vec3 n = bump(r.xy * 2. - 1., vUv, N, -1.); float me = step(.5, r.z), rough = clamp(me > .5 ? r.z * 2. - 1. : r.z * 2., .14, 1.), occ = clamp(lum(E) * uExpo * 1.9, .04, 1.); E *= slope(n, N); E += handLight(vP, n);
  put(a * E * (1. - .62 * me) + shine(n, V, max(rough, .2 * me), mix(vec3(.04), a, me), occ));
}`;
  const SHADE = `void main() { vec3 N = normalize(vN), V = normalize(cameraPosition - vP); float nv = abs(dot(N, V)); vec3 a = vec3(.80, .70, .52); put(a * lightAt() * .9 + vec3(1., .72, .40) * uG.y * mix(1.7, 3.6, nv * nv)); }`;
  const VS2 = `in vec4 position; in vec2 uv; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uP0; uniform float uPS; out vec3 vP; out vec2 vUv; void main() { vP = uP0 + position.xyz * uPS; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`;
  // вид за стеклом: яркость не зависит от выдержки, иначе вечером улица выгорает
  const VIEW = `in vec3 vP; in vec2 vUv; out vec4 o; uniform sampler2D uA; void main() { vec3 c = texture(uA, vec2(vUv.x, 1. - vUv.y)).rgb; o = vec4(tone(c * mix(.60, .44, uG.y) / uExpo), 1.); }`;
  const GLASS = `in vec3 vP; in vec2 vUv; out vec4 o; uniform vec3 cameraPosition; void main() { vec3 V = normalize(cameraPosition - vP), N = vec3(0., 0., 1.), R = reflect(-V, N); float f = .05 + .7 * pow(1. - max(V.z, 0.), 5.); o = vec4(tone(envLight(vP, R, .08) * f) * .9, f * .6); }`;
  // ореолы: квадраты к камере. aC — центр и размер, aG — группа света и номер лампы
  const VS_HALO = `in vec4 aC; in vec4 aG; uniform mat4 viewMatrix, projectionMatrix; uniform float uFlick; out vec2 vQ; out vec3 vC;
void main() { float k = aG.z < .5 ? uG.y : aG.z < 1.5 ? uLamp[int(aG.w + .5)] : uG.w * uFlick; vec4 v = viewMatrix * vec4(aC.xyz, 1.); v.xyz -= normalize(v.xyz) * .10; vQ = aG.xy; v.xy += aG.xy * aC.w * (k > .002 ? 1. : 0.); vC = (aG.z < .5 ? vec3(1., .66, .34) * .30 : aG.z < 1.5 ? vec3(1., .72, .42) * .20 : vec3(1., .55, .22) * .55) * k * smoothstep(.25, .9, -v.z); gl_Position = projectionMatrix * v; }`;
  const FS_HALO = `in vec2 vQ; in vec3 vC; out vec4 o; void main() { float r = dot(vQ, vQ), a = max(1. - r, 0.); o = vec4(vC * (a * a * a * .55 + .45 * exp(-r * 22.)), 0.); }`;
  // пылинки: светятся там, где проходит луч уличного фонаря, и чуть видны в комнате
  const VS_DUST = `in vec4 aC; uniform mat4 viewMatrix, projectionMatrix; uniform float uT, uPx; out vec3 vC;
void main() { vec3 p = aC.xyz; float a = aC.w * 6.283; p += vec3(sin(uT * .11 + a) * .22 + sin(uT * .31 + a * 3.) * .05, sin(uT * .07 + a * 2.) * .20, cos(uT * .09 + a * 5.) * .22); vec3 l = streetLight(p, normalize(uStreet - p)); vec4 v = viewMatrix * vec4(p, 1.); float d = -v.z; vC = (l * .9 + volLight(p, vec3(0., 1., 0.)) * .05) * uExpo * (.35 + .65 * fract(aC.w * 7.)) * smoothstep(.35, .8, d) * smoothstep(5., 3., d); gl_Position = projectionMatrix * v; gl_PointSize = max(1.5, uPx * (.0035 + .003 * fract(aC.w * 13.)) / max(d, .1)); }`;
  const FS_DUST = `in vec3 vC; out vec4 o; void main() { vec2 q = gl_PointCoord * 2. - 1.; o = vec4(vC * max(1. - dot(q, q), 0.), 0.); }`;

  // ---------- материалы ----------
  const ADD = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
  const mat = (vs, fs, uni = {}, def = {}, o = {}) => { const h = HEAD + sc; return new THREE.RawShaderMaterial(Object.assign({ glslVersion: THREE.GLSL3, vertexShader: h + vs, fragmentShader: h + fs, uniforms: Object.assign({}, U, own, uni), defines: def }, o)); }; let sc = '';
  const tex = async (f, { srgb = false, wrap = false, mips = true, aniso = 1 } = {}) => { const t = new THREE.Texture(await LIGHT.bitmap(f)); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.generateMipmaps = mips; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.anisotropy = aniso; t.needsUpdate = true; renderer.initTexture(t); return t; };
  const maxLod = (t, l) => { const g = renderer.properties.get(t).__webglTexture; renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, g); gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, l); renderer.state.bindTexture(gl.TEXTURE_2D, null); return t; };

  async function build() {
    const T = 'assets/tex/', S = { srgb: true, wrap: true, aniso: 6 }, W = { wrap: true, aniso: 2 };
    const [bin, la, lb, ra, rn, pa, pn, ga, wn, aa, an, vn, vs] = await Promise.all([LIGHT.get('assets/room.bin').then((r) => r.arrayBuffer()), tex('assets/room_lm_a.webp', { mips: false }), tex('assets/room_lm_b.webp', { mips: false }), LIGHT.strip(T + 'rt_a.webp', 8, 1024).then((l) => LIGHT.arrayTex(THREE, renderer, l, 1024, { srgb: true, aniso: 4 })), LIGHT.strip(T + 'rt_n.webp', 8, 512).then((l) => LIGHT.arrayTex(THREE, renderer, l, 512, { srgb: false, aniso: 2 })), tex(T + 'parquet_a.webp', S), tex(T + 'parquet_n.webp', W), tex(T + 'rug_a.webp', { srgb: true, aniso: 6 }), tex(T + 'weave_n.webp', W), tex(T + 'props_a.webp', { srgb: true, aniso: 2 }), tex(T + 'props_n.webp'), tex(T + 'view_n.webp', { srgb: true }), tex(T + 'view_s.webp', { srgb: true }), tex(T + 'crumbs.webp', { srgb: true, wrap: true, aniso: 4 }).then((t) => { own.uCrumb.value = t; })]);
    info = LIGHT.info; maxLod(aa, 3); maxLod(an, 2); const s = info.sc, f = (v) => v.toFixed(4); sc = `const vec4 SC = vec4(${f(s.dusk)}, ${f(s.chand)}, ${f(s.lamps)}, ${f(s.lantern)});\n`;
    const nv = info.verts, base = { uP0: { value: new THREE.Vector3(...info.p0) }, uPS: { value: info.ps } }, L = { uLA: { value: la }, uLB: { value: lb } }, us = (v) => ({ uUS: { value: v } }), two = (a, n) => ({ uA: { value: a }, uN: { value: n } });
    const tab = { uMat: { value: info.mats.map((m) => new THREE.Vector4(...m.t, m.l)) }, uMat2: { value: info.mats.map((m) => new THREE.Vector2(m.r, m.e)) } }, MATS = info.mats.length;
    const M = {
      lm: mat(VS, FS + MAIN, { ...base, ...L, ...tab, ...us(16), ...two(ra, rn) }, { LM: 1, MATS }), vx: mat(VS, FS + MAIN, { ...base, ...tab, ...us(16), ...two(ra, rn) }, { MATS }), floor: mat(VS, FS + FLOOR, { ...base, ...L, ...us(16), ...two(pa, pn) }, { LM: 1 }), rug: mat(VS, FS + RUG, { ...base, ...L, ...us(1), ...two(ga, wn) }, { LM: 1 }),
      props: mat(VS, FS + PROPS, { ...base, ...us(1), ...two(aa, an) }, {}, { side: THREE.DoubleSide }), shade: mat(VS, FS + SHADE, { ...base, ...us(1) }, {}, { side: THREE.DoubleSide }), view_n: mat(VS2, VIEW, { ...base, uA: { value: vn } }), view_s: mat(VS2, VIEW, { ...base, uA: { value: vs } }), glass: mat(VS2, GLASS, base, {}, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
    };
    const iOff = nv * 24, I = info.i32 ? Uint32Array : Uint16Array;
    for (const m of info.meshes) {
      const g = new THREE.BufferGeometry(), at = (n, C, off, k, norm = true) => g.setAttribute(n, new THREE.BufferAttribute(new C(bin, off, m.n * k), k, norm)); at('position', Uint16Array, m.v * 8, 4); at('normal', Int8Array, nv * 8 + m.v * 4, 4); at('uv', Uint16Array, nv * 12 + m.v * 4, 2);
      if (m.lit === 'lm') g.setAttribute('aL', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Uint16Array(bin, nv * 16 + m.v * 8, m.n * 4), 4), 2, 0, true)); else if (m.lit === 'vx') { const b = new THREE.InterleavedBuffer(new Uint8Array(bin, nv * 16 + m.v * 8, m.n * 8), 8); g.setAttribute('aA', new THREE.InterleavedBufferAttribute(b, 4, 0, true)); g.setAttribute('aB', new THREE.InterleavedBufferAttribute(b, 4, 4, true)); }
      g.setIndex(new THREE.BufferAttribute(new I(bin.slice(iOff + m.i * I.BYTES_PER_ELEMENT, iOff + (m.i + m.c) * I.BYTES_PER_ELEMENT)), 1)); const lo = new THREE.Vector3(...m.lo), hi = new THREE.Vector3(...m.hi); g.boundingBox = new THREE.Box3(lo, hi); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
      const q = new THREE.Mesh(g, M[m.name] || (m.name[0] === 'L' ? M.lm : m.name[0] === 'P' ? M.props : M.vx)); q.name = m.name; q.matrixAutoUpdate = false; q.renderOrder = m.name === 'glass' ? 12 : m.name.startsWith('view') ? 9 : m.name[0] === 'V' || m.name[0] === 'P' ? 5 : m.name === 'rug' ? 6 : 7; group.add(q);
    }
    // ореолы и пылинки
    const H = [...info.bulbs.map((p) => [p[0], p[1] + .02, p[2], .34, 0, 0]), ...info.lamps.map((p, i) => [p[0], p[1] - .03, p[2], .30, 1, i]), [...info.lantern, .62, 2, 0]], hc = [], hg = [], hi = []; H.forEach((h, i) => { for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { hc.push(...h.slice(0, 4)); hg.push(x, y, h[4], h[5]); } hi.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)); });
    const hq = new THREE.BufferGeometry(); hq.setAttribute('aC', new THREE.Float32BufferAttribute(hc, 4)); hq.setAttribute('aG', new THREE.Float32BufferAttribute(hg, 4)); hq.setIndex(hi); const halo = new THREE.Mesh(hq, mat(VS_HALO, FS_HALO, {}, {}, ADD)); halo.renderOrder = 14;
    let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, dc = []; for (let i = 0; i < 170; i++) { const k = rnd(), z = 3.2 - 4.4 * k; dc.push((rnd() * 1.7 - .85) * (1 + k * .8) + .1, .1 + rnd() * (2.5 - 1.6 * k), z, rnd()); } const dq = new THREE.BufferGeometry(); dq.setAttribute('aC', new THREE.Float32BufferAttribute(dc, 4)); const dust = new THREE.Points(dq, mat(VS_DUST, FS_DUST, {}, {}, ADD)); dust.renderOrder = 15;
    for (const m of [halo, dust]) { m.frustumCulled = false; m.matrixAutoUpdate = false; group.add(m); } halo.name = 'halo'; dust.name = 'dust'; room.materials = M; if (onLoad) onLoad();
  }
  const room = {
    group, light: LIGHT, ready: null, materials: null,
    update(dt) { time += dt; own.uT.value = time; const k = own.uFlick.value = 1 + .055 * Math.sin(time * 11.3) * Math.sin(time * 6.1 + 1) + .035 * Math.sin(time * 23.7 + 2) * Math.sin(time * 3.3); own.uPx.value = renderer.domElement.height * .62; if (U.uG.value) U.uG.value.w = LIGHT.levels.lantern * k; LIGHT.flush(); },
  };
  room.ready = build(); return room;
};

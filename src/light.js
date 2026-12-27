'use strict';
/* Свет комнаты: запечённые группы (сумерки, люстра, лампы шкафов, фонарь) собираются по текущей яркости. Общий для комнаты, посуды, слона и рук.
     await LIGHT.load(THREE, renderer)          — room.json, объём света, окружение, маска дыры
     LIGHT.set({ dusk, chand, lantern, lamps }) — яркости 0…1, lamps — число или 12 чисел; можно звать каждый кадр
     LIGHT.uniforms                             — общие объекты униформ: Object.assign(material.uniforms, LIGHT.uniforms)
     LIGHT.glsl                                 — функции GLSL3: volLight, streetLight, envLight, lampMask, pileShade, tone                       */
(() => {
const LIGHT = window.LIGHT = { base: '', levels: { dusk: 1, chand: 0, lantern: 1, lamps: new Float32Array(12) }, expo: 0 };
const U = LIGHT.uniforms = { uG: { value: null }, uLamp: { value: new Float32Array(12) }, uLMask: { value: null }, uVol: { value: null }, uShf: { value: null }, uEnv: { value: null }, uExpo: { value: 2 }, uGobo: { value: null }, uStreet: { value: null }, uStreetE: { value: 1 }, uHTex: { value: null }, uHBox: { value: null }, uHMax: { value: .6 }, uHOn: { value: 0 } };
LIGHT.glsl = `
uniform vec4 uG; uniform float uLamp[12]; uniform sampler2D uLMask; uniform highp sampler3D uVol, uShf; uniform samplerCube uEnv; uniform float uExpo, uStreetE; uniform sampler2D uGobo; uniform vec3 uStreet;
uniform sampler2D uHTex; uniform vec4 uHBox; uniform float uHMax, uHOn;
const vec3 C_CHAND = vec3(1., .70, .40), C_LAMP = vec3(1., .74, .45), C_LANT = vec3(1., .60, .27);
float lum(vec3 c) { return dot(c, vec3(.3, .55, .15)); }
vec3 warm(float l, vec3 c) { return l * mix(c * vec3(1.04, .90, .72), c * vec3(.99, 1.03, 1.12), clamp(l * 1.3, 0., 1.)); }   // слабый отражённый свет краснее прямого
float lampMask(vec2 xz) { return texture(uLMask, (xz + vec2(3., 3.4)) / vec2(6., 6.8)).r; }
vec3 shRGB(highp sampler3D t, vec3 c, float h, vec3 n) { vec4 N = vec4(1., n); float H = h * 3.; return max(vec3(dot(texture(t, vec3(c.x, c.y / H, c.z)), N), dot(texture(t, vec3(c.x, (c.y + h) / H, c.z)), N), dot(texture(t, vec3(c.x, (c.y + 2. * h) / H, c.z)), N)), vec3(0.)); }
bool cabOf(vec3 p, out float i, out vec3 q) {          // шкаф, в котором лежит точка: номер и место внутри (вдоль, вверх, наружу)
  float k = clamp(floor((p.z + 2.9) / 1.45), 0., 3.), zc = -2.175 + 1.45 * k, s = sign(p.x);
  if (abs(p.x) > 2.55 && abs(p.z) < 2.9) { i = p.x < 0. ? k : 4. + k; q = vec3(s * (p.z - zc), p.y, 2.82 - abs(p.x)); return true; }
  if (p.z < -2.95) { i = p.x < 0. ? 8. : 9.; q = vec3(p.x - s * 2.02, p.y, p.z + 3.22); return abs(q.x) < .72; }
  if (p.z > 2.95) { i = p.x < 0. ? 10. : 11.; q = vec3(s * 2. - p.x, p.y, 3.22 - p.z); return abs(q.x) < .72; }
  return false;
}
vec3 volCoord(vec3 p) { return vec3((clamp((p.x + 2.5) / 5., 0., 1.) * 20. + .5) / 21., sqrt(clamp((p.y - .05) / 2.9, 0., 1.)) * 6. + .5, (clamp((p.z + 2.95) / 5.9, 0., 1.) * 20. + .5) / 21.); }
vec3 volLight(vec3 p, vec3 n) {                        // рассеянный свет в точке для нормали n: умножать на цвет. Без пятна уличного фонаря — оно в streetLight
  float i; vec3 q; float w = 0.; vec3 r = vec3(0.);
  if (cabOf(p, i, q) && q.y > .44 && q.y < 2.44) w = smoothstep(.27, .14, q.z);
  if (w < 1.) r = shRGB(uVol, volCoord(p), 7., n);
  if (w > 0.) { float k = q.y < .90 ? 0. : q.y < 1.14 ? 1. : q.y < 1.49 ? 2. : q.y < 1.68 ? 3. : q.y < 1.93 ? 4. : 5., y0 = k < 1. ? .45 : k < 2. ? .90 : k < 3. ? 1.14 : k < 4. ? 1.49 : k < 5. ? 1.68 : 1.93, y1 = k < 1. ? .872 : k < 2. ? 1.112 : k < 3. ? 1.462 : k < 4. ? 1.652 : k < 5. ? 1.902 : 2.4;
    vec3 c = vec3((i * 4. + .5 + clamp((q.x + .51) / 1.02, 0., 1.) * 3.) / 48., k * 2. + .5 + clamp((q.y - y0 - .05) / (y1 - y0 - .105), 0., 1.), (.5 + clamp((q.z + .09) / .19, 0., 1.)) / 2.);
    r = mix(r, shRGB(uShf, c, 12., n), w); }
  return r;
}
vec3 volDir(vec3 p) { vec4 g = texture(uVol, volCoord(p) * vec3(1., 1. / 21., 1.) + vec3(0., 1. / 3., 0.)); return g.yzw / max(g.x, 1e-3); }      // куда светлее: наклон / среднее
vec3 streetLight(vec3 p, vec3 n) {                     // прямой свет уличного фонаря сквозь дыру: на куче и на полу лежит светлый слон
  vec3 l = uStreet - p; float t = (3.5 - p.z) / l.z; vec2 h = p.xy + l.xy * t; vec2 uv = vec2(h.x + .9, h.y) / vec2(1.8, 2.7);
  if (p.z > 3.4 || uv.x < 0. || uv.x > 1. || uv.y > 1.) return vec3(0.);
  float d2 = dot(l, l); return vec3(1., .60, .27) * (uStreetE * uG.x * texture(uGobo, uv).r * max(dot(n, l) / sqrt(d2), 0.) / d2);
}
vec3 envLight(vec3 p, vec3 r, float rough) {           // отражение комнаты с поправкой на место: шероховатость 0…1
  vec3 ir = 1. / (r + vec3(1e-5)), t = max((vec3(2.75, 3.3, 3.2) - p) * ir, (vec3(-2.75, 0., -3.2) - p) * ir); vec3 q = p + r * max(min(min(t.x, t.y), t.z), .05) - vec3(0., 1.2, 0.); vec3 c = textureLod(uEnv, q, clamp((rough - .06) / .94, 0., 1.) * 5.).rgb; return c * c * 10.;
}
float pileH(vec2 uv, float lod) { return textureLod(uHTex, uv, lod).r * uHMax; }
float pileShade(vec3 p) {                              // тень кучи на полу и ковре: 1 — открыто
  if (uHOn < .5) return 1.; vec2 uv = (p.xz - uHBox.xy) * uHBox.zw, o = uHBox.zw * .016; float y = p.y + .004;
  float a = 0.; a += smoothstep(0., .035, pileH(uv + o * vec2(1., .35), 1.) - y); a += smoothstep(0., .035, pileH(uv + o * vec2(-.35, 1.), 1.) - y); a += smoothstep(0., .035, pileH(uv + o * vec2(-1., -.35), 1.) - y); a += smoothstep(0., .035, pileH(uv + o * vec2(.35, -1.), 1.) - y);
  float b = smoothstep(0., .10, pileH(uv, 4.) - y), c = smoothstep(0., .16, pileH(uv, 5.5) - y); return (1. - a * .25 * .62) * (1. - b * .34) * (1. - c * .22);
}
vec3 tone(vec3 c) { c = max(c, 0.) * uExpo; c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14); return pow(clamp(c, 0., 1.), vec3(1. / 2.2)); }
`;
// ---------- загрузка ----------
const get = async (p) => { for (let i = 1; ; i++) { try { const r = await (window.AHEAD || fetch)(LIGHT.base + p); if (!r.ok) throw Error(p + ' ' + r.status); return r; } catch (e) { if (i > 2) throw e; await new Promise((q) => setTimeout(q, 400 * i * i)); } } };
LIGHT.get = get;
LIGHT.bitmap = async (p) => createImageBitmap(await (await get(p)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
const half = (() => { const f = new Float32Array(1), u = new Uint32Array(f.buffer), B = new Uint16Array(512), S = new Uint8Array(512); for (let i = 0; i < 256; i++) { const e = i - 127; if (e < -24) { B[i] = 0; S[i] = 24; } else if (e < -14) { B[i] = 1024 >> (-e - 14); S[i] = -e - 1; } else if (e <= 15) { B[i] = (e + 15) << 10; S[i] = 13; } else { B[i] = 31744; S[i] = 24; } B[i + 256] = B[i] | 32768; S[i + 256] = S[i]; } return (v) => { f[0] = v; const x = u[0], e = x >>> 23; return B[e] + ((x & 8388607) >> S[e]); }; })();
const fromHalf = (a) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) { const h = a[i], e = (h >> 10) & 31, m = h & 1023, s = h & 32768 ? -1 : 1; o[i] = s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)); } return o; };
// Текстура WebGL, собранная руками (массив слоёв, кубкарта с готовыми мипами): three только привязывает её
LIGHT.wrap = (renderer, tex, glt) => { const q = renderer.properties.get(tex); q.__webglTexture = glt; q.__webglInit = true; tex.version = 0; return tex; };
LIGHT.arrayTex = (THREE, renderer, layers, size, { srgb = true, aniso = 4 } = {}) => {       // layers — массив ImageBitmap одного размера → sampler2DArray с мипами
  const gl = renderer.getContext(), t = gl.createTexture(), T = gl.TEXTURE_2D_ARRAY; renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(T, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texStorage3D(T, Math.log2(size) + 1, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, size, size, layers.length); layers.forEach((b, i) => gl.texSubImage3D(T, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, b)); gl.generateMipmap(T);
  gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.REPEAT); const ex = gl.getExtension('EXT_texture_filter_anisotropic'); if (ex && aniso > 1) gl.texParameteri(T, ex.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(aniso, gl.getParameter(ex.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  renderer.state.bindTexture(T, null); return LIGHT.wrap(renderer, new THREE.DataArrayTexture(), t);
};
LIGHT.strip = async (p, n, size) => { const b = await LIGHT.bitmap(p); return Promise.all(Array.from({ length: n }, (_, i) => createImageBitmap(b, 0, i * size, size, size, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))); };
let D = null, R = null, GT = null, last = -1e9, dirty = false, job = null;
const NV = 21 * 7 * 21, NS = 48 * 12 * 2, EN = 128, EM = 6;
LIGHT.load = async (THREE, renderer) => {
  if (D) return LIGHT; GT = THREE; R = renderer; const gl = renderer.getContext(); U.uG.value = new THREE.Vector4(1, 0, 0, 1); U.uStreet.value = new THREE.Vector3(); U.uHBox.value = new THREE.Vector4(-3, -3.4, 1 / 6, 1 / 6.8);
  const [info, vol, eb] = await Promise.all([get('assets/room.json').then((r) => r.json()), get('assets/room_vol.bin').then((r) => r.arrayBuffer()), LIGHT.bitmap('assets/room_env.webp')]); LIGHT.info = info; const v = fromHalf(new Uint16Array(vol));
  const cv = document.createElement('canvas'); cv.width = eb.width; cv.height = eb.height; const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(eb, 0, 0); const px = cx.getImageData(0, 0, cv.width, cv.height).data, W = cv.width;
  const env = [], who = []; let tot = 0; for (let m = 0; m < EM; m++) tot += 6 * (EN >> m) ** 2;       // четыре группы линейного света подряд по мипам и граням
  for (let g = 0; g < 4; g++) { const e = new Float32Array(tot * 3); let o = 0, y0 = g * EN * 2; for (let m = 0; m < EM; m++) { const n = EN >> m; for (let f = 0; f < 6; f++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = ((y0 + y) * W + f * n + x) * 4; for (let c = 0; c < 3; c++) { const q = px[i + c] / 255; e[o++] = q * q * 10; } } y0 += n; } env.push(e); }
  const F = [[[1, 0, 0], [0, 0, -1], [0, -1, 0]], [[-1, 0, 0], [0, 0, 1], [0, -1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, -1]], [[0, 0, 1], [1, 0, 0], [0, -1, 0]], [[0, 0, -1], [-1, 0, 0], [0, -1, 0]]];
  for (let m = 0; m < EM; m++) { const n = EN >> m; for (const [a, b, c] of F) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const s = (x + .5) / n * 2 - 1, t = (y + .5) / n * 2 - 1, d = [0, 1, 2].map((i) => a[i] + b[i] * s + c[i] * t), k = Math.min(2.7 / Math.abs(d[0] || 1e-6), 3.1 / Math.abs(d[2] || 1e-6), d[1] > 0 ? 2.1 / d[1] : 1.2 / -(d[1] || 1e-6)); who.push([d[0] * k, d[2] * k]); } }
  const lx = info.lamps.map((l) => [l[0], l[2]]), wgt = (x, z) => { const w = lx.map(([a, b]) => 1 / ((a - x) ** 2 + (b - z) ** 2 + .16) ** 1.6), s = w.reduce((p, q) => p + q, 0); return w.map((q) => q / s); };
  const MW = 32, MH = 36, mk = new Uint8Array(MW * MH), mw = [], vw = []; for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) mw.push(wgt(-3 + 6 * (i + .5) / MW, -3.4 + 6.8 * (j + .5) / MH)); for (let k = 0; k < 21; k++) for (let i = 0; i < 21; i++) vw.push(wgt(-2.5 + .25 * i, -2.95 + .295 * k)); const key = new Map(), ew = who.map(([x, z]) => { const q = Math.round(x * 5) + ',' + Math.round(z * 5); if (!key.has(q)) key.set(q, wgt(x, z)); return key.get(q); });
  const tex2 = (data, w, h, f) => { const t = new THREE.DataTexture(data, w, h, f, THREE.UnsignedByteType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }, tex3 = (w, h, d) => { const t = new THREE.Data3DTexture(new Uint16Array(w * h * d * 4), w, h, d); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
  U.uLMask.value = tex2(mk, MW, MH, THREE.RedFormat); U.uVol.value = tex3(21, 21, 21); U.uShf.value = tex3(48, 36, 2);
  // силуэт дыры: белое — свет проходит, край чуть размыт
  const gc = document.createElement('canvas'); gc.width = 144; gc.height = 216; const g2 = gc.getContext('2d'); g2.fillStyle = '#000'; g2.fillRect(0, 0, 144, 216); g2.fillStyle = '#fff'; g2.filter = 'blur(1.2px)'; g2.beginPath(); info.hole.forEach(([x, y], i) => g2[i ? 'lineTo' : 'moveTo']((x + .9) / 1.8 * 144, y / 2.7 * 216)); g2.closePath(); g2.fill(); const gp = g2.getImageData(0, 0, 144, 216).data, go = new Uint8Array(144 * 216); for (let i = 0; i < go.length; i++) go[i] = gp[i * 4]; U.uGobo.value = tex2(go, 144, 216, THREE.RedFormat); U.uStreet.value.set(...info.street); U.uStreetE.value = 1500 / (4 * Math.PI * Math.PI);
  U.uHTex.value = tex2(new Uint8Array(1), 1, 1, THREE.RedFormat); const ct = gl.createTexture(), CM = gl.TEXTURE_CUBE_MAP; renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(CM, ct); gl.texStorage2D(CM, EM, gl.RGBA8, EN, EN); gl.texParameteri(CM, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(CM, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(CM, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(CM, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); renderer.state.bindTexture(CM, null); U.uEnv.value = LIGHT.wrap(renderer, new THREE.CubeTexture(), ct);
  D = { v, env, tot, mk, mw, vw, ew, ct, buf: new Uint8Array(tot * 4) }; quick(); dirty = true; LIGHT.flush(true); return LIGHT;
};
// ---------- сборка по яркостям ----------
const L = LIGHT.levels;
LIGHT.set = (o) => {
  for (const k of ['dusk', 'chand', 'lantern']) if (o[k] !== undefined && o[k] !== L[k]) { L[k] = o[k]; dirty = true; }
  if (o.lamps !== undefined) for (let i = 0; i < 12; i++) { const q = typeof o.lamps === 'number' ? o.lamps : o.lamps[i] || 0; if (q !== L.lamps[i]) { L.lamps[i] = q; dirty = true; } }
  if (D) quick();
};
// объём и отражения пересобираются частями, по одной за кадр: room.update зовёт сам. flush(true) — досчитать сразу
LIGHT.flush = (now) => { if (!D) return; if (!job && dirty && (now || performance.now() - last > 60)) { dirty = false; last = performance.now(); job = parts({ dusk: L.dusk, chand: L.chand, lantern: L.lantern, lamps: L.lamps.slice() }); } if (job) { if (now) { for (const _ of job); job = null; } else if (job.next().done) job = null; } };
const avg = () => L.lamps.reduce((a, b) => a + b, 0) / 12;
function quick() {                                       // дёшево: общие множители и выдержка
  const a = avg(); U.uG.value.set(L.dusk, L.chand, a, L.lantern); U.uLamp.value.set(L.lamps); const e = .115 * L.dusk + .62 * L.chand + .36 * a + .02 * L.lantern; U.uExpo.value = LIGHT.expo || Math.min(2.6, Math.max(.80, .95 * (1.05 / (e + .10)) ** .55));
}
function* parts(L) {
  const { v, env, mk, mw, vw, ew, buf } = D, lamps = L.lamps, dot = (w) => { let s = 0; for (let i = 0; i < 12; i++) s += w[i] * lamps[i]; return s; };
  for (let i = 0; i < mk.length; i++) mk[i] = Math.min(255, dot(mw[i]) * 255 + .5); U.uLMask.value.needsUpdate = true;
  const T = [[1, .70, .40], [1, .74, .45], [1, .60, .27]], one = (src, n, w, h, d, tex, lamp) => { const o = tex.image.data; for (let i = 0; i < n; i++) { const x = i % w, y = Math.floor(i / w) % h, z = Math.floor(i / (w * h)), p = src + i * 24, g = [L.chand, lamp(i), L.lantern]; for (let c = 0; c < 3; c++) { const q = ((z * h * 3 + y + c * h) * w + x) * 4; for (let k = 0; k < 4; k++) o[q + k] = half(v[p + c * 4 + k] * L.dusk + v[p + 12 + k] * g[0] * T[0][c] + v[p + 16 + k] * g[1] * T[1][c] + v[p + 20 + k] * g[2] * T[2][c]); } } tex.needsUpdate = true; };
  const vl = vw.map(dot); roomVol(v, vl, T, L); yield 1; one(NV * 24, NS, 48, 12, 2, U.uShf.value, (i) => lamps[Math.floor((i % 48) / 4)]); yield 2;
  const gl = R.getContext(), [e0, e1, e2, e3] = env, el = new Map(); let o = 0; for (let i = 0; i < D.tot; i++) { if (i && i % 26000 === 0) yield 3; let m = el.get(ew[i]); if (m === undefined) el.set(ew[i], m = dot(ew[i])); for (let c = 0; c < 3; c++, o++) buf[i * 4 + c] = Math.min(255, Math.sqrt((e0[o] * L.dusk + e1[o] * L.chand * T[0][c] + e2[o] * m * T[1][c] + e3[o] * L.lantern * T[2][c]) / 10) * 255 + .5); buf[i * 4 + 3] = 255; }
  yield 4; R.state.activeTexture(gl.TEXTURE0); R.state.bindTexture(gl.TEXTURE_CUBE_MAP, D.ct); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); let p = 0; for (let m = 0; m < EM; m++) { const n = EN >> m; for (let f = 0; f < 6; f++) { gl.texSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, m, 0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, buf.subarray(p, p + n * n * 4)); p += n * n * 4; } } R.state.bindTexture(gl.TEXTURE_CUBE_MAP, null);
}
function roomVol(v, vl, T, L) {                           // решётка комнаты записана слоями по высоте: (y, z, x) → текстура (x, y + канал·7, z)
  const o = U.uVol.value.image.data; for (let y = 0; y < 7; y++) for (let z = 0; z < 21; z++) for (let x = 0; x < 21; x++) { const p = ((y * 21 + z) * 21 + x) * 24, l = vl[z * 21 + x]; for (let c = 0; c < 3; c++) { const q = ((z * 21 + y + c * 7) * 21 + x) * 4; for (let k = 0; k < 4; k++) o[q + k] = half(v[p + c * 4 + k] * L.dusk + v[p + 12 + k] * L.chand * T[0][c] + v[p + 16 + k] * l * T[1][c] + v[p + 20 + k] * L.lantern * T[2][c]); } } U.uVol.value.needsUpdate = true;
}
})();

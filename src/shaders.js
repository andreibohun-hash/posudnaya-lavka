'use strict';
/* Шейдеры посуды: осколки и целые предметы, золотые швы, призраки мест, искры, карта высот кучи, слон.
   Общий свет — LIGHT.glsl (src/light.js): volLight, envLight, tone. Позы — упакованные uvec4, см. gfx.js */
window.SHADERS = (function () {
  const INST = `
layout(location = 0) in vec3 position; layout(location = 1) in vec2 uv; layout(location = 2) in vec4 aN; layout(location = 3) in uvec4 iA; layout(location = 4) in uvec4 iB;
uniform mat4 viewMatrix, projectionMatrix; uniform float uJolt, uT;
vec3 qr(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec4 u8(uint x) { return vec4(uvec4(x, x >> 8, x >> 16, x >> 24) & 255u) / 255.; }
vec4 iQ() { return normalize(vec4(unpackSnorm2x16(iB.x), unpackSnorm2x16(iB.y))); }
vec3 iP() { return uintBitsToFloat(iA.xyz); }
float iS() { return float(iA.w & 65535u) / 16384.; }
float iL() { return float(iA.w >> 16 & 255u); }
`;
  // куча затеняет сама себя: карта высот сверху (uHTex из LIGHT.glsl), шаги к главному свету и общий размытый слой
  const PILE = `
uniform vec4 uKeyA, uKeyB; uniform float uKeyMix;
float hAt(vec2 xz, float l) { return textureLod(uHTex, (xz - uHBox.xy) * uHBox.zw, l).r * uHMax; }
vec2 pileShade(vec3 p, vec3 n) {
  vec3 L = normalize(mix(normalize(uKeyA.xyz - p), normalize(uKeyB.xyz - p), uKeyMix)); L.y = max(L.y, .38); vec2 d = L.xz; float s = 0.;
  s = max(s, smoothstep(0., .012, hAt(p.xz + d * .012, .5) - p.y - L.y * .012 - .0035) * .75);
  s = max(s, smoothstep(0., .022, hAt(p.xz + d * .034, 1.2) - p.y - L.y * .034 - .003) * .9);
  s = max(s, smoothstep(0., .045, hAt(p.xz + d * .085, 2.2) - p.y - L.y * .085 - .002) * .8);
  s = max(s, smoothstep(0., .1, hAt(p.xz + d * .2, 3.2) - p.y - L.y * .2) * .6);
  float o = smoothstep(-.012, .15, hAt(p.xz, 4.2) - p.y) * .75 + smoothstep(.0, .05, hAt(p.xz, 2.) - p.y) * .35;
  return vec2(s, clamp(o, 0., 1.)) * uHOn;
}`;
  const HANDS = `
uniform vec4 uHand[2]; uniform vec4 uRing[2]; uniform vec3 uHandCol;
vec3 handLight(vec3 p, vec3 n) { vec3 c = vec3(0.); for (int i = 0; i < 2; i++) { vec3 d = uHand[i].xyz - p; float q = dot(d, d); c += uHandCol * uHand[i].w * max(dot(n, d) / sqrt(q) * .72 + .28, 0.) / (q * 5.5 + .22); } return c; }
vec3 handSpec(vec3 p, vec3 r) { vec3 c = vec3(0.); for (int i = 0; i < 2; i++) { vec3 d = uHand[i].xyz - p; float q = dot(d, d); c += uHandCol * uHand[i].w * pow(max(dot(r, d / sqrt(q)), 0.), 46.) / (q * 3. + .25); } return c; }
float ringLight(vec3 p) { float a = 0.; for (int i = 0; i < 2; i++) { float d = distance(p.xz, uRing[i].xy), r = uRing[i].z; a += uRing[i].w * (exp(-pow((d - r) / .011, 2.)) + .10 * exp(-pow((d - r) / .05, 2.))); } return a; }
`;
  const VS = INST + `
out vec3 vP, vN, vDif; out vec2 vUv; flat out float vL; flat out int vM; flat out vec4 vK;
void main() {
  vec4 q = iQ(); vec3 p = iP() + qr(q, position * iS()), n = qr(q, aN.xyz / 127.); vK = u8(iB.z);
  if (vK.z > .7 && uJolt > 0.) { vec3 c = iP(); float h = fract(sin(dot(floor(c.xz * 24.), vec2(12.99, 78.23))) * 437.6); p.y += uJolt * uJolt * .045 * abs(sin(uT * (13. + h * 6.) + h * 6.)) * (.5 + h); }      // слон чихнул: посуда на полках подпрыгивает
  vP = p; vN = n; vUv = uv; vL = iL(); vM = int(aN.w + .5); vDif = volLight(p + n * .02, n); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
  // vK: x подсветка узора, y вспышка, z свой цвет освещённости на полке (1 — открыто), w — случайность
  const FS = `
precision highp sampler2DArray;
in vec3 vP, vN, vDif; in vec2 vUv; flat in float vL; flat in int vM; flat in vec4 vK; out vec4 o;
uniform sampler2DArray uSvc; uniform vec3 cameraPosition; uniform float uDim, uGold[12]; uniform vec3 uCol[12];
` + PILE + HANDS + `
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP); float nv = max(dot(N, V), 0.); int L = int(vL + .5);
  vec3 tx = texture(uSvc, vec3(vUv, vL)).rgb, alb = vM == 2 ? vec3(.72, .665, .58) : vM == 3 ? vec3(.80, .785, .75) : tx; float br = vM == 2 ? 1. : 0.;
  float gr = tx.g / max(tx.r, .001), bl = tx.b / max(tx.r, .001), gold = vM > 1 ? 0. : uGold[L] * smoothstep(.42, .16, bl) * smoothstep(.27, .38, gr) * smoothstep(.80, .66, gr) * smoothstep(.09, .28, tx.r);
  vec2 sh = pileShade(vP, N) * step(vK.z, .5); float shelf = vK.z > .5 ? (vK.z - .5) * 2. : 1.;
  vec3 dif = (vDif + streetLight(vP, N) * step(vK.z, .7)) * (1. - .62 * sh.x) * (1. - .72 * sh.y) * shelf + handLight(vP, N) * (1. - .45 * sh.x) * (1. - .5 * sh.y);
  vec3 c = alb * dif, R = reflect(-V, N); float fr = .042 + .5 * pow(1. - nv, 5.), rough = mix(.24, .75, br);
  vec3 env = envLight(vP, R, rough) * (1. - .55 * sh.x) * (1. - .8 * sh.y) * shelf;
  c = mix(c, c * .35 + env * vec3(1.15, .80, .38), gold * .8); c += (env * fr + handSpec(vP, R) * .05) * (1. - .85 * br) * (1. - gold * .6);
  float lu = dot(c, vec3(.3, .6, .1)); c = mix(c, mix(vec3(lu), c, .55) * .5, uDim * (1. - min(1., vK.x * 1.25)));
  vec3 hi = mix(uCol[L], vec3(1., .84, .55), .6); c *= 1. + vK.x * .45; c += hi * vK.x * .55 * pow(1. - nv, 3.) + (alb * .55 + vec3(1., .72, .34) * (.05 + 1.3 * pow(1. - nv, 2.2))) * vK.y;
  c += vec3(1., .74, .38) * ringLight(vP) * .55 * step(vK.z, .5);
  o = vec4(tone(c), 1.);
}`;
  // золотая жила: металл, при сборке раскалена
  const FS_GOLD = `
in vec3 vP, vN, vDif; in vec2 vUv; flat in float vL; flat in int vM; flat in vec4 vK; out vec4 o; uniform vec3 cameraPosition;
void main() { vec3 N = normalize(vN), V = normalize(cameraPosition - vP); float nv = max(dot(N, V), 0.); vec3 e = envLight(vP, reflect(-V, N), .32), c = vec3(1., .69, .30) * (vDif * .55 + e * .9) + vec3(1., .82, .55) * pow(1. - nv, 4.) * .2; c = mix(c, vec3(3.4, 2.1, .85), vK.y); o = vec4(tone(c), 1.); }`;
  // место на полке ждёт вещь: полупрозрачная тень со светлой кромкой — видна и на тёмной, и на светлой стенке
  const FS_GHOST = `
in vec3 vP, vN, vDif; in vec2 vUv; flat in float vL; flat in int vM; flat in vec4 vK; out vec4 o; uniform vec3 cameraPosition; uniform float uT;
void main() { vec3 N = normalize(vN), V = normalize(cameraPosition - vP); float f = pow(1. - abs(dot(N, V)), 2.2); vec3 c = mix(vec3(.80, .88, 1.), vec3(1., .78, .38), vK.x); float a = f * (.52 + .5 * vK.x) + .09 * vK.x * (.6 + .4 * sin(uT * 3. + vP.y * 9.)), d = .26 + .10 * vK.x; o = vec4((c * a + vec3(.05, .055, .07) * d * (1. - a)) * vK.w, (d * (1. - a) + a * .75) * vK.w); }`;
  const VS_H = INST + `out float vH; void main() { vec3 p = iP() + qr(iQ(), position * iS()); vH = p.y / uHMax; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`;
  const FS_H = `in float vH; out vec4 o; void main() { o = vec4(clamp(vH, 0., 1.), 0., 0., 1.); }`;
  // искры и пыль: квадраты к камере. iA: xyz начало, w рождение; iB: xyz скорость, w вид и размер
  const VS_SPARK = `
layout(location = 0) in vec3 position; layout(location = 3) in vec4 iA; layout(location = 4) in vec4 iB; layout(location = 5) in vec4 iC;
uniform mat4 viewMatrix, projectionMatrix; uniform float uT; out vec2 vQ; out vec4 vC;
void main() { float a = uT - iA.w, l = iC.x, k = clamp(a / l, 0., 1.); vec3 p = iA.xyz + iB.xyz * (1. - exp(-a * iC.z)) / max(iC.z, .001) + vec3(0., -.5 * iC.w * a * a, 0.); float s = iB.w * (iC.y > .5 ? (.5 + 1.6 * k) : (1. - k * k)) * step(0., a) * step(a, l);
  vec4 v = viewMatrix * vec4(p, 1.); v.xy += position.xy * s; vQ = position.xy * 2.; vC = iC.y > .5 ? vec4(vec3(.55, .52, .47), .22 * (1. - k) * min(1., k * 8.)) : vec4(mix(vec3(1., .93, .72), vec3(1., .58, .2), k), (1. - k)); vC.a *= step(a, l); gl_Position = projectionMatrix * v; if (s <= 0.) gl_Position = vec4(2., 2., 2., 1.); }`;
  const FS_SPARK = `in vec2 vQ; in vec4 vC; out vec4 o; void main() { float d = length(vQ), a = vC.a * (exp(-d * d * 5.) - .0067) ; if (a < .003) discard; o = vec4(vC.rgb * a, vC.r > .9 ? 0. : a); }`;
  return { VS, FS, FS_GOLD, FS_GHOST, VS_H, FS_H, VS_SPARK, FS_SPARK, PILE, HANDS, INST };
})();

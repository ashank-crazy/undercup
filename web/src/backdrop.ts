// The page background: a small ray-marched still life (a dice cup tipped up
// over its dice, on a tavern table) printed as a two-ink halftone.
//
// Pass 1 renders the scene's brightness into a low-resolution texture.
// Pass 2 turns that into a rotated dot screen at full resolution, so the dots
// stay crisp at any size, and mixes the page's two inks with a little grain.

export type Scene = "lobby" | "table" | "how";

type Look = {
  ink: string; // the colour of the shadows and mid-tones
  deep: string; // the darkest ink, under the dots
  paper: string; // the colour of the dots and of the page's text
  cam: [number, number, number];
  target: [number, number, number];
  at: [number, number]; // where the cup sits on screen, as fractions of width and height
  lift: number; // how far the cup is tipped up, in radians
  exposure: number;
  veil: number; // how much the side with the text is darkened
};

export const LOOKS: Record<Scene, Look> = {
  lobby: {
    ink: "#2136d4",
    deep: "#050a33",
    paper: "#f4e3ab",
    cam: [-1.7, 1.3, -4.7],
    target: [0.1, 0.45, -0.5],
    at: [0.76, 0.46],
    lift: 0.36,
    exposure: 1.2,
    veil: 0.55,
  },
  table: {
    ink: "#0d6a5d",
    deep: "#021a16",
    paper: "#f2e8cc",
    cam: [-1.1, 2.7, -4.4],
    target: [0.15, 0.3, -0.45],
    at: [0.8, 0.32],
    lift: 0.1,
    exposure: 1.2,
    veil: 0.62,
  },
  how: {
    ink: "#5b2bc9",
    deep: "#0f0630",
    paper: "#efe1f6",
    cam: [-1.25, 0.85, -3.7],
    target: [0.05, 0.42, -0.55],
    at: [0.72, 0.42],
    lift: 0.62,
    exposure: 1.5,
    veil: 0.58,
  },
};

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMMON = `
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
`;

const PLATE = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uTarget;
uniform vec2 uShift;
uniform float uLift;
uniform float uExposure;
uniform float uVeil;
uniform float uWide;
uniform vec3 uDiePos[5];
uniform mat3 uDieRot[5];
${COMMON}
const float H = 1.75, RM = 0.86, RT = 0.72, TH = 0.07, DH = 0.27;

float sdRoundBox(vec3 p, float b, float r) {
  vec3 q = abs(p) - vec3(b - r);
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

// Distance, in a face's plane, to the nearest pip of that face.
float pip2(vec2 u, int v) {
  const float s = 0.125;
  float d = 1e3;
  vec2 q = u.x < 0.0 ? -u : u;
  if (v == 1 || v == 3 || v == 5) d = min(d, length(u));
  if (v >= 2) d = min(d, length(q - vec2(s, s)));
  if (v >= 4) d = min(d, length(q - vec2(s, -s)));
  if (v == 6) d = min(d, length(vec2(abs(u.x) - s, u.y)));
  return d;
}

// x: distance to the nearest pip, y: depth along the face's normal.
vec2 face(vec3 q) {
  vec3 a = abs(q);
  if (a.y >= a.x && a.y >= a.z) return vec2(pip2(q.xz, q.y > 0.0 ? 1 : 6), a.y);
  if (a.x >= a.z) return vec2(pip2(q.zy, q.x > 0.0 ? 2 : 5), a.x);
  return vec2(pip2(q.xy, q.z > 0.0 ? 3 : 4), a.z);
}

float sdDie(vec3 q) {
  float d = sdRoundBox(q, DH, 0.055);
  if (d < 0.05) {
    vec2 f = face(q);
    d = max(d, -(length(vec2(f.x, f.y - (DH + 0.035))) - 0.06));
  }
  return d;
}

// The cup stands mouth-down with its mouth centred on the origin, tipped up
// about the far point of its rim.
vec3 cupLocal(vec3 p) {
  vec3 q = p - vec3(0.0, 0.0, RM);
  q.yz = rot(-uLift) * q.yz;
  return q + vec3(0.0, 0.0, RM);
}

float sdCup(vec3 q) {
  float r = length(q.xz);
  float R = mix(RM, RT, clamp(q.y / H, 0.0, 1.0));
  float side = (r - R) * 0.99;
  float solid = max(side, max(-q.y, q.y - H));
  float cavity = max(side + TH, q.y - (H - TH));
  float d = max(solid, -cavity) - 0.006;
  float b1 = length(vec2(r - (RM + 0.012), q.y - 0.12)) - 0.05;
  float yb = H - 0.24;
  float b2 = length(vec2(r - (mix(RM, RT, yb / H) + 0.01), q.y - yb)) - 0.045;
  return min(d, min(b1, b2));
}

vec2 map(vec3 p) {
  vec2 res = vec2(p.y, 1.0);
  float dc = sdCup(cupLocal(p));
  if (dc < res.x) res = vec2(dc, 2.0);
  for (int i = 0; i < 5; i++) {
    vec3 lp = p - uDiePos[i];
    if (length(lp) - 0.48 < res.x) {
      float dd = sdDie(lp * uDieRot[i]);
      if (dd < res.x) res = vec2(dd, 3.0 + float(i));
    }
  }
  return res;
}

vec3 nor(vec3 p) {
  const vec2 e = vec2(1.0, -1.0) * 0.0015;
  return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
}

float shadow(vec3 ro, vec3 rd) {
  float res = 1.0, t = 0.02;
  for (int i = 0; i < 48; i++) {
    float h = map(ro + rd * t).x;
    res = min(res, 9.0 * h / t);
    t += clamp(h, 0.01, 0.25);
    if (res < 0.002 || t > 8.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float ao(vec3 p, vec3 n) {
  float o = 0.0, s = 1.0;
  for (int i = 0; i < 5; i++) {
    float h = 0.02 + 0.09 * float(i);
    o += (h - map(p + n * h).x) * s;
    s *= 0.72;
  }
  return clamp(1.0 - 1.9 * o, 0.0, 1.0);
}

float sky(vec3 rd) {
  float g = 0.05 + 0.16 * smoothstep(-0.05, 0.55, rd.y);
  g += 0.16 * smoothstep(0.35, 0.95, fbm(rd.xy * 2.6 + vec2(uTime * 0.012, 0.0)));
  return g;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = (frag - 0.5 * uRes) / uRes.y - uShift;
  vec3 ro = uCam;
  vec3 ww = normalize(uTarget - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.9 * ww);

  float t = 0.0, id = -1.0;
  for (int i = 0; i < 120; i++) {
    vec2 h = map(ro + rd * t);
    if (h.x < 0.0006 * t) { id = h.y; break; }
    t += h.x * 0.9;
    if (t > 40.0) break;
  }

  float lum = sky(rd);
  if (id > 0.0) {
    vec3 p = ro + rd * t;
    vec3 n = nor(p);
    float alb = 0.2, gloss = 16.0, specK = 0.15;
    if (id < 1.5) {
      alb = 0.15 + 0.1 * fbm(vec2(p.x * 0.7, p.z * 7.0));
      float sz = fract(p.z * 0.85 + 0.3);
      alb *= mix(0.5, 1.0, smoothstep(0.0, 0.025, sz) * smoothstep(1.0, 0.975, sz));
    } else if (id < 2.5) {
      vec3 q = cupLocal(p);
      float R = mix(RM, RT, clamp(q.y / H, 0.0, 1.0));
      bool band = length(q.xz) > R + 0.012;
      alb = band ? 0.5 : 0.16 + 0.07 * fbm(vec2(atan(q.z, q.x) * 3.0, q.y * 5.0));
      gloss = band ? 70.0 : 22.0;
      specK = band ? 1.0 : 0.35;
    } else {
      int k = int(id - 3.0 + 0.5);
      vec2 f = face((p - uDiePos[k]) * uDieRot[k]);
      alb = f.x < 0.05 ? 0.05 : 0.85;
      gloss = 48.0;
      specK = 0.45;
    }
    vec3 L = normalize(vec3(-0.55, 0.95, -0.5));
    float pool = smoothstep(5.5, 0.6, length(p.xz - vec2(-0.2, -0.6)));
    float dif = max(dot(n, L), 0.0) * shadow(p + n * 0.003, L) * pool;
    float occ = ao(p, n);
    vec3 hv = normalize(L - rd);
    float spe = pow(max(dot(n, hv), 0.0), gloss) * dif * specK;
    vec3 R2 = normalize(vec3(0.75, 0.45, 0.9));
    float rim = pow(1.0 - max(dot(n, -rd), 0.0), 2.5) * max(dot(n, R2), 0.0);
    float fill = (0.35 + 0.65 * clamp(0.5 + 0.5 * n.y, 0.0, 1.0)) * 0.14 * occ;
    float lit = alb * (1.7 * dif + fill) + spe + rim * (alb * 1.2 + 0.12);
    lum = mix(lit, lum, 1.0 - exp(-0.006 * t * t));
  }

  lum = 1.0 - exp(-lum * uExposure);
  lum = pow(lum, 0.85);

  // Darken the side where the text sits: the left on wide screens, the top on narrow ones.
  vec2 s = frag / uRes;
  float clear = uWide > 0.5 ? smoothstep(0.18, 0.62, s.x) : smoothstep(0.5, 0.12, s.y);
  lum *= mix(1.0 - uVeil, 1.0, clear);
  o = vec4(vec3(lum), 1.0);
}`;

const SCREEN = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uPlate;
uniform vec2 uRes;
uniform float uCell;
uniform float uSeed;
uniform vec3 uInk;
uniform vec3 uDeep;
uniform vec3 uPaper;
${COMMON}
void main() {
  vec2 fc = gl_FragCoord.xy;
  mat2 R = rot(0.5236);
  mat2 Ri = rot(-0.5236);
  vec2 p = R * fc;
  vec2 cell = floor(p / uCell);
  vec2 off = sign(p - (cell + 0.5) * uCell);
  float m = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 c = (cell + 0.5 + vec2(i & 1, i >> 1) * off) * uCell;
    float L = smoothstep(0.16, 0.95, texture(uPlate, (Ri * c) / uRes).r);
    float d = length(p - c) - uCell * 0.78 * sqrt(L);
    m = max(m, 1.0 - smoothstep(-0.8, 0.8, d));
  }
  float tone = texture(uPlate, fc / uRes).r;
  vec3 base = mix(uDeep, uInk, smoothstep(0.02, 0.24, tone));
  vec3 col = mix(base, uPaper, m);
  col += (hash(fc + uSeed) - 0.5) * 0.05;
  o = vec4(col, 1.0);
}`;

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

type Mat3 = number[];
const rx = (a: number): Mat3 => [1, 0, 0, 0, Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a)];
const ry = (a: number): Mat3 => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)];
const rz = (a: number): Mat3 => [Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 1];
function mul(a: Mat3, b: Mat3): Mat3 {
  // Column-major 3x3 product a*b.
  const o: number[] = [];
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
  return o;
}
// Turns a die so the given face is on top. In the die's own frame +Y is 1,
// -Y 6, +X 2, -X 5, +Z 3 and -Z 4.
const UP: Record<number, Mat3> = {
  1: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  6: rx(Math.PI),
  2: rz(Math.PI / 2),
  5: rz(-Math.PI / 2),
  3: rx(-Math.PI / 2),
  4: rx(Math.PI / 2),
};

const DH = 0.27;
const DICE: { at: [number, number]; top: number; yaw: number }[] = [
  { at: [-0.18, -0.08], top: 5, yaw: 0.45 },
  { at: [0.3, 0.18], top: 2, yaw: 1.1 },
  { at: [-0.62, -1.25], top: 6, yaw: 0.7 },
  { at: [0.5, -1.5], top: 4, yaw: -0.35 },
  { at: [-1.55, -0.55], top: 1, yaw: 0.2 },
];

const nums = (l: Look) => [...l.cam, ...l.target, ...l.at, l.lift, l.exposure, l.veil, ...rgb(l.ink), ...rgb(l.deep), ...rgb(l.paper)];

function compile(gl: WebGL2RenderingContext, frag: string): WebGLProgram {
  const prog = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, VERT],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader");
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link");
  return prog;
}

/** Sets the page's ink colours, which the stylesheet reads. */
export function paint(scene: Scene) {
  const l = LOOKS[scene];
  const s = document.documentElement.style;
  s.setProperty("--ink", l.ink);
  s.setProperty("--deep", l.deep);
  s.setProperty("--paper", l.paper);
}

export type Backdrop = { setScene(s: Scene): void; stop(): void };

export function startBackdrop(canvas: HTMLCanvasElement, scene: Scene): Backdrop | null {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power", preserveDrawingBuffer: true });
  if (!gl) return null;
  let plate: WebGLProgram, screen: WebGLProgram;
  try {
    plate = compile(gl, PLATE);
    screen = compile(gl, SCREEN);
  } catch (e) {
    console.warn("backdrop:", e);
    return null;
  }
  const U = (p: WebGLProgram) => (n: string) => gl.getUniformLocation(p, n);
  const pu = U(plate);
  const su = U(screen);

  const tex = gl.createTexture()!;
  const fbo = gl.createFramebuffer()!;
  let pw = 0,
    ph = 0;

  gl.useProgram(plate);
  DICE.forEach((d, i) => {
    gl.uniform3f(pu(`uDiePos[${i}]`), d.at[0], DH, d.at[1]);
    gl.uniformMatrix3fv(pu(`uDieRot[${i}]`), false, mul(ry(d.yaw), UP[d.top]));
  });

  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  let from = nums(LOOKS[scene]);
  let to = from;
  let blendStart = 0;
  let cur = from;
  let raf = 0;
  let last = 0;
  let dirty = true;
  let slow = 0;
  let drawn = 0;
  let alive = true;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (w === canvas.width && h === canvas.height && pw) return;
    canvas.width = w;
    canvas.height = h;
    const scale = Math.min(1, 760 / canvas.clientWidth) * 0.5;
    pw = Math.max(64, Math.round(canvas.clientWidth * scale));
    ph = Math.max(64, Math.round(canvas.clientHeight * scale));
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, pw, ph, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fbo);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, tex, 0);
    dirty = true;
  }

  function draw(now: number) {
    const g = gl!;
    const k = Math.min(1, (now - blendStart) / 1100);
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    cur = from.map((v, i) => v + (to[i] - v) * e);
    const t = still.matches ? 0 : now / 1000;
    pointer.x += (pointer.tx - pointer.x) * 0.05;
    pointer.y += (pointer.ty - pointer.y) * 0.05;

    const aspect = canvas.clientWidth / canvas.clientHeight;
    const wide = aspect > 0.95;
    const [cx, cy, cz, tx, ty, tz, ax, ay, lift, exposure, veil] = cur;
    // On narrow screens the cup moves down and back, under the text.
    const atx = wide ? ax : 0.6;
    const aty = wide ? ay : 0.12;
    const back = wide ? 1.45 : 3.4;

    g.bindFramebuffer(g.FRAMEBUFFER, fbo);
    g.viewport(0, 0, pw, ph);
    g.useProgram(plate);
    g.uniform2f(pu("uRes"), pw, ph);
    g.uniform1f(pu("uTime"), t);
    g.uniform3f(
      pu("uCam"),
      tx + (cx - tx) * back + Math.sin(t * 0.21) * 0.22 + pointer.x * 0.35,
      ty + (cy - ty) * back + Math.sin(t * 0.13) * 0.06 + pointer.y * 0.2,
      tz + (cz - tz) * back,
    );
    g.uniform3f(pu("uTarget"), tx, ty, tz);
    g.uniform2f(pu("uShift"), (atx - 0.5) * aspect, aty - 0.5);
    g.uniform1f(pu("uLift"), lift + Math.sin(t * 0.37) * 0.018);
    g.uniform1f(pu("uExposure"), exposure);
    g.uniform1f(pu("uVeil"), wide ? veil : Math.max(veil, 0.82));
    g.uniform1f(pu("uWide"), wide ? 1 : 0);
    g.drawArrays(g.TRIANGLES, 0, 3);

    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.viewport(0, 0, canvas.width, canvas.height);
    g.useProgram(screen);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, tex);
    g.uniform1i(su("uPlate"), 0);
    g.uniform2f(su("uRes"), canvas.width, canvas.height);
    g.uniform1f(su("uCell"), 5 * (canvas.width / canvas.clientWidth));
    g.uniform1f(su("uSeed"), still.matches ? 0 : Math.floor(t * 12) % 97);
    g.uniform3f(su("uInk"), cur[11], cur[12], cur[13]);
    g.uniform3f(su("uDeep"), cur[14], cur[15], cur[16]);
    g.uniform3f(su("uPaper"), cur[17], cur[18], cur[19]);
    g.drawArrays(g.TRIANGLES, 0, 3);
  }

  function frame(now: number) {
    raf = 0;
    if (!alive) return;
    size();
    const moving = !still.matches && slow < 3;
    const blending = now - blendStart < 1200;
    if (dirty || blending || (moving && now - last > 1000 / 30)) {
      const t0 = performance.now();
      draw(now);
      gl!.finish();
      // On a slow machine, stop the slow drift and draw only when something changes.
      if (moving && ++drawn > 3 && performance.now() - t0 > 40) slow++;
      last = now;
      dirty = false;
    }
    if (moving || blending) raf = requestAnimationFrame(frame);
  }
  const kick = () => {
    dirty = true;
    if (!raf) raf = requestAnimationFrame(frame);
  };
  const onMove = (e: PointerEvent) => {
    pointer.tx = e.clientX / window.innerWidth - 0.5;
    pointer.ty = 0.5 - e.clientY / window.innerHeight;
  };
  const onVis = () => (document.hidden ? (cancelAnimationFrame(raf), (raf = 0)) : kick());
  window.addEventListener("resize", kick);
  window.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("visibilitychange", onVis);
  still.addEventListener("change", kick);
  kick();

  return {
    setScene(s) {
      const next = nums(LOOKS[s]);
      if (next.every((v, i) => v === to[i])) return;
      from = cur;
      to = next;
      blendStart = performance.now();
      kick();
    },
    stop() {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", kick);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", onVis);
      still.removeEventListener("change", kick);
    },
  };
}

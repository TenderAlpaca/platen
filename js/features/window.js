// At the window: a sheet held up to the light, or the ribbon.
//
// On the desk, a low lamp rakes across the sheet and every letter shows as a dent. Against the
// window the light comes through: the fibres cloud, the watermark appears, the type turns to
// silhouettes and holes glow. Turned over, it all reads backwards, and the dents stand up as
// bumps. Drag (or tilt a phone) to move the light.
//
// The backing sheet (if there's one behind the paper): blank, but pressed full of everything typed
// in front of it since it went in, sheet over sheet.
//
// The ribbon: everything struck since it was fitted, in order, whatever became of the paper —
// blacked out, burnt or thrown away. A film ribbon keeps each letter as a clean gap; a cloth
// one goes round and round, so letters pile up over each other.
//
// The sheet is drawn with WebGL (a bendable mesh, lit per pixel from a height map of the dents);
// the ribbon with a plain 2D canvas.

import { el, clamp, makeCanvas } from '../util.js';
import { dentsOf, livePages, ribbonLetters, backingLetters } from '../model.js';
import { PageSurface } from '../render/page.js';
import { PAPERS, machineById } from '../profiles.js';

/** Machines with a single-strike film ribbon: each letter cut out cleanly, one after another. */
const FILM = new Set(['selectric', 'executive', 'nakajima', 'swintec']);
/** How much light gets through a sheet (onionskin a lot, card-like bond little). */
const THROUGH = { bond: 0.3, cream: 0.27, aged: 0.28, onion: 0.72, legal: 0.34, notebook: 0.36 };
/** Paper that comes with a maker's watermark. */
const MARKS = { bond: 'Platen Bond', cream: 'Platen Laid', aged: 'Platen Bond', onion: 'Onion Skin' };
const hasFilter = (() => { try { return 'filter' in makeCanvas(1, 1).getContext('2d'); } catch { return false; } })();

// ── shaders ──────────────────────────────────────────────────────────────

const BG_VS = `attribute vec2 aP; varying vec2 vP; void main(){ vP = aP; gl_Position = vec4(aP, 0.0, 1.0); }`;
const BG_FS = `precision mediump float;
varying vec2 vP;
uniform float uMode; uniform vec2 uLight; uniform float uAspect;
void main(){
  vec2 p = vP;
  // The desk at night: dark wood, a pool of lamplight where the lamp is.
  float v = 1.0 - 0.35 * length(p * vec2(0.8, 1.0));
  vec3 desk = mix(vec3(0.06, 0.045, 0.035), vec3(0.16, 0.12, 0.09), v);
  float pool = exp(-dot((p - uLight) * vec2(uAspect, 1.0), (p - uLight) * vec2(uAspect, 1.0)) * 3.0);
  desk += vec3(0.32, 0.22, 0.12) * pool * 0.5;
  // A window by day: four panes of bright sky, the bars between them just out of focus.
  vec3 sky = mix(vec3(0.93, 0.95, 0.97), vec3(0.78, 0.85, 0.93), clamp(p.y * 0.5 + 0.5, 0.0, 1.0));
  float bars = smoothstep(0.035, 0.012, abs(p.x * uAspect - 0.02)) + smoothstep(0.03, 0.01, abs(p.y + 0.12));
  float frame = smoothstep(0.82, 0.92, abs(p.x)) + smoothstep(0.86, 0.96, abs(p.y));
  vec3 win = sky * (1.0 - 0.55 * clamp(bars, 0.0, 1.0)) * (1.0 - 0.7 * clamp(frame, 0.0, 1.0));
  win += vec3(0.08, 0.07, 0.05) * exp(-dot((p - uLight) * vec2(uAspect, 1.0), (p - uLight) * vec2(uAspect, 1.0)) * 2.0);
  gl_FragColor = vec4(mix(desk, win, uMode), 1.0);
}`;

const SHEET_VS = `attribute vec2 aUv;
uniform mat4 uProj; uniform mat4 uModel; uniform vec2 uSize; uniform float uBend; uniform vec3 uView;
varying vec2 vUv; varying vec3 vWorld; varying vec3 vN; varying vec3 vT; varying vec3 vB;
void main(){
  vUv = aUv;
  float bx = aUv.x * 2.0 - 1.0;
  vec3 p = vec3((aUv.x - 0.5) * uSize.x, (0.5 - aUv.y) * uSize.y, 0.0);
  // Held up, the sheet bows a little: its sides back, its foot hanging away.
  p.z = -uBend * (bx * bx * 0.5 + aUv.y * aUv.y * 0.35);
  float dzdx = -uBend * bx * 2.0 / uSize.x;
  float dzdy = uBend * aUv.y * 0.7 / uSize.y;
  mat3 R = mat3(uModel);
  vN = R * normalize(vec3(-dzdx, -dzdy, 1.0));
  vT = R * vec3(1.0, 0.0, dzdx);
  vB = R * vec3(0.0, 1.0, dzdy);
  vec4 w = uModel * vec4(p, 1.0);
  vWorld = w.xyz;
  vec4 cp = uProj * w;
  cp.xy = cp.xy * uView.x + uView.yz * cp.w; // looking closer: zoom and pan
  gl_Position = cp;
}`;

const SHEET_FS = `precision highp float;
varying vec2 vUv; varying vec3 vWorld; varying vec3 vN; varying vec3 vT; varying vec3 vB;
uniform sampler2D tColor; uniform sampler2D tDent;
uniform vec2 uTexel; uniform vec2 uSize; uniform float uMode; uniform vec3 uLight; uniform vec3 uEye;
uniform vec3 uPaper; uniform float uThrough; uniform float uDepth; uniform float uSeed; uniform float uLaid;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
float H(vec2 uv){ vec4 d = texture2D(tDent, uv); return d.r + d.g * 0.75; }
float Hs(vec2 uv){ // softened: the paper doesn't hold a sharp edge
  vec2 t = uTexel;
  return (H(uv) * 4.0 + H(uv + vec2(t.x, 0.0)) + H(uv - vec2(t.x, 0.0)) + H(uv + vec2(0.0, t.y)) + H(uv - vec2(0.0, t.y))) / 8.0;
}
void main(){
  vec4 col = texture2D(tColor, vUv);
  if (col.a < 0.35) discard; // a punched hole: whatever's behind shows through
  vec2 t = uTexel * 1.6;
  float hu = (Hs(vUv + vec2(t.x, 0.0)) - Hs(vUv - vec2(t.x, 0.0))) / (2.0 * t.x);
  float hv = (Hs(vUv + vec2(0.0, t.y)) - Hs(vUv - vec2(0.0, t.y))) / (2.0 * t.y);
  float h = Hs(vUv);
  // Dents go in from the front (z = -depth·h): seen from behind, the same shapes stand up.
  vec3 n = normalize(normalize(vN) + normalize(vT) * (uDepth * hu / uSize.x) - normalize(vB) * (uDepth * hv / uSize.y));
  bool front = gl_FrontFacing;
  if (!front) n = -n;
  float lum0 = dot(uPaper, vec3(0.299, 0.587, 0.114));
  float ink = clamp((1.0 - dot(col.rgb, vec3(0.299, 0.587, 0.114)) / lum0) * 1.5, 0.0, 1.0);
  vec2 fp = vUv * uSize * vec2(1.0, 1.0);
  float form = fbm(fp * 7.0 + uSeed) * 0.75 + fbm(fp * 26.0 - uSeed) * 0.25;
  float fibre = smoothstep(0.6, 0.92, fbm(fp * 150.0 + uSeed * 3.0));
  // Against the desk: lamplight from where it is, low, so every dent throws a shadow.
  vec3 L = normalize(uLight - vWorld);
  vec3 V = normalize(uEye - vWorld);
  float diff = max(dot(n, L), 0.0);
  float spec = pow(max(dot(reflect(-L, n), V), 0.0), 24.0) * 0.06;
  vec3 back = uPaper * (0.97 + 0.03 * form);
  // The back: plain paper, with the type showing faintly through, backwards.
  vec3 surf = front ? col.rgb : mix(back, back * (1.0 - 0.55 * ink), uThrough * 0.55);
  vec3 lamp = vec3(1.0, 0.93, 0.82);
  vec3 refl = surf * (0.4 + 0.85 * diff) * lamp + spec;
  // Against the window: light through the paper. Fibres cloud it, the watermark is thinner
  // paper, the type a shadow, the dents pressed thin.
  float wm = texture2D(tDent, vUv).b;
  float laid = uLaid * (0.5 + 0.5 * sin(vUv.y * uSize.y * 520.0)) * (1.0 - 0.6 * smoothstep(0.0, 0.004, abs(fract(vUv.x * uSize.x * 9.0) - 0.5) - 0.495));
  float T = uThrough * (0.72 + 0.56 * form) * (1.0 + 0.42 * wm) * (1.0 - 0.05 * laid) * (1.0 - 0.1 * fibre) * (1.0 + 0.22 * h);
  T *= 1.0 - 0.93 * ink;
  float glow = 0.7 + 0.45 * exp(-dot((vWorld.xy - uLight.xy), (vWorld.xy - uLight.xy)) * 2.2);
  vec3 sun = vec3(1.0, 0.97, 0.9) * glow * 3.0;
  vec3 tint = mix(vec3(1.0), uPaper, 0.55);
  vec3 trans = sun * T * tint + surf * 0.1 * (0.4 + 0.6 * max(dot(n, normalize(vec3(0.3, 0.5, 1.0))), 0.0));
  trans = vec3(1.0) - exp(-trans * 1.55); // bright, but not burnt out
  vec3 c = mix(refl, trans, uMode);
  gl_FragColor = vec4(c, 1.0);
}`;

// ── matrices ─────────────────────────────────────────────────────────────

function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
function mul(a, b) {
  const o = new Float32Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
    o[i * 4 + j] = s;
  }
  return o;
}
const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const translate = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);

// ── the sheet, in WebGL ─────────────────────────────────────────────────

class SheetLight {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    this.gl = gl;
    if (!gl) return;
    const prog = (vs, fs) => {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
      return { p, u };
    };
    this.bg = prog(BG_VS, BG_FS);
    this.sheet = prog(SHEET_VS, SHEET_FS);
    this.bgBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bgBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    // The sheet as a grid, so it can bend.
    const NX = 36, NY = 50, v = [], idx = [];
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) v.push(i / NX, j / NY);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    this.vBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    this.iBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    this.count = idx.length;
    this.tColor = gl.createTexture();
    this.tDent = gl.createTexture();
  }

  get ok() { return !!this.gl; }

  upload(tex, canvas) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setSheet(color, dent, pg) {
    this.upload(this.tColor, color);
    this.upload(this.tDent, dent);
    this.texel = [1 / color.width, 1 / color.height];
    this.aspect = pg.w / pg.h;
    const P = PAPERS[pg.paper] || PAPERS.bond;
    this.paper = P.base.map((c) => c / 255);
    this.through = THROUGH[pg.paper] ?? 0.3;
    this.laid = P.laid ? 1 : 0;
    this.seed = (pg.seed % 1000) / 37;
    // How deep a dent is, in sheet heights (a twentieth of a millimetre or so): deeper in thin paper.
    this.depth = pg.paper === 'onion' ? 0.0009 : 0.0007;
  }

  /** s: { mode 0..1, flip 0..1, tilt {x,y}, light {x,y} (−1..1 over the stage) } */
  render(s) {
    const gl = this.gl, c = this.canvas;
    gl.viewport(0, 0, c.width, c.height);
    const aspect = c.width / c.height;
    // Background.
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.bg.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bgBuf);
    const aP = gl.getAttribLocation(this.bg.p, 'aP');
    gl.enableVertexAttribArray(aP);
    gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(this.bg.u.uMode, s.mode);
    gl.uniform2f(this.bg.u.uLight, s.light.x, s.light.y);
    gl.uniform1f(this.bg.u.uAspect, aspect);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(aP);
    if (!this.paper) return;
    // The sheet: fitted to the stage, a little smaller held up than lying on the desk.
    const fov = 0.5, W = this.aspect, Hh = 1;
    const fit = Math.max(Hh / 0.86, W / (0.9 * aspect));
    const D = (fit / 2) / Math.tan(fov / 2) * (1 + 0.06 * s.mode);
    const proj = perspective(fov, aspect, 0.1, 50);
    const tiltX = s.tilt.y * 0.16 * s.mode, tiltY = s.tilt.x * 0.2 * s.mode;
    const model = mul(translate(0, 0, -D), mul(rotY(Math.PI * s.flip + tiltY), rotX(tiltX)));
    // Where the light is: on the desk, low over the point you're pointing at; at the window, behind.
    const half = Math.tan(fov / 2) * D;
    const lx = ((s.light.x - s.view.x) / s.view.z) * half * aspect, ly = ((s.light.y - s.view.y) / s.view.z) * half;
    const light = s.mode < 0.5 ? [lx, ly, -D + 0.16] : [lx, ly, -D - 1.2];
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.sheet.p);
    const u = this.sheet.u;
    gl.uniformMatrix4fv(u.uProj, false, proj);
    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniform2f(u.uSize, W, Hh);
    gl.uniform1f(u.uBend, 0.05 * s.mode);
    gl.uniform3f(u.uView, s.view.z, s.view.x, s.view.y);
    gl.uniform2f(u.uTexel, this.texel[0], this.texel[1]);
    gl.uniform1f(u.uMode, s.mode);
    gl.uniform3f(u.uLight, light[0], light[1], light[2]);
    gl.uniform3f(u.uEye, 0, 0, 0);
    gl.uniform3f(u.uPaper, this.paper[0], this.paper[1], this.paper[2]);
    gl.uniform1f(u.uThrough, this.through);
    gl.uniform1f(u.uDepth, this.depth * (s.depth ?? 1));
    gl.uniform1f(u.uSeed, this.seed);
    gl.uniform1f(u.uLaid, this.laid);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tColor); gl.uniform1i(u.tColor, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tDent); gl.uniform1i(u.tDent, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vBuf);
    const aUv = gl.getAttribLocation(this.sheet.p, 'aUv');
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iBuf);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    gl.disableVertexAttribArray(aUv);
  }
}

/** The maker's watermark, in the blue channel: thinner paper where it is. Invented: no real mill's. */
function drawWatermark(g, pg, scale, text) {
  if (!text) return;
  const cx = pg.w * 0.5 * scale, cy = pg.h * 0.62 * scale, R = pg.w * 0.13 * scale;
  g.save();
  g.strokeStyle = '#00f'; g.fillStyle = '#00f';
  g.globalAlpha = 0.85;
  // A platen roller in an oval: the mill's mark.
  g.lineWidth = R * 0.05;
  g.beginPath(); g.ellipse(cx, cy - R * 0.55, R * 0.95, R * 0.62, 0, 0, Math.PI * 2); g.stroke();
  g.lineWidth = R * 0.02;
  g.beginPath(); g.ellipse(cx, cy - R * 0.55, R * 0.82, R * 0.5, 0, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.roundRect(cx - R * 0.55, cy - R * 0.72, R * 1.1, R * 0.34, R * 0.17); g.fill();
  g.beginPath(); g.arc(cx - R * 0.68, cy - R * 0.55, R * 0.1, 0, Math.PI * 2); g.arc(cx + R * 0.68, cy - R * 0.55, R * 0.1, 0, Math.PI * 2); g.fill();
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `italic 600 ${R * 0.42}px Georgia, "Times New Roman", serif`;
  g.fillText(text, cx, cy + R * 0.42);
  g.restore();
}

// ── the ribbon, in 2D ─────────────────────────────────────────────────────

class RibbonView {
  constructor(app, canvas) {
    this.app = app;
    this.canvas = canvas;
    this.offset = 0;
    this.flip = 0;
  }

  set(S) {
    this.letters = ribbonLetters(S);
    this.m = S.m;
    this.film = FILM.has(S.m);
    this.pitch = 72 / (machineById(S.m).pitchCpi || 10);
    this.offset = Infinity; // start at the end: the last thing typed
  }

  /** Where letter i sits along the ribbon (points), and how far down it was struck. */
  place(i, mk) {
    const lower = mk.rb === 'red' ? 1 : 0;
    if (this.film) return { x: i * this.pitch * 1.05, y: 0, a: 1, lower };
    // A cloth ribbon creeps on less than a letter a strike, and reverses at each end.
    const L = 700, step = this.pitch * 0.72, pass = Math.floor(i / L), at = i % L;
    return { x: (pass % 2 ? L - 1 - at : at) * step, y: ((pass % 3) - 1) * 0.8, a: 0.5, lower };
  }

  get length() {
    const n = this.letters?.length || 0;
    if (!n) return 0;
    return this.film ? n * this.pitch * 1.05 : Math.min(n, 700) * this.pitch * 0.72;
  }

  draw() {
    const c = this.canvas, g = c.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2);
    const W = c.width, H = c.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    // The window behind it.
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#eef2f6'); sky.addColorStop(1, '#c9d6e4');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(40,36,30,0.28)';
    g.fillRect(W * 0.5 - 9 * dpr, 0, 18 * dpr, H);
    const k = clamp(H / 150, 1.6, 4.2); // device px per point
    const band = (this.film ? 34 : 38) * k, y0 = H / 2 - band / 2;
    const vw = W / k;
    const len = this.length;
    this.offset = clamp(Number.isFinite(this.offset) ? this.offset : len - vw * 0.8, -vw * 0.3, Math.max(-vw * 0.3, len - vw * 0.7));
    // The ribbon itself, slightly translucent where it's thin.
    const L = makeCanvas(W, Math.ceil(band)), r = L.getContext('2d');
    const two = !this.film && this.letters?.some((m) => m.rb === 'red');
    if (this.film) {
      const f = r.createLinearGradient(0, 0, 0, band);
      f.addColorStop(0, '#2a2a2e'); f.addColorStop(0.08, '#0c0c0e'); f.addColorStop(0.92, '#0c0c0e'); f.addColorStop(1, '#2a2a2e');
      r.fillStyle = f;
    } else r.fillStyle = '#1a1714';
    r.fillRect(0, 0, W, band);
    if (two) { r.fillStyle = '#5a120c'; r.fillRect(0, band / 2, W, band / 2); }
    if (!this.film) {
      // Woven: a faint weave catches the light.
      r.globalAlpha = 0.08;
      r.fillStyle = '#fff';
      for (let x = 0; x < W; x += 3 * dpr) r.fillRect(x, 0, 1, band);
      r.globalAlpha = 1;
    }
    // Where the type took the ink (or cut the film): the light comes through in its shape.
    const R = this.app.ink.atlasRes(k);
    r.globalCompositeOperation = 'destination-out';
    const from = this.offset - 20, to = this.offset + vw + 20;
    const letters = this.letters || [];
    for (let i = 0; i < letters.length; i++) {
      const mk = letters[i], P = this.place(i, mk);
      if (P.x < from || P.x > to) { if (this.film && P.x > to) break; continue; }
      const gl = this.app.ink.glyph(mk.m, mk.cpi, mk.ch, R, mk.f || 0, mk.w || 0);
      const half = two ? band / 2 : band;
      const cy = (two && P.lower ? band / 2 : 0) + half * 0.5 + (gl.fs * 0.34 + P.y) * k;
      const x = (P.x - this.offset) * k;
      r.save();
      r.globalAlpha = P.a;
      r.translate(this.flip ? W - x : x, cy);
      if (this.flip) r.scale(-1, 1);
      r.drawImage(gl.canvas, 0, -gl.oy / R * k, gl.canvas.width / R * k, gl.canvas.height / R * k);
      r.restore();
    }
    // The light, through what's left.
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 14 * dpr; g.shadowOffsetY = 6 * dpr;
    g.drawImage(L, 0, y0);
    g.restore();
    // The spool it came off, at the start.
    const sx = (0 - this.offset) * k;
    if (sx > -60 * dpr && sx < W) {
      g.fillStyle = '#5b544c';
      g.beginPath(); g.roundRect(sx - 26 * dpr, y0 - 10 * dpr, 22 * dpr, band + 20 * dpr, 6 * dpr); g.fill();
    }
  }
}

// ── the overlay ─────────────────────────────────────────────────────────

export class Window {
  constructor(app) {
    this.app = app;
    this.isOpen = false;
    this.subject = 'sheet';
    this.mode = 0; this.modeT = 0; this.flip = 0; this.flipT = 0;
    this.tilt = { x: 0, y: 0 }; this.tiltT = { x: 0, y: 0 };
    this.light = { x: 0.55, y: 0.45 }; this.lightT = { x: 0.55, y: 0.45 };
    this.view = { z: 1, x: 0, y: 0 }; this.viewT = { z: 1, x: 0, y: 0 }; // looking closer (zoom, and pan in clip space)
    const seg = (name, items, on) => {
      const g = el('div', { class: 'wn-seg', role: 'radiogroup', 'aria-label': name });
      for (const [id, label] of items) {
        g.append(el('button', { type: 'button', role: 'radio', 'aria-checked': 'false', 'data-v': id, onclick: () => on(id) }, label));
      }
      return g;
    };
    this.subjectSeg = seg('What to hold up', [['sheet', 'The sheet'], ['backing', 'The backing sheet'], ['ribbon', 'The ribbon']], (v) => this.show(v));
    this.modeSeg = seg('Where', [['desk', 'On the desk'], ['window', 'Against the window']], (v) => this.setMode(v === 'window' ? 1 : 0));
    this.flipBtn = el('button', { class: 'btn small', type: 'button', onclick: () => this.turnOver() }, 'Turn it over');
    this.tiltBtn = el('button', { class: 'btn small', type: 'button', hidden: true, onclick: () => this.askTilt() }, 'Tilt to move the light');
    this.takeOutBtn = el('button', { class: 'btn small primary', type: 'button', hidden: true, onclick: () => { this.close(); this.app.takeOutBacking(); } }, 'Take it out to rub it');
    this.title = el('h2', { class: 'wn-title', text: 'At the window' });
    this.gl = el('canvas', { class: 'wn-gl', 'aria-hidden': 'true' });
    this.rib = el('canvas', { class: 'wn-ribbon', 'aria-hidden': 'true', hidden: true });
    this.note = el('p', { class: 'wn-note', 'aria-live': 'polite' });
    this.prev = el('button', { class: 'btn icon', type: 'button', 'aria-label': 'Previous sheet', onclick: () => this.step(-1) }, '‹');
    this.next = el('button', { class: 'btn icon', type: 'button', 'aria-label': 'Next sheet', onclick: () => this.step(1) }, '›');
    this.count = el('span', { class: 'wn-count' });
    this.stage = el('div', { class: 'wn-stage' }, this.gl, this.rib);
    this.root = el('div', { id: 'window', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'At the window', hidden: true },
      el('div', { class: 'wn-head' }, this.title, this.subjectSeg, this.modeSeg, this.flipBtn, this.tiltBtn,
        el('button', { class: 'btn icon wn-close', type: 'button', 'aria-label': 'Put it down (Esc)', onclick: () => this.close() }, '✕')),
      this.stage,
      el('div', { class: 'wn-foot' }, el('div', { class: 'wn-nav' }, this.prev, this.count, this.next), this.note, this.takeOutBtn));
    document.querySelector('#ui').append(this.root);
    this.sheetLight = null;
    this.ribbon = new RibbonView(app, this.rib);
    // The light follows the pointer (or a finger). Two fingers, the wheel or a double click look
    // closer; with the right button or Shift held, dragging moves the sheet. On the ribbon, dragging
    // slides it along.
    let drag = null;
    const touches = new Map();
    this.stage.addEventListener('contextmenu', (e) => e.preventDefault());
    this.stage.addEventListener('pointerdown', (e) => {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.stage.setPointerCapture?.(e.pointerId);
      if (touches.size === 2 && this.subject !== 'ribbon') {
        const [a, b] = [...touches.values()];
        drag = { pinch: true, d: Math.hypot(a.x - b.x, a.y - b.y), m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view: { ...this.viewT } };
        return;
      }
      const pan = this.subject !== 'ribbon' && (e.button === 2 || e.button === 1 || e.shiftKey);
      drag = { x: e.clientX, y: e.clientY, off: this.ribbon.offset, pan, view: { ...this.viewT } };
      if (!pan) this.pointAt(e);
    });
    this.stage.addEventListener('pointermove', (e) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.subject === 'ribbon') {
        if (drag) { const k = clamp(this.rib.height / 150, 1.6, 4.2) / Math.min(devicePixelRatio || 1, 2); this.ribbon.offset = drag.off - (e.clientX - drag.x) / k * (this.ribbon.flip ? -1 : 1); this.ribbon.draw(); }
        return;
      }
      if (drag?.pinch && touches.size >= 2) {
        const [a, b] = [...touches.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        this.zoomAt(drag.view, (drag.view.z * d) / Math.max(20, drag.d), m, drag.m);
        return;
      }
      if (drag?.pan) {
        const r = this.stage.getBoundingClientRect();
        this.setView({ z: drag.view.z, x: drag.view.x + ((e.clientX - drag.x) / r.width) * 2, y: drag.view.y - ((e.clientY - drag.y) / r.height) * 2 });
        return;
      }
      if (e.pointerType === 'mouse' || drag) this.pointAt(e);
    });
    const up = (e) => { touches.delete(e.pointerId); if (!touches.size || drag?.pinch) drag = null; };
    this.stage.addEventListener('pointerup', up);
    this.stage.addEventListener('pointercancel', up);
    this.stage.addEventListener('dblclick', (e) => {
      if (this.subject === 'ribbon') return;
      this.zoomAt(this.viewT, this.viewT.z > 1.4 ? 1 : 2.8, { x: e.clientX, y: e.clientY });
    });
    this.stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.subject !== 'ribbon') { this.zoomAt(this.viewT, this.viewT.z * Math.exp(-e.deltaY * 0.0022), { x: e.clientX, y: e.clientY }); return; }
      this.ribbon.offset += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * 0.4 * (this.ribbon.flip ? -1 : 1);
      this.ribbon.draw();
    }, { passive: false });
    document.addEventListener('keydown', (e) => {
      if (!this.isOpen || this.app.dialogs.open) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
      if (this.subject === 'ribbon' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault(); e.stopPropagation();
        this.ribbon.offset += (e.key === 'ArrowRight' ? 1 : -1) * 40 * (e.shiftKey ? 6 : 1) * (this.ribbon.flip ? -1 : 1);
        this.ribbon.draw();
      } else if (this.subject === 'sheet' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && /^(BUTTON|DIV|CANVAS)$/.test(e.target?.tagName || '')) {
        e.preventDefault(); e.stopPropagation();
        this.step(e.key === 'ArrowRight' ? 1 : -1);
      }
    }, true);
    addEventListener('resize', () => { if (this.isOpen) { this.size(); this.frame(); } });
    this.onTilt = (e) => {
      if (e.gamma == null || e.beta == null) return;
      this.tiltT = { x: clamp(e.gamma / 28, -1, 1), y: clamp((e.beta - 40) / 28, -1, 1) };
      this.lightT = { x: clamp(e.gamma / 35, -1, 1), y: clamp(-(e.beta - 40) / 35, -1, 1) };
      this.frame();
    };
  }

  /**
   * Hold a sheet up (or the ribbon). By default the sheet on show in the machine; from your files,
   * any document's state and sheet.
   */
  open({ state, page, title, subject = 'sheet' } = {}) {
    const app = this.app;
    if (app.props?.held) app.props.putDown(true);
    if (app.menu?.isOpen) app.menu.close();
    this.S = state || app.state;
    this.own = !state;
    this.docTitle = title || app.doc.title || 'Untitled';
    const live = livePages(this.S).map(({ pg }) => pg.idx);
    this.pages = live;
    const want = page ?? app.viewPage;
    this.at = Math.max(0, live.indexOf(live.includes(want) ? want : live[live.length - 1]));
    this.isOpen = true;
    this.root.hidden = false;
    document.body.classList.add('window-open');
    requestAnimationFrame(() => this.root.classList.add('in'));
    app.audio.ensure();
    app.audio.pageTurn?.();
    this.tiltBtn.hidden = !(typeof DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches);
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission !== 'function') addEventListener('deviceorientation', this.onTilt);
    this.view = { z: 1, x: 0, y: 0 }; this.viewT = { z: 1, x: 0, y: 0 };
    this.size();
    // The backing sheet is there to look at only if there's one behind the paper.
    this.subjectSeg.querySelector('[data-v=backing]').hidden = this.S.backingAt == null;
    this.show(subject === 'backing' && this.S.backingAt == null ? 'sheet' : subject);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.remove('in');
    document.body.classList.remove('window-open');
    removeEventListener('deviceorientation', this.onTilt);
    cancelAnimationFrame(this.raf); this.raf = 0;
    setTimeout(() => { if (!this.isOpen) this.root.hidden = true; }, 220);
    this.app.input.focus();
  }

  async askTilt() {
    try {
      const r = await DeviceOrientationEvent.requestPermission?.();
      if (r && r !== 'granted') { this.app.ui.toast('Without motion access, drag to move the light', { ms: 2600 }); return; }
    } catch { /* not asked */ }
    addEventListener('deviceorientation', this.onTilt);
    this.tiltBtn.hidden = true;
  }

  size() {
    const r = this.stage.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    for (const c of [this.gl, this.rib]) { c.width = Math.max(2, Math.round(r.width * dpr)); c.height = Math.max(2, Math.round(r.height * dpr)); }
  }

  show(subject) {
    this.subject = subject;
    for (const b of this.subjectSeg.children) b.setAttribute('aria-checked', String(b.dataset.v === subject));
    const sheet = subject !== 'ribbon';
    this.gl.hidden = !sheet;
    this.rib.hidden = sheet;
    this.modeSeg.hidden = !sheet;
    this.root.querySelector('.wn-nav').hidden = subject !== 'sheet';
    this.takeOutBtn.hidden = !(subject === 'backing' && this.own);
    if (subject === 'sheet') { this.loadSheet(); return; }
    if (subject === 'backing') { this.loadBacking(); return; }
    this.ribbon.set(this.S);
    this.ribbon.flip = 0;
    const n = this.ribbon.letters.length, prof = machineById(this.S.m);
    this.title.textContent = `The ribbon: ${prof.name}`;
    this.note.textContent = !n ? 'Nothing on this ribbon yet: it was fitted after the last letter typed on this machine.'
      : this.ribbon.film
        ? `${n.toLocaleString('en-GB')} letters since it was fitted, in order, each one a clean gap in the film. It only moves when a key strikes, so there are no spaces. Whatever was blacked out, burnt or thrown away is here too. Drag to read along.`
        : `${n.toLocaleString('en-GB')} letters since it was fitted. A cloth ribbon creeps along and reverses at the ends, so the letters pile up over each other: easy to read only near the start. Drag to read along.`;
    this.ribbon.draw();
  }

  setMode(m) {
    this.modeT = m;
    for (const b of this.modeSeg.children) b.setAttribute('aria-checked', String((b.dataset.v === 'window') === (m === 1)));
    this.noteFor();
    this.frame();
  }

  turnOver() {
    if (this.subject === 'ribbon') { this.ribbon.flip = this.ribbon.flip ? 0 : 1; this.ribbon.draw(); return; }
    this.flipT = this.flipT ? 0 : 1;
    this.app.audio.pageTurn?.();
    this.noteFor();
    this.frame();
  }

  step(d) {
    const n = this.pages.length;
    const to = clamp(this.at + d, 0, n - 1);
    if (to === this.at) return;
    this.at = to;
    this.app.audio.pageTurn?.();
    this.loadSheet();
  }

  noteFor() {
    if (this.subject === 'ribbon') return;
    const back = this.flipT === 1, win = this.modeT === 1;
    if (this.subject === 'backing') {
      const n = this.dents?.own ?? 0;
      this.note.textContent = !n ? 'The backing sheet: nothing pressed into it yet.'
        : `The backing sheet: ${n.toLocaleString('en-GB')} letters pressed into it from the sheets in front, one page over another. ${win ? 'Against the light they show faintly.' : 'Move the lamp low across it to read the dents.'} Scroll or pinch to look closer.`;
      return;
    }
    const behind = this.dents?.behind ?? 0;
    const prevNote = behind ? ` This was a backing sheet: the letters typed in front of it are pressed in too.` : '';
    this.note.textContent = win
      ? (back ? 'From the back, against the light: everything reads backwards.' : 'Against the window: the fibres, the watermark, and the type as shadows.') + ' Drag (or tilt) to move it in the light; scroll or pinch to look closer.'
      : (back ? 'The back: every letter stands up as a bump, backwards.' : 'A low lamp across the sheet: every letter is a dent.') + prevNote + ' Drag to move the lamp; scroll or pinch to look closer.';
  }

  async loadSheet() {
    const app = this.app, S = this.S, idx = this.pages[this.at];
    const pg = S.pages[idx];
    this.count.textContent = this.pages.length ? `Sheet ${this.at + 1} of ${this.pages.length}` : '';
    this.prev.disabled = this.at <= 0;
    this.next.disabled = this.at >= this.pages.length - 1;
    this.title.textContent = this.docTitle;
    if (!pg) return;
    if (!this.sheetLight) {
      try { this.sheetLight = new SheetLight(this.gl); } catch (e) { this.sheetLight = null; }
    }
    if (!this.sheetLight?.ok) {
      this.note.textContent = 'Holding a sheet to the light needs WebGL, and this browser has it switched off. The ribbon still works.';
      return;
    }
    const { own, behind } = dentsOf(S, idx);
    await this.paint(pg, own, behind);
  }

  /** The backing sheet: blank paper the size of the sheet in front, pressed with every letter since it went in. */
  async loadBacking() {
    const app = this.app, S = this.S;
    const front = S.pages[S.page] || S.pages[0];
    this.title.textContent = 'The backing sheet';
    if (!this.sheetLight) { try { this.sheetLight = new SheetLight(this.gl); } catch { this.sheetLight = null; } }
    if (!this.sheetLight?.ok || !front) { this.note.textContent = 'Holding a sheet to the light needs WebGL, and this browser has it switched off.'; return; }
    const pg = { idx: -1, paper: 'bond', size: front.size, w: front.w, h: front.h, seed: (front.seed ^ 0x5bd1e995) >>> 0, y0: front.y0, marks: [] };
    await this.paint(pg, backingLetters(S), [], 0.8);
  }

  /** Render a sheet and its dents into the light: `own` pressed in from the front, `behind` fainter. */
  async paint(pg, own, behind, ownAlpha = 1) {
    const app = this.app;
    const token = (this.loading = {});
    const scale = clamp(Math.min(4096 / pg.h, 2600 / pg.w), 1.4, matchMedia('(pointer: coarse)').matches ? 2 : 2.6);
    const color = await PageSurface.renderFull(app.ink, pg, scale, {});
    if (this.loading !== token || !this.isOpen) return;
    this.dents = { own: own.length, behind: behind.length };
    const W = color.width, H = color.height;
    const layer = (marks, alpha, colour) => {
      const c = makeCanvas(W, H), g = c.getContext('2d');
      g.setTransform(scale, 0, 0, scale, 0, 0);
      app.ink.drawDents(g, marks, scale, alpha);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = colour; g.fillRect(0, 0, W, H);
      return c;
    };
    const dent = makeCanvas(W, H), d = dent.getContext('2d');
    d.fillStyle = '#000'; d.fillRect(0, 0, W, H);
    d.globalCompositeOperation = 'lighter';
    if (hasFilter) d.filter = `blur(${(0.35 * scale).toFixed(2)}px)`;
    d.drawImage(layer(own, ownAlpha, '#f00'), 0, 0);
    d.drawImage(layer(behind, 0.8, '#0f0'), 0, 0);
    d.filter = 'none';
    const wmc = makeCanvas(W, H), wg = wmc.getContext('2d');
    if (hasFilter) wg.filter = `blur(${(1.2 * scale).toFixed(2)}px)`;
    drawWatermark(wg, pg, scale, MARKS[pg.paper]);
    d.drawImage(wmc, 0, 0);
    this.sheetLight.setSheet(color, dent, pg);
    this.setMode(this.modeT);
    this.frame();
  }

  /** Zoom to z keeping the point under `at` (screen px) where it was (or under `was`, pinching). */
  zoomAt(from, z, at, was = at) {
    z = clamp(z, 1, 6);
    const r = this.stage.getBoundingClientRect();
    const n = (p) => ({ x: ((p.x - r.left) / r.width) * 2 - 1, y: -(((p.y - r.top) / r.height) * 2 - 1) });
    const a = n(at), w = n(was);
    // The world point that was under `was` stays under `at`.
    const wx = (w.x - from.x) / from.z, wy = (w.y - from.y) / from.z;
    this.setView({ z, x: a.x - wx * z, y: a.y - wy * z });
  }

  setView(v) {
    const lim = v.z - 1 + 0.25;
    this.viewT = { z: v.z, x: clamp(v.x, -lim, lim), y: clamp(v.y, -lim, lim) };
    if (v.z <= 1.001) this.viewT = { z: 1, x: 0, y: 0 };
    this.frame();
  }

  pointAt(e) {
    const r = this.stage.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    this.lightT = { x: clamp(x, -1.2, 1.2), y: clamp(y, -1.2, 1.2) };
    this.tiltT = { x: clamp(x, -1, 1), y: clamp(-y, -1, 1) };
    this.frame();
  }

  /** Ease towards where things are going, a frame at a time, until they get there. */
  frame() {
    if (this.raf || !this.isOpen || this.subject === 'ribbon' || !this.sheetLight?.ok) return;
    const tick = () => {
      this.raf = 0;
      const ease = this.app.reducedMotion ? 1 : 0.16, e2 = this.app.reducedMotion ? 1 : 0.1;
      const toward = (a, b, k) => a + (b - a) * k;
      this.mode = toward(this.mode, this.modeT, e2);
      this.flip = toward(this.flip, this.flipT, e2 * 0.9);
      this.light = { x: toward(this.light.x, this.lightT.x, ease), y: toward(this.light.y, this.lightT.y, ease) };
      this.tilt = { x: toward(this.tilt.x, this.tiltT.x, ease), y: toward(this.tilt.y, this.tiltT.y, ease) };
      const vt = this.viewT;
      this.view = { z: toward(this.view.z, vt.z, 0.25), x: toward(this.view.x, vt.x, 0.25), y: toward(this.view.y, vt.y, 0.25) };
      this.sheetLight.render({ mode: this.mode, flip: this.flip, tilt: this.tilt, light: this.light, view: this.view });
      const moving = Math.abs(this.mode - this.modeT) > 0.002 || Math.abs(this.flip - this.flipT) > 0.002
        || Math.abs(this.light.x - this.lightT.x) > 0.002 || Math.abs(this.light.y - this.lightT.y) > 0.002
        || Math.abs(this.tilt.x - this.tiltT.x) > 0.002 || Math.abs(this.tilt.y - this.tiltT.y) > 0.002
        || Math.abs(this.view.z - vt.z) > 0.001 || Math.abs(this.view.x - vt.x) > 0.001 || Math.abs(this.view.y - vt.y) > 0.001;
      if (moving) this.raf = requestAnimationFrame(tick);
      else { this.mode = this.modeT; this.flip = this.flipT; this.view = { ...vt }; }
    };
    this.raf = requestAnimationFrame(tick);
  }
}

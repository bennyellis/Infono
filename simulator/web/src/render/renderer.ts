/**
 * Hand-written WebGL2 renderer for the Infono concept model.
 * Modes: exterior, xray, exploded, signal. Driver glow and signal-flow intensity are
 * driven by firmware telemetry supplied through `setLive()`.
 */
import { Mat4, Vec3, m4, v3 } from './math';
import { DIM, Mesh, Part, buildModel, signalNodes } from './model';

export type ViewMode = 'exterior' | 'xray' | 'exploded' | 'signal';
export type Finish = 'white' | 'black';

export interface LiveState {
  drivers: { rms: number; peak: number; audible: boolean; clip: boolean }[];
  envActive: number;   // 0..1 environmental input level (post gain)
  musActive: number;   // 0..1 music input level
  envMuted: boolean;
  musMuted: boolean;
  anc: boolean;
  ancAttenDb: number;
  dialAngle: [number, number];   // radians
  warning: boolean;    // limiter / clip / feedback
}

const VS = `#version 300 es
in vec3 aPos; in vec3 aNormal; in vec2 aUV;
uniform mat4 uModel, uViewProj;
out vec3 vPos; out vec3 vN; out vec2 vUV; out vec3 vLocal;
void main(){
  vec4 w = uModel * vec4(aPos,1.0);
  vPos = w.xyz; vLocal = aPos; vN = normalize(mat3(uModel) * aNormal); vUV = aUV;
  gl_Position = uViewProj * w;
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vN; in vec2 vUV; in vec3 vLocal;
uniform vec3 uColor, uEmissive, uEye;
uniform float uAlpha, uRough, uFabric, uFresnel, uTime, uFlow, uUseTex, uFlowSpeed, uPick;
uniform vec3 uPickColor;
uniform sampler2D uTex;
out vec4 o;
float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){
  if (uPick > 0.5) { o = vec4(uPickColor, 1.0); return; }
  vec3 N = normalize(vN); vec3 V = normalize(uEye - vPos);
  if (!gl_FrontFacing) N = -N;
  vec3 base = uColor;
  if (uFabric > 0.5) {
    float n = noise(vPos*9.0)*0.55 + noise(vPos*23.0)*0.3 + noise(vPos*2.2)*0.15;
    float weave = 0.5 + 0.5*sin(vPos.x*70.0)*sin(vPos.y*70.0+vPos.z*70.0);
    base *= 0.84 + 0.22*n + 0.05*weave;
  }
  float a = uAlpha;
  if (uUseTex > 0.5) { vec4 t = texture(uTex, vUV); base = t.rgb; a *= t.a; if (a < 0.02) discard; }
  if (uFlow > 0.5) {
    float d = fract(vUV.x*0.55 - uTime*uFlowSpeed);
    float dash = smoothstep(0.0,0.15,d)*smoothstep(0.6,0.35,d);
    vec3 c = uColor * (0.25 + 1.6*dash) * (0.25 + uFlow - 0.5);
    o = vec4(c, clamp(0.35 + dash*0.65, 0.0, 1.0) * uAlpha);
    return;
  }
  vec3 L1 = normalize(vec3(-0.45, 0.8, 0.75)), L2 = normalize(vec3(0.7, 0.2, 0.5)), L3 = normalize(vec3(0.0,0.3,-1.0));
  float d1 = max(dot(N,L1),0.0), d2 = max(dot(N,L2),0.0), d3 = max(dot(N,L3),0.0);
  vec3 H = normalize(L1+V);
  float spec = pow(max(dot(N,H),0.0), mix(90.0, 12.0, uRough)) * mix(0.55, 0.08, uRough);
  float hemi = 0.5 + 0.5*N.y;
  vec3 amb = mix(vec3(0.32,0.32,0.35), vec3(0.62,0.62,0.66), hemi);
  float fres = pow(1.0 - max(dot(N,V),0.0), 3.0);
  vec3 col = base*(amb*0.62 + d1*0.72 + d2*0.22 + d3*0.12) + vec3(spec) + fres*0.10*vec3(1.0);
  col += uEmissive;
  if (uFresnel > 0.0) { a = a + uFresnel*fres; col = mix(col, vec3(0.75,0.82,0.95), fres*0.6); }
  o = vec4(col, clamp(a,0.0,1.0));
}`;

interface GpuMesh { vao: WebGLVertexArrayObject; count: number; buffers: WebGLBuffer[] }

const MATS: Record<string, { white: Vec3; black: Vec3; rough: number; fabric?: boolean }> = {
  body: { white: [0.86, 0.86, 0.85], black: [0.075, 0.075, 0.08], rough: 0.78 },
  fabric: { white: [0.66, 0.66, 0.67], black: [0.12, 0.12, 0.13], rough: 1, fabric: true },
  metal: { white: [0.55, 0.56, 0.6], black: [0.45, 0.46, 0.5], rough: 0.35 },
  driver: { white: [0.16, 0.16, 0.18], black: [0.16, 0.16, 0.18], rough: 0.5 },
  pcb: { white: [0.06, 0.24, 0.16], black: [0.06, 0.24, 0.16], rough: 0.6 },
  chip: { white: [0.1, 0.1, 0.11], black: [0.1, 0.1, 0.11], rough: 0.45 },
  battery: { white: [0.55, 0.52, 0.42], black: [0.55, 0.52, 0.42], rough: 0.5 },
  copper: { white: [0.85, 0.5, 0.25], black: [0.85, 0.5, 0.25], rough: 0.3 },
  decal: { white: [1, 1, 1], black: [1, 1, 1], rough: 0.8 },
};

export const COLORS = {
  env: [0.12, 0.85, 0.72] as Vec3,     // teal / green
  music: [0.48, 0.42, 1.0] as Vec3,    // blue / purple
  anc: [1.0, 0.78, 0.2] as Vec3,       // amber
  warn: [1.0, 0.35, 0.2] as Vec3,      // orange / red
  accent: [1.0, 0.125, 0.22] as Vec3,  // Infono red
};

interface FlowPath { mesh: GpuMesh; color: Vec3; channel: 'env' | 'music' | 'anc'; driver?: number; side: 'L' | 'R' }

export class HeadphoneRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null> = {};
  readonly parts: Part[];
  private gpu = new Map<number, GpuMesh>();
  private textures = new Map<string, WebGLTexture>();
  private flows: FlowPath[] = [];
  private pickFbo: WebGLFramebuffer | null = null;
  private pickTex: WebGLTexture | null = null;
  private pickDepth: WebGLRenderbuffer | null = null;
  // camera
  yaw = -0.42; pitch = 0.16; dist = 50; target: Vec3 = [0, 4.6, 0];
  private goal = { yaw: -0.42, pitch: 0.16, dist: 50, target: [0, 4.6, 0] as Vec3 };
  mode: ViewMode = 'exterior';
  finish: Finish = 'white';
  explode = 0;
  private explodeGoal = 0;
  private xray = 0;
  selected: number | null = null;
  hovered: number | null = null;
  live: LiveState = { drivers: Array.from({ length: 12 }, () => ({ rms: 0, peak: 0, audible: true, clip: false })), envActive: 0, musActive: 0, envMuted: false, musMuted: false, anc: true, ancAttenDb: 0, dialAngle: [0, 0], warning: false };
  private smoothed = new Float32Array(12);
  private t0 = performance.now();
  private lastFrame = 0;
  private raf = 0;
  running = false;
  dark = true;
  onFrame?: () => void;
  private viewProj: Mat4 = m4.identity();
  private eye: Vec3 = [0, 0, 0];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available in this browser');
    this.gl = gl;
    this.prog = this.compile();
    this.parts = buildModel();
    for (const p of this.parts) this.gpu.set(p.id, this.upload(p.mesh));
    this.buildTextures();
    this.buildFlows();
    this.snapCamera();
  }

  // ------------------------------------------------------------ setup
  private compile() {
    const gl = this.gl;
    const sh = (t: number, s: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) ?? 'shader'); return x; };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(p, 0, 'aPos'); gl.bindAttribLocation(p, 1, 'aNormal'); gl.bindAttribLocation(p, 2, 'aUV');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    for (const n of ['uModel', 'uViewProj', 'uColor', 'uEmissive', 'uEye', 'uAlpha', 'uRough', 'uFabric', 'uFresnel', 'uTime', 'uFlow', 'uUseTex', 'uTex', 'uFlowSpeed', 'uPick', 'uPickColor'])
      this.u[n] = gl.getUniformLocation(p, n);
    return p;
  }

  private upload(m: Mesh): GpuMesh {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buf = (data: Float32Array, loc: number, size: number) => {
      const b = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); return b;
    };
    const bs = [buf(m.positions, 0, 3), buf(m.normals, 1, 3), buf(m.uvs ?? new Float32Array((m.positions.length / 3) * 2), 2, 2)];
    const ib = gl.createBuffer()!; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.indices, gl.STATIC_DRAW);
    bs.push(ib);
    gl.bindVertexArray(null);
    return { vao, count: m.indices.length, buffers: bs };
  }

  private buildTextures() {
    const make = (key: string, draw: (c: CanvasRenderingContext2D, s: number) => void, w = 256, h = 256) => {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const c = cv.getContext('2d')!; draw(c, w);
      const gl = this.gl, t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      this.textures.set(key, t);
    };
    for (const finish of ['white', 'black'] as const) {
      const ink = finish === 'white' ? 'rgba(70,70,76,0.95)' : 'rgba(225,225,230,0.95)';
      make(`wordmark-${finish}`, (c) => {
        c.clearRect(0, 0, 768, 256);
        c.font = '600 168px "Avenir Next", "Montserrat", "Helvetica Neue", Arial, sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        const w1 = c.measureText('in').width, w2 = c.measureText('fono').width, x0 = 384 - (w1 + w2) / 2;
        c.textAlign = 'left';
        c.fillStyle = '#FF2038'; c.fillText('in', x0, 135);
        c.fillStyle = ink; c.fillText('fono', x0 + w1, 135);
      }, 768, 256);
      make(`icon-env-${finish}`, (c, s) => {
        c.strokeStyle = ink; c.lineWidth = s * 0.045; c.lineCap = 'round';
        c.beginPath(); // ear
        c.moveTo(s * 0.30, s * 0.40); c.bezierCurveTo(s * 0.30, s * 0.18, s * 0.62, s * 0.18, s * 0.62, s * 0.42);
        c.bezierCurveTo(s * 0.62, s * 0.56, s * 0.50, s * 0.58, s * 0.48, s * 0.70);
        c.bezierCurveTo(s * 0.46, s * 0.82, s * 0.32, s * 0.82, s * 0.32, s * 0.72); c.stroke();
        c.beginPath(); c.moveTo(s * 0.40, s * 0.42); c.bezierCurveTo(s * 0.40, s * 0.32, s * 0.52, s * 0.32, s * 0.52, s * 0.42); c.stroke();
        for (const r of [0.12, 0.2]) { c.beginPath(); c.arc(s * 0.66, s * 0.46, s * r, -0.75, 0.75); c.stroke(); }
      });
      make(`icon-music-${finish}`, (c, s) => {
        c.fillStyle = ink; c.strokeStyle = ink; c.lineWidth = s * 0.05;
        c.beginPath(); c.ellipse(s * 0.36, s * 0.70, s * 0.09, s * 0.07, -0.4, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.ellipse(s * 0.64, s * 0.62, s * 0.09, s * 0.07, -0.4, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.moveTo(s * 0.44, s * 0.70); c.lineTo(s * 0.44, s * 0.28); c.lineTo(s * 0.72, s * 0.22); c.lineTo(s * 0.72, s * 0.62); c.stroke();
        c.fillRect(s * 0.42, s * 0.26, s * 0.32, s * 0.08);
      });
      for (const L of ['L', 'R']) make(`label-${L}-${finish}`, (c, s) => {
        c.fillStyle = ink; c.font = `700 ${s * 0.6}px Arial, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(L, s / 2, s * 0.54);
      });
    }
  }

  private tube(path: Vec3[], r: number): GpuMesh {
    const segs = 10, P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [];
    let len = 0;
    for (let i = 0; i < path.length; i++) {
      const T = v3.norm(v3.sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]));
      let a = v3.cross(T, [0, 1, 0]); if (v3.len(a) < 0.1) a = v3.cross(T, [1, 0, 0]); a = v3.norm(a);
      const b = v3.cross(T, a);
      if (i) len += v3.len(v3.sub(path[i], path[i - 1]));
      for (let s = 0; s < segs; s++) {
        const t = (s / segs) * Math.PI * 2, n = v3.add(v3.scale(a, Math.cos(t)), v3.scale(b, Math.sin(t)));
        P.push(...v3.add(path[i], v3.scale(n, r))); N.push(...n); U.push(len, s / segs);
      }
    }
    for (let i = 0; i < path.length - 1; i++) for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs, a = i * segs + s, b = i * segs + s2, c = (i + 1) * segs + s, d = (i + 1) * segs + s2;
      I.push(a, c, b, b, c, d);
    }
    return this.upload({ positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), indices: new Uint32Array(I) });
  }

  private buildFlows() {
    const nodes = signalNodes(this.parts);
    const curve = (pts: Vec3[], n = 14): Vec3[] => {  // Catmull-Rom through control points
      const out: Vec3[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
        for (let k = 0; k < n; k++) {
          const t = k / n, t2 = t * t, t3 = t2 * t;
          out.push([0, 1, 2].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)) as Vec3);
        }
      }
      out.push(pts[pts.length - 1]);
      return out;
    };
    const wire = nodes.wireArc();             // right -> left over the headband
    const dsp = nodes.dsp;
    const add = (pts: Vec3[], channel: 'env' | 'music' | 'anc', side: 'L' | 'R', driver?: number, r = 0.11) =>
      this.flows.push({ mesh: this.tube(curve(pts), r), color: channel === 'env' ? COLORS.env : channel === 'music' ? COLORS.music : COLORS.anc, channel, side, driver });
    // Inputs -> DSP
    for (const m of nodes.micR) add([m, [m[0] - 0.6, m[1] * 0.5 + 1.5, m[2] * 0.5], dsp], 'env', 'R');
    for (const m of nodes.micL) add([m, [m[0] + 0.6, m[1] * 0.5 + 2.5, m[2] * 0.4], [-DIM.cupX, DIM.cupA - 0.8, 0], ...[...wire].reverse(), [DIM.cupX, DIM.cupA - 0.8, 0], dsp], 'env', 'L', undefined, 0.08);
    add([nodes.bt, [nodes.bt[0] - 0.3, 3.4, 0.6], dsp], 'music', 'R');
    // DSP -> amps -> drivers (crossover happens in the DSP; one path per driver)
    for (let d = 0; d < 12; d++) {
      const ch = d < 6 ? 'env' : 'music', side = (Math.floor(d / 3) % 2 === 0 ? 'L' : 'R') as 'L' | 'R';
      const amp = (side === 'L' ? nodes.ampL : nodes.ampR)[ch === 'env' ? 0 : 1];
      const drv = nodes.drivers[d];
      const pts: Vec3[] = side === 'R'
        ? [dsp, [dsp[0] - 0.2, (dsp[1] + amp[1]) / 2, amp[2] * 0.6], amp, [(amp[0] + drv[0]) / 2, (amp[1] + drv[1]) / 2, (amp[2] + drv[2]) / 2], drv]
        : [dsp, [DIM.cupX, DIM.cupA - 0.6, 0.2 * (ch === 'env' ? 1 : -1)], ...wire.map((p) => [p[0], p[1] + (ch === 'env' ? 0.18 : -0.18), p[2] + (d % 3) * 0.12 - 0.12] as Vec3),
          [-DIM.cupX, DIM.cupA - 0.6, 0], amp, [(amp[0] + drv[0]) / 2, (amp[1] + drv[1]) / 2, (amp[2] + drv[2]) / 2], drv];
      add(pts, ch, side, d, 0.06);
    }
    // Conceptual ANC loop (mic -> DSP anti-noise -> drivers), separate colour
    for (const side of ['L', 'R'] as const) {
      const m = side === 'L' ? nodes.micL[1] : nodes.micR[1];
      const lowDrv = nodes.drivers[side === 'L' ? 6 : 9];
      add([m, [m[0] * 0.95, m[1] - 1, m[2] * 0.5], [lowDrv[0], lowDrv[1] - 1.5, lowDrv[2] - 0.6], lowDrv], 'anc', side, undefined, 0.05);
    }
  }

  // ------------------------------------------------------------ camera & interaction
  setView(name: 'front' | 'side-left' | 'side-right' | 'top' | 'three-quarter' | 'back') {
    const v = { front: [0, 0.1, 50], 'side-left': [-Math.PI / 2, 0.08, 38], 'side-right': [Math.PI / 2, 0.08, 38], top: [0, 1.25, 48], 'three-quarter': [-0.42, 0.16, 50], back: [Math.PI, 0.12, 50] }[name];
    this.goal.yaw = v[0]; this.goal.pitch = v[1]; this.goal.dist = v[2]; this.goal.target = [0, 4.6, 0];
    if (name.startsWith('side')) this.goal.target = [name === 'side-left' ? -6 : 6, 1.5, 0];
  }
  orbit(dx: number, dy: number) { this.goal.yaw += dx * 0.008; this.goal.pitch = Math.max(-1.3, Math.min(1.35, this.goal.pitch + dy * 0.006)); }
  zoom(f: number) { this.goal.dist = Math.max(14, Math.min(110, this.goal.dist * f)); }
  pan(dx: number, dy: number) {
    const s = this.goal.dist * 0.0012, cy = Math.cos(this.goal.yaw), sy = Math.sin(this.goal.yaw);
    this.goal.target = [this.goal.target[0] - dx * s * cy, this.goal.target[1] + dy * s, this.goal.target[2] + dx * s * sy];
  }
  private snapCamera() { this.yaw = this.goal.yaw; this.pitch = this.goal.pitch; this.dist = this.goal.dist; this.target = [...this.goal.target]; }
  setMode(m: ViewMode) {
    const was = this.mode;
    this.explodeGoal = m === 'exploded' ? Math.max(this.explodeGoal, 0.6) : 0;
    if (m === 'exploded' && was !== 'exploded') this.goal.dist = Math.max(this.goal.dist, 66);
    if (m !== 'exploded' && was === 'exploded' && this.goal.dist >= 66) this.goal.dist = 50;
    this.mode = m;
  }
  setExplode(v: number) { this.explodeGoal = v; }

  /** Screen projection (CSS pixels) of a world point, with depth visibility flag. */
  project(p: Vec3): { x: number; y: number; visible: boolean } {
    const q = m4.transformPoint(this.viewProj, p);
    const w = q[3] || 1;
    const r = this.canvas.getBoundingClientRect();
    return { x: (q[0] / w * 0.5 + 0.5) * r.width, y: (1 - (q[1] / w * 0.5 + 0.5)) * r.height, visible: q[2] / w < 1 && w > 0 };
  }

  partOffset(p: Part): Vec3 { return v3.scale(p.explode, this.explode); }
  partWorldCenter(p: Part): Vec3 { return v3.add(p.center, this.partOffset(p)); }

  private modelMatrix(p: Part): Mat4 {
    let m = m4.translation(this.partOffset(p));
    if ((p.group === 'dial' || (p.group === 'decal' && (p.decal === 'icon-env' || p.decal === 'icon-music'))) && p.side !== 'C') {
      const ang = this.live.dialAngle[p.side === 'L' ? 0 : 1] * (p.side === 'L' ? -1 : 1);
      const c = p.center;
      m = m4.multiply(m, m4.multiply(m4.translation(c), m4.multiply(m4.rotationAxis([1, 0, 0], ang), m4.translation([-c[0], -c[1], -c[2]]))));
    }
    return m;
  }

  /** Returns the part id under a canvas-relative CSS pixel, or null. */
  pick(x: number, y: number): number | null {
    const gl = this.gl;
    const w = this.canvas.width, h = this.canvas.height;
    if (!this.pickFbo) {
      this.pickFbo = gl.createFramebuffer(); this.pickTex = gl.createTexture(); this.pickDepth = gl.createRenderbuffer();
    }
    gl.bindTexture(gl.TEXTURE_2D, this.pickTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.pickDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.pickTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.pickDepth);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.u.uViewProj, false, this.viewProj);
    gl.uniform1f(this.u.uPick, 1);
    for (const p of this.parts) {
      if (!this.isPickable(p)) continue;
      gl.uniform3f(this.u.uPickColor, (p.id & 255) / 255, ((p.id >> 8) & 255) / 255, 0);
      gl.uniformMatrix4fv(this.u.uModel, false, this.modelMatrix(p));
      const g = this.gpu.get(p.id)!; gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0);
    }
    gl.uniform1f(this.u.uPick, 0);
    const dpr = w / this.canvas.clientWidth;
    const px = new Uint8Array(4);
    gl.readPixels(Math.floor(x * dpr), Math.floor(h - y * dpr), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const id = px[0] + (px[1] << 8);
    return id || null;
  }

  private isPickable(p: Part) {
    if (p.group === 'decal' && p.decal !== 'icon-env' && p.decal !== 'icon-music') return false;
    if (this.mode === 'exterior') return !p.internal;
    if (this.mode === 'xray' || this.mode === 'signal') return p.internal || p.group === 'dial';
    return true;
  }

  // ------------------------------------------------------------ frame
  start() { if (this.running) return; this.running = true; const loop = () => { if (!this.running) return; this.frame(); this.raf = requestAnimationFrame(loop); }; this.raf = requestAnimationFrame(loop); }
  stop() { this.running = false; cancelAnimationFrame(this.raf); }

  frame(now = performance.now()) {
    const gl = this.gl;
    const time = (now - this.t0) / 1000;
    // resize
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), ch = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    // ease camera & explode & xray
    // Frame-rate independent easing (time constants in seconds).
    const dt = this.lastFrame ? Math.min(0.25, (now - this.lastFrame) / 1000) : 1 / 60;
    this.lastFrame = now;
    const ease = (tau: number) => 1 - Math.exp(-dt / tau);
    const k = ease(0.11);
    this.yaw += (this.goal.yaw - this.yaw) * k; this.pitch += (this.goal.pitch - this.pitch) * k; this.dist += (this.goal.dist - this.dist) * k;
    this.target = v3.lerp(this.target, this.goal.target, k);
    this.explode += (this.explodeGoal - this.explode) * ease(0.16);
    const xrayGoal = this.mode === 'xray' || this.mode === 'signal' ? 1 : 0;
    this.xray += (xrayGoal - this.xray) * ease(0.13);
    for (let d = 0; d < 12; d++) {
      const target = Math.min(1, Math.pow(this.live.drivers[d].rms * 6, 0.6));
      this.smoothed[d] += (target - this.smoothed[d]) * (target > this.smoothed[d] ? ease(0.025) : ease(0.12));
    }

    const cp = Math.cos(this.pitch);
    const aspect = cw / ch, fit = aspect < 1.15 ? Math.pow(1.15 / aspect, 0.85) : 1;   // keep the model in frame on tall screens
    const dist = this.dist * fit;
    this.eye = v3.add(this.target, [dist * cp * Math.sin(this.yaw), dist * Math.sin(this.pitch), dist * cp * Math.cos(this.yaw)]);
    const proj = m4.perspective(0.62, cw / ch, 1, 400);
    this.viewProj = m4.multiply(proj, m4.lookAt(this.eye, this.target, [0, 1, 0]));

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.u.uViewProj, false, this.viewProj);
    gl.uniform3fv(this.u.uEye, this.eye);
    gl.uniform1f(this.u.uTime, time);
    gl.uniform1f(this.u.uPick, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);

    const shellAlpha = 1 - this.xray * 0.9;
    const opaque: Part[] = [], transparent: Part[] = [];
    for (const p of this.parts) {
      const internalVis = p.internal ? Math.min(1, this.xray * 1.6 + (this.mode === 'exploded' ? this.explode * 3 : 0)) : 1;
      if (p.internal && internalVis < 0.02) continue;
      const a = p.internal ? 1 : (p.group === 'dial' || (p.group === 'decal' && p.decal?.startsWith('icon')) ? Math.max(shellAlpha, this.mode === 'signal' ? 0.35 : 0.5) : shellAlpha);
      (a < 0.99 ? transparent : opaque).push(p);
    }
    gl.disable(gl.BLEND); gl.depthMask(true);
    for (const p of opaque) this.drawPart(p, 1, time);
    // flows (signal mode) — additive, after opaque
    if (this.mode === 'signal' || this.xray > 0.5 && this.mode === 'xray') this.drawFlows(time);
    // transparent shells, back-to-front
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    transparent.sort((a, b) => v3.len(v3.sub(this.eye, b.center)) - v3.len(v3.sub(this.eye, a.center)));
    for (const p of transparent) this.drawPart(p, shellAlpha, time);
    gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE);
    this.onFrame?.();
  }

  private drawPart(p: Part, alpha: number, time: number) {
    const gl = this.gl;
    const mat = MATS[p.material] ?? MATS.body;
    let color = mat[this.finish];
    let emissive: Vec3 = [0, 0, 0];
    const isShellLike = !p.internal && p.group !== 'decal';
    if (p.group === 'dial' && p.dialSide !== undefined) {
      const muted = p.dialSide === 0 ? this.live.envMuted : this.live.musMuted;
      const level = p.dialSide === 0 ? this.live.envActive : this.live.musActive;
      const c = p.dialSide === 0 ? COLORS.env : COLORS.music;
      emissive = v3.scale(c, muted ? 0 : 0.02 + 0.12 * Math.min(1, level * 4));
      if (p.dialSide === 0 ? this.live.envMuted : this.live.musMuted) emissive = v3.scale(COLORS.warn, 0.12 + 0.08 * Math.sin(time * 4));
    }
    if (p.group === 'driver' && p.driverIndex !== undefined) {
      const d = this.live.drivers[p.driverIndex];
      const lvl = this.smoothed[p.driverIndex];
      const c = d.clip ? COLORS.warn : p.driverIndex < 6 ? COLORS.env : COLORS.music;
      emissive = v3.scale(c, d.audible ? lvl * 1.25 : 0);
      if (!d.audible) color = [0.09, 0.09, 0.1];
    }
    if (p.group === 'mic') {
      const l = Math.min(1, this.live.envActive * 6);
      emissive = v3.scale(COLORS.env, this.live.envMuted ? 0.05 : 0.1 + 0.9 * l);
    }
    if (p.key === 'dsp') emissive = v3.scale(COLORS.accent, 0.15 + 0.15 * Math.sin(time * 3) ** 2);
    const highlight = p.id === this.selected ? 0.35 : p.id === this.hovered ? 0.18 : 0;
    if (highlight) emissive = v3.add(emissive, v3.scale(COLORS.accent, highlight));
    gl.uniformMatrix4fv(this.u.uModel, false, this.modelMatrix(p));
    gl.uniform3fv(this.u.uColor, color);
    gl.uniform3fv(this.u.uEmissive, emissive);
    gl.uniform1f(this.u.uRough, mat.rough);
    gl.uniform1f(this.u.uFabric, mat.fabric ? 1 : 0);
    gl.uniform1f(this.u.uFlow, 0);
    const xrayShell = isShellLike && alpha < 0.99;
    gl.uniform1f(this.u.uFresnel, xrayShell ? 0.45 : 0);
    gl.uniform1f(this.u.uAlpha, xrayShell ? alpha * 0.5 : alpha);
    if (p.decal) {
      const key = p.decal === 'wordmark' ? 'wordmark' : p.decal;
      gl.uniform1f(this.u.uUseTex, 1);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.textures.get(`${key}-${this.finish}`)!);
      gl.uniform1i(this.u.uTex, 0);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -2);
      gl.disable(gl.CULL_FACE);
    } else gl.uniform1f(this.u.uUseTex, 0);
    const g = this.gpu.get(p.id)!;
    gl.bindVertexArray(g.vao);
    gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0);
    if (p.decal) { gl.disable(gl.POLYGON_OFFSET_FILL); if (alpha >= 0.99) gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE); }
  }

  private drawFlows(time: number) {
    const gl = this.gl;
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE); gl.depthMask(false);
    gl.uniformMatrix4fv(this.u.uModel, false, m4.identity());
    gl.uniform1f(this.u.uUseTex, 0); gl.uniform1f(this.u.uFabric, 0); gl.uniform1f(this.u.uFresnel, 0);
    gl.uniform3f(this.u.uEmissive, 0, 0, 0);
    for (const f of this.flows) {
      let level: number;
      if (f.channel === 'anc') level = this.live.anc ? 0.55 : 0;
      else if (f.driver !== undefined) level = this.live.drivers[f.driver].audible ? this.smoothed[f.driver] : 0;
      else level = f.channel === 'env' ? Math.min(1, this.live.envActive * 5) : Math.min(1, this.live.musActive * 5);
      if (f.channel === 'env' && this.live.envMuted && f.driver !== undefined) level = 0;
      if (f.channel === 'music' && this.live.musMuted && f.driver !== undefined) level = 0;
      const color = f.driver !== undefined && this.live.drivers[f.driver].clip ? COLORS.warn : f.color;
      gl.uniform3fv(this.u.uColor, color);
      gl.uniform1f(this.u.uFlow, 0.5 + Math.max(0.04, level));
      gl.uniform1f(this.u.uFlowSpeed, f.channel === 'anc' ? 0.6 : 1.2);
      gl.uniform1f(this.u.uAlpha, level < 0.02 ? 0.18 : 0.95);
      gl.bindVertexArray(f.mesh.vao);
      gl.drawElements(gl.TRIANGLES, f.mesh.count, gl.UNSIGNED_INT, 0);
    }
    gl.uniform1f(this.u.uFlow, 0);
    gl.depthMask(true); gl.disable(gl.BLEND);
    void time;
  }
}

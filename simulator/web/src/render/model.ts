/**
 * Procedural Infono headphone model (conceptual visualisation, NOT manufacturing CAD).
 * Units: centimetres. +y up, +z front (face side), left earcup at -x.
 * Pure geometry — used by the WebGL renderer and by the glTF exporter (Node).
 *
 * Exterior proportions follow assets/images/headphones.png. Internal component
 * placement is a concept for discussion with a manufacturer.
 */
import { Mat4, Vec3, m4, v3 } from './math';

export interface Mesh { positions: Float32Array; normals: Float32Array; uvs?: Float32Array; indices: Uint32Array }

export type PartGroup =
  | 'shell' | 'cushion' | 'headband' | 'band-fabric' | 'yoke' | 'dial' | 'decal' | 'driver' | 'mic' | 'pcb' | 'chip'
  | 'battery' | 'encoder' | 'usb' | 'wire' | 'baffle';

export type MaterialKind = 'body' | 'fabric' | 'metal' | 'driver' | 'pcb' | 'chip' | 'battery' | 'copper' | 'decal' | 'accent';

export interface Part {
  id: number;
  key: string;
  name: string;
  group: PartGroup;
  side: 'L' | 'R' | 'C';
  material: MaterialKind;
  description: string;
  mesh: Mesh;
  /** Exterior parts are faded in X-ray; internal parts only shown in X-ray / exploded / signal views. */
  internal: boolean;
  explode: Vec3;
  center: Vec3;
  driverIndex?: number;
  decal?: 'wordmark' | 'icon-env' | 'icon-music' | 'label-L' | 'label-R';
  dialSide?: 0 | 1;
  /** Signal-flow anchor (where audio paths connect). */
  anchor?: Vec3;
}

// ---------------------------------------------------------------- mesh builders
class Builder {
  p: number[] = []; n: number[] = []; uv: number[] = []; i: number[] = [];
  vert(p: Vec3, n: Vec3, uv: [number, number] = [0, 0]) { this.p.push(...p); this.n.push(...v3.norm(n)); this.uv.push(...uv); return this.p.length / 3 - 1; }
  grid(rows: number, cols: number, base: number, wrapCols: boolean) {
    const cw = wrapCols ? cols : cols - 1;
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cw; c++) {
      const c2 = (c + 1) % cols;
      const a = base + r * cols + c, b = base + r * cols + c2, d = base + (r + 1) * cols + c, e = base + (r + 1) * cols + c2;
      this.i.push(a, d, b, b, d, e);
    }
  }
  mesh(): Mesh { return { positions: new Float32Array(this.p), normals: new Float32Array(this.n), uvs: new Float32Array(this.uv), indices: new Uint32Array(this.i) }; }
}

/** Profile point: k = radial offset from the base oval, x = axial position, (nk, nx) = profile normal. */
interface PP { k: number; x: number; nk: number; nx: number; side?: boolean }

/**
 * Sweeps a profile around an oval of semi-axes a (y) and b (z) about the x axis.
 * knurl: radial ridges applied to profile points flagged `side`.
 */
function sweepOval(a: number, b: number, profile: PP[], segs = 96, knurl?: { count: number; depth: number }): Mesh {
  const B = new Builder();
  for (const pp of profile) {
    for (let s = 0; s < segs; s++) {
      const th = (s / segs) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
      let k = pp.k;
      if (knurl && pp.side) k += knurl.depth * Math.pow(Math.abs(Math.sin((th * knurl.count) / 2)), 0.6) - knurl.depth;
      const ra = Math.max(0, a + k), rb = Math.max(0, b + k);
      const radial = v3.norm([0, c / Math.max(a, 1e-3), sn / Math.max(b, 1e-3)] as Vec3);
      B.vert([pp.x, ra * c, rb * sn], [pp.nx, radial[1] * pp.nk, radial[2] * pp.nk], [s / segs, 0]);
    }
  }
  B.grid(profile.length, segs, 0, true);
  return B.mesh();
}

/** Rounded slab profile: flat faces at ±t/2 with rounded edge radius r. */
function slabProfile(minR: number, t: number, r: number, steps = 6): PP[] {
  const P: PP[] = [];
  const h = t / 2;
  P.push({ k: -minR, x: h, nk: 0, nx: 1 });
  P.push({ k: -r * 1.01, x: h, nk: 0, nx: 1 });
  for (let i = 0; i <= steps; i++) { const f = (i / steps) * Math.PI / 2; P.push({ k: -r + r * Math.sin(f), x: h - r + r * Math.cos(f), nk: Math.sin(f), nx: Math.cos(f), side: true }); }
  for (let i = 0; i <= steps; i++) { const f = Math.PI / 2 + (i / steps) * Math.PI / 2; P.push({ k: -r + r * Math.sin(f), x: -h + r + r * Math.cos(f), nk: Math.sin(f), nx: Math.cos(f), side: true }); }
  P.push({ k: -r * 1.01, x: -h, nk: 0, nx: -1 });
  P.push({ k: -minR, x: -h, nk: 0, nx: -1 });
  return P;
}

function torusProfile(k0: number, x0: number, rk: number, rx: number, steps = 18): PP[] {
  const P: PP[] = [];
  for (let i = 0; i <= steps; i++) { const f = (i / steps) * Math.PI * 2; P.push({ k: k0 + rk * Math.cos(f), x: x0 + rx * Math.sin(f), nk: Math.cos(f) / rk, nx: Math.sin(f) / rx }); }
  return P;
}

/** Speaker driver: basket rim, cone, dust cap, facing +x. */
function driverMesh(R: number): Mesh {
  const P: PP[] = [];
  const steps = 8;
  P.push({ k: -R, x: -0.35 * R, nk: 0, nx: -1 });
  P.push({ k: 0, x: -0.35 * R, nk: 0, nx: -1 });
  P.push({ k: 0, x: 0, nk: 1, nx: 0 });
  for (let i = 0; i <= steps; i++) { const f = (i / steps) * Math.PI; P.push({ k: -0.06 * R - 0.06 * R * Math.cos(f), x: 0.05 * R * Math.sin(f), nk: Math.cos(f), nx: Math.sin(f) }); }
  P.push({ k: -0.14 * R, x: 0, nk: -0.3, nx: 1 });
  P.push({ k: -0.62 * R, x: -0.22 * R, nk: -0.4, nx: 1 });
  for (let i = 0; i <= steps; i++) { const f = (i / steps) * Math.PI / 2; P.push({ k: -0.62 * R - 0.38 * R * Math.sin(f) * 0.999, x: -0.22 * R + 0.12 * R * Math.cos(f), nk: -Math.cos(f) * 0.2, nx: 1 }); }
  return sweepOval(R, R, P, 64);
}

function box(sx: number, sy: number, sz: number): Mesh {
  const B = new Builder();
  const faces: [Vec3, Vec3, Vec3][] = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  const h: Vec3 = [sx / 2, sy / 2, sz / 2];
  for (const [n, u, w] of faces) {
    const base = B.p.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p: Vec3 = [0, 1, 2].map((k) => (n[k] + u[k] * a + w[k] * b) * h[k]) as Vec3;
      B.vert(p, n, [(a + 1) / 2, (b + 1) / 2]);
    }
    B.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return B.mesh();
}

/** Tube along a polyline with a rectangular-rounded cross-section (w along binormal, h along normal). */
function sweepPath(path: Vec3[], up: Vec3, w: number, h: number, segs = 16, round = 0.45): Mesh {
  const B = new Builder();
  const cs: [number, number, number, number][] = [];
  for (let s = 0; s < segs; s++) {
    const t = (s / segs) * Math.PI * 2;
    const c = Math.cos(t), sn = Math.sin(t);
    // superellipse for a softly-rounded rectangle
    const e = 2 / (1 + round * 6);
    const cx = Math.sign(c) * Math.pow(Math.abs(c), e), sy = Math.sign(sn) * Math.pow(Math.abs(sn), e);
    cs.push([cx * w / 2, sy * h / 2, Math.sign(c) * Math.pow(Math.abs(c), 2 - e) / w, Math.sign(sn) * Math.pow(Math.abs(sn), 2 - e) / h]);
  }
  let len = 0;
  for (let i = 0; i < path.length; i++) {
    const T = v3.norm(v3.sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]));
    let N = v3.norm(v3.sub(up, v3.scale(T, v3.dot(up, T))));
    if (!isFinite(N[0])) N = [0, 1, 0];
    const Bn = v3.cross(T, N);
    if (i > 0) len += v3.len(v3.sub(path[i], path[i - 1]));
    for (const [a, b, na, nb] of cs) {
      const p = v3.add(path[i], v3.add(v3.scale(Bn, a), v3.scale(N, b)));
      B.vert(p, v3.add(v3.scale(Bn, na), v3.scale(N, nb)), [len, 0]);
    }
  }
  B.grid(path.length, segs, 0, true);
  return B.mesh();
}

function quad(w: number, h: number): Mesh {
  const B = new Builder();
  B.vert([-w / 2, -h / 2, 0], [0, 0, 1], [0, 1]); B.vert([w / 2, -h / 2, 0], [0, 0, 1], [1, 1]);
  B.vert([w / 2, h / 2, 0], [0, 0, 1], [1, 0]); B.vert([-w / 2, h / 2, 0], [0, 0, 1], [0, 0]);
  B.i.push(0, 1, 2, 0, 2, 3);
  return B.mesh();
}

export function transformMesh(mesh: Mesh, m: Mat4): Mesh {
  const p = new Float32Array(mesh.positions.length), n = new Float32Array(mesh.normals.length);
  for (let i = 0; i < p.length; i += 3) {
    const q = m4.transformPoint(m, [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]]);
    p[i] = q[0]; p[i + 1] = q[1]; p[i + 2] = q[2];
    const nx = mesh.normals[i], ny = mesh.normals[i + 1], nz = mesh.normals[i + 2];
    const r = v3.norm([m[0] * nx + m[4] * ny + m[8] * nz, m[1] * nx + m[5] * ny + m[9] * nz, m[2] * nx + m[6] * ny + m[10] * nz]);
    n[i] = r[0]; n[i + 1] = r[1]; n[i + 2] = r[2];
  }
  return { positions: p, normals: n, uvs: mesh.uvs, indices: mesh.indices };
}
const T = (x: number, y: number, z: number) => m4.translation([x, y, z]);
const R = (axis: Vec3, deg: number) => m4.rotationAxis(axis, (deg * Math.PI) / 180);
const M = (...ms: Mat4[]) => ms.reduce((a, b) => m4.multiply(a, b));

export function meshCenter(mesh: Mesh): Vec3 {
  let x = 0, y = 0, z = 0; const n = mesh.positions.length / 3;
  for (let i = 0; i < mesh.positions.length; i += 3) { x += mesh.positions[i]; y += mesh.positions[i + 1]; z += mesh.positions[i + 2]; }
  return [x / n, y / n, z / n];
}

// ---------------------------------------------------------------- dimensions
export const DIM = {
  cupX: 8.3, cupA: 4.9, cupB: 3.9, cupT: 3.0,
  cushionT: 1.9,
  bandRx: 8.9, bandY0: 6.2, bandRy: 11.0,
  dialR: 1.25, dialH: 0.75, dialY: -2.2, dialZ: -1.4,
};

export const DRIVER_LAYOUT: { band: 'low' | 'mid' | 'high'; ch: 'env' | 'music'; y: number; z: number; r: number }[] = [
  { ch: 'env', band: 'low', y: 1.25, z: 1.45, r: 1.3 },
  { ch: 'env', band: 'mid', y: -1.55, z: 1.65, r: 0.85 },
  { ch: 'env', band: 'high', y: -2.95, z: 0.62, r: 0.5 },
  { ch: 'music', band: 'low', y: 1.25, z: -1.45, r: 1.3 },
  { ch: 'music', band: 'mid', y: -1.55, z: -1.65, r: 0.85 },
  { ch: 'music', band: 'high', y: -2.95, z: -0.62, r: 0.5 },
];

export function driverIndexFor(ch: 'env' | 'music', side: 'L' | 'R', band: 'low' | 'mid' | 'high') {
  return (ch === 'env' ? 0 : 6) + (side === 'L' ? 0 : 3) + ['low', 'mid', 'high'].indexOf(band);
}

// ---------------------------------------------------------------- model
export function buildModel(): Part[] {
  const parts: Part[] = [];
  let id = 1;
  const add = (p: Omit<Part, 'id' | 'center'> & { center?: Vec3 }) => { const part = { ...p, id: id++, center: p.center ?? meshCenter(p.mesh) } as Part; parts.push(part); return part; };
  const D = DIM;

  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? -1 : 1;
    const cx = sx * D.cupX;
    const outerX = cx + sx * D.cupT / 2, innerX = cx - sx * D.cupT / 2;
    const out = (d: number): Vec3 => [sx * d, 0, 0];

    // Earcup shell (oval, softly rounded)
    add({ key: `cup-${side}`, name: `${side === 'L' ? 'Left' : 'Right'} earcup shell`, group: 'shell', side, material: 'body', internal: false,
      description: 'Oval earcup housing, matte finish. Exterior styling per approved Infono renders.',
      mesh: transformMesh(sweepOval(D.cupA, D.cupB, slabProfile(Math.min(D.cupA, D.cupB), D.cupT, 1.15, 8), 120), T(cx, 0, 0)), explode: out(5) });
    // Outer cap ring (subtle seam detail)
    add({ key: `cap-${side}`, name: `${side === 'L' ? 'Left' : 'Right'} outer cap`, group: 'shell', side, material: 'body', internal: false,
      description: 'Outer cap that carries the rotary dial and microphone ports.',
      mesh: transformMesh(sweepOval(D.cupA - 0.9, D.cupB - 0.9, slabProfile(Math.min(D.cupA, D.cupB) - 0.9, 0.5, 0.24, 5), 120), T(outerX, 0, 0)), explode: out(7.5) });
    // Cushion (fabric, protein-leather-free)
    add({ key: `cushion-${side}`, name: `${side === 'L' ? 'Left' : 'Right'} ear cushion`, group: 'cushion', side, material: 'fabric', internal: false,
      description: 'Fabric-wrapped memory-foam ear cushion. Acoustic seal strongly affects ANC and bass — needs physical validation.',
      mesh: transformMesh(sweepOval(D.cupA - 1.25, D.cupB - 1.25, torusProfile(0, 0, 1.15, D.cushionT / 2, 22), 120), T(innerX - sx * D.cushionT / 2 + sx * 0.15, 0, 0)), explode: out(-4.5) });
    // Cushion inner fabric (acoustic scrim)
    add({ key: `scrim-${side}`, name: `${side === 'L' ? 'Left' : 'Right'} acoustic scrim`, group: 'cushion', side, material: 'fabric', internal: false,
      description: 'Acoustically transparent fabric in front of the six drivers.',
      mesh: transformMesh(sweepOval(D.cupA - 1.3, D.cupB - 1.3, slabProfile(Math.min(D.cupA, D.cupB) - 1.3, 0.12, 0.05, 2), 96), T(innerX - sx * 0.2, 0, 0)), explode: out(-3) });
    // Yoke: arm hugging the upper-rear rim, joining the headband slider
    const yokePath: Vec3[] = [];
    for (let i = 0; i <= 28; i++) {
      const th = (Math.PI / 2) + (i / 28) * (Math.PI * 0.62);
      yokePath.push([cx + sx * 0.25, (D.cupA + 0.55) * Math.sin(th), (D.cupB + 0.55) * Math.cos(th)]);
    }
    for (let i = 1; i <= 6; i++) yokePath.unshift([cx + sx * 0.25 + sx * 0.03 * i, D.cupA + 0.55 + i * 0.32, 0]);
    yokePath.reverse();
    add({ key: `yoke-${side}`, name: `${side === 'L' ? 'Left' : 'Right'} yoke`, group: 'yoke', side, material: 'body', internal: false,
      description: 'Integrated yoke with hinge; cable to the other earcup runs inside.',
      mesh: sweepPath(yokePath, [sx, 0, 0], 1.35, 0.95, 20, 0.5), explode: [sx * 3, 2.5, 0] });
    // Rotary dial (raised, knurled)
    const dialCenter: Vec3 = [outerX + sx * (0.25 + D.dialH / 2), D.dialY, D.dialZ];
    const dialMesh = sweepOval(D.dialR, D.dialR, slabProfile(D.dialR, D.dialH, 0.16, 4), 96, { count: 48, depth: 0.07 });
    add({ key: `dial-${side}`, name: side === 'L' ? 'Environmental dial' : 'Music dial', group: 'dial', side, material: 'body', internal: false,
      description: side === 'L'
        ? 'Left rotary dial: clockwise raises environmental volume, counter-clockwise lowers it. Press = mute, double press = configurable.'
        : 'Right rotary dial: clockwise raises music volume, counter-clockwise lowers it. Press = mute, double press = configurable.',
      mesh: transformMesh(dialMesh, T(...dialCenter)), explode: out(10), dialSide: side === 'L' ? 0 : 1, center: dialCenter });
    // Dial icon decal
    const iconM = M(T(dialCenter[0] + sx * (D.dialH / 2 + 0.012), dialCenter[1], dialCenter[2]), R([0, 1, 0], sx * 90));
    add({ key: `dial-icon-${side}`, name: side === 'L' ? 'Ear + sound-wave icon' : 'Musical-note icon', group: 'decal', side, material: 'decal', internal: false,
      description: 'Dial icon (established Infono iconography).', decal: side === 'L' ? 'icon-env' : 'icon-music',
      mesh: transformMesh(quad(1.6, 1.6), iconM), explode: out(10), center: dialCenter });
    // L / R marking on the inner yoke region
    const lrM = M(T(innerX + sx * 0.02, D.cupA - 1.0, 0), R([0, 1, 0], -sx * 90));
    add({ key: `label-${side}`, name: `${side} marking`, group: 'decal', side, material: 'decal', internal: false,
      description: 'Side marking.', decal: side === 'L' ? 'label-L' : 'label-R', mesh: transformMesh(quad(0.8, 0.8), lrM), explode: out(5) });

    // ------------------------------------------------ internal (conceptual)
    add({ key: `baffle-${side}`, name: `${side === 'L' ? 'Left' : 'Right'} driver baffle`, group: 'baffle', side, material: 'chip', internal: true,
      description: 'CONCEPT: baffle carrying the six drivers. Acoustic chamber volumes and venting are not yet defined.',
      mesh: transformMesh(sweepOval(D.cupA - 1.0, D.cupB - 1.0, slabProfile(Math.min(D.cupA, D.cupB) - 1.0, 0.18, 0.06, 2), 96), T(innerX + sx * 0.55, 0, 0)), explode: out(-1.5) });
    for (const d of DRIVER_LAYOUT) {
      const idx = driverIndexFor(d.ch, side, d.band);
      const face = M(T(innerX + sx * 0.75, d.y, d.z), R([0, 1, 0], sx > 0 ? 180 : 0));
      add({ key: `driver-${idx}`, name: `${side === 'L' ? 'Left' : 'Right'} ${d.ch === 'env' ? 'environmental' : 'music'} ${d.band} driver`, group: 'driver', side,
        material: 'driver', internal: true, driverIndex: idx,
        description: `CONCEPT placement. Driver ${idx} of 12: ${d.ch === 'env' ? 'environmental (microphone) channel' : 'music / device audio channel'}, ${d.band}-frequency band. Size, chamber and crossover point are configurable engineering parameters, not final specifications.`,
        mesh: transformMesh(driverMesh(d.r), face), explode: v3.add(out(-0.5), [0, d.y * 0.6, d.z * 0.6]), anchor: [innerX + sx * 0.6, d.y, d.z] });
    }
    for (const [mi, my, mz] of [[0, 1.6, D.cupB - 0.25], [1, -1.2, -(D.cupB - 0.25)]] as const) {
      add({ key: `mic-${side}-${mi}`, name: `${side === 'L' ? 'Left' : 'Right'} ${mi === 0 ? 'front' : 'rear'} environmental microphone`, group: 'mic', side, material: 'metal', internal: true,
        description: 'CONCEPT: external MEMS microphone capturing environmental audio (and feed-forward ANC reference). Exact count and positions require acoustic testing.',
        mesh: transformMesh(sweepOval(0.32, 0.32, slabProfile(0.32, 0.4, 0.08, 3), 32), T(cx + sx * 0.5, my, mz)), explode: [sx * 3, my * 0.4, mz * 0.8], anchor: [cx + sx * 0.5, my, mz] });
    }
    add({ key: `pcb-${side}`, name: `${side === 'L' ? 'Left' : 'Right'} main board`, group: 'pcb', side, material: 'pcb', internal: true,
      description: side === 'R' ? 'CONCEPT: main PCB with Bluetooth SoC / DSP, amplifiers and the USB-C charging circuit.' : 'CONCEPT: secondary PCB with amplifiers, microphone interface and battery management.',
      mesh: transformMesh(sweepOval(D.cupA - 1.35, D.cupB - 1.35, slabProfile(Math.min(D.cupA, D.cupB) - 1.35, 0.14, 0.05, 2), 64), T(outerX - sx * 0.55, 0, 0)), explode: out(3) });
    // amplifiers: 6 channels per cup -> two 3-ch amp packages per side (concept)
    for (const [ai, ay] of [[0, 0.6], [1, -0.7]] as const) {
      add({ key: `amp-${side}-${ai}`, name: `${side === 'L' ? 'Left' : 'Right'} amplifier ${ai === 0 ? '(environmental)' : '(music)'}`, group: 'chip', side, material: 'chip', internal: true,
        description: 'CONCEPT: multichannel class-D / headphone amplifier for three drivers. Topology (6 independent DAC/amp paths per cup vs. alternatives) must be validated with the chipset vendor.',
        mesh: transformMesh(box(0.22, 0.9, 1.1), T(outerX - sx * 0.72, ay, ai === 0 ? 1.4 : -1.4)), explode: v3.add(out(3.5), [0, 0, ai === 0 ? 1 : -1]), anchor: [outerX - sx * 0.72, ay, ai === 0 ? 1.4 : -1.4] });
    }
    add({ key: `encoder-${side}`, name: `${side === 'L' ? 'Left' : 'Right'} rotary encoder`, group: 'encoder', side, material: 'metal', internal: true,
      description: 'CONCEPT: detented rotary encoder with push switch under the dial.',
      mesh: transformMesh(sweepOval(0.75, 0.75, slabProfile(0.75, 0.55, 0.1, 3), 40), T(outerX - sx * 0.15, D.dialY, D.dialZ)), explode: out(8) });
  }
  // Right cup: DSP / BT SoC, USB-C; left cup: battery
  add({ key: 'dsp', name: 'Bluetooth SoC + DSP', group: 'chip', side: 'R', material: 'chip', internal: true,
    description: 'CONCEPT: Bluetooth audio SoC with DSP running the Infono firmware core (this simulator executes the same core). Chipset not yet selected.',
    mesh: transformMesh(box(0.25, 1.5, 1.5), T(D.cupX + D.cupT / 2 - 0.72, 2.3, 0)), explode: [3.5, 1.5, 0], anchor: [D.cupX + D.cupT / 2 - 0.72, 2.3, 0] });
  add({ key: 'usb', name: 'USB-C charging port', group: 'usb', side: 'R', material: 'metal', internal: true,
    description: 'USB-C charging (and potential wired firmware recovery) port. Position conceptual.',
    mesh: transformMesh(sweepOval(0.22, 0.48, slabProfile(0.22, 0.75, 0.08, 3), 32), M(T(D.cupX, -D.cupA + 0.25, 0.6), R([0, 0, 1], 90))), explode: [3, -3, 0] });
  add({ key: 'battery', name: 'Rechargeable battery', group: 'battery', side: 'L', material: 'battery', internal: true,
    description: 'CONCEPT: Li-ion/Li-po pouch cell. Capacity, runtime and thermal behaviour require the real hardware.',
    mesh: transformMesh(box(0.55, 2.4, 3.2), T(-(D.cupX + D.cupT / 2 - 0.95), 1.0, 0)), explode: [-4.5, 1, 0] });

  // Headband (outer shell + fabric underside)
  const arc = (rx: number, ry: number, y0: number, n = 64) =>
    Array.from({ length: n + 1 }, (_, i) => { const t = -Math.PI / 2 + (i / n) * Math.PI; return [rx * Math.sin(t), y0 + ry * Math.cos(t), 0] as Vec3; });
  const bandPath = arc(D.bandRx, D.bandRy, D.bandY0);
  const bandCenter: Vec3 = [0, D.bandY0, 0];
  const outward = (p: Vec3) => v3.norm(v3.sub(p, bandCenter));
  const shellMesh = (() => {
    // per-point up = outward normal so the band is flat against the head
    const B = sweepPath(bandPath, [0, 1, 0], 3.7, 1.0, 24, 0.55);
    return B;
  })();
  // Re-orient: sweepPath uses a constant `up`; for an arc we rebuild with outward frames.
  const bandBuild = (rOff: number, w: number, h: number) => {
    const path = arc(D.bandRx + rOff, D.bandRy + rOff, D.bandY0);
    const Bd = new Builder(); const segs = 24;
    let len = 0;
    for (let i = 0; i < path.length; i++) {
      const N = outward(path[i]); const Tn = v3.norm(v3.sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]));
      const Bn = v3.cross(Tn, N);
      if (i) len += v3.len(v3.sub(path[i], path[i - 1]));
      for (let s = 0; s < segs; s++) {
        const t = (s / segs) * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t), e = 0.35;
        const a = Math.sign(c) * Math.pow(Math.abs(c), e) * w / 2, b = Math.sign(sn) * Math.pow(Math.abs(sn), e) * h / 2;
        Bd.vert(v3.add(path[i], v3.add(v3.scale(Bn, a), v3.scale(N, b))), v3.add(v3.scale(Bn, Math.sign(c) * Math.pow(Math.abs(c), 2 - e) / w), v3.scale(N, Math.sign(sn) * Math.pow(Math.abs(sn), 2 - e) / h)), [len, s / segs]);
      }
    }
    Bd.grid(path.length, segs, 0, true);
    return Bd.mesh();
  };
  void shellMesh;
  add({ key: 'headband', name: 'Headband', group: 'headband', side: 'C', material: 'body', internal: false,
    description: 'Curved headband with adjustable sliders. Carries the inter-cup cable.', mesh: bandBuild(0.25, 3.8, 1.05), explode: [0, 4, 0] });
  add({ key: 'headband-fabric', name: 'Headband cushion', group: 'band-fabric', side: 'C', material: 'fabric', internal: false,
    description: 'Fabric headband cushion.', mesh: bandBuild(-0.6, 3.2, 0.7), explode: [0, 2.6, 0] });
  // Wordmark on the top of the headband
  const top: Vec3 = [0, D.bandY0 + D.bandRy + 0.25 + 0.54, 0];
  add({ key: 'wordmark', name: 'Infono wordmark', group: 'decal', side: 'C', material: 'decal', internal: false, decal: 'wordmark',
    description: 'Infono branding.', mesh: transformMesh(quad(4.2, 1.4), M(T(top[0], top[1], top[2]), R([1, 0, 0], -90))), explode: [0, 4, 0] });
  // Inter-cup wiring (inside the headband)
  add({ key: 'wire', name: 'Inter-cup cable', group: 'wire', side: 'C', material: 'copper', internal: true,
    description: 'CONCEPT: multi-conductor cable carrying left-cup audio channels / control between earcups. A digital link vs. analogue lines is a hardware decision.',
    mesh: (() => {
      const p = arc(D.bandRx - 0.1, D.bandRy - 0.1, D.bandY0, 48);
      p.unshift([-D.cupX - 0.2, D.cupA - 0.8, 0]); p.push([D.cupX + 0.2, D.cupA - 0.8, 0]);
      return sweepPath(p, [0, 0, 1], 0.22, 0.22, 10, 0);
    })(), explode: [0, 3.2, 0] });
  return parts;
}

/** Points used by the signal-flow visualisation. */
export function signalNodes(parts: Part[]) {
  const by = (k: string) => parts.find((p) => p.key === k)!;
  return {
    micL: [by('mic-L-0').anchor!, by('mic-L-1').anchor!],
    micR: [by('mic-R-0').anchor!, by('mic-R-1').anchor!],
    dsp: by('dsp').anchor!,
    ampL: [by('amp-L-0').anchor!, by('amp-L-1').anchor!],
    ampR: [by('amp-R-0').anchor!, by('amp-R-1').anchor!],
    drivers: Array.from({ length: 12 }, (_, i) => parts.find((p) => p.driverIndex === i)!.anchor!),
    bt: [DIM.cupX + 0.4, 4.2, 1.2] as Vec3,
    wireArc: (n = 32) => Array.from({ length: n + 1 }, (_, i) => { const t = Math.PI / 2 - (i / n) * Math.PI; return [(DIM.bandRx - 0.1) * Math.sin(t), DIM.bandY0 + (DIM.bandRy - 0.1) * Math.cos(t), 0] as Vec3; }),
  };
}

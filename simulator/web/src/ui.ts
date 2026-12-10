/** Small DOM helpers + parameter-bound controls (firmware is the source of truth). */
import type { InfonoClient } from '../../../protocol/ts/infono-protocol';
import { PARAM_BY_NAME, ParamName } from '../../../protocol/ts/params.generated';

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'html') el.innerHTML = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

export const ICON = {
  ear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 9.5a5 5 0 0 1 10 0c0 2.6-2.3 3.4-2.7 5.4-.4 2.1-1.5 3.6-3.3 3.6-1.3 0-2.2-.8-2.4-1.9"/><path d="M8.6 9.6a2.4 2.4 0 0 1 4.8 0"/><path d="M18.6 7.6a6 6 0 0 1 0 6.8"/><path d="M20.8 5.6a9 9 0 0 1 0 10.8"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>',
  mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m22 9-6 6M16 9l6 6"/></svg>',
  speaker: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="var(--surface)"/><circle cx="15" cy="12" r="2" fill="var(--surface)"/><circle cx="8" cy="18" r="2" fill="var(--surface)"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  bt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m7 7 10 10-5 5V2l5 5L7 17"/></svg>',
  headphones: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><rect x="3" y="14" width="4" height="7" rx="1.5"/><rect x="17" y="14" width="4" height="7" rx="1.5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
};

type Fmt = (v: number) => string;

/**
 * Binds controls to firmware parameters. Writes go through the protocol (coalesced
 * per parameter while a write is in flight); displayed values always come from the
 * firmware's applied value, so clamping and safety caps are visible immediately.
 */
export class ParamBinder {
  private updaters = new Map<number, Set<(v: number) => void>>();
  private inflight = new Map<number, number | null>();
  onError?: (e: Error) => void;
  constructor(public client: InfonoClient) {
    client.on('params', (ch) => ch.forEach((v, id) => this.notify(id, v)));
  }
  id(name: ParamName) { return PARAM_BY_NAME.get(name)!.id; }
  get(name: ParamName) { return this.client.get(this.id(name)); }
  watch(name: ParamName, fn: (v: number) => void) {
    const id = this.id(name);
    if (!this.updaters.has(id)) this.updaters.set(id, new Set());
    this.updaters.get(id)!.add(fn);
    fn(this.client.get(id));
  }
  notify(id: number, v: number) { this.updaters.get(id)?.forEach((f) => f(v)); }
  refreshAll() { this.updaters.forEach((set, id) => set.forEach((f) => f(this.client.get(id)))); }
  async set(name: ParamName, v: number) {
    const id = this.id(name);
    if (this.inflight.has(id)) { this.inflight.set(id, v); return; }
    this.inflight.set(id, null);
    try {
      let next: number | null = v;
      while (next !== null) {
        this.inflight.set(id, null);
        const { applied } = await this.client.setParam(id, next);
        applied.forEach((val, pid) => this.notify(pid, val));
        next = this.inflight.get(id) ?? null;
      }
    } catch (e) { this.onError?.(e as Error); this.notify(id, this.client.get(id)); }
    finally { this.inflight.delete(id); }
  }
  async setMany(values: [ParamName, number][]) {
    const { applied } = await this.client.setParams(values.map(([n, v]) => [this.id(n), v] as [number, number]));
    applied.forEach((val, pid) => this.notify(pid, val));
  }

  slider(name: ParamName, label: string, fmt: Fmt = (v) => `${+v.toFixed(1)}`, opts: { min?: number; max?: number; cls?: string } = {}) {
    const def = PARAM_BY_NAME.get(name)!;
    const input = h('input', { type: 'range', min: opts.min ?? def.min, max: opts.max ?? def.max, step: def.step || 'any', 'aria-label': label, 'data-param': name });
    const val = h('span', { class: 'val' });
    input.addEventListener('input', () => { val.textContent = fmt(+input.value); paint(); this.set(name, +input.value); });
    const paint = () => { const p = ((+input.value - +input.min) / (+input.max - +input.min)) * 100; input.style.setProperty('--p', `${p}%`); };
    this.watch(name, (v) => { if (document.activeElement !== input) input.value = String(v); val.textContent = fmt(v); paint(); });
    return h('label', { class: `ctl slider ${opts.cls ?? ''}` }, h('span', { class: 'lbl' }, label), val, input);
  }
  toggle(name: ParamName, label: string, opts: { cls?: string; onChange?: (on: boolean) => void } = {}) {
    const btn = h('button', { class: `switch ${opts.cls ?? ''}`, role: 'switch', 'aria-label': label, 'data-param': name });
    btn.addEventListener('click', () => { const on = !(this.get(name) >= 0.5); this.set(name, on ? 1 : 0); opts.onChange?.(on); });
    this.watch(name, (v) => { btn.setAttribute('aria-checked', v >= 0.5 ? 'true' : 'false'); });
    return h('div', { class: 'ctl toggle' }, h('span', { class: 'lbl' }, label), btn);
  }
  select(name: ParamName, label: string, options: string[]) {
    const sel = h('select', { 'aria-label': label, 'data-param': name }, ...options.map((o, i) => h('option', { value: i }, o)));
    sel.addEventListener('change', () => this.set(name, +sel.value));
    this.watch(name, (v) => { sel.value = String(Math.round(v)); });
    return h('label', { class: 'ctl select' }, h('span', { class: 'lbl' }, label), sel);
  }
}

export function toast(msg: string, kind: 'info' | 'warn' | 'error' = 'info') {
  let host = document.getElementById('toasts');
  if (!host) { host = h('div', { id: 'toasts' }); document.body.append(host); }
  const t = h('div', { class: `toast ${kind}` }, msg);
  host.append(t);
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4300);
}

export function download(name: string, data: string, type = 'application/json') {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
}

/** Draws a polyline of a Float32Array into a canvas with the given colour. */
export function drawWave(cv: HTMLCanvasElement, data: Float32Array | null, color: string, opts: { clear?: boolean; scale?: number } = {}) {
  const c = cv.getContext('2d')!;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = cv.clientWidth * dpr, hh = cv.clientHeight * dpr;
  if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
  if (opts.clear !== false) c.clearRect(0, 0, w, hh);
  if (!data || !data.length) return;
  c.strokeStyle = color; c.lineWidth = 1.4 * dpr; c.beginPath();
  const s = opts.scale ?? 1;
  for (let i = 0; i < data.length; i++) {
    const x = (i / (data.length - 1)) * w, y = hh / 2 - data[i] * s * (hh / 2) * 0.92;
    i ? c.lineTo(x, y) : c.moveTo(x, y);
  }
  c.stroke();
}

/** Log-frequency spectrum plot (dB array from spectrumDb). */
export function drawSpectrum(cv: HTMLCanvasElement, specs: { db: Float32Array; color: string; fill?: boolean }[], sr: number, opts: { grid?: boolean; markers?: number[] } = {}) {
  const c = cv.getContext('2d')!;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = cv.clientWidth * dpr, hh = cv.clientHeight * dpr;
  if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
  c.clearRect(0, 0, w, hh);
  const fx = (f: number) => (Math.log10(f / 20) / Math.log10(1000)) * w;
  const fy = (db: number) => hh - ((Math.max(-100, Math.min(0, db)) + 100) / 100) * hh;
  if (opts.grid !== false) {
    c.strokeStyle = getComputedStyle(cv).getPropertyValue('--grid') || 'rgba(128,128,128,.15)'; c.lineWidth = dpr;
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { c.beginPath(); c.moveTo(fx(f), 0); c.lineTo(fx(f), hh); c.stroke(); }
    for (const d of [-20, -40, -60, -80]) { c.beginPath(); c.moveTo(0, fy(d)); c.lineTo(w, fy(d)); c.stroke(); }
  }
  for (const s of specs) {
    const n = s.db.length, binHz = sr / 2 / n;
    c.beginPath();
    let started = false;
    for (let i = 1; i < n; i++) {
      const f = i * binHz; if (f < 20 || f > 20000) continue;
      const x = fx(f), y = fy(s.db[i]);
      if (!started) { c.moveTo(x, s.fill ? hh : y); if (s.fill) c.lineTo(x, y); started = true; } else c.lineTo(x, y);
    }
    if (s.fill) { c.lineTo(w, hh); c.closePath(); c.fillStyle = s.color; c.fill(); }
    else { c.strokeStyle = s.color; c.lineWidth = 1.5 * dpr; c.stroke(); }
  }
  if (opts.markers) { c.fillStyle = 'rgba(255,32,56,.8)'; for (const f of opts.markers) c.fillRect(fx(f) - dpr, 0, 2 * dpr, hh); }
}

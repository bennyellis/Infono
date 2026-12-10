/**
 * Bridge between the companion app and the embedded simulator page (WebView) that runs
 * the Infono firmware compiled to WebAssembly.
 *
 * Message contract (JSON strings):
 *   page -> app  {t:'ready', version}          firmware loaded, protocol session open
 *                {t:'frame', b:<base64>}         protocol frame from the firmware
 *                {t:'log', level, msg}           optional diagnostics
 *   app -> page  {t:'frame', b:<base64>}         protocol frame for the firmware
 *                {t:'media', cmd}                optional: play/pause/next/previous on the page's player
 *                {t:'view', view}                optional: 'consumer' | 'engineering' presentation hint
 * App -> page messages are delivered with
 *   webview.injectJavaScript(`window.InfonoBridge&&window.InfonoBridge.receive(${JSON.stringify(json)})`)
 */
import type { Transport } from '../../protocol/ts/infono-protocol';
import type { FirmwareLink } from '../hardware/FirmwareInfonoDeviceAdapter';
import { base64ToBytes, bytesToBase64 } from './base64';

export type BridgeMessage =
  | { t: 'ready'; version?: string }
  | { t: 'frame'; b: string }
  | { t: 'log'; level?: number; msg?: string }
  | { t: 'media'; cmd: 'playPause' | 'next' | 'previous' }
  | { t: 'view'; view: 'consumer' | 'engineering' };

export type SimulatorView = 'consumer' | 'engineering';

export class VirtualBridge {
  private post: ((json: string) => void) | null = null;
  private readyVersion: string | null = null;
  private readyWaiters: ((v: string) => void)[] = [];
  private frameSink: ((f: Uint8Array) => void) | null = null;
  private closeSinks: (() => void)[] = [];
  private presentation: SimulatorView | null = null;
  private presentListeners = new Set<() => void>();
  readonly logs: { level: number; msg: string }[] = [];

  /** Called by the WebView host when the page is mounted. */
  attach(post: (json: string) => void) {
    this.post = post;
  }

  /** Called when the WebView unmounts or reloads: the firmware instance is gone. */
  detach() {
    this.post = null;
    this.readyVersion = null;
    this.frameSink = null;
    const sinks = this.closeSinks.splice(0);
    sinks.forEach((cb) => cb());
  }

  get version(): string | null {
    return this.readyVersion;
  }

  /** Raw message from the page (WebView onMessage data). */
  handleMessage(raw: string) {
    let m: BridgeMessage;
    try {
      m = JSON.parse(raw) as BridgeMessage;
    } catch {
      return;
    }
    if (m.t === 'ready') {
      if (this.readyVersion !== null) this.resetSessions();
      this.readyVersion = m.version ?? 'unknown';
      this.readyWaiters.splice(0).forEach((w) => w(this.readyVersion!));
    } else if (m.t === 'frame' && typeof m.b === 'string') {
      this.frameSink?.(base64ToBytes(m.b));
    } else if (m.t === 'log') {
      this.logs.push({ level: m.level ?? 0, msg: String(m.msg ?? '') });
      if (this.logs.length > 100) this.logs.shift();
    }
  }

  /** The page reloaded or crashed: previous links are dead (a new 'ready' follows). */
  resetSessions() {
    this.readyVersion = null;
    this.frameSink = null;
    this.closeSinks.splice(0).forEach((cb) => cb());
  }

  send(m: BridgeMessage) {
    this.post?.(JSON.stringify(m));
  }

  whenReady(timeoutMs: number): Promise<string> {
    if (this.readyVersion !== null) return Promise.resolve(this.readyVersion);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.readyWaiters = this.readyWaiters.filter((w) => w !== done);
        reject(new Error('The virtual device did not start. The embedded simulator page has not loaded.'));
      }, timeoutMs);
      const done = (v: string) => {
        clearTimeout(t);
        resolve(v);
      };
      this.readyWaiters.push(done);
    });
  }

  /** Opens a protocol link to the firmware inside the page. */
  async openLink(timeoutMs = 15000): Promise<FirmwareLink> {
    await this.whenReady(timeoutMs);
    const transport: Transport = {
      send: (frame) => this.send({ t: 'frame', b: bytesToBase64(frame) }),
      onFrame: (cb) => {
        this.frameSink = cb;
      },
      close: () => {
        this.frameSink = null;
      },
    };
    return { transport, onClose: (cb) => this.closeSinks.push(cb) };
  }

  // ───── presentation of the (normally hidden) WebView ─────
  present(view: SimulatorView) {
    this.presentation = view;
    this.send({ t: 'view', view });
    this.presentListeners.forEach((l) => l());
  }
  dismiss() {
    this.presentation = null;
    this.send({ t: 'view', view: 'consumer' });
    this.presentListeners.forEach((l) => l());
  }
  get presented(): SimulatorView | null {
    return this.presentation;
  }
  onPresentationChange(l: () => void): () => void {
    this.presentListeners.add(l);
    return () => this.presentListeners.delete(l);
  }
}

export const virtualBridge = new VirtualBridge();

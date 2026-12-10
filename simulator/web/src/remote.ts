/**
 * Remote control (device side). Connects the running simulator to a LAN relay so the
 * companion app on a phone can control it. Relay framing:
 *   binary message = [sessionId u8][protocol frame]
 *   relay -> device control = [0xFF, sessionId, 1 = client opened | 0 = client closed]
 * Every remote session is authenticated (HMAC-SHA256 over a nonce, keyed by the PIN).
 */
import type { SimHost } from './host';
import type { Transport } from '../../../protocol/ts/infono-protocol';

export interface RemoteState { status: 'off' | 'connecting' | 'online' | 'error'; room: string; pin: string; clients: number; url: string; error?: string }

export class RemoteBridge {
  private ws: WebSocket | null = null;
  private sessions = new Map<number, Transport>();
  state: RemoteState = { status: 'off', room: '', pin: '', clients: 0, url: '' };
  onChange?: (s: RemoteState) => void;
  /** Session ids reserved for remote clients (2 is the embedded app). */
  private freeIds = [1, 3];
  private map = new Map<number, number>();   // relay session -> firmware session

  constructor(private host: SimHost) {}

  start(url: string) {
    this.stop();
    const room = Math.random().toString(36).slice(2, 8).toUpperCase();
    const pinNum = new Uint32Array(1); crypto.getRandomValues(pinNum);
    const pin = String(pinNum[0] % 1000000).padStart(6, '0');
    this.host.setPairingSecret(new TextEncoder().encode(pin));
    const full = `${url.replace(/\/$/, '')}/?role=device&room=${room}`;
    this.state = { status: 'connecting', room, pin, clients: 0, url: full };
    this.emit();
    let ws: WebSocket;
    try { ws = new WebSocket(full); } catch (e) { this.state = { ...this.state, status: 'error', error: String((e as Error).message) }; this.emit(); return; }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => { this.state.status = 'online'; this.emit(); };
    ws.onerror = () => { this.state = { ...this.state, status: 'error', error: 'Could not reach the relay. Start it with: node tools/relay/infono-relay.mjs' }; this.emit(); };
    ws.onclose = () => { if (this.ws === ws) { this.closeAll(); if (this.state.status !== 'error') this.state.status = 'off'; this.emit(); } };
    ws.onmessage = (e) => {
      if (!(e.data instanceof ArrayBuffer)) return;
      const d = new Uint8Array(e.data);
      if (d.length === 3 && d[0] === 0xff) {
        const rs = d[1];
        if (d[2] === 1) this.open(rs); else this.close(rs);
        return;
      }
      const rs = d[0];
      if (!this.map.has(rs)) this.open(rs);
      const fs = this.map.get(rs);
      if (fs !== undefined) this.sessions.get(fs)?.send(d.subarray(1));
    };
  }

  private open(rs: number) {
    if (this.map.has(rs)) return;
    const fs = this.freeIds.shift();
    if (fs === undefined) return;   // firmware supports 4 sessions in total
    const tr = this.host.openSession(fs, true);
    tr.onFrame((frame) => {
      if (!this.ws || this.ws.readyState !== 1) return;
      const out = new Uint8Array(frame.length + 1); out[0] = rs; out.set(frame, 1); this.ws.send(out);
    });
    this.sessions.set(fs, tr); this.map.set(rs, fs);
    this.state.clients = this.map.size; this.emit();
  }
  private close(rs: number) {
    const fs = this.map.get(rs);
    if (fs === undefined) return;
    this.sessions.get(fs)?.close?.(); this.sessions.delete(fs); this.map.delete(rs); this.freeIds.push(fs);
    this.state.clients = this.map.size; this.emit();
  }
  private closeAll() { [...this.map.keys()].forEach((rs) => this.close(rs)); }
  stop() { const ws = this.ws; this.ws = null; ws?.close(); this.closeAll(); this.state = { status: 'off', room: '', pin: '', clients: 0, url: '' }; this.emit(); }
  private emit() { this.onChange?.({ ...this.state }); }
}

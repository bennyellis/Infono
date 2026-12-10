/**
 * Controller-side link to a desktop simulator through the Infono relay
 * (tools/relay/infono-relay.mjs). The relay only forwards bytes; authentication is
 * end-to-end: the firmware challenges this session and the app answers with
 * HMAC-SHA256(PIN, nonce).
 */
import type { Transport } from '../../../protocol/ts/infono-protocol';
import type { FirmwareLink } from '../FirmwareInfonoDeviceAdapter';

export interface RemoteConfig {
  /** Relay address, e.g. "192.168.1.20:8787" or "ws://host:8787". */
  url: string;
  room: string;
  /** 6-digit pairing PIN shown by the desktop simulator. */
  pin: string;
}

export function relayUrl(cfg: RemoteConfig, role: 'controller' | 'device' = 'controller'): string {
  let base = cfg.url.trim();
  if (!/^wss?:\/\//i.test(base)) base = `ws://${base}`;
  base = base.replace(/\/+$/, '');
  return `${base}/?role=${role}&room=${encodeURIComponent(cfg.room.trim())}`;
}

export function pinSecret(pin: string): Uint8Array {
  const digits = pin.replace(/\D/g, '');
  return Uint8Array.from(digits, (c) => c.charCodeAt(0));
}

type WS = {
  binaryType: string;
  readyState: number;
  onopen: ((e: unknown) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onclose: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  send(d: ArrayBuffer): void;
  close(): void;
};

export function openWebSocketLink(cfg: RemoteConfig, timeoutMs = 6000): Promise<FirmwareLink> {
  const Ctor = (globalThis as unknown as { WebSocket?: new (url: string) => WS }).WebSocket;
  if (!Ctor) return Promise.reject(new Error('WebSocket is not available on this platform.'));
  if (pinSecret(cfg.pin).length !== 6) return Promise.reject(new Error('Enter the 6-digit PIN shown by the desktop simulator.'));
  return new Promise((resolve, reject) => {
    const ws = new Ctor(relayUrl(cfg));
    ws.binaryType = 'arraybuffer';
    let sink: ((f: Uint8Array) => void) | null = null;
    const closeCbs: (() => void)[] = [];
    let opened = false;
    const timer = setTimeout(() => {
      if (!opened) {
        ws.close();
        reject(new Error(`Could not reach the relay at ${cfg.url}.`));
      }
    }, timeoutMs);
    ws.onmessage = (e) => {
      const d = e.data;
      if (d instanceof ArrayBuffer) sink?.(new Uint8Array(d));
      else if (ArrayBuffer.isView(d)) sink?.(new Uint8Array(d.buffer, d.byteOffset, d.byteLength));
    };
    ws.onerror = () => {
      if (!opened) {
        clearTimeout(timer);
        reject(new Error(`No desktop simulator found: check the relay address (${cfg.url}) and the room "${cfg.room}".`));
      }
    };
    ws.onclose = () => {
      clearTimeout(timer);
      if (!opened) reject(new Error(`No desktop simulator found: check the relay address (${cfg.url}) and the room "${cfg.room}".`));
      closeCbs.splice(0).forEach((cb) => cb());
    };
    ws.onopen = () => {
      opened = true;
      clearTimeout(timer);
      const transport: Transport = {
        send: (frame) => ws.send(frame.slice().buffer),
        onFrame: (cb) => {
          sink = cb;
        },
        close: () => ws.close(),
      };
      resolve({ transport, secret: pinSecret(cfg.pin), onClose: (cb) => closeCbs.push(cb) });
    };
  });
}

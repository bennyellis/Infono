#!/usr/bin/env node
/**
 * Infono local relay — lets a phone control the firmware running in a desktop simulator.
 *
 * Dependency-free (node:http + node:crypto, RFC 6455 framing). The relay never inspects,
 * logs or stores payloads: authentication is end-to-end between the phone and the firmware
 * (HMAC-SHA256 challenge with the PIN shown by the simulator).
 *
 *   node tools/relay/infono-relay.mjs [--port 8787] [--host 0.0.0.0]
 *
 * Connections: ws://HOST:PORT/?role=device|controller&room=ROOM
 *  - one device per room (the desktop simulator); a second device replaces the first
 *  - up to 3 controllers per room, assigned session ids 1..3
 *  - controller -> device: [sessionId][frame]
 *  - device -> controller: [sessionId][frame] (sessionId 0xFE = every controller)
 *  - relay -> device:      [0xFF, sessionId, 1] controller connected, [0xFF, sessionId, 0] disconnected
 * A controller that asks for a room without a device is refused (HTTP 404, no upgrade).
 */
import crypto from 'node:crypto';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 64 * 1024;
const MAX_CONTROLLERS = 3;

/** Minimal server-side WebSocket connection. */
class Conn {
  constructor(socket, onMessage, onClose) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.frags = [];
    this.closed = false;
    this.onMessage = onMessage;
    this.onClose = onClose;
    socket.setNoDelay(true);
    socket.on('data', (d) => this.data(d));
    socket.on('close', () => this.finish());
    socket.on('error', () => this.finish());
  }

  data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0, op = b0 & 0x0f, masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); off = 10; }
      if (!masked || len > MAX_MESSAGE) return this.close(1002);  // clients must mask (RFC 6455 §5.1)
      if (this.buf.length < off + 4 + len) return;
      const mask = this.buf.subarray(off, off + 4);
      const payload = Buffer.from(this.buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(off + 4 + len);
      if (op === 0x8) return this.close(payload.length >= 2 ? payload.readUInt16BE(0) : 1000);
      if (op === 0x9) { this.sendFrame(0xa, payload); continue; }  // ping -> pong
      if (op === 0xa) continue;
      if (op === 0x0 || op === 0x1 || op === 0x2) {
        this.frags.push(payload);
        if (!fin) continue;
        const msg = Buffer.concat(this.frags);
        this.frags = [];
        if (msg.length > MAX_MESSAGE) return this.close(1009);
        this.onMessage(msg);
        continue;
      }
      return this.close(1002);
    }
  }

  sendFrame(op, payload) {
    if (this.closed) return;
    const n = payload.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
    if (n >= 126 && n < 65536) { head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(n, 2); }
    else if (n >= 65536) { head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    this.socket.write(Buffer.concat([head, payload]));
  }

  send(bytes) { this.sendFrame(0x2, Buffer.from(bytes)); }

  close(code = 1000) {
    if (this.closed) return;
    const p = Buffer.alloc(2); p.writeUInt16BE(code, 0);
    try { this.sendFrame(0x8, p); } catch { /* ignore */ }
    this.socket.end();
    this.finish();
  }

  finish() {
    if (this.closed) return;
    this.closed = true;
    this.socket.destroy();
    this.onClose();
  }
}

export function createRelay({ port = 8787, host = '0.0.0.0', log = console.log } = {}) {
  /** room -> { device: Conn|null, controllers: Map<sessionId, Conn> } */
  const rooms = new Map();
  const room = (name) => {
    if (!rooms.has(name)) rooms.set(name, { device: null, controllers: new Map() });
    return rooms.get(name);
  };
  const tidy = (name) => {
    const r = rooms.get(name);
    if (r && !r.device && r.controllers.size === 0) rooms.delete(name);
  };

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(`Infono relay. Rooms: ${rooms.size}. Connect with ws://<host>:${port}/?role=device|controller&room=NAME\n`);
  });

  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url ?? '/', 'http://relay');
    const role = url.searchParams.get('role');
    const name = (url.searchParams.get('room') ?? '').slice(0, 64);
    const key = req.headers['sec-websocket-key'];
    if (!key || (role !== 'device' && role !== 'controller') || !name) {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    if (role === 'controller' && !rooms.get(name)?.device) {
      // Refuse before upgrading so the phone gets an immediate, unambiguous failure.
      socket.end('HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\n\r\nNo Infono simulator in this room\n');
      return;
    }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const r = room(name);

    if (role === 'device') {
      const conn = new Conn(
        socket,
        (msg) => {
          if (msg.length < 1) return;
          const sid = msg[0], frame = msg.subarray(1);
          if (sid === 0xfe) r.controllers.forEach((c) => c.send(frame));
          else r.controllers.get(sid)?.send(frame);
        },
        () => {
          if (r.device === conn) {
            r.device = null;
            r.controllers.forEach((c) => c.close(4410));  // device gone
            log(`[relay] device left room "${name}"`);
          }
          tidy(name);
        },
      );
      if (r.device) r.device.close(4409);  // replaced by the newer simulator window
      r.device = conn;
      log(`[relay] device joined room "${name}"`);
      // Announce controllers already waiting (e.g. the simulator page reloaded).
      r.controllers.forEach((_c, sid) => conn.send([0xff, sid, 1]));
      return;
    }

    let sid = 0;
    for (let s = 1; s <= MAX_CONTROLLERS; s++) if (!r.controllers.has(s)) { sid = s; break; }
    const conn = new Conn(
      socket,
      (msg) => r.device?.send(Buffer.concat([Buffer.from([sid]), msg])),
      () => {
        if (r.controllers.get(sid) === conn) {
          r.controllers.delete(sid);
          r.device?.send([0xff, sid, 0]);
          log(`[relay] controller ${sid} left room "${name}"`);
        }
        tidy(name);
      },
    );
    if (!r.device) { conn.close(4404); return; }  // device left during the handshake
    if (!sid) { conn.close(4429); return; }
    r.controllers.set(sid, conn);
    r.device.send([0xff, sid, 1]);
    log(`[relay] controller ${sid} joined room "${name}"`);
  });

  return {
    server,
    listen: () => new Promise((resolve) => server.listen(port, host, () => resolve(server.address()))),
    close: () => new Promise((resolve) => {
      rooms.forEach((r) => { r.device?.close(1001); r.controllers.forEach((c) => c.close(1001)); });
      server.close(() => resolve());
    }),
  };
}

if (typeof import.meta.url === 'string' && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const relay = createRelay({ port: Number(arg('--port', 8787)), host: arg('--host', '0.0.0.0') });
  relay.listen().then((a) => {
    console.log(`Infono relay listening on ws://${a.address}:${a.port}`);
    console.log('Desktop simulator: role=device. Phone: Settings › Device Mode › Remote desktop simulator.');
    console.log('Local network only — traffic is not encrypted; the PIN authenticates the phone to the firmware.');
  });
  process.on('SIGINT', () => relay.close().then(() => process.exit(0)));
}

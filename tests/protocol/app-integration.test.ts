/**
 * Companion app <-> real firmware integration tests.
 *
 *  - FirmwareInfonoDeviceAdapter over an in-process link to the WebAssembly firmware
 *  - the unchanged app store driving it (settings push, dial adoption, safety rules)
 *  - switching device modes through SwitchableDeviceAdapter
 *  - Remote mode: phone adapter -> WebSocket relay -> desktop "device" running the firmware,
 *    with end-to-end HMAC authentication
 *
 * Run: npm run test:integration   (needs simulator/web/firmware/infono.wasm — `npm run build:wasm`)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { InfonoClient } from '../../protocol/ts/infono-protocol';
import { WasmInfonoDevice } from '../../protocol/ts/wasm-device';
import { P } from '../../protocol/ts/params.generated';
import { FirmwareInfonoDeviceAdapter, type FirmwareLink } from '../../src/hardware/FirmwareInfonoDeviceAdapter';
import { MockInfonoDeviceAdapter } from '../../src/hardware/MockInfonoDeviceAdapter';
import { MemoryStorage } from '../../src/hardware/storage';
import { SwitchableDeviceAdapter } from '../../src/hardware/SwitchableDeviceAdapter';
import { openWebSocketLink } from '../../src/hardware/transports/websocketLink';
import type { DeviceEvent } from '../../src/hardware/types';
import { createAppStore } from '../../src/state/createAppStore';
import { APP_STORAGE_KEY, defaultPersistedState, serialize } from '../../src/state/persistence';
import { VirtualBridge } from '../../src/virtual/bridge';
import { base64ToBytes, bytesToBase64 } from '../../src/virtual/base64';
// @ts-expect-error — plain ESM module without type declarations
import { createRelay } from '../../tools/relay/infono-relay.mjs';

const root = process.env.INFONO_ROOT ?? process.cwd();
const wasm = fs.readFileSync(path.resolve(root, 'simulator/web/firmware/infono.wasm'));
const flush = async (rounds = 10) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 2));
};

/** In-process link: what the WebView page does, minus the WebView. */
async function inProcessDevice() {
  const dev = await WasmInfonoDevice.create(wasm, { sampleRate: 48000 });
  let session = 0;
  const closers: (() => void)[] = [];
  const openLink = async (): Promise<FirmwareLink> => {
    session += 1;
    return { transport: dev.openSession(session % 4), onClose: (cb) => closers.push(cb) };
  };
  return { dev, openLink, drop: () => closers.splice(0).forEach((c) => c()) };
}

function firmwareAdapter(openLink: () => Promise<FirmwareLink>, extra: Partial<ConstructorParameters<typeof FirmwareInfonoDeviceAdapter>[0]> = {}) {
  return new FirmwareInfonoDeviceAdapter({
    kind: 'virtual', displayName: 'Infono Virtual Device', thisDeviceName: 'Test phone', openLink, reconnectDelaysMs: [], ...extra,
  });
}

async function connected(a: FirmwareInfonoDeviceAdapter) {
  await a.init();
  await a.connect();
  assert.equal(a.getSnapshot().connection, 'connected');
}

/** Renders a tone through the firmware and returns the RMS of one driver buffer. */
function driverRms(dev: WasmInfonoDevice, driver: number, channel: 'env' | 'music', freq = 1000) {
  const io = dev.buffers, n = 256;
  let r = 0;
  for (let k = 0; k < 40; k++) {
    for (let i = 0; i < n; i++) {
      const v = 0.1 * Math.sin((2 * Math.PI * freq * (k * n + i)) / 48000);
      (channel === 'env' ? io.envL : io.musL)[i] = v;
      (channel === 'env' ? io.envR : io.musR)[i] = v;
    }
    dev.process(n, { env: channel === 'env', music: channel === 'music', drivers: true });
    r = Math.sqrt(io.drivers[driver].subarray(0, n).reduce((a, v) => a + v * v, 0) / n);
  }
  return r;
}

test('base64 helpers round-trip arbitrary frames', () => {
  for (const len of [0, 1, 2, 3, 4, 5, 255, 1036]) {
    const b = Uint8Array.from({ length: len }, (_, i) => (i * 37 + len) & 255);
    assert.deepEqual(base64ToBytes(bytesToBase64(b)), b);
    assert.equal(bytesToBase64(b), Buffer.from(b).toString('base64'));
  }
});

test('adapter connects, reports real firmware identity and no invented battery', async () => {
  const { openLink } = await inProcessDevice();
  const a = firmwareAdapter(openLink);
  await connected(a);
  const s = a.getSnapshot();
  assert.match(s.info.firmwareVersion, /^\d+\.\d+\.\d+$/);
  assert.equal(s.battery.known, false);
  const b = await a.readBattery();
  assert.equal(b.known, false, 'the virtual firmware has no battery to report');
  await assert.rejects(a.checkFirmware(), /physical headphones/);
  await assert.rejects(a.pairSource({ id: 'x', name: 'x', kind: 'phone', rssi: 0 }), (e: Error & { code?: string }) => e.code === 'unsupported');
  a.dispose();
});

test('app commands change the firmware and its actual audio output', async () => {
  const { dev, openLink } = await inProcessDevice();
  const a = firmwareAdapter(openLink);
  await connected(a);
  const before = driverRms(dev, 7, 'music');
  await a.setVolume('music', 50);
  assert.equal(dev.getParam(P.MUS_VOLUME), 50);
  const after = driverRms(dev, 7, 'music');
  assert.ok(Math.abs(20 * Math.log10(after / before) + 12.5) < 0.3, 'volume 75 -> 50 = -12.5 dB at the music mid driver');
  await a.setMute('environment', true);
  assert.equal(driverRms(dev, 1, 'env'), 0, 'muting silences the environmental drivers');
  await a.setChannelEffect('music', 'eq', { enabled: true, gains: [0, 0, 0, 0, 0, 6, 0, 0, 0, 0], curveId: null });
  assert.equal(dev.getParam(P.MUS_EQ_GAIN_1K), 6);
  a.dispose();
});

test('store pushes its settings on connect and adopts dial input executed by the firmware', async () => {
  const { dev, openLink } = await inProcessDevice();
  const adapter = firmwareAdapter(openLink);
  // The app remembers 44 / 66 from a previous session.
  const appStorage = new MemoryStorage();
  const saved = defaultPersistedState();
  saved.audio.volumes = { environment: 44, music: 66 };
  await appStorage.setItem(APP_STORAGE_KEY, serialize(saved));
  const store = createAppStore({ adapter, storage: appStorage, persistDebounceMs: 0 });
  await store.getState().init();
  await flush(30);
  assert.equal(store.getState().device?.connection, 'connected');
  assert.equal(dev.getParam(P.ENV_VOLUME), 44, 'desired state pushed on the connected transition');
  assert.equal(dev.getParam(P.MUS_VOLUME), 66);

  const events: DeviceEvent['type'][] = [];
  adapter.subscribe((e) => events.push(e.type));
  adapter.dialInput.rotateDial('right', 2);       // medium sensitivity: 4 % per detent
  await flush(20);
  assert.equal(dev.getParam(P.MUS_VOLUME), 74);
  assert.equal(store.getState().audio.volumes.music, 74, 'store adopted the hardware-origin change');
  assert.ok(events.includes('dialRotate'));

  adapter.dialInput.pressDial('left', 'single');  // default: mute environment (decided by firmware after the double-press window)
  await flush(5);
  dev.tick(10_000);                                 // the firmware's clock passes the 350 ms window
  await flush(20);
  assert.equal(store.getState().audio.muted.environment, true);
  adapter.dispose();
});

test('safety limits are enforced by the firmware and synchronised back', async () => {
  const { dev, openLink } = await inProcessDevice();
  const a = firmwareAdapter(openLink);
  await connected(a);
  await a.setVolume('music', 90);
  const audioEvents: string[] = [];
  a.subscribe((e) => e.type === 'audio' && audioEvents.push(e.origin));
  await a.configureSafetyLimits({ maxEnvironmentVolume: 100, maxMusicVolume: 60, suddenSoundProtection: true });
  assert.equal(dev.getParam(P.MUS_VOLUME), 60);
  assert.equal(a.getSnapshot().audio.volumes.music, 60);
  assert.ok(audioEvents.includes('hardware'));
  a.dispose();
});

test('changes made from another interface reach this app (multi-interface sync)', async () => {
  const { dev, openLink } = await inProcessDevice();
  const a = firmwareAdapter(openLink);
  await connected(a);
  const seen: number[] = [];
  a.subscribe((e) => e.type === 'audio' && e.origin === 'hardware' && seen.push(e.audio.volumes.environment));
  // A second session (e.g. the desktop simulator's own UI) changes the env volume.
  const other = new InfonoClient(dev.openSession(3));
  await other.connect();
  await other.setParam(P.ENV_VOLUME, 12);
  await flush();
  assert.deepEqual(seen, [12]);
  a.dispose();
});

test('link loss is reported honestly and auto-reconnect restores the connection', async () => {
  const { openLink, drop } = await inProcessDevice();
  const a = firmwareAdapter(openLink, { reconnectDelaysMs: [5] });
  await connected(a);
  const conn: string[] = [];
  a.subscribe((e) => e.type === 'connection' && conn.push(`${e.state}${e.reason ? `:${e.reason}` : ''}`));
  drop();
  await flush(20);
  assert.deepEqual(conn.slice(0, 1), ['disconnected:lost']);
  assert.equal(a.getSnapshot().connection, 'connected');
  await assert.rejects(firmwareAdapter(() => Promise.reject(new Error('page not loaded'))).connect(), /page not loaded/);
  a.dispose();
});

test('switching from Demo to the virtual device makes the store push its settings to the firmware', async () => {
  const mock = new MockInfonoDeviceAdapter({ storage: new MemoryStorage(), thisDeviceName: 'Test phone', latencyMs: 0, autoTick: false, timeScale: 0 });
  const sw = new SwitchableDeviceAdapter(mock);
  const store = createAppStore({ adapter: sw, storage: new MemoryStorage(), persistDebounceMs: 0 });
  await store.getState().init();
  store.getState().setVolume('environment', 23);
  await flush();
  const { dev, openLink } = await inProcessDevice();
  await sw.switchTo(firmwareAdapter(openLink));
  await flush(40);
  assert.equal(sw.kind, 'virtual');
  assert.equal(store.getState().device?.connection, 'connected');
  assert.equal(dev.getParam(P.ENV_VOLUME), 23, 'store state restored onto the new device');
  sw.dispose();
});

test('virtual bridge carries frames as base64 JSON and handles page reloads', async () => {
  const dev = await WasmInfonoDevice.create(wasm, { sampleRate: 48000 });
  const bridge = new VirtualBridge();
  // Fake page: implements the documented contract on top of a firmware session.
  let page: ReturnType<WasmInfonoDevice['openSession']> | null = null;
  const boot = () => {
    page = dev.openSession(0);
    page.onFrame((f) => bridge.handleMessage(JSON.stringify({ t: 'frame', b: bytesToBase64(f) })));
    bridge.handleMessage(JSON.stringify({ t: 'ready', version: dev.version }));
  };
  bridge.attach((json) => {
    const m = JSON.parse(json) as { t: string; b?: string };
    if (m.t === 'frame' && m.b) page?.send(base64ToBytes(m.b));
  });
  setTimeout(boot, 5);
  const a = firmwareAdapter(() => bridge.openLink(1000), { reconnectDelaysMs: [5] });
  await connected(a);
  await a.setAnc(false);
  assert.equal(dev.getParam(P.ANC_ENABLE), 0);
  boot();                                   // page reload: new 'ready' closes old links
  await flush(30);
  assert.equal(a.getSnapshot().connection, 'connected', 'adapter reconnected after the reload');
  a.dispose();
});

// ───────────────────────── remote mode through the relay ─────────────────────────

const relay = createRelay({ port: 0, host: '127.0.0.1', log: () => undefined });
after(() => relay.close());

/** Desktop simulator side: joins the relay as the device and serves firmware sessions. */
async function desktopDevice(port: number, room: string, pin: string) {
  const dev = await WasmInfonoDevice.create(wasm, { sampleRate: 48000 });
  dev.setPairingSecret(new TextEncoder().encode(pin));
  const ws = new WebSocket(`ws://127.0.0.1:${port}/?role=device&room=${room}`);
  ws.binaryType = 'arraybuffer';
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const sessions = new Map<number, ReturnType<WasmInfonoDevice['openSession']>>();
  ws.onmessage = (e) => {
    const m = new Uint8Array(e.data as ArrayBuffer);
    if (m[0] === 0xff) {
      const sid = m[1];
      if (m[2] === 1) {
        const t = dev.openSession(sid, true);      // remote sessions must authenticate
        t.onFrame((f) => { const out = new Uint8Array(f.length + 1); out[0] = sid; out.set(f, 1); ws.send(out); });
        sessions.set(sid, t);
      } else sessions.get(sid)?.close?.(), sessions.delete(sid);
      return;
    }
    sessions.get(m[0])?.send(m.subarray(1));
  };
  return { dev, ws };
}

test('remote: phone controls the desktop firmware through the relay with the correct PIN', async () => {
  const { port } = (await relay.listen()) as { port: number };
  const { dev, ws } = await desktopDevice(port, 'lab', '482913');
  const a = new FirmwareInfonoDeviceAdapter({
    kind: 'remote', displayName: 'Infono Desktop Simulator', thisDeviceName: 'Test phone', reconnectDelaysMs: [],
    openLink: () => openWebSocketLink({ url: `127.0.0.1:${port}`, room: 'lab', pin: '482 913' }),
  });
  await connected(a);
  assert.equal(a.deviceHello?.authState, 'authenticated');
  await a.setVolume('music', 31);
  assert.equal(dev.getParam(P.MUS_VOLUME), 31);
  a.dispose();
  ws.close();
});

test('remote: wrong PIN and empty room are refused', async () => {
  const { port } = relay.server.address() as { port: number };
  const { dev, ws } = await desktopDevice(port, 'lab2', '111111');
  const bad = new FirmwareInfonoDeviceAdapter({
    kind: 'remote', displayName: 'x', thisDeviceName: 'Test phone', reconnectDelaysMs: [],
    openLink: () => openWebSocketLink({ url: `ws://127.0.0.1:${port}`, room: 'lab2', pin: '222222' }),
  });
  await bad.init();
  await assert.rejects(bad.connect(), /NOT_AUTHORIZED|rejected/);
  assert.equal(bad.getSnapshot().connection, 'disconnected');
  assert.equal(dev.getParam(P.MUS_VOLUME), 75, 'nothing changed on the device');
  await assert.rejects(openWebSocketLink({ url: `127.0.0.1:${port}`, room: 'nobody-here', pin: '123456' }), /No desktop simulator found/);
  await assert.rejects(openWebSocketLink({ url: `127.0.0.1:${port}`, room: 'lab2', pin: '12' }), /6-digit PIN/);
  bad.dispose();
  ws.close();
});

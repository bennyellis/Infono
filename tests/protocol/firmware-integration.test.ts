/**
 * Integration test: TypeScript protocol client <-> WebAssembly firmware core.
 * Verifies the command path every UI uses: command -> firmware validation -> audio
 * processing change -> notifications to other sessions -> state sync.
 * Run: npm run test:protocol
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Cmd, InfonoClient, ProtocolError, Status, buildFrame, hmacSha256, parseFrame, sha256 } from '../../protocol/ts/infono-protocol';
import { P } from '../../protocol/ts/params.generated';
import { WasmInfonoDevice } from '../../protocol/ts/wasm-device';

const wasmPath = path.resolve(process.env.INFONO_ROOT ?? process.cwd(), 'simulator/web/firmware/infono.wasm');
const load = () => WasmInfonoDevice.create(fs.readFileSync(wasmPath), { sampleRate: 48000 });
const rms = (x: Float32Array, n: number) => Math.sqrt(x.subarray(0, n).reduce((a, v) => a + v * v, 0) / n);

test('TS SHA-256 / HMAC match known vectors', () => {
  const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
  assert.equal(hex(sha256(new TextEncoder().encode('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(hex(hmacSha256(new TextEncoder().encode('key'), new TextEncoder().encode('The quick brown fox jumps over the lazy dog'))),
    'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
});

test('frames round-trip and corrupted frames are detected', () => {
  const f = buildFrame(0, 42, Cmd.HELLO, new Uint8Array([1, 2, 3]));
  const p = parseFrame(f);
  assert.ok(!('error' in p) && p.seq === 42 && p.cmd === Cmd.HELLO && p.payload.length === 3);
  f[11] ^= 1;
  assert.deepEqual(parseFrame(f), { error: Status.BAD_CRC });
});

test('hello, full parameter sync and atomic set with clamping', async () => {
  const dev = await load();
  const client = new InfonoClient(dev.openSession(0));
  const hello = await client.connect();
  assert.equal(hello.driverCount, 12);
  assert.equal(hello.firmwareVersion, dev.version);
  assert.equal(client.values.size, hello.paramCount);
  const { applied, clamped } = await client.setParams([[P.MUS_VOLUME, 150], [P.ENV_EQ_GAIN_1K, 3.3]]);
  assert.equal(clamped, true);
  assert.equal(applied.get(P.MUS_VOLUME), 100);
  assert.equal(applied.get(P.ENV_EQ_GAIN_1K), 3.5);   // quantised to 0.5 dB steps
  await assert.rejects(client.setParam(0xbeef, 1), (e: unknown) => e instanceof ProtocolError && e.status === Status.BAD_PARAM);
});

test('a change from one interface changes the audio and syncs every other interface', async () => {
  const dev = await load();
  const phone = new InfonoClient(dev.openSession(0));
  const desktop = new InfonoClient(dev.openSession(1));
  await phone.connect(); await desktop.connect();
  const seen: number[] = [];
  desktop.on('params', (ch) => { const v = ch.get(P.MUS_VOLUME); if (v !== undefined) seen.push(v); });
  const n = 256, io = dev.buffers;
  const render = () => {
    for (let i = 0; i < n; i++) { io.musL[i] = io.musR[i] = 0.1 * Math.sin((2 * Math.PI * 1000 * i) / 48000); }
    let acc = 0;
    for (let k = 0; k < 40; k++) { dev.process(n, { env: false, music: true, drivers: true }); acc = rms(io.drivers[7], n); }
    return acc;
  };
  const before = render();
  await phone.setParam(P.MUS_VOLUME, 50);
  const after = render();
  assert.ok(Math.abs(20 * Math.log10(after / before) - (-25 - (-12.5))) < 0.3, `volume 75 -> 50 is -12.5 dB, got ${20 * Math.log10(after / before)}`);
  assert.deepEqual(seen, [50]);
  assert.equal(desktop.get(P.MUS_VOLUME), 50);
});

test('dial input over the protocol updates firmware state and notifies with hardware origin', async () => {
  const dev = await load();
  const c = new InfonoClient(dev.openSession(0));
  await c.connect();
  const origins: number[] = [];
  c.on('params', (_ch, origin) => origins.push(origin));
  const dial = new Promise((r) => c.on('dial', r));
  await c.dialRotate(1, -3);
  await dial;
  assert.equal(c.get(P.MUS_VOLUME), 75 - 12);
  assert.deepEqual(origins, [1]);
});

test('remote sessions require HMAC authentication', async () => {
  const dev = await load();
  const secret = new TextEncoder().encode('482913');
  dev.setPairingSecret(secret);
  const bad = new InfonoClient(dev.openSession(2, true));
  await assert.rejects(bad.connect(new TextEncoder().encode('000000')));
  const good = new InfonoClient(dev.openSession(3, true));
  const hello = await good.connect(secret);
  assert.equal(hello.authState, 'authenticated');
});

test('telemetry notifications carry live driver levels', async () => {
  const dev = await load();
  const c = new InfonoClient(dev.openSession(0));
  await c.connect();
  await c.setNotify(50);
  const io = dev.buffers;
  for (let i = 0; i < 256; i++) io.musL[i] = io.musR[i] = 0.2 * Math.sin((2 * Math.PI * 80 * i) / 48000);
  const t = new Promise<import('../../protocol/ts/infono-protocol').Telemetry>((r) => c.on('telemetry', r));
  for (let k = 0; k < 20; k++) dev.process(256, { env: false, music: true, drivers: false });
  dev.tick(1000);
  const tel = await t;
  assert.ok(tel.drivers[6].rms > tel.drivers[8].rms * 10, 'low-frequency music driver dominates for an 80 Hz tone');
  assert.equal(tel.drivers[0].rms, 0, 'environmental drivers silent with no mic input');
});

test('firmware self-test suite passes inside WebAssembly', async () => {
  const dev = await load();
  const res = dev.selfTest();
  assert.ok(res.length >= 50);
  assert.deepEqual(res.filter((r) => !r.passed).map((r) => r.name), []);
});

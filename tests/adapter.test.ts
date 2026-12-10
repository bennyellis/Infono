import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeviceEvent } from '../src/hardware/types';
import { MemoryStorage } from '../src/hardware/storage';
import { makeAdapter } from './helpers';

test('initial simulated state matches the brief', async () => {
  const a = makeAdapter();
  const s = await a.init();
  assert.equal(s.connection, 'connected');
  assert.equal(s.battery.level, 96);
  assert.equal(s.audio.volumes.environment, 60);
  assert.equal(s.audio.volumes.music, 75);
  assert.equal(s.audio.anc, true);
  assert.deepEqual(
    s.sources.map((x) => x.name),
    ['Test phone', 'MacBook', 'iPad'],
  );
});

test('left dial rotation always drives environment, right drives music', async () => {
  const a = makeAdapter();
  await a.init();
  a.rotateDial('left', 2); // medium = 4 % per detent
  a.rotateDial('right', -3);
  const s = a.getSnapshot();
  assert.equal(s.audio.volumes.environment, 68);
  assert.equal(s.audio.volumes.music, 63);
});

test('rotation respects safety limits and sensitivity', async () => {
  const a = makeAdapter();
  await a.init();
  await a.configureSafetyLimits({ maxMusicVolume: 80, maxEnvironmentVolume: 100, suddenSoundProtection: true });
  await a.configureDials({ ...a.getSnapshot().dials, sensitivity: 'high' });
  const events: DeviceEvent[] = [];
  a.subscribe((e) => events.push(e));
  a.rotateDial('right', 5);
  assert.equal(a.getSnapshot().audio.volumes.music, 80);
  const rot = events.find((e) => e.type === 'dialRotate');
  assert.ok(rot && rot.type === 'dialRotate' && rot.limited);
});

test('dial locks block hardware input only', async () => {
  const a = makeAdapter();
  await a.init();
  const events: DeviceEvent[] = [];
  a.subscribe((e) => events.push(e));

  await a.setDialLock('left', 'rotation');
  a.rotateDial('left', 3);
  assert.equal(a.getSnapshot().audio.volumes.environment, 60);
  a.pressDial('left', 'single'); // press still allowed → mute env
  assert.equal(a.getSnapshot().audio.muted.environment, true);

  await a.setDialLock('right', 'press');
  a.pressDial('right', 'single');
  assert.equal(a.getSnapshot().audio.muted.music, false);
  a.rotateDial('right', 1);
  assert.equal(a.getSnapshot().audio.volumes.music, 79);

  await a.setDialLock('right', 'full');
  a.rotateDial('right', 1);
  a.pressDial('right', 'double');
  assert.equal(a.getSnapshot().audio.volumes.music, 79);
  assert.equal(a.getSnapshot().playback, 'playing');
  assert.equal(events.filter((e) => e.type === 'dialBlocked').length, 4);

  // App commands still work while dials are fully locked.
  await a.setVolume('music', 40);
  assert.equal(a.getSnapshot().audio.volumes.music, 40);
});

test('default press actions: left double toggles ANC, right double play/pause', async () => {
  const a = makeAdapter();
  await a.init();
  a.pressDial('left', 'double');
  assert.equal(a.getSnapshot().audio.anc, false);
  a.pressDial('right', 'double');
  assert.equal(a.getSnapshot().playback, 'paused');
  a.pressDial('right', 'single');
  assert.equal(a.getSnapshot().audio.muted.music, true);
});

test('conversation mode stores and restores levels', async () => {
  const a = makeAdapter();
  await a.init();
  await a.configureDials({ ...a.getSnapshot().dials, left: { single: 'conversationMode', double: 'toggleAnc', lock: 'unlocked' } });
  a.pressDial('left', 'single');
  let s = a.getSnapshot();
  assert.equal(s.conversationMode, true);
  assert.equal(s.audio.anc, false);
  assert.equal(s.audio.volumes.music, 20);
  a.pressDial('left', 'single');
  s = a.getSnapshot();
  assert.deepEqual(s.audio.volumes, { environment: 60, music: 75 });
  assert.equal(s.audio.anc, true);
});

test('multipoint allows at most two sources', async () => {
  const a = makeAdapter();
  await a.init();
  await a.connectSource('src-macbook');
  await a.connectSource('src-ipad');
  let connected = a.getSnapshot().sources.filter((s) => s.connected);
  assert.equal(connected.length, 2);
  await a.setMultipoint(false);
  connected = a.getSnapshot().sources.filter((s) => s.connected);
  assert.equal(connected.length, 1);
  assert.equal(connected[0].id, a.getSnapshot().activeSourceId);
});

test('commands fail while disconnected and when failures are injected', async () => {
  const a = makeAdapter();
  await a.init();
  a.failNextCommands(1);
  await assert.rejects(a.setAnc(false));
  await a.setAnc(false);
  a.simulateConnectionLoss();
  await assert.rejects(a.setVolume('music', 10), /not connected/);
  await a.connect();
  assert.equal(a.getSnapshot().connection, 'connected');
});

test('firmware update runs to completion and bumps the version', async () => {
  const a = makeAdapter();
  await a.init();
  const st = await a.checkFirmware();
  assert.equal(st.phase, 'available');
  await a.updateFirmware();
  const s = a.getSnapshot();
  assert.equal(s.firmware.phase, 'complete');
  assert.equal(s.info.firmwareVersion, '0.9.1');
  assert.equal(s.connection, 'connected');
  assert.equal((await a.checkFirmware()).phase, 'upToDate');
});

test('firmware failure scenario leaves version unchanged', async () => {
  const a = makeAdapter();
  await a.init();
  a.setFirmwareScenario('failDownload');
  await a.checkFirmware();
  await assert.rejects(a.updateFirmware());
  assert.equal(a.getSnapshot().firmware.phase, 'failed');
  assert.equal(a.getSnapshot().info.firmwareVersion, '0.9.0');
});

test('battery drains, alerts once and powers off at 0 %', async () => {
  const a = makeAdapter();
  await a.init();
  const events: DeviceEvent[] = [];
  a.subscribe((e) => events.push(e));
  a.advanceTime(180_000 * 2);
  assert.equal(a.getSnapshot().battery.level, 94);
  a.setBatteryLevel(21);
  a.advanceTime(180_000);
  assert.equal(events.filter((e) => e.type === 'lowBattery').length, 1);
  a.setBatteryLevel(0);
  assert.equal(a.getSnapshot().connection, 'disconnected');
});

test('auto-off after idle while paused', async () => {
  const a = makeAdapter();
  await a.init();
  await a.configurePower({ ...a.getSnapshot().power, autoOffMinutes: 10 });
  await a.sendPlaybackCommand('playPause');
  a.advanceTime(9 * 60_000);
  assert.equal(a.getSnapshot().connection, 'connected');
  a.advanceTime(60_000);
  assert.equal(a.getSnapshot().connection, 'disconnected');
});

test('mock device state persists across launches', async () => {
  const storage = new MemoryStorage();
  const a = makeAdapter(storage);
  await a.init();
  await a.renameHeadphones('Studio cans');
  await new Promise((r) => setTimeout(r, 300));
  a.dispose();
  const b = makeAdapter(storage);
  const s = await b.init();
  assert.equal(s.info.name, 'Studio cans');
});

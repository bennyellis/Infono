import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MemoryStorage } from '../src/hardware/storage';
import { deserialize } from '../src/state/persistence';
import { effectSummary, isAudioDirty } from '../src/state/selectors';
import { flush, makeStore } from './helpers';

test('volume changes reach the simulated headphones', async () => {
  const { store, adapter } = await makeStore();
  store.getState().setVolume('music', 42);
  store.getState().setVolume('environment', 13);
  await flush();
  assert.equal(adapter.getSnapshot().audio.volumes.music, 42);
  assert.equal(adapter.getSnapshot().audio.volumes.environment, 13);
});

test('hardware dial changes update the shared state', async () => {
  const { store, adapter } = await makeStore();
  adapter.rotateDial('right', 2);
  assert.equal(store.getState().audio.volumes.music, 83);
  adapter.pressDial('left', 'single');
  assert.equal(store.getState().audio.muted.environment, true);
  assert.equal(store.getState().dialFeedback?.kind, 'press');
});

test('preset apply / dirty / save / discard', async () => {
  const { store } = await makeStore();
  const s = () => store.getState();
  s().applyPreset('focus');
  assert.equal(s().audio.volumes.environment, 15);
  assert.equal(isAudioDirty(s()), false);
  s().setVolume('music', 30);
  assert.equal(isAudioDirty(s()), true);
  s().discardChanges();
  assert.equal(s().audio.volumes.music, 60);
  assert.equal(isAudioDirty(s()), false);
  s().setVolume('music', 31);
  assert.ok(s().saveActivePreset());
  assert.equal(isAudioDirty(s()), false);
  assert.equal(s().presets.find((p) => p.id === 'focus')!.snapshot.volumes.music, 31);
  assert.ok(s().restoreBuiltIn('focus'));
  assert.equal(s().audio.volumes.music, 60);
});

test('mute does not mark the preset as changed', async () => {
  const { store } = await makeStore();
  store.getState().toggleMute('music');
  assert.equal(isAudioDirty(store.getState()), false);
});

test('custom preset lifecycle: create, rename, duplicate, reorder, delete', async () => {
  const { store } = await makeStore();
  const s = () => store.getState();
  s().setVolume('music', 55);
  const id = s().createPreset({ name: 'Commute', description: '', icon: 'car' })!;
  assert.equal(s().activePresetId, id);
  assert.equal(s().presets.find((p) => p.id === id)!.snapshot.volumes.music, 55);
  assert.ok(s().updatePresetMeta(id, { name: 'Train' }));
  const copy = s().duplicatePreset(id)!;
  assert.equal(s().presets.find((p) => p.id === copy)!.name, 'Train copy');
  const ids = s().presets.map((p) => p.id);
  assert.ok(s().reorderPresets([copy, ...ids.filter((x) => x !== copy)]));
  assert.equal(s().presets[0].id, copy);
  assert.equal(s().deletePreset('default'), false); // built-ins cannot be deleted
  assert.ok(s().deletePreset(copy));
  assert.ok(!s().presets.some((p) => p.id === copy));
});

test('safety limits clamp volume and parental PIN protects them', async () => {
  const { store, adapter } = await makeStore();
  const s = () => store.getState();
  assert.ok(s().setSafety({ maxMusicVolume: 50 }));
  await flush();
  assert.equal(s().audio.volumes.music, 50);
  assert.equal(adapter.getSnapshot().audio.volumes.music, 50);
  s().setVolume('music', 90);
  assert.equal(s().audio.volumes.music, 50);
  s().applyPreset('gym'); // preset asks for 80
  assert.equal(s().audio.volumes.music, 50);
  assert.equal(isAudioDirty(s()), false);

  s().setPin('1234');
  store.setState({ pinUnlockedUntil: 0 });
  assert.equal(s().setSafety({ maxMusicVolume: 100 }), false);
  assert.equal(s().safety.maxMusicVolume, 50);
  assert.equal(s().unlockWithPin('9999'), false);
  assert.ok(s().unlockWithPin('1234'));
  assert.ok(s().setSafety({ maxMusicVolume: 100 }));
});

test('locked presets need the PIN', async () => {
  const { store } = await makeStore();
  const s = () => store.getState();
  s().setPin('4321');
  assert.ok(s().setParentalOption({ lockPresets: true }));
  store.setState({ pinUnlockedUntil: 0 });
  assert.equal(s().createPreset({ name: 'x', description: '', icon: 'star' }), null);
  assert.equal(s().deletePreset('default'), false);
  s().applyPreset('travel'); // selecting presets stays allowed
  assert.equal(s().activePresetId, 'travel');
  assert.equal(await s().factoryReset(), false);
});

test('disconnect blocks controls; reconnection restores last settings', async () => {
  const { store, adapter } = await makeStore();
  const s = () => store.getState();
  s().setVolume('music', 33);
  await flush();
  await s().disconnect();
  assert.equal(s().device!.connection, 'disconnected');
  s().setVolume('music', 99);
  assert.equal(s().audio.volumes.music, 33);
  // Something changes on the device while away (e.g. another phone).
  await adapter.connect();
  await flush(10);
  assert.equal(adapter.getSnapshot().audio.volumes.music, 33);
  assert.equal(s().device!.connection, 'connected');
});

test('switch-preset dial action cycles presets', async () => {
  const { store, adapter } = await makeStore();
  store.getState().setDialConfig('right', { double: 'switchPreset' });
  await flush();
  adapter.pressDial('right', 'double');
  assert.equal(store.getState().activePresetId, 'focus');
});

test('state persists between launches', async () => {
  const storage = new MemoryStorage();
  const adapterStorage = new MemoryStorage();
  const first = await makeStore(storage, adapterStorage);
  first.store.getState().setVolume('environment', 22);
  first.store.getState().createPreset({ name: 'Persisted', description: 'd', icon: 'leaf' });
  first.store.getState().setDialConfig('left', { lock: 'press' });
  await flush(10);
  first.adapter.dispose();
  const second = await makeStore(storage, adapterStorage);
  const s = second.store.getState();
  assert.equal(s.audio.volumes.environment, 22);
  assert.ok(s.presets.some((p) => p.name === 'Persisted'));
  assert.equal(s.dials.left.lock, 'press');
  assert.equal(second.adapter.getSnapshot().dials.left.lock, 'press');
});

test('factory reset clears presets and settings', async () => {
  const { store } = await makeStore();
  const s = () => store.getState();
  s().createPreset({ name: 'Temp', description: '', icon: 'zap' });
  s().setSafety({ maxMusicVolume: 40 });
  assert.ok(await s().factoryReset());
  assert.ok(!s().presets.some((p) => p.name === 'Temp'));
  assert.equal(s().safety.maxMusicVolume, 100);
  assert.equal(s().audio.volumes.music, 75);
});

test('effect edits on "both" keep separate parameters per channel', async () => {
  const { store, adapter } = await makeStore();
  const s = () => store.getState();
  s().updateEffect('music', 'pitch', (p) => ({ ...p, enabled: true, semitones: 3 }));
  s().updateEffect('both', 'reverb', (r) => ({ ...r, enabled: true }));
  await flush();
  assert.equal(s().audio.effects.environment.pitch.semitones, 0);
  assert.equal(adapter.getSnapshot().audio.effects.music.pitch.semitones, 3);
  assert.equal(effectSummary(s().audio, 'pitch'), '+3 Semitones');
  assert.equal(effectSummary(s().audio, 'reverb'), 'Both');
  assert.equal(effectSummary(s().audio, 'compression'), 'Off');
});

test('corrupt or partial saved data falls back safely', () => {
  assert.equal(deserialize('{bad json').presets.length, 9);
  const partial = deserialize(JSON.stringify({ audio: { volumes: { music: 12 } }, settings: { parental: { pin: '1111' } } }));
  assert.equal(partial.audio.volumes.music, 12);
  assert.equal(partial.audio.volumes.environment, 60);
  assert.equal(partial.settings.parental.pin, '1111');
  assert.equal(partial.presets.length, 9);
});

test('command failure resyncs to the device state', async () => {
  const { store, adapter } = await makeStore();
  adapter.failNextCommands(1);
  store.getState().setAnc(false);
  await flush();
  assert.equal(store.getState().audio.anc, true);
  assert.ok(store.getState().toasts.some((t) => t.tone === 'error'));
});

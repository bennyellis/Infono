import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultAudioSnapshot } from '../src/audio/defaults';
import { defaultDialSettings, defaultSafetyLimits } from '../src/hardware/deviceDefaults';
import {
  audioToParams,
  dialsToParams,
  eqBandId,
  paramsToAudio,
  paramsToDials,
  paramsToSafety,
  safetyToParams,
  sanitize,
} from '../src/hardware/firmwareMapping';
import { P, PARAMS } from '../protocol/ts/params.generated';
import type { AudioSnapshot } from '../src/types/audio';
import type { DialSettings } from '../src/types/device';

const reader = (writes: [number, number][]) => {
  const m = new Map<number, number>(PARAMS.map((p) => [p.id, p.default]));
  for (const [id, v] of writes) m.set(id, v);
  return (id: number) => m.get(id) ?? 0;
};

function busySnapshot(): AudioSnapshot {
  const a = defaultAudioSnapshot();
  a.volumes = { environment: 33, music: 88 };
  a.muted = { environment: true, music: false };
  a.anc = false;
  a.effects.music.eq = { enabled: true, gains: [6, 4, 2, 0, -1, -2, 0, 1.5, 3, 4.5], curveId: 'bass' };
  a.effects.environment.pitch = { enabled: true, semitones: -7 };
  a.effects.environment.pan = { enabled: true, balance: -40 };
  a.effects.music.reverb = { enabled: true, roomSize: 70, decay: 2.3, mix: 35 };
  a.effects.music.compression = { enabled: true, threshold: -24, ratio: 4.5, attack: 5, release: 200, makeupGain: 6 };
  a.effects.environment.gate = { enabled: true, threshold: -45, attack: 1.5, hold: 80, release: 300 };
  a.backgroundNoise = { enabled: true, type: 'ocean', volume: 22 };
  return a;
}

test('every AudioSnapshot field maps to an existing firmware parameter', () => {
  const writes = audioToParams(busySnapshot());
  const known = new Set(PARAMS.map((p) => p.id));
  for (const [id] of writes) assert.ok(known.has(id), `unknown id 0x${id.toString(16)}`);
  // 1 ANC + per channel (volume, mute, eq enable + 10 bands, 2 pitch, 2 pan, 4 reverb, 6 comp, 5 gate) + 3 background
  assert.equal(writes.length, 1 + 2 * 32 + 3);
});

test('audio snapshot round-trips through firmware parameters (incl. curve id)', () => {
  const a = busySnapshot();
  const back = paramsToAudio(reader(audioToParams(a)), a);
  assert.deepEqual(back, a);
});

test('curve id is dropped when the firmware gains no longer match', () => {
  const a = busySnapshot();
  const w = audioToParams(a).map(([id, v]): [number, number] => (id === eqBandId('music', 0) ? [id, -3] : [id, v]));
  const back = paramsToAudio(reader(w), a);
  assert.equal(back.effects.music.eq.curveId, null);
  assert.equal(back.effects.music.eq.gains[0], -3);
});

test('values are clamped and quantised exactly like the firmware', () => {
  const a = busySnapshot();
  a.volumes.music = 140;
  a.effects.music.eq.gains[5] = 3.3;
  a.effects.music.reverb.decay = 1.37;
  a.effects.environment.pitch.semitones = 30;
  const w = new Map(audioToParams(a));
  assert.equal(w.get(P.MUS_VOLUME), 100);
  assert.equal(w.get(P.MUS_EQ_GAIN_1K), 3.5);
  assert.equal(w.get(P.MUS_REVERB_DECAY), Math.fround(1.4));
  assert.equal(w.get(P.ENV_PITCH_SEMITONES), 12);
  assert.equal(sanitize(P.ENV_VOLUME, Number.NaN), 60);
});

test('dial settings round-trip (all actions, locks, sensitivities)', () => {
  const d: DialSettings = {
    left: { single: 'toggleNoiseGate', double: 'resetEffects', lock: 'press' },
    right: { single: 'nextTrack', double: 'switchPreset', lock: 'full' },
    sensitivity: 'high',
  };
  assert.deepEqual(paramsToDials(reader(dialsToParams(d))), d);
  assert.deepEqual(paramsToDials(reader([])), defaultDialSettings(), 'firmware defaults equal the app defaults');
});

test('safety limits round-trip and firmware defaults match app defaults', () => {
  const s = { maxEnvironmentVolume: 70, maxMusicVolume: 55, suddenSoundProtection: false };
  assert.deepEqual(paramsToSafety(reader(safetyToParams(s))), s);
  assert.deepEqual(paramsToSafety(reader([])), defaultSafetyLimits());
});

test('firmware audio defaults equal the app defaults', () => {
  const fromFirmware = paramsToAudio(reader([]), defaultAudioSnapshot());
  assert.deepEqual(fromFirmware, defaultAudioSnapshot());
});

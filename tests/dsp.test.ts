import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultChannelEffects } from '../src/audio/defaults';
import { applyChain, eqResponseDb, makeAmbientLoop, makeTestSignal, pitchShift } from '../src/audio/dsp';
import { encodeWav } from '../src/audio/wav';
import type { BackgroundNoiseType } from '../src/types/audio';

const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);

test('EQ graph response peaks at the boosted band', () => {
  const gains = [0, 0, 0, 0, 0, 6, 0, 0, 0, 0];
  assert.ok(Math.abs(eqResponseDb(gains, 1000) - 6) < 0.5);
  assert.ok(Math.abs(eqResponseDb(gains, 31)) < 0.5);
  assert.equal(eqResponseDb([0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 440), 0);
});

test('effect chain renders finite audio and respects toggles', () => {
  const dry = makeTestSignal(22050, 3);
  const fx = defaultChannelEffects();
  const same = applyChain(dry, fx);
  assert.equal(rms(same.l).toFixed(6), rms(dry.l).toFixed(6));
  fx.eq = { enabled: true, gains: [-12, -12, -12, -12, -12, -12, -12, -12, -12, -12], curveId: null };
  fx.reverb.enabled = true;
  fx.compression.enabled = true;
  fx.gate.enabled = true;
  fx.pan = { enabled: true, balance: -100 };
  fx.pitch = { enabled: true, semitones: 5 };
  const wet = applyChain(dry, fx);
  assert.equal(wet.l.length, dry.l.length);
  assert.ok(wet.l.every(Number.isFinite) && wet.r.every(Number.isFinite));
  assert.ok(rms(wet.r) < rms(wet.l) * 0.05, 'full-left pan silences the right side');
});

test('pitch shift keeps duration', () => {
  const dry = makeTestSignal(22050, 2);
  const up = pitchShift(dry, 7);
  assert.equal(up.l.length, dry.l.length);
});

test('every background noise type generates a loop and encodes to WAV', () => {
  const types: BackgroundNoiseType[] = ['white', 'pink', 'brown', 'rain', 'ocean', 'wind', 'forest', 'fan'];
  for (const t of types) {
    const loop = makeAmbientLoop(t, 22050, 8);
    assert.equal(loop.l.length, 22050 * 8);
    const r = rms(loop.l);
    assert.ok(r > 0.01 && r < 0.7, `${t} level ${r}`);
    const wav = encodeWav(loop);
    assert.equal(wav.length, 44 + loop.l.length * 4);
    assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  }
});

import { useEffect, useRef } from 'react';
import { appStore, useApp } from '../state';
import type { BackgroundNoiseType } from '../types/audio';
import { makeAmbientLoop } from './dsp';
import { createLocalPlayer, writeWav, type LocalPlayer } from './player';

const cache = new Map<BackgroundNoiseType, string>();

/**
 * Plays an approximation of the selected background noise through the phone while the
 * (simulated) headphones have background noise switched on and "Phone preview" is enabled.
 * Separate from the hardware control path: the real headphones generate ambience themselves.
 */
export function AmbientPreviewController() {
  const enabled = useApp((s) => s.audio.backgroundNoise.enabled);
  const kind = useApp((s) => s.audio.backgroundNoise.type);
  const volume = useApp((s) => s.audio.backgroundNoise.volume);
  const preview = useApp((s) => s.settings.phonePreview);
  const connected = useApp((s) => s.device?.connection === 'connected');
  const player = useRef<LocalPlayer | null>(null);
  const playing = useRef<BackgroundNoiseType | null>(null);
  const failed = useRef(false);

  const shouldPlay = enabled && preview && connected;

  useEffect(() => {
    let cancelled = false;
    const stop = () => {
      player.current?.release();
      player.current = null;
      playing.current = null;
    };
    if (!shouldPlay) {
      stop();
      return;
    }
    if (playing.current === kind && player.current) return;
    stop();
    (async () => {
      try {
        let uri = cache.get(kind);
        if (!uri) {
          // Yield a frame so the UI updates before generating audio.
          await new Promise((r) => setTimeout(r, 16));
          uri = writeWav(`ambient-${kind}.wav`, makeAmbientLoop(kind));
          cache.set(kind, uri);
        }
        if (cancelled) return;
        const p = await createLocalPlayer(uri, { loop: true, volume: (appStore.getState().audio.backgroundNoise.volume / 100) * 0.8 });
        if (cancelled) return p.release();
        player.current = p;
        playing.current = kind;
        p.play();
        failed.current = false;
      } catch (e) {
        if (!failed.current) {
          failed.current = true;
          appStore
            .getState()
            .toast('Phone preview is unavailable on this device. The setting was still sent to the headphones.', 'warning');
        }
        console.warn('Ambient preview failed', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shouldPlay, kind]);

  useEffect(() => {
    player.current?.setVolume((volume / 100) * 0.8);
  }, [volume]);

  useEffect(() => () => player.current?.release(), []);

  return null;
}

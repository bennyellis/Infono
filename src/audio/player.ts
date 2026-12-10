import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import type { Stereo } from './dsp';
import { encodeWav } from './wav';

/**
 * Phone-side playback for the demonstration features (ambient preview, effect demo).
 * Generated audio is written to the app cache as WAV and played with expo-audio.
 * Fully local: no network, no bundled third-party recordings.
 */

let modeSet = false;
async function ensureMode() {
  if (modeSet) return;
  modeSet = true;
  try {
    await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false, interruptionMode: 'mixWithOthers' });
  } catch {
    // Older expo-audio builds may not support every option — playback still works.
  }
}

export function writeWav(name: string, audio: Stereo): string {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(encodeWav(audio));
  return file.uri;
}

export interface LocalPlayer {
  play(): void;
  pause(): void;
  setVolume(v: number): void;
  release(): void;
  onFinish(cb: () => void): void;
}

export async function createLocalPlayer(uri: string, opts: { loop?: boolean; volume?: number } = {}): Promise<LocalPlayer> {
  await ensureMode();
  const p: AudioPlayer = createAudioPlayer({ uri });
  p.loop = !!opts.loop;
  p.volume = opts.volume ?? 1;
  let finish: (() => void) | null = null;
  const sub = p.addListener('playbackStatusUpdate', (status: { didJustFinish?: boolean }) => {
    if (status.didJustFinish) finish?.();
  });
  return {
    play: () => p.play(),
    pause: () => p.pause(),
    setVolume: (v) => {
      p.volume = Math.max(0, Math.min(1, v));
    },
    release: () => {
      try {
        sub.remove();
        p.pause();
        p.remove();
      } catch {
        // already released
      }
    },
    onFinish: (cb) => {
      finish = cb;
    },
  };
}

import { createStore } from 'zustand/vanilla';
import { clamp, clone } from '../audio/defaults';
import type { Preset } from '../audio/presets';
import { builtInPreset, builtInPresets, newPresetId } from '../audio/presets';
import { DIAL_ACTION_LABELS } from '../hardware/dialActions';
import { defaultDialSettings } from '../hardware/deviceDefaults';
import type { InfonoDeviceAdapter } from '../hardware/InfonoDeviceAdapter';
import type { KeyValueStorage } from '../hardware/storage';
import type { DeviceEvent } from '../hardware/types';
import { DeviceCommandError } from '../hardware/types';
import type { AudioChannel, ChannelTarget } from '../types/audio';
import { AUDIO_CHANNELS } from '../types/audio';
import { createCommandQueue } from './commandQueue';
import { APP_STORAGE_KEY, defaultAppSettings, defaultPersistedState, loadPersisted, pickPersisted, serialize } from './persistence';
import { clampToLimits, resolvePresetAudio, volumeLimit } from './selectors';
import type { AppState, BusyKey, PersistedAppState, ProtectedArea, ToastTone } from './types';

export interface CreateAppStoreOptions {
  adapter: InfonoDeviceAdapter;
  storage: KeyValueStorage;
  /** How long a correct PIN keeps protected areas open. */
  pinUnlockMs?: number;
  persistDebounceMs?: number;
  now?: () => number;
}

const targetChannels = (t: ChannelTarget): AudioChannel[] => (t === 'both' ? [...AUDIO_CHANNELS] : [t]);

function errorMessage(e: unknown): string {
  if (e instanceof DeviceCommandError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong.';
}

export function createAppStore(opts: CreateAppStoreOptions) {
  const { adapter, storage } = opts;
  const now = opts.now ?? (() => Date.now());
  const pinUnlockMs = opts.pinUnlockMs ?? 5 * 60_000;
  let toastSeq = 0;
  let unsubscribeDevice: (() => void) | null = null;
  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  let lastConnection: string | null = null;

  const store = createStore<AppState>()((set, get) => {
    const queue = createCommandQueue((key, e) => {
      const err = e as DeviceCommandError;
      if (err?.code === 'notConnected') return;
      get().toast(`Headphones didn't confirm the change (${key.split(':')[0]}). Restored the last confirmed setting.`, 'error');
      // Resynchronise from the device's last confirmed state.
      const snap = adapter.getSnapshot();
      set({ audio: snap.audio, device: snap });
    });

    const busy = (key: BusyKey, value: boolean) => set((s) => ({ busy: { ...s.busy, [key]: value } }));

    async function withBusy<T>(key: BusyKey, fn: () => Promise<T>, failTone: ToastTone = 'error'): Promise<T | undefined> {
      busy(key, true);
      try {
        return await fn();
      } catch (e) {
        get().toast(errorMessage(e), failTone);
        return undefined;
      } finally {
        busy(key, false);
      }
    }

    const connected = () => get().device?.connection === 'connected';

    /** Push the complete desired configuration (launch / reconnection restore). */
    async function pushAllSettings() {
      const s = get();
      await adapter.configureSafetyLimits(s.safety);
      await adapter.applyAudioSnapshot(clampToLimits(s.audio, s.safety));
      await adapter.configureDials(s.dials);
      await adapter.configurePower(s.power);
      await adapter.configureBehavior(s.behavior);
    }

    function handleDeviceEvent(ev: DeviceEvent) {
      const s = get();
      switch (ev.type) {
        case 'snapshot':
          set({ device: ev.snapshot });
          if (lastConnection !== ev.snapshot.connection) {
            const prev = lastConnection;
            lastConnection = ev.snapshot.connection;
            if (ev.snapshot.connection === 'connected' && prev && prev !== 'connected') {
              pushAllSettings()
                .then(() => get().toast('Reconnected. Your last settings were restored.', 'success'))
                .catch(() => {});
            }
          }
          break;
        case 'audio':
          if (ev.origin === 'hardware') set({ audio: ev.audio });
          break;
        case 'connection':
          if (ev.state === 'disconnected') {
            const msg: Record<string, string> = {
              lost: 'Connection to the headphones was lost.',
              autoOff: 'Headphones turned off after being idle.',
              battery: 'Headphones turned off — battery empty.',
              firmware: 'Headphones are restarting to finish the update.',
            };
            if (ev.reason && msg[ev.reason]) s.toast(msg[ev.reason], ev.reason === 'firmware' ? 'info' : 'warning');
          }
          break;
        case 'lowBattery':
          s.toast(`Headphone battery low (${ev.level}%).`, 'warning');
          break;
        case 'dialRotate':
          set({ dialFeedback: { kind: 'rotate', side: ev.side, volume: ev.volume, limited: ev.limited, at: now() } });
          break;
        case 'dialPress':
          set({
            dialFeedback: { kind: 'press', side: ev.side, gesture: ev.gesture, label: DIAL_ACTION_LABELS[ev.action], at: now() },
          });
          if (ev.action === 'switchPreset') s.cyclePreset(1);
          break;
        case 'dialBlocked':
          set({ dialFeedback: { kind: 'blocked', side: ev.side, input: ev.input, at: now() } });
          break;
        default:
          break;
      }
    }

    function presetsLocked(): boolean {
      return get().isLocked('presets');
    }

    function mutatePresets(fn: (list: Preset[]) => Preset[] | void): boolean {
      if (presetsLocked()) {
        get().toast('Presets are locked. Enter the parental PIN to make changes.', 'warning');
        return false;
      }
      const list = clone(get().presets);
      const out = fn(list) ?? list;
      set({ presets: out });
      return true;
    }

    function sendAudioSnapshot() {
      const audio = get().audio;
      queue.run('audio:snapshot', () => adapter.applyAudioSnapshot(audio));
    }

    return {
      ...defaultPersistedState(),
      hydrated: false,
      device: null,
      busy: {},
      toasts: [],
      dialFeedback: null,
      pinUnlockedUntil: 0,

      async init() {
        if (get().hydrated) return;
        const persisted = await loadPersisted(storage);
        set({ ...persisted });
        const snap = await adapter.init();
        lastConnection = snap.connection;
        set({ device: snap, hydrated: true });
        unsubscribeDevice?.();
        unsubscribeDevice = adapter.subscribe(handleDeviceEvent);

        const s = get();
        if (!s.settings.rememberLastSettings) {
          const startup = s.presets.find((p) => p.id === s.settings.startupPresetId) ?? s.presets[0];
          if (startup) set({ audio: resolvePresetAudio(startup, s.audio, s.safety), activePresetId: startup.id });
        }
        if (snap.connection === 'connected') await pushAllSettings().catch(() => {});
      },

      // ───────────── audio ─────────────

      setVolume(channel, value) {
        if (!connected()) return;
        const s = get();
        const v = clamp(Math.round(value), 0, volumeLimit(s.safety, channel));
        if (v === s.audio.volumes[channel]) return;
        const audio = clone(s.audio);
        audio.volumes[channel] = v;
        set({ audio });
        queue.run(`volume:${channel}`, () => adapter.setVolume(channel, v));
      },

      toggleMute(channel) {
        if (!connected()) return;
        const audio = clone(get().audio);
        audio.muted[channel] = !audio.muted[channel];
        set({ audio });
        const m = audio.muted[channel];
        queue.run(`mute:${channel}`, () => adapter.setMute(channel, m));
      },

      setAnc(enabled) {
        if (!connected()) return;
        const audio = clone(get().audio);
        audio.anc = enabled;
        set({ audio });
        queue.run('anc', () => adapter.setAnc(enabled));
      },

      updateEffect(target, key, update) {
        if (!connected()) return;
        const audio = clone(get().audio);
        for (const ch of targetChannels(target)) {
          const value = update(clone(audio.effects[ch][key]));
          audio.effects[ch][key] = value;
          queue.run(`effect:${ch}:${String(key)}`, () => adapter.setChannelEffect(ch, key, value));
        }
        set({ audio });
      },

      setBackgroundNoise(patch) {
        if (!connected()) return;
        const audio = clone(get().audio);
        audio.backgroundNoise = { ...audio.backgroundNoise, ...patch };
        audio.backgroundNoise.volume = clamp(Math.round(audio.backgroundNoise.volume), 0, 100);
        set({ audio });
        const b = audio.backgroundNoise;
        queue.run('background', () => adapter.setBackgroundNoise(b));
      },

      playbackCommand(cmd) {
        if (!connected()) return;
        queue.run('playback', () => adapter.sendPlaybackCommand(cmd));
      },

      setConversationMode(enabled) {
        if (!connected()) return;
        withBusy('connect', async () => {
          await adapter.setConversationMode(enabled);
          set({ audio: adapter.getSnapshot().audio });
        });
      },

      // ───────────── presets ─────────────

      applyPreset(id) {
        const s = get();
        const p = s.presets.find((x) => x.id === id);
        if (!p) return;
        set({ activePresetId: id, audio: resolvePresetAudio(p, s.audio, s.safety) });
        if (connected()) sendAudioSnapshot();
      },

      saveActivePreset() {
        const s = get();
        const id = s.activePresetId;
        if (!id) return false;
        return s.overwritePresetWithCurrent(id);
      },

      overwritePresetWithCurrent(id) {
        const audio = clone(get().audio);
        audio.muted = { environment: false, music: false };
        const ok = mutatePresets((list) => {
          const p = list.find((x) => x.id === id);
          if (p) p.snapshot = audio;
        });
        if (ok) get().toast('Preset saved.', 'success');
        return ok;
      },

      discardChanges() {
        const id = get().activePresetId;
        if (id) get().applyPreset(id);
      },

      createPreset(meta) {
        const id = newPresetId();
        const audio = clone(get().audio);
        audio.muted = { environment: false, music: false };
        const ok = mutatePresets((list) => {
          list.push({
            id,
            name: meta.name.trim().slice(0, 28) || 'My preset',
            description: meta.description.trim().slice(0, 80) || 'Custom listening profile.',
            icon: meta.icon,
            builtIn: false,
            snapshot: audio,
          });
        });
        if (!ok) return null;
        set({ activePresetId: id });
        get().toast('Preset created.', 'success');
        return id;
      },

      updatePresetMeta(id, meta) {
        return mutatePresets((list) => {
          const p = list.find((x) => x.id === id);
          if (!p) return;
          if (meta.name !== undefined) p.name = meta.name.trim().slice(0, 28) || p.name;
          if (meta.description !== undefined) p.description = meta.description.trim().slice(0, 80);
          if (meta.icon !== undefined) p.icon = meta.icon;
        });
      },

      duplicatePreset(id) {
        const src = get().presets.find((p) => p.id === id);
        if (!src) return null;
        const copyId = newPresetId();
        const ok = mutatePresets((list) => {
          const idx = list.findIndex((p) => p.id === id);
          list.splice(idx + 1, 0, {
            ...clone(src),
            id: copyId,
            name: `${src.name} copy`.slice(0, 28),
            builtIn: false,
          });
        });
        return ok ? copyId : null;
      },

      deletePreset(id) {
        const p = get().presets.find((x) => x.id === id);
        if (!p || p.builtIn) return false;
        const wasActive = get().activePresetId === id;
        const ok = mutatePresets((list) => list.filter((x) => x.id !== id));
        if (!ok) return false;
        const s = get();
        if (s.settings.startupPresetId === id) set({ settings: { ...s.settings, startupPresetId: 'default' } });
        // Keep the current sound; it simply becomes unsaved against no preset.
        if (wasActive) set({ activePresetId: null });
        return true;
      },

      restoreBuiltIn(id) {
        const fresh = builtInPreset(id);
        if (!fresh) return false;
        const ok = mutatePresets((list) => {
          const idx = list.findIndex((p) => p.id === id);
          if (idx >= 0) list[idx] = fresh;
          else list.push(fresh);
        });
        if (ok && get().activePresetId === id) get().applyPreset(id);
        return ok;
      },

      restoreAllBuiltIns() {
        const fresh = builtInPresets();
        const ok = mutatePresets((list) => {
          const custom = list.filter((p) => !p.builtIn);
          return [...fresh, ...custom];
        });
        const active = get().activePresetId;
        if (ok && active && fresh.some((p) => p.id === active)) get().applyPreset(active);
        return ok;
      },

      reorderPresets(ids) {
        return mutatePresets((list) => {
          const byId = new Map(list.map((p) => [p.id, p]));
          const ordered = ids.map((id) => byId.get(id)).filter((p): p is Preset => !!p);
          const rest = list.filter((p) => !ids.includes(p.id));
          return [...ordered, ...rest];
        });
      },

      cyclePreset(direction = 1) {
        const s = get();
        if (s.presets.length === 0) return;
        const idx = s.presets.findIndex((p) => p.id === s.activePresetId);
        const next = s.presets[(idx + direction + s.presets.length) % s.presets.length];
        s.applyPreset(next.id);
        s.toast(`Preset: ${next.name}`, 'info');
      },

      // ───────────── headphones & sources ─────────────

      async connect() {
        await withBusy('connect', () => adapter.connect());
      },

      async disconnect() {
        await withBusy('disconnect', () => adapter.disconnect());
      },

      async forgetHeadphones() {
        await withBusy('forget', () => adapter.forgetHeadphones());
      },

      async pairHeadphones(deviceId) {
        const r = await withBusy('pairHeadphones', () => adapter.pairHeadphones(deviceId));
        return !!r;
      },

      async renameHeadphones(name) {
        await withBusy('connect', () => adapter.renameHeadphones(name));
      },

      async setMultipoint(enabled) {
        await withBusy('connect', () => adapter.setMultipoint(enabled));
      },

      async pairSource(device) {
        const r = await withBusy('pairSource', () => adapter.pairSource(device));
        return !!r;
      },

      async connectSource(id) {
        await withBusy(`source:${id}`, () => adapter.connectSource(id));
      },

      async disconnectSource(id) {
        await withBusy(`source:${id}`, () => adapter.disconnectSource(id));
      },

      async renameSource(id, name) {
        await withBusy(`source:${id}`, () => adapter.renameSource(id, name));
      },

      async removeSource(id) {
        await withBusy(`source:${id}`, () => adapter.removeSource(id));
      },

      async setSourcePriority(ids) {
        await withBusy('connect', () => adapter.setSourcePriority(ids));
      },

      async setActiveSource(id) {
        await withBusy(`source:${id}`, () => adapter.setActiveSource(id));
      },

      // ───────────── dials ─────────────

      setDialConfig(side, patch) {
        const dials = clone(get().dials);
        dials[side] = { ...dials[side], ...patch };
        set({ dials });
        if (connected()) queue.run('dials', () => adapter.configureDials(dials));
      },

      setDialSensitivity(sensitivity) {
        const dials = { ...clone(get().dials), sensitivity };
        set({ dials });
        if (connected()) queue.run('dials', () => adapter.configureDials(dials));
      },

      restoreDialDefaults() {
        const dials = defaultDialSettings();
        set({ dials });
        if (connected()) queue.run('dials', () => adapter.configureDials(dials));
      },

      // ───────────── safety / power / behaviour ─────────────

      setSafety(patch) {
        if (get().isLocked('safety')) {
          get().toast('Hearing & Safety is protected by the parental PIN.', 'warning');
          return false;
        }
        const safety = { ...get().safety, ...patch };
        safety.maxMusicVolume = clamp(Math.round(safety.maxMusicVolume), 10, 100);
        safety.maxEnvironmentVolume = clamp(Math.round(safety.maxEnvironmentVolume), 10, 100);
        const audio = clampToLimits(get().audio, safety);
        set({ safety, audio });
        if (connected()) queue.run('safety', () => adapter.configureSafetyLimits(safety));
        return true;
      },

      setPower(patch) {
        const power = { ...get().power, ...patch };
        set({ power });
        if (connected()) queue.run('power', () => adapter.configurePower(power));
      },

      setBehavior(patch) {
        const behavior = { ...get().behavior, ...patch };
        set({ behavior });
        if (connected()) queue.run('behavior', () => adapter.configureBehavior(behavior));
      },

      setAppSettings(patch) {
        set({ settings: { ...get().settings, ...patch } });
      },

      // ───────────── parental ─────────────

      setPin(pin) {
        if (!/^\d{4}$/.test(pin)) return;
        const s = get().settings;
        if (s.parental.pin && get().isLocked('safety')) return;
        set({
          settings: { ...s, parental: { ...s.parental, pin } },
          pinUnlockedUntil: now() + pinUnlockMs,
        });
        get().toast('Parental PIN set. Parental controls are on.', 'success');
      },

      clearPin(currentPin) {
        const s = get().settings;
        if (s.parental.pin !== currentPin) return false;
        set({ settings: { ...s, parental: { pin: null, protectSettings: false, lockPresets: false } }, pinUnlockedUntil: 0 });
        get().toast('Parental controls turned off.', 'info');
        return true;
      },

      setParentalOption(patch) {
        const s = get().settings;
        if (!s.parental.pin || get().isLocked('safety')) return false;
        set({ settings: { ...s, parental: { ...s.parental, ...patch } } });
        return true;
      },

      unlockWithPin(pin) {
        const p = get().settings.parental.pin;
        if (!p || p !== pin) return false;
        set({ pinUnlockedUntil: now() + pinUnlockMs });
        return true;
      },

      isLocked(area: ProtectedArea) {
        const { parental } = get().settings;
        if (!parental.pin) return false;
        if (get().pinUnlockedUntil > now()) return false;
        switch (area) {
          case 'safety':
          case 'reset':
            return true;
          case 'settings':
            return parental.protectSettings;
          case 'presets':
            return parental.lockPresets;
          default:
            return false;
        }
      },

      // ───────────── firmware ─────────────

      async checkFirmware() {
        await withBusy('firmware', () => adapter.checkFirmware());
      },

      async updateFirmware() {
        await withBusy('firmware', () => adapter.updateFirmware());
      },

      // ───────────── resets ─────────────

      async restoreDefaultSettings() {
        if (get().isLocked('reset')) return false;
        const d = defaultPersistedState();
        const keepParental = get().settings.parental;
        set({
          dials: d.dials,
          safety: d.safety,
          power: d.power,
          behavior: d.behavior,
          settings: { ...defaultAppSettings(), parental: keepParental },
        });
        if (connected()) {
          await withBusy('factoryReset', async () => {
            await adapter.configureDials(d.dials);
            await adapter.configureSafetyLimits(d.safety);
            await adapter.configurePower(d.power);
            await adapter.configureBehavior(d.behavior);
          });
        }
        get().toast('Default settings restored.', 'success');
        return true;
      },

      async factoryReset() {
        if (get().isLocked('reset')) return false;
        queue.clear();
        await queue.idle();
        const ok = await withBusy('factoryReset', async () => {
          if (adapter.getSnapshot().connection === 'connected') await adapter.factoryReset();
          await storage.removeItem(APP_STORAGE_KEY);
          set({ ...defaultPersistedState(), pinUnlockedUntil: 0 });
          if (connected()) await pushAllSettings();
          return true;
        });
        if (ok) get().toast('Factory reset complete.', 'success');
        return !!ok;
      },

      // ───────────── feedback ─────────────

      toast(message, tone = 'info') {
        const id = ++toastSeq;
        set((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, tone }] }));
      },

      dismissToast(id) {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      },
    };
  });

  // Debounced persistence of the app-owned state.
  let lastSaved = '';
  store.subscribe((s) => {
    if (!s.hydrated) return;
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      const data = serialize(pickPersisted(s as PersistedAppState));
      if (data === lastSaved) return;
      lastSaved = data;
      storage.setItem(APP_STORAGE_KEY, data).catch(() => {});
    }, opts.persistDebounceMs ?? 300);
  });

  return store;
}

export type AppStore = ReturnType<typeof createAppStore>;

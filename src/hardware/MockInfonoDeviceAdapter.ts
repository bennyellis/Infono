import { clamp, clone, defaultAudioSnapshot } from '../audio/defaults';
import type { AudioChannel, AudioSnapshot, BackgroundNoiseSettings, ChannelEffects } from '../types/audio';
import type {
  BatteryState,
  DialGesture,
  DialLockMode,
  DialSettings,
  DialSide,
  FirmwareStatus,
  HeadphoneBehavior,
  HeadphoneInfo,
  PowerSettings,
  SafetyLimits,
  SourceDevice,
} from '../types/device';
import { DIAL_ROTATION_CHANNEL } from '../types/device';
import { applyAudioDialAction, pressLocked, rotationLocked, SENSITIVITY_STEP } from './dialActions';
import {
  defaultBehavior,
  defaultDialSettings,
  defaultFirmwareStatus,
  defaultHeadphoneInfo,
  defaultPowerSettings,
  defaultSafetyLimits,
  defaultSources,
  SIMULATED_FIRMWARE_UPDATE,
} from './deviceDefaults';
import type { FirmwareScenario, HardwareSimulator, InfonoDeviceAdapter } from './InfonoDeviceAdapter';
import type { KeyValueStorage } from './storage';
import type { DeviceEvent, DeviceListener, DeviceSnapshot, DiscoveredDevice, DisconnectReason, ScanHandle } from './types';
import { DeviceCommandError } from './types';

const STORAGE_KEY = 'infono.mock-device.v1';

export interface MockAdapterOptions {
  storage: KeyValueStorage;
  thisDeviceName: string;
  thisDeviceKind?: SourceDevice['kind'];
  /** Average simulated command latency in ms. */
  latencyMs?: number;
  /** Run the battery / auto-off clock automatically (disable in tests). */
  autoTick?: boolean;
  /** Multiplier for scan / firmware timings (0 in tests). */
  timeScale?: number;
}

const SOURCE_POOL: Omit<DiscoveredDevice, 'rssi'>[] = [
  { id: 'disc-pixel', name: 'Pixel phone', kind: 'phone' },
  { id: 'disc-windows', name: 'Windows laptop', kind: 'laptop' },
  { id: 'disc-tv', name: 'Living room TV', kind: 'tv' },
  { id: 'disc-galaxy-tab', name: 'Galaxy Tab', kind: 'tablet' },
  { id: 'disc-imac', name: 'iMac', kind: 'desktop' },
];

const BATTERY_DRAIN_MS = 180_000; // 1 % every 3 min while connected
const BATTERY_DRAIN_OPTIMIZED_MS = 240_000;
const CHARGE_MS = 15_000; // +1 % every 15 s while charging
const TICK_MS = 1_000;

export class MockInfonoDeviceAdapter implements InfonoDeviceAdapter, HardwareSimulator {
  readonly kind = 'mock' as const;
  readonly simulator: HardwareSimulator = this;
  readonly dialInput = this;

  private state: DeviceSnapshot;
  private listeners = new Set<DeviceListener>();
  private latency: number;
  private failCount = 0;
  private scenario: FirmwareScenario = 'updateAvailable';
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private drainAccum = 0;
  private chargeAccum = 0;
  private idleMs = 0;
  private lowAlertSent = false;
  private preConversation: { volumes: AudioSnapshot['volumes']; anc: boolean } | null = null;
  private disposed = false;
  private readonly timeScale: number;

  constructor(private readonly opts: MockAdapterOptions) {
    this.latency = opts.latencyMs ?? 90;
    this.timeScale = opts.timeScale ?? 1;
    this.state = this.factoryState();
  }

  // ───────────────────────── lifecycle ─────────────────────────

  private factoryState(): DeviceSnapshot {
    return {
      paired: true,
      connection: 'connected',
      info: defaultHeadphoneInfo(),
      battery: { level: 96, charging: false },
      audio: defaultAudioSnapshot(),
      playback: 'playing',
      dials: defaultDialSettings(),
      safety: defaultSafetyLimits(),
      power: defaultPowerSettings(),
      behavior: defaultBehavior(),
      multipoint: true,
      sources: defaultSources(this.opts.thisDeviceName, this.opts.thisDeviceKind),
      activeSourceId: 'src-this',
      firmware: defaultFirmwareStatus(),
      conversationMode: false,
    };
  }

  async init(): Promise<DeviceSnapshot> {
    try {
      const raw = await this.opts.storage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<DeviceSnapshot>;
        const base = this.factoryState();
        this.state = {
          ...base,
          ...saved,
          // Transient state never survives a relaunch.
          firmware: defaultFirmwareStatus(saved.info?.firmwareVersion ?? base.info.firmwareVersion),
          // Paired headphones auto-reconnect when the app starts (simulates power-on reconnect).
          connection: saved.paired === false ? 'disconnected' : 'connected',
          battery: { ...base.battery, ...(saved.battery ?? {}), charging: false },
          // The pre-conversation levels are not persisted, so never resume in conversation mode.
          conversationMode: false,
        } as DeviceSnapshot;
        // Keep "this phone" name in sync with the platform.
        this.state.sources = this.state.sources.map((s) => (s.isThisDevice ? { ...s, name: s.name || this.opts.thisDeviceName } : s));
      }
    } catch {
      this.state = this.factoryState();
    }
    if (this.opts.autoTick !== false) {
      this.tickTimer = setInterval(() => this.advanceTime(TICK_MS), TICK_MS);
    }
    return this.getSnapshot();
  }

  dispose(): void {
    this.disposed = true;
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.listeners.clear();
  }

  getSnapshot(): DeviceSnapshot {
    return clone(this.state);
  }

  subscribe(listener: DeviceListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ───────────────────────── internals ─────────────────────────

  private emit(event: DeviceEvent) {
    this.listeners.forEach((l) => {
      try {
        l(event);
      } catch (e) {
        console.warn('[MockInfonoDeviceAdapter] listener error', e);
      }
    });
  }

  private changed(extra?: DeviceEvent) {
    if (extra) this.emit(extra);
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
    this.persistSoon();
  }

  private persistSoon() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      const { firmware: _f, ...rest } = this.state;
      void _f;
      this.opts.storage.setItem(STORAGE_KEY, JSON.stringify(rest)).catch(() => {});
    }, 250);
  }

  private wait(ms: number): Promise<void> {
    const scaled = ms * this.timeScale;
    return new Promise((r) => setTimeout(r, scaled));
  }

  private async command<T>(name: string, fn: () => T, requireConnected = true): Promise<T> {
    const jitter = this.latency * (0.6 + Math.random() * 0.8);
    await new Promise((r) => setTimeout(r, this.timeScale === 0 ? 0 : jitter));
    if (this.disposed) throw new DeviceCommandError(name, 'Adapter disposed', 'rejected');
    if (requireConnected && this.state.connection !== 'connected') {
      throw new DeviceCommandError(name, 'Headphones are not connected.', 'notConnected');
    }
    if (this.failCount > 0) {
      this.failCount -= 1;
      const message = 'Simulated transport error — command not acknowledged.';
      this.emit({ type: 'commandFailed', command: name, message });
      throw new DeviceCommandError(name, message, 'timeout');
    }
    const result = fn();
    this.idleMs = 0;
    return result;
  }

  private limitFor(channel: AudioChannel): number {
    return channel === 'music' ? this.state.safety.maxMusicVolume : this.state.safety.maxEnvironmentVolume;
  }

  private setConnection(state: DeviceSnapshot['connection'], reason?: DisconnectReason) {
    this.state.connection = state;
    this.changed({ type: 'connection', state, reason });
  }

  private connectedSources(): SourceDevice[] {
    return this.state.sources.filter((s) => s.connected);
  }

  private normalizeSources() {
    const max = this.state.multipoint ? 2 : 1;
    // Drop the lowest-priority connections beyond the multipoint limit, keeping the active source.
    let connected = this.connectedSources();
    while (connected.length > max) {
      const victim = [...connected].reverse().find((s) => s.id !== this.state.activeSourceId) ?? connected[connected.length - 1];
      victim.connected = false;
      connected = this.connectedSources();
    }
    if (!connected.some((s) => s.id === this.state.activeSourceId)) {
      this.state.activeSourceId = connected[0]?.id ?? null;
    }
  }

  private emitSources() {
    this.changed({
      type: 'sources',
      sources: clone(this.state.sources),
      activeSourceId: this.state.activeSourceId,
      multipoint: this.state.multipoint,
    });
  }

  private emitAudio(origin: 'app' | 'hardware') {
    this.changed({ type: 'audio', audio: clone(this.state.audio), origin });
  }

  // ───────────────────────── connection & pairing ─────────────────────────

  async connect(): Promise<void> {
    if (!this.state.paired) throw new DeviceCommandError('connect', 'No headphones are paired.', 'rejected');
    if (this.state.battery.level <= 0 && !this.state.battery.charging) {
      throw new DeviceCommandError('connect', 'Headphone battery is empty. Charge to reconnect.', 'rejected');
    }
    if (this.state.connection === 'connected') return;
    this.setConnection('connecting');
    await this.wait(900);
    await this.command('connect', () => undefined, false);
    this.lowAlertSent = false;
    this.setConnection('connected');
  }

  async disconnect(): Promise<void> {
    if (this.state.connection === 'disconnected') return;
    this.setConnection('disconnecting');
    await this.wait(500);
    this.setConnection('disconnected', 'user');
  }

  scanForHeadphones(onFound: (d: DiscoveredDevice) => void): ScanHandle {
    const timers = [
      setTimeout(() => onFound({ id: 'infono-sim-0001', name: 'Infono Headphones', kind: 'headphones', rssi: -46 }), 1400 * this.timeScale),
    ];
    return { stop: () => timers.forEach(clearTimeout) };
  }

  async pairHeadphones(deviceId: string): Promise<HeadphoneInfo> {
    this.setConnection('connecting');
    await this.wait(1600);
    return this.command(
      'pairHeadphones',
      () => {
        this.state.paired = true;
        this.state.info = { ...this.state.info, id: deviceId };
        this.state.connection = 'connected';
        this.changed({ type: 'connection', state: 'connected' });
        return clone(this.state.info);
      },
      false,
    );
  }

  async forgetHeadphones(): Promise<void> {
    await this.command('forgetHeadphones', () => undefined, false);
    this.state.paired = false;
    this.state.connection = 'disconnected';
    this.changed({ type: 'connection', state: 'disconnected', reason: 'forgotten' });
  }

  async renameHeadphones(name: string): Promise<void> {
    await this.command('renameHeadphones', () => {
      this.state.info.name = name.trim().slice(0, 32) || this.state.info.name;
    });
    this.changed();
  }

  async readBattery(): Promise<BatteryState> {
    return this.command('readBattery', () => clone(this.state.battery));
  }

  async readDeviceInfo(): Promise<HeadphoneInfo> {
    return this.command('readDeviceInfo', () => clone(this.state.info), false);
  }

  // ───────────────────────── audio ─────────────────────────

  async setVolume(channel: AudioChannel, value: number): Promise<void> {
    await this.command('setVolume', () => {
      this.state.audio.volumes[channel] = clamp(Math.round(value), 0, this.limitFor(channel));
    });
    this.emitAudio('app');
  }

  async setMute(channel: AudioChannel, muted: boolean): Promise<void> {
    await this.command('setMute', () => {
      this.state.audio.muted[channel] = muted;
    });
    this.emitAudio('app');
  }

  async setAnc(enabled: boolean): Promise<void> {
    await this.command('setAnc', () => {
      this.state.audio.anc = enabled;
    });
    this.emitAudio('app');
  }

  async setChannelEffect<K extends keyof ChannelEffects>(channel: AudioChannel, key: K, value: ChannelEffects[K]): Promise<void> {
    await this.command(`setEffect:${String(key)}`, () => {
      this.state.audio.effects[channel][key] = clone(value);
    });
    this.emitAudio('app');
  }

  async setBackgroundNoise(settings: BackgroundNoiseSettings): Promise<void> {
    await this.command('setBackgroundNoise', () => {
      this.state.audio.backgroundNoise = clone(settings);
    });
    this.emitAudio('app');
  }

  async applyAudioSnapshot(snapshot: AudioSnapshot): Promise<void> {
    await this.command('applyAudioSnapshot', () => {
      const next = clone(snapshot);
      next.volumes.music = clamp(next.volumes.music, 0, this.limitFor('music'));
      next.volumes.environment = clamp(next.volumes.environment, 0, this.limitFor('environment'));
      this.state.audio = next;
      this.preConversation = null;
      this.state.conversationMode = false;
    });
    this.emitAudio('app');
  }

  async sendPlaybackCommand(command: 'playPause' | 'next' | 'previous'): Promise<void> {
    await this.command('playback', () => this.applyPlayback(command));
  }

  private applyPlayback(command: 'playPause' | 'next' | 'previous') {
    if (command === 'playPause') this.state.playback = this.state.playback === 'playing' ? 'paused' : 'playing';
    else this.state.playback = 'playing';
    this.changed({ type: 'playback', playback: this.state.playback, command });
  }

  async setConversationMode(enabled: boolean): Promise<void> {
    await this.command('conversationMode', () => this.applyConversation(enabled));
    this.emitAudio('app');
  }

  private applyConversation(enabled: boolean) {
    if (enabled === this.state.conversationMode) return;
    if (enabled) {
      this.preConversation = { volumes: { ...this.state.audio.volumes }, anc: this.state.audio.anc };
      this.state.audio.volumes = {
        environment: clamp(80, 0, this.limitFor('environment')),
        music: Math.min(this.state.audio.volumes.music, 20),
      };
      this.state.audio.muted.environment = false;
      this.state.audio.anc = false;
    } else if (this.preConversation) {
      this.state.audio.volumes = this.preConversation.volumes;
      this.state.audio.anc = this.preConversation.anc;
      this.preConversation = null;
    }
    this.state.conversationMode = enabled;
  }

  // ───────────────────────── dials ─────────────────────────

  async configureDials(settings: DialSettings): Promise<void> {
    await this.command('configureDials', () => {
      this.state.dials = clone(settings);
    });
    this.changed();
  }

  async setDialLock(side: DialSide, lock: DialLockMode): Promise<void> {
    await this.command('setDialLock', () => {
      this.state.dials[side].lock = lock;
    });
    this.changed();
  }

  // ───────────────────────── sources / multipoint ─────────────────────────

  async setMultipoint(enabled: boolean): Promise<void> {
    await this.command('setMultipoint', () => {
      this.state.multipoint = enabled;
      this.normalizeSources();
    });
    this.emitSources();
  }

  scanForSources(onFound: (d: DiscoveredDevice) => void): ScanHandle {
    const pairedNames = new Set(this.state.sources.map((s) => s.name));
    const pool = SOURCE_POOL.filter((d) => !pairedNames.has(d.name));
    const timers = pool
      .slice(0, 4)
      .map((d, i) =>
        setTimeout(
          () => onFound({ ...d, id: `${d.id}-${Date.now().toString(36)}`, rssi: -50 - i * 9 - Math.round(Math.random() * 6) }),
          (900 + i * 850) * this.timeScale,
        ),
      );
    return { stop: () => timers.forEach(clearTimeout) };
  }

  async pairSource(device: DiscoveredDevice): Promise<SourceDevice> {
    await this.wait(1800);
    const source = await this.command('pairSource', () => {
      const s: SourceDevice = {
        id: `src-${device.id}`,
        name: device.name,
        kind: device.kind === 'headphones' ? 'other' : device.kind,
        connected: true,
        isThisDevice: false,
      };
      this.state.sources.push(s);
      if (!this.state.activeSourceId) this.state.activeSourceId = s.id;
      this.normalizeSources();
      return clone(s);
    });
    this.emitSources();
    return source;
  }

  private findSource(id: string, command: string): SourceDevice {
    const s = this.state.sources.find((x) => x.id === id);
    if (!s) throw new DeviceCommandError(command, 'Unknown device.', 'rejected');
    return s;
  }

  async connectSource(id: string): Promise<void> {
    await this.wait(700);
    await this.command('connectSource', () => {
      const s = this.findSource(id, 'connectSource');
      s.connected = true;
      if (!this.state.multipoint || !this.state.activeSourceId) this.state.activeSourceId = s.id;
      this.normalizeSources();
    });
    this.emitSources();
  }

  async disconnectSource(id: string): Promise<void> {
    await this.command('disconnectSource', () => {
      const s = this.findSource(id, 'disconnectSource');
      s.connected = false;
      this.normalizeSources();
    });
    this.emitSources();
  }

  async renameSource(id: string, name: string): Promise<void> {
    await this.command('renameSource', () => {
      const s = this.findSource(id, 'renameSource');
      s.name = name.trim().slice(0, 32) || s.name;
    });
    this.emitSources();
  }

  async removeSource(id: string): Promise<void> {
    await this.command('removeSource', () => {
      const s = this.findSource(id, 'removeSource');
      if (s.isThisDevice) {
        throw new DeviceCommandError('removeSource', 'This phone controls the headphones. Forget the headphones instead.', 'rejected');
      }
      this.state.sources = this.state.sources.filter((x) => x.id !== id);
      this.normalizeSources();
    });
    this.emitSources();
  }

  async setSourcePriority(orderedIds: string[]): Promise<void> {
    await this.command('setSourcePriority', () => {
      const byId = new Map(this.state.sources.map((s) => [s.id, s]));
      const ordered = orderedIds.map((id) => byId.get(id)).filter((s): s is SourceDevice => !!s);
      const rest = this.state.sources.filter((s) => !orderedIds.includes(s.id));
      this.state.sources = [...ordered, ...rest];
    });
    this.emitSources();
  }

  async setActiveSource(id: string): Promise<void> {
    await this.command('setActiveSource', () => {
      const s = this.findSource(id, 'setActiveSource');
      if (!s.connected) throw new DeviceCommandError('setActiveSource', `${s.name} is not connected.`, 'rejected');
      this.state.activeSourceId = id;
    });
    this.emitSources();
  }

  // ───────────────────────── safety / power / behaviour ─────────────────────────

  async configureSafetyLimits(limits: SafetyLimits): Promise<void> {
    let clamped = false;
    await this.command('configureSafetyLimits', () => {
      this.state.safety = clone(limits);
      const v = this.state.audio.volumes;
      const music = Math.min(v.music, limits.maxMusicVolume);
      const env = Math.min(v.environment, limits.maxEnvironmentVolume);
      clamped = music !== v.music || env !== v.environment;
      this.state.audio.volumes = { music, environment: env };
    });
    if (clamped) this.emitAudio('hardware');
    else this.changed();
  }

  async configurePower(settings: PowerSettings): Promise<void> {
    await this.command('configurePower', () => {
      this.state.power = clone(settings);
      if (this.state.battery.level > settings.chargeLimit && this.state.battery.charging) {
        this.state.battery.charging = false;
      }
    });
    this.changed();
  }

  async configureBehavior(settings: HeadphoneBehavior): Promise<void> {
    await this.command('configureBehavior', () => {
      this.state.behavior = clone(settings);
    });
    this.changed();
  }

  // ───────────────────────── firmware ─────────────────────────

  private setFirmware(patch: Partial<FirmwareStatus>) {
    this.state.firmware = { ...this.state.firmware, ...patch };
    this.changed({ type: 'firmware', status: clone(this.state.firmware) });
  }

  async checkFirmware(): Promise<FirmwareStatus> {
    this.setFirmware({ phase: 'checking', error: null, progress: 0 });
    await this.wait(1500);
    try {
      await this.command('checkFirmware', () => undefined);
    } catch (e) {
      this.setFirmware({ phase: 'failed', error: (e as Error).message });
      throw e;
    }
    const current = this.state.firmware.currentVersion;
    if (this.scenario === 'upToDate' || current === SIMULATED_FIRMWARE_UPDATE) {
      this.setFirmware({ phase: 'upToDate', available: null });
    } else {
      this.setFirmware({
        phase: 'available',
        available: {
          version: SIMULATED_FIRMWARE_UPDATE,
          sizeMb: 18.4,
          notes: [
            'Simulated release used to demonstrate the update flow.',
            'Example: improved dial response.',
            'Example: connection stability improvements.',
          ],
        },
      });
    }
    return clone(this.state.firmware);
  }

  async updateFirmware(): Promise<void> {
    const target = this.state.firmware.available;
    if (!target) throw new DeviceCommandError('updateFirmware', 'No update available.', 'rejected');
    if (this.state.connection !== 'connected')
      throw new DeviceCommandError('updateFirmware', 'Headphones are not connected.', 'notConnected');
    if (this.state.battery.level < 30 && !this.state.battery.charging) {
      this.setFirmware({ phase: 'failed', error: 'Battery must be at least 30 % to update.' });
      throw new DeviceCommandError('updateFirmware', 'Battery must be at least 30 % to update.', 'rejected');
    }
    for (let p = 0; p <= 100; p += 4) {
      if (this.state.connection !== 'connected') {
        this.setFirmware({ phase: 'failed', error: 'Connection lost during download. Nothing was installed.' });
        throw new DeviceCommandError('updateFirmware', 'Connection lost.', 'timeout');
      }
      if (this.scenario === 'failDownload' && p >= 40) {
        this.setFirmware({ phase: 'failed', error: 'Simulated download failure. Your headphones were not changed.' });
        throw new DeviceCommandError('updateFirmware', 'Simulated download failure.', 'timeout');
      }
      this.setFirmware({ phase: 'downloading', progress: p });
      await this.wait(140);
    }
    for (let p = 0; p <= 100; p += 5) {
      this.setFirmware({ phase: 'installing', progress: p });
      await this.wait(160);
    }
    // Headphones reboot to finish installing.
    this.state.info.firmwareVersion = target.version;
    this.setConnection('disconnected', 'firmware');
    await this.wait(1500);
    this.setFirmware({ phase: 'complete', currentVersion: target.version, available: null, progress: 100 });
    this.setConnection('connected');
  }

  async factoryReset(): Promise<void> {
    await this.command('factoryReset', () => {
      const fresh = this.factoryState();
      this.state = {
        ...fresh,
        paired: this.state.paired,
        connection: this.state.connection,
        battery: this.state.battery,
        info: { ...fresh.info, firmwareVersion: this.state.info.firmwareVersion },
        firmware: defaultFirmwareStatus(this.state.info.firmwareVersion),
      };
      this.preConversation = null;
    });
    this.emitSources();
    this.emitAudio('hardware');
  }

  // ───────────────────────── HardwareSimulator ─────────────────────────

  setBatteryLevel(level: number): void {
    const prev = this.state.battery.level;
    this.state.battery.level = clamp(Math.round(level), 0, 100);
    this.afterBatteryChange(prev);
  }

  setCharging(charging: boolean): void {
    this.state.battery.charging = charging && this.state.battery.level < this.state.power.chargeLimit;
    this.changed({ type: 'battery', battery: clone(this.state.battery) });
  }

  private afterBatteryChange(prev: number) {
    const { level } = this.state.battery;
    this.changed({ type: 'battery', battery: clone(this.state.battery) });
    const t = this.state.power.lowBatteryThreshold;
    if (level > t) this.lowAlertSent = false;
    if (this.state.power.lowBatteryAlerts && level <= t && (prev > t || !this.lowAlertSent) && level > 0) {
      this.lowAlertSent = true;
      this.emit({ type: 'lowBattery', level });
    }
    if (level <= 0 && this.state.connection === 'connected' && !this.state.battery.charging) {
      this.setConnection('disconnected', 'battery');
    }
  }

  simulateConnectionLoss(): void {
    if (this.state.connection === 'disconnected') return;
    this.setConnection('disconnected', 'lost');
  }

  simulateReconnect(): void {
    if (!this.state.paired) return;
    this.connect().catch((e: Error) => this.emit({ type: 'commandFailed', command: 'connect', message: e.message }));
  }

  rotateDial(side: DialSide, detents: number): void {
    if (this.state.connection !== 'connected' || detents === 0) return;
    const { lock } = this.state.dials[side];
    if (rotationLocked(lock)) {
      this.emit({ type: 'dialBlocked', side, input: 'rotation', lock });
      return;
    }
    const channel = DIAL_ROTATION_CHANNEL[side];
    const step = SENSITIVITY_STEP[this.state.dials.sensitivity];
    const limit = this.limitFor(channel);
    const raw = this.state.audio.volumes[channel] + step * detents;
    const volume = clamp(raw, 0, limit);
    this.state.audio.volumes[channel] = volume;
    if (detents > 0 && this.state.audio.muted[channel]) this.state.audio.muted[channel] = false;
    this.idleMs = 0;
    this.emit({ type: 'dialRotate', side, channel, volume, limited: raw > limit });
    this.emitAudio('hardware');
  }

  pressDial(side: DialSide, gesture: DialGesture): void {
    if (this.state.connection !== 'connected') return;
    const { lock } = this.state.dials[side];
    if (pressLocked(lock)) {
      this.emit({ type: 'dialBlocked', side, input: 'press', lock });
      return;
    }
    const action = this.state.dials[side][gesture];
    this.idleMs = 0;
    this.emit({ type: 'dialPress', side, gesture, action });
    if (action === 'none' || action === 'switchPreset') return; // preset switching is resolved by the app
    if (action === 'playPause') return this.applyPlayback('playPause');
    if (action === 'nextTrack') return this.applyPlayback('next');
    if (action === 'previousTrack') return this.applyPlayback('previous');
    if (action === 'conversationMode') {
      this.applyConversation(!this.state.conversationMode);
      return this.emitAudio('hardware');
    }
    const next = applyAudioDialAction(this.state.audio, action, side);
    if (next) {
      this.state.audio = next;
      this.emitAudio('hardware');
    }
  }

  simulateSourceConnect(id: string): void {
    const s = this.state.sources.find((x) => x.id === id);
    if (!s || this.state.connection !== 'connected') return;
    s.connected = true;
    this.normalizeSources();
    this.emitSources();
  }

  setFirmwareScenario(scenario: FirmwareScenario): void {
    this.scenario = scenario;
  }

  getFirmwareScenario(): FirmwareScenario {
    return this.scenario;
  }

  failNextCommands(n: number): void {
    this.failCount = Math.max(0, Math.round(n));
  }

  setLatency(ms: number): void {
    this.latency = clamp(ms, 0, 3000);
  }

  getLatency(): number {
    return this.latency;
  }

  advanceTime(ms: number): void {
    const s = this.state;
    if (s.battery.charging) {
      this.chargeAccum += ms;
      while (this.chargeAccum >= CHARGE_MS) {
        this.chargeAccum -= CHARGE_MS;
        if (s.battery.level >= s.power.chargeLimit) {
          s.battery.charging = false;
          this.changed({ type: 'battery', battery: clone(s.battery) });
          break;
        }
        const prev = s.battery.level;
        s.battery.level += 1;
        this.afterBatteryChange(prev);
      }
      return;
    }
    if (s.connection !== 'connected') return;
    const drainEvery = s.power.batteryOptimization ? BATTERY_DRAIN_OPTIMIZED_MS : BATTERY_DRAIN_MS;
    this.drainAccum += ms;
    while (this.drainAccum >= drainEvery && s.battery.level > 0) {
      this.drainAccum -= drainEvery;
      const prev = s.battery.level;
      s.battery.level -= 1;
      this.afterBatteryChange(prev);
    }
    if (s.playback === 'paused' && s.power.autoOffMinutes > 0) {
      this.idleMs += ms;
      if (this.idleMs >= s.power.autoOffMinutes * 60_000 && s.connection === 'connected') {
        this.idleMs = 0;
        this.setConnection('disconnected', 'autoOff');
      }
    } else {
      this.idleMs = 0;
    }
  }
}

import { clone, defaultAudioSnapshot } from '../audio/defaults';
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
import { Cmd, InfonoClient, ProtocolError, ResetScope, Status, STATUS_NAMES, describeFrame, parseFrame } from '../../protocol/ts/infono-protocol';
import type { DeviceHello, DialEvent, Transport } from '../../protocol/ts/infono-protocol';
import { DIAL_ACTIONS, DIAL_LOCKS, P } from '../../protocol/ts/params.generated';
import { defaultBehavior, defaultDialSettings, defaultPowerSettings, defaultSafetyLimits } from './deviceDefaults';
import {
  audioToParams,
  backgroundToParams,
  chId,
  dialsToParams,
  effectToParams,
  paramsToAudio,
  paramsToDials,
  paramsToSafety,
  safetyToParams,
  type ParamWrite,
} from './firmwareMapping';
import type { DialInput, InfonoDeviceAdapter } from './InfonoDeviceAdapter';
import { protocolLog } from './protocolLog';
import type { KeyValueStorage } from './storage';
import type { DeviceEvent, DeviceListener, DeviceSnapshot, DiscoveredDevice, DisconnectReason, ScanHandle } from './types';
import { DeviceCommandError } from './types';

/** An open connection to a running firmware instance. */
export interface FirmwareLink {
  transport: Transport;
  /** Pairing secret for authenticated (remote) sessions. */
  secret?: Uint8Array;
  /** Registers a callback for when the link drops. */
  onClose(cb: () => void): void;
}

export interface FirmwareAdapterOptions {
  kind: 'virtual' | 'remote';
  /** Opens a new link (called on every connect / reconnect). Rejects when the firmware is unreachable. */
  openLink(): Promise<FirmwareLink>;
  displayName: string;
  thisDeviceName: string;
  thisDeviceKind?: SourceDevice['kind'];
  /** Plays / pauses / skips on whatever is producing the device audio (the simulator's player). */
  mediaControl?: (cmd: 'playPause' | 'next' | 'previous') => void;
  storage?: KeyValueStorage;
  /** Reconnect back-off after an unexpected link loss. Empty disables auto-reconnect. */
  reconnectDelaysMs?: number[];
  commandTimeoutMs?: number;
}

const FIRMWARE_ONLY_FEATURES =
  'This is handled by physical headphones only; the firmware simulator has no audio sources, battery or over-the-air updates.';

/**
 * InfonoDeviceAdapter backed by the real Infono firmware core, reached through the
 * Infono control protocol over any Transport (WebView bridge, WebSocket relay, later BLE).
 *
 * - Every audio / dial / safety command becomes a SET_PARAMS write that the firmware validates.
 * - Any PARAMS_CHANGED notification the adapter receives was caused by something other than
 *   this app session (the firmware never echoes a change back to its sender): physical/virtual
 *   dial input, firmware safety rules or another connected interface. Those are reported with
 *   origin 'hardware' so the store adopts them.
 * - Features the firmware does not model (battery, multipoint sources, OTA) are reported as
 *   unavailable — never with invented values.
 */
export class FirmwareInfonoDeviceAdapter implements InfonoDeviceAdapter {
  readonly kind: 'virtual' | 'remote';
  readonly dialInput: DialInput;

  private state: DeviceSnapshot;
  private listeners = new Set<DeviceListener>();
  private client: InfonoClient | null = null;
  private link: FirmwareLink | null = null;
  private hello: DeviceHello | null = null;
  private userDisconnected = false;
  private disposed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private connecting: Promise<void> | null = null;
  private readonly storageKey: string;

  constructor(private readonly opts: FirmwareAdapterOptions) {
    this.kind = opts.kind;
    this.storageKey = `infono.firmware-device.${opts.kind}.v1`;
    this.state = this.initialState();
    this.dialInput = {
      rotateDial: (side, detents) => {
        if (!this.client || this.state.connection !== 'connected' || !detents) return;
        this.client.dialRotate(side === 'left' ? 0 : 1, detents).catch((e) => this.reportFailure('rotateDial', e));
      },
      pressDial: (side, gesture) => {
        if (!this.client || this.state.connection !== 'connected') return;
        const s = side === 'left' ? 0 : 1;
        const c = this.client;
        // The firmware itself tells single from double presses (DIAL_DOUBLE_WINDOW), exactly as
        // it will for the physical encoder switch: a double press is two presses in quick succession.
        const presses = gesture === 'double' ? c.dialPress(s).then(() => c.dialPress(s)) : c.dialPress(s);
        presses.catch((e) => this.reportFailure('pressDial', e));
      },
    };
  }

  /** The protocol client (Engineering Mode: telemetry, raw commands). Null while disconnected. */
  get protocolClient(): InfonoClient | null {
    return this.client;
  }
  get deviceHello(): DeviceHello | null {
    return this.hello;
  }

  private initialState(): DeviceSnapshot {
    const virtual = this.opts.kind === 'virtual';
    return {
      paired: true,
      connection: 'disconnected',
      info: {
        id: virtual ? 'infono-virtual' : 'infono-remote',
        name: this.opts.displayName,
        model: 'Infono firmware simulator',
        serialNumber: '—',
        firmwareVersion: '—',
        hardwareRevision: virtual ? 'Virtual device (firmware running on this phone)' : 'Remote desktop simulator',
      },
      battery: { level: 0, charging: false, known: false },
      audio: defaultAudioSnapshot(),
      playback: 'paused',
      dials: defaultDialSettings(),
      safety: defaultSafetyLimits(),
      power: defaultPowerSettings(),
      behavior: defaultBehavior(),
      multipoint: false,
      sources: [this.thisSource(false)],
      activeSourceId: null,
      firmware: { phase: 'idle', currentVersion: '—', available: null, progress: 0, error: null },
      conversationMode: false,
    };
  }

  private thisSource(connected: boolean): SourceDevice {
    return { id: 'src-this', name: this.opts.thisDeviceName, kind: this.opts.thisDeviceKind ?? 'phone', connected, isThisDevice: true };
  }

  // ───────────────────────── lifecycle ─────────────────────────

  async init(): Promise<DeviceSnapshot> {
    try {
      const raw = await this.opts.storage?.getItem(this.storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as { name?: string; paired?: boolean; power?: PowerSettings; behavior?: HeadphoneBehavior };
        if (saved.name) this.state.info.name = saved.name;
        if (saved.paired === false) this.state.paired = false;
        if (saved.power) this.state.power = { ...this.state.power, ...saved.power };
        if (saved.behavior) this.state.behavior = { ...this.state.behavior, ...saved.behavior };
      }
    } catch {
      /* keep defaults */
    }
    if (this.state.paired) {
      this.state.connection = 'connecting';
      // Connect in the background: the store adopts the 'connected' transition and pushes its settings.
      setTimeout(() => this.connect().catch(() => {}), 0);
    }
    return this.getSnapshot();
  }

  dispose(): void {
    this.disposed = true;
    this.clearReconnect();
    this.dropLink();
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
        console.warn('[FirmwareInfonoDeviceAdapter] listener error', e);
      }
    });
  }

  private changed(extra?: DeviceEvent) {
    if (extra) this.emit(extra);
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
  }

  private persist() {
    const { info, paired, power, behavior } = this.state;
    this.opts.storage?.setItem(this.storageKey, JSON.stringify({ name: info.name, paired, power, behavior })).catch(() => {});
  }

  private setConnection(state: DeviceSnapshot['connection'], reason?: DisconnectReason) {
    if (this.state.connection === state) return;
    this.state.connection = state;
    this.state.sources = [this.thisSource(state === 'connected')];
    this.state.activeSourceId = state === 'connected' ? 'src-this' : null;
    this.changed({ type: 'connection', state, reason });
  }

  private toCommandError(name: string, e: unknown): DeviceCommandError {
    if (e instanceof DeviceCommandError) return e;
    if (e instanceof ProtocolError) {
      if (e.status === Status.UNSUPPORTED) return new DeviceCommandError(name, `The firmware does not support ${name}.`, 'unsupported');
      return new DeviceCommandError(name, `The firmware rejected ${name} (${STATUS_NAMES[e.status] ?? e.status}).`, 'rejected');
    }
    const msg = e instanceof Error ? e.message : String(e);
    return new DeviceCommandError(name, msg, /timed out/.test(msg) ? 'timeout' : 'rejected');
  }

  private reportFailure(name: string, e: unknown) {
    const err = this.toCommandError(name, e);
    this.emit({ type: 'commandFailed', command: name, message: err.message });
  }

  private requireClient(name: string): InfonoClient {
    if (this.disposed) throw new DeviceCommandError(name, 'Adapter disposed', 'rejected');
    if (!this.client || this.state.connection !== 'connected') {
      throw new DeviceCommandError(name, 'The Infono device is not connected.', 'notConnected');
    }
    return this.client;
  }

  /** Writes parameters; returns true when the firmware clamped anything. */
  private async write(name: string, writes: ParamWrite[]): Promise<boolean> {
    const c = this.requireClient(name);
    try {
      const { clamped } = await c.setParams(writes);
      return clamped;
    } catch (e) {
      throw this.toCommandError(name, e);
    }
  }

  private read = (id: number): number => this.client?.get(id) ?? 0;

  /** Rebuilds the snapshot from the firmware's parameter mirror. */
  private syncFromFirmware() {
    this.state.audio = paramsToAudio(this.read, this.state.audio);
    this.state.dials = paramsToDials(this.read);
    this.state.safety = paramsToSafety(this.read);
    this.state.conversationMode = this.read(P.CONVERSATION_MODE) >= 0.5;
  }

  private afterWrite(clamped: boolean) {
    this.syncFromFirmware();
    this.changed({ type: 'audio', audio: clone(this.state.audio), origin: clamped ? 'hardware' : 'app' });
  }

  // ───────────────────────── connection ─────────────────────────

  private dropLink() {
    const c = this.client;
    this.client = null;
    this.link = null;
    c?.close();
  }

  private clearReconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private scheduleReconnect() {
    const delays = this.opts.reconnectDelaysMs ?? [1000, 2000, 5000, 10000];
    if (!delays.length || this.disposed || this.userDisconnected || !this.state.paired) return;
    const delay = delays[Math.min(this.reconnectAttempt, delays.length - 1)];
    this.reconnectAttempt += 1;
    this.clearReconnect();
    this.reconnectTimer = setTimeout(() => {
      this.connect().catch(() => this.scheduleReconnect());
    }, delay);
  }

  connect(): Promise<void> {
    if (this.state.connection === 'connected' && this.client) return Promise.resolve();
    if (!this.state.paired) return Promise.reject(new DeviceCommandError('connect', 'No Infono device is paired.', 'rejected'));
    if (this.connecting) return this.connecting;
    this.userDisconnected = false;
    this.clearReconnect();
    this.connecting = (async () => {
      this.setConnection('connecting');
      let link: FirmwareLink | null = null;
      try {
        link = await this.opts.openLink();
        if (this.disposed) throw new Error('disposed');
        const client = new InfonoClient(link.transport);
        if (this.opts.commandTimeoutMs) client.timeoutMs = this.opts.commandTimeoutMs;
        client.onTrace = (dir, frame) => {
          const f = parseFrame(frame);
          if ('error' in f || (f.cmd !== Cmd.NTF_TELEMETRY && f.cmd !== Cmd.GET_TELEMETRY)) protocolLog.push(dir, describeFrame(frame));
        };
        this.hello = await client.connect(link.secret);
        this.client = client;
        this.link = link;
        client.on('params', () => this.onFirmwareParams());
        client.on('dial', (e) => this.onDialEvent(e));
        link.onClose(() => {
          if (this.link !== link) return;
          this.dropLink();
          if (this.disposed) return;
          this.setConnection('disconnected', this.userDisconnected ? 'user' : 'lost');
          this.scheduleReconnect();
        });
        const v = this.hello.firmwareVersion;
        this.state.info = { ...this.state.info, model: this.hello.model, serialNumber: this.hello.serial, firmwareVersion: v };
        this.state.firmware = { phase: 'idle', currentVersion: v, available: null, progress: 0, error: null };
        this.syncFromFirmware();
        this.reconnectAttempt = 0;
        this.setConnection('connected');
      } catch (e) {
        if (link && this.link !== link) link.transport.close?.();
        this.dropLink();
        this.setConnection('disconnected', 'lost');
        throw this.toCommandError('connect', e);
      } finally {
        this.connecting = null;
      }
    })();
    return this.connecting;
  }

  async disconnect(): Promise<void> {
    this.userDisconnected = true;
    this.clearReconnect();
    if (this.state.connection === 'disconnected') return;
    this.setConnection('disconnecting');
    this.dropLink();
    this.setConnection('disconnected', 'user');
  }

  private onFirmwareParams() {
    this.syncFromFirmware();
    this.changed({ type: 'audio', audio: clone(this.state.audio), origin: 'hardware' });
  }

  private onDialEvent(e: DialEvent) {
    const side: DialSide = e.side === 0 ? 'left' : 'right';
    const lock: DialLockMode = this.state.dials[side].lock;
    if (e.result === 'blocked') {
      this.emit({ type: 'dialBlocked', side, input: e.kind === 'rotate' ? 'rotation' : 'press', lock });
      return;
    }
    if (e.kind === 'rotate') {
      const channel: AudioChannel = DIAL_ROTATION_CHANNEL[side];
      this.emit({ type: 'dialRotate', side, channel, volume: this.state.audio.volumes[channel], limited: e.result === 'limited' });
      return;
    }
    const action = DIAL_ACTIONS[e.action] ?? 'none';
    const gesture: DialGesture = e.gesture === 'double' ? 'double' : 'single';
    this.emit({ type: 'dialPress', side, gesture, action });
    // Playback actions reach the simulator's player through the firmware's media HAL; mirror the state.
    if (action === 'playPause') {
      this.state.playback = this.state.playback === 'playing' ? 'paused' : 'playing';
      this.changed({ type: 'playback', playback: this.state.playback, command: 'playPause' });
    }
  }

  // ───────────────────────── pairing ─────────────────────────

  scanForHeadphones(onFound: (d: DiscoveredDevice) => void): ScanHandle {
    // The firmware instance this adapter is configured for is the only device it can reach.
    const t = setTimeout(() => onFound({ id: this.state.info.id, name: this.opts.displayName, kind: 'headphones', rssi: -40 }), 400);
    return { stop: () => clearTimeout(t) };
  }

  async pairHeadphones(deviceId: string): Promise<HeadphoneInfo> {
    void deviceId;
    this.state.paired = true;
    this.persist();
    await this.connect();
    return clone(this.state.info);
  }

  async forgetHeadphones(): Promise<void> {
    await this.disconnect();
    this.state.paired = false;
    this.persist();
    this.changed({ type: 'connection', state: 'disconnected', reason: 'forgotten' });
  }

  async renameHeadphones(name: string): Promise<void> {
    this.requireClient('renameHeadphones');
    this.state.info.name = name.trim().slice(0, 32) || this.state.info.name;
    this.persist();
    this.changed();
  }

  async readBattery(): Promise<BatteryState> {
    const c = this.requireClient('readBattery');
    const b = await c.battery().catch((e) => {
      throw this.toCommandError('readBattery', e);
    });
    this.state.battery = b ? { level: b.level, charging: b.charging, known: true } : { level: 0, charging: false, known: false };
    return clone(this.state.battery);
  }

  async readDeviceInfo(): Promise<HeadphoneInfo> {
    return clone(this.state.info);
  }

  // ───────────────────────── audio ─────────────────────────

  async setVolume(channel: AudioChannel, value: number): Promise<void> {
    this.afterWrite(await this.write('setVolume', [[chId(channel, 'VOLUME'), value]]));
  }

  async setMute(channel: AudioChannel, muted: boolean): Promise<void> {
    this.afterWrite(await this.write('setMute', [[chId(channel, 'MUTE'), muted ? 1 : 0]]));
  }

  async setAnc(enabled: boolean): Promise<void> {
    this.afterWrite(await this.write('setAnc', [[P.ANC_ENABLE, enabled ? 1 : 0]]));
  }

  async setChannelEffect<K extends keyof ChannelEffects>(channel: AudioChannel, key: K, value: ChannelEffects[K]): Promise<void> {
    this.afterWrite(await this.write('setChannelEffect', effectToParams(channel, key, value)));
    // Keep the app's curve id for this edit (the firmware only stores gains).
    if (key === 'eq') this.state.audio.effects[channel].eq.curveId = (value as ChannelEffects['eq']).curveId;
  }

  async setBackgroundNoise(settings: BackgroundNoiseSettings): Promise<void> {
    this.afterWrite(await this.write('setBackgroundNoise', backgroundToParams(settings)));
  }

  async applyAudioSnapshot(snapshot: AudioSnapshot): Promise<void> {
    const clamped = await this.write('applyAudioSnapshot', audioToParams(snapshot));
    this.state.audio = clone(snapshot);
    this.afterWrite(clamped);
  }

  async sendPlaybackCommand(command: 'playPause' | 'next' | 'previous'): Promise<void> {
    this.requireClient('sendPlaybackCommand');
    if (!this.opts.mediaControl) {
      throw new DeviceCommandError('sendPlaybackCommand', 'Playback control is not available for this device.', 'unsupported');
    }
    this.opts.mediaControl(command);
    if (command === 'playPause') this.state.playback = this.state.playback === 'playing' ? 'paused' : 'playing';
    this.changed({ type: 'playback', playback: this.state.playback, command });
  }

  async setConversationMode(enabled: boolean): Promise<void> {
    await this.write('setConversationMode', [[P.CONVERSATION_MODE, enabled ? 1 : 0]]);
    this.afterWrite(false);
  }

  // ───────────────────────── controls ─────────────────────────

  async configureDials(settings: DialSettings): Promise<void> {
    await this.write('configureDials', dialsToParams(settings));
    this.syncFromFirmware();
    this.changed();
  }

  async setDialLock(side: DialSide, lock: DialLockMode): Promise<void> {
    await this.write('setDialLock', [[side === 'left' ? P.DIAL_L_LOCK : P.DIAL_R_LOCK, DIAL_LOCKS.indexOf(lock)]]);
    this.syncFromFirmware();
    this.changed();
  }

  async configureSafetyLimits(limits: SafetyLimits): Promise<void> {
    const c = this.requireClient('configureSafetyLimits');
    await this.write('configureSafetyLimits', safetyToParams(limits));
    // Lowering a maximum can pull the current volume down inside the firmware; read it back.
    await c.refreshAll().catch(() => undefined);
    const prev = this.state.audio.volumes;
    this.syncFromFirmware();
    const moved = prev.environment !== this.state.audio.volumes.environment || prev.music !== this.state.audio.volumes.music;
    this.changed(moved ? { type: 'audio', audio: clone(this.state.audio), origin: 'hardware' } : undefined);
  }

  // Power and behaviour settings have no firmware representation yet (they need real power
  // management, LEDs and voice prompts). They are kept by the app so the UI stays consistent.
  async configurePower(settings: PowerSettings): Promise<void> {
    this.requireClient('configurePower');
    this.state.power = clone(settings);
    this.persist();
    this.changed();
  }

  async configureBehavior(settings: HeadphoneBehavior): Promise<void> {
    this.requireClient('configureBehavior');
    this.state.behavior = clone(settings);
    this.persist();
    this.changed();
  }

  // ───────────────────────── sources (not modelled) ─────────────────────────

  private unsupported(name: string): never {
    throw new DeviceCommandError(name, FIRMWARE_ONLY_FEATURES, 'unsupported');
  }
  async setMultipoint(_enabled: boolean): Promise<void> { this.unsupported('setMultipoint'); }
  scanForSources(_onFound: (d: DiscoveredDevice) => void): ScanHandle { return { stop: () => undefined }; }
  async pairSource(_device: DiscoveredDevice): Promise<SourceDevice> { this.unsupported('pairSource'); }
  async connectSource(_id: string): Promise<void> { this.unsupported('connectSource'); }
  async disconnectSource(_id: string): Promise<void> { this.unsupported('disconnectSource'); }
  async renameSource(_id: string, _name: string): Promise<void> { this.unsupported('renameSource'); }
  async removeSource(_id: string): Promise<void> { this.unsupported('removeSource'); }
  async setSourcePriority(_orderedIds: string[]): Promise<void> { this.unsupported('setSourcePriority'); }
  async setActiveSource(_id: string): Promise<void> { this.unsupported('setActiveSource'); }

  // ───────────────────────── firmware ─────────────────────────

  async checkFirmware(): Promise<FirmwareStatus> {
    const v = this.hello?.firmwareVersion ?? '—';
    throw new DeviceCommandError(
      'checkFirmware',
      `Over-the-air updates need physical headphones. This ${this.kind} device runs firmware ${v} built into the app.`,
      'unsupported',
    );
  }

  async updateFirmware(): Promise<void> {
    await this.checkFirmware();
  }

  async factoryReset(): Promise<void> {
    const c = this.requireClient('factoryReset');
    try {
      await c.reset(ResetScope.Factory);
    } catch (e) {
      throw this.toCommandError('factoryReset', e);
    }
    this.state.info.name = this.opts.displayName;
    this.state.power = defaultPowerSettings();
    this.state.behavior = defaultBehavior();
    this.persist();
    this.syncFromFirmware();
    this.changed({ type: 'audio', audio: clone(this.state.audio), origin: 'hardware' });
  }
}

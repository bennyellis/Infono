/**
 * A stable adapter object for the store whose underlying device can be swapped at run time
 * (Demo / Virtual / Remote / Physical modes).
 *
 * The store keeps one adapter reference for its lifetime; switching here emits a
 * 'disconnected' snapshot for the old device and the new device's snapshot afterwards.
 * When the new device reaches 'connected', the store's existing reconnection logic pushes
 * the complete desired configuration to it — no store changes are needed.
 */
import type { AudioChannel, AudioSnapshot, BackgroundNoiseSettings, ChannelEffects } from '../types/audio';
import type { DialLockMode, DialSettings, DialSide, HeadphoneBehavior, PowerSettings, SafetyLimits } from '../types/device';
import type { DialInput, HardwareSimulator, InfonoDeviceAdapter } from './InfonoDeviceAdapter';
import type { DeviceListener, DeviceSnapshot, DiscoveredDevice, ScanHandle } from './types';

export class SwitchableDeviceAdapter implements InfonoDeviceAdapter {
  private inner: InfonoDeviceAdapter;
  private innerUnsub: (() => void) | null = null;
  private listeners = new Set<DeviceListener>();
  private generation = 0;

  constructor(initial: InfonoDeviceAdapter) {
    this.inner = initial;
  }

  get kind() {
    return this.inner.kind;
  }
  get simulator(): HardwareSimulator | undefined {
    return this.inner.simulator;
  }
  get dialInput(): DialInput | undefined {
    return this.inner.dialInput;
  }
  /** The adapter currently in use (Engineering Mode reads protocol details from it). */
  get current(): InfonoDeviceAdapter {
    return this.inner;
  }

  private forward = (ev: Parameters<DeviceListener>[0]) => this.listeners.forEach((l) => l(ev));

  private attach(a: InfonoDeviceAdapter) {
    this.innerUnsub?.();
    this.innerUnsub = a.subscribe(this.forward);
  }

  /** Replaces the device before init() has run (used when the persisted mode is loaded). */
  protected replaceUninitialised(next: InfonoDeviceAdapter) {
    this.inner.dispose();
    this.inner = next;
  }

  async init(): Promise<DeviceSnapshot> {
    this.attach(this.inner);
    return this.inner.init();
  }

  /** Replaces the underlying device. Resolves with the new device's initial snapshot. */
  async switchTo(next: InfonoDeviceAdapter): Promise<DeviceSnapshot> {
    const gen = ++this.generation;
    const old = this.inner;
    this.innerUnsub?.();
    this.innerUnsub = null;
    const last = old.getSnapshot();
    if (last.connection !== 'disconnected') this.forward({ type: 'snapshot', snapshot: { ...last, connection: 'disconnected' } });
    old.dispose();
    this.inner = next;
    this.attach(next);
    const snap = await next.init();
    if (gen === this.generation) this.forward({ type: 'snapshot', snapshot: next.getSnapshot() });
    return snap;
  }

  getSnapshot() { return this.inner.getSnapshot(); }
  subscribe(l: DeviceListener) { this.listeners.add(l); return () => this.listeners.delete(l); }
  dispose() { this.innerUnsub?.(); this.inner.dispose(); this.listeners.clear(); }

  connect() { return this.inner.connect(); }
  disconnect() { return this.inner.disconnect(); }
  scanForHeadphones(onFound: (d: DiscoveredDevice) => void): ScanHandle { return this.inner.scanForHeadphones(onFound); }
  pairHeadphones(id: string) { return this.inner.pairHeadphones(id); }
  forgetHeadphones() { return this.inner.forgetHeadphones(); }
  renameHeadphones(name: string) { return this.inner.renameHeadphones(name); }
  readBattery() { return this.inner.readBattery(); }
  readDeviceInfo() { return this.inner.readDeviceInfo(); }
  setVolume(c: AudioChannel, v: number) { return this.inner.setVolume(c, v); }
  setMute(c: AudioChannel, m: boolean) { return this.inner.setMute(c, m); }
  setAnc(e: boolean) { return this.inner.setAnc(e); }
  setChannelEffect<K extends keyof ChannelEffects>(c: AudioChannel, k: K, v: ChannelEffects[K]) { return this.inner.setChannelEffect(c, k, v); }
  setBackgroundNoise(s: BackgroundNoiseSettings) { return this.inner.setBackgroundNoise(s); }
  applyAudioSnapshot(s: AudioSnapshot) { return this.inner.applyAudioSnapshot(s); }
  sendPlaybackCommand(c: 'playPause' | 'next' | 'previous') { return this.inner.sendPlaybackCommand(c); }
  setConversationMode(e: boolean) { return this.inner.setConversationMode(e); }
  configureDials(s: DialSettings) { return this.inner.configureDials(s); }
  setDialLock(side: DialSide, lock: DialLockMode) { return this.inner.setDialLock(side, lock); }
  setMultipoint(e: boolean) { return this.inner.setMultipoint(e); }
  scanForSources(onFound: (d: DiscoveredDevice) => void) { return this.inner.scanForSources(onFound); }
  pairSource(d: DiscoveredDevice) { return this.inner.pairSource(d); }
  connectSource(id: string) { return this.inner.connectSource(id); }
  disconnectSource(id: string) { return this.inner.disconnectSource(id); }
  renameSource(id: string, name: string) { return this.inner.renameSource(id, name); }
  removeSource(id: string) { return this.inner.removeSource(id); }
  setSourcePriority(ids: string[]) { return this.inner.setSourcePriority(ids); }
  setActiveSource(id: string) { return this.inner.setActiveSource(id); }
  configureSafetyLimits(l: SafetyLimits) { return this.inner.configureSafetyLimits(l); }
  configurePower(s: PowerSettings) { return this.inner.configurePower(s); }
  configureBehavior(s: HeadphoneBehavior) { return this.inner.configureBehavior(s); }
  checkFirmware() { return this.inner.checkFirmware(); }
  updateFirmware() { return this.inner.updateFirmware(); }
  factoryReset() { return this.inner.factoryReset(); }
}

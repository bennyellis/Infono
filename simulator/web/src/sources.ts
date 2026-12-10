/** Audio sources feeding the firmware's two inputs (environmental / music). */
import type { SimHost } from './host';
import { SCENES, SceneDef, makeMusicLoop, makeTestSignal, toAudioBuffer } from './scenes';

export type MusicKind = 'none' | 'scene' | 'file' | 'test' | 'system';
export type TestKind = 'sine' | 'sweep' | 'pink' | 'impulse';

export class Sources {
  micStream: MediaStream | null = null;
  private micNode: MediaStreamAudioSourceNode | null = null;
  micAnalyser: AnalyserNode;
  micPermission: 'unknown' | 'granted' | 'denied' | 'unavailable' = 'unknown';
  private envSrc: AudioBufferSourceNode | null = null;
  private musSrc: AudioScheduledSourceNode | null = null;
  private sysNode: MediaStreamAudioSourceNode | null = null;
  private sysStream: MediaStream | null = null;
  music: MusicKind = 'none';
  scene: SceneDef | null = null;
  file: { name: string; buffer: AudioBuffer; offset: number; startedAt: number; playing: boolean } | null = null;
  private musicLoop: AudioBuffer | null = null;
  private sceneCache = new Map<string, AudioBuffer>();
  test: { kind: TestKind; target: 'env' | 'music'; freq: number; level: number } | null = null;
  private testSrc: AudioBufferSourceNode | null = null;
  onChange?: () => void;

  constructor(private host: SimHost) {
    this.micAnalyser = host.ctx.createAnalyser();
    this.micAnalyser.fftSize = 1024;
  }

  get ctx() { return this.host.ctx; }

  // ------------------------------------------------------------ microphone
  async enableMic(deviceId?: string): Promise<void> {
    this.disableMic();
    if (!navigator.mediaDevices?.getUserMedia) { this.micPermission = 'unavailable'; throw new Error('Microphone capture is not available (needs https or localhost).'); }
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } },
      });
    } catch (e) {
      this.micPermission = (e as DOMException).name === 'NotAllowedError' ? 'denied' : 'unavailable';
      this.onChange?.();
      throw e;
    }
    this.micPermission = 'granted';
    this.micNode = this.ctx.createMediaStreamSource(this.micStream);
    this.micNode.connect(this.host.envBus);
    this.micNode.connect(this.micAnalyser);
    this.micStream.getAudioTracks()[0]?.addEventListener('ended', () => { this.disableMic(); });
    this.onChange?.();
  }
  disableMic() {
    this.micNode?.disconnect(); this.micNode = null;
    this.micStream?.getTracks().forEach((t) => t.stop()); this.micStream = null;
    this.onChange?.();
  }
  get micOn() { return !!this.micStream; }
  get micLabel() { return this.micStream?.getAudioTracks()[0]?.label ?? ''; }
  micLevel(): number {
    if (!this.micStream) return 0;
    const a = new Float32Array(this.micAnalyser.fftSize); this.micAnalyser.getFloatTimeDomainData(a);
    let s = 0; for (const v of a) s += v * v; return Math.sqrt(s / a.length);
  }

  // ------------------------------------------------------------ scenes
  async startScene(id: string) {
    const sc = SCENES.find((s) => s.id === id)!;
    this.stopEnvScene();
    this.scene = sc;
    if (sc.env) {
      let buf = this.sceneCache.get(sc.id);
      if (!buf) { buf = toAudioBuffer(this.ctx, sc.env(this.ctx.sampleRate)); this.sceneCache.set(sc.id, buf); }
      const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.connect(this.host.envBus); s.start();
      this.envSrc = s;
    }
    if (sc.music) this.playMusicLoop();
    else if (this.music === 'scene') this.stopMusic();
    this.onChange?.();
  }
  stopEnvScene() { try { this.envSrc?.stop(); } catch { /* */ } this.envSrc?.disconnect(); this.envSrc = null; }
  stopScene() { this.stopEnvScene(); if (this.music === 'scene') this.stopMusic(); this.scene = null; this.onChange?.(); }

  // ------------------------------------------------------------ music
  private connectMusic(node: AudioScheduledSourceNode, kind: MusicKind) {
    this.stopMusic();
    node.connect(this.host.musBus);
    node.start();
    this.musSrc = node; this.music = kind;
  }
  stopMusic() {
    try { this.musSrc?.stop(); } catch { /* */ }
    this.musSrc?.disconnect(); this.musSrc = null;
    this.sysNode?.disconnect(); this.sysNode = null;
    this.sysStream?.getTracks().forEach((t) => t.stop()); this.sysStream = null;
    if (this.file) this.file.playing = false;
    this.music = 'none';
    this.onChange?.();
  }
  playMusicLoop() {
    if (!this.musicLoop) this.musicLoop = toAudioBuffer(this.ctx, makeMusicLoop(this.ctx.sampleRate));
    const s = this.ctx.createBufferSource(); s.buffer = this.musicLoop; s.loop = true;
    this.connectMusic(s, 'scene');
    this.onChange?.();
  }

  async loadFile(f: File) {
    const buf = await this.ctx.decodeAudioData(await f.arrayBuffer());
    this.file = { name: f.name, buffer: buf, offset: 0, startedAt: 0, playing: false };
    this.playFile(0);
  }
  playFile(offset?: number) {
    if (!this.file) return;
    const s = this.ctx.createBufferSource(); s.buffer = this.file.buffer; s.loop = true;
    const off = offset ?? this.file.offset;
    this.stopMusic();
    s.connect(this.host.musBus); s.start(0, off % this.file.buffer.duration);
    this.musSrc = s; this.music = 'file';
    this.file.offset = off; this.file.startedAt = this.ctx.currentTime; this.file.playing = true;
    this.onChange?.();
  }
  pauseFile() { if (!this.file) return; this.file.offset = this.filePosition(); this.stopMusic(); }
  filePosition() {
    if (!this.file) return 0;
    if (!this.file.playing) return this.file.offset;
    return (this.file.offset + this.ctx.currentTime - this.file.startedAt) % this.file.buffer.duration;
  }

  async captureSystemAudio(): Promise<void> {
    const md = navigator.mediaDevices as MediaDevices & { getDisplayMedia?: (c: unknown) => Promise<MediaStream> };
    if (!md?.getDisplayMedia) throw new Error('System / tab audio capture is not supported in this browser. Use a local file instead.');
    const stream = await md.getDisplayMedia({ audio: true, video: true });
    stream.getVideoTracks().forEach((t) => t.stop());
    if (!stream.getAudioTracks().length) { stream.getTracks().forEach((t) => t.stop()); throw new Error('No audio was shared. In the share dialog, choose a tab or screen and tick “Share audio”. macOS and iOS browsers cannot share system audio — use a local file.'); }
    this.stopMusic();
    this.sysStream = stream;
    this.sysNode = this.ctx.createMediaStreamSource(stream);
    this.sysNode.connect(this.host.musBus);
    this.music = 'system';
    stream.getAudioTracks()[0].addEventListener('ended', () => this.stopMusic());
    this.onChange?.();
  }

  // ------------------------------------------------------------ test signals
  startTest(kind: TestKind, target: 'env' | 'music', freq = 440, level = -18) {
    this.stopTest();
    this.test = { kind, target, freq, level };
    const s = this.ctx.createBufferSource();
    s.buffer = toAudioBuffer(this.ctx, makeTestSignal(kind, this.ctx.sampleRate, freq, level));
    s.loop = true;
    s.connect(target === 'env' ? this.host.envBus : this.host.musBus);
    s.start();
    this.testSrc = s;
    this.onChange?.();
  }
  stopTest() { try { this.testSrc?.stop(); } catch { /* */ } this.testSrc?.disconnect(); this.testSrc = null; this.test = null; this.onChange?.(); }

  async devices(): Promise<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }> {
    if (!navigator.mediaDevices?.enumerateDevices) return { inputs: [], outputs: [] };
    const all = await navigator.mediaDevices.enumerateDevices();
    return { inputs: all.filter((d) => d.kind === 'audioinput'), outputs: all.filter((d) => d.kind === 'audiooutput') };
  }
}

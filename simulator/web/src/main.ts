/**
 * Infono simulator — application shell.
 * The UI never computes audio: every control writes firmware parameters through the
 * Infono protocol, and every visual is driven by firmware telemetry or taps.
 */
import { Cmd, ResetScope, TelemetryFlag, describeFrame } from '../../../protocol/ts/infono-protocol';
import { BG_TYPES, DIAL_ACTIONS, DIAL_LOCKS, DRIVERS, EQ_FREQUENCIES, FIRMWARE_VERSION, PARAMS, PARAM_BY_ID, ParamName, PROTOCOL_VERSION } from '../../../protocol/ts/params.generated';
import { TapSource } from '../../../protocol/ts/wasm-device';
import type { RawTelemetry } from '../../../protocol/ts/wasm-device';
import { embedOption, isEmbedded, postToApp, startEmbedBridge } from './embed';
import { spectrumDb, toDb } from './fft';
import { SimHost, TelemetryMsg } from './host';
import { RemoteBridge } from './remote';
import { HeadphoneRenderer, ViewMode } from './render/renderer';
import { SCENES } from './scenes';
import { Sources, TestKind } from './sources';
import { $, ICON, ParamBinder, download, drawSpectrum, drawWave, h, toast } from './ui';

declare const __WASM_INLINE__: string | undefined;
declare const __WORKLET_INLINE__: string | undefined;

type AppMode = 'virtual' | 'engineering' | 'physical';
const state = {
  mode: 'virtual' as AppMode,
  theme: (() => { try { return localStorage.getItem('infono.sim.theme') ?? 'dark'; } catch { return 'dark'; } })(),
  fxChannel: 'ENV' as 'ENV' | 'MUS',
  started: false,
  proto: [] as { t: number; dir: string; s: number; text: string }[],
  protoPaused: false,
  meterHistory: [] as number[][],
  lastClip: new Array(12).fill(0),
  selftest: null as null | { results: { name: string; unit: string; measured: number; lo: number; hi: number; passed: boolean }[]; ms: number; version: string },
  tapsWanted: new Set<string>(),
  scopeA: TapSource.MUS_IN as number, scopeB: TapSource.MUS_OUT as number,
  engDriver: 0,
};
const host = new SimHost();
let client: SimHost['client'];
let P: ParamBinder;
let sources: Sources;
let renderer: HeadphoneRenderer | null = null;
let remote: RemoteBridge;
let wasmBytes: Uint8Array | null = null;
const embedded = isEmbedded();
const fmtPct = (v: number) => `${Math.round(v)}%`;
const fmtDb = (v: number) => `${v > 0 ? '+' : ''}${+v.toFixed(1)} dB`;
const fmtHz = (v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(2)} kHz` : `${Math.round(v)} Hz`);
const fmtMs = (v: number) => `${+v.toFixed(1)} ms`;
const ch = (n: string) => `${state.fxChannel}_${n}` as ParamName;

// ====================================================================== layout
function buildShell() {
  document.documentElement.dataset.theme = state.theme;
  document.body.classList.toggle('embedded', embedded);
  if (embedOption() === 'controls-hidden') document.body.classList.add('controls-hidden');
  const app = h('div', { id: 'app' },
    h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('span', { class: 'logo' }, h('b', {}, 'in'), 'fono'), h('span', { class: 'tag' }, 'Simulator')),
      h('nav', { class: 'modes', role: 'tablist', 'aria-label': 'Application mode' },
        ...(['virtual', 'engineering', 'physical'] as AppMode[]).map((m) => h('button', { role: 'tab', 'data-mode': m, onclick: () => setMode(m) },
          m === 'virtual' ? 'Virtual device' : m === 'engineering' ? 'Engineering' : 'Physical device'))),
      h('div', { class: 'top-actions' },
        h('button', { class: 'icon-btn', id: 'theme-btn', 'aria-label': 'Toggle light / dark theme', onclick: toggleTheme, html: state.theme === 'dark' ? ICON.sun : ICON.moon }),
        h('button', { class: 'emergency', id: 'emergency', onclick: toggleEmergency, 'aria-label': 'Emergency mute' }, h('span', { html: ICON.mute }), h('span', { class: 'txt' }, 'Emergency mute')))),
    h('main', { class: 'layout' },
      buildStage(),
      h('aside', { class: 'panel', id: 'panel' }, h('div', { id: 'boot', class: 'card boot' }, h('div', { class: 'spinner' }), h('p', {}, 'Loading the Infono firmware core…')))),
    h('section', { class: 'eng-area', id: 'eng' }),
    h('footer', { class: 'foot' }, h('span', { id: 'foot-version' }, `Infono simulator · firmware ${FIRMWARE_VERSION} · protocol v${PROTOCOL_VERSION}`),
      h('span', {}, 'Conceptual visualisation. Not a validated acoustic, ANC or hardware measurement.')),
  );
  document.body.append(app);
  setModeButtons();
}

function buildStage() {
  const views: [ViewMode, string][] = [['exterior', 'Exterior'], ['xray', 'X-ray'], ['exploded', 'Exploded'], ['signal', 'Signal flow']];
  return h('section', { class: 'stage', id: 'stage' },
    h('div', { class: 'halo' }),
    h('canvas', { id: 'gl', 'aria-label': 'Interactive 3D Infono headphones' }),
    h('div', { id: 'labels', class: 'labels' }),
    h('div', { class: 'stage-top' },
      h('div', { class: 'chips', role: 'tablist', 'aria-label': 'View mode' }, ...views.map(([v, l]) => h('button', { class: 'chip', 'data-view': v, onclick: () => setView(v) }, l))),
      h('div', { class: 'status-pill', id: 'status-pill' }, h('span', { class: 'dot' }), h('span', { id: 'status-text' }, 'Starting…'))),
    h('div', { class: 'stage-bottom' },
      h('div', { class: 'chips small' }, ...([['three-quarter', '¾'], ['front', 'Front'], ['side-left', 'Left'], ['side-right', 'Right'], ['top', 'Top'], ['back', 'Back']] as const)
        .map(([v, l]) => h('button', { class: 'chip', onclick: () => renderer?.setView(v) }, l))),
      h('div', { class: 'finish' }, h('button', { class: 'swatch white', 'aria-label': 'Matte white', onclick: () => setFinish('white') }), h('button', { class: 'swatch black', 'aria-label': 'Matte black', onclick: () => setFinish('black') }))),
    h('div', { class: 'explode-ctl', id: 'explode-ctl' }, h('span', {}, 'Explode'), h('input', { type: 'range', min: 0, max: 1.6, step: 0.01, value: 0.8, 'aria-label': 'Explosion distance', oninput: (e: Event) => renderer?.setExplode(+(e.target as HTMLInputElement).value) })),
    h('div', { class: 'legend', id: 'legend' },
      h('span', { class: 'lg env' }, 'Environmental'), h('span', { class: 'lg mus' }, 'Music / device'), h('span', { class: 'lg anc' }, 'ANC (concept)'), h('span', { class: 'lg warn' }, 'Clip / warning')),
    h('div', { class: 'anc-card', id: 'anc-card' }, h('div', { class: 'k' }, 'ANC · conceptual model'), h('canvas', { id: 'anc-canvas' }), h('div', { class: 'small', id: 'anc-text' }, '')),
    h('div', { class: 'info-card', id: 'info-card' }),
    h('div', { class: 'hint', id: 'stage-hint' }, 'Drag to orbit · scroll / pinch to zoom · drag a dial on the model to turn it · tap a dial to press'),
  );
}

// ====================================================================== panel
function buildPanel() {
  const panel = $('#panel');
  panel.innerHTML = '';
  // start card
  panel.append(h('div', { class: 'card start', id: 'start-card' },
    h('div', { class: 'start-icon', html: ICON.headphones }),
    h('div', {}, h('h3', {}, 'Put your headphones on'), h('p', {}, 'Wired headphones give the most accurate, lowest-latency monitoring. Infono starts quietly (-12 dB monitor gain with a fade-in).')),
    h('button', { class: 'primary', onclick: startAudio }, 'Start Infono')));
  // dials
  const dialCard = (side: 0 | 1) => {
    const name = side === 0 ? 'ENV' : 'MUS';
    const card = h('div', { class: `dial-card ${side ? 'mus' : 'env'}`, id: `dial-${side}` },
      h('div', { class: 'dial-head' }, h('span', { class: 'ico', html: side ? ICON.note : ICON.ear }), h('span', {}, side ? 'Music' : 'Environment'),
        h('button', { class: 'mute-btn', 'aria-label': `Mute ${side ? 'music' : 'environment'}`, onclick: () => P.set(`${name}_MUTE` as ParamName, P.get(`${name}_MUTE` as ParamName) >= 0.5 ? 0 : 1) })),
      h('div', { class: 'dial-value' }, h('span', { class: 'num' }, '–'), h('span', { class: 'pct' }, '%')),
      h('input', { type: 'range', min: 0, max: 100, step: 1, class: 'big', 'aria-label': side ? 'Music volume' : 'Environment volume' }),
      h('div', { class: 'meter' }, h('i', {})),
      h('div', { class: 'dial-foot' },
        h('button', { class: 'ghost sm', onclick: () => client.dialRotate(side, -1), 'aria-label': 'Dial counter-clockwise' }, '⟲'),
        h('span', { class: 'small' }, 'Dial'),
        h('button', { class: 'ghost sm', onclick: () => client.dialPress(side), 'aria-label': 'Press dial' }, 'Press'),
        h('button', { class: 'ghost sm', onclick: () => client.dialRotate(side, 1), 'aria-label': 'Dial clockwise' }, '⟳')));
    const input = card.querySelector('input')!, num = card.querySelector('.num')!, btn = card.querySelector('.mute-btn') as HTMLElement;
    const paint = () => input.style.setProperty('--p', `${input.value}%`);
    input.addEventListener('input', () => { num.textContent = input.value; paint(); P.set(`${name}_VOLUME` as ParamName, +input.value); });
    P.watch(`${name}_VOLUME` as ParamName, (v) => { if (document.activeElement !== input) input.value = String(v); num.textContent = String(Math.round(v)); paint(); });
    P.watch(`${name}_MUTE` as ParamName, (v) => { card.classList.toggle('muted', v >= 0.5); btn.innerHTML = v >= 0.5 ? ICON.mute : ICON.speaker; btn.setAttribute('aria-pressed', String(v >= 0.5)); });
    P.watch(side ? 'SAFE_MAX_MUS_VOLUME' : 'SAFE_MAX_ENV_VOLUME', (v) => card.style.setProperty('--cap', `${v}%`));
    return card;
  };
  panel.append(h('div', { class: 'dials consumer' }, dialCard(0), dialCard(1)));

  // sources
  panel.append(buildSources());
  // effects accordion
  panel.append(buildEffects());
  // presets
  panel.append(buildPresets());
  // remote
  panel.append(buildRemote());
  // limitations
  panel.append(details('What this simulator can and cannot show', h('ul', { class: 'limits' },
    h('li', {}, 'Audio is processed by the real Infono firmware core (WebAssembly build of the C++ source that will ship on the headphones).'),
    h('li', {}, 'You hear a stereo monitoring downmix. It does not reproduce the acoustics of twelve physical drivers.'),
    h('li', {}, 'ANC is a clearly labelled conceptual model. Real ANC needs the physical earcup, cushion seal and microphone placement.'),
    h('li', {}, 'Host CPU load is this device’s browser, not the headphone chipset. Chipset latency, battery life, thermals, wireless reliability, mic directionality and fit need a physical prototype.'),
    h('li', {}, 'Internal component placement in X-ray / exploded views is conceptual until validated by a manufacturer.'),
    h('li', {}, 'Microphone audio stays on this device. Nothing is uploaded.')), false, 'limits-card'));

  buildPhysical(panel);
}

function details(title: string, body: HTMLElement, open = false, id?: string, sub?: string) {
  const d = h('details', { class: 'card acc', id, open }, h('summary', {}, h('span', { class: 't' }, title), sub ? h('span', { class: 'sub' }, sub) : null, h('span', { class: 'chev', html: ICON.chevron })), h('div', { class: 'acc-body' }, body));
  return d;
}

function buildSources() {
  const micSel = h('select', { id: 'mic-select', 'aria-label': 'Microphone' }, h('option', { value: '' }, 'Default microphone'));
  const outSel = h('select', { id: 'out-select', 'aria-label': 'Output device' }, h('option', { value: 'default' }, 'Default output'));
  const micBtn = h('button', { class: 'pill-btn', id: 'mic-btn', onclick: toggleMic }, h('span', { class: 'mic-dot' }), h('span', { html: ICON.mic, class: 'ico' }), h('span', { class: 'txt' }, 'Use microphone'));
  const liveWrap = h('div', { class: 'live-mic' },
    P.toggle('MON_LIVE_MIC', 'Hear my microphone (live monitoring)', { onChange: (on) => { if (on) toast('Live microphone monitoring is on. Use headphones — open speakers will feed back.', 'warn'); } }),
    h('p', { class: 'small warn-text', html: `${ICON.warn} Opt-in. Use headphones, never open speakers: the microphone will hear them and feed back. Feedback protection ducks sustained howl automatically.` }));
  const fileIn = h('input', { type: 'file', accept: 'audio/*', id: 'file-in', class: 'hidden', onchange: async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    try { await ensureStarted(); await sources.loadFile(f); toast(`Playing ${f.name}`); } catch (err) { toast(`Could not decode ${f.name}: ${(err as Error).message}`, 'error'); }
  } });
  const seek = h('input', { type: 'range', min: 0, max: 1000, value: 0, id: 'seek', 'aria-label': 'Seek', oninput: (e: Event) => { if (sources.file) sources.playFile((+(e.target as HTMLInputElement).value / 1000) * sources.file.buffer.duration); } });
  const testKind = h('select', { id: 'test-kind', 'aria-label': 'Test signal' }, ...['sine', 'sweep', 'pink', 'impulse'].map((k) => h('option', { value: k }, k === 'sine' ? 'Sine tone' : k === 'sweep' ? 'Log sweep 20 Hz–20 kHz' : k === 'pink' ? 'Pink noise' : 'Impulse (1/s)')));
  const testTarget = h('select', { id: 'test-target', 'aria-label': 'Test signal channel' }, h('option', { value: 'music' }, '→ Music input'), h('option', { value: 'env' }, '→ Environmental input'));
  const testFreq = h('input', { type: 'number', id: 'test-freq', value: 440, min: 20, max: 20000, 'aria-label': 'Frequency (Hz)' });

  const body = h('div', { class: 'sources' },
    h('div', { class: 'row-title' }, 'Environmental input'),
    h('div', { class: 'row' }, micBtn, micSel),
    h('div', { class: 'small muted', id: 'mic-status' }, 'Microphone off. Audio never leaves this device.'),
    liveWrap,
    h('div', { class: 'row-title' }, 'Demonstration scenes'),
    h('div', { class: 'scene-grid' }, ...SCENES.map((s) => h('button', { class: 'scene', 'data-scene': s.id, onclick: () => startScene(s.id) }, h('b', {}, s.name)))),
    h('p', { class: 'small muted', id: 'scene-blurb' }, 'Scenes are generated on this device and run through the same firmware pipeline as live audio.'),
    h('div', { class: 'row-title' }, 'Music / device audio'),
    h('div', { class: 'row wrap' },
      h('button', { class: 'pill-btn', onclick: async () => { await ensureStarted(); sources.playMusicLoop(); } }, 'Demo track'),
      h('button', { class: 'pill-btn', onclick: () => fileIn.click() }, 'Import file…'),
      h('button', { class: 'pill-btn', onclick: captureSystem }, 'Capture tab / system audio'),
      h('button', { class: 'icon-btn', id: 'play-btn', 'aria-label': 'Play / pause', onclick: () => { if (!sources.file) return; sources.file.playing ? sources.pauseFile() : sources.playFile(); }, html: ICON.play }),
      h('button', { class: 'icon-btn', 'aria-label': 'Stop music', onclick: () => sources.stopMusic(), html: ICON.stop }), fileIn),
    h('div', { class: 'now-playing' }, h('span', { id: 'np-text', class: 'small muted' }, 'Nothing playing'), seek),
    h('div', { class: 'row-title' }, 'Test signals'),
    h('div', { class: 'row wrap' }, testKind, testTarget, testFreq,
      h('button', { class: 'pill-btn', onclick: async () => { await ensureStarted(); sources.startTest(testKind.value as TestKind, testTarget.value as 'env' | 'music', +testFreq.value || 440); } }, 'Start'),
      h('button', { class: 'pill-btn', onclick: () => sources.stopTest() }, 'Stop')),
    h('div', { class: 'row-title' }, 'Output'),
    h('div', { class: 'row' }, outSel),
    h('p', { class: 'small muted', id: 'out-note' }, ''),
  );
  micSel.addEventListener('change', () => { if (sources.micOn) toggleMic(true); });
  outSel.addEventListener('change', async () => {
    try { const ok = await host.setOutputDevice(outSel.value); $('#out-note').textContent = ok ? '' : 'This browser cannot choose the output device; change it in your system settings.'; }
    catch (e) { toast(`Output change failed: ${(e as Error).message}`, 'error'); }
  });
  return details('Audio sources', body, true, 'sources-card', 'Mic · scenes · music');
}

function buildEffects() {
  const seg = h('div', { class: 'seg', role: 'tablist' },
    h('button', { 'data-ch': 'ENV', class: 'on', onclick: () => setFxChannel('ENV') }, h('span', { html: ICON.ear, class: 'ico' }), 'Environment'),
    h('button', { 'data-ch': 'MUS', onclick: () => setFxChannel('MUS') }, h('span', { html: ICON.note, class: 'ico' }), 'Music'));
  const wrap = h('div', { id: 'fx-wrap' });
  const body = h('div', {}, seg, wrap);
  return details('Audio effects', body, false, 'fx-card', 'Per channel');
}

function setFxChannel(c: 'ENV' | 'MUS') {
  state.fxChannel = c;
  document.querySelectorAll('#fx-card .seg button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.ch === c));
  renderFx();
}

const fxCanvases: Record<string, HTMLCanvasElement> = {};
function renderFx() {
  const wrap = $('#fx-wrap');
  if (!wrap) return;
  const openNow = new Set([...wrap.querySelectorAll('details[open]')].map((d) => d.id));
  wrap.innerHTML = '';
  const sec = (id: string, title: string, enableParam: ParamName | null, ...kids: HTMLElement[]) => {
    const d = h('details', { class: 'fx', id: `fx-${id}`, open: openNow.has(`fx-${id}`) },
      h('summary', {}, h('span', { class: 't' }, title), h('span', { class: 'state', 'data-state': id }), h('span', { class: 'chev', html: ICON.chevron })),
      h('div', { class: 'fx-body' }, enableParam ? P.toggle(enableParam, 'Enabled') : null, ...kids));
    if (enableParam) P.watch(enableParam, (v) => { const s = d.querySelector('.state') as HTMLElement; s.textContent = v >= 0.5 ? 'On' : 'Off'; s.classList.toggle('on', v >= 0.5); });
    d.addEventListener('toggle', () => updateTapWants());
    return d;
  };
  const cv = (key: string, cls = '') => { const c = h('canvas', { class: `viz ${cls}`, 'data-viz': key }); fxCanvases[key] = c; return c; };
  const eqGrid = h('div', { class: 'eq-grid' }, ...EQ_FREQUENCIES.map((f, i) => {
    const name = ch(`EQ_GAIN_${['31', '62', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'][i]}`);
    const inp = h('input', { type: 'range', min: -12, max: 12, step: 0.5, class: 'vert', 'aria-label': `${f} Hz gain` });
    const val = h('span', { class: 'v' });
    inp.addEventListener('input', () => { val.textContent = `${+inp.value > 0 ? '+' : ''}${inp.value}`; P.set(name, +inp.value); });
    P.watch(name, (v) => { if (document.activeElement !== inp) inp.value = String(v); val.textContent = `${v > 0 ? '+' : ''}${v}`; });
    return h('label', { class: 'eq-band' }, val, inp, h('span', { class: 'f' }, f >= 1000 ? `${f / 1000}k` : String(f)));
  }));
  const pitchReadout = h('div', { class: 'readout', id: 'pitch-readout' }, '');
  const gateMeter = h('div', { class: 'gate-meter', id: 'gate-meter' }, h('i', { class: 'lvl' }), h('i', { class: 'thr' }), h('span', { class: 'pill', id: 'gate-pill' }, '—'));
  const grMeter = h('div', { class: 'gr-meter', id: 'gr-meter' }, h('i', {}), h('span', {}, 'GR 0.0 dB'));
  const balBars = h('div', { class: 'bal-bars', id: 'bal-bars' }, h('div', {}, h('span', {}, 'L'), h('i', {})), h('div', {}, h('span', {}, 'R'), h('i', {})));
  wrap.append(
    sec('eq', 'Equalizer', ch('EQ_ENABLE'), cv('eq', 'tall'), eqGrid, h('div', { class: 'row' }, h('button', { class: 'ghost sm', onclick: () => P.setMany(EQ_FREQUENCIES.map((_, i) => [ch(`EQ_GAIN_${['31', '62', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'][i]}`), 0])) }, 'Flat'))),
    sec('pitch', 'Pitch / key shift', ch('PITCH_ENABLE'), P.slider(ch('PITCH_SEMITONES'), 'Semitones', (v) => `${v > 0 ? '+' : ''}${v} st`), cv('pitch', 'tall'), pitchReadout,
      h('p', { class: 'small muted' }, 'Grey = before pitch processing, colour = after (firmware taps). Adds ≈25 ms latency — significant for live microphone use.')),
    sec('pan', 'Stereo balance', ch('PAN_ENABLE'), P.slider(ch('PAN_BALANCE'), 'Balance', (v) => (v === 0 ? 'Centre' : v < 0 ? `L ${-v}` : `R ${v}`)), balBars),
    sec('comp', 'Compression', ch('COMP_ENABLE'), P.slider(ch('COMP_THRESHOLD'), 'Threshold', fmtDb), P.slider(ch('COMP_RATIO'), 'Ratio', (v) => `${+v.toFixed(1)}:1`),
      P.slider(ch('COMP_ATTACK'), 'Attack', fmtMs), P.slider(ch('COMP_RELEASE'), 'Release', fmtMs), P.slider(ch('COMP_MAKEUP'), 'Make-up', fmtDb), grMeter, cv('comp'), h('p', { class: 'small muted' }, 'Grey = input, colour = output.')),
    sec('gate', 'Noise gate', ch('GATE_ENABLE'), P.slider(ch('GATE_THRESHOLD'), 'Threshold', fmtDb), P.slider(ch('GATE_ATTACK'), 'Attack', fmtMs), P.slider(ch('GATE_HOLD'), 'Hold', fmtMs), P.slider(ch('GATE_RELEASE'), 'Release', fmtMs), gateMeter),
    sec('reverb', 'Reverb', ch('REVERB_ENABLE'), P.slider(ch('REVERB_ROOM'), 'Room size', fmtPct), P.slider(ch('REVERB_DECAY'), 'Decay (RT60)', (v) => `${+v.toFixed(1)} s`), P.slider(ch('REVERB_MIX'), 'Mix', fmtPct), cv('reverb')),
    sec('filters', 'Filters', null, P.toggle(ch('HPF_ENABLE'), 'High-pass'), P.slider(ch('HPF_FREQ'), 'High-pass frequency', fmtHz), P.toggle(ch('LPF_ENABLE'), 'Low-pass'), P.slider(ch('LPF_FREQ'), 'Low-pass frequency', fmtHz), P.slider(ch('INPUT_GAIN'), state.fxChannel === 'ENV' ? 'Microphone gain' : 'Input gain', fmtDb)),
    sec('bg', 'Background noise', 'BG_ENABLE', P.select('BG_TYPE', 'Sound', BG_TYPES.map((t) => t[0].toUpperCase() + t.slice(1))), P.slider('BG_VOLUME', 'Level', fmtPct), P.select('BG_ROUTE', 'Processed in', ['Music channel', 'Environmental channel'])),
    sec('anc', 'Active noise cancellation', 'ANC_ENABLE', h('p', { class: 'small muted' }, 'Conceptual model only. The simulator cannot cancel sound acoustically; it models a feed-forward path with a gain mismatch and delay to show the expected trend.'),
      h('div', { class: 'eng-only' }, P.slider('ANC_MODEL_DEPTH', 'Model max depth', fmtDb), P.slider('ANC_MODEL_DELAY', 'Anti-noise path delay', (v) => `${v} µs`), P.slider('ANC_MODEL_MISMATCH', 'Gain mismatch', fmtDb), P.slider('ANC_MODEL_PASSIVE', 'Passive isolation', fmtDb))),
    sec('safety', 'Hearing & safety', null, P.slider('SAFE_MAX_ENV_VOLUME', 'Max environment volume', fmtPct), P.slider('SAFE_MAX_MUS_VOLUME', 'Max music volume', fmtPct),
      P.toggle('SAFE_SUDDEN_SOUND', 'Sudden-sound protection'), P.toggle('SAFE_FEEDBACK_PROTECT', 'Feedback protection'), P.slider('MON_GAIN', 'Monitor gain (your headphones)', fmtDb),
      h('p', { class: 'small muted' }, 'These are simulator safeguards. Infono does not claim hearing protection or medical benefit.')),
    sec('dials', 'Dial behaviour', null, P.select('DIAL_SENSITIVITY', 'Step per detent', ['Low (2 %)', 'Medium (4 %)', 'High (8 %)']),
      P.select('DIAL_L_DOUBLE', 'Left double press', DIAL_ACTIONS.map(labelAction)), P.select('DIAL_R_DOUBLE', 'Right double press', DIAL_ACTIONS.map(labelAction)),
      P.select('DIAL_L_LOCK', 'Left dial lock', DIAL_LOCKS.map(cap)), P.select('DIAL_R_LOCK', 'Right dial lock', DIAL_LOCKS.map(cap))),
  );
  updateTapWants();
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const labelAction = (a: string) => ({ muteChannel: 'Mute channel', toggleAnc: 'Toggle ANC', playPause: 'Play / pause', nextTrack: 'Next track', previousTrack: 'Previous track', switchPreset: 'Next preset', conversationMode: 'Conversation mode', toggleNoiseGate: 'Toggle noise gate', toggleEq: 'Toggle EQ', resetEffects: 'Reset effects', none: 'Nothing' } as Record<string, string>)[a] ?? a;

function buildPresets() {
  const list = h('div', { class: 'preset-list', id: 'preset-list' });
  const name = h('input', { type: 'text', placeholder: 'Preset name', maxlength: 24, id: 'preset-name', 'aria-label': 'Preset name' });
  const body = h('div', {},
    h('p', { class: 'small muted' }, 'Stored on the (virtual) headphones — eight slots. A dial double-press can cycle them.'),
    list,
    h('div', { class: 'row' }, name, h('button', { class: 'pill-btn', onclick: async () => {
      const slots = await client.presetList(); const free = slots.find((s) => !s.used) ?? slots[0];
      await client.presetSave(free.slot, name.value || `Preset ${free.slot + 1}`); name.value = ''; refreshPresets();
    } }, 'Save current')),
    h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: async () => { await client.reset(ResetScope.Audio); P.refreshAll(); toast('Audio settings reset to defaults'); } }, 'Reset audio to defaults'),
      h('button', { class: 'ghost eng-only', onclick: async () => { await client.reset(ResetScope.Engineering); P.refreshAll(); toast('Engineering parameters reset'); } }, 'Reset engineering')));
  return details('Presets', body, false, 'presets-card');
}
async function refreshPresets() {
  const list = $('#preset-list'); if (!list) return;
  const slots = await client.presetList();
  list.innerHTML = '';
  const used = slots.filter((s) => s.used);
  if (!used.length) list.append(h('div', { class: 'small muted' }, 'No presets saved yet.'));
  for (const s of used) list.append(h('div', { class: 'preset' }, h('span', {}, s.name || `Slot ${s.slot + 1}`),
    h('button', { class: 'ghost sm', onclick: async () => { await client.presetRecall(s.slot); await client.refreshAll(); P.refreshAll(); toast(`Recalled ${s.name}`); } }, 'Recall'),
    h('button', { class: 'ghost sm', 'aria-label': 'Delete preset', onclick: async () => { await client.presetDelete(s.slot); refreshPresets(); } }, '✕')));
}

function buildRemote() {
  const def = (() => { try { return localStorage.getItem('infono.sim.relay') ?? `ws://${location.hostname || 'localhost'}:8787`; } catch { return 'ws://localhost:8787'; } })();
  const url = h('input', { type: 'text', value: def, id: 'relay-url', 'aria-label': 'Relay address' });
  const out = h('div', { id: 'remote-state', class: 'remote-state' });
  const body = h('div', {},
    h('p', { class: 'small muted' }, 'Control this simulation from the Infono app on your phone over your local network. Start the relay on this computer: node tools/relay/infono-relay.mjs'),
    h('div', { class: 'row' }, url, h('button', { class: 'pill-btn', id: 'remote-btn', onclick: () => {
      if (remote.state.status === 'off' || remote.state.status === 'error') { try { localStorage.setItem('infono.sim.relay', url.value); } catch { /* */ } remote.start(url.value); } else remote.stop();
    } }, 'Go online')), out);
  return details('Remote control from phone', body, false, 'remote-card');
}

function renderRemote(s: RemoteBridge['state']) {
  const out = $('#remote-state'); if (!out) return;
  $('#remote-btn').textContent = s.status === 'off' || s.status === 'error' ? 'Go online' : 'Stop';
  out.innerHTML = '';
  if (s.status === 'online' || s.status === 'connecting') out.append(h('div', { class: 'pair' }, h('div', {}, h('span', { class: 'k' }, 'Room'), h('b', {}, s.room)), h('div', {}, h('span', { class: 'k' }, 'PIN'), h('b', {}, s.pin)),
    h('div', {}, h('span', { class: 'k' }, 'Status'), h('b', {}, s.status === 'online' ? `Online · ${s.clients} connected` : 'Connecting…'))));
  if (s.status === 'error') out.append(h('p', { class: 'small warn-text' }, s.error ?? 'Relay error'));
}

function buildPhysical(panel: HTMLElement) {
  const uuid = '7e1f0001-1f0b-4c6e-9e21-1f0b0a5e0001';
  const result = h('p', { class: 'small', id: 'ble-result' }, 'No physical Infono headphones exist yet. This mode is reserved for them.');
  panel.append(h('div', { class: 'card physical-only', id: 'physical-card' },
    h('h3', {}, 'Physical device'),
    h('p', { class: 'small muted' }, `Scans for Bluetooth LE devices advertising the Infono control service (placeholder UUID ${uuid}, to be replaced once the chipset is chosen). It never pretends to connect.`),
    h('button', { class: 'primary', onclick: async () => {
      const bt = (navigator as Navigator & { bluetooth?: { requestDevice(o: unknown): Promise<{ name?: string }> } }).bluetooth;
      if (!bt) { result.textContent = 'Web Bluetooth is not available in this browser (try Chrome on desktop or Android). Physical connection will be handled by the companion app.'; return; }
      try {
        const d = await bt.requestDevice({ filters: [{ services: [uuid] }] });
        result.textContent = `Found “${d.name ?? 'unknown'}”, but no Infono firmware protocol is implemented on any hardware yet — not connecting.`;
      } catch { result.textContent = 'No compatible Infono headphones were found.'; }
    } }, 'Scan for Infono headphones'), result,
    h('ul', { class: 'small muted' }, h('li', {}, 'Planned: discovery, pairing, identification, controls, settings sync, battery, firmware info and updates (when supported by the selected hardware).'))));
}

// ====================================================================== engineering
function buildEngineering() {
  const eng = $('#eng');
  eng.innerHTML = '';
  const card = (title: string, ...kids: (HTMLElement | null)[]) => h('div', { class: 'card eng-card' }, h('h3', {}, title), ...kids);
  // system
  const sys = h('div', { class: 'kv', id: 'sys-kv' });
  // drivers
  const drv = h('div', { class: 'drivers', id: 'drv-meters' }, ...DRIVERS.map((d) => h('div', { class: `drv ${d.channel}`, 'data-d': d.index },
    h('span', { class: 'idx' }, String(d.index)), h('span', { class: 'name' }, `${d.side} ${d.channel === 'env' ? 'ENV' : 'MUS'} ${d.band}`),
    h('div', { class: 'bar' }, h('i', { class: 'rms' }), h('i', { class: 'pk' })), h('span', { class: 'db' }, '-∞'), h('span', { class: 'clip' }, '0'),
    h('button', { class: 'mini', 'data-act': 'mute', 'aria-label': `Mute driver ${d.index}` }, 'M'), h('button', { class: 'mini', 'data-act': 'solo', 'aria-label': `Solo driver ${d.index}` }, 'S'))));
  drv.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return;
    const d = +(b.closest('.drv') as HTMLElement).dataset.d!;
    const name = `${driverPrefix(d)}_${b.dataset.act === 'mute' ? 'MUTE' : 'SOLO'}` as ParamName;
    P.set(name, P.get(name) >= 0.5 ? 0 : 1);
  });
  DRIVERS.forEach((d) => {
    P.watch(`${driverPrefix(d.index)}_MUTE` as ParamName, (v) => drv.querySelector(`[data-d="${d.index}"] [data-act=mute]`)?.classList.toggle('on', v >= 0.5));
    P.watch(`${driverPrefix(d.index)}_SOLO` as ParamName, (v) => drv.querySelector(`[data-d="${d.index}"] [data-act=solo]`)?.classList.toggle('on', v >= 0.5));
  });
  // scope
  const tapNames: [number, string][] = [[TapSource.ENV_IN, 'Env input'], [TapSource.ENV_PRE_PITCH, 'Env pre-pitch'], [TapSource.ENV_POST_PITCH, 'Env post-pitch'], [TapSource.ENV_OUT, 'Env output'],
    [TapSource.MUS_IN, 'Music input'], [TapSource.MUS_PRE_PITCH, 'Music pre-pitch'], [TapSource.MUS_POST_PITCH, 'Music post-pitch'], [TapSource.MUS_OUT, 'Music output'],
    [TapSource.MON_L, 'Monitor L'], [TapSource.MON_R, 'Monitor R'], ...DRIVERS.map((d) => [TapSource.DRIVER_0 + d.index, `Driver ${d.index} ${d.side} ${d.channel} ${d.band}`] as [number, string])];
  const tapSel = (which: 'A' | 'B') => { const s = h('select', { 'aria-label': `Scope trace ${which}` }, ...tapNames.map(([v, l]) => h('option', { value: v }, l))); s.value = String(which === 'A' ? state.scopeA : state.scopeB);
    s.addEventListener('change', () => { if (which === 'A') state.scopeA = +s.value; else state.scopeB = +s.value; updateTapWants(); }); return s; };
  const scope = card('Waveform & spectrum (firmware taps)', h('div', { class: 'row' }, h('span', { class: 'lg a' }, 'A'), tapSel('A'), h('span', { class: 'lg b' }, 'B'), tapSel('B')),
    cv2('scope-wave'), cv2('scope-fft', 'tall'));
  // dynamics
  const dyn = h('div', { class: 'kv', id: 'dyn-kv' });
  // crossover + driver params
  const xo = h('div', { class: 'xo' },
    h('div', {}, h('h4', {}, 'Environmental crossover'), P.slider('XO_ENV_LOW_FREQ', 'Low / mid', fmtHz), P.slider('XO_ENV_HIGH_FREQ', 'Mid / high', fmtHz), P.select('XO_ENV_SLOPE', 'Slope', ['LR2 12 dB/oct', 'LR4 24 dB/oct']), P.toggle('XO_ENV_PHASE_COMP', 'Phase compensation')),
    h('div', {}, h('h4', {}, 'Music crossover'), P.slider('XO_MUS_LOW_FREQ', 'Low / mid', fmtHz), P.slider('XO_MUS_HIGH_FREQ', 'Mid / high', fmtHz), P.select('XO_MUS_SLOPE', 'Slope', ['LR2 12 dB/oct', 'LR4 24 dB/oct']), P.toggle('XO_MUS_PHASE_COMP', 'Phase compensation')));
  const drvSel = h('select', { 'aria-label': 'Driver' }, ...DRIVERS.map((d) => h('option', { value: d.index }, `${d.index} · ${d.label}`)));
  const drvParams = h('div', { id: 'drv-params' });
  const renderDrv = () => {
    const pre = driverPrefix(state.engDriver);
    drvParams.innerHTML = '';
    drvParams.append(P.slider(`${pre}_GAIN` as ParamName, 'Gain', fmtDb), P.slider(`${pre}_DELAY` as ParamName, 'Delay', (v) => `${Math.round(v)} µs`),
      P.toggle(`${pre}_POLARITY` as ParamName, 'Invert polarity'), P.slider(`${pre}_PHASE_FREQ` as ParamName, 'Phase allpass (0 = off)', (v) => (v < 10 ? 'Off' : fmtHz(v))), P.slider(`${pre}_LIMIT` as ParamName, 'Limiter ceiling', fmtDb));
  };
  drvSel.addEventListener('change', () => { state.engDriver = +drvSel.value; renderDrv(); });
  renderDrv();
  // protocol
  const log = h('div', { class: 'proto-log', id: 'proto-log' }, ...state.proto.slice(-200).reverse().map((e) => h('div', { class: `pl ${e.dir}` }, h('span', { class: 'ts' }, new Date(e.t).toLocaleTimeString()), h('span', { class: 'dir' }, `${e.dir === 'tx' ? '→' : '←'} s${e.s}`), h('span', {}, e.text))));
  // self test
  const stOut = h('div', { id: 'selftest-out' }, h('p', { class: 'small muted' }, 'Runs the firmware’s measurement suite (same code as the native CI tests) on a separate firmware instance in a Web Worker.'));
  eng.append(
    card('System', sys),
    card('Twelve driver outputs', h('p', { class: 'small muted' }, 'Bars: RMS (solid) and peak (line), dBFS, per driver signal computed by the firmware. M = mute, S = solo. Clip = samples ≥ 0 dBFS before the driver limiter.'), drv),
    scope,
    card('Dynamics & safety', dyn),
    card('Crossovers', xo),
    card('Driver configuration', h('div', { class: 'row' }, drvSel), drvParams, h('p', { class: 'small muted' }, 'Changes apply live without recompiling — they are firmware parameters, persisted like any setting.')),
    card('Protocol inspector', h('div', { class: 'row' }, h('button', { class: 'ghost sm', onclick: (e: Event) => { state.protoPaused = !state.protoPaused; (e.target as HTMLElement).textContent = state.protoPaused ? 'Resume' : 'Pause'; } }, 'Pause'),
      h('button', { class: 'ghost sm', onclick: () => { state.proto = []; log.innerHTML = ''; } }, 'Clear'), h('span', { class: 'small muted' }, 'All sessions · telemetry frames hidden')), log),
    card('Automated firmware tests', h('div', { class: 'row' }, h('button', { class: 'primary', id: 'selftest-btn', onclick: runSelfTest }, 'Run self-test'), h('button', { class: 'ghost', onclick: exportDiagnostics }, 'Export diagnostics (JSON)'), h('button', { class: 'ghost', onclick: exportCsv }, 'Export meter log (CSV)'), h('button', { class: 'ghost', onclick: exportSettings }, 'Export settings')), stOut),
  );
}
function cv2(key: string, cls = '') { const c = h('canvas', { class: `viz ${cls}`, 'data-viz': key }); fxCanvases[key] = c; return c; }
function driverPrefix(d: number) { return PARAMS.find((p) => p.group === 'driver' && p.name.startsWith(`DRV${d}_`))!.name.replace(/_GAIN$/, ''); }

async function runSelfTest() {
  const btn = $('#selftest-btn') as HTMLButtonElement; btn.disabled = true; btn.textContent = 'Running…';
  const out = $('#selftest-out'); out.innerHTML = '<p class="small muted">Running ~58 measurements…</p>';
  try {
    const module = await WebAssembly.compile(wasmBytes as Uint8Array<ArrayBuffer>);
    const workerSrc = (globalThis as { __SELFTEST_WORKER__?: string }).__SELFTEST_WORKER__;
    const w = workerSrc ? new Worker(URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' }))) : new Worker('selftest-worker.js');
    const res = await new Promise<{ ok: boolean; results?: NonNullable<typeof state.selftest>['results']; ms?: number; version?: string; error?: string }>((r) => { w.onmessage = (e) => r(e.data); w.postMessage({ module }); });
    w.terminate();
    if (!res.ok) throw new Error(res.error);
    state.selftest = { results: res.results!, ms: res.ms!, version: res.version! };
    const pass = res.results!.filter((r) => r.passed).length;
    out.innerHTML = '';
    out.append(h('div', { class: `st-summary ${pass === res.results!.length ? 'ok' : 'bad'}` }, `${pass} / ${res.results!.length} passed · firmware ${res.version} · ${(res.ms! / 1000).toFixed(1)} s`),
      h('table', { class: 'st' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Measurement'), h('th', {}, 'Measured'), h('th', {}, 'Acceptance'))),
        h('tbody', {}, ...res.results!.map((r) => h('tr', { class: r.passed ? 'p' : 'f' }, h('td', {}, r.passed ? '✓' : '✗'), h('td', {}, r.name),
          h('td', { class: 'num' }, `${fmtNum(r.measured)} ${r.unit}`), h('td', { class: 'num' }, `${fmtNum(r.lo)} … ${fmtNum(r.hi)}`))))));
  } catch (e) { out.innerHTML = ''; out.append(h('p', { class: 'warn-text' }, `Self-test could not run: ${(e as Error).message}`)); }
  btn.disabled = false; btn.textContent = 'Run self-test';
}
const fmtNum = (v: number) => (Math.abs(v) >= 1000 || v === 0 ? String(+v.toFixed(2)) : String(+v.toPrecision(4)));

function diagnostics() {
  const t = host.lastTelemetry;
  return {
    generated: new Date().toISOString(), firmware: host.version, protocol: PROTOCOL_VERSION, sampleRate: host.sampleRate,
    userAgent: navigator.userAgent,
    note: 'Host measurements are for this browser/device and do not predict headphone chipset load.',
    params: Object.fromEntries(PARAMS.map((p) => [p.name, client.get(p.id)])),
    telemetry: t?.tel ?? null, hostPerformance: t?.perf ?? null, selfTest: state.selftest, protocolLog: state.proto.slice(-200),
  };
}
function exportDiagnostics() { download(`infono-diagnostics-${Date.now()}.json`, JSON.stringify(diagnostics(), null, 2)); }
function exportSettings() { download('infono-settings.json', JSON.stringify({ firmware: host.version, params: diagnostics().params }, null, 2)); }
function exportCsv() {
  const head = ['t_ms', ...DRIVERS.map((d) => `drv${d.index}_rms_db`), 'env_in_rms_db', 'mus_in_rms_db', 'host_avg_ms', 'host_max_ms'];
  download('infono-meters.csv', [head.join(','), ...state.meterHistory.map((r) => r.map((v) => (Number.isFinite(v) ? +v.toFixed(3) : '')).join(','))].join('\n'), 'text/csv');
}

// ====================================================================== behaviour
function setMode(m: AppMode) {
  state.mode = m;
  document.body.dataset.mode = m;
  setModeButtons();
  if (m === 'engineering' && !$('#eng').children.length) buildEngineering();
  updateTapWants();
  window.dispatchEvent(new Event('resize'));
}
function setModeButtons() { document.querySelectorAll('.modes button').forEach((b) => b.setAttribute('aria-selected', String((b as HTMLElement).dataset.mode === state.mode))); document.body.dataset.mode = state.mode; }
function setView(v: ViewMode) {
  renderer?.setMode(v);
  if (v === 'exploded') renderer?.setExplode(+($('#explode-ctl input') as HTMLInputElement).value);
  document.body.dataset.view = v;
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-selected', String((b as HTMLElement).dataset.view === v)));
}
function setFinish(f: 'white' | 'black') { if (renderer) renderer.finish = f; document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s.classList.contains(f))); }
function toggleTheme() {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = state.theme;
  $('#theme-btn').innerHTML = state.theme === 'dark' ? ICON.sun : ICON.moon;
  try { localStorage.setItem('infono.sim.theme', state.theme); } catch { /* */ }
}
async function toggleEmergency() {
  if (!P) return;
  const on = P.get('MON_EMERGENCY_MUTE') < 0.5;
  await P.set('MON_EMERGENCY_MUTE', on ? 1 : 0);
  if (on) toast('Emergency mute engaged — all output silenced by the firmware', 'warn');
}
async function ensureStarted() { if (!state.started) await startAudio(); }
async function startAudio() {
  try { await host.resume(); } catch (e) { toast(`Audio could not start: ${(e as Error).message}`, 'error'); return; }
  state.started = host.running;
  document.body.classList.toggle('audio-on', state.started);
  refreshDevices();
}
async function toggleMic(forceRestart?: boolean) {
  await ensureStarted();
  if (sources.micOn && forceRestart !== true) { sources.disableMic(); return; }
  try { await sources.enableMic(($('#mic-select') as HTMLSelectElement).value || undefined); refreshDevices(); }
  catch (e) { toast(sources.micPermission === 'denied' ? 'Microphone permission was denied. Allow it in your browser’s site settings.' : `Microphone unavailable: ${(e as Error).message}`, 'error'); }
}
async function captureSystem() {
  await ensureStarted();
  try { await sources.captureSystemAudio(); toast('Capturing shared audio into the music channel'); }
  catch (e) { toast((e as Error).message, 'warn'); }
}
async function startScene(id: string) {
  await ensureStarted();
  const sc = SCENES.find((s) => s.id === id)!;
  if (sc.params.length) await P.setMany(sc.params);
  if (id === 'custom') { sources.stopScene(); if (!sources.micOn) await toggleMic(); if (sources.music === 'none') $('#file-in').click(); }
  else await sources.startScene(id);
  $('#scene-blurb').textContent = sc.blurb;
  document.querySelectorAll('.scene').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.scene === id));
}
async function refreshDevices() {
  const { inputs, outputs } = await sources.devices();
  const mic = $('#mic-select') as HTMLSelectElement, out = $('#out-select') as HTMLSelectElement;
  const cur = mic.value, curO = out.value;
  mic.innerHTML = ''; mic.append(h('option', { value: '' }, 'Default microphone'), ...inputs.filter((d) => d.deviceId && d.deviceId !== 'default').map((d, i) => h('option', { value: d.deviceId }, d.label || `Microphone ${i + 1}`)));
  mic.value = cur;
  out.innerHTML = ''; out.append(h('option', { value: 'default' }, 'Default output'), ...outputs.filter((d) => d.deviceId && d.deviceId !== 'default').map((d, i) => h('option', { value: d.deviceId }, d.label || `Output ${i + 1}`)));
  out.value = curO || 'default';
  if (!('setSinkId' in AudioContext.prototype)) $('#out-note').textContent = 'This browser plays through the system output device. Choose wired headphones there.';
}
function renderSources() {
  const micBtn = $('#mic-btn');
  micBtn?.classList.toggle('on', sources.micOn);
  if (micBtn) micBtn.querySelector('.txt')!.textContent = sources.micOn ? 'Microphone on' : 'Use microphone';
  const st = $('#mic-status');
  if (st) st.textContent = sources.micOn ? `Capturing “${sources.micLabel}” — processed locally only.` : sources.micPermission === 'denied' ? 'Microphone permission denied.' : 'Microphone off. Audio never leaves this device.';
  const np = $('#np-text');
  if (np) np.textContent = sources.music === 'file' ? `${sources.file?.playing ? 'Playing' : 'Paused'} · ${sources.file?.name}` : sources.music === 'scene' ? 'Playing · Infono demo loop (generated)' : sources.music === 'system' ? 'Capturing shared tab / system audio' : sources.file ? `Paused · ${sources.file.name}` : 'Nothing playing';
  const pb = $('#play-btn'); if (pb) pb.innerHTML = sources.file?.playing ? ICON.pause : ICON.play;
  document.body.classList.toggle('mic-on', sources.micOn);
}

// ====================================================================== 3D interaction
function setupStage() {
  const canvas = $('#gl') as HTMLCanvasElement;
  try { renderer = new HeadphoneRenderer(canvas); }
  catch (e) { $('#stage').append(h('div', { class: 'gl-error' }, `3D view unavailable: ${(e as Error).message}`)); return; }
  renderer.onFrame = drawLabels;
  setView('exterior'); setFinish('white');
  const pointers = new Map<number, { x: number; y: number }>();
  let drag: null | { kind: 'orbit' | 'pan' | 'dial'; side?: 0 | 1; x: number; y: number; acc: number; moved: number; t: number; startPart: number | null } = null;
  let pinch = 0;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); drag = null; return; }
    const r = canvas.getBoundingClientRect();
    const id = renderer!.pick(e.clientX - r.left, e.clientY - r.top);
    const part = id ? renderer!.parts.find((p) => p.id === id) : undefined;
    const dialSide = part?.dialSide ?? (part?.decal === 'icon-env' ? 0 : part?.decal === 'icon-music' ? 1 : undefined);
    drag = { kind: dialSide !== undefined ? 'dial' : e.button === 2 || e.shiftKey ? 'pan' : 'orbit', side: dialSide as 0 | 1 | undefined, x: e.clientX, y: e.clientY, acc: 0, moved: 0, t: performance.now(), startPart: id };
  });
  canvas.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (prev) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) renderer!.zoom(pinch / d); pinch = d;
      if (prev) renderer!.pan((e.clientX - prev.x) / 2, (e.clientY - prev.y) / 2);
      return;
    }
    if (!drag) {
      const r = canvas.getBoundingClientRect();
      if (e.pointerType === 'mouse') { const id = renderer!.pick(e.clientX - r.left, e.clientY - r.top); renderer!.hovered = id; canvas.style.cursor = renderer!.parts.find((p) => p.id === id)?.dialSide !== undefined ? 'grab' : 'default'; }
      return;
    }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    if (drag.kind === 'orbit') renderer!.orbit(dx, dy);
    else if (drag.kind === 'pan') renderer!.pan(dx, dy);
    else if (drag.kind === 'dial' && client) {
      drag.acc += -dy + dx * 0.5;   // up / right = clockwise
      const det = Math.trunc(drag.acc / 16);
      if (det) { drag.acc -= det * 16; client.dialRotate(drag.side!, det).catch(() => {}); }
    }
    drag.x = e.clientX; drag.y = e.clientY;
  });
  const end = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    if (!drag) return;
    const tap = drag.moved < 6 && performance.now() - drag.t < 400;
    if (tap && drag.kind === 'dial' && client) client.dialPress(drag.side!).catch(() => {});
    if (tap && drag.kind !== 'dial') select(drag.startPart);
    if (tap && drag.kind === 'dial') select(drag.startPart);
    drag = null;
  };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); renderer!.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  if (!(new URLSearchParams(location.search).has('still'))) renderer.start();
}

function select(id: number | null) {
  if (!renderer) return;
  renderer.selected = id;
  const card = $('#info-card');
  const p = renderer.parts.find((x) => x.id === id);
  if (!p) { card.classList.remove('show'); return; }
  card.innerHTML = '';
  const live = p.driverIndex !== undefined ? h('div', { class: 'live', 'data-live-driver': p.driverIndex }) : null;
  card.append(h('div', { class: 'k' }, p.internal ? 'Internal component · conceptual placement' : 'Exterior'), h('h4', {}, p.name), h('p', {}, p.description), live ?? '',
    h('button', { class: 'ghost sm', onclick: () => select(null) }, 'Close'));
  card.classList.add('show');
}

const LABEL_KEYS = ['headband', 'cup-L', 'cup-R', 'cushion-L', 'dial-L', 'dial-R', 'pcb-R', 'dsp', 'battery', 'mic-L-0', 'mic-R-0', 'usb', 'encoder-L', 'amp-R-0', 'wire', 'yoke-R', 'baffle-L'];
let labelEls: Map<string, HTMLElement> | null = null;
function drawLabels() {
  if (!renderer) return;
  const host = $('#labels');
  const mode = renderer.mode, eng = state.mode === 'engineering';
  if (!labelEls) {
    labelEls = new Map();
    for (const p of renderer.parts) {
      if (!LABEL_KEYS.includes(p.key) && p.driverIndex === undefined) continue;
      const el = h('div', { class: `lbl3d ${p.driverIndex !== undefined ? 'd3 ' + (p.driverIndex < 6 ? 'env' : 'mus') : ''}` }, p.driverIndex !== undefined ? String(p.driverIndex) : p.name.replace(/^(Left|Right) /, (m) => m));
      host.append(el); labelEls.set(p.key, el);
    }
  }
  for (const p of renderer.parts) {
    const el = labelEls.get(p.key); if (!el) continue;
    const isDrv = p.driverIndex !== undefined;
    const show = mode === 'exploded' ? (!isDrv || eng) : (mode === 'xray' || mode === 'signal') ? (isDrv ? true : eng && p.internal) : false;
    if (!show) { el.style.display = 'none'; continue; }
    const s = renderer.project(renderer.partWorldCenter(p));
    if (!s.visible) { el.style.display = 'none'; continue; }
    el.style.display = '';
    el.style.transform = `translate(${s.x}px, ${s.y}px)`;
  }
}

// ====================================================================== live updates
let lastTel: RawTelemetry | null = null;
function onTelemetry(m: TelemetryMsg) {
  const t = m.tel; if (!t) return;
  lastTel = t;
  if (renderer) {
    renderer.live = {
      drivers: t.drivers.map((d, i) => { const clip = d.clipCount > state.lastClip[i]; state.lastClip[i] = d.clipCount; return { rms: d.rms, peak: d.peak, audible: d.audible, clip }; }),
      envActive: t.channels[0].inRms, musActive: t.channels[1].inRms,
      envMuted: P.get('ENV_MUTE') >= 0.5, musMuted: P.get('MUS_MUTE') >= 0.5, anc: P.get('ANC_ENABLE') >= 0.5,
      ancAttenDb: t.ancModelAttenDb[1],
      dialAngle: [(P.get('ENV_VOLUME') / 100) * Math.PI * 1.6, (P.get('MUS_VOLUME') / 100) * Math.PI * 1.6],
      warning: (t.flags & TelemetryFlag.FEEDBACK_TRIP) !== 0,
    };
  }
  state.meterHistory.push([performance.now(), ...t.drivers.map((d) => toDb(d.rms)), toDb(t.channels[0].inRms), toDb(t.channels[1].inRms), m.perf.avgMs, m.perf.maxMs]);
  if (state.meterHistory.length > 1800) state.meterHistory.shift();
}

function uiTick() {
  const t = lastTel, perf = host.lastTelemetry?.perf;
  // status pill
  const st = $('#status-text');
  if (st) {
    const em = P && P.get('MON_EMERGENCY_MUTE') >= 0.5;
    st.textContent = !client ? 'Starting firmware…' : em ? 'Emergency mute' : !state.started ? `Virtual device · firmware ${host.version} · tap Start` : `Virtual device · firmware ${host.version} · ${(host.sampleRate / 1000).toFixed(1)} kHz`;
    $('#status-pill').className = `status-pill ${em ? 'em' : state.started ? 'ok' : ''}`;
    $('#emergency').classList.toggle('on', !!em);
  }
  if (sources) {
    const lvl = sources.micLevel();
    document.querySelectorAll('.mic-dot').forEach((d) => (d as HTMLElement).style.setProperty('--l', String(Math.min(1, lvl * 8))));
    if (sources.file && $('#seek') && document.activeElement !== $('#seek')) ($('#seek') as HTMLInputElement).value = String((sources.filePosition() / sources.file.buffer.duration) * 1000);
  }
  if (t) {
    for (const side of [0, 1]) {
      const i = $(`#dial-${side} .meter i`); if (i) i.style.width = `${Math.max(0, Math.min(100, (toDb(t.channels[side].outRms) + 60) * 1.67))}%`;
    }
    // driver live in info card
    const ld = document.querySelector('[data-live-driver]') as HTMLElement | null;
    if (ld) { const d = t.drivers[+ld.dataset.liveDriver!]; ld.innerHTML = `<b>${toDb(d.rms).toFixed(1)}</b> dBFS RMS · peak ${toDb(d.peak).toFixed(1)} · clips ${d.clipCount} · ${d.audible ? 'active' : 'muted'}`; }
    // fx states
    const gm = $('#gate-meter');
    if (gm) {
      const c = state.fxChannel === 'ENV' ? 0 : 1, thr = P.get(ch('GATE_THRESHOLD'));
      (gm.querySelector('.lvl') as HTMLElement).style.width = `${Math.max(0, (toDb(t.channels[c].inRms) + 90) / 0.9)}%`;
      (gm.querySelector('.thr') as HTMLElement).style.left = `${(thr + 90) / 0.9}%`;
      const open = P.get(ch('GATE_ENABLE')) < 0.5 || t.channels[c].gateOpen;
      const pill = $('#gate-pill'); pill.textContent = P.get(ch('GATE_ENABLE')) < 0.5 ? 'Bypassed' : open ? `Open · ${(t.channels[c].gateGain * 100).toFixed(0)}%` : 'Closed — attenuating'; pill.className = `pill ${open ? 'open' : 'closed'}`;
    }
    const gr = $('#gr-meter');
    if (gr) { const c = state.fxChannel === 'ENV' ? 0 : 1, v = t.channels[c].compGrDb; (gr.querySelector('i') as HTMLElement).style.width = `${Math.min(100, -v * 4)}%`; gr.querySelector('span')!.textContent = `Gain reduction ${v.toFixed(1)} dB`; }
    const bb = $('#bal-bars');
    if (bb) {
      const base = state.fxChannel === 'ENV' ? 0 : 6;
      const l = Math.hypot(t.drivers[base].rms, t.drivers[base + 1].rms, t.drivers[base + 2].rms), r = Math.hypot(t.drivers[base + 3].rms, t.drivers[base + 4].rms, t.drivers[base + 5].rms);
      const bars = bb.querySelectorAll('i'); (bars[0] as HTMLElement).style.width = `${Math.max(0, (toDb(l) + 60) * 1.67)}%`; (bars[1] as HTMLElement).style.width = `${Math.max(0, (toDb(r) + 60) * 1.67)}%`;
    }
    drawReverb(); drawAnc(t);
    if (state.mode === 'engineering') updateEngineering(t, perf);
  }
  requestTaps();
}

function drawReverb() {
  const c = fxCanvases.reverb; if (!c || !c.isConnected || !c.closest('details[open]')) return;
  const g = c.getContext('2d')!, dpr = Math.min(2, devicePixelRatio), w = (c.width = c.clientWidth * dpr), hh = (c.height = c.clientHeight * dpr);
  const decay = P.get(ch('REVERB_DECAY')), mix = P.get(ch('REVERB_MIX')) / 100, on = P.get(ch('REVERB_ENABLE')) >= 0.5;
  g.clearRect(0, 0, w, hh);
  const span = Math.max(2, decay * 1.3);
  g.fillStyle = on ? 'rgba(122,107,255,.35)' : 'rgba(128,128,128,.2)';
  g.beginPath(); g.moveTo(0, hh);
  for (let x = 0; x <= w; x += 2) { const tt = (x / w) * span; const db = (-60 * tt) / decay; const y = hh - ((Math.max(-60, db) + 60) / 60) * hh * (0.25 + 0.75 * mix); g.lineTo(x, y); }
  g.lineTo(w, hh); g.fill();
  g.fillStyle = 'rgba(160,160,170,.9)'; g.font = `${11 * dpr}px system-ui`; g.fillText(`RT60 ${decay.toFixed(1)} s · energy decay (−60 dB at ${decay.toFixed(1)} s)`, 8 * dpr, 16 * dpr);
}

function drawAnc(t: RawTelemetry) {
  const card = $('#anc-card'); if (!card || renderer?.mode !== 'signal') return;
  const c = $('#anc-canvas') as HTMLCanvasElement; const g = c.getContext('2d')!; const dpr = Math.min(2, devicePixelRatio);
  const w = (c.width = c.clientWidth * dpr), hh = (c.height = c.clientHeight * dpr);
  g.clearRect(0, 0, w, hh);
  const on = P.get('ANC_ENABLE') >= 0.5, res = Math.pow(10, t.ancModelAttenDb[0] / 20), time = performance.now() / 1000;
  const wave = (f: (x: number) => number, col: string, lw = 1.5) => { g.strokeStyle = col; g.lineWidth = lw * dpr; g.beginPath(); for (let x = 0; x <= w; x += 2) { const y = hh / 2 - f(x / w) * hh * 0.38; x ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); };
  const noise = (u: number) => Math.sin(u * 14 + time * 5) * 0.7 + Math.sin(u * 31 + time * 9) * 0.3;
  wave(noise, 'rgba(160,160,170,.7)');
  if (on) { wave((u) => -noise(u) * (1 - res * 0.0) * 0.98, 'rgba(255,199,51,.9)'); wave((u) => noise(u) * res, 'rgba(255,32,56,.95)', 2.2); }
  $('#anc-text').innerHTML = on ? `Grey: outside noise · amber: anti-noise · red: modelled residual<br>Model: ${t.ancModelAttenDb.map((v, i) => `${['100 Hz', '500 Hz', '2 kHz'][i]} ${v.toFixed(1)} dB`).join(' · ')} — <b>not a measurement</b>` : 'ANC off — no anti-noise in the model.';
}

// taps: collect what visible panels need (max 4 slots)
function updateTapWants() {
  const w = new Set<string>();
  const open = (id: string) => !!document.querySelector(`#fx-${id}[open]`) && !!document.querySelector('#fx-card[open]');
  const c = state.fxChannel === 'ENV' ? 'ENV' : 'MUS';
  if (open('eq')) w.add(`${c}_OUT`);
  if (open('pitch')) { w.add(`${c}_PRE_PITCH`); w.add(`${c}_POST_PITCH`); }
  if (open('comp')) { w.add(`${c}_IN`); w.add(`${c}_OUT`); }
  if (state.mode === 'engineering') { w.add(`#${state.scopeA}`); w.add(`#${state.scopeB}`); }
  state.tapsWanted = w;
}
let tapBusy = false;
async function requestTaps() {
  if (tapBusy || !state.tapsWanted.size || !state.started) return;
  const srcOf = (k: string) => (k.startsWith('#') ? +k.slice(1) : (TapSource as Record<string, number>)[k]);
  const keys = [...state.tapsWanted].slice(0, 4);
  tapBusy = true;
  const data = await host.readTaps(keys.map(srcOf), 2048);
  tapBusy = false;
  const get = (k: string) => data[keys.indexOf(k)] ?? null;
  const sr = host.sampleRate, c = state.fxChannel === 'ENV' ? 'ENV' : 'MUS';
  const col = state.fxChannel === 'ENV' ? 'rgba(31,217,184,.95)' : 'rgba(122,107,255,.95)';
  if (fxCanvases.eq?.isConnected && get(`${c}_OUT`)) {
    const gains = EQ_FREQUENCIES.map((_, i) => P.get(ch(`EQ_GAIN_${['31', '62', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'][i]}`)));
    drawSpectrum(fxCanvases.eq, [{ db: spectrumDb(get(`${c}_OUT`)!), color: col.replace('.95', '.35'), fill: true }], sr, { markers: P.get(ch('EQ_ENABLE')) >= 0.5 ? EQ_FREQUENCIES.filter((_, i) => Math.abs(gains[i]) > 0.1) as unknown as number[] : [] });
  }
  if (fxCanvases.pitch?.isConnected && get(`${c}_PRE_PITCH`)) {
    const a = spectrumDb(get(`${c}_PRE_PITCH`)!), b = spectrumDb(get(`${c}_POST_PITCH`)!);
    drawSpectrum(fxCanvases.pitch, [{ db: a, color: 'rgba(150,150,160,.8)' }, { db: b, color: col }], sr);
    const peak = (s: Float32Array) => { let bi = 1; for (let i = 2; i < s.length; i++) if (s[i] > s[bi]) bi = i; return { f: (bi * sr) / 2 / s.length, db: s[bi] }; };
    const pa = peak(a), pb = peak(b), st = P.get(ch('PITCH_SEMITONES'));
    $('#pitch-readout').textContent = pa.db > -70 ? `Dominant: ${pa.f.toFixed(0)} Hz → ${pb.f.toFixed(0)} Hz (measured, ±${(sr / 2048).toFixed(0)} Hz bins) · expected ×${Math.pow(2, st / 12).toFixed(3)}` : 'Play something to see the pitch change';
  }
  if (fxCanvases.comp?.isConnected && get(`${c}_IN`)) { drawWave(fxCanvases.comp, get(`${c}_IN`)!.subarray(-1024), 'rgba(150,150,160,.7)'); drawWave(fxCanvases.comp, get(`${c}_OUT`)!.subarray(-1024), col, { clear: false }); }
  if (state.mode === 'engineering' && fxCanvases['scope-wave']?.isConnected) {
    const A = get(`#${state.scopeA}`), B = get(`#${state.scopeB}`);
    drawWave(fxCanvases['scope-wave'], A?.subarray(-1024) ?? null, 'rgba(255,32,56,.9)');
    drawWave(fxCanvases['scope-wave'], B?.subarray(-1024) ?? null, 'rgba(31,217,184,.9)', { clear: false });
    drawSpectrum(fxCanvases['scope-fft'], [...(A ? [{ db: spectrumDb(A), color: 'rgba(255,32,56,.9)' }] : []), ...(B ? [{ db: spectrumDb(B), color: 'rgba(31,217,184,.9)' }] : [])], sr);
  }
}

function updateEngineering(t: RawTelemetry, perf?: TelemetryMsg['perf']) {
  const kv = (el: HTMLElement | null, rows: [string, string][]) => { if (!el) return; el.innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join(''); };
  const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  const flags = t.flags;
  kv($('#sys-kv'), [
    ['Firmware', host.version], ['Protocol', `v${PROTOCOL_VERSION}`], ['Sample rate', `${t.sampleRate} Hz`], ['Audio quantum', `${perf?.quantum ?? 128} frames (${perf?.budgetMs.toFixed(2)} ms budget)`],
    ['Context latency', `${((host.ctx.baseLatency + ((host.ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0)) * 1000).toFixed(1)} ms (browser)`],
    ['Algorithmic latency', `${t.latencyMs.toFixed(1)} ms (firmware)`],
    ['Host CPU (firmware, this browser)', perf ? `${perf.avgMs.toFixed(3)} ms avg / quantum · ${((perf.avgMs / perf.budgetMs) * 100).toFixed(1)}% of budget · ${perf.maxMs.toFixed(2)} ms max (1 s)` : '—'],
    ['Over-budget quanta', perf ? `${perf.totalOver} of ${perf.totalQuanta}` : '—'],
    ['Timer', perf?.highResTimer ? 'high resolution' : '1 ms resolution (browser limit in audio thread; averages remain unbiased)'],
    ['JS heap (main thread)', mem ? `${(mem.usedJSHeapSize / 1048576).toFixed(1)} MB` : 'not exposed by this browser'],
    ['Firmware instance', '≈ 0.8 MB static (96 kHz build)'],
    ['Inputs', `${host.lastTelemetry?.inputs.env ? 'env ✓' : 'env –'} · ${host.lastTelemetry?.inputs.music ? 'music ✓' : 'music –'}`],
    ['Connection', `local session 0${remote.state.clients ? ` · ${remote.state.clients} remote` : ''}${embedded ? ' · app bridge' : ''}`],
    ['Flags', [flags & 1 ? 'EMERGENCY' : '', flags & 2 ? 'FEEDBACK TRIP' : '', flags & 4 ? 'startup ramp' : '', flags & 8 ? 'live mic' : '', flags & 16 ? 'ANC' : '', flags & 32 ? 'conversation' : ''].filter(Boolean).join(' · ') || '—'],
    ['Note', 'Host figures do not predict headphone chipset load'],
  ]);
  kv($('#dyn-kv'), [
    ['Env in / out RMS', `${toDb(t.channels[0].inRms).toFixed(1)} / ${toDb(t.channels[0].outRms).toFixed(1)} dBFS`],
    ['Music in / out RMS', `${toDb(t.channels[1].inRms).toFixed(1)} / ${toDb(t.channels[1].outRms).toFixed(1)} dBFS`],
    ['Env gate', `${t.channels[0].gateOpen ? 'open' : 'closed'} · gain ${(t.channels[0].gateGain * 100).toFixed(0)}%`],
    ['Music gate', `${t.channels[1].gateOpen ? 'open' : 'closed'} · gain ${(t.channels[1].gateGain * 100).toFixed(0)}%`],
    ['Compressor GR env / music', `${t.channels[0].compGrDb.toFixed(1)} / ${t.channels[1].compGrDb.toFixed(1)} dB`],
    ['Channel limiter GR env / music', `${t.channels[0].limiterGrDb.toFixed(1)} / ${t.channels[1].limiterGrDb.toFixed(1)} dB`],
    ['Master limiter GR', `${Math.max(-60, t.masterGrDb).toFixed(1)} dB · ${t.masterLimitedSamples} limited samples`],
    ['Monitor peak L / R', `${toDb(t.monPeak[0]).toFixed(1)} / ${toDb(t.monPeak[1]).toFixed(1)} dBFS`],
    ['Pitch ratio env / music', `${t.channels[0].pitchRatio.toFixed(3)} / ${t.channels[1].pitchRatio.toFixed(3)}`],
    ['Background noise RMS', `${toDb(t.bgRms).toFixed(1)} dBFS`],
    ['ANC model (concept)', `${t.ancModelAttenDb.map((v) => v.toFixed(1)).join(' / ')} dB @100/500/2k`],
  ]);
  document.querySelectorAll('#drv-meters .drv').forEach((row) => {
    const d = t.drivers[+(row as HTMLElement).dataset.d!];
    const r = Math.max(0, (toDb(d.rms) + 72) / 0.72), p = Math.max(0, (toDb(d.peak) + 72) / 0.72);
    (row.querySelector('.rms') as HTMLElement).style.width = `${Math.min(100, r)}%`;
    (row.querySelector('.pk') as HTMLElement).style.left = `${Math.min(100, p)}%`;
    row.querySelector('.db')!.textContent = d.rms > 1e-6 ? toDb(d.rms).toFixed(1) : '-∞';
    row.querySelector('.clip')!.textContent = String(d.clipCount);
    row.classList.toggle('inactive', !d.audible);
    row.classList.toggle('clipping', d.clipCount > 0);
  });
}

function traceFrame(dir: 'tx' | 'rx', s: number, frame: Uint8Array) {
  if (state.protoPaused || frame[6] === 0x03 && frame[7] === 0x80) return;   // skip telemetry notifications
  const text = describeFrame(frame);
  state.proto.push({ t: Date.now(), dir, s, text });
  if (state.proto.length > 500) state.proto.shift();
  const log = $('#proto-log');
  if (log) {
    log.prepend(h('div', { class: `pl ${dir}` }, h('span', { class: 'ts' }, new Date().toLocaleTimeString()), h('span', { class: 'dir' }, `${dir === 'tx' ? '→' : '←'} s${s}`), h('span', {}, text)));
    while (log.children.length > 200) log.lastChild!.remove();
  }
}

// ====================================================================== boot
async function boot() {
  buildShell();
  setupStage();
  try {
    const inline = typeof __WASM_INLINE__ !== 'undefined' ? __WASM_INLINE__ : undefined;
    if (inline) { const r = atob(inline); wasmBytes = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) wasmBytes[i] = r.charCodeAt(i); }
    else wasmBytes = new Uint8Array(await (await fetch('infono.wasm')).arrayBuffer());
    const workletInline = typeof __WORKLET_INLINE__ !== 'undefined' ? __WORKLET_INLINE__ : undefined;
    const workletUrl = workletInline ? URL.createObjectURL(new Blob([workletInline], { type: 'text/javascript' })) : 'worklet.js';
    host.onTrace = traceFrame;
    host.onMedia = (cmd) => { if (cmd === 'playPause' && sources?.file) { sources.file.playing ? sources.pauseFile() : sources.playFile(); } toast(`Dial action: ${cmd}`); };
    await host.init(wasmBytes, workletUrl);
  } catch (e) {
    $('#boot').innerHTML = '';
    $('#boot').append(h('h3', {}, 'The firmware could not start'), h('p', { class: 'small' }, String((e as Error).message)), h('p', { class: 'small muted' }, 'Tap below to start audio (some browsers keep the audio engine asleep until you interact).'),
      h('button', { class: 'primary', onclick: async () => { await host.ctx?.resume(); location.reload(); } }, 'Start'));
    if (embedded) postToApp({ t: 'error', msg: String((e as Error).message) });
    // Retry automatically once the user interacts (audio thread wakes up).
    const retry = async () => { document.removeEventListener('pointerdown', retry); try { await host.ctx.resume(); } catch { /* */ } };
    document.addEventListener('pointerdown', retry);
    return;
  }
  client = host.client;
  P = new ParamBinder(client);
  P.onError = (e) => toast(e.message, 'error');
  sources = new Sources(host);
  sources.onChange = renderSources;
  remote = new RemoteBridge(host);
  remote.onChange = renderRemote;
  client.on('dial', (e) => { if (e.result === 'blocked') toast(`${e.side ? 'Music' : 'Environment'} dial is locked`, 'warn'); else if (e.kind === 'press') toast(`${e.side ? 'Music' : 'Environment'} dial · ${e.gesture} press → ${labelAction(DIAL_ACTIONS[e.action] ?? 'none')}`); });
  buildPanel();
  renderFx();
  refreshPresets();
  renderSources();
  host.onTelemetry(onTelemetry);
  setInterval(uiTick, 100);
  state.started = host.running;
  document.body.classList.toggle('audio-on', state.started);
  if (embedded) startEmbedBridge(host, {
    media: (cmd) => {
      if (cmd === 'playPause') { if (sources.file) { sources.file.playing ? sources.pauseFile() : sources.playFile(); } else if (sources.music === 'none') sources.playMusicLoop(); else sources.stopMusic(); }
      else if (sources.file) sources.playFile(cmd === 'next' ? 0 : Math.max(0, sources.filePosition() - 10));
      else sources.playMusicLoop();
    },
    view: (v) => setMode(v === 'engineering' ? 'engineering' : 'virtual'),
  });
  if (new URLSearchParams(location.search).get('mode') === 'engineering') setMode('engineering');
  navigator.mediaDevices?.addEventListener?.('devicechange', () => refreshDevices());
  refreshDevices();
  // Test / automation hooks
  (window as unknown as Record<string, unknown>).__infono = { host, client, P, sources, renderer, setView, setMode, startScene, state, PARAM_BY_ID, Cmd };
  document.body.classList.add('ready');
}

boot();

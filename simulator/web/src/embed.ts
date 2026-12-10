/**
 * Bridge for embedding the simulator in the companion app (react-native-webview).
 * page -> RN : JSON {t:'ready', version} | {t:'frame', b:<base64>} | {t:'error', msg}
 * RN -> page : JSON {t:'frame', b:<base64>} via window.InfonoBridge.receive(json) or 'message' events.
 * The app gets firmware session 2 (local, no authentication).
 */
import { b64, SimHost } from './host';

type RNWindow = Window & { ReactNativeWebView?: { postMessage(s: string): void }; InfonoBridge?: { receive(json: string): void } };

export const isEmbedded = () => !!(window as RNWindow).ReactNativeWebView || new URLSearchParams(location.search).has('embed');
export const embedOption = () => new URLSearchParams(location.search).get('embed') ?? '';

export function postToApp(msg: object) {
  const w = window as RNWindow;
  const s = JSON.stringify(msg);
  if (w.ReactNativeWebView) w.ReactNativeWebView.postMessage(s);
  else if (window.parent !== window) window.parent.postMessage(s, '*');
}

export interface EmbedHandlers { media?: (cmd: 'playPause' | 'next' | 'previous') => void; view?: (v: 'consumer' | 'engineering') => void }

export function startEmbedBridge(host: SimHost, handlers: EmbedHandlers = {}) {
  const tr = host.openSession(2, false);
  tr.onFrame((f) => postToApp({ t: 'frame', b: b64.enc(f) }));
  const receive = (raw: unknown) => {
    let m: { t?: string; b?: string; cmd?: string; view?: string } | null = null;
    try { m = typeof raw === 'string' ? JSON.parse(raw) : (raw as { t?: string }); } catch { return; }
    if (m?.t === 'frame' && typeof m.b === 'string') tr.send(b64.dec(m.b));
    else if (m?.t === 'media' && (m.cmd === 'playPause' || m.cmd === 'next' || m.cmd === 'previous')) handlers.media?.(m.cmd);
    else if (m?.t === 'view' && (m.view === 'consumer' || m.view === 'engineering')) handlers.view?.(m.view);
  };
  (window as RNWindow).InfonoBridge = { receive };
  const onMsg = (e: Event) => receive((e as MessageEvent).data);
  document.addEventListener('message', onMsg as EventListener);   // Android react-native-webview
  window.addEventListener('message', onMsg as EventListener);     // iOS / iframes
  postToApp({ t: 'ready', version: host.version });
}

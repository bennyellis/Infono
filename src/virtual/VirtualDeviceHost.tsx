/**
 * Hosts the embedded simulator page that runs the Infono firmware (WebAssembly) for
 * Virtual Device Mode. Mounted once at the root layout so the firmware and its audio keep
 * running while the user moves between screens; normally invisible (1x1 px), shown full
 * screen when a screen calls virtualBridge.present().
 */
import { X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { router } from 'expo-router';
import { useDeviceMode } from '../hardware/useDeviceMode';
import { colors, space, type } from '../theme/tokens';
import { virtualBridge } from './bridge';
import { SIMULATOR_HTML } from './simulatorHtml.generated';

// The page is our own bundled content; give it a secure (https) origin so getUserMedia works.
const BASE_URL = 'https://virtual.infono.app/';
const BEFORE_LOAD = `window.__INFONO_EMBEDDED__ = { platform: ${JSON.stringify(Platform.OS)} }; true;`;

async function ensureMicPermission(): Promise<void> {
  if (Platform.OS !== 'android') return; // iOS asks on first getUserMedia (NSMicrophoneUsageDescription)
  try {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
      title: 'Microphone for the virtual Infono device',
      message: 'The environmental channel uses your microphone. Audio is processed on this phone and never uploaded.',
      buttonPositive: 'Allow',
    });
  } catch {
    /* the page falls back to demo environments without a microphone */
  }
}

export function VirtualDeviceHost() {
  const mode = useDeviceMode((s) => s.mode);
  const loaded = useDeviceMode((s) => s.loaded);
  const [presented, setPresented] = useState(virtualBridge.presented);
  const [permReady, setPermReady] = useState(false);
  const ref = useRef<WebView>(null);
  const insets = useSafeAreaInsets();
  const active = loaded && mode === 'virtual';

  useEffect(() => virtualBridge.onPresentationChange(() => setPresented(virtualBridge.presented)), []);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    ensureMicPermission().finally(() => alive && setPermReady(true));
    return () => {
      alive = false;
    };
  }, [active]);
  useEffect(() => {
    if (!active || !permReady) return;
    virtualBridge.attach((json) => ref.current?.injectJavaScript(`window.InfonoBridge&&window.InfonoBridge.receive(${json});true;`));
    return () => virtualBridge.detach();
  }, [active, permReady]);

  if (!active || !permReady) return null;

  const close = () => {
    virtualBridge.dismiss();
    if (router.canGoBack()) router.back();
  };

  return (
    <View
      pointerEvents={presented ? 'auto' : 'none'}
      style={presented ? [StyleSheet.absoluteFill, styles.shown, { paddingTop: insets.top }] : styles.hidden}
      accessibilityElementsHidden={!presented}
      importantForAccessibility={presented ? 'auto' : 'no-hide-descendants'}
    >
      {presented ? (
        <View style={styles.bar}>
          <Text style={type.headline}>{presented === 'engineering' ? 'Engineering view' : 'Virtual Infono'}</Text>
          <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close simulator" hitSlop={12}>
            <X size={24} color={colors.text} />
          </Pressable>
        </View>
      ) : null}
      {SIMULATOR_HTML ? (
        <WebView
          ref={ref}
          source={{ html: SIMULATOR_HTML, baseUrl: BASE_URL }}
          originWhitelist={['*']}
          javaScriptEnabled
          injectedJavaScriptBeforeContentLoaded={BEFORE_LOAD}
          onMessage={(e: WebViewMessageEvent) => virtualBridge.handleMessage(e.nativeEvent.data)}
          onContentProcessDidTerminate={() => {
            // iOS killed the web process: the firmware instance is gone. Links close; the adapter reconnects after reload.
            virtualBridge.resetSessions();
            ref.current?.reload();
          }}
          onRenderProcessGone={() => virtualBridge.resetSessions()}
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          mediaCapturePermissionGrantType="grant"
          webviewDebuggingEnabled={__DEV__}
          style={styles.web}
        />
      ) : (
        <View style={styles.missing}>
          <Text style={type.body}>The simulator page is not embedded in this build.</Text>
          <Text style={[type.caption, { marginTop: space.sm }]}>Run `npm run embed:simulator` and rebuild the app.</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, left: 0, top: 0, overflow: 'hidden' },
  shown: { backgroundColor: colors.bg, zIndex: 100 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingVertical: space.md },
  web: { flex: 1, backgroundColor: colors.bg },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
});

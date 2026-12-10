import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SubHeader } from '../src/components/Header';
import { Button, Note } from '../src/components/primitives';
import { Screen } from '../src/components/Screen';
import { useDeviceMode } from '../src/hardware/useDeviceMode';
import { colors, space, type } from '../src/theme/tokens';
import { virtualBridge } from '../src/virtual/bridge';

/**
 * Shows the (always-mounted) virtual device host full screen. The WebView itself lives in
 * VirtualDeviceHost at the root layout so the firmware keeps running when this screen closes.
 */
export default function VirtualDeviceScreen() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  const mode = useDeviceMode((s) => s.mode);
  const v = view === 'engineering' ? 'engineering' : 'consumer';

  useEffect(() => {
    if (mode !== 'virtual') return;
    virtualBridge.present(v);
    return () => virtualBridge.dismiss();
  }, [mode, v]);

  if (mode === 'virtual') return <View style={styles.fill} />;
  return (
    <Screen header={<SubHeader title="Virtual Infono" />}>
      <Text style={type.body}>The embedded simulator runs only in Virtual device mode.</Text>
      <View style={{ marginTop: space.md }}>
        <Note>Switch to Virtual device in Settings › Device Mode to run the Infono firmware on this phone.</Note>
      </View>
      <View style={{ marginTop: space.lg }}>
        <Button label="Device Mode" onPress={() => router.replace('/settings/device-mode')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: colors.bg } });

import { router } from 'expo-router';
import { BluetoothOff } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Button, Card } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { BatteryIndicator, CONNECTION_LABEL, StatusDot } from '../../src/components/Status';
import { ActivePresetCard } from '../../src/features/home/ActivePresetCard';
import { EffectsAccordion } from '../../src/features/home/EffectsAccordion';
import { HeadphoneHero } from '../../src/features/home/HeadphoneHero';
import { VolumeCard } from '../../src/features/home/VolumeCard';
import { useApp } from '../../src/state';
import { colors, space, type } from '../../src/theme/tokens';
import type { AudioChannel } from '../../src/types/audio';

function StatusRow() {
  const connection = useApp((s) => s.device?.connection ?? 'disconnected');
  const paired = useApp((s) => s.device?.paired ?? false);
  const battery = useApp((s) => s.device?.battery.level ?? 0);
  const charging = useApp((s) => s.device?.battery.charging ?? false);
  const batteryUnknown = useApp((s) => s.device?.battery.known === false);
  const connected = connection === 'connected';
  return (
    <View style={styles.status}>
      <View style={styles.statusItem} accessible accessibilityLabel={paired ? CONNECTION_LABEL[connection] : 'No headphones paired'}>
        <StatusDot state={paired ? connection : 'notPaired'} />
        <Text style={[type.body, { fontSize: 18 }]}>{paired ? CONNECTION_LABEL[connection] : 'Not paired'}</Text>
      </View>
      {paired ? (
        <>
          <View style={styles.sep} />
          <BatteryIndicator level={battery} charging={charging} dimmed={!connected} unknown={batteryUnknown} />
        </>
      ) : null}
    </View>
  );
}

function Unavailable() {
  const paired = useApp((s) => s.device?.paired ?? false);
  const connection = useApp((s) => s.device?.connection ?? 'disconnected');
  const busy = useApp((s) => !!s.busy.connect);
  const connect = useApp((s) => s.connect);
  return (
    <Animated.View entering={FadeIn.duration(240)} exiting={FadeOut.duration(160)}>
      <Card style={styles.unavailable}>
        <BluetoothOff size={30} color={colors.textMuted} strokeWidth={1.6} />
        <Text style={[type.headline, { textAlign: 'center' }]}>{paired ? 'Headphones disconnected' : 'No headphones paired'}</Text>
        <Text style={[type.bodyMuted, { textAlign: 'center' }]}>
          {paired
            ? 'Volume, ANC and audio effects are unavailable until the headphones reconnect. Your last settings will be restored automatically.'
            : 'Pair your Infono headphones to control volume, ANC and audio effects.'}
        </Text>
        {paired ? (
          <Button label="Reconnect" onPress={connect} loading={busy || connection === 'connecting'} style={{ alignSelf: 'stretch' }} />
        ) : (
          <Button label="Pair headphones" onPress={() => router.push('/devices/pair?target=headphones')} style={{ alignSelf: 'stretch' }} />
        )}
      </Card>
    </Animated.View>
  );
}

export default function HomeScreen() {
  const connected = useApp((s) => s.device?.connection === 'connected');
  const [activeChannel, setActiveChannel] = useState<AudioChannel>('environment');
  const onInteract = useCallback((c: AudioChannel) => setActiveChannel(c), []);

  return (
    <Screen tab>
      <HeadphoneHero active={connected} />
      <StatusRow />
      {connected ? (
        <Animated.View entering={FadeIn.duration(240)}>
          <View style={styles.volumes}>
            <VolumeCard channel="environment" active={activeChannel === 'environment'} disabled={!connected} onInteract={onInteract} />
            <VolumeCard channel="music" active={activeChannel === 'music'} disabled={!connected} onInteract={onInteract} />
          </View>
          <EffectsAccordion disabled={!connected} />
        </Animated.View>
      ) : (
        <Unavailable />
      )}
      <ActivePresetCard disabled={!connected} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: space.sm, minHeight: 36 },
  statusItem: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sep: { width: 1, height: 26, backgroundColor: colors.borderStrong, marginHorizontal: space.xl },
  volumes: { flexDirection: 'row', gap: space.md, marginTop: space.lg },
  unavailable: { alignItems: 'center', gap: space.md, marginTop: space.xl, paddingVertical: space.xxl },
});

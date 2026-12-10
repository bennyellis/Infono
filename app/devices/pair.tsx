import { router, useLocalSearchParams } from 'expo-router';
import { Bluetooth, CircleCheck } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { SubHeader } from '../../src/components/Header';
import { SourceIcon } from '../../src/components/icons';
import { ListRow } from '../../src/components/ListRow';
import { Button, Card, Divider, Note } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { getDeviceAdapter, type DiscoveredDevice } from '../../src/hardware';
import { useApp } from '../../src/state';
import { colors, space, type } from '../../src/theme/tokens';

function Ring({ delay }: { delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: 2400, easing: Easing.out(Easing.quad) }), -1, false));
  }, [t, delay]);
  const style = useAnimatedStyle(() => ({ opacity: 0.6 * (1 - t.value), transform: [{ scale: 0.4 + t.value * 1.6 }] }));
  return <Animated.View style={[styles.ring, style]} />;
}

function Radar({ active }: { active: boolean }) {
  return (
    <View style={styles.radar} accessible accessibilityLabel={active ? 'Scanning for devices' : 'Scan finished'}>
      {active ? [0, 800, 1600].map((d) => <Ring key={d} delay={d} />) : null}
      <View style={styles.radarCore}>
        <Bluetooth size={34} color={colors.text} strokeWidth={1.6} />
      </View>
    </View>
  );
}

type Phase = 'scanning' | 'done' | 'pairing' | 'success';

/** Simulated pairing: scan animation → discovered list → pairing → success. Never touches the phone's real Bluetooth. */
export default function PairScreen() {
  const { target } = useLocalSearchParams<{ target?: string }>();
  const isHeadphones = target === 'headphones';
  const [found, setFound] = useState<DiscoveredDevice[]>([]);
  const [phase, setPhase] = useState<Phase>('scanning');
  const [pairedName, setPairedName] = useState('');
  const [scanKey, setScanKey] = useState(0);
  const pairSource = useApp((s) => s.pairSource);
  const pairHeadphones = useApp((s) => s.pairHeadphones);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const adapter = getDeviceAdapter();
    setFound([]);
    setPhase('scanning');
    const onFound = (d: DiscoveredDevice) => setFound((list) => (list.some((x) => x.id === d.id) ? list : [...list, d]));
    const handle = isHeadphones ? adapter.scanForHeadphones(onFound) : adapter.scanForSources(onFound);
    timer.current = setTimeout(() => setPhase((p) => (p === 'scanning' ? 'done' : p)), 6000);
    return () => {
      handle.stop();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [isHeadphones, scanKey]);

  const pair = async (d: DiscoveredDevice) => {
    setPhase('pairing');
    setPairedName(d.name);
    const ok = isHeadphones ? await pairHeadphones(d.id) : await pairSource(d);
    setPhase(ok ? 'success' : 'done');
  };

  return (
    <Screen header={<SubHeader title={isHeadphones ? 'Pair headphones' : 'Pair new device'} />}>
      {phase === 'success' ? (
        <Animated.View entering={FadeIn} style={styles.success}>
          <Animated.View entering={ZoomIn.springify().damping(12)}>
            <CircleCheck size={84} color={colors.success} strokeWidth={1.4} />
          </Animated.View>
          <Text style={[type.title, { textAlign: 'center' }]}>{pairedName} connected</Text>
          <Text style={[type.bodyMuted, { textAlign: 'center' }]}>
            {isHeadphones
              ? 'Your headphones are paired and your settings have been restored.'
              : 'The device is paired with your headphones and ready for audio.'}
          </Text>
          <Button label="Done" onPress={() => router.back()} style={{ alignSelf: 'stretch', marginTop: space.lg }} />
        </Animated.View>
      ) : (
        <>
          <Radar active={phase === 'scanning'} />
          <Text style={[type.headline, { textAlign: 'center' }]}>
            {phase === 'scanning'
              ? 'Searching…'
              : phase === 'pairing'
                ? `Pairing with ${pairedName}…`
                : found.length
                  ? 'Select a device'
                  : 'No devices found'}
          </Text>
          <Text style={[type.bodyMuted, { textAlign: 'center', marginTop: space.xs, marginBottom: space.xl }]}>
            {isHeadphones
              ? 'Make sure your Infono headphones are in pairing mode and nearby.'
              : 'Put the other device in Bluetooth pairing mode and keep it close to your headphones.'}
          </Text>
          {found.length > 0 ? (
            <Card padded={false} style={{ paddingHorizontal: space.lg }}>
              {found.map((d, i) => (
                <Animated.View key={d.id} entering={FadeInDown.duration(260)}>
                  {i > 0 ? <Divider inset={52} /> : null}
                  <ListRow
                    icon={<SourceIcon kind={d.kind === 'headphones' ? 'other' : d.kind} size={26} />}
                    title={d.name}
                    subtitle={`Signal ${d.rssi > -60 ? 'strong' : d.rssi > -75 ? 'good' : 'weak'}`}
                    onPress={phase === 'pairing' ? undefined : () => pair(d)}
                    right={phase === 'pairing' && pairedName === d.name ? <ActivityIndicator color={colors.accent} /> : undefined}
                    chevron={phase !== 'pairing'}
                  />
                </Animated.View>
              ))}
            </Card>
          ) : null}
          {phase === 'done' ? (
            <Button label="Scan again" variant="secondary" style={{ marginTop: space.lg }} onPress={() => setScanKey((k) => k + 1)} />
          ) : null}
          <View style={{ marginTop: space.xl }}>
            <Note>Simulated pairing. This build does not scan or change your phone&apos;s real Bluetooth connections.</Note>
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  radar: { height: 220, alignItems: 'center', justifyContent: 'center', marginVertical: space.lg },
  ring: { position: 'absolute', width: 180, height: 180, borderRadius: 90, borderWidth: 2, borderColor: colors.accent },
  radarCore: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.accent,
    shadowOpacity: 0.7,
    shadowRadius: 20,
    elevation: 8,
  },
  success: { alignItems: 'center', gap: space.md, paddingTop: space.xxxl },
});

import { router, useLocalSearchParams } from 'expo-router';
import { CircleCheck, Info } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInRight } from 'react-native-reanimated';
import { defaultChannelEffects } from '../../../src/audio/defaults';
import { SubHeader } from '../../../src/components/Header';
import { Button, Card, Note } from '../../../src/components/primitives';
import { Screen } from '../../../src/components/Screen';
import { FLOWS, type FlowAction } from '../../../src/features/support/content';
import { appStore, useApp } from '../../../src/state';
import { colors, space, type } from '../../../src/theme/tokens';
import { AUDIO_CHANNELS } from '../../../src/types/audio';

export default function TroubleshootFlow() {
  const { flow: flowId } = useLocalSearchParams<{ flow: string }>();
  const flow = FLOWS.find((f) => f.id === flowId);
  const [history, setHistory] = useState<string[]>(['start']);
  const [result, setResult] = useState<null | boolean>(null);
  const busy = useApp((s) => !!s.busy.connect);

  if (!flow) {
    return (
      <Screen header={<SubHeader title="Troubleshooting" />}>
        <Text style={type.bodyMuted}>This guide could not be found.</Text>
      </Screen>
    );
  }
  const step = flow.steps.find((s) => s.id === history[history.length - 1]) ?? flow.steps[0];

  const run = async (a: FlowAction) => {
    const s = appStore.getState();
    switch (a.type) {
      case 'next':
        return setHistory((h) => [...h, a.to]);
      case 'navigate':
        return router.push(a.href as never);
      case 'reconnect':
        if (!s.device?.paired) return router.push('/devices/pair?target=headphones');
        await s.connect();
        if (appStore.getState().device?.connection === 'connected') s.toast('Headphones connected.', 'success');
        return;
      case 'resetEffects': {
        if (s.device?.connection !== 'connected') return s.toast('Connect your headphones first.', 'warning');
        const keys = Object.keys(defaultChannelEffects()) as (keyof ReturnType<typeof defaultChannelEffects>)[];
        for (const ch of AUDIO_CHANNELS) for (const k of keys) s.updateEffect(ch, k, () => defaultChannelEffects()[k] as never);
        s.setBackgroundNoise({ enabled: false });
        return s.toast('All audio effects reset.', 'success');
      }
      case 'unlockDials':
        s.setDialConfig('left', { lock: 'unlocked' });
        s.setDialConfig('right', { lock: 'unlocked' });
        return s.toast('Both dials unlocked.', 'success');
      case 'done':
        return setResult(a.resolved);
    }
  };

  return (
    <Screen header={<SubHeader title={flow.title} />}>
      {result !== null ? (
        <View style={styles.result}>
          {result ? (
            <CircleCheck size={64} color={colors.success} strokeWidth={1.5} />
          ) : (
            <Info size={64} color={colors.warning} strokeWidth={1.5} />
          )}
          <Text style={[type.title, { textAlign: 'center' }]}>{result ? 'Glad that helped' : 'More help'}</Text>
          <Text style={[type.bodyMuted, { textAlign: 'center' }]}>
            {result
              ? 'You can come back to these guides from the headset icon at any time.'
              : 'Customer support is not open yet. You can share a diagnostic summary from the Support page with whoever is helping you test.'}
          </Text>
          <Button label="Back to Support" onPress={() => router.back()} style={{ alignSelf: 'stretch', marginTop: space.lg }} />
        </View>
      ) : (
        <Animated.View key={step.id} entering={FadeInRight.duration(220)}>
          <Text style={[type.caption, { marginBottom: space.sm }]}>
            Step {history.length} · {flow.subtitle}
          </Text>
          <Card style={{ gap: space.md }}>
            <Text style={[type.title, { fontSize: 20 }]}>{step.title}</Text>
            <Text style={[type.body, { color: colors.textSecondary, lineHeight: 22 }]}>{step.body}</Text>
          </Card>
          <View style={{ gap: space.md, marginTop: space.lg }}>
            {step.options.map((o) => (
              <Button
                key={o.label}
                label={o.label}
                variant={o.primary ? 'primary' : 'secondary'}
                loading={o.action.type === 'reconnect' && busy}
                onPress={() => run(o.action)}
              />
            ))}
            {history.length > 1 ? <Button label="Previous step" variant="ghost" onPress={() => setHistory((h) => h.slice(0, -1))} /> : null}
          </View>
          <View style={{ marginTop: space.xl }}>
            <Note>Actions here change the simulated headphones in this build.</Note>
          </View>
        </Animated.View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  result: { alignItems: 'center', gap: space.md, paddingTop: space.xxxl },
});

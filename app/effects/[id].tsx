import { router, useLocalSearchParams } from 'expo-router';
import { Headphones } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SubHeader } from '../../src/components/Header';
import { Button, Card, Note, Segmented, Toggle } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { EFFECTS } from '../../src/features/home/EffectsAccordion';
import {
  BackgroundPanel,
  CompressionPanel,
  EqPanel,
  GatePanel,
  PanPanel,
  PitchPanel,
  ReverbPanel,
  type PanelProps,
} from '../../src/features/effects/panels';
import { useApp } from '../../src/state';
import { colors, space, type } from '../../src/theme/tokens';
import type { AudioChannel, ChannelEffectKey, ChannelEffects, ChannelTarget, EffectId } from '../../src/types/audio';

const DESCRIPTIONS: Record<EffectId, string> = {
  eq: 'Shape the tone across ten frequency bands.',
  pitch: 'Move the key up or down without changing speed.',
  pan: 'Shift the stereo balance between left and right.',
  reverb: 'Add a sense of space around the sound.',
  compression: 'Even out loud and quiet moments.',
  gate: 'Silence low-level sound below a threshold.',
  background: 'Mask distractions with a steady ambient sound.',
};

const TARGETS: { value: ChannelTarget; label: string }[] = [
  { value: 'environment', label: 'Environment' },
  { value: 'music', label: 'Music' },
  { value: 'both', label: 'Both' },
];

function ChannelEffect<K extends ChannelEffectKey>({ id }: { id: K }) {
  const [target, setTarget] = useState<ChannelTarget>(id === 'gate' ? 'environment' : 'music');
  const shown: AudioChannel = target === 'both' ? 'music' : target;
  const value = useApp((s) => s.audio.effects[shown][id]) as ChannelEffects[K];
  const other = useApp((s) => s.audio.effects[shown === 'music' ? 'environment' : 'music'][id]) as ChannelEffects[K];
  const updateEffect = useApp((s) => s.updateEffect);
  const connected = useApp((s) => s.device?.connection === 'connected');
  const update = (fn: (prev: ChannelEffects[K]) => ChannelEffects[K]) => {
    if (target === 'both') {
      // Editing both: the shown channel's values become the shared starting point.
      const next = fn(value);
      updateEffect('both', id, () => next);
    } else {
      updateEffect(target, id, fn);
    }
  };
  const enabled = (value as { enabled: boolean }).enabled;
  const otherEnabled = (other as { enabled: boolean }).enabled;
  const props = { shown, target, value, update } as PanelProps<K>;
  const as = <T extends ChannelEffectKey>() => props as unknown as PanelProps<T>;

  return (
    <View style={!connected && { opacity: 0.4 }} pointerEvents={connected ? 'auto' : 'none'}>
      <Text style={[type.label, { marginBottom: space.sm }]}>Apply to</Text>
      <Segmented options={TARGETS} value={target} onChange={setTarget} label="Audio channel" />
      <Card style={styles.enableCard}>
        <View style={{ flex: 1 }}>
          <Text style={type.headline}>{enabled ? 'On' : 'Off'}</Text>
          <Text style={[type.caption, { marginTop: 2 }]}>
            {target === 'both'
              ? `Edits apply to both channels${enabled !== otherEnabled ? ' (channels currently differ)' : ''}.`
              : `${target === 'music' ? 'Environment' : 'Music'} channel is ${otherEnabled ? 'on' : 'off'} with its own settings.`}
          </Text>
        </View>
        <Toggle
          value={enabled}
          label={`Enable effect for ${target}`}
          onChange={(v) => update((p) => ({ ...(p as object), enabled: v }) as ChannelEffects[K])}
        />
      </Card>
      <View style={!enabled && { opacity: 0.55 }}>
        {id === 'eq' ? <EqPanel {...as<'eq'>()} /> : null}
        {id === 'pitch' ? <PitchPanel {...as<'pitch'>()} /> : null}
        {id === 'pan' ? <PanPanel {...as<'pan'>()} /> : null}
        {id === 'reverb' ? <ReverbPanel {...as<'reverb'>()} /> : null}
        {id === 'compression' ? <CompressionPanel {...as<'compression'>()} /> : null}
        {id === 'gate' ? <GatePanel {...as<'gate'>()} /> : null}
      </View>
    </View>
  );
}

export default function EffectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const meta = EFFECTS.find((e) => e.id === id);
  const connected = useApp((s) => s.device?.connection === 'connected');

  if (!meta) {
    return (
      <Screen header={<SubHeader title="Audio effect" />}>
        <Text style={type.bodyMuted}>This effect does not exist.</Text>
      </Screen>
    );
  }

  return (
    <Screen header={<SubHeader title={meta.title} />}>
      <Text style={[type.bodyMuted, { marginBottom: space.lg }]}>{DESCRIPTIONS[meta.id]}</Text>
      {!connected ? (
        <Card style={{ marginBottom: space.lg }}>
          <Note tone="warning">Headphones are disconnected. Controls are unavailable until they reconnect.</Note>
        </Card>
      ) : null}
      {meta.id === 'background' ? (
        <View style={!connected && { opacity: 0.4 }} pointerEvents={connected ? 'auto' : 'none'}>
          <BackgroundPanel />
        </View>
      ) : (
        <ChannelEffect id={meta.id} />
      )}
      {meta.id !== 'background' ? (
        <View style={{ marginTop: space.xl, gap: space.sm }}>
          <Button
            label="Hear a demo on this phone"
            variant="ghost"
            icon={<Headphones size={18} color={colors.accent} />}
            onPress={() => router.push(`/demo?effect=${meta.id}`)}
          />
          <Note>Parameters are sent to the headphones&apos; DSP. The demo renders an approximation on the phone.</Note>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  enableCard: { flexDirection: 'row', alignItems: 'center', marginVertical: space.lg, gap: space.md },
});

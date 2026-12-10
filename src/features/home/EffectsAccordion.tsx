import { router } from 'expo-router';
import { ChevronDown, ChevronRight, SlidersHorizontal } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { EffectIcon } from '../../components/icons';
import { Card, Divider, PressableScale } from '../../components/primitives';
import { effectSummary, useApp } from '../../state';
import { colors, space, type } from '../../theme/tokens';
import type { EffectId } from '../../types/audio';

export const EFFECTS: { id: EffectId; title: string }[] = [
  { id: 'eq', title: 'Equalizer (EQ)' },
  { id: 'pitch', title: 'Pitch / Key Shift' },
  { id: 'pan', title: 'Stereo Panning' },
  { id: 'reverb', title: 'Reverb' },
  { id: 'compression', title: 'Compression' },
  { id: 'gate', title: 'Noise Gate' },
  { id: 'background', title: 'Background Noise' },
];

function EffectRow({ id, title, disabled }: { id: EffectId; title: string; disabled: boolean }) {
  const summary = useApp((s) => effectSummary(s.audio, id));
  const on = summary !== 'Off';
  return (
    <PressableScale
      onPress={() => router.push(`/effects/${id}`)}
      disabled={disabled}
      scaleTo={0.985}
      accessibilityLabel={`${title}, ${summary}`}
      accessibilityHint="Opens effect controls"
      style={styles.row}
    >
      <View style={styles.icon}>
        <EffectIcon id={id} color={on ? colors.text : colors.textSecondary} />
      </View>
      <Text style={[type.body, { flex: 1, fontSize: 16 }]} numberOfLines={1}>
        {title}
      </Text>
      <Text style={[type.bodyMuted, { fontSize: 14, color: on ? colors.text : colors.textMuted }]} numberOfLines={1}>
        {summary}
      </Text>
      <ChevronRight size={20} color={colors.textSecondary} />
    </PressableScale>
  );
}

/** Collapsible list of the seven effects. Collapsed by default to keep the page calm. */
export function EffectsAccordion({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const rot = useSharedValue(0);
  const activeCount = useApp((s) => {
    let n = 0;
    for (const e of EFFECTS) if (effectSummary(s.audio, e.id) !== 'Off') n++;
    return n;
  });
  useEffect(() => {
    rot.value = withTiming(open ? 1 : 0, { duration: 220 });
  }, [open, rot]);
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${rot.value * 180}deg` }] }));

  return (
    <Card padded={false} style={styles.card}>
      <PressableScale
        onPress={() => setOpen((o) => !o)}
        scaleTo={0.99}
        accessibilityLabel={`Audio Effects, ${activeCount} active`}
        accessibilityState={{ expanded: open }}
        style={styles.header}
      >
        <SlidersHorizontal size={28} color={colors.text} strokeWidth={1.6} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { fontSize: 19 }]}>Audio Effects</Text>
          {!open ? (
            <Text style={[type.caption, { marginTop: 2 }]}>{activeCount === 0 ? 'All effects off' : `${activeCount} active`}</Text>
          ) : null}
        </View>
        <Animated.View style={chevron}>
          <ChevronDown size={24} color={colors.text} />
        </Animated.View>
      </PressableScale>
      {open ? (
        <Animated.View entering={FadeIn.duration(220)} style={styles.body}>
          {EFFECTS.map((e, i) => (
            <View key={e.id}>
              {i > 0 ? <Divider inset={44} /> : null}
              <EffectRow id={e.id} title={e.title} disabled={disabled} />
            </View>
          ))}
        </Animated.View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: space.lg, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingHorizontal: space.xl, minHeight: 72 },
  body: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 54, gap: space.md },
  icon: { width: 32, alignItems: 'center' },
});

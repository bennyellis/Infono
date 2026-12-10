import { router } from 'expo-router';
import { ChevronRight, Layers } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useDialogs } from '../../components/Dialogs';
import { Button, Card, PressableScale } from '../../components/primitives';
import { activePreset, isAudioDirty, useApp } from '../../state';
import { colors, space, type } from '../../theme/tokens';

function Wave() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 300 80" preserveAspectRatio="none" style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id="w" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={colors.accent} stopOpacity="0" />
          <Stop offset="0.5" stopColor={colors.accent} stopOpacity="0.9" />
          <Stop offset="1" stopColor={colors.accent} stopOpacity="0.1" />
        </LinearGradient>
      </Defs>
      <Path d="M90 70 C 140 70, 160 30, 205 38 S 260 70, 300 45" stroke="url(#w)" strokeWidth={1.6} fill="none" />
      <Path d="M110 74 C 150 72, 175 42, 215 48 S 265 62, 300 28" stroke="url(#w)" strokeWidth={1} fill="none" opacity={0.7} />
      <Path d="M0 79 H300" stroke="url(#w)" strokeWidth={1.2} />
    </Svg>
  );
}

/** Compact active-preset indicator at the bottom of Home, with save / discard for unsaved changes. */
export function ActivePresetCard({ disabled }: { disabled: boolean }) {
  const preset = useApp(activePreset);
  const dirty = useApp(isAudioDirty);
  const save = useApp((s) => s.saveActivePreset);
  const discard = useApp((s) => s.discardChanges);
  const createPreset = useApp((s) => s.createPreset);
  const { confirm, prompt, requirePin } = useDialogs();

  const onSave = async () => {
    if (!preset) {
      if (!(await requirePin('presets', 'Presets are locked by parental controls.'))) return;
      const name = await prompt({ title: 'Save as new preset', placeholder: 'Preset name', confirmLabel: 'Create' });
      if (name) createPreset({ name, description: '', icon: 'star' });
      return;
    }
    if (!(await requirePin('presets', 'Presets are locked by parental controls.'))) return;
    save();
  };

  const onDiscard = async () => {
    const ok = await confirm({
      title: 'Discard changes?',
      message: `Return to the saved "${preset?.name}" settings.`,
      confirmLabel: 'Discard',
      destructive: true,
    });
    if (ok) discard();
  };

  return (
    <Card padded={false} style={styles.card}>
      <PressableScale
        onPress={() => router.navigate('/presets')}
        scaleTo={0.985}
        accessibilityLabel={`Active preset, ${preset?.name ?? 'None'}${dirty || !preset ? ', unsaved changes' : ''}`}
        accessibilityHint="Opens presets"
        style={styles.main}
      >
        <Wave />
        <Layers size={36} color={colors.accent} strokeWidth={1.6} />
        <View style={{ flex: 1 }}>
          <Text style={[type.body, { color: colors.textSecondary, fontSize: 14 }]}>Active Preset</Text>
          <Text style={[type.headline, { fontSize: 20, marginTop: 2 }]} numberOfLines={1}>
            {preset?.name ?? 'Custom'}
            {dirty || !preset ? <Text style={{ color: colors.accent }}> •</Text> : null}
          </Text>
        </View>
        <ChevronRight size={24} color={colors.text} />
      </PressableScale>
      {(dirty || !preset) && !disabled ? (
        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={styles.unsaved}>
          <Text style={[type.caption, { flex: 1, color: colors.textSecondary }]}>
            {preset ? 'Unsaved changes' : 'Not saved to a preset'}
          </Text>
          {preset ? <Button compact label="Discard" variant="secondary" onPress={onDiscard} /> : null}
          <Button compact label={preset ? 'Save' : 'Save as…'} onPress={onSave} />
        </Animated.View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: space.lg, overflow: 'hidden' },
  main: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingHorizontal: space.xl, minHeight: 84 },
  unsaved: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
});

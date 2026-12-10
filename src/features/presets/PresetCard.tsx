import { Check, Ellipsis } from 'lucide-react-native';
import { memo, useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import type { Preset } from '../../audio/presets';
import { PresetIcon } from '../../components/icons';
import { IconButton, PressableScale } from '../../components/primitives';
import { colors, radius, space, type } from '../../theme/tokens';

export const PresetCard = memo(function PresetCard({
  preset,
  active,
  dirty,
  onPress,
  onMenu,
}: {
  preset: Preset;
  active: boolean;
  dirty: boolean;
  onPress: () => void;
  onMenu: () => void;
}) {
  const t = useSharedValue(active ? 1 : 0);
  useEffect(() => {
    t.value = withTiming(active ? 1 : 0, { duration: 260 });
  }, [active, t]);
  const frame = useAnimatedStyle(() => ({
    borderColor: interpolateColor(t.value, [0, 1], [colors.border, colors.accent]),
    backgroundColor: interpolateColor(t.value, [0, 1], [colors.surface, '#150307']),
    shadowOpacity: t.value * 0.6,
  }));
  const check = useAnimatedStyle(() => ({ transform: [{ scale: withSpring(active ? 1 : 0, { damping: 14 }) }] }));

  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.98}
      accessibilityLabel={`${preset.name}. ${preset.description}${active ? '. Active' : ''}${active && dirty ? ', unsaved changes' : ''}`}
      accessibilityState={{ selected: active }}
      accessibilityHint={active ? undefined : 'Double tap to apply'}
    >
      <Animated.View style={[styles.card, frame]}>
        <View style={styles.icon}>
          <PresetIcon icon={preset.icon} size={34} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { fontSize: 19 }]} numberOfLines={1}>
            {preset.name}
            {active && dirty ? <Text style={{ color: colors.accent }}> •</Text> : null}
          </Text>
          <Text style={[type.body, { color: colors.textSecondary, fontSize: 14, marginTop: 2 }]} numberOfLines={2}>
            {preset.description || (preset.builtIn ? 'Built-in preset.' : 'Custom preset.')}
          </Text>
        </View>
        <View style={styles.right}>
          <Animated.View style={[styles.check, check]}>
            <Check size={16} color={colors.text} strokeWidth={3} />
          </Animated.View>
          <IconButton label={`${preset.name} options`} size={36} onPress={onMenu} icon={<Ellipsis size={22} color={colors.text} />} />
        </View>
      </Animated.View>
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    paddingLeft: space.xl,
    paddingRight: space.sm,
    minHeight: 84,
    borderRadius: radius.lg,
    borderWidth: 1,
    shadowColor: colors.accent,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
  },
  icon: { width: 44, alignItems: 'center' },
  right: { alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 72 },
  check: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});

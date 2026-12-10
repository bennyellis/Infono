import type { ReactNode } from 'react';
import { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { colors, HIT, radius, space, type } from '../theme/tokens';
import { haptic } from './haptics';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// ───────────────────────── PressableScale ─────────────────────────

export interface PressableScaleProps {
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityRole?: 'button' | 'link' | 'tab' | 'switch' | 'radio' | 'checkbox' | 'menuitem' | 'none';
  accessibilityState?: { selected?: boolean; checked?: boolean; disabled?: boolean; expanded?: boolean; busy?: boolean };
  scaleTo?: number;
  hitSlop?: number;
  haptics?: boolean;
  testID?: string;
}

/** Subtle press feedback used by every tappable surface. */
export function PressableScale({
  onPress,
  onLongPress,
  disabled,
  style,
  children,
  scaleTo = 0.97,
  hitSlop,
  haptics = true,
  accessibilityRole = 'button',
  accessibilityState,
  ...a11y
}: PressableScaleProps) {
  const pressed = useSharedValue(0);
  const anim = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - pressed.value * (1 - scaleTo) }],
    opacity: 1 - pressed.value * 0.12,
  }));
  return (
    <AnimatedPressable
      onPress={() => {
        if (haptics) haptic('tap');
        onPress?.();
      }}
      onLongPress={onLongPress}
      disabled={disabled}
      onPressIn={() => (pressed.value = withTiming(1, { duration: 90 }))}
      onPressOut={() => (pressed.value = withSpring(0, { damping: 18, stiffness: 260 }))}
      hitSlop={hitSlop}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ disabled: !!disabled, ...accessibilityState }}
      style={[style, anim, disabled && { opacity: 0.4 }]}
      {...a11y}
    >
      {children}
    </AnimatedPressable>
  );
}

// ───────────────────────── Card ─────────────────────────

export function Card({
  children,
  style,
  active,
  padded = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  active?: boolean;
  padded?: boolean;
}) {
  return <View style={[styles.card, padded && styles.cardPad, active && styles.cardActive, style]}>{children}</View>;
}

// ───────────────────────── Text helpers ─────────────────────────

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={styles.pageTitle} accessibilityRole="header">
      <Text style={type.display}>{title}</Text>
      {subtitle ? <Text style={[type.bodyMuted, { marginTop: 4, color: colors.textSecondary }]}>{subtitle}</Text> : null}
    </View>
  );
}

export function SectionLabel({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <View style={styles.sectionLabel}>
      <Text style={[type.headline, { fontSize: 20 }]} accessibilityRole="header">
        {children}
      </Text>
      {right}
    </View>
  );
}

export function Note({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'warning' | 'accent' }) {
  const color = tone === 'warning' ? colors.warning : tone === 'accent' ? colors.accent : colors.textMuted;
  return <Text style={[type.caption, { color, lineHeight: 17 }]}>{children}</Text>;
}

// ───────────────────────── Button ─────────────────────────

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  style,
  accessibilityHint,
  compact,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
  compact?: boolean;
}) {
  const v = buttonVariants[variant];
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy: !!loading }}
      style={[styles.button, compact && styles.buttonCompact, { backgroundColor: v.bg, borderColor: v.border }, style]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} size="small" />
      ) : (
        <>
          {icon}
          <Text style={[type.headline, { color: v.fg, fontSize: compact ? 14 : 16 }]} numberOfLines={1}>
            {label}
          </Text>
        </>
      )}
    </PressableScale>
  );
}

const buttonVariants = {
  primary: { bg: colors.accent, fg: colors.text, border: colors.accent },
  secondary: { bg: colors.surfaceRaised, fg: colors.text, border: colors.borderStrong },
  ghost: { bg: 'transparent', fg: colors.text, border: 'transparent' },
  danger: { bg: 'rgba(255,59,78,0.12)', fg: colors.danger, border: 'rgba(255,59,78,0.35)' },
};

// ───────────────────────── IconButton ─────────────────────────

export function IconButton({
  icon,
  onPress,
  label,
  size = HIT,
  variant = 'plain',
  disabled,
  active,
}: {
  icon: ReactNode;
  onPress: () => void;
  label: string;
  size?: number;
  variant?: 'plain' | 'filled' | 'outlined';
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityState={active !== undefined ? { selected: active } : undefined}
      hitSlop={size < HIT ? (HIT - size) / 2 : 0}
      scaleTo={0.9}
      style={[
        { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' },
        variant === 'filled' && { backgroundColor: colors.surfaceHigh },
        variant === 'outlined' && {
          backgroundColor: colors.surfaceRaised,
          borderWidth: 1,
          borderColor: colors.borderStrong,
          borderRadius: 14,
        },
        active && { backgroundColor: colors.accentSoft },
      ]}
    >
      {icon}
    </PressableScale>
  );
}

// ───────────────────────── Toggle ─────────────────────────

export function Toggle({
  value,
  onChange,
  label,
  disabled,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  const t = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    t.value = withTiming(value ? 1 : 0, { duration: 180 });
  }, [value, t]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: t.value * 22 }] }));
  const track = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(t.value, [0, 1], [colors.track, colors.accent]),
  }));
  return (
    <Pressable
      onPress={() => {
        haptic('select');
        onChange(!value);
      }}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      hitSlop={10}
      style={disabled ? { opacity: 0.4 } : undefined}
    >
      <Animated.View style={[styles.toggleTrack, track]}>
        <Animated.View style={[styles.toggleKnob, knob]} />
      </Animated.View>
    </Pressable>
  );
}

// ───────────────────────── Segmented ─────────────────────────

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <View style={[styles.segmented, disabled && { opacity: 0.4 }]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            disabled={disabled}
            onPress={() => {
              if (!selected) haptic('select');
              onChange(o.value);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: !!disabled }}
            accessibilityLabel={o.label}
            style={[styles.segment, selected && styles.segmentOn]}
          >
            <Text style={[type.label, { color: selected ? colors.text : colors.textMuted }]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ───────────────────────── Divider ─────────────────────────

export const Divider = ({ inset = 0 }: { inset?: number }) => (
  <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.divider, marginLeft: inset }} />
);

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardPad: { padding: space.lg },
  cardActive: {
    borderColor: colors.accent,
    backgroundColor: '#120306',
    shadowColor: colors.accent,
    shadowOpacity: 0.55,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  pageTitle: { marginTop: space.sm, marginBottom: space.xl },
  sectionLabel: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: space.xxl,
    marginBottom: space.md,
  },
  button: {
    minHeight: 52,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    borderWidth: 1,
  },
  buttonCompact: { minHeight: HIT, borderRadius: radius.sm, paddingHorizontal: space.md },
  toggleTrack: { width: 52, height: 30, borderRadius: 15, padding: 3, justifyContent: 'center' },
  toggleKnob: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.handle },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segment: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 11, paddingHorizontal: 6 },
  segmentOn: { backgroundColor: colors.surfaceHigh, borderWidth: 1, borderColor: colors.borderStrong },
});

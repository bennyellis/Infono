import { Zap } from 'lucide-react-native';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { ConnectionState } from '../types/device';
import { colors, type } from '../theme/tokens';

export const CONNECTION_LABEL: Record<ConnectionState, string> = {
  connected: 'Connected',
  connecting: 'Connecting…',
  disconnecting: 'Disconnecting…',
  disconnected: 'Disconnected',
};

/** Coloured status dot with a soft halo pulse while connected / connecting. */
export function StatusDot({ state, size = 12 }: { state: ConnectionState | 'notPaired'; size?: number }) {
  const pulse = useSharedValue(0);
  const color =
    state === 'connected' ? colors.success : state === 'connecting' || state === 'disconnecting' ? colors.warning : colors.textFaint;
  useEffect(() => {
    if (state === 'connected' || state === 'connecting') {
      pulse.value = 0;
      pulse.value = withRepeat(
        withTiming(1, { duration: state === 'connecting' ? 700 : 2200, easing: Easing.out(Easing.quad) }),
        -1,
        false,
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = 0;
    }
  }, [state, pulse]);
  const halo = useAnimatedStyle(() => ({ opacity: 0.55 * (1 - pulse.value), transform: [{ scale: 1 + pulse.value * 1.4 }] }));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color }, halo]} />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

/** Horizontal battery glyph with animated fill. Green normally, amber ≤ 20 %, red ≤ 10 %. */
export function BatteryIndicator({
  level,
  charging,
  width = 42,
  showLabel = true,
  dimmed,
  unknown,
}: {
  level: number;
  charging?: boolean;
  width?: number;
  showLabel?: boolean;
  dimmed?: boolean;
  /** The device has no battery to report (virtual / remote firmware simulator). */
  unknown?: boolean;
}) {
  if (unknown) {
    level = 0;
    charging = false;
    dimmed = true;
  }
  const height = Math.round(width * 0.48);
  const fill = useSharedValue(level);
  const blink = useSharedValue(1);
  useEffect(() => {
    fill.value = withTiming(level, { duration: 600, easing: Easing.out(Easing.cubic) });
  }, [level, fill]);
  useEffect(() => {
    if (level <= 10 && !charging && !dimmed) {
      blink.value = withRepeat(withSequence(withTiming(0.35, { duration: 600 }), withTiming(1, { duration: 600 })), -1);
    } else {
      cancelAnimation(blink);
      blink.value = 1;
    }
  }, [level, charging, dimmed, blink]);
  const color = dimmed ? colors.textFaint : level <= 10 ? colors.danger : level <= 20 ? colors.warning : colors.success;
  const inner = width - 8;
  const fillStyle = useAnimatedStyle(() => ({ width: Math.max(2, (inner * fill.value) / 100), opacity: blink.value }));
  return (
    <View style={styles.battRow} accessible accessibilityLabel={unknown ? 'Battery not available on a simulated device' : `Battery ${level} percent${charging ? ', charging' : ''}`}>
      <View style={[styles.battBody, { width, height, borderColor: color }]}>
        <Animated.View style={[{ height: height - 8, backgroundColor: color, borderRadius: 3 }, fillStyle]} />
        {charging ? (
          <View style={StyleSheet.absoluteFill}>
            <View style={styles.bolt}>
              <Zap size={height - 6} color={colors.text} fill={colors.text} strokeWidth={1} />
            </View>
          </View>
        ) : null}
      </View>
      <View style={[styles.battCap, { height: height * 0.4, backgroundColor: color }]} />
      {showLabel ? (
        <Text style={[type.body, { fontSize: 17, marginLeft: 8, color: dimmed ? colors.textMuted : colors.text }]}>{unknown ? 'N/A' : `${level}%`}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  battRow: { flexDirection: 'row', alignItems: 'center' },
  battBody: { borderWidth: 2, borderRadius: 6, padding: 2, justifyContent: 'center' },
  battCap: { width: 3, borderTopRightRadius: 2, borderBottomRightRadius: 2, marginLeft: 1 },
  bolt: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});

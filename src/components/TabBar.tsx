import { Bluetooth, House, Layers, Settings } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, TAB_BAR_HEIGHT } from '../theme/tokens';
import { haptic } from './haptics';

const TABS: Record<string, { label: string; Icon: typeof House }> = {
  index: { label: 'Home', Icon: House },
  presets: { label: 'Presets', Icon: Layers },
  devices: { label: 'Devices', Icon: Bluetooth },
  settings: { label: 'Settings', Icon: Settings },
};

interface TabRoute {
  key: string;
  name: string;
}

/** Minimal structural type of the props React Navigation passes to a custom tab bar. */
export interface TabBarProps {
  state: { index: number; routes: TabRoute[] };
  navigation: {
    emit(e: { type: 'tabPress'; target: string; canPreventDefault: true }): { defaultPrevented: boolean };
    navigate(name: string): void;
  };
}

function TabItem({ route, focused, onPress }: { route: TabRoute; focused: boolean; onPress: () => void }) {
  const meta = TABS[route.name];
  const t = useSharedValue(focused ? 1 : 0);
  useEffect(() => {
    t.value = withTiming(focused ? 1 : 0, { duration: 220 });
  }, [focused, t]);
  const underline = useAnimatedStyle(() => ({ opacity: t.value, transform: [{ scaleX: 0.3 + 0.7 * t.value }] }));
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: withSpring(focused ? -1 : 0) }] }));
  if (!meta) return null;
  const color = focused ? colors.accent : colors.text;
  return (
    <Pressable
      onPress={onPress}
      style={styles.item}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={meta.label}
    >
      <Animated.View style={[styles.inner, lift]}>
        <meta.Icon size={27} color={color} strokeWidth={1.7} />
        <Text style={[styles.label, { color }]}>{meta.label}</Text>
      </Animated.View>
      <Animated.View style={[styles.underline, underline]} />
    </Pressable>
  );
}

/** Persistent bottom navigation: Home · Presets · Devices · Settings. */
export function TabBar({ state, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8), height: TAB_BAR_HEIGHT + Math.max(insets.bottom, 8) }]}>
      {state.routes.map((route, i) => {
        const focused = state.index === i;
        return (
          <TabItem
            key={route.key}
            route={route}
            focused={focused}
            onPress={() => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) {
                haptic('select');
                navigation.navigate(route.name);
              }
            }}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    backgroundColor: '#070708',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 8,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'flex-start', minHeight: 56 },
  inner: { alignItems: 'center', gap: 3 },
  label: { fontSize: 13, fontWeight: '500' },
  underline: { marginTop: 6, width: 44, height: 3, borderRadius: 2, backgroundColor: colors.accent },
});

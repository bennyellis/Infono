import { router, usePathname, type Href } from 'expo-router';
import { Bluetooth, House, Layers, Settings } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, TAB_BAR_HEIGHT } from '../theme/tokens';
import { haptic } from './haptics';

const TABS: Record<string, { label: string; Icon: typeof House; href: Href }> = {
  index: { label: 'Home', Icon: House, href: '/' },
  presets: { label: 'Presets', Icon: Layers, href: '/presets' },
  devices: { label: 'Devices', Icon: Bluetooth, href: '/devices' },
  settings: { label: 'Settings', Icon: Settings, href: '/settings' },
};
const ORDER = ['index', 'presets', 'devices', 'settings'] as const;

/** Which tab the current URL belongs to ('/' is Home). */
function tabForPath(pathname: string): string {
  const first = pathname.split('/').filter(Boolean)[0];
  return first && first in TABS ? first : 'index';
}

interface TabRoute {
  key: string;
  name: string;
}

/**
 * Props React Navigation / Expo Router pass to a custom tab bar. Only used as a hint:
 * navigation goes through expo-router so it keeps working across router versions.
 */
export interface TabBarProps {
  state?: { index: number; routes: TabRoute[] };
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
export function TabBar(_props: TabBarProps) {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const active = tabForPath(pathname);
  return (
    <View
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8), height: TAB_BAR_HEIGHT + Math.max(insets.bottom, 8) }]}
      accessibilityRole="tablist"
    >
      {ORDER.map((name) => {
        const focused = active === name;
        return (
          <TabItem
            key={name}
            route={{ key: name, name }}
            focused={focused}
            onPress={() => {
              if (focused) return;
              haptic('select');
              router.navigate(TABS[name].href);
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
    zIndex: 50,
    elevation: 20,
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

import Constants from 'expo-constants';
import { router, type Href } from 'expo-router';
import { BatteryCharging, Cpu, Download, Headphones, LayoutGrid, ShieldCheck, SlidersHorizontal } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useDialogs } from '../../src/components/Dialogs';
import { ListRow } from '../../src/components/ListRow';
import { Card, Divider, PageTitle } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import type { ProtectedArea } from '../../src/state/types';
import { colors, space, type } from '../../src/theme/tokens';

const ICON = { size: 34, color: colors.text, strokeWidth: 1.5 };

const CATEGORIES: { title: string; subtitle: string; href: Href; icon: ReactNode; area?: ProtectedArea }[] = [
  {
    title: 'Device Mode',
    subtitle: 'Virtual device, desktop simulator or headphones',
    href: '/settings/device-mode',
    icon: <Cpu {...ICON} />,
    area: 'settings',
  },
  { title: 'General', subtitle: 'Language, information and reset', href: '/settings/general', icon: <LayoutGrid {...ICON} /> },
  {
    title: 'Dial Controls',
    subtitle: 'Press functions and control locking',
    href: '/settings/dials',
    icon: <SlidersHorizontal {...ICON} />,
    area: 'settings',
  },
  { title: 'Hearing & Safety', subtitle: 'Volume limits and parental controls', href: '/settings/safety', icon: <ShieldCheck {...ICON} /> },
  {
    title: 'Power & Battery',
    subtitle: 'Power saving and charging',
    href: '/settings/power',
    icon: <BatteryCharging {...ICON} />,
    area: 'settings',
  },
  {
    title: 'Headphone Preferences',
    subtitle: 'Startup behavior, lights and prompts',
    href: '/settings/preferences',
    icon: <Headphones {...ICON} />,
    area: 'settings',
  },
  {
    title: 'Firmware Update',
    subtitle: 'Manage headphone software',
    href: '/settings/firmware',
    icon: <Download {...ICON} />,
    area: 'settings',
  },
];

const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0';

export default function SettingsScreen() {
  const { requirePin } = useDialogs();
  const taps = useRef<number[]>([]);

  const open = async (href: Href, area?: ProtectedArea) => {
    if (area && !(await requirePin(area, 'Settings are protected by parental controls.'))) return;
    router.push(href);
  };

  return (
    <Screen tab>
      <PageTitle title="Settings" subtitle="Personalize your Infono experience." />
      <Card padded={false} style={styles.card}>
        {CATEGORIES.map((c, i) => (
          <View key={c.title}>
            {i > 0 ? <Divider inset={64} /> : null}
            <ListRow large icon={c.icon} title={c.title} subtitle={c.subtitle} onPress={() => open(c.href, c.area)} />
          </View>
        ))}
      </Card>
      <Pressable
        onPress={() => {
          // Hidden shortcut for demos: tap the version five times to open the hardware simulator.
          const now = Date.now();
          taps.current = [...taps.current.filter((t) => now - t < 2000), now];
          if (taps.current.length >= 5) {
            taps.current = [];
            router.push('/dev/simulator');
          }
        }}
        accessibilityRole="text"
        accessibilityLabel={`Infono version ${APP_VERSION}`}
        style={styles.version}
      >
        <Text style={[type.body, { color: colors.textSecondary }]}>Infono · Version {APP_VERSION}</Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: space.xl, paddingVertical: space.xs },
  version: { alignItems: 'center', marginTop: space.xxxl * 2, paddingVertical: space.md },
});

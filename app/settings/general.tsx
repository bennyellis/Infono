import Constants from 'expo-constants';
import { router } from 'expo-router';
import { FlaskConical, RotateCcw, TerminalSquare, TriangleAlert } from 'lucide-react-native';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useDialogs } from '../../src/components/Dialogs';
import { SubHeader } from '../../src/components/Header';
import { ListRow } from '../../src/components/ListRow';
import { Card, Divider, Note, SectionLabel, Toggle } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { DEVICE_MODE_LABELS, setDeviceMode } from '../../src/hardware';
import { useDeviceMode } from '../../src/hardware/useDeviceMode';
import { useApp } from '../../src/state';
import { colors, space } from '../../src/theme/tokens';
import { LANGUAGES } from '../../src/features/settings/constants';

export default function GeneralSettings() {
  const behavior = useApp((s) => s.behavior);
  const setBehavior = useApp((s) => s.setBehavior);
  const device = useApp((s) => s.device);
  const restoreDefaults = useApp((s) => s.restoreDefaultSettings);
  const factoryReset = useApp((s) => s.factoryReset);
  const resetting = useApp((s) => !!s.busy.factoryReset);
  const { choose, confirm, requirePin } = useDialogs();
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';
  const mode = useDeviceMode((s) => s.mode);
  const engineering = useDeviceMode((s) => s.engineering);
  const lang = LANGUAGES.find((l) => l.value === behavior.promptLanguage)?.label ?? 'English';

  const info: [string, string][] = [
    ['App version', appVersion],
    ['Platform', `${Platform.OS === 'ios' ? 'iOS' : Platform.OS === 'android' ? 'Android' : Platform.OS} ${String(Platform.Version)}`],
    ['Device mode', DEVICE_MODE_LABELS[mode].title],
  ];
  const deviceInfo: [string, string][] = device
    ? [
        ['Name', device.info.name],
        ['Model', device.info.model],
        ['Serial number', device.info.serialNumber],
        ['Hardware', device.info.hardwareRevision],
      ]
    : [];

  return (
    <Screen header={<SubHeader title="General" />}>
      <Card padded={false} style={styles.card}>
        <ListRow
          title="Language"
          value={lang}
          onPress={async () => {
            const v = await choose(
              'Language',
              LANGUAGES.map((l) => ({ ...l, selected: l.value === behavior.promptLanguage })),
            );
            if (v) setBehavior({ promptLanguage: v });
          }}
        />
      </Card>
      <View style={{ marginTop: space.sm }}>
        <Note>Sets the headphones&apos; voice-prompt language. The app itself is English-only in this version.</Note>
      </View>

      <SectionLabel>Application</SectionLabel>
      <Card padded={false} style={styles.card}>
        {info.map(([k, v], i) => (
          <View key={k}>
            {i > 0 ? <Divider /> : null}
            <ListRow title={k} value={v} />
          </View>
        ))}
      </Card>

      <SectionLabel>Device</SectionLabel>
      <Card padded={false} style={styles.card}>
        {deviceInfo.map(([k, v], i) => (
          <View key={k}>
            {i > 0 ? <Divider /> : null}
            <ListRow title={k} value={v} />
          </View>
        ))}
        <Divider />
        <ListRow
          title="Software version"
          value={device?.firmware.currentVersion ?? '—'}
          onPress={() => router.push('/settings/firmware')}
        />
      </Card>

      <SectionLabel>Reset</SectionLabel>
      <Card padded={false} style={styles.card}>
        <ListRow
          icon={<RotateCcw size={20} color={colors.text} />}
          title="Restore default settings"
          subtitle="Dials, safety limits, power and preferences. Presets are kept."
          onPress={async () => {
            if (!(await requirePin('reset'))) return;
            const ok = await confirm({
              title: 'Restore default settings?',
              message:
                'Dial actions and locks, volume limits, power and headphone preferences return to their defaults. Presets and paired devices are kept.',
              confirmLabel: 'Restore defaults',
              destructive: true,
            });
            if (ok) await restoreDefaults();
          }}
        />
        <Divider inset={44} />
        <ListRow
          icon={<TriangleAlert size={20} color={colors.danger} />}
          title="Factory reset"
          subtitle="Erase all presets, settings and simulated device data."
          destructive
          disabled={resetting}
          onPress={async () => {
            if (!(await requirePin('reset'))) return;
            const ok = await confirm({
              title: 'Factory reset?',
              message:
                'This deletes custom presets, restores built-in presets, clears parental controls and resets the simulated headphones to factory settings. This cannot be undone.',
              confirmLabel: 'Erase everything',
              destructive: true,
            });
            if (!ok) return;
            const sure = await confirm({
              title: 'Are you sure?',
              message: 'All local Infono data will be erased.',
              confirmLabel: 'Factory reset',
              destructive: true,
            });
            if (sure && (await factoryReset())) router.navigate('/');
          }}
        />
      </Card>

      <SectionLabel>Developer</SectionLabel>
      <Card padded={false} style={styles.card}>
        <ListRow
          icon={<TerminalSquare size={20} color={colors.text} />}
          title="Engineering mode"
          subtitle="Protocol inspector, firmware telemetry and the simulator's engineering view."
          chevron={false}
          right={<Toggle value={engineering} label="Engineering mode" onChange={(v) => setDeviceMode({ engineering: v })} />}
        />
        {engineering ? (
          <>
            <Divider inset={44} />
            <ListRow icon={<TerminalSquare size={20} color={colors.text} />} title="Open engineering" onPress={() => router.push('/engineering')} />
          </>
        ) : null}
        {__DEV__ ? (
          <>
            <Divider inset={44} />
            <ListRow
              icon={<FlaskConical size={20} color={colors.text} />}
              title="Hardware simulator"
              subtitle="Demo device only: battery, connection, dials, firmware and failures."
              onPress={() => router.push('/dev/simulator')}
            />
          </>
        ) : null}
      </Card>
      <Text style={{ height: space.xl }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: space.lg },
});

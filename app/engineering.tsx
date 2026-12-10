import { router } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SubHeader } from '../src/components/Header';
import { ListRow } from '../src/components/ListRow';
import { Button, Card, Divider, Note, SectionLabel } from '../src/components/primitives';
import { Screen } from '../src/components/Screen';
import { DEVICE_MODE_LABELS, FirmwareInfonoDeviceAdapter, getDeviceAdapter } from '../src/hardware';
import { protocolLog } from '../src/hardware/protocolLog';
import { useDeviceMode } from '../src/hardware/useDeviceMode';
import { useApp } from '../src/state';
import { colors, radius, space, type } from '../src/theme/tokens';
import type { Telemetry } from '../protocol/ts/infono-protocol';

const subscribe = (cb: () => void) => protocolLog.subscribe(cb);
const db = (x: number) => (x > 1e-6 ? `${(20 * Math.log10(x)).toFixed(1)} dBFS` : '−∞');

/** Engineering Mode: firmware identity, protocol inspector and live telemetry for firmware-backed devices. */
export default function EngineeringScreen() {
  const mode = useDeviceMode((s) => s.mode);
  const connection = useApp((s) => s.device?.connection);
  useSyncExternalStore(subscribe, () => protocolLog.version);
  const entries = protocolLog.list();
  const current = getDeviceAdapter().current;
  const fw = current instanceof FirmwareInfonoDeviceAdapter ? current : null;
  const hello = fw?.deviceHello ?? null;
  const [tel, setTel] = useState<Telemetry | null>(null);

  useEffect(() => {
    if (!fw || connection !== 'connected') return;
    const t = setInterval(() => {
      fw.protocolClient
        ?.telemetry()
        .then(setTel)
        .catch(() => undefined);
    }, 500);
    return () => clearInterval(t);
  }, [fw, connection]);

  const rows: [string, string][] = [
    ['Device mode', DEVICE_MODE_LABELS[mode].title],
    ['Connection', connection ?? '—'],
    ['Firmware', hello ? `${hello.firmwareVersion} (protocol v${hello.protocolVersion})` : '—'],
    ['Parameters / drivers', hello ? `${hello.paramCount} / ${hello.driverCount}` : '—'],
    ['Session', hello ? hello.authState : '—'],
    ['Latency (algorithmic)', tel ? `${tel.latencyMs.toFixed(1)} ms` : '—'],
  ];

  return (
    <Screen header={<SubHeader title="Engineering" />}>
      <Card padded={false} style={styles.card}>
        {rows.map(([k, v], i) => (
          <View key={k}>
            {i > 0 ? <Divider /> : null}
            <ListRow title={k} value={v} />
          </View>
        ))}
      </Card>
      {!fw ? (
        <View style={{ marginTop: space.sm }}>
          <Note>Engineering data needs a firmware-backed device: choose Virtual device or Remote desktop simulator.</Note>
        </View>
      ) : null}
      {mode === 'virtual' ? (
        <View style={{ marginTop: space.md }}>
          <Button
            label="Open simulator engineering view"
            variant="secondary"
            onPress={() => router.push({ pathname: '/virtual', params: { view: 'engineering' } })}
          />
        </View>
      ) : null}

      {tel ? (
        <>
          <SectionLabel>Driver levels (RMS, firmware telemetry)</SectionLabel>
          <Card style={styles.mono}>
            {tel.drivers.map((d, i) => (
              <Text key={i} style={styles.logLine}>
                {`${String(i).padStart(2, ' ')} ${['env', 'env', 'env', 'env', 'env', 'env', 'mus', 'mus', 'mus', 'mus', 'mus', 'mus'][i]} ${i % 6 < 3 ? 'L' : 'R'} ${['low ', 'mid ', 'high'][i % 3]}  ${db(d.rms)}${d.clipCount ? `  clips ${d.clipCount}` : ''}`}
              </Text>
            ))}
          </Card>
        </>
      ) : null}

      <SectionLabel right={<Text style={type.caption} onPress={() => protocolLog.clear()}>Clear</Text>}>Protocol log</SectionLabel>
      <Card style={styles.mono}>
        <ScrollView style={{ maxHeight: 320 }} nestedScrollEnabled>
          {entries.length === 0 ? <Text style={type.caption}>No frames yet.</Text> : null}
          {[...entries].reverse().map((e, i) => (
            <Text key={`${e.at}-${i}`} style={[styles.logLine, { color: e.dir === 'tx' ? colors.textSecondary : colors.text }]}>
              {`${e.dir === 'tx' ? '→' : '←'} ${e.text}`}
            </Text>
          ))}
        </ScrollView>
      </Card>
      <Text style={{ height: space.xl }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: space.lg },
  mono: { borderRadius: radius.md },
  logLine: { fontFamily: 'Courier', fontSize: 11, color: colors.text, marginVertical: 1 },
});

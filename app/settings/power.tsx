import { StyleSheet, Text, View } from 'react-native';
import { SubHeader } from '../../src/components/Header';
import { Card, Divider, Note, Segmented, SectionLabel, Toggle } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { BatteryIndicator } from '../../src/components/Status';
import { useApp } from '../../src/state';
import { space, type } from '../../src/theme/tokens';
import type { AutoOffMinutes, ChargeLimit } from '../../src/types/device';

const AUTO_OFF: { value: string; label: string }[] = [
  { value: '0', label: 'Never' },
  { value: '10', label: '10 m' },
  { value: '30', label: '30 m' },
  { value: '60', label: '1 h' },
  { value: '120', label: '2 h' },
];

const CHARGE: { value: string; label: string }[] = [
  { value: '80', label: '80%' },
  { value: '90', label: '90%' },
  { value: '100', label: '100%' },
];

function ToggleRow({
  title,
  subtitle,
  value,
  onChange,
}: {
  title: string;
  subtitle: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={{ flex: 1 }}>
        <Text style={type.body}>{title}</Text>
        <Text style={[type.caption, { marginTop: 2 }]}>{subtitle}</Text>
      </View>
      <Toggle value={value} label={title} onChange={onChange} />
    </View>
  );
}

export default function PowerBattery() {
  const power = useApp((s) => s.power);
  const setPower = useApp((s) => s.setPower);
  const battery = useApp((s) => s.device?.battery);
  const connected = useApp((s) => s.device?.connection === 'connected');

  return (
    <Screen header={<SubHeader title="Power & Battery" />}>
      {battery ? (
        <Card style={styles.batt}>
          <BatteryIndicator level={battery.level} charging={battery.charging} width={56} dimmed={!connected} unknown={battery.known === false} />
          <Text style={[type.caption, { flex: 1, textAlign: 'right' }]}>
            {battery.known === false ? 'Simulated device — no battery' : !connected ? 'Last known level' : battery.charging ? `Charging to ${power.chargeLimit}%` : 'Headphone battery'}
          </Text>
        </Card>
      ) : null}

      <SectionLabel>Automatic power-off</SectionLabel>
      <Segmented
        label="Automatic power-off timer"
        options={AUTO_OFF}
        value={String(power.autoOffMinutes)}
        onChange={(v) => setPower({ autoOffMinutes: Number(v) as AutoOffMinutes })}
      />
      <View style={{ marginTop: space.sm }}>
        <Note>Turns the headphones off after this long with no audio playing and no controls used.</Note>
      </View>

      <SectionLabel>Charging limit</SectionLabel>
      <Segmented
        label="Charging limit"
        options={CHARGE}
        value={String(power.chargeLimit)}
        onChange={(v) => setPower({ chargeLimit: Number(v) as ChargeLimit })}
      />
      <View style={{ marginTop: space.sm }}>
        <Note>Stopping below 100% can reduce long-term battery wear.</Note>
      </View>

      <SectionLabel>Battery</SectionLabel>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        <ToggleRow
          title="Battery optimization"
          subtitle="Reduces background activity on the headphones to extend listening time."
          value={power.batteryOptimization}
          onChange={(v) => setPower({ batteryOptimization: v })}
        />
        <Divider />
        <ToggleRow
          title="Low-battery alerts"
          subtitle="Notify in the app when the battery runs low."
          value={power.lowBatteryAlerts}
          onChange={(v) => setPower({ lowBatteryAlerts: v })}
        />
        {power.lowBatteryAlerts ? (
          <View style={{ paddingBottom: space.md, gap: space.sm }}>
            <Text style={type.caption}>Alert at</Text>
            <Segmented
              label="Low battery threshold"
              options={[
                { value: '10', label: '10%' },
                { value: '15', label: '15%' },
                { value: '20', label: '20%' },
              ]}
              value={String(power.lowBatteryThreshold)}
              onChange={(v) => setPower({ lowBatteryThreshold: Number(v) as 10 | 15 | 20 })}
            />
          </View>
        ) : null}
      </Card>
      <View style={{ marginTop: space.md }}>
        <Note>These settings apply to the simulated headphones only. They never change your phone&apos;s own battery behaviour.</Note>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  batt: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
});

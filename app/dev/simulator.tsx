import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SubHeader } from '../../src/components/Header';
import { Button, Card, Note, Segmented, SectionLabel, Toggle } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { BatteryIndicator, CONNECTION_LABEL, StatusDot } from '../../src/components/Status';
import { ParamSlider } from '../../src/features/effects/controls';
import { DialSimulator } from '../../src/features/settings/DialSimulator';
import { getDeviceAdapter, type FirmwareScenario } from '../../src/hardware';
import { useApp } from '../../src/state';
import { space, type } from '../../src/theme/tokens';

/**
 * Development-only hardware simulator. Every control here drives the mock adapter's
 * HardwareSimulator hooks — the same path real hardware events will take.
 */
export default function SimulatorScreen() {
  const sim = getDeviceAdapter().simulator;
  const device = useApp((s) => s.device);
  const [latency, setLatency] = useState(sim?.getLatency() ?? 0);
  const [scenario, setScenario] = useState<FirmwareScenario>(sim?.getFirmwareScenario() ?? 'updateAvailable');

  if (!sim || !device) {
    return (
      <Screen header={<SubHeader title="Hardware simulator" />}>
        <Text style={type.bodyMuted}>The simulator is only available with the mock device adapter.</Text>
      </Screen>
    );
  }

  const others = device.sources.filter((s) => !s.isThisDevice);

  return (
    <Screen header={<SubHeader title="Hardware simulator" />}>
      <Card style={styles.status}>
        <StatusDot state={device.paired ? device.connection : 'notPaired'} />
        <Text style={[type.body, { flex: 1 }]}>{device.paired ? CONNECTION_LABEL[device.connection] : 'Not paired'}</Text>
        <BatteryIndicator level={device.battery.level} charging={device.battery.charging} />
      </Card>

      <SectionLabel>Battery</SectionLabel>
      <Card>
        <ParamSlider
          label="Battery level"
          value={device.battery.level}
          min={0}
          max={100}
          unit="%"
          onChange={(v) => sim.setBatteryLevel(v)}
        />
        <View style={styles.row}>
          <Text style={[type.body, { flex: 1 }]}>Charging</Text>
          <Toggle value={device.battery.charging} label="Charging" onChange={(v) => sim.setCharging(v)} />
        </View>
        <Button compact variant="secondary" label="Advance clock 10 minutes" onPress={() => sim.advanceTime(10 * 60_000)} />
      </Card>

      <SectionLabel>Connection</SectionLabel>
      <View style={styles.buttons}>
        <Button style={{ flex: 1 }} variant="danger" label="Lose connection" onPress={() => sim.simulateConnectionLoss()} />
        <Button style={{ flex: 1 }} label="Reconnect" onPress={() => sim.simulateReconnect()} />
      </View>

      <SectionLabel>Dials</SectionLabel>
      <DialSimulator />
      <View style={[styles.buttons, { marginTop: space.md }]}>
        <Button style={{ flex: 1 }} compact variant="secondary" label="L −" onPress={() => sim.rotateDial('left', -1)} />
        <Button style={{ flex: 1 }} compact variant="secondary" label="L +" onPress={() => sim.rotateDial('left', 1)} />
        <Button style={{ flex: 1 }} compact variant="secondary" label="R −" onPress={() => sim.rotateDial('right', -1)} />
        <Button style={{ flex: 1 }} compact variant="secondary" label="R +" onPress={() => sim.rotateDial('right', 1)} />
      </View>
      <View style={[styles.buttons, { marginTop: space.sm }]}>
        <Button style={{ flex: 1 }} compact variant="secondary" label="L single" onPress={() => sim.pressDial('left', 'single')} />
        <Button style={{ flex: 1 }} compact variant="secondary" label="L double" onPress={() => sim.pressDial('left', 'double')} />
        <Button style={{ flex: 1 }} compact variant="secondary" label="R single" onPress={() => sim.pressDial('right', 'single')} />
        <Button style={{ flex: 1 }} compact variant="secondary" label="R double" onPress={() => sim.pressDial('right', 'double')} />
      </View>

      <SectionLabel>Multipoint</SectionLabel>
      <Card style={{ gap: space.sm }}>
        <Text style={type.caption}>Simulate another device connecting by itself (e.g. a laptop starting playback).</Text>
        {others.map((s) => (
          <Button
            key={s.id}
            compact
            variant="secondary"
            label={`${s.name} connects`}
            disabled={s.connected}
            onPress={() => sim.simulateSourceConnect(s.id)}
          />
        ))}
      </Card>

      <SectionLabel>Firmware</SectionLabel>
      <Segmented<FirmwareScenario>
        label="Firmware scenario"
        options={[
          { value: 'updateAvailable', label: 'Update' },
          { value: 'upToDate', label: 'Up to date' },
          { value: 'failDownload', label: 'Fails' },
        ]}
        value={scenario}
        onChange={(v) => {
          setScenario(v);
          sim.setFirmwareScenario(v);
        }}
      />

      <SectionLabel>Transport</SectionLabel>
      <Card>
        <ParamSlider
          label="Command latency"
          value={latency}
          min={0}
          max={1500}
          step={10}
          unit=" ms"
          onChange={(v) => {
            setLatency(v);
            sim.setLatency(v);
          }}
        />
        <View style={styles.buttons}>
          <Button style={{ flex: 1 }} compact variant="danger" label="Fail next command" onPress={() => sim.failNextCommands(1)} />
          <Button style={{ flex: 1 }} compact variant="danger" label="Fail next 5" onPress={() => sim.failNextCommands(5)} />
        </View>
      </Card>
      <View style={{ marginTop: space.lg }}>
        <Note>Developer tool. Changes affect only the simulated headphones and are visible everywhere in the app.</Note>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
  buttons: { flexDirection: 'row', gap: space.sm },
});

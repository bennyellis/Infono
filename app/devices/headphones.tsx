import { router } from 'expo-router';
import { Image, StyleSheet, Text, View } from 'react-native';
import { SubHeader } from '../../src/components/Header';
import { ListRow } from '../../src/components/ListRow';
import { Card, Divider, Note } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { BatteryIndicator, CONNECTION_LABEL, StatusDot } from '../../src/components/Status';
import { useApp } from '../../src/state';
import { space, type } from '../../src/theme/tokens';

const headphones = require('../../assets/images/headphones.png');

export default function HeadphoneDetail() {
  const device = useApp((s) => s.device);
  if (!device) return null;
  const { info, battery } = device;
  const rows: [string, string][] = [
    ['Model', info.model],
    ['Serial number', info.serialNumber],
    ['Firmware', info.firmwareVersion],
    ['Hardware', info.hardwareRevision],
    ['Multipoint', device.multipoint ? 'On' : 'Off'],
    ['ANC', device.audio.anc ? 'On' : 'Off'],
    ['Playback', device.playback === 'playing' ? 'Playing' : 'Paused'],
  ];
  return (
    <Screen header={<SubHeader title={info.name} />}>
      <View style={styles.hero}>
        <Image
          source={headphones}
          style={{ width: 180, height: 197, opacity: device.connection === 'connected' ? 1 : 0.4 }}
          resizeMode="contain"
        />
        <View style={styles.status}>
          <StatusDot state={device.paired ? device.connection : 'notPaired'} />
          <Text style={type.body}>{device.paired ? CONNECTION_LABEL[device.connection] : 'Not paired'}</Text>
          <View style={{ width: 16 }} />
          <BatteryIndicator level={battery.level} charging={battery.charging} dimmed={device.connection !== 'connected'} unknown={battery.known === false} />
        </View>
      </View>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        {rows.map(([k, v], i) => (
          <View key={k}>
            {i > 0 ? <Divider /> : null}
            <ListRow title={k} value={v} />
          </View>
        ))}
      </Card>
      <Card padded={false} style={{ paddingHorizontal: space.lg, marginTop: space.lg }}>
        <ListRow title="Firmware update" onPress={() => router.push('/settings/firmware')} />
        <Divider />
        <ListRow title="Power & battery settings" onPress={() => router.push('/settings/power')} />
        <Divider />
        <ListRow title="Dial controls" onPress={() => router.push('/settings/dials')} />
      </Card>
      <View style={{ marginTop: space.md }}>
        <Note>
          Simulated device. Model name, serial format and hardware details will be confirmed when production hardware is available.
        </Note>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: space.lg, gap: space.md },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

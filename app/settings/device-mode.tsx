import { router } from 'expo-router';
import { Check, Cpu, Laptop, Smartphone, Sparkles } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { SubHeader } from '../../src/components/Header';
import { ListRow } from '../../src/components/ListRow';
import { Button, Card, Divider, Note, SectionLabel } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { DEVICE_MODE_LABELS, setDeviceMode, type DeviceMode } from '../../src/hardware';
import { useDeviceMode } from '../../src/hardware/useDeviceMode';
import { useApp } from '../../src/state';
import { colors, radius, space, type } from '../../src/theme/tokens';

const ICONS: Record<DeviceMode, typeof Cpu> = { virtual: Smartphone, remote: Laptop, physical: Cpu, demo: Sparkles };
const ORDER: DeviceMode[] = ['virtual', 'remote', 'physical', 'demo'];

export default function DeviceModeSettings() {
  const mode = useDeviceMode((s) => s.mode);
  const remote = useDeviceMode((s) => s.remote);
  const connection = useApp((s) => s.device?.connection);
  const toast = useApp((s) => s.toast);
  const [url, setUrl] = useState(remote.url);
  const [room, setRoom] = useState(remote.room);
  const [pin, setPin] = useState(remote.pin);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setUrl(remote.url);
    setRoom(remote.room);
  }, [remote.url, remote.room]);

  const choose = async (m: DeviceMode) => {
    if (m === mode && m !== 'remote') return;
    if (m === 'remote' && (!url.trim() || pin.replace(/\D/g, '').length !== 6)) {
      toast('Enter the relay address and the 6-digit PIN shown by the desktop simulator, then tap Connect.', 'info');
      return;
    }
    setBusy(true);
    try {
      await setDeviceMode(m === 'remote' ? { mode: m, remote: { url: url.trim(), room: room.trim() || 'infono', pin } } : { mode: m });
    } finally {
      setBusy(false);
    }
  };

  const status = connection === 'connected' ? 'Connected' : connection === 'connecting' ? 'Connecting…' : 'Not connected';

  return (
    <Screen header={<SubHeader title="Device Mode" />}>
      <Card padded={false} style={styles.card}>
        {ORDER.map((m, i) => {
          const Icon = ICONS[m];
          return (
            <View key={m}>
              {i > 0 ? <Divider inset={44} /> : null}
              <ListRow
                icon={<Icon size={20} color={colors.text} />}
                title={DEVICE_MODE_LABELS[m].title}
                subtitle={DEVICE_MODE_LABELS[m].subtitle}
                right={m === mode ? <Check size={20} color={colors.accent} /> : undefined}
                chevron={false}
                disabled={busy}
                onPress={() => choose(m)}
              />
            </View>
          );
        })}
      </Card>
      <View style={{ marginTop: space.sm }}>
        <Note>
          Current: {DEVICE_MODE_LABELS[mode].title} · {status}
        </Note>
      </View>

      {mode === 'physical' ? (
        <View style={{ marginTop: space.md }}>
          <Note tone="warning">
            No compatible Infono headphones exist yet, so this mode cannot connect. It activates once a hardware sample with the Infono
            firmware is available.
          </Note>
        </View>
      ) : null}

      {mode === 'virtual' ? (
        <>
          <SectionLabel>Virtual device</SectionLabel>
          <Note>
            The real Infono firmware runs on this phone. Your microphone feeds the environmental channel and demo audio feeds the music
            channel. Use wired headphones; live microphone monitoring stays off until you enable it in the simulator.
          </Note>
          <View style={{ marginTop: space.md }}>
            <Button label="Open the virtual Infono" variant="secondary" onPress={() => router.push({ pathname: '/virtual', params: { view: 'consumer' } })} />
          </View>
        </>
      ) : null}

      <SectionLabel>Remote desktop simulator</SectionLabel>
      <Text style={[type.label, styles.label]}>Relay address</Text>
      <TextInput
        value={url}
        onChangeText={setUrl}
        placeholder="192.168.1.20:8787"
        placeholderTextColor={colors.textFaint}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        style={styles.input}
        accessibilityLabel="Relay address"
      />
      <Text style={[type.label, styles.label]}>Room</Text>
      <TextInput
        value={room}
        onChangeText={setRoom}
        placeholder="infono"
        placeholderTextColor={colors.textFaint}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
        accessibilityLabel="Room name"
      />
      <Text style={[type.label, styles.label]}>PIN</Text>
      <TextInput
        value={pin}
        onChangeText={(t) => setPin(t.replace(/\D/g, '').slice(0, 6))}
        placeholder="6 digits shown on the desktop"
        placeholderTextColor={colors.textFaint}
        keyboardType="number-pad"
        secureTextEntry
        style={styles.input}
        accessibilityLabel="Pairing PIN"
      />
      <View style={{ marginTop: space.md }}>
        <Button label={mode === 'remote' ? 'Reconnect' : 'Connect'} onPress={() => choose('remote')} loading={busy} disabled={busy} />
      </View>
      <View style={{ marginTop: space.sm, marginBottom: space.xl }}>
        <Note>
          Start the relay on your computer with `node tools/relay/infono-relay.mjs`, open the desktop simulator and choose “Allow phone
          control”. The PIN proves to the firmware that this phone may control it; the relay only forwards bytes. Traffic is not
          encrypted, so use a trusted local network.
        </Note>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: space.lg },
  label: { marginTop: space.md, marginBottom: space.xs },
  input: {
    ...type.body,
    fontSize: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    minHeight: 52,
  },
});

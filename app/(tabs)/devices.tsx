import { router } from 'expo-router';
import { ArrowUpDown, ChevronRight, Link2, Link2Off, MonitorSmartphone, Pencil, Plus, Trash2 } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useDialogs } from '../../src/components/Dialogs';
import { SourceIcon } from '../../src/components/icons';
import { ListRow } from '../../src/components/ListRow';
import { Button, Card, Divider, PageTitle, PressableScale, SectionLabel, Toggle } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { BatteryIndicator, CONNECTION_LABEL, StatusDot } from '../../src/components/Status';
import { sourceStatus } from '../../src/features/devices/sourceStatus';
import { useApp } from '../../src/state';
import { colors, space, type } from '../../src/theme/tokens';

const headphones = require('../../assets/images/headphones.png');

function ActionButton({
  icon,
  label,
  onPress,
  disabled,
  busy,
}: {
  icon: ReactNode;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <PressableScale onPress={onPress} disabled={disabled || busy} accessibilityLabel={label} style={styles.action}>
      <View style={styles.actionCircle}>{busy ? <ActivityIndicator color={colors.text} size="small" /> : icon}</View>
      <Text style={[type.body, { fontSize: 14 }]}>{label}</Text>
    </PressableScale>
  );
}

function HeadphoneCard() {
  const device = useApp((s) => s.device);
  const busy = useApp((s) => s.busy);
  const connect = useApp((s) => s.connect);
  const disconnect = useApp((s) => s.disconnect);
  const rename = useApp((s) => s.renameHeadphones);
  const forget = useApp((s) => s.forgetHeadphones);
  const { confirm, prompt } = useDialogs();
  if (!device) return null;

  if (!device.paired) {
    return (
      <Card style={styles.empty}>
        <Image source={headphones} style={{ width: 120, height: 131, opacity: 0.4 }} resizeMode="contain" />
        <Text style={type.headline}>No headphones paired</Text>
        <Text style={[type.bodyMuted, { textAlign: 'center' }]}>Put your Infono headphones in pairing mode, then search.</Text>
        <Button label="Pair headphones" onPress={() => router.push('/devices/pair?target=headphones')} style={{ alignSelf: 'stretch' }} />
      </Card>
    );
  }

  const connected = device.connection === 'connected';
  const transitioning = device.connection === 'connecting' || device.connection === 'disconnecting';
  return (
    <Card active={connected} padded={false} style={styles.hpCard}>
      <PressableScale
        onPress={() => router.push('/devices/headphones')}
        scaleTo={0.99}
        accessibilityLabel={`${device.info.name}, ${CONNECTION_LABEL[device.connection]}, ${device.battery.known === false ? 'no battery reported' : `battery ${device.battery.level} percent`}`}
        accessibilityHint="Shows device details"
        style={styles.hpTop}
      >
        <Image source={headphones} style={[styles.hpImage, !connected && { opacity: 0.4 }]} resizeMode="contain" />
        <View style={{ flex: 1, gap: space.sm }}>
          <Text style={[type.title, { fontSize: 21 }]} numberOfLines={2}>
            {device.info.name}
          </Text>
          <View style={styles.inline}>
            <StatusDot state={device.connection} />
            <Text style={[type.body, { fontSize: 17 }]}>{CONNECTION_LABEL[device.connection]}</Text>
          </View>
          <BatteryIndicator level={device.battery.level} charging={device.battery.charging} dimmed={!connected} unknown={device.battery.known === false} />
        </View>
        <ChevronRight size={22} color={colors.text} />
      </PressableScale>
      <View style={styles.actions}>
        {connected || device.connection === 'disconnecting' ? (
          <ActionButton
            icon={<Link2Off size={22} color={colors.text} strokeWidth={1.7} />}
            label="Disconnect"
            busy={!!busy.disconnect || transitioning}
            onPress={async () => {
              const ok = await confirm({
                title: 'Disconnect headphones?',
                message: 'Headphone controls will be unavailable until you reconnect. Your settings are kept.',
                confirmLabel: 'Disconnect',
              });
              if (ok) disconnect();
            }}
          />
        ) : (
          <ActionButton
            icon={<Link2 size={22} color={colors.text} strokeWidth={1.7} />}
            label="Connect"
            busy={!!busy.connect || transitioning}
            onPress={connect}
          />
        )}
        <ActionButton
          icon={<Pencil size={20} color={colors.text} strokeWidth={1.7} />}
          label="Rename"
          disabled={!connected}
          onPress={async () => {
            const name = await prompt({ title: 'Rename headphones', initialValue: device.info.name, maxLength: 32 });
            if (name) rename(name);
          }}
        />
        <ActionButton
          icon={<Trash2 size={20} color={colors.text} strokeWidth={1.7} />}
          label="Forget"
          busy={!!busy.forget}
          onPress={async () => {
            const ok = await confirm({
              title: `Forget ${device.info.name}?`,
              message:
                'The headphones will be unpaired from this phone. You can pair them again from this page. App presets and settings are kept.',
              confirmLabel: 'Forget device',
              destructive: true,
            });
            if (ok) forget();
          }}
        />
      </View>
    </Card>
  );
}

function SourcesSection() {
  const device = useApp((s) => s.device);
  const busy = useApp((s) => s.busy);
  const setMultipoint = useApp((s) => s.setMultipoint);
  if (!device?.paired) return null;
  const connected = device.connection === 'connected';
  return (
    <Animated.View entering={FadeIn}>
      <Card style={[styles.multi, !connected && { opacity: 0.5 }]}>
        <MonitorSmartphone size={30} color={colors.text} strokeWidth={1.5} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { fontSize: 18 }]}>Multipoint Connection</Text>
          <Text style={[type.body, { color: colors.textSecondary, fontSize: 14, marginTop: 2 }]}>Connect to two devices at once.</Text>
        </View>
        <Toggle value={device.multipoint} label="Multipoint connection" disabled={!connected} onChange={(v) => setMultipoint(v)} />
      </Card>

      <SectionLabel
        right={
          <PressableScale
            onPress={() => router.push('/devices/pair?target=source')}
            disabled={!connected}
            accessibilityLabel="Pair new device"
            style={styles.pairLink}
            hitSlop={8}
          >
            <Plus size={20} color={colors.accent} />
            <Text style={[type.body, { color: colors.accent, fontSize: 16 }]}>Pair New Device</Text>
          </PressableScale>
        }
      >
        Paired Devices
      </SectionLabel>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        {device.sources.map((s, i) => (
          <Animated.View key={s.id} layout={LinearTransition.duration(200)}>
            {i > 0 ? <Divider inset={56} /> : null}
            <ListRow
              icon={
                <View style={styles.srcIcon}>
                  <SourceIcon kind={s.kind} size={28} />
                </View>
              }
              title={s.name}
              subtitle={sourceStatus(s, device.activeSourceId, connected)}
              right={
                busy[`source:${s.id}`] ? (
                  <ActivityIndicator color={colors.textMuted} size="small" />
                ) : (
                  <StatusDot state={connected && s.connected ? 'connected' : 'disconnected'} size={10} />
                )
              }
              onPress={() => router.push(`/devices/source/${s.id}`)}
            />
          </Animated.View>
        ))}
      </Card>
      <Card padded={false} style={{ marginTop: space.lg, paddingHorizontal: space.lg }}>
        <ListRow
          icon={<ArrowUpDown size={26} color={colors.text} strokeWidth={1.6} />}
          title="Connection Priority"
          subtitle="Choose which device takes audio when multiple are connected."
          onPress={() => router.push('/devices/priority')}
        />
      </Card>
      {busy.connect ? <ActivityIndicator style={{ marginTop: space.md }} color={colors.accent} /> : null}
    </Animated.View>
  );
}

export default function DevicesScreen() {
  return (
    <Screen tab>
      <PageTitle title="Devices" subtitle="Manage your Infono headphones and connections." />
      <HeadphoneCard />
      <View style={{ height: space.lg }} />
      <SourcesSection />
    </Screen>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: space.md, paddingVertical: space.xxl },
  hpCard: { paddingBottom: space.lg },
  hpTop: { flexDirection: 'row', alignItems: 'center', gap: space.lg, padding: space.lg, paddingBottom: space.sm },
  hpImage: { width: 128, height: 140 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: space.md },
  action: { alignItems: 'center', gap: 6, minWidth: 84 },
  actionCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  multi: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  pairLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  srcIcon: { width: 36, alignItems: 'center' },
});

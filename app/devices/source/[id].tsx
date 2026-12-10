import { router, useLocalSearchParams } from 'expo-router';
import { Link2, Link2Off, Pencil, Radio, Trash2 } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { useDialogs } from '../../../src/components/Dialogs';
import { SubHeader } from '../../../src/components/Header';
import { SourceIcon } from '../../../src/components/icons';
import { ListRow } from '../../../src/components/ListRow';
import { Card, Divider, Note } from '../../../src/components/primitives';
import { Screen } from '../../../src/components/Screen';
import { sourceStatus } from '../../../src/features/devices/sourceStatus';
import { useApp } from '../../../src/state';
import { colors, space, type } from '../../../src/theme/tokens';

export default function SourceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const device = useApp((s) => s.device);
  const source = device?.sources.find((s) => s.id === id);
  const busy = useApp((s) => !!s.busy[`source:${id}`]);
  const connectSource = useApp((s) => s.connectSource);
  const disconnectSource = useApp((s) => s.disconnectSource);
  const setActive = useApp((s) => s.setActiveSource);
  const rename = useApp((s) => s.renameSource);
  const remove = useApp((s) => s.removeSource);
  const { confirm, prompt } = useDialogs();

  if (!device || !source) {
    return (
      <Screen header={<SubHeader title="Device" />}>
        <Text style={type.bodyMuted}>This device is no longer paired.</Text>
      </Screen>
    );
  }
  const hpConnected = device.connection === 'connected';
  const index = device.sources.findIndex((s) => s.id === source.id);
  const isActive = device.activeSourceId === source.id;
  const otherConnected = device.sources.filter((s) => s.connected && s.id !== source.id).length;
  const limit = device.multipoint ? 2 : 1;

  return (
    <Screen header={<SubHeader title={source.name} />}>
      <View style={styles.hero}>
        <SourceIcon kind={source.kind} size={56} />
        <Text style={[type.title, { marginTop: space.md }]}>{source.name}</Text>
        <Text style={[type.bodyMuted, { marginTop: 4 }]}>{sourceStatus(source, device.activeSourceId, hpConnected)}</Text>
        <Text style={[type.caption, { marginTop: 4 }]}>
          Priority {index + 1} of {device.sources.length}
        </Text>
      </View>
      {!hpConnected ? (
        <Card style={{ marginBottom: space.lg }}>
          <Note tone="warning">Connect your headphones to manage audio sources.</Note>
        </Card>
      ) : null}
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        {source.connected ? (
          <ListRow
            icon={<Link2Off size={22} color={colors.text} />}
            title={source.isThisDevice ? 'Disconnect audio' : 'Disconnect'}
            subtitle={source.isThisDevice ? 'App control stays available.' : undefined}
            disabled={!hpConnected || busy}
            onPress={() => disconnectSource(source.id)}
            chevron={false}
          />
        ) : (
          <ListRow
            icon={<Link2 size={22} color={colors.text} />}
            title="Connect"
            subtitle={
              otherConnected >= limit
                ? `${limit === 1 ? 'Multipoint is off' : 'Two devices are already connected'} — the lowest-priority device will be disconnected.`
                : undefined
            }
            disabled={!hpConnected || busy}
            onPress={() => connectSource(source.id)}
            chevron={false}
          />
        )}
        <Divider inset={44} />
        <ListRow
          icon={<Radio size={22} color={isActive ? colors.accent : colors.text} />}
          title={isActive ? 'Active audio source' : 'Make active audio source'}
          subtitle={
            isActive
              ? 'This device is currently playing through the headphones.'
              : source.connected
                ? 'Switch headphone audio to this device.'
                : 'Connect first to switch audio to it.'
          }
          disabled={!hpConnected || busy || !source.connected || isActive}
          onPress={() => setActive(source.id)}
          chevron={false}
        />
        <Divider inset={44} />
        <ListRow
          icon={<Pencil size={20} color={colors.text} />}
          title="Rename"
          disabled={!hpConnected}
          onPress={async () => {
            const name = await prompt({ title: 'Rename device', initialValue: source.name, maxLength: 32 });
            if (name) rename(source.id, name);
          }}
          chevron={false}
        />
        {!source.isThisDevice ? (
          <>
            <Divider inset={44} />
            <ListRow
              icon={<Trash2 size={20} color={colors.danger} />}
              title="Remove device"
              destructive
              disabled={!hpConnected}
              onPress={async () => {
                const ok = await confirm({
                  title: `Remove ${source.name}?`,
                  message: 'It will be unpaired from your headphones and must be paired again to reconnect.',
                  confirmLabel: 'Remove',
                  destructive: true,
                });
                if (ok) {
                  await remove(source.id);
                  router.back();
                }
              }}
              chevron={false}
            />
          </>
        ) : null}
      </Card>
      <ListRow title="Change connection priority" onPress={() => router.push('/devices/priority')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: space.xl },
});

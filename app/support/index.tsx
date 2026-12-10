import Constants from 'expo-constants';
import { router } from 'expo-router';
import { BookOpen, Cable, Download, LifeBuoy, MessageCircle, Rocket, Shield, SlidersVertical, Wrench } from 'lucide-react-native';
import { Share, StyleSheet, Text, View } from 'react-native';
import { SubHeader } from '../../src/components/Header';
import { ListRow } from '../../src/components/ListRow';
import { Button, Card, Divider, Note, SectionLabel } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { FLOWS } from '../../src/features/support/content';
import { appStore } from '../../src/state';
import { colors, space, type } from '../../src/theme/tokens';

const I = { size: 24, color: colors.text, strokeWidth: 1.6 };

const TOPICS = [
  { id: 'getting-started', title: 'Getting Started', icon: <Rocket {...I} /> },
  { id: 'features', title: 'Features & Controls', icon: <SlidersVertical {...I} /> },
  { id: 'updates', title: 'Firmware & App Updates', icon: <Download {...I} /> },
  { id: 'warranty', title: 'Warranty & Returns', icon: <Shield {...I} /> },
  { id: 'manual', title: 'User Manual', icon: <BookOpen {...I} /> },
  { id: 'connection', title: 'Connection Help', icon: <Cable {...I} /> },
];

function diagnostics(): string {
  const s = appStore.getState();
  const d = s.device;
  return [
    'Infono diagnostic summary (simulated hardware)',
    `App: ${Constants.expoConfig?.version ?? '1.0.0'}`,
    `Headphones: ${d?.info.name ?? '—'} · ${d?.paired ? d.connection : 'not paired'} · battery ${d?.battery.known === false ? 'n/a (simulated)' : `${d?.battery.level ?? '—'}%`}`,
    `Firmware: ${d?.firmware.currentVersion ?? '—'}`,
    `Preset: ${s.presets.find((p) => p.id === s.activePresetId)?.name ?? 'none'}`,
    `Volumes: env ${s.audio.volumes.environment}% music ${s.audio.volumes.music}% · ANC ${s.audio.anc ? 'on' : 'off'}`,
    `Dial locks: L ${s.dials.left.lock} / R ${s.dials.right.lock}`,
    `Limits: music ${s.safety.maxMusicVolume}% env ${s.safety.maxEnvironmentVolume}%`,
    `Multipoint: ${d?.multipoint ? 'on' : 'off'} · sources connected: ${d?.sources.filter((x) => x.connected).length ?? 0}`,
  ].join('\n');
}

export default function SupportHome() {
  return (
    <Screen header={<SubHeader title="Support" />}>
      <Card style={styles.contact}>
        <View style={styles.contactHead}>
          <MessageCircle size={26} color={colors.accent} strokeWidth={1.6} />
          <Text style={type.headline}>Contact Support</Text>
        </View>
        <Text style={type.bodyMuted}>
          Infono customer support channels are not open yet. Official contact details will be published here before the headphones go on
          sale.
        </Text>
        <Button
          variant="secondary"
          label="Share diagnostic summary"
          icon={<LifeBuoy size={18} color={colors.text} />}
          onPress={() => Share.share({ message: diagnostics() }).catch(() => {})}
        />
        <Note>Creates a short text summary of your app and simulated device state that you can send to whoever is helping you.</Note>
      </Card>

      <SectionLabel>Help topics</SectionLabel>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        {TOPICS.map((t, i) => (
          <View key={t.id}>
            {i > 0 ? <Divider inset={44} /> : null}
            <ListRow icon={t.icon} title={t.title} onPress={() => router.push(`/support/${t.id}`)} />
          </View>
        ))}
      </Card>

      <SectionLabel>Troubleshooting</SectionLabel>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        {FLOWS.map((f, i) => (
          <View key={f.id}>
            {i > 0 ? <Divider inset={44} /> : null}
            <ListRow
              icon={<Wrench {...I} />}
              title={f.title}
              subtitle={f.subtitle}
              onPress={() => router.push(`/support/troubleshoot/${f.id}`)}
            />
          </View>
        ))}
      </Card>
      <View style={{ marginTop: space.lg }}>
        <Note>Help content describes intended Infono functionality. Items marked “Proposed” are not confirmed product specifications.</Note>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  contact: { gap: space.md },
  contactHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});

import { StyleSheet, Text, View } from 'react-native';
import { useDialogs } from '../../src/components/Dialogs';
import { SubHeader } from '../../src/components/Header';
import { ListRow } from '../../src/components/ListRow';
import { Card, Divider, Note, Segmented, SectionLabel, Toggle } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { LANGUAGES } from '../../src/features/settings/constants';
import { useApp } from '../../src/state';
import { space, type } from '../../src/theme/tokens';
import type { IndicatorLights } from '../../src/types/device';

export default function HeadphonePreferences() {
  const settings = useApp((s) => s.settings);
  const setApp = useApp((s) => s.setAppSettings);
  const behavior = useApp((s) => s.behavior);
  const setBehavior = useApp((s) => s.setBehavior);
  const presets = useApp((s) => s.presets);
  const { choose } = useDialogs();
  const startup = presets.find((p) => p.id === settings.startupPresetId)?.name ?? 'Default';

  return (
    <Screen header={<SubHeader title="Headphone Preferences" />}>
      <SectionLabel>Startup</SectionLabel>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        <View style={styles.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={type.body}>Remember last settings</Text>
            <Text style={[type.caption, { marginTop: 2 }]}>Restore your last volumes and effects when the app or headphones start.</Text>
          </View>
          <Toggle
            value={settings.rememberLastSettings}
            label="Remember last settings"
            onChange={(v) => setApp({ rememberLastSettings: v })}
          />
        </View>
        <Divider />
        <ListRow
          title="Startup preset"
          value={settings.rememberLastSettings ? `${startup} (inactive)` : startup}
          onPress={async () => {
            const v = await choose(
              'Startup preset',
              presets.map((p) => ({ value: p.id, label: p.name, selected: p.id === settings.startupPresetId })),
            );
            if (v) setApp({ startupPresetId: v });
          }}
        />
      </Card>
      <View style={{ marginTop: space.sm }}>
        <Note>The startup preset is used when “Remember last settings” is off.</Note>
      </View>

      <SectionLabel>Voice prompts</SectionLabel>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        <View style={styles.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={type.body}>Voice prompts</Text>
            <Text style={[type.caption, { marginTop: 2 }]}>Spoken announcements such as battery level and connection.</Text>
          </View>
          <Toggle value={behavior.voicePrompts} label="Voice prompts" onChange={(v) => setBehavior({ voicePrompts: v })} />
        </View>
        {behavior.voicePrompts ? (
          <>
            <Divider />
            <ListRow
              title="Prompt language"
              value={LANGUAGES.find((l) => l.value === behavior.promptLanguage)?.label}
              onPress={async () => {
                const v = await choose(
                  'Prompt language',
                  LANGUAGES.map((l) => ({ ...l, selected: l.value === behavior.promptLanguage })),
                );
                if (v) setBehavior({ promptLanguage: v });
              }}
            />
          </>
        ) : null}
      </Card>

      <SectionLabel>Indicator lights</SectionLabel>
      <Segmented<IndicatorLights>
        label="Indicator lights"
        options={[
          { value: 'on', label: 'On' },
          { value: 'dim', label: 'Dim' },
          { value: 'off', label: 'Off' },
        ]}
        value={behavior.indicatorLights}
        onChange={(v) => setBehavior({ indicatorLights: v })}
      />
      <View style={{ marginTop: space.md }}>
        <Note>Available prompt languages and light behaviour are proposed and depend on final hardware.</Note>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
});

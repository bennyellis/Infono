import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { curveName } from '../../src/audio/eqCurves';
import { PRESET_ICON_KEYS, type PresetIconKey } from '../../src/audio/presets';
import { SubHeader } from '../../src/components/Header';
import { PresetIcon } from '../../src/components/icons';
import { Button, Card, Note, PressableScale } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { EFFECTS } from '../../src/features/home/EffectsAccordion';
import { effectSummary, useApp } from '../../src/state';
import { colors, radius, space, type } from '../../src/theme/tokens';
import type { AudioSnapshot } from '../../src/types/audio';

function SnapshotSummary({ audio }: { audio: AudioSnapshot }) {
  const rows: [string, string][] = [
    ['Environment', `${audio.volumes.environment}%`],
    ['Music', `${audio.volumes.music}%`],
    ['ANC', audio.anc ? 'On' : 'Off'],
    ...EFFECTS.map((e) => [e.title, effectSummary(audio, e.id)] as [string, string]),
  ];
  return (
    <Card>
      {rows.map(([k, v]) => (
        <View key={k} style={styles.sumRow}>
          <Text style={[type.body, { fontSize: 14, color: colors.textSecondary }]}>{k}</Text>
          <Text style={[type.body, { fontSize: 14 }]}>{v}</Text>
        </View>
      ))}
    </Card>
  );
}

/** Create a preset from the current sound, or edit an existing preset's name / icon / description. */
export default function PresetEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useApp((s) => (id ? s.presets.find((p) => p.id === id) : undefined));
  const current = useApp((s) => s.audio);
  const create = useApp((s) => s.createPreset);
  const updateMeta = useApp((s) => s.updatePresetMeta);
  const toast = useApp((s) => s.toast);

  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [icon, setIcon] = useState<PresetIconKey>(existing?.icon ?? 'star');
  const editing = !!existing;

  const submit = () => {
    if (!name.trim()) return;
    if (existing) {
      if (updateMeta(existing.id, { name, description, icon })) {
        toast('Preset updated.', 'success');
        router.back();
      }
    } else if (create({ name, description, icon })) {
      router.back();
    }
  };

  return (
    <Screen
      header={<SubHeader title={editing ? 'Edit preset' : 'Create preset'} />}
      footer={<Button label={editing ? 'Save changes' : 'Create preset'} onPress={submit} disabled={!name.trim()} />}
    >
      <Text style={[type.label, styles.label]}>Name</Text>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="e.g. Commute"
        placeholderTextColor={colors.textFaint}
        maxLength={28}
        autoFocus={!editing}
        selectionColor={colors.accent}
        style={styles.input}
        accessibilityLabel="Preset name"
        returnKeyType="next"
      />
      <Text style={[type.label, styles.label]}>Description (optional)</Text>
      <TextInput
        value={description}
        onChangeText={setDescription}
        placeholder="A short note about when to use it"
        placeholderTextColor={colors.textFaint}
        maxLength={80}
        selectionColor={colors.accent}
        style={styles.input}
        accessibilityLabel="Preset description"
      />
      <Text style={[type.label, styles.label]}>Icon</Text>
      <View style={styles.icons} accessibilityRole="radiogroup" accessibilityLabel="Preset icon">
        {PRESET_ICON_KEYS.map((k) => (
          <PressableScale
            key={k}
            onPress={() => setIcon(k)}
            accessibilityRole="radio"
            accessibilityState={{ selected: icon === k }}
            accessibilityLabel={`${k} icon`}
            style={[styles.icon, icon === k && styles.iconOn]}
          >
            <PresetIcon icon={k} size={26} color={icon === k ? colors.accent : colors.text} />
          </PressableScale>
        ))}
      </View>
      <Text style={[type.label, styles.label]}>{editing ? 'Saved settings' : 'Captured from your current settings'}</Text>
      <SnapshotSummary audio={existing?.snapshot ?? current} />
      <View style={{ marginTop: space.md }}>
        <Note>
          {existing
            ? `To change the sound of this preset, adjust settings on Home and choose "Save current settings to this preset" from its menu. EQ: ${curveName(existing.snapshot.effects.music.eq.curveId)}.`
            : 'Your volumes, ANC and every audio effect for both channels are saved. Mute states are not part of presets.'}
        </Note>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { marginTop: space.lg, marginBottom: space.sm },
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
  icons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  icon: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  iconOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
});

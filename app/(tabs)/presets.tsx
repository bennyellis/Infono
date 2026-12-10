import { router } from 'expo-router';
import { Layers, Lock, Plus } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useDialogs } from '../../src/components/Dialogs';
import { haptic } from '../../src/components/haptics';
import { Button, Card, PageTitle } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { PresetCard } from '../../src/features/presets/PresetCard';
import { usePresetActions } from '../../src/features/presets/usePresetActions';
import { activePreset, isAudioDirty, useApp } from '../../src/state';
import { colors, space, type } from '../../src/theme/tokens';

function UnsavedBanner() {
  const dirty = useApp(isAudioDirty);
  const preset = useApp(activePreset);
  const save = useApp((s) => s.saveActivePreset);
  const discard = useApp((s) => s.discardChanges);
  const { requirePin } = useDialogs();
  if (!dirty || !preset) return null;
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut}>
      <Card style={styles.banner}>
        <Text style={[type.body, { flex: 1, fontSize: 14 }]}>
          Unsaved changes to <Text style={{ fontWeight: '700' }}>{preset.name}</Text>
        </Text>
        <Button compact variant="secondary" label="Discard" onPress={discard} />
        <Button
          compact
          label="Save"
          onPress={async () => {
            if (await requirePin('presets', 'Presets are locked by parental controls.')) save();
          }}
        />
      </Card>
    </Animated.View>
  );
}

export default function PresetsScreen() {
  const presets = useApp((s) => s.presets);
  const activeId = useApp((s) => s.activePresetId);
  const dirty = useApp(isAudioDirty);
  const locked = useApp((s) => s.settings.parental.lockPresets && !!s.settings.parental.pin);
  const connected = useApp((s) => s.device?.connection === 'connected');
  const apply = useApp((s) => s.applyPreset);
  const toast = useApp((s) => s.toast);
  const { openMenu, create } = usePresetActions();

  return (
    <Screen tab>
      <PageTitle title="Presets" subtitle="Save, switch, and customize listening profiles." />
      <View style={styles.actions}>
        <Button style={{ flex: 1 }} label="Create Preset" icon={<Plus size={22} color={colors.text} />} onPress={create} />
        <Button
          style={{ flex: 1 }}
          variant="secondary"
          label="Preset Manager"
          icon={<Layers size={22} color={colors.text} strokeWidth={1.6} />}
          onPress={() => router.push('/presets/manager')}
        />
      </View>
      {locked ? (
        <View style={styles.locked}>
          <Lock size={14} color={colors.textMuted} />
          <Text style={type.caption}>Presets are locked. You can switch presets; editing needs the parental PIN.</Text>
        </View>
      ) : null}
      {!connected ? (
        <Text style={[type.caption, { marginBottom: space.md }]}>
          Headphones disconnected — the selected preset will be applied when they reconnect.
        </Text>
      ) : null}
      <UnsavedBanner />
      <View style={{ gap: space.md }}>
        {presets.map((p) => (
          <Animated.View key={p.id} layout={LinearTransition.duration(220)}>
            <PresetCard
              preset={p}
              active={p.id === activeId}
              dirty={dirty}
              onPress={() => {
                if (p.id !== activeId) {
                  haptic('select');
                  apply(p.id);
                  toast(`${p.name} applied.`, 'success');
                }
              }}
              onMenu={() => openMenu(p.id)}
            />
          </Animated.View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: space.md, marginBottom: space.xl },
  locked: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -space.sm, marginBottom: space.md },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.md, paddingVertical: space.sm },
});

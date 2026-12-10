import { ArrowDown, ArrowUp, Ellipsis, RotateCcw } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useDialogs } from '../../src/components/Dialogs';
import { SubHeader } from '../../src/components/Header';
import { PresetIcon } from '../../src/components/icons';
import { Button, Card, Divider, IconButton, Note } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { usePresetActions } from '../../src/features/presets/usePresetActions';
import { useApp } from '../../src/state';
import { colors, space, type } from '../../src/theme/tokens';

/** Reorder, edit, duplicate, delete and restore presets. */
export default function PresetManager() {
  const presets = useApp((s) => s.presets);
  const activeId = useApp((s) => s.activePresetId);
  const startupId = useApp((s) => s.settings.startupPresetId);
  const reorder = useApp((s) => s.reorderPresets);
  const restoreAll = useApp((s) => s.restoreAllBuiltIns);
  const toast = useApp((s) => s.toast);
  const { openMenu, unlock, create } = usePresetActions();
  const { confirm } = useDialogs();

  const move = async (index: number, dir: -1 | 1) => {
    if (!(await unlock())) return;
    const ids = presets.map((p) => p.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    reorder(ids);
  };

  const customCount = presets.filter((p) => !p.builtIn).length;

  return (
    <Screen header={<SubHeader title="Preset Manager" />}>
      <Text style={[type.bodyMuted, { marginBottom: space.lg }]}>
        {presets.length} presets · {customCount} custom. The order here is used on the Presets page and by the dial&apos;s “Switch preset”
        action.
      </Text>
      <Card padded={false}>
        {presets.map((p, i) => (
          <Animated.View key={p.id} layout={LinearTransition.duration(200)}>
            {i > 0 ? <Divider inset={64} /> : null}
            <View style={styles.row}>
              <View style={{ width: 36, alignItems: 'center' }}>
                <PresetIcon icon={p.icon} size={24} color={p.id === activeId ? colors.accent : colors.text} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={type.body} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text style={type.caption}>
                  {p.builtIn ? 'Built-in' : 'Custom'}
                  {p.id === activeId ? ' · Active' : ''}
                  {p.id === startupId ? ' · Startup' : ''}
                </Text>
              </View>
              <IconButton
                size={36}
                label={`Move ${p.name} up`}
                disabled={i === 0}
                onPress={() => move(i, -1)}
                icon={<ArrowUp size={18} color={colors.text} />}
              />
              <IconButton
                size={36}
                label={`Move ${p.name} down`}
                disabled={i === presets.length - 1}
                onPress={() => move(i, 1)}
                icon={<ArrowDown size={18} color={colors.text} />}
              />
              <IconButton
                size={36}
                label={`${p.name} options`}
                onPress={() => openMenu(p.id)}
                icon={<Ellipsis size={20} color={colors.text} />}
              />
            </View>
          </Animated.View>
        ))}
      </Card>
      <View style={{ gap: space.md, marginTop: space.xl }}>
        <Button label="Create preset from current settings" onPress={create} />
        <Button
          variant="danger"
          label="Restore all built-in presets"
          icon={<RotateCcw size={18} color={colors.danger} />}
          onPress={async () => {
            const ok = await confirm({
              title: 'Restore built-in presets?',
              message: 'All nine built-in presets return to their original settings and order. Your custom presets are kept.',
              confirmLabel: 'Restore',
              destructive: true,
            });
            if (ok && (await unlock()) && restoreAll()) toast('Built-in presets restored.', 'success');
          }}
        />
        <Note>Built-in presets can be edited and restored but not deleted.</Note>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, minHeight: 64 },
});

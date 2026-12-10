import { router } from 'expo-router';
import { useDialogs } from '../../components/Dialogs';
import { appStore } from '../../state';

/** Preset menu actions shared by the Presets page and the Preset Manager (with PIN + confirmations). */
export function usePresetActions() {
  const { confirm, prompt, choose, requirePin } = useDialogs();
  const s = () => appStore.getState();
  const unlock = () => requirePin('presets', 'Presets are locked by parental controls.');

  async function openMenu(id: string) {
    const p = s().presets.find((x) => x.id === id);
    if (!p) return;
    const index = s().presets.findIndex((x) => x.id === id);
    const last = s().presets.length - 1;
    const isActive = s().activePresetId === id;
    type A = 'apply' | 'saveCurrent' | 'edit' | 'rename' | 'duplicate' | 'up' | 'down' | 'restore' | 'delete';
    const action = await choose<A>(p.name, [
      { value: 'apply', label: isActive ? 'Re-apply preset' : 'Apply preset' },
      { value: 'saveCurrent', label: 'Save current settings to this preset' },
      { value: 'edit', label: 'Edit name, icon and description' },
      { value: 'rename', label: 'Rename' },
      { value: 'duplicate', label: 'Duplicate' },
      { value: 'up', label: 'Move up', disabled: index === 0 },
      { value: 'down', label: 'Move down', disabled: index === last },
      p.builtIn ? { value: 'restore', label: 'Restore built-in defaults' } : { value: 'delete', label: 'Delete preset', destructive: true },
    ]);
    if (!action) return;
    if (action === 'apply') return s().applyPreset(id);
    if (!(await unlock())) return;
    switch (action) {
      case 'saveCurrent': {
        const ok = await confirm({
          title: `Overwrite "${p.name}"?`,
          message: 'The preset will be replaced with your current volumes, ANC and audio effects.',
          confirmLabel: 'Save to preset',
        });
        if (ok) {
          s().overwritePresetWithCurrent(id);
          s().applyPreset(id);
        }
        return;
      }
      case 'edit':
        return router.push(`/presets/editor?id=${id}`);
      case 'rename': {
        const name = await prompt({ title: 'Rename preset', initialValue: p.name, confirmLabel: 'Rename' });
        if (name) s().updatePresetMeta(id, { name });
        return;
      }
      case 'duplicate': {
        const copy = s().duplicatePreset(id);
        if (copy) s().toast('Preset duplicated.', 'success');
        return;
      }
      case 'up':
      case 'down': {
        const ids = s().presets.map((x) => x.id);
        const j = action === 'up' ? index - 1 : index + 1;
        [ids[index], ids[j]] = [ids[j], ids[index]];
        s().reorderPresets(ids);
        return;
      }
      case 'restore': {
        const ok = await confirm({
          title: `Restore "${p.name}"?`,
          message: 'Any changes you saved to this built-in preset will be replaced with its original settings.',
          confirmLabel: 'Restore',
          destructive: true,
        });
        if (ok && s().restoreBuiltIn(id)) s().toast(`${p.name} restored.`, 'success');
        return;
      }
      case 'delete': {
        const ok = await confirm({
          title: `Delete "${p.name}"?`,
          message: 'This custom preset will be removed. This cannot be undone.',
          confirmLabel: 'Delete',
          destructive: true,
        });
        if (ok && s().deletePreset(id)) s().toast('Preset deleted.', 'info');
        return;
      }
    }
  }

  async function create() {
    if (!(await unlock())) return;
    router.push('/presets/editor');
  }

  return { openMenu, create, unlock };
}

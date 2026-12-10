import { RotateCcw } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { useDialogs } from '../../src/components/Dialogs';
import { SubHeader } from '../../src/components/Header';
import { ListRow } from '../../src/components/ListRow';
import { Button, Card, Divider, Note, Segmented, SectionLabel } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { DIAL_ACTION_LABELS, DIAL_ACTIONS } from '../../src/hardware/dialActions';
import { DialSimulator } from '../../src/features/settings/DialSimulator';
import { useApp } from '../../src/state';
import { colors, space, type } from '../../src/theme/tokens';
import type { DialAction, DialGesture, DialLockMode, DialSensitivity, DialSide } from '../../src/types/device';

const LOCKS: { value: DialLockMode; label: string }[] = [
  { value: 'unlocked', label: 'Off' },
  { value: 'rotation', label: 'Rotation' },
  { value: 'press', label: 'Press' },
  { value: 'full', label: 'Full' },
];

const SENS: { value: DialSensitivity; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

function actionLabel(a: DialAction, side: DialSide) {
  if (a === 'muteChannel') return side === 'left' ? 'Mute / unmute environment' : 'Mute / unmute music';
  return DIAL_ACTION_LABELS[a];
}

function DialSection({ side }: { side: DialSide }) {
  const cfg = useApp((s) => s.dials[side]);
  const setDial = useApp((s) => s.setDialConfig);
  const { choose } = useDialogs();
  const pick = async (gesture: DialGesture) => {
    const v = await choose<DialAction>(
      `${side === 'left' ? 'Left' : 'Right'} dial · ${gesture === 'single' ? 'Single' : 'Double'} press`,
      DIAL_ACTIONS.map((a) => ({ value: a, label: actionLabel(a, side), selected: cfg[gesture] === a })),
    );
    if (v) setDial(side, { [gesture]: v });
  };
  return (
    <>
      <SectionLabel>{side === 'left' ? 'Left dial' : 'Right dial'}</SectionLabel>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        <ListRow
          title="Rotation"
          value={side === 'left' ? 'Environment volume' : 'Music volume'}
          right={<Text style={[type.caption, { color: colors.textFaint }]}>Fixed</Text>}
        />
        <Divider />
        <ListRow title="Single press" value={actionLabel(cfg.single, side)} onPress={() => pick('single')} />
        <Divider />
        <ListRow title="Double press" value={actionLabel(cfg.double, side)} onPress={() => pick('double')} />
        <Divider />
        <View style={{ paddingVertical: space.md, gap: space.sm }}>
          <Text style={type.body}>Lock</Text>
          <Segmented label={`${side} dial lock`} options={LOCKS} value={cfg.lock} onChange={(lock) => setDial(side, { lock })} />
        </View>
      </Card>
    </>
  );
}

export default function DialControls() {
  const sensitivity = useApp((s) => s.dials.sensitivity);
  const setSensitivity = useApp((s) => s.setDialSensitivity);
  const restore = useApp((s) => s.restoreDialDefaults);
  const toast = useApp((s) => s.toast);
  const { confirm } = useDialogs();

  return (
    <Screen header={<SubHeader title="Dial Controls" />}>
      <Text style={[type.bodyMuted, { marginBottom: space.lg }]}>
        Infono has two rotary dials. The left dial always controls environment volume and the right dial always controls music volume. You
        can customise what a press does.
      </Text>
      <DialSimulator />
      <View style={{ marginTop: space.sm }}>
        <Note>Dial tester: input goes through the simulated headphones, exactly as physical dial input will.</Note>
      </View>

      <DialSection side="left" />
      <DialSection side="right" />

      <SectionLabel>Sensitivity</SectionLabel>
      <Segmented label="Dial sensitivity" options={SENS} value={sensitivity} onChange={setSensitivity} />
      <View style={{ marginTop: space.sm }}>
        <Note>Volume change per dial click: Low 2%, Medium 4%, High 8%.</Note>
      </View>

      <View style={styles.footer}>
        <Note>Locks only affect the physical dials. You can always adjust audio from the app.</Note>
        <Button
          variant="secondary"
          label="Restore dial defaults"
          icon={<RotateCcw size={18} color={colors.text} />}
          onPress={async () => {
            const ok = await confirm({
              title: 'Restore dial defaults?',
              message: 'Press actions, locks and sensitivity return to their defaults.',
              confirmLabel: 'Restore',
            });
            if (ok) {
              restore();
              toast('Dial defaults restored.', 'success');
            }
          }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  footer: { marginTop: space.xl, gap: space.md },
});

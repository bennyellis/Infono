import { KeyRound, Lock, ShieldCheck } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useDialogs } from '../../src/components/Dialogs';
import { SubHeader } from '../../src/components/Header';
import { ListRow } from '../../src/components/ListRow';
import { Button, Card, Divider, Note, SectionLabel, Toggle } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { ParamSlider } from '../../src/features/effects/controls';
import { useApp } from '../../src/state';
import { colors, space, type } from '../../src/theme/tokens';

/** Re-evaluates the time-limited PIN unlock while the page is open. */
function useLocked() {
  const isLocked = useApp((s) => s.isLocked);
  const until = useApp((s) => s.pinUnlockedUntil);
  const pin = useApp((s) => s.settings.parental.pin);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!pin || until <= Date.now()) return;
    const t = setTimeout(() => tick((n) => n + 1), until - Date.now() + 50);
    return () => clearTimeout(t);
  }, [pin, until]);
  return isLocked('safety');
}

export default function HearingSafety() {
  const safety = useApp((s) => s.safety);
  const setSafety = useApp((s) => s.setSafety);
  const parental = useApp((s) => s.settings.parental);
  const setParental = useApp((s) => s.setParentalOption);
  const clearPin = useApp((s) => s.clearPin);
  const locked = useLocked();
  const { requirePin, createPin, confirm, enterPin } = useDialogs();
  const hasPin = !!parental.pin;

  return (
    <Screen header={<SubHeader title="Hearing & Safety" />}>
      {locked ? (
        <Card style={styles.lockCard}>
          <Lock size={28} color={colors.warning} />
          <Text style={[type.headline, { textAlign: 'center' }]}>Protected by parental controls</Text>
          <Text style={[type.bodyMuted, { textAlign: 'center' }]}>Volume limits are enforced. Enter the PIN to change these settings.</Text>
          <Button label="Unlock" onPress={() => requirePin('safety')} style={{ alignSelf: 'stretch' }} />
        </Card>
      ) : null}

      <SectionLabel>Volume limits</SectionLabel>
      <Card style={locked && { opacity: 0.5 }}>
        <View pointerEvents={locked ? 'none' : 'auto'}>
          <ParamSlider
            label="Maximum music volume"
            value={safety.maxMusicVolume}
            min={10}
            max={100}
            unit="%"
            onChange={(v) => setSafety({ maxMusicVolume: v })}
          />
          <ParamSlider
            label="Maximum environmental amplification"
            value={safety.maxEnvironmentVolume}
            min={10}
            max={100}
            unit="%"
            onChange={(v) => setSafety({ maxEnvironmentVolume: v })}
          />
          <Divider />
          <View style={styles.toggleRow}>
            <View style={{ flex: 1 }}>
              <Text style={type.body}>Sudden sound protection</Text>
              <Text style={[type.caption, { marginTop: 2 }]}>Requests that the headphones soften abrupt loud environmental sounds.</Text>
            </View>
            <Toggle
              value={safety.suddenSoundProtection}
              label="Sudden sound protection"
              onChange={(v) => setSafety({ suddenSoundProtection: v })}
            />
          </View>
        </View>
      </Card>
      <View style={{ marginTop: space.sm }}>
        <Note>
          Limits cap the app sliders and the physical dials. Percentages are control positions, not measured sound pressure levels. Infono
          is not a certified hearing-protection device; actual levels depend on the final hardware and your audio source.
        </Note>
      </View>

      <SectionLabel>Parental controls</SectionLabel>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        {!hasPin ? (
          <ListRow
            icon={<ShieldCheck size={22} color={colors.text} />}
            title="Turn on parental controls"
            subtitle="Set a 4-digit PIN that protects volume limits and other settings."
            onPress={async () => {
              await createPin();
            }}
          />
        ) : (
          <>
            <ListRow icon={<ShieldCheck size={22} color={colors.success} />} title="Parental controls" value="On" />
            <Divider inset={44} />
            <View style={[styles.toggleRow, locked && { opacity: 0.5 }]} pointerEvents={locked ? 'none' : 'auto'}>
              <View style={{ flex: 1 }}>
                <Text style={type.body}>PIN-protected settings</Text>
                <Text style={[type.caption, { marginTop: 2 }]}>
                  Require the PIN for Dial Controls, Power & Battery, Preferences and Firmware.
                </Text>
              </View>
              <Toggle
                value={parental.protectSettings}
                label="PIN-protected settings"
                onChange={(v) => setParental({ protectSettings: v })}
              />
            </View>
            <Divider inset={0} />
            <View style={[styles.toggleRow, locked && { opacity: 0.5 }]} pointerEvents={locked ? 'none' : 'auto'}>
              <View style={{ flex: 1 }}>
                <Text style={type.body}>Locked presets</Text>
                <Text style={[type.caption, { marginTop: 2 }]}>
                  Presets can still be selected but not created, edited, reordered or deleted.
                </Text>
              </View>
              <Toggle value={parental.lockPresets} label="Locked presets" onChange={(v) => setParental({ lockPresets: v })} />
            </View>
            <Divider inset={0} />
            <ListRow
              icon={<KeyRound size={20} color={colors.text} />}
              title="Change PIN"
              onPress={async () => {
                if (!(await requirePin('safety'))) return;
                await createPin();
              }}
            />
            <Divider inset={44} />
            <ListRow
              title="Turn off parental controls"
              destructive
              onPress={async () => {
                const ok = await confirm({
                  title: 'Turn off parental controls?',
                  message: 'Volume limits stay as they are, but anyone will be able to change them.',
                  confirmLabel: 'Continue',
                  destructive: true,
                });
                if (!ok) return;
                const pin = await enterPin('Enter your PIN to turn off parental controls.');
                if (pin) clearPin(pin);
              }}
            />
          </>
        )}
      </Card>
      <View style={{ marginTop: space.sm }}>
        <Note>When parental controls are on, volume limits, factory reset and restoring defaults always require the PIN.</Note>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  lockCard: { alignItems: 'center', gap: space.md, marginBottom: space.sm, borderColor: 'rgba(255,176,32,0.4)' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
});

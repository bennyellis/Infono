import { CircleCheck, CircleX, Download, RefreshCw } from 'lucide-react-native';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withTiming, ZoomIn } from 'react-native-reanimated';
import { useDialogs } from '../../src/components/Dialogs';
import { SubHeader } from '../../src/components/Header';
import { Button, Card, Note } from '../../src/components/primitives';
import { Screen } from '../../src/components/Screen';
import { useApp } from '../../src/state';
import { colors, radius, space, type } from '../../src/theme/tokens';

function Progress({ value }: { value: number }) {
  const w = useSharedValue(value);
  useEffect(() => {
    w.value = withTiming(value, { duration: 160 });
  }, [value, w]);
  const style = useAnimatedStyle(() => ({ width: `${w.value}%` }));
  return (
    <View style={styles.track} accessible accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(value) }}>
      <Animated.View style={[styles.fill, style]} />
    </View>
  );
}

export default function FirmwareUpdate() {
  const fw = useApp((s) => s.device?.firmware);
  const connection = useApp((s) => s.device?.connection);
  const battery = useApp((s) => (s.device?.battery.known === false ? 100 : s.device?.battery.level ?? 0));
  const check = useApp((s) => s.checkFirmware);
  const update = useApp((s) => s.updateFirmware);
  const { confirm } = useDialogs();
  if (!fw) return null;
  const connected = connection === 'connected';
  const working = fw.phase === 'checking' || fw.phase === 'downloading' || fw.phase === 'installing';

  return (
    <Screen header={<SubHeader title="Firmware Update" />}>
      <Card style={styles.current}>
        <Text style={type.caption}>Current firmware (simulated)</Text>
        <Text style={[type.value, { fontSize: 36 }]}>{fw.currentVersion}</Text>
        <Text style={[type.caption, { textAlign: 'center' }]}>
          {connected ? 'Headphones connected' : connection === 'disconnected' ? 'Headphones disconnected' : 'Restarting…'}
        </Text>
      </Card>

      <View style={{ marginTop: space.xl, gap: space.md }}>
        {fw.phase === 'idle' ? <Text style={[type.bodyMuted, styles.center]}>Check whether a newer version is available.</Text> : null}
        {fw.phase === 'checking' ? (
          <View style={styles.inline}>
            <ActivityIndicator color={colors.accent} />
            <Text style={type.body}>Checking for updates…</Text>
          </View>
        ) : null}
        {fw.phase === 'upToDate' ? (
          <Animated.View entering={FadeIn} style={styles.inline}>
            <CircleCheck size={22} color={colors.success} />
            <Text style={type.body}>Your headphones are up to date.</Text>
          </Animated.View>
        ) : null}
        {fw.phase === 'available' && fw.available ? (
          <Animated.View entering={FadeIn}>
            <Card>
              <Text style={type.headline}>Version {fw.available.version} available</Text>
              <Text style={[type.caption, { marginTop: 2, marginBottom: space.sm }]}>{fw.available.sizeMb} MB · simulated release</Text>
              {fw.available.notes.map((n) => (
                <Text key={n} style={[type.body, { fontSize: 14, color: colors.textSecondary, marginTop: 4 }]}>
                  • {n}
                </Text>
              ))}
            </Card>
          </Animated.View>
        ) : null}
        {fw.phase === 'downloading' || fw.phase === 'installing' ? (
          <Card>
            <Text style={type.body}>
              {fw.phase === 'downloading' ? 'Downloading' : 'Installing'}… {Math.round(fw.progress)}%
            </Text>
            <View style={{ marginTop: space.md }}>
              <Progress value={fw.progress} />
            </View>
            <Text style={[type.caption, { marginTop: space.sm }]}>Keep the app open and the headphones nearby.</Text>
          </Card>
        ) : null}
        {fw.phase === 'complete' ? (
          <Animated.View entering={FadeIn} style={styles.done}>
            <Animated.View entering={ZoomIn.springify()}>
              <CircleCheck size={64} color={colors.success} strokeWidth={1.5} />
            </Animated.View>
            <Text style={type.headline}>Update complete</Text>
            <Text style={[type.bodyMuted, styles.center]}>Your headphones restarted and are now running {fw.currentVersion}.</Text>
          </Animated.View>
        ) : null}
        {fw.phase === 'failed' ? (
          <Animated.View entering={FadeIn} style={styles.inline}>
            <CircleX size={22} color={colors.danger} />
            <Text style={[type.body, { flex: 1 }]}>{fw.error ?? 'Update failed.'}</Text>
          </Animated.View>
        ) : null}

        {fw.phase === 'available' ? (
          <Button
            label="Download and install"
            icon={<Download size={18} color={colors.text} />}
            disabled={!connected}
            onPress={async () => {
              const ok = await confirm({
                title: `Install ${fw.available?.version}?`,
                message: `The headphones will restart during installation. ${battery < 30 ? 'Battery is below 30% — charge first.' : 'This takes about a minute.'}`,
                confirmLabel: 'Install',
              });
              if (ok) update();
            }}
          />
        ) : (
          <Button
            label={fw.phase === 'failed' ? 'Try again' : 'Check for updates'}
            variant={fw.phase === 'complete' || fw.phase === 'upToDate' ? 'secondary' : 'primary'}
            icon={<RefreshCw size={18} color={colors.text} />}
            loading={working}
            disabled={!connected || working}
            onPress={check}
          />
        )}
        {!connected && !working ? <Note tone="warning">Connect your headphones to check for updates.</Note> : null}
      </View>
      <View style={{ marginTop: space.xl }}>
        <Note>
          Simulated update. No firmware is downloaded or installed. Real updates will use the transfer method defined by the final hardware
          platform.
        </Note>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  current: { alignItems: 'center', gap: 4, paddingVertical: space.xl },
  center: { textAlign: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: space.sm, justifyContent: 'center' },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: colors.accent },
  done: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
});

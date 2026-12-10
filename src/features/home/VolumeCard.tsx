import { Music, VolumeX } from 'lucide-react-native';
import { memo, useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { EnvironmentIcon } from '../../components/icons';
import { Card, PressableScale } from '../../components/primitives';
import { Slider } from '../../components/Slider';
import { useApp, volumeLimit } from '../../state';
import { colors, space, type } from '../../theme/tokens';
import type { AudioChannel } from '../../types/audio';

const LABEL: Record<AudioChannel, string> = { environment: 'Environment', music: 'Music' };

/** One of the two independent volume channels shown under the headphones. */
export const VolumeCard = memo(function VolumeCard({
  channel,
  active,
  disabled,
  onInteract,
}: {
  channel: AudioChannel;
  active: boolean;
  disabled: boolean;
  onInteract: (c: AudioChannel) => void;
}) {
  const value = useApp((s) => s.audio.volumes[channel]);
  const muted = useApp((s) => s.audio.muted[channel]);
  const limit = useApp((s) => volumeLimit(s.safety, channel));
  const setVolume = useApp((s) => s.setVolume);
  const toggleMute = useApp((s) => s.toggleMute);

  const onChange = useCallback(
    (v: number) => {
      onInteract(channel);
      setVolume(channel, v);
    },
    [channel, onInteract, setVolume],
  );

  const iconColor = muted ? colors.textMuted : colors.text;
  return (
    <Card active={active && !disabled} style={styles.card} padded={false}>
      <PressableScale
        onPress={() => {
          onInteract(channel);
          toggleMute(channel);
        }}
        disabled={disabled}
        accessibilityLabel={`${LABEL[channel]} ${muted ? 'muted' : 'on'}`}
        accessibilityHint={muted ? 'Double tap to unmute' : 'Double tap to mute'}
        accessibilityState={{ checked: muted }}
        style={styles.head}
      >
        <View style={styles.iconBox}>
          {muted ? (
            <VolumeX size={24} color={colors.accent} strokeWidth={1.8} />
          ) : channel === 'environment' ? (
            <EnvironmentIcon size={26} color={iconColor} />
          ) : (
            <Music size={26} color={iconColor} strokeWidth={1.7} />
          )}
        </View>
        <Text style={[type.body, { fontSize: 16, color: muted ? colors.textMuted : colors.text }]} numberOfLines={1}>
          {LABEL[channel]}
        </Text>
      </PressableScale>
      <View style={styles.valueRow} accessible accessibilityLabel={`${LABEL[channel]} volume ${value} percent${muted ? ', muted' : ''}`}>
        {muted ? (
          <Text style={[type.value, styles.muted]}>Muted</Text>
        ) : (
          <>
            <Text style={type.value}>{value}</Text>
            <Text style={[type.title, { fontWeight: '500', marginBottom: 6 }]}>%</Text>
          </>
        )}
      </View>
      <View style={styles.slider}>
        <Slider
          value={value}
          limit={limit < 100 ? limit : undefined}
          disabled={disabled}
          accessibilityLabel={`${LABEL[channel]} volume`}
          formatValue={(v) => `${v} percent`}
          onChange={onChange}
        />
      </View>
      {limit < 100 ? <Text style={[type.caption, styles.limitText]}>Limit {limit}%</Text> : null}
    </Card>
  );
});

const styles = StyleSheet.create({
  card: { flex: 1, paddingTop: space.md, paddingBottom: space.sm, paddingHorizontal: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, alignSelf: 'flex-start', paddingRight: space.sm },
  iconBox: { minWidth: 32, alignItems: 'center' },
  valueRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', marginTop: 2, height: 52 },
  muted: { fontSize: 28, color: colors.textMuted, marginBottom: 4 },
  slider: { marginTop: space.xs },
  limitText: { textAlign: 'center', color: colors.warning, marginTop: -4, marginBottom: 2 },
});

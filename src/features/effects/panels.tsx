import { Play, RotateCcw, Square } from 'lucide-react-native';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { clamp, defaultCompression, defaultGate, defaultReverb, flatGains } from '../../audio/defaults';
import { EQ_CURVES } from '../../audio/eqCurves';
import { NoiseIcon } from '../../components/icons';
import { Button, Card, Note, PressableScale, Toggle } from '../../components/primitives';
import { Slider } from '../../components/Slider';
import { BACKGROUND_LABELS, balanceLabel, useApp } from '../../state';
import { colors, radius, space, type } from '../../theme/tokens';
import type { AudioChannel, BackgroundNoiseType, ChannelEffects, ChannelTarget } from '../../types/audio';
import { EQ_FREQUENCIES, EQ_GAIN_MAX, EQ_GAIN_MIN } from '../../types/audio';
import { ParamSlider, StepperControl } from './controls';
import { EqGraph } from './EqGraph';

export interface PanelProps<K extends keyof ChannelEffects> {
  /** Channel whose values are displayed. */
  shown: AudioChannel;
  target: ChannelTarget;
  value: ChannelEffects[K];
  update: (fn: (prev: ChannelEffects[K]) => ChannelEffects[K]) => void;
}

const fmtHz = (f: number) => (f >= 1000 ? `${f / 1000}k` : `${f}`);

// ───────────────────────── Equalizer ─────────────────────────

export function EqPanel({ value, update }: PanelProps<'eq'>) {
  const setBand = (i: number, g: number) =>
    update((p) => {
      const gains = [...p.gains];
      gains[i] = g;
      return { ...p, gains, curveId: null, enabled: true };
    });
  return (
    <View>
      <Card style={{ paddingHorizontal: space.md }}>
        <EqGraph gains={value.gains} enabled={value.enabled} />
      </Card>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        style={{ marginHorizontal: -space.xl }}
      >
        {EQ_CURVES.map((c) => {
          const on = value.curveId === c.id;
          return (
            <PressableScale
              key={c.id}
              onPress={() => update((p) => ({ ...p, gains: [...c.gains], curveId: c.id, enabled: true }))}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${c.name} EQ`}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[type.label, { color: on ? colors.text : colors.textSecondary }]}>{c.name}</Text>
            </PressableScale>
          );
        })}
      </ScrollView>
      <View style={styles.bands}>
        {EQ_FREQUENCIES.map((f, i) => (
          <View key={f} style={styles.band}>
            <Text style={[type.caption, styles.bandVal]}>
              {value.gains[i] > 0 ? '+' : ''}
              {value.gains[i]}
            </Text>
            <Slider
              vertical
              length={170}
              thickness={4}
              centered
              value={value.gains[i]}
              min={EQ_GAIN_MIN}
              max={EQ_GAIN_MAX}
              step={1}
              accessibilityLabel={`${fmtHz(f)} hertz band`}
              formatValue={(v) => `${v} decibels`}
              onChange={(v) => setBand(i, v)}
            />
            <Text style={[type.caption, { marginTop: 4 }]}>{fmtHz(f)}</Text>
          </View>
        ))}
      </View>
      <Button
        label="Flat / reset"
        variant="secondary"
        icon={<RotateCcw size={18} color={colors.text} />}
        onPress={() => update((p) => ({ ...p, gains: flatGains(), curveId: 'flat' }))}
      />
    </View>
  );
}

// ───────────────────────── Pitch ─────────────────────────

export function PitchPanel({ value, update }: PanelProps<'pitch'>) {
  const fmt = (v: number) => `${v > 0 ? '+' : ''}${v}`;
  return (
    <View>
      <StepperControl
        label="semitones"
        value={value.semitones}
        min={-12}
        max={12}
        format={fmt}
        onChange={(v) => update((p) => ({ ...p, semitones: v, enabled: true }))}
      />
      <Text style={[type.bodyMuted, { textAlign: 'center', marginTop: -space.sm, marginBottom: space.lg }]}>
        {value.semitones === 0
          ? 'Original pitch'
          : `${Math.abs(value.semitones)} semitone${Math.abs(value.semitones) === 1 ? '' : 's'} ${value.semitones > 0 ? 'up' : 'down'}`}
      </Text>
      <ParamSlider
        label="Key shift"
        value={value.semitones}
        min={-12}
        max={12}
        centered
        format={(v) => `${fmt(v)} st`}
        onChange={(v) => update((p) => ({ ...p, semitones: v, enabled: true }))}
      />
      <Button
        label="Reset to original pitch"
        variant="secondary"
        icon={<RotateCcw size={18} color={colors.text} />}
        onPress={() => update((p) => ({ ...p, semitones: 0 }))}
      />
    </View>
  );
}

// ───────────────────────── Panning ─────────────────────────

export function PanPanel({ value, update }: PanelProps<'pan'>) {
  const b = value.balance;
  return (
    <View>
      <View style={styles.panHead}>
        <Text style={[type.title, { color: b < 0 ? colors.text : colors.textMuted }]}>L</Text>
        <Text style={[type.value, { fontSize: 44 }]} accessibilityLiveRegion="polite">
          {balanceLabel(b)}
        </Text>
        <Text style={[type.title, { color: b > 0 ? colors.text : colors.textMuted }]}>R</Text>
      </View>
      <View style={styles.panMeters}>
        <View style={styles.meterTrack}>
          <View style={[styles.meterFill, { width: `${Math.min(100, 100 - b)}%`, alignSelf: 'flex-end' }]} />
        </View>
        <View style={styles.meterTrack}>
          <View style={[styles.meterFill, { width: `${Math.min(100, 100 + b)}%` }]} />
        </View>
      </View>
      <ParamSlider
        label="Balance"
        value={b}
        min={-100}
        max={100}
        centered
        format={balanceLabel}
        onChange={(v) => update((p) => ({ ...p, balance: Math.abs(v) <= 2 ? 0 : v, enabled: true }))}
      />
      <Button
        label="Center"
        variant="secondary"
        icon={<RotateCcw size={18} color={colors.text} />}
        onPress={() => update((p) => ({ ...p, balance: 0 }))}
      />
    </View>
  );
}

// ───────────────────────── Reverb / Compression / Gate ─────────────────────────

export function ReverbPanel({ value, update }: PanelProps<'reverb'>) {
  const set = (patch: Partial<typeof value>) => update((p) => ({ ...p, ...patch, enabled: true }));
  return (
    <View>
      <ParamSlider label="Room size" value={value.roomSize} min={0} max={100} unit="%" onChange={(v) => set({ roomSize: v })} />
      <ParamSlider label="Decay" value={value.decay} min={0.1} max={10} step={0.1} unit=" s" onChange={(v) => set({ decay: v })} />
      <ParamSlider
        label="Wet / dry mix"
        value={value.mix}
        min={0}
        max={100}
        format={(v) => `${v}% wet`}
        onChange={(v) => set({ mix: v })}
      />
      <ResetButton onPress={() => update((p) => ({ ...defaultReverb(), enabled: p.enabled }))} />
    </View>
  );
}

export function CompressionPanel({ value, update }: PanelProps<'compression'>) {
  const set = (patch: Partial<typeof value>) => update((p) => ({ ...p, ...patch, enabled: true }));
  return (
    <View>
      <ParamSlider label="Threshold" value={value.threshold} min={-60} max={0} unit=" dB" onChange={(v) => set({ threshold: v })} />
      <ParamSlider
        label="Ratio"
        value={value.ratio}
        min={1}
        max={20}
        step={0.5}
        format={(v) => `${v.toFixed(1)} : 1`}
        onChange={(v) => set({ ratio: v })}
      />
      <ParamSlider label="Attack" value={value.attack} min={0.1} max={100} step={0.1} unit=" ms" onChange={(v) => set({ attack: v })} />
      <ParamSlider label="Release" value={value.release} min={10} max={1000} step={5} unit=" ms" onChange={(v) => set({ release: v })} />
      <ParamSlider
        label="Makeup gain"
        value={value.makeupGain}
        min={0}
        max={24}
        step={0.5}
        unit=" dB"
        onChange={(v) => set({ makeupGain: v })}
      />
      <ResetButton onPress={() => update((p) => ({ ...defaultCompression(), enabled: p.enabled }))} />
    </View>
  );
}

export function GatePanel({ value, update }: PanelProps<'gate'>) {
  const set = (patch: Partial<typeof value>) => update((p) => ({ ...p, ...patch, enabled: true }));
  return (
    <View>
      <ParamSlider label="Threshold" value={value.threshold} min={-80} max={0} unit=" dB" onChange={(v) => set({ threshold: v })} />
      <ParamSlider label="Attack" value={value.attack} min={0.1} max={50} step={0.1} unit=" ms" onChange={(v) => set({ attack: v })} />
      <ParamSlider label="Hold" value={value.hold} min={0} max={500} step={5} unit=" ms" onChange={(v) => set({ hold: v })} />
      <ParamSlider label="Release" value={value.release} min={10} max={1000} step={5} unit=" ms" onChange={(v) => set({ release: v })} />
      <ResetButton onPress={() => update((p) => ({ ...defaultGate(), enabled: p.enabled }))} />
    </View>
  );
}

function ResetButton({ onPress }: { onPress: () => void }) {
  return <Button label="Reset parameters" variant="secondary" icon={<RotateCcw size={18} color={colors.text} />} onPress={onPress} />;
}

// ───────────────────────── Background noise ─────────────────────────

const NOISE_TYPES: BackgroundNoiseType[] = ['white', 'pink', 'brown', 'rain', 'ocean', 'wind', 'forest', 'fan'];

export function BackgroundPanel() {
  const bg = useApp((s) => s.audio.backgroundNoise);
  const setBg = useApp((s) => s.setBackgroundNoise);
  const preview = useApp((s) => s.settings.phonePreview);
  const setApp = useApp((s) => s.setAppSettings);
  return (
    <View>
      <View style={styles.noiseGrid}>
        {NOISE_TYPES.map((t) => {
          const on = bg.type === t;
          return (
            <PressableScale
              key={t}
              onPress={() => setBg({ type: t })}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={BACKGROUND_LABELS[t]}
              style={[styles.noise, on && styles.noiseOn]}
            >
              <NoiseIcon type={t} size={26} />
              <Text style={[type.label, { color: on ? colors.text : colors.textSecondary, textAlign: 'center' }]} numberOfLines={1}>
                {BACKGROUND_LABELS[t]}
              </Text>
            </PressableScale>
          );
        })}
      </View>
      <ParamSlider label="Volume" value={bg.volume} min={0} max={100} unit="%" onChange={(v) => setBg({ volume: clamp(v, 0, 100) })} />
      <Button
        label={bg.enabled ? 'Stop' : 'Play'}
        variant={bg.enabled ? 'secondary' : 'primary'}
        icon={
          bg.enabled ? (
            <Square size={18} color={colors.text} fill={colors.text} />
          ) : (
            <Play size={18} color={colors.text} fill={colors.text} />
          )
        }
        onPress={() => setBg({ enabled: !bg.enabled })}
      />
      <Card style={{ marginTop: space.lg }}>
        <View style={styles.previewRow}>
          <View style={{ flex: 1 }}>
            <Text style={type.body}>Preview on this phone</Text>
            <Text style={[type.caption, { marginTop: 2 }]}>
              {preview
                ? bg.enabled
                  ? 'Playing a locally generated approximation.'
                  : 'Will play when background noise is on.'
                : 'Off — the setting is only sent to the headphones.'}
            </Text>
          </View>
          <Toggle value={preview} onChange={(v) => setApp({ phonePreview: v })} label="Preview background noise on this phone" />
        </View>
      </Card>
      <View style={{ marginTop: space.md }}>
        <Note>
          Simulated playback. On Infono headphones, ambient sound is intended to be generated by the headphones themselves. The phone
          preview is synthesised on-device and is an approximation, not the final product sound.
        </Note>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { gap: space.sm, paddingVertical: space.lg, paddingHorizontal: space.xl },
  chip: {
    paddingHorizontal: space.lg,
    minHeight: 38,
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  bands: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: space.lg },
  band: { alignItems: 'center', flex: 1 },
  bandVal: { color: colors.textSecondary, marginBottom: 2, fontVariant: ['tabular-nums'] },
  panHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: space.lg,
    paddingHorizontal: space.md,
  },
  panMeters: { flexDirection: 'row', gap: space.sm, marginBottom: space.xl },
  meterTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.track, overflow: 'hidden' },
  meterFill: { height: 8, backgroundColor: colors.accent, borderRadius: 4 },
  noiseGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.lg },
  noise: {
    width: '23%',
    flexGrow: 1,
    minHeight: 82,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 4,
  },
  noiseOn: { borderColor: colors.accent, backgroundColor: '#140306' },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});

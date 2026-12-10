import { useLocalSearchParams } from 'expo-router';
import { Play, Square } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { applyChain, makeTestSignal, type Stereo } from '../src/audio/dsp';
import { createLocalPlayer, writeWav, type LocalPlayer } from '../src/audio/player';
import { SubHeader } from '../src/components/Header';
import { EffectIcon } from '../src/components/icons';
import { ListRow } from '../src/components/ListRow';
import { Button, Card, Divider, Note, Segmented, Toggle } from '../src/components/primitives';
import { Screen } from '../src/components/Screen';
import { EFFECTS } from '../src/features/home/EffectsAccordion';
import { appStore, useApp } from '../src/state';
import { colors, space, type } from '../src/theme/tokens';
import type { AudioChannel, ChannelEffectKey } from '../src/types/audio';

const CHAIN: ChannelEffectKey[] = ['eq', 'pitch', 'pan', 'reverb', 'compression', 'gate'];
let drySignal: Stereo | null = null;

type Mode = 'idle' | 'rendering' | 'original' | 'processed';

/**
 * Optional audio demonstration. Renders a generated test loop through a phone-side
 * approximation of the selected channel's effects. Kept separate from the hardware layer.
 */
export default function DemoScreen() {
  const params = useLocalSearchParams<{ effect?: string }>();
  const initial = CHAIN.includes(params.effect as ChannelEffectKey) ? (params.effect as ChannelEffectKey) : null;
  const [channel, setChannel] = useState<AudioChannel>('music');
  const [include, setInclude] = useState<Record<ChannelEffectKey, boolean>>(
    () => Object.fromEntries(CHAIN.map((k) => [k, initial ? k === initial : true])) as Record<ChannelEffectKey, boolean>,
  );
  const fx = useApp((s) => s.audio.effects[channel]);
  const bg = useApp((s) => s.audio.backgroundNoise);
  const [mode, setMode] = useState<Mode>('idle');
  const [error, setError] = useState<string | null>(null);
  const player = useRef<LocalPlayer | null>(null);

  useEffect(() => () => player.current?.release(), []);

  const stop = () => {
    player.current?.release();
    player.current = null;
    setMode('idle');
  };

  const play = async (processed: boolean) => {
    stop();
    setError(null);
    setMode('rendering');
    await new Promise((r) => setTimeout(r, 30));
    try {
      if (!drySignal) drySignal = makeTestSignal();
      const only = CHAIN.filter((k) => include[k]);
      const audio = processed ? applyChain(drySignal, appStore.getState().audio.effects[channel], only) : drySignal;
      const uri = writeWav(processed ? 'demo-fx.wav' : 'demo-dry.wav', audio);
      const p = await createLocalPlayer(uri, { volume: 0.9 });
      player.current = p;
      p.onFinish(() => setMode('idle'));
      p.play();
      setMode(processed ? 'processed' : 'original');
    } catch (e) {
      setMode('idle');
      setError('Audio playback is not available in this environment. All effect controls still work and are sent to the headphones.');
      console.warn('demo playback failed', e);
    }
  };

  const activeIncluded = CHAIN.filter((k) => include[k] && fx[k].enabled);

  return (
    <Screen header={<SubHeader title="Audio demo" />}>
      <Text style={[type.bodyMuted, { marginBottom: space.lg }]}>
        Hear an approximation of your current effect settings on a generated music loop, played through this phone.
      </Text>
      <Text style={[type.label, { marginBottom: space.sm }]}>Use settings from</Text>
      <Segmented
        label="Channel settings"
        options={[
          { value: 'music', label: 'Music' },
          { value: 'environment', label: 'Environment' },
        ]}
        value={channel}
        onChange={setChannel}
      />
      <Card style={{ marginTop: space.lg }} padded={false}>
        {CHAIN.map((k, i) => {
          const title = EFFECTS.find((e) => e.id === k)!.title;
          return (
            <View key={k} style={{ paddingHorizontal: space.lg }}>
              {i > 0 ? <Divider /> : null}
              <ListRow
                icon={<EffectIcon id={k} color={fx[k].enabled ? colors.text : colors.textMuted} />}
                title={title}
                subtitle={fx[k].enabled ? 'On for this channel' : 'Off for this channel — no audible change'}
                right={
                  <Toggle value={include[k]} label={`Include ${title} in demo`} onChange={(v) => setInclude((s) => ({ ...s, [k]: v }))} />
                }
              />
            </View>
          );
        })}
      </Card>
      <View style={styles.buttons}>
        <Button
          style={{ flex: 1 }}
          variant="secondary"
          label={mode === 'original' ? 'Stop' : 'Original'}
          icon={
            mode === 'original' ? (
              <Square size={16} color={colors.text} fill={colors.text} />
            ) : (
              <Play size={16} color={colors.text} fill={colors.text} />
            )
          }
          onPress={() => (mode === 'original' ? stop() : play(false))}
        />
        <Button
          style={{ flex: 1 }}
          label={mode === 'processed' ? 'Stop' : 'With effects'}
          icon={
            mode === 'processed' ? (
              <Square size={16} color={colors.text} fill={colors.text} />
            ) : (
              <Play size={16} color={colors.text} fill={colors.text} />
            )
          }
          onPress={() => (mode === 'processed' ? stop() : play(true))}
        />
      </View>
      {mode === 'rendering' ? (
        <View style={styles.rendering}>
          <ActivityIndicator color={colors.accent} />
          <Text style={type.caption}>Rendering on this phone…</Text>
        </View>
      ) : null}
      {activeIncluded.length === 0 ? (
        <Note tone="warning">None of the included effects are switched on for this channel, so both versions will sound the same.</Note>
      ) : null}
      {error ? <Note tone="warning">{error}</Note> : null}
      <View style={{ marginTop: space.lg, gap: space.sm }}>
        <Note>
          This is a phone-side approximation for demonstration. The production headphones are intended to run these effects in their own
          DSP; the app only sends control parameters. Pitch uses a simple delay-line shifter and reverb a compact algorithmic model.
        </Note>
        {bg.enabled ? <Note>Background noise is previewed separately from the Background Noise panel.</Note> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', gap: space.md, marginTop: space.lg, marginBottom: space.md },
  rendering: { flexDirection: 'row', alignItems: 'center', gap: space.sm, justifyContent: 'center', marginBottom: space.md },
});

import { Lock } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Circle, Line } from 'react-native-svg';
import { haptic } from '../../components/haptics';
import { getDeviceAdapter } from '../../hardware';
import { pressLocked, rotationLocked } from '../../hardware/dialActions';
import { useApp } from '../../state';
import { colors, radius, space, type } from '../../theme/tokens';
import type { DialSide } from '../../types/device';

const SIZE = 112;
const DETENT_DEG = 24;

function Knob({ side, disabled }: { side: DialSide; disabled: boolean }) {
  const lock = useApp((s) => s.dials[side].lock);
  const angle = useSharedValue(0);
  const startAngle = useRef(0);
  const accum = useRef(0);
  const center = SIZE / 2;

  // Mock device or the firmware (virtual / remote): both accept dial input like the physical encoders.
  const sim = getDeviceAdapter().dialInput;

  const pointerAngle = (x: number, y: number) => (Math.atan2(y - center, x - center) * 180) / Math.PI;

  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(4)
    .enabled(!disabled && !!sim)
    .onStart((e) => {
      startAngle.current = pointerAngle(e.x, e.y);
      accum.current = 0;
    })
    .onUpdate((e) => {
      const a = pointerAngle(e.x, e.y);
      let d = a - startAngle.current;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      startAngle.current = a;
      angle.value += d;
      accum.current += d;
      while (Math.abs(accum.current) >= DETENT_DEG) {
        const dir = accum.current > 0 ? 1 : -1;
        accum.current -= dir * DETENT_DEG;
        haptic('tick');
        sim?.rotateDial(side, dir);
      }
    })
    .onEnd(() => {
      // Detented dial settles on the nearest click.
      angle.value = withSpring(Math.round(angle.value / DETENT_DEG) * DETENT_DEG);
    });

  const single = Gesture.Tap()
    .runOnJS(true)
    .enabled(!disabled && !!sim)
    .onEnd((_e, ok) => {
      if (!ok) return;
      haptic('tap');
      sim?.pressDial(side, 'single');
    });
  const double = Gesture.Tap()
    .runOnJS(true)
    .numberOfTaps(2)
    .enabled(!disabled && !!sim)
    .onEnd((_e, ok) => {
      if (!ok) return;
      haptic('success');
      sim?.pressDial(side, 'double');
    });
  const gesture = Gesture.Race(pan, Gesture.Exclusive(double, single));

  const knobStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}deg` }] }));

  return (
    <View style={{ alignItems: 'center', gap: space.sm }}>
      <GestureDetector gesture={gesture}>
        <View
          style={[styles.knobWrap, disabled && { opacity: 0.4 }]}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`${side === 'left' ? 'Left' : 'Right'} dial simulator. Rotate to change ${side === 'left' ? 'environment' : 'music'} volume, tap for single press, double tap for double press.`}
          accessibilityActions={[
            { name: 'increment' },
            { name: 'decrement' },
            { name: 'activate' },
            { name: 'longpress', label: 'Double press' },
          ]}
          onAccessibilityAction={(e) => {
            if (disabled || !sim) return;
            const n = e.nativeEvent.actionName;
            if (n === 'increment') sim.rotateDial(side, 1);
            if (n === 'decrement') sim.rotateDial(side, -1);
            if (n === 'activate') sim.pressDial(side, 'single');
            if (n === 'longpress') sim.pressDial(side, 'double');
          }}
        >
          <Animated.View style={knobStyle}>
            <Svg width={SIZE} height={SIZE}>
              <Circle cx={center} cy={center} r={center - 2} fill="#E9E9EC" />
              {Array.from({ length: 30 }).map((_, i) => {
                const a = (i / 30) * Math.PI * 2;
                return (
                  <Line
                    key={i}
                    x1={center + Math.cos(a) * (center - 3)}
                    y1={center + Math.sin(a) * (center - 3)}
                    x2={center + Math.cos(a) * (center - 11)}
                    y2={center + Math.sin(a) * (center - 11)}
                    stroke="#B8B8BE"
                    strokeWidth={2}
                  />
                );
              })}
              <Circle cx={center} cy={center} r={center - 16} fill="#F6F6F8" stroke="#D2D2D6" strokeWidth={1} />
              <Line x1={center} y1={18} x2={center} y2={34} stroke={colors.accent} strokeWidth={4} strokeLinecap="round" />
            </Svg>
          </Animated.View>
          {lock !== 'unlocked' ? (
            <View style={styles.lockBadge}>
              <Lock size={14} color={colors.text} />
            </View>
          ) : null}
        </View>
      </GestureDetector>
      <Text style={type.label}>{side === 'left' ? 'Left · Environment' : 'Right · Music'}</Text>
      <Text style={[type.caption, { color: lock === 'unlocked' ? colors.textMuted : colors.warning }]}>
        {lock === 'unlocked'
          ? 'Unlocked'
          : rotationLocked(lock) && pressLocked(lock)
            ? 'Fully locked'
            : rotationLocked(lock)
              ? 'Rotation locked'
              : 'Press locked'}
      </Text>
    </View>
  );
}

/** Interactive dial tester: events go through the simulated hardware, exactly like physical dial input. */
export function DialSimulator() {
  const connected = useApp((s) => s.device?.connection === 'connected');
  const feedback = useApp((s) => s.dialFeedback);
  const env = useApp((s) => s.audio.volumes.environment);
  const music = useApp((s) => s.audio.volumes.music);
  const envMuted = useApp((s) => s.audio.muted.environment);
  const musicMuted = useApp((s) => s.audio.muted.music);
  const anc = useApp((s) => s.audio.anc);
  const playback = useApp((s) => s.device?.playback);
  const [shown, setShown] = useState<typeof feedback>(null);

  useEffect(() => {
    if (!feedback) return;
    setShown(feedback);
    const t = setTimeout(() => setShown(null), 2200);
    return () => clearTimeout(t);
  }, [feedback]);

  let message = 'Rotate a dial, tap once or tap twice.';
  if (!connected) message = 'Connect your headphones to test the dials.';
  else if (shown?.kind === 'rotate')
    message = `${shown.side === 'left' ? 'Environment' : 'Music'} ${shown.volume}%${shown.limited ? ' · limit reached' : ''}`;
  else if (shown?.kind === 'press') message = `${shown.gesture === 'single' ? 'Single' : 'Double'} press → ${shown.label}`;
  else if (shown?.kind === 'blocked') message = `${shown.side === 'left' ? 'Left' : 'Right'} dial ${shown.input} is locked`;

  return (
    <View style={styles.wrap}>
      <View style={styles.knobs}>
        <Knob side="left" disabled={!connected} />
        <Knob side="right" disabled={!connected} />
      </View>
      <Animated.View
        key={shown?.at ?? 0}
        entering={FadeIn.duration(150)}
        style={[styles.feedback, shown?.kind === 'blocked' && { borderColor: colors.warning }]}
      >
        <Text
          style={[type.body, { textAlign: 'center', color: shown?.kind === 'blocked' ? colors.warning : colors.text }]}
          accessibilityLiveRegion="polite"
        >
          {message}
        </Text>
      </Animated.View>
      <View style={styles.readout}>
        <Text style={type.caption}>Env {envMuted ? 'muted' : `${env}%`}</Text>
        <Text style={type.caption}>Music {musicMuted ? 'muted' : `${music}%`}</Text>
        <Text style={type.caption}>ANC {anc ? 'on' : 'off'}</Text>
        <Text style={type.caption}>{playback === 'playing' ? 'Playing' : 'Paused'}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.md,
  },
  knobs: { flexDirection: 'row', justifyContent: 'space-around' },
  knobWrap: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    shadowColor: '#000',
    shadowOpacity: 0.6,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  lockBadge: {
    position: 'absolute',
    right: -4,
    top: -4,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.warning,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedback: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    paddingHorizontal: space.md,
  },
  readout: { flexDirection: 'row', justifyContent: 'space-around' },
});

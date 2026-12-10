import { useCallback, useEffect, useRef, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { colors } from '../theme/tokens';
import { haptic } from './haptics';

export interface SliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  /** Values above this are unreachable (e.g. hearing safety limit). Shown as a marker. */
  limit?: number;
  /** Fill from the centre instead of the left (balance / gain controls). */
  centered?: boolean;
  vertical?: boolean;
  disabled?: boolean;
  /** Track thickness */
  thickness?: number;
  /** Length of the vertical slider */
  length?: number;
  accessibilityLabel: string;
  formatValue?: (v: number) => string;
  onChange: (v: number) => void;
  onChangeEnd?: (v: number) => void;
}

const THUMB = 24;

export function Slider({
  value,
  min = 0,
  max = 100,
  step = 1,
  limit,
  centered = false,
  vertical = false,
  disabled = false,
  thickness = 6,
  length = 160,
  accessibilityLabel,
  formatValue,
  onChange,
  onChangeEnd,
}: SliderProps) {
  const [size, setSize] = useState(0);
  const sizeRef = useRef(0);
  const dragging = useSharedValue(0);
  const range = max - min;
  const toPos = (v: number) => (Math.min(max, Math.max(min, v)) - min) / range;
  const pos = useSharedValue(toPos(value));
  const lastEmitted = useRef(value);
  const isDragging = useRef(false);

  useEffect(() => {
    if (!isDragging.current) {
      pos.value = withTiming(toPos(value), { duration: 140 });
      lastEmitted.current = value;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, min, max]);

  const quantize = useCallback(
    (p: number) => {
      let v = min + Math.min(1, Math.max(0, p)) * range;
      v = Math.round(v / step) * step;
      v = Number(v.toFixed(4));
      if (limit !== undefined) v = Math.min(v, limit);
      return Math.min(max, Math.max(min, v));
    },
    [min, max, range, step, limit],
  );

  const emit = useCallback(
    (coord: number, end: boolean) => {
      const len = sizeRef.current;
      if (len <= 0) return;
      const raw = (coord - THUMB / 2) / (len - THUMB);
      const p = vertical ? 1 - raw : raw;
      const v = quantize(p);
      pos.value = toPos(v);
      if (v !== lastEmitted.current) {
        lastEmitted.current = v;
        if (limit !== undefined && v === limit) haptic('limit');
        else if (centered && v === 0) haptic('tick');
        onChange(v);
      }
      if (end) onChangeEnd?.(v);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quantize, onChange, onChangeEnd, vertical, limit, centered],
  );

  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(!disabled)
    .activeOffsetX(vertical ? [-1000, 1000] : [-4, 4])
    .activeOffsetY(vertical ? [-4, 4] : [-1000, 1000])
    .failOffsetY(vertical ? [-1000, 1000] : [-14, 14])
    .failOffsetX(vertical ? [-14, 14] : [-1000, 1000])
    .onStart((e) => {
      isDragging.current = true;
      dragging.value = withSpring(1);
      emit(vertical ? e.y : e.x, false);
    })
    .onUpdate((e) => emit(vertical ? e.y : e.x, false))
    .onEnd((e) => emit(vertical ? e.y : e.x, true))
    .onFinalize(() => {
      isDragging.current = false;
      dragging.value = withSpring(0);
    });

  const tap = Gesture.Tap()
    .runOnJS(true)
    .enabled(!disabled)
    .maxDuration(350)
    .onEnd((e) => {
      haptic('select');
      emit(vertical ? e.y : e.x, true);
    });

  const gesture = Gesture.Race(pan, tap);

  const onLayout = (e: LayoutChangeEvent) => {
    const s = vertical ? e.nativeEvent.layout.height : e.nativeEvent.layout.width;
    sizeRef.current = s;
    setSize(s);
  };

  const travel = Math.max(0, size - THUMB);
  const centerPos = centered ? toPos(0) : 0;

  const fillStyle = useAnimatedStyle(() => {
    const a = Math.min(pos.value, centerPos);
    const b = Math.max(pos.value, centerPos);
    const start = THUMB / 2 + a * travel;
    const extent = (b - a) * travel;
    return vertical ? { bottom: start, height: extent } : { left: start, width: extent };
  });

  const thumbStyle = useAnimatedStyle(() => {
    const offset = pos.value * travel;
    const scale = 1 + dragging.value * 0.14;
    return {
      transform: vertical ? [{ translateY: -offset }, { scale }] : [{ translateX: offset }, { scale }],
    };
  });

  const a11yStep = Math.max(step, range / 20);
  const text = formatValue ? formatValue(value) : `${value}`;

  return (
    <GestureDetector gesture={gesture}>
      <View
        onLayout={onLayout}
        style={[vertical ? { width: THUMB + 12, height: length } : { height: THUMB + 16 }, disabled && styles.disabled]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled }}
        accessibilityValue={{ min, max, now: value, text }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          if (disabled) return;
          const dir = e.nativeEvent.actionName === 'increment' ? 1 : -1;
          const v = quantize(toPos(value + dir * a11yStep));
          onChange(v);
          onChangeEnd?.(v);
        }}
        hitSlop={vertical ? { left: 8, right: 8 } : { top: 6, bottom: 6 }}
      >
        <View
          style={[
            styles.track,
            vertical
              ? { width: thickness, top: THUMB / 2, bottom: THUMB / 2, left: (THUMB + 12 - thickness) / 2 }
              : { height: thickness, left: THUMB / 2, right: THUMB / 2, top: (THUMB + 16 - thickness) / 2 },
            { borderRadius: thickness },
          ]}
        />
        {limit !== undefined && limit < max && size > 0 && (
          <View
            pointerEvents="none"
            style={[
              styles.limit,
              vertical
                ? { left: 4, right: 4, height: 2, bottom: THUMB / 2 + toPos(limit) * travel }
                : { top: 6, bottom: 6, width: 2, left: THUMB / 2 + toPos(limit) * travel },
            ]}
          />
        )}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.fill,
            vertical ? { width: thickness, left: (THUMB + 12 - thickness) / 2 } : { height: thickness, top: (THUMB + 16 - thickness) / 2 },
            { borderRadius: thickness },
            fillStyle,
          ]}
        />
        <Animated.View pointerEvents="none" style={[styles.thumb, vertical ? { left: 6, bottom: 0 } : { top: 8, left: 0 }, thumbStyle]} />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  track: { position: 'absolute', backgroundColor: colors.track },
  fill: { position: 'absolute', backgroundColor: colors.accent },
  limit: { position: 'absolute', backgroundColor: colors.warning, borderRadius: 1, opacity: 0.9 },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: colors.handle,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  disabled: { opacity: 0.35 },
});

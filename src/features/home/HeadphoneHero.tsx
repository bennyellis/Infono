import { useEffect } from 'react';
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { colors } from '../../theme/tokens';

const headphones = require('../../../assets/images/headphones.png');
const ASPECT = 639 / 585;

function arc(cx: number, cy: number, r: number, startDeg: number, endDeg: number) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const x1 = cx + r * Math.cos(rad(startDeg));
  const y1 = cy + r * Math.sin(rad(startDeg));
  const x2 = cx + r * Math.cos(rad(endDeg));
  const y2 = cy + r * Math.sin(rad(endDeg));
  const large = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} ${endDeg > startDeg ? 1 : 0} ${x2} ${y2}`;
}

/** Large frontal product render with the red halo from the concept. */
export function HeadphoneHero({ active }: { active: boolean }) {
  const { width: screenW } = useWindowDimensions();
  const w = Math.min(screenW - 40, 460);
  const imgW = w * 0.74;
  const imgH = imgW * ASPECT;
  const h = imgH + 16;
  const glow = useSharedValue(active ? 1 : 0.15);

  useEffect(() => {
    if (active) {
      glow.value = withTiming(1, { duration: 500 });
      glow.value = withRepeat(withTiming(0.72, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true);
    } else {
      glow.value = withTiming(0.12, { duration: 500 });
    }
  }, [active, glow]);

  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  const imgStyle = useAnimatedStyle(() => ({ opacity: withTiming(active ? 1 : 0.38, { duration: 400 }) }));

  const cx = w / 2;
  const cy = h * 0.5;
  const r = w * 0.47;
  const left = arc(cx, cy, r, 145, 212);
  const right = arc(cx, cy, r, -32, 35);

  return (
    <View style={{ width: w, height: h, alignSelf: 'center' }} accessibilityRole="image" accessibilityLabel="Infono headphones">
      <Animated.View style={[StyleSheet.absoluteFill, glowStyle]} pointerEvents="none">
        <Svg width={w} height={h}>
          <Defs>
            <RadialGradient id="halo" cx="50%" cy="55%" r="55%">
              <Stop offset="0" stopColor={colors.accent} stopOpacity="0.20" />
              <Stop offset="0.55" stopColor={colors.accent} stopOpacity="0.06" />
              <Stop offset="1" stopColor={colors.accent} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Path d={`M0 0 H${w} V${h} H0 Z`} fill="url(#halo)" />
          {[18, 10, 5].map((sw, i) => (
            <Path
              key={`l${sw}`}
              d={left}
              stroke={colors.accent}
              strokeOpacity={[0.08, 0.16, 0.35][i]}
              strokeWidth={sw}
              fill="none"
              strokeLinecap="round"
            />
          ))}
          {[18, 10, 5].map((sw, i) => (
            <Path
              key={`r${sw}`}
              d={right}
              stroke={colors.accent}
              strokeOpacity={[0.08, 0.16, 0.35][i]}
              strokeWidth={sw}
              fill="none"
              strokeLinecap="round"
            />
          ))}
          <Path d={left} stroke="#FF5468" strokeWidth={2.2} fill="none" strokeLinecap="round" />
          <Path d={right} stroke="#FF5468" strokeWidth={2.2} fill="none" strokeLinecap="round" />
        </Svg>
      </Animated.View>
      <Animated.View style={[{ position: 'absolute', left: (w - imgW) / 2, top: 6 }, imgStyle]}>
        <Image source={headphones} style={{ width: imgW, height: imgH }} resizeMode="contain" />
      </Animated.View>
    </View>
  );
}

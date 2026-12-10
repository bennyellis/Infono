import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Defs, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { eqResponseDb } from '../../audio/dsp';
import { colors } from '../../theme/tokens';
import { EQ_GAIN_MAX, EQ_GAIN_MIN } from '../../types/audio';

/** Live frequency-response curve computed from the same biquad model used by the audio demo. */
export function EqGraph({ gains, enabled, height = 150 }: { gains: number[]; enabled: boolean; height?: number }) {
  const [width, setWidth] = useState(0);
  const pad = 6;
  const points = 96;
  const fMin = 20;
  const fMax = 20000;
  const yFor = (db: number) =>
    pad + ((EQ_GAIN_MAX - Math.max(EQ_GAIN_MIN, Math.min(EQ_GAIN_MAX, db))) / (EQ_GAIN_MAX - EQ_GAIN_MIN)) * (height - pad * 2);

  let d = '';
  if (width > 0) {
    for (let i = 0; i <= points; i++) {
      const f = fMin * Math.pow(fMax / fMin, i / points);
      const db = enabled ? eqResponseDb(gains, f) : 0;
      const x = (i / points) * width;
      d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${yFor(db).toFixed(1)} `;
    }
  }
  const fill = d ? `${d} L${width} ${height} L0 ${height} Z` : '';
  const xFor = (f: number) => (Math.log(f / fMin) / Math.log(fMax / fMin)) * width;

  return (
    <View
      style={{ height }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={enabled ? 'Equalizer frequency response graph' : 'Equalizer off, flat response'}
    >
      {width > 0 ? (
        <Svg width={width} height={height}>
          <Defs>
            <LinearGradient id="eqfill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.accent} stopOpacity={enabled ? 0.35 : 0.08} />
              <Stop offset="1" stopColor={colors.accent} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          {[-12, -6, 0, 6, 12].map((db) => (
            <Line
              key={db}
              x1={0}
              x2={width}
              y1={yFor(db)}
              y2={yFor(db)}
              stroke={db === 0 ? colors.borderStrong : colors.divider}
              strokeWidth={1}
            />
          ))}
          {[100, 1000, 10000].map((f) => (
            <Line key={f} x1={xFor(f)} x2={xFor(f)} y1={0} y2={height} stroke={colors.divider} strokeWidth={1} />
          ))}
          {[100, 1000, 10000].map((f) => (
            <SvgText key={`t${f}`} x={xFor(f) + 4} y={height - 4} fill={colors.textFaint} fontSize={10}>
              {f >= 1000 ? `${f / 1000}k` : f}
            </SvgText>
          ))}
          <SvgText x={4} y={yFor(12) + 10} fill={colors.textFaint} fontSize={10}>
            +12 dB
          </SvgText>
          <SvgText x={4} y={yFor(-12) - 4} fill={colors.textFaint} fontSize={10}>
            −12 dB
          </SvgText>
          <Path d={fill} fill="url(#eqfill)" />
          <Path d={d} stroke={enabled ? colors.accent : colors.textFaint} strokeWidth={2.5} fill="none" strokeLinejoin="round" />
        </Svg>
      ) : null}
    </View>
  );
}

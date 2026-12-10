import { Minus, Plus } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { IconButton } from '../../components/primitives';
import { Slider } from '../../components/Slider';
import { colors, space, type } from '../../theme/tokens';

/** Labelled slider row used by every effect panel. */
export function ParamSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  format,
  disabled,
  centered,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  format?: (v: number) => string;
  disabled?: boolean;
  centered?: boolean;
  onChange: (v: number) => void;
}) {
  const text = format ? format(value) : `${Number(value.toFixed(step < 1 ? 1 : 0))}${unit}`;
  return (
    <View style={styles.param}>
      <View style={styles.paramHead}>
        <Text style={[type.body, { color: disabled ? colors.textMuted : colors.text }]}>{label}</Text>
        <Text style={[type.body, styles.paramValue]}>{text}</Text>
      </View>
      <Slider
        value={value}
        min={min}
        max={max}
        step={step}
        centered={centered}
        disabled={disabled}
        accessibilityLabel={label}
        formatValue={() => text}
        onChange={onChange}
      />
    </View>
  );
}

export function StepperControl({
  value,
  min,
  max,
  onChange,
  label,
  disabled,
  format = (v) => `${v}`,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
  disabled?: boolean;
  format?: (v: number) => string;
}) {
  return (
    <View style={styles.stepper} accessible={false}>
      <IconButton
        size={56}
        variant="filled"
        label={`Decrease ${label}`}
        disabled={disabled || value <= min}
        onPress={() => onChange(Math.max(min, value - 1))}
        icon={<Minus size={26} color={colors.text} />}
      />
      <View
        style={{ minWidth: 120, alignItems: 'center' }}
        accessible
        accessibilityLabel={`${label} ${format(value)}`}
        accessibilityLiveRegion="polite"
      >
        <Text style={[type.value, { fontSize: 52, color: disabled ? colors.textMuted : colors.text }]}>{format(value)}</Text>
      </View>
      <IconButton
        size={56}
        variant="filled"
        label={`Increase ${label}`}
        disabled={disabled || value >= max}
        onPress={() => onChange(Math.min(max, value + 1))}
        icon={<Plus size={26} color={colors.text} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  param: { marginBottom: space.md },
  paramHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  paramValue: { color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.lg, marginVertical: space.lg },
});

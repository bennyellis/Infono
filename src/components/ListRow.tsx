import { ChevronRight } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, space, type } from '../theme/tokens';
import { PressableScale } from './primitives';

export interface ListRowProps {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  value?: string;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  large?: boolean;
  accessibilityHint?: string;
}

export function ListRow({
  icon,
  title,
  subtitle,
  value,
  right,
  onPress,
  chevron = !!onPress,
  destructive,
  disabled,
  large,
  accessibilityHint,
}: ListRowProps) {
  const content = (
    <View style={[styles.row, large && styles.rowLarge]}>
      {icon ? <View style={[styles.icon, large && { width: 44 }]}>{icon}</View> : null}
      <View style={styles.text}>
        <Text style={[large ? [type.headline, { fontSize: 19 }] : type.body, destructive && { color: colors.danger }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[type.caption, { fontSize: large ? 15 : 13, marginTop: 2, color: colors.textSecondary }]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[type.bodyMuted, styles.value, { color: colors.textSecondary }]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {right}
      {chevron ? <ChevronRight size={20} color={colors.textSecondary} strokeWidth={2} /> : null}
    </View>
  );
  if (!onPress) return content;
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      scaleTo={0.985}
      accessibilityLabel={value ? `${title}, ${value}` : subtitle ? `${title}. ${subtitle}` : title}
      accessibilityHint={accessibilityHint}
    >
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingVertical: space.sm, gap: space.md },
  rowLarge: { minHeight: 84, paddingVertical: space.lg, gap: space.lg },
  icon: { width: 32, alignItems: 'center' },
  text: { flex: 1 },
  value: { fontSize: 14, maxWidth: 150, textAlign: 'right' },
});

import { CircleCheck, CircleX, Info, TriangleAlert } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../state';
import type { Toast } from '../state/types';
import { colors, radius, space, type } from '../theme/tokens';

const ICONS = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleX };
const TINT = { info: colors.textSecondary, success: colors.success, warning: colors.warning, error: colors.danger };

function ToastItem({ t }: { t: Toast }) {
  const dismiss = useApp((s) => s.dismissToast);
  useEffect(() => {
    const timer = setTimeout(() => dismiss(t.id), t.tone === 'error' ? 4500 : 3000);
    return () => clearTimeout(timer);
  }, [t.id, t.tone, dismiss]);
  const Icon = ICONS[t.tone];
  return (
    <Animated.View entering={FadeInUp.duration(220)} exiting={FadeOutUp.duration(180)} layout={LinearTransition}>
      <Pressable
        onPress={() => dismiss(t.id)}
        style={styles.toast}
        accessibilityRole="alert"
        accessibilityLabel={t.message}
        accessibilityHint="Tap to dismiss"
      >
        <Icon size={18} color={TINT[t.tone]} strokeWidth={2} />
        <Text style={[type.body, { flex: 1, fontSize: 14 }]}>{t.message}</Text>
      </Pressable>
    </Animated.View>
  );
}

/** App-wide notifications (connection changes, low battery, failed commands). */
export function ToastHost() {
  const toasts = useApp((s) => s.toasts);
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + 68 }]}>
      {toasts.map((t) => (
        <ToastItem key={t.id} t={t} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: space.lg, right: space.lg, gap: space.sm, alignItems: 'stretch' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surfaceHigh,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 8,
    maxWidth: 600,
    alignSelf: 'center',
    width: '100%',
  },
});

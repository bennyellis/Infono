import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

type Kind = 'tap' | 'select' | 'tick' | 'limit' | 'success' | 'warning';

let lastTick = 0;

/** Subtle, rate-limited haptic feedback. Never throws. */
export function haptic(kind: Kind = 'tap') {
  if (Platform.OS === 'web') return;
  try {
    const now = Date.now();
    if (kind === 'tick' || kind === 'select') {
      if (now - lastTick < 60) return;
      lastTick = now;
      void Haptics.selectionAsync();
      return;
    }
    if (kind === 'success') return void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (kind === 'warning' || kind === 'limit') return void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {
    // Haptics unavailable — ignore.
  }
}

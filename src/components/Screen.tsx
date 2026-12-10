import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
// Gesture-handler ScrollView so sliders and dials inside a page can win the gesture over scrolling.
import { ScrollView } from 'react-native-gesture-handler';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, space, TAB_BAR_HEIGHT } from '../theme/tokens';
import { BrandHeader } from './Header';

interface ScreenProps {
  children: ReactNode;
  /** Primary tab page: brand header + room for the tab bar. */
  tab?: boolean;
  header?: ReactNode;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  footer?: ReactNode;
}

export function Screen({ children, tab, header, scroll = true, contentStyle, footer }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const bottomPad = (tab ? TAB_BAR_HEIGHT + insets.bottom : insets.bottom) + space.xxl;
  const body = scroll ? (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.content, { paddingBottom: bottomPad }, contentStyle]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <Animated.View entering={FadeIn.duration(260)}>{children}</Animated.View>
    </ScrollView>
  ) : (
    <View style={[styles.flex, styles.content, { paddingBottom: bottomPad }, contentStyle]}>{children}</View>
  );
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {tab ? <BrandHeader /> : header}
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {body}
        {footer ? <View style={{ paddingHorizontal: space.xl, paddingBottom: insets.bottom + space.md }}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { paddingHorizontal: space.xl, paddingTop: space.sm, width: '100%', maxWidth: 640, alignSelf: 'center' },
});

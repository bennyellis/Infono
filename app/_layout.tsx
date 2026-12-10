import '../src/polyfills';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AmbientPreviewController } from '../src/audio/AmbientPreviewController';
import { DialogProvider } from '../src/components/Dialogs';
import { ToastHost } from '../src/components/Toasts';
import { appStore, useApp } from '../src/state';
import { colors } from '../src/theme/tokens';
import { VirtualDeviceHost } from '../src/virtual/VirtualDeviceHost';

SplashScreen.preventAutoHideAsync().catch(() => {});
SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});

export default function RootLayout() {
  const hydrated = useApp((s) => s.hydrated);

  useEffect(() => {
    appStore
      .getState()
      .init()
      .catch((e) => console.warn('Infono init failed', e))
      .finally(() => SplashScreen.hideAsync().catch(() => {}));
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <DialogProvider>
          {hydrated ? (
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.bg },
                animation: 'slide_from_right',
              }}
            >
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="effects/[id]" options={{ animation: 'slide_from_bottom' }} />
              <Stack.Screen name="presets/editor" options={{ animation: 'slide_from_bottom' }} />
              <Stack.Screen name="devices/pair" options={{ animation: 'slide_from_bottom' }} />
              <Stack.Screen name="virtual" options={{ animation: 'fade' }} />
            </Stack>
          ) : null}
          {/* Always mounted while Virtual device mode is active: hosts the firmware (WebAssembly) and its audio. */}
          <VirtualDeviceHost />
          <AmbientPreviewController />
          <ToastHost />
        </DialogProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.bg } });

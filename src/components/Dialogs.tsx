import { Delete } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { appStore } from '../state';
import type { ProtectedArea } from '../state/types';
import { colors, radius, space, type } from '../theme/tokens';
import { haptic } from './haptics';
import { Button, Divider } from './primitives';
import { Sheet } from './Sheet';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export interface PromptOptions {
  title: string;
  message?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  maxLength?: number;
}

export interface ChooseOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  destructive?: boolean;
  icon?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
}

interface DialogApi {
  confirm(o: ConfirmOptions): Promise<boolean>;
  prompt(o: PromptOptions): Promise<string | null>;
  choose<T extends string>(title: string, options: ChooseOption<T>[]): Promise<T | null>;
  /** Ask for a new 4-digit PIN (entered twice). */
  createPin(): Promise<string | null>;
  /** Always ask for the current PIN; resolves the verified PIN or null. */
  enterPin(reason?: string): Promise<string | null>;
  /** Resolve true if the area is unlocked or the user enters the correct PIN. */
  requirePin(area: ProtectedArea, reason?: string): Promise<boolean>;
}

type Pending =
  | { kind: 'confirm'; o: ConfirmOptions; resolve: (v: boolean) => void }
  | { kind: 'prompt'; o: PromptOptions; resolve: (v: string | null) => void }
  | { kind: 'choose'; title: string; options: ChooseOption<string>[]; resolve: (v: string | null) => void }
  | { kind: 'pin'; mode: 'verify' | 'create'; reason?: string; resolve: (v: string | null) => void };

const Ctx = createContext<DialogApi | null>(null);

export function useDialogs(): DialogApi {
  const api = useContext(Ctx);
  if (!api) throw new Error('useDialogs must be used inside <DialogProvider>');
  return api;
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPendingState] = useState<Pending | null>(null);
  const lastClosed = useRef(0);
  const setPending = useCallback((p: Pending | null) => {
    if (p === null) lastClosed.current = Date.now();
    setPendingState(p);
  }, []);

  // iOS cannot present a modal while another is still dismissing, so chained dialogs wait briefly.
  const open = useCallback(
    <T,>(make: (resolve: (v: T) => void) => Pending) =>
      new Promise<T>((resolve) => {
        const wait = Math.max(0, 380 - (Date.now() - lastClosed.current));
        setTimeout(() => setPending(make(resolve)), wait);
      }),
    [setPending],
  );

  const api = useMemo<DialogApi>(
    () => ({
      confirm: (o) => open<boolean>((resolve) => ({ kind: 'confirm', o, resolve })),
      prompt: (o) => open<string | null>((resolve) => ({ kind: 'prompt', o, resolve })),
      choose: <T extends string>(title: string, options: ChooseOption<T>[]) =>
        open<string | null>((resolve) => ({ kind: 'choose', title, options, resolve })) as Promise<T | null>,
      createPin: () => open<string | null>((resolve) => ({ kind: 'pin', mode: 'create', resolve })),
      enterPin: (reason) => open<string | null>((resolve) => ({ kind: 'pin', mode: 'verify', reason, resolve })),
      requirePin: async (area, reason) => {
        if (!appStore.getState().isLocked(area)) return true;
        const pin = await open<string | null>((resolve) => ({ kind: 'pin', mode: 'verify', reason, resolve }));
        return pin !== null;
      },
    }),
    [open],
  );

  const close = () => setPending(null);

  return (
    <Ctx.Provider value={api}>
      {children}
      <Sheet
        visible={pending?.kind === 'confirm'}
        onClose={() => {
          if (pending?.kind === 'confirm') pending.resolve(false);
          close();
        }}
        title={pending?.kind === 'confirm' ? pending.o.title : undefined}
      >
        {pending?.kind === 'confirm' ? (
          <View style={{ gap: space.md }}>
            {pending.o.message ? <Text style={[type.bodyMuted, styles.center]}>{pending.o.message}</Text> : null}
            <Button
              label={pending.o.confirmLabel ?? 'Confirm'}
              variant={pending.o.destructive ? 'danger' : 'primary'}
              onPress={() => {
                if (pending.o.destructive) haptic('warning');
                pending.resolve(true);
                close();
              }}
            />
            <Button
              label={pending.o.cancelLabel ?? 'Cancel'}
              variant="secondary"
              onPress={() => {
                pending.resolve(false);
                close();
              }}
            />
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={pending?.kind === 'prompt'}
        onClose={() => {
          if (pending?.kind === 'prompt') pending.resolve(null);
          close();
        }}
        title={pending?.kind === 'prompt' ? pending.o.title : undefined}
      >
        {pending?.kind === 'prompt' ? <PromptBody p={pending} close={close} /> : null}
      </Sheet>

      <Sheet
        visible={pending?.kind === 'choose'}
        onClose={() => {
          if (pending?.kind === 'choose') pending.resolve(null);
          close();
        }}
        title={pending?.kind === 'choose' ? pending.title : undefined}
      >
        {pending?.kind === 'choose' ? (
          <ScrollView style={{ maxHeight: 460 }} bounces={false}>
            {pending.options.map((o, i) => (
              <View key={o.value}>
                {i > 0 ? <Divider /> : null}
                <Pressable
                  disabled={o.disabled}
                  onPress={() => {
                    haptic('select');
                    pending.resolve(o.value);
                    close();
                  }}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected: !!o.selected, disabled: !!o.disabled }}
                  accessibilityLabel={o.description ? `${o.label}. ${o.description}` : o.label}
                  style={({ pressed }) => [styles.option, pressed && { opacity: 0.6 }, o.disabled && { opacity: 0.35 }]}
                >
                  {o.icon ? <View style={{ width: 30, alignItems: 'center' }}>{o.icon}</View> : null}
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        type.body,
                        o.destructive && { color: colors.danger },
                        o.selected && { color: colors.accent, fontWeight: '600' },
                      ]}
                    >
                      {o.label}
                    </Text>
                    {o.description ? <Text style={[type.caption, { marginTop: 2 }]}>{o.description}</Text> : null}
                  </View>
                  {o.selected ? <View style={styles.selDot} /> : null}
                </Pressable>
              </View>
            ))}
          </ScrollView>
        ) : null}
      </Sheet>

      <Sheet
        visible={pending?.kind === 'pin'}
        onClose={() => {
          if (pending?.kind === 'pin') pending.resolve(null);
          close();
        }}
        title={pending?.kind === 'pin' ? (pending.mode === 'create' ? 'Create parental PIN' : 'Enter parental PIN') : undefined}
      >
        {pending?.kind === 'pin' ? <PinBody p={pending} close={close} /> : null}
      </Sheet>
    </Ctx.Provider>
  );
}

function PromptBody({ p, close }: { p: Extract<Pending, { kind: 'prompt' }>; close: () => void }) {
  const [value, setValue] = useState(p.o.initialValue ?? '');
  const submit = () => {
    const v = value.trim();
    if (!v) return;
    p.resolve(v);
    close();
  };
  return (
    <View style={{ gap: space.md }}>
      {p.o.message ? <Text style={[type.bodyMuted, styles.center]}>{p.o.message}</Text> : null}
      <TextInput
        value={value}
        onChangeText={setValue}
        placeholder={p.o.placeholder}
        placeholderTextColor={colors.textFaint}
        autoFocus
        maxLength={p.o.maxLength ?? 28}
        returnKeyType="done"
        onSubmitEditing={submit}
        selectionColor={colors.accent}
        style={styles.input}
        accessibilityLabel={p.o.title}
      />
      <Button label={p.o.confirmLabel ?? 'Save'} onPress={submit} disabled={!value.trim()} />
      <Button
        label="Cancel"
        variant="secondary"
        onPress={() => {
          p.resolve(null);
          close();
        }}
      />
    </View>
  );
}

function PinBody({ p, close }: { p: Extract<Pending, { kind: 'pin' }>; close: () => void }) {
  const [digits, setDigits] = useState('');
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shake = useSharedValue(0);
  const attempts = useRef(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  const fail = (msg: string) => {
    haptic('warning');
    setError(msg);
    setDigits('');
    shake.value = withSequence(
      withTiming(-10, { duration: 50 }),
      withTiming(10, { duration: 50 }),
      withTiming(-6, { duration: 50 }),
      withTiming(0, { duration: 50 }),
    );
  };

  const complete = (pin: string) => {
    if (p.mode === 'verify') {
      if (appStore.getState().unlockWithPin(pin)) {
        haptic('success');
        p.resolve(pin);
        close();
      } else {
        attempts.current += 1;
        fail(
          attempts.current >= 3
            ? 'Incorrect PIN. PIN recovery is not available in this demo build; the hardware recovery method is still to be decided.'
            : 'Incorrect PIN.',
        );
      }
      return;
    }
    if (!first) {
      setFirst(pin);
      setDigits('');
      setError(null);
      return;
    }
    if (pin === first) {
      appStore.getState().setPin(pin);
      haptic('success');
      p.resolve(pin);
      close();
    } else {
      setFirst(null);
      fail('PINs did not match. Start again.');
    }
  };

  const press = (k: string) => {
    haptic('tick');
    if (k === 'del') return setDigits((d) => d.slice(0, -1));
    setDigits((d) => {
      const next = (d + k).slice(0, 4);
      if (next.length === 4) setTimeout(() => complete(next), 120);
      return next;
    });
  };

  const prompt =
    p.mode === 'create'
      ? first
        ? 'Enter the PIN again to confirm.'
        : 'Choose a 4-digit PIN. You will need it to change protected settings.'
      : (p.reason ?? 'This area is protected by parental controls.');

  return (
    <View style={{ alignItems: 'center', gap: space.lg }}>
      <Text style={[type.bodyMuted, styles.center]}>{prompt}</Text>
      <Animated.View
        style={[{ flexDirection: 'row', gap: 18 }, shakeStyle]}
        accessible
        accessibilityLabel={`${digits.length} of 4 digits entered`}
      >
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.pinDot, i < digits.length && styles.pinDotOn]} />
        ))}
      </Animated.View>
      {error ? <Text style={[type.caption, { color: colors.danger, textAlign: 'center' }]}>{error}</Text> : null}
      <View style={styles.pad}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k, i) =>
          k === '' ? (
            <View key={i} style={styles.key} />
          ) : (
            <Pressable
              key={i}
              onPress={() => press(k)}
              style={({ pressed }) => [styles.key, styles.keyBtn, pressed && { backgroundColor: colors.surfaceHigh }]}
              accessibilityRole="button"
              accessibilityLabel={k === 'del' ? 'Delete digit' : k}
            >
              {k === 'del' ? (
                <Delete size={24} color={colors.text} strokeWidth={1.6} />
              ) : (
                <Text style={[type.title, { fontWeight: '500' }]}>{k}</Text>
              )}
            </Pressable>
          ),
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', minHeight: 54, gap: space.md, paddingVertical: space.sm },
  selDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
  input: {
    ...type.body,
    fontSize: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    minHeight: 52,
  },
  pinDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.textMuted },
  pinDotOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  pad: { flexDirection: 'row', flexWrap: 'wrap', width: 3 * 84, justifyContent: 'center' },
  key: { width: 72, height: 60, margin: 6, alignItems: 'center', justifyContent: 'center' },
  keyBtn: { borderRadius: 30, backgroundColor: colors.surface },
});

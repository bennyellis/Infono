import AsyncStorage from '@react-native-async-storage/async-storage';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { getDeviceAdapter } from '../hardware';
import { createAppStore } from './createAppStore';
import type { AppState } from './types';

/** The single shared source of truth for every screen. */
export const appStore = createAppStore({ adapter: getDeviceAdapter(), storage: AsyncStorage });

export function useApp<T>(selector: (s: AppState) => T): T {
  return useStore(appStore, selector);
}

/** For selectors that build objects/arrays — re-renders only when a member changes. */
export function useAppShallow<T>(selector: (s: AppState) => T): T {
  return useStore(appStore, useShallow(selector));
}

export const actions = () => appStore.getState();

export * from './selectors';
export type * from './types';

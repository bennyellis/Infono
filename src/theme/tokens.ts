import { Platform } from 'react-native';

export const colors = {
  bg: '#000000',
  surface: '#0C0C0E',
  surfaceRaised: '#141417',
  surfaceHigh: '#1C1C20',
  border: 'rgba(255,255,255,0.08)',
  borderStrong: 'rgba(255,255,255,0.14)',
  divider: 'rgba(255,255,255,0.07)',
  text: '#FFFFFF',
  textSecondary: '#B4B4BB',
  textMuted: '#8A8A92',
  textFaint: '#5A5A62',
  accent: '#FF2038',
  accentPressed: '#D9142B',
  accentSoft: 'rgba(255,32,56,0.14)',
  accentGlow: 'rgba(255,32,56,0.55)',
  accentDeep: '#3A0610',
  track: '#2B2B30',
  handle: '#FFFFFF',
  success: '#22D65A',
  successSoft: 'rgba(34,214,90,0.15)',
  warning: '#FFB020',
  warningSoft: 'rgba(255,176,32,0.14)',
  danger: '#FF3B4E',
  scrim: 'rgba(0,0,0,0.72)',
} as const;

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const radius = { sm: 10, md: 14, lg: 20, xl: 26, pill: 999 } as const;

const fontFamily = Platform.select({ ios: 'System', android: 'sans-serif', default: 'System' });
const fontFamilyMedium = Platform.select({ ios: 'System', android: 'sans-serif-medium', default: 'System' });

export const type = {
  display: { fontFamily, fontSize: 34, fontWeight: '700' as const, letterSpacing: 0.2, color: colors.text },
  title: { fontFamily, fontSize: 22, fontWeight: '700' as const, color: colors.text },
  headline: { fontFamily: fontFamilyMedium, fontSize: 17, fontWeight: '600' as const, color: colors.text },
  body: { fontFamily, fontSize: 15, fontWeight: '400' as const, color: colors.text },
  bodyMuted: { fontFamily, fontSize: 15, fontWeight: '400' as const, color: colors.textMuted },
  label: { fontFamily: fontFamilyMedium, fontSize: 13, fontWeight: '500' as const, color: colors.textMuted },
  caption: { fontFamily, fontSize: 12, fontWeight: '400' as const, color: colors.textMuted },
  value: { fontFamily, fontSize: 40, fontWeight: '500' as const, color: colors.text, letterSpacing: -0.5 },
} as const;

/** Minimum touch target (Apple HIG 44pt / Material 48dp). */
export const HIT = 44;

export const TAB_BAR_HEIGHT = 64;

export const timing = { fast: 160, base: 240, slow: 380 } as const;

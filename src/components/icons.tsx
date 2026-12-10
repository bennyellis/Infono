import {
  AudioLines,
  AudioWaveform,
  Bike,
  Blend,
  BookOpen,
  Brain,
  Car,
  CloudRain,
  Coffee,
  Dumbbell,
  Ear,
  Fan,
  Gamepad2,
  Headphones,
  Heart,
  Laptop,
  Leaf,
  MessagesSquare,
  Monitor,
  Moon,
  Music,
  Music2,
  Plane,
  Radio,
  ShieldCheck,
  SlidersVertical,
  Smartphone,
  Sparkles,
  Star,
  Tablet,
  Trees,
  Tv,
  Waves,
  Wind,
  Zap,
} from 'lucide-react-native';
import type { ComponentType } from 'react';
import { View } from 'react-native';
import type { PresetIconKey } from '../audio/presets';
import { colors } from '../theme/tokens';
import type { BackgroundNoiseType, EffectId } from '../types/audio';
import type { SourceDeviceKind } from '../types/device';

export interface IconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

type LucideLike = ComponentType<IconProps & { fill?: string }>;

const PRESET_ICONS: Record<PresetIconKey, LucideLike> = {
  sliders: SlidersVertical,
  brain: Brain,
  ear: Ear,
  dumbbell: Dumbbell,
  plane: Plane,
  messages: MessagesSquare,
  music: Music,
  gamepad: Gamepad2,
  moon: Moon,
  headphones: Headphones,
  coffee: Coffee,
  book: BookOpen,
  bike: Bike,
  car: Car,
  star: Star,
  heart: Heart,
  zap: Zap,
  leaf: Leaf,
};

export function PresetIcon({ icon, size = 28, color = colors.text, strokeWidth = 1.6 }: IconProps & { icon: PresetIconKey }) {
  const C = PRESET_ICONS[icon] ?? SlidersVertical;
  return <C size={size} color={color} strokeWidth={strokeWidth} />;
}

const EFFECT_ICONS: Record<EffectId, LucideLike> = {
  eq: AudioLines,
  pitch: Music2,
  pan: Blend,
  reverb: Radio,
  compression: AudioWaveform,
  gate: ShieldCheck,
  background: Waves,
};

export function EffectIcon({ id, size = 24, color = colors.text }: IconProps & { id: EffectId }) {
  const C = EFFECT_ICONS[id];
  return <C size={size} color={color} strokeWidth={1.6} />;
}

const NOISE_ICONS: Record<BackgroundNoiseType, LucideLike> = {
  white: Sparkles,
  pink: Sparkles,
  brown: Sparkles,
  rain: CloudRain,
  ocean: Waves,
  wind: Wind,
  forest: Trees,
  fan: Fan,
};

const NOISE_TINT: Partial<Record<BackgroundNoiseType, string>> = { white: '#FFFFFF', pink: '#FF9FB0', brown: '#C49A6C' };

export function NoiseIcon({ type: t, size = 24, color }: IconProps & { type: BackgroundNoiseType }) {
  const C = NOISE_ICONS[t];
  return <C size={size} color={color ?? NOISE_TINT[t] ?? colors.text} strokeWidth={1.6} />;
}

const SOURCE_ICONS: Record<SourceDeviceKind, LucideLike> = {
  phone: Smartphone,
  laptop: Laptop,
  tablet: Tablet,
  desktop: Monitor,
  tv: Tv,
  other: Headphones,
};

export function SourceIcon({ kind, size = 28, color = colors.text }: IconProps & { kind: SourceDeviceKind }) {
  const C = SOURCE_ICONS[kind] ?? Smartphone;
  return <C size={size} color={color} strokeWidth={1.5} />;
}

/** Ear with sound waves, as in the concept's Environment card. */
export function EnvironmentIcon({ size = 26, color = colors.text }: IconProps) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Ear size={size} color={color} strokeWidth={1.6} />
      <AudioLines size={size * 0.55} color={color} strokeWidth={1.8} style={{ marginLeft: -2 }} />
    </View>
  );
}

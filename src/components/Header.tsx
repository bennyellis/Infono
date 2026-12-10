import { router } from 'expo-router';
import { ChevronLeft, Headset } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { colors, HIT, space, type } from '../theme/tokens';
import { IconButton } from './primitives';

const logo = require('../../assets/images/logo.png');

export function Logo({ height = 34 }: { height?: number }) {
  return (
    <Image
      source={logo}
      style={{ height, width: height * (262 / 76) }}
      resizeMode="contain"
      accessibilityRole="image"
      accessibilityLabel="Infono"
    />
  );
}

export function SupportButton() {
  return (
    <IconButton
      label="Support"
      variant="outlined"
      size={HIT + 4}
      onPress={() => router.push('/support')}
      icon={<Headset size={24} color={colors.text} strokeWidth={1.8} />}
    />
  );
}

/** Header for the four primary tab pages: centred logo, support headset top-right. */
export function BrandHeader() {
  return (
    <View style={styles.brand}>
      <View style={styles.side} />
      <Logo />
      <View style={[styles.side, { alignItems: 'flex-end' }]}>
        <SupportButton />
      </View>
    </View>
  );
}

/** Header for pushed screens: back button, title, optional right element. */
export function SubHeader({ title, right, onBack }: { title: string; right?: ReactNode; onBack?: () => void }) {
  return (
    <View style={styles.sub}>
      <IconButton
        label="Back"
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
        icon={<ChevronLeft size={26} color={colors.text} strokeWidth={2} />}
      />
      <Text style={[type.headline, styles.subTitle]} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.subRight}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  brand: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.xl,
  },
  side: { width: 64 },
  sub: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.divider,
  },
  subTitle: { flex: 1, textAlign: 'center', fontSize: 18 },
  subRight: { minWidth: HIT, alignItems: 'flex-end', justifyContent: 'center', paddingRight: space.xs },
});

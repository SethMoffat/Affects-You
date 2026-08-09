/**
 * Affects You design tokens.
 *
 * Direction: premium consumer finance/productivity. Lots of whitespace,
 * restrained color, trustworthy typography, simple cards, clear hierarchy.
 * Color is reserved for meaning: the accent for actions/identity, amber for
 * "needs your attention", red only for critical money-affecting changes.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#191C1F',
    textSecondary: '#5D646D',
    textTertiary: '#8A9099',
    background: '#FBFBF9',
    backgroundElement: '#F1F1EC',
    backgroundSelected: '#E7E7E0',
    card: '#FFFFFF',
    border: '#E6E6E0',
    accent: '#14635B',
    accentSoft: '#E3EFED',
    onAccent: '#FFFFFF',
    positive: '#1B7A3D',
    positiveSoft: '#E6F2E9',
    warning: '#9A5B00',
    warningSoft: '#FBF0DC',
    danger: '#B3261E',
    dangerSoft: '#F9E5E3',
  },
  dark: {
    text: '#ECEDEE',
    textSecondary: '#A6ADB5',
    textTertiary: '#767D86',
    background: '#121417',
    backgroundElement: '#1C1F23',
    backgroundSelected: '#26292E',
    card: '#1A1D21',
    border: '#2A2E33',
    accent: '#5BB8AC',
    accentSoft: '#173430',
    onAccent: '#0C1210',
    positive: '#6FBF8A',
    positiveSoft: '#16281B',
    warning: '#E0A64E',
    warningSoft: '#2E2415',
    danger: '#E5766E',
    dangerSoft: '#331B19',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 999,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;

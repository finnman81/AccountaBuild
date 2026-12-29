import { Platform } from 'react-native';

/**
 * Shadow tokens ("Midnight Blue"). Keep shadows purposeful.
 */

// Subtle card shadow (kept name `shadow` for back-compat).
export const shadow = {
  shadowColor: '#000',
  shadowOpacity: 0.15,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 2 },
  ...(Platform.OS === 'android' && { elevation: 2 }),
} as const;

// Primary CTA: a plain drop shadow (the blue glow went with the blue accent).
export const primaryButtonShadow = {
  shadowColor: '#000',
  shadowOpacity: 0.3,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 8 },
  ...(Platform.OS === 'android' && { elevation: 8 }),
} as const;

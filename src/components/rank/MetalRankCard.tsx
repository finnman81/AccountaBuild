import React, { useEffect, useId, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  SensorType,
  useAnimatedSensor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import AppText from '../ui/AppText';
import type { Tier } from '../../mmr/types';
import { radius, tierMetal } from '../../theme';
import { display, inter } from '../../theme/fonts';

const ROMAN = ['', 'I', 'II', 'III', 'IV'];

export type MetalRankCardProps = {
  tier: Tier;
  division?: number | null;
  width: number;
  /** Small line at the top right: the group, or the season. */
  label?: string | null;
  /** Bottom row, left and right. */
  left?: string | null;
  right?: string | null;
};

/** The face: brushed tier metal with the rank struck into it. No motion, so a share image can use it. */
export function MetalFace({ tier, division, width, label, left, right, children }: MetalRankCardProps & { children?: React.ReactNode }) {
  const id = `metal${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const tc = tierMetal[tier];
  const height = Math.round(width * 1.25);
  const pad = Math.round(width * 0.075);
  const ink = { color: tc.numeral };
  const small = { ...ink, fontFamily: inter.semibold, fontSize: 13 };
  return (
    <View style={{ width, height, borderRadius: radius.card, overflow: 'hidden' }}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={tc.start} />
            <Stop offset="0.55" stopColor={tc.end} />
            <Stop offset="1" stopColor={tc.start} />
          </LinearGradient>
        </Defs>
        <Rect width={width} height={height} fill={`url(#${id})`} />
      </Svg>
      {children}
      <View style={[styles.face, { padding: pad }]}>
        <View style={styles.row}>
          <AppText style={small}>AccountaBuild</AppText>
          {label ? <AppText style={[small, styles.label]} numberOfLines={1}>{label}</AppText> : null}
        </View>
        <View>
          {division ? (
            <AppText style={[styles.division, ink, { fontSize: width * 0.56, lineHeight: width * 0.54 }]}>{ROMAN[division]}</AppText>
          ) : null}
          <AppText style={[styles.tier, ink, { fontSize: width * 0.26, lineHeight: width * 0.27 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
            {tier}
          </AppText>
          {left || right ? (
            <View style={[styles.row, styles.foot, { borderTopColor: tc.numeral }]}>
              <AppText style={[styles.stat, ink]}>{left ?? ''}</AppText>
              <AppText style={[styles.stat, ink]}>{right ?? ''}</AppText>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** A band of light across the metal. `at` runs -1 (off the left) to 1 (off the right). */
export function Sheen({ at, width, tier }: { at: SharedValue<number>; width: number; tier: Tier }) {
  const id = `sheen${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const height = Math.round(width * 1.25);
  const band = width * 0.9;
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(at.value, [-1, 1], [-band * 1.3, width + band * 0.3]) }, { rotate: '14deg' }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: -height * 0.25, width: band, height: height * 1.5 }, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="white" stopOpacity={0} />
            <Stop offset="0.5" stopColor="white" stopOpacity={tier === 'Challenger' ? 0.2 : 0.6 /* full strength turns black metal gray */} />
            <Stop offset="1" stopColor="white" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

/**
 * The rank card in the hand. The light crosses it once when it arrives, then
 * follows the tilt of the phone. With `still` (reduced motion) it doesn't move.
 */
export default function MetalRankCard({ still = false, ...face }: MetalRankCardProps & { still?: boolean }) {
  return still ? <MetalFace {...face} /> : <TiltingCard {...face} />;
}

function TiltingCard(face: MetalRankCardProps) {
  const sensor = useAnimatedSensor(SensorType.ROTATION, { interval: 16 });
  const intro = useSharedValue(-1);
  const settled = useSharedValue(0);
  // Tilt is measured from however the phone was held when the card appeared.
  const base = useSharedValue<{ pitch: number; roll: number } | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Let the first readings arrive before taking the resting angle.
    const t = setTimeout(() => setReady(true), 400);
    intro.value = withDelay(450, withTiming(0, { duration: 1100, easing: Easing.out(Easing.cubic) }));
    settled.value = withDelay(1200, withTiming(1, { duration: 400 }));
    return () => clearTimeout(t);
  }, [intro, settled]);

  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const light = useSharedValue(-1);

  const tilt = useAnimatedStyle(() => {
    const { pitch, roll } = sensor.sensor.value;
    if (ready && !base.value && (pitch !== 0 || roll !== 0)) base.value = { pitch, roll };
    const clamp = (v: number) => {
      'worklet';
      // Angles wrap at half a turn; the short way round is the real tilt.
      const d = Math.atan2(Math.sin(v), Math.cos(v));
      return Math.max(-0.5, Math.min(0.5, d));
    };
    const dx = base.value ? clamp(pitch - base.value.pitch) : 0;
    const dy = base.value ? clamp(roll - base.value.roll) : 0;
    x.value = withSpring(-dx * 24, { damping: 18, stiffness: 140 });
    y.value = withSpring(dy * 24, { damping: 18, stiffness: 140 });
    light.value = intro.value + settled.value * (dy * 1.4 + dx * 0.6);
    return { transform: [{ perspective: 900 }, { rotateX: `${x.value}deg` }, { rotateY: `${y.value}deg` }] };
  });

  return (
    <Animated.View style={tilt}>
      <MetalFace {...face}>
        <Sheen at={light} width={face.width} tier={face.tier} />
      </MetalFace>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  face: { flex: 1, justifyContent: 'space-between' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  label: { flexShrink: 1, marginLeft: 16, textAlign: 'right' },
  division: { fontFamily: display.extrabold, letterSpacing: -2, includeFontPadding: false, opacity: 0.92 },
  tier: { fontFamily: display.extrabold, textTransform: 'uppercase', includeFontPadding: false },
  foot: { borderTopWidth: StyleSheet.hairlineWidth * 2, marginTop: 10, paddingTop: 10 },
  stat: { fontFamily: display.bold, fontSize: 19, textTransform: 'uppercase' },
});

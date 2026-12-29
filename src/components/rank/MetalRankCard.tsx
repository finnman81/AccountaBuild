import React, { useEffect, useId, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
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
import Svg, { Defs, Ellipse, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

import AppText from '../ui/AppText';
import { CARD_PLATES } from '../ui/RankEmblem';
import type { Tier } from '../../mmr/types';
import { radius, tierMetal } from '../../theme';
import { display, inter } from '../../theme/fonts';

const ROMAN = ['', 'I', 'II', 'III', 'IV'];

/** The bottom row: rule, padding and one line of text. */
const FOOT = 46;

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

/**
 * The face: tier metal with the rank's plate on it. `light` runs the sheen from -1
 * to 1; without it nothing moves, so a share image can use it.
 */
export function MetalFace({ tier, division, width, label, left, right, light, onPlateLoad }: MetalRankCardProps & { light?: SharedValue<number>; onPlateLoad?: () => void }) {
  const id = `metal${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const tc = tierMetal[tier];
  const height = Math.round(width * 1.25);
  const pad = Math.round(width * 0.075);
  const plateTop = Math.max(Math.round(width * 0.165), pad + 20); // clears the top line
  // The bottom row is a fixed height, so on a small card the plate gives way to it.
  const below = pad + width * 0.22 + (left || right ? FOOT : 0) + width * 0.035;
  const plate = Math.round(Math.min(width * 0.61, height - plateTop - below));
  const hole = plate * 0.112;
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
          <RadialGradient id={`${id}s`} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0.86" stopColor="black" stopOpacity={0.5} />
            <Stop offset="1" stopColor="black" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={height} fill={`url(#${id})`} />
        <Ellipse cx={width / 2} cy={plateTop + plate * 0.535} rx={plate * 0.525} ry={plate * 0.525} fill={`url(#${id}s)`} />
      </Svg>
      {light ? <Sheen at={light} width={width} height={height} strength={tier === 'Challenger' ? 0.2 : 0.6 /* full strength turns black metal gray */} /> : null}
      {/* The plate sits above the card's light and takes a thinner glint of its own, or the light fogs it. */}
      {/* Outside the round clip, which would cut the corners off. */}
      <Image source={CARD_PLATES[tier]} onLoadEnd={onPlateLoad} fadeDuration={0} style={{ position: 'absolute', left: (width - plate) / 2, top: plateTop, width: plate, height: plate }} />
      <View style={[styles.plate, { left: (width - plate) / 2, top: plateTop, width: plate, height: plate, borderRadius: plate / 2 }]}>
        {light ? <Sheen at={light} width={plate} height={plate} strength={0.26} /> : null}
        {/* The hole is in the plate's shade. */}
        <View style={[styles.hole, { width: hole, height: hole, borderRadius: hole / 2, left: (plate - hole) / 2, top: (plate - hole) / 2 }]} />
      </View>
      <View style={[styles.face, { padding: pad }]}>
        <View style={styles.row}>
          <AppText style={small}>AccountaBuild</AppText>
          {label ? <AppText style={[small, styles.label]} numberOfLines={1}>{label}</AppText> : null}
        </View>
        <View>
          <AppText style={[styles.tier, ink, { fontSize: width * 0.21, lineHeight: width * 0.22 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
            {division ? `${tier} ${ROMAN[division]}` : tier}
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
function Sheen({ at, width, height, strength }: { at: SharedValue<number>; width: number; height: number; strength: number }) {
  const id = `sheen${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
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
            <Stop offset="0.5" stopColor="white" stopOpacity={strength} />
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
      <MetalFace {...face} light={light} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  face: { flex: 1, justifyContent: 'space-between' },
  plate: { position: 'absolute', overflow: 'hidden' },
  hole: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.78)' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  label: { flexShrink: 1, marginLeft: 16, textAlign: 'right' },
  tier: { fontFamily: display.extrabold, textTransform: 'uppercase', includeFontPadding: false },
  foot: { borderTopWidth: StyleSheet.hairlineWidth * 2, marginTop: 10, paddingTop: 10 },
  stat: { fontFamily: display.bold, fontSize: 19, textTransform: 'uppercase' },
});

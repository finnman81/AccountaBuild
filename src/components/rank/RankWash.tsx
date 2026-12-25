import React, { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import type { Tier } from '../../mmr/types';
import { colors, tierColors } from '../../theme';

/** Peak strength. Text over the wash must be white: see `onWash` in colors.ts. */
const PEAK = 0.81;

/**
 * The member's rank color, falling from the top left of the page. It sits
 * behind the scroll view and never scrolls, so cards slide over it.
 */
export default function RankWash({ tier, height = '56%' }: { tier: Tier | null | undefined; height?: number | `${number}%` }) {
  // Two washes can be mounted at once (tabs stay alive); each needs its own gradient id.
  const id = `wash${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  if (!tier) return null;
  const c = tierColors[tier].end;
  return (
    <View pointerEvents="none" style={[styles.wrap, { height }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={id} cx="18%" cy="0%" rx="120%" ry="90%" fx="18%" fy="0%">
            <Stop offset="0" stopColor={c} stopOpacity={PEAK} />
            <Stop offset="0.36" stopColor={c} stopOpacity={PEAK * 0.5} />
            <Stop offset="0.6" stopColor={c} stopOpacity={PEAK * 0.18} />
            <Stop offset="0.8" stopColor={c} stopOpacity={PEAK * 0.05} />
            <Stop offset="1" stopColor={c} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.background },
});

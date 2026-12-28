import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Icon } from 'react-native-paper';

import RankWash from '../rank/RankWash';
import AppText from '../ui/AppText';
import type { Tier } from '../../mmr/types';
import { colors } from '../../theme';

/** The rank's color behind the top of a scene, faded in and out. */
export function Wash({ tier, on }: { tier: Tier; on: boolean }) {
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => { v.value = withTiming(on ? 1 : 0, { duration: 900 }); }, [on, v]);
  const anim = useAnimatedStyle(() => ({ opacity: v.value }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, anim]}><RankWash tier={tier} height="62%" /></Animated.View>;
}

function Segment({ p }: { p: number }) {
  const v = useSharedValue(0);
  useEffect(() => { v.value = withTiming(p, { duration: 450 }); }, [p, v]);
  const anim = useAnimatedStyle(() => ({ width: `${v.value * 100}%` }));
  return <View style={styles.seg}><Animated.View style={[styles.segFill, anim]} /></View>;
}

/** How full each section's bar is when `scene` is showing. */
export function sectionProgress<S extends string>(scenes: S[], scene: S, section: Record<S, number>): number[] {
  const at = scenes.indexOf(scene);
  return [...new Set(scenes.map((s) => section[s]))].map((k) => {
    const mine = scenes.map((s, i) => [s, i] as const).filter(([s]) => section[s] === k);
    return mine.filter(([, i]) => i <= at).length / mine.length;
  });
}

/** Back, a bar per section, and an optional way past this question. */
export default function FlowTop({ progress, onBack, skip }: {
  progress: number[];
  onBack: (() => void) | null;
  skip: { label: string; onPress: () => void; disabled?: boolean } | null;
}) {
  return (
    <View style={styles.top}>
      <Pressable onPress={onBack ?? undefined} disabled={!onBack} style={[styles.back, !onBack && { opacity: 0 }]} accessibilityRole="button" accessibilityLabel="Back" aria-hidden={!onBack}>
        <Icon source="chevron-left" size={30} color={colors.textPrimary} />
      </Pressable>
      <View style={styles.segs} aria-hidden>{progress.map((p, i) => <Segment key={i} p={p} />)}</View>
      <Pressable onPress={skip?.onPress} disabled={!skip || skip.disabled} style={[styles.skip, !skip && { opacity: 0 }]} accessibilityRole="button" aria-hidden={!skip}>
        <AppText variant="rowTitle" color="primary">{skip?.label ?? 'Skip'}</AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', height: 44, gap: 14, paddingHorizontal: 24, alignSelf: 'stretch' },
  back: { width: 44, height: 44, marginLeft: -12, alignItems: 'center', justifyContent: 'center' },
  segs: { flex: 1, flexDirection: 'row', gap: 5 },
  seg: { flex: 1, height: 3, borderRadius: 2, backgroundColor: colors.track, overflow: 'hidden' },
  segFill: { height: '100%', backgroundColor: colors.primary },
  skip: { height: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' },
});

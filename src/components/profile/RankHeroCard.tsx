import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AnimatedNumber from '../ui/AnimatedNumber';
import AppText from '../ui/AppText';
import PressableScale from '../ui/PressableScale';
import ProgressBar from '../ui/ProgressBar';
import RankEmblem from '../ui/RankEmblem';
import { BANDS, bandForMMR } from '../../mmr/ranks';
import type { MmrState } from '../../services/mmrState';
import { colors, spacing, typography } from '../../theme';

const ROMAN = ['', 'I', 'II', 'III', 'IV'];

/** Rank, the way Today shows it: the page's headline, straight on the page. Tap for details. */
export default function RankHeroCard({ mmrState, onPress }: { mmrState: MmrState | null; onPress: () => void }) {
  const view = useMemo(() => {
    if (!mmrState) return null;
    const band = bandForMMR(mmrState.mmr);
    const i = BANDS.indexOf(band);
    const next = i >= 0 && i < BANDS.length - 1 ? BANDS[i + 1]! : null;
    const size = Number.isFinite(band.max) ? band.max - band.min + 1 : 0;
    const inBand = Math.max(0, mmrState.mmr - band.min);
    return {
      label: `${mmrState.rankTier}${mmrState.rankDivision ? ` ${ROMAN[mmrState.rankDivision]}` : ''}`,
      progress: size > 0 ? inBand / size : 1,
      next: next && size > 0 ? `${Math.max(0, Math.ceil(size - inBand))} to ${next.tier}${next.division ? ` ${ROMAN[next.division]}` : ''}` : null,
    };
  }, [mmrState]);

  if (!mmrState || !view) return <View style={styles.wrap} />;
  const freezes = mmrState.streakFreezes ?? 0;
  const shield = mmrState.tierShieldWeeksRemaining ?? 0;
  const kept = [
    freezes > 0 ? `${freezes} streak freeze${freezes === 1 ? '' : 's'}` : null,
    shield > 0 ? 'Rank shield on' : null,
  ].filter(Boolean);

  return (
    <PressableScale onPress={onPress} style={styles.wrap} accessibilityRole="button" accessibilityLabel={`${view.label}, rank details`}>
      <View style={styles.title}>
        <RankEmblem tier={mmrState.rankTier} inline size={30} />
        <AppText variant="displayTitle" color="primary" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ flexShrink: 1 }}>
          {view.label}
        </AppText>
      </View>
      <ProgressBar progress={view.progress} height={6} backgroundColor={colors.track} />
      <View style={styles.line}>
        <View style={{ flexDirection: 'row', gap: 5 }}>
          <AnimatedNumber value={Math.round(mmrState.mmr)} style={[typography.stat, { color: colors.onWash }]} />
          <AppText variant="stat" style={{ color: colors.onWash }}>FP</AppText>
        </View>
        {view.next ? <AppText variant="stat" style={{ color: colors.onWash }}>{view.next}</AppText> : null}
      </View>
      {kept.length ? <AppText variant="cardLabel" style={{ color: colors.onWash }}>{kept.join('. ')}</AppText> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  wrap: { minHeight: 96, gap: spacing.sm },
  title: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  line: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
});

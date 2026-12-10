import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Icon } from 'react-native-paper';

import AppText from '../components/ui/AppText';
import Card from '../components/ui/Card';
import { AuthContext } from '../store/AuthContext';
import { subscribeMySeasonResults, type SeasonResult } from '../services/mmrSeasonResults';
import { subscribeMyBadges, type EarnedBadge } from '../services/mmrBadges';
import RankBadge from '../components/mmr/RankBadge';
import { getHydrated, setHydrated } from '../services/hydrationCache';
import { useEased } from '../hooks/useCached';
import { colors, spacing } from '../theme';
import ShareCardHost, { type ShareCardHandle, type ShareMoment } from '../components/share/ShareCard';
import { inviteUrl } from '../constants/links';
import { inviteCodeOf } from '../services/groups';
import { useActiveGroup } from '../store/ActiveGroupContext';

// EarnedBadge's rank member covers both seasonRank and seasonPeak in one shape,
// so Extract must include both literals or it collapses to never.
type SeasonRankBadge = Extract<EarnedBadge, { type: 'seasonRank' | 'seasonPeak' }>;

function rankLabel(tier: string, division?: number | null, mp?: number | null) {
  const div = division ?? null;
  const roman = div === 1 ? 'I' : div === 2 ? 'II' : div === 3 ? 'III' : div === 4 ? 'IV' : '';
  const mpTxt = typeof mp === 'number' ? `${Math.round(mp)} MP` : null;
  return [div ? `${tier} ${roman}` : tier, mpTxt].filter(Boolean).join(' • ');
}

export default function SeasonHistoryScreen() {
  const { user } = useContext(AuthContext);
  const [results, setResults] = useState<SeasonResult[]>(() => (user?.uid ? getHydrated<SeasonResult[]>(`seasons:${user.uid}`) ?? [] : []));
  const [badges, setBadges] = useState<EarnedBadge[]>(() => (user?.uid ? getHydrated<EarnedBadge[]>(`badges:${user.uid}`) ?? [] : []));
  useEased(`${results.length}|${badges.length}`);
  const { activeGroupId, groups } = useActiveGroup();
  const shareRef = useRef<ShareCardHandle>(null);

  // Season recap card: final rank and FP, with this member's invite code.
  const shareSeason = (seasonId: string, rank: string, fp: number | null, emblem: ShareMoment['rank']) => {
    const g = groups.find((x) => x.groupId === activeGroupId);
    const code = inviteCodeOf(g);
    void shareRef.current?.share(
      {
        eyebrow: `SEASON ${seasonId}`,
        big: rank,
        title: 'Season finished.',
        sub: fp != null ? `${Math.round(fp)} FP, earned a week at a time.` : 'Earned a week at a time.',
        accent: colors.rankGold,
        rank: emblem,
        groupName: g?.name ?? null,
        inviteCode: code,
      },
      `Finished season ${seasonId} at ${rank} on AccountaBuild.${g?.name && code ? ` Join ${g.name}: ${inviteUrl(code)}` : ''}`,
    );
  };

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    return subscribeMySeasonResults(uid, (r) => {
      setResults(r);
      setHydrated(`seasons:${uid}`, r);
    });
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    return subscribeMyBadges(uid, (b) => {
      setBadges(b);
      setHydrated(`badges:${uid}`, b);
    });
  }, [user]);

  const badgeBySeason = useMemo(() => {
    const map: Record<string, SeasonRankBadge> = {};
    for (const b of badges) {
      if (b.type !== 'seasonRank') continue;
      map[b.seasonId] = b;
    }
    return map;
  }, [badges]);

  if (!user) {
    return (
      <View style={styles.container}>
        <View style={styles.signedOut}>
          <AppText variant="body" color="secondary">You must be signed in.</AppText>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card>
          <AppText variant="cardLabel" color="primary">Season history</AppText>
          <AppText variant="rowSubtitle" color="muted" style={styles.subLine}>One per quarter</AppText>
          <AppText variant="rowSubtitle" color="secondary" style={styles.blurb}>
            Each season ends with a badge and a soft reset.
          </AppText>
        </Card>

        {results.length === 0 ? (
          <Card style={styles.spacedCard}>
            <AppText variant="body" color="secondary">No past seasons yet.</AppText>
            <AppText variant="rowSubtitle" color="muted" style={styles.emptySub}>
              When the quarter changes, we’ll snapshot your final rank into this page.
            </AppText>
          </Card>
        ) : (
          <>
            <AppText variant="eyebrow" color="muted" style={styles.sectionLabel}>Past seasons</AppText>
            <View style={styles.list}>
              {results.map((r) => {
                const badge = badgeBySeason[r.seasonId] ?? null;
                const tier = badge?.tier ?? r.final?.tier ?? null;
                const division = badge?.division ?? r.final?.division ?? null;
                const mp = r.final?.mp ?? null;
                const mmr = r.final?.mmr ?? null;
                return (
                  <Card key={r.id}>
                    <View style={styles.row}>
                      {tier ? (
                        <View style={styles.badgeWrap}>
                          <RankBadge tier={tier} size={40} />
                        </View>
                      ) : null}
                      <View style={styles.rowText}>
                        <AppText variant="rowTitle" color="primary">{r.seasonId}</AppText>
                        <AppText variant="rowSubtitle" color="secondary" style={styles.rowMeta}>
                          {tier ? `Final: ${rankLabel(tier, division ?? undefined, mp ?? undefined)}` : 'Final: unranked'}
                        </AppText>
                        {mmr != null ? (
                          <AppText variant="rowSubtitle" color="muted">{`FP: ${Math.round(mmr)}`}</AppText>
                        ) : null}
                      </View>
                      {tier ? (
                        <TouchableOpacity
                          onPress={() => shareSeason(r.seasonId, rankLabel(tier, division ?? undefined), mmr, { tier, division: division ?? null })}
                          hitSlop={10}
                          accessibilityRole="button"
                          accessibilityLabel={`Share season ${r.seasonId}`}
                        >
                          <Icon source="share-variant" size={20} color={colors.primary} />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </Card>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
      <ShareCardHost ref={shareRef} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.base, paddingBottom: spacing.xxl },
  signedOut: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  subLine: { marginTop: 2 },
  blurb: { marginTop: spacing.md, lineHeight: 18 },
  spacedCard: { marginTop: spacing.md },
  emptySub: { marginTop: spacing.xs, lineHeight: 18 },
  sectionLabel: { marginTop: spacing.xl, marginBottom: spacing.sm, marginLeft: spacing.xs },
  list: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  badgeWrap: { justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },
  rowMeta: { marginTop: 2 },
});

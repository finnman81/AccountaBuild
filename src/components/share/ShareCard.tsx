import React, { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import AppText from '../ui/AppText';
import AppMark from '../ui/AppMark';
import RankEmblem from '../ui/RankEmblem';
import type { Division, Tier } from '../../mmr/types';
import { colors } from '../../theme';
import { display, inter } from '../../theme/fonts';

/**
 * Shareable story card: a branded 9:16 image of a moment (streak, rank-up),
 * rendered off-screen, snapshotted with Skia and handed to the share sheet,
 * so a member's Instagram story carries the app and their group's invite.
 *
 * Skia ships natively in every current build (iOS 34+ / Android vc14+). iOS
 * shares the PNG as a data URI; Android's share sheet only takes text, so it
 * (and any snapshot failure) falls back to the message alone.
 */
export type ShareMoment = {
  eyebrow: string; // "DAY STREAK", "PROMOTED"
  big: string; // "89", "Gold II"
  title?: string; // "50 days."
  sub?: string;
  accent?: string;
  groupName?: string | null;
  /** Up to three small numbers under the headline: the weekly recap uses them. */
  stats?: Array<{ value: string; label: string }>;
  /** The sharer's invite code, printed on the card: a story has no tappable link. */
  inviteCode?: string | null;
  /** A rank moment (promotion, season end) leads with the rank emblem. */
  rank?: { tier: Tier; division?: Division | null } | null;
};

export type ShareCardHandle = { share: (moment: ShareMoment, message: string) => Promise<void> };

const W = 360;
const H = 640; // snapshots at device scale: 1080x1920 on a 3x phone

const ShareCardHost = forwardRef<ShareCardHandle>(function ShareCardHost(_props, ref) {
  const viewRef = useRef<View>(null);
  const [moment, setMoment] = useState<ShareMoment | null>(null);

  const share = useCallback(async (m: ShareMoment, message: string) => {
    setMoment(m);
    // Two frames: one to commit the new content, one for layout.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let shared = false;
    if (Platform.OS === 'ios') {
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { makeImageFromView } = require('@shopify/react-native-skia');
        const img = await makeImageFromView(viewRef);
        const b64 = img?.encodeToBase64?.();
        if (b64) {
          await Share.share({ url: `data:image/png;base64,${b64}`, message });
          shared = true;
        }
      } catch {
        /* fall back to text */
      }
    }
    if (!shared) await Share.share({ message }).catch(() => {});
  }, []);

  useImperativeHandle(ref, () => ({ share }), [share]);

  return (
    // Off-screen but mounted: the snapshot needs a real, laid-out view.
    <View pointerEvents="none" style={styles.offscreen}>
      <View ref={viewRef} collapsable={false}>
        <ShareCardView moment={moment} />
      </View>
    </View>
  );
});

export default ShareCardHost;

/**
 * The card itself. A poster, not a screen: one hero number set in the display
 * face, everything on one left edge, hairlines in place of boxes, and the
 * accent color kept to three small places (rule, eyebrow, invite code).
 */
export function ShareCardView({ moment }: { moment: ShareMoment | null }) {
  const accent = moment?.accent ?? colors.ringStreakLeader;
  const stats = moment?.stats?.slice(0, 3) ?? [];
  return (
    <View style={styles.card}>
      <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="sharebg" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#171A22" />
            <Stop offset="0.55" stopColor={colors.background} />
          </LinearGradient>
        </Defs>
        <Rect width={W} height={H} fill="url(#sharebg)" />
      </Svg>
      {moment ? (
        <>
          <View style={styles.top}>
            <View style={styles.lockup}>
              <AppMark size={24} />
              <AppText style={styles.brand}>ACCOUNTABUILD</AppText>
            </View>
            {moment.groupName ? (
              <AppText style={styles.group} numberOfLines={1}>{shortName(moment.groupName)}</AppText>
            ) : null}
          </View>

          <View style={styles.hero}>
            {moment.rank ? (
              <View style={styles.emblem}>
                <RankEmblem tier={moment.rank.tier} division={moment.rank.division ?? null} size={104} showPips={false} />
              </View>
            ) : null}
            <View style={styles.eyebrowRow}>
              <View style={[styles.rule, { backgroundColor: accent }]} />
              <AppText style={[styles.eyebrow, { color: accent }]} numberOfLines={1}>{moment.eyebrow}</AppText>
            </View>
            <AppText style={[styles.big, moment.rank ? styles.bigRank : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>
              {moment.big}
            </AppText>
            {moment.title ? <AppText style={styles.title} numberOfLines={2}>{moment.title}</AppText> : null}
            {moment.sub ? <AppText style={styles.sub} numberOfLines={2}>{moment.sub}</AppText> : null}
          </View>

          <View>
            {stats.length ? (
              <View style={styles.stats}>
                {stats.map((s, i) => (
                  <View key={s.label} style={[styles.stat, i > 0 && styles.statDivided]}>
                    <AppText style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{s.value}</AppText>
                    <AppText style={styles.statLabel} numberOfLines={1}>{s.label}</AppText>
                  </View>
                ))}
              </View>
            ) : null}
            <View style={styles.footer}>
              {moment.inviteCode ? (
                <View>
                  <AppText style={styles.inviteLabel}>JOIN WITH CODE</AppText>
                  <AppText style={[styles.inviteCode, { color: accent }]}>{moment.inviteCode}</AppText>
                </View>
              ) : <View />}
              <AppText style={styles.tag}>Nobody left behind.</AppText>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

/** Cut in JS: Android drops the START of a right-aligned, ellipsized line. */
function shortName(name: string): string {
  const n = name.trim().toUpperCase();
  return n.length > 20 ? `${n.slice(0, 19).trimEnd()}…` : n;
}

const HAIR = 'rgba(255,255,255,0.10)';
const PAD = 30;

const styles = StyleSheet.create({
  offscreen: { position: 'absolute', left: -W * 3, top: 0, width: W, height: H },
  card: { width: W, height: H, backgroundColor: colors.background, overflow: 'hidden', paddingHorizontal: PAD, paddingTop: 34, paddingBottom: 30, justifyContent: 'space-between' },

  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lockup: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brand: { color: colors.textPrimary, fontSize: 15, fontFamily: display.bold, letterSpacing: 2.4 },
  group: { flex: 1, marginLeft: 18, color: colors.textMuted, fontSize: 11, fontFamily: inter.semibold, letterSpacing: 1.6, textAlign: 'right' },

  hero: {},
  emblem: { alignSelf: 'flex-start', marginBottom: 26, marginLeft: -4 },
  bigRank: { fontSize: 112, lineHeight: 108, letterSpacing: 0, marginLeft: -2, textTransform: 'uppercase' },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rule: { width: 22, height: 3, borderRadius: 2 },
  eyebrow: { fontSize: 13, fontFamily: inter.bold, letterSpacing: 3.2 },
  big: { color: colors.primary, fontSize: 184, lineHeight: 176, fontFamily: display.extrabold, letterSpacing: -2, marginTop: 6, marginLeft: -4, includeFontPadding: false },
  title: { color: colors.textPrimary, fontSize: 40, lineHeight: 40, fontFamily: display.extrabold, textTransform: 'uppercase', letterSpacing: 0.2, marginTop: 2 },
  sub: { color: colors.textSecondary, fontSize: 15, lineHeight: 21, fontFamily: inter.regular, marginTop: 10, maxWidth: 270 },

  stats: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: HAIR, paddingVertical: 16 },
  stat: { flex: 1 },
  statDivided: { borderLeftWidth: 1, borderLeftColor: HAIR, paddingLeft: 16 },
  statValue: { color: colors.textPrimary, fontSize: 32, lineHeight: 34, fontFamily: display.bold, includeFontPadding: false },
  statLabel: { color: colors.textMuted, fontSize: 10, fontFamily: inter.semibold, letterSpacing: 1.4, marginTop: 3, textTransform: 'uppercase' },

  footer: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: HAIR, paddingTop: 16 },
  inviteLabel: { color: colors.textMuted, fontSize: 10, fontFamily: inter.semibold, letterSpacing: 1.8 },
  inviteCode: { fontSize: 30, lineHeight: 32, fontFamily: display.bold, letterSpacing: 4, marginTop: 4, includeFontPadding: false },
  tag: { color: colors.textSecondary, fontSize: 12, fontFamily: inter.medium, letterSpacing: 0.3, marginBottom: 3 },
});

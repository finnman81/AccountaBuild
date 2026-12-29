import React, { forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';

import AppText from '../ui/AppText';
import AppMark from '../ui/AppMark';
import { MetalFace } from '../rank/MetalRankCard';
import RankWash from '../rank/RankWash';
import { subscribePublicUsers } from '../../services/publicUsers';
import { AuthContext } from '../../store/AuthContext';
import type { Division, Tier } from '../../mmr/types';
import { colors, tierColors } from '../../theme';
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
  eyebrow: string; // "Day streak", "Promoted"
  big: string; // "89"; a rank moment shows the metal card instead
  title?: string; // "50 days."
  sub?: string;
  /** Rank color behind the card. Left out, it is the member's own rank. */
  tier?: Tier | null;
  groupName?: string | null;
  /** Up to three small numbers under the headline: the weekly recap uses them. */
  stats?: Array<{ value: string; label: string }>;
  /** The sharer's invite code, printed on the card: a story has no tappable link. */
  inviteCode?: string | null;
  /** A rank moment (promotion, season end) leads with the metal rank card. */
  rank?: { tier: Tier; division?: Division | null } | null;
};

export type ShareCardHandle = { share: (moment: ShareMoment, message: string) => Promise<void> };

const W = 360;
const H = 640; // snapshots at device scale: 1080x1920 on a 3x phone

const ShareCardHost = forwardRef<ShareCardHandle>(function ShareCardHost(_props, ref) {
  const viewRef = useRef<View>(null);
  const [moment, setMoment] = useState<ShareMoment | null>(null);
  const plateLoaded = useRef<(() => void) | null>(null);
  const uid = useContext(AuthContext).user?.uid;
  const [myTier, setMyTier] = useState<Tier | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribePublicUsers([uid], (m) => {
      const t = String(m[uid]?.rankTierPublic ?? '');
      setMyTier(t in tierColors ? (t as Tier) : null);
    });
  }, [uid]);

  const share = useCallback(async (m: ShareMoment, message: string) => {
    // The rank plate is a picture and loads late; a snapshot before that has a hole in the card.
    // The timeout covers a second share of the same card, where it is already loaded.
    const plate = m.rank && Platform.OS === 'ios'
      ? new Promise<void>((r) => { plateLoaded.current = r; setTimeout(r, 800); })
      : null;
    setMoment(m);
    await plate;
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
        <ShareCardView moment={moment} myTier={myTier} onPlateLoad={() => plateLoaded.current?.()} />
      </View>
    </View>
  );
});

export default ShareCardHost;

/**
 * The card itself. A poster in the member's rank color: one hero, everything
 * on one left edge, hairlines in place of boxes. A rank moment shows the same
 * metal card the app hands them.
 */
export function ShareCardView({ moment, myTier = null, onPlateLoad }: { moment: ShareMoment | null; myTier?: Tier | null; onPlateLoad?: () => void }) {
  const stats = moment?.stats?.slice(0, 3) ?? [];
  const tier = moment?.rank?.tier ?? moment?.tier ?? myTier;
  return (
    <View style={styles.card}>
      <RankWash tier={tier} height={H} />
      {moment ? (
        <>
          <View style={styles.top}>
            <View style={styles.lockup}>
              <AppMark size={24} />
              <AppText style={styles.brand}>AccountaBuild</AppText>
            </View>
            {moment.groupName ? <AppText style={styles.group} numberOfLines={1}>{shortName(moment.groupName)}</AppText> : null}
          </View>

          {moment.rank ? (
            <View>
              <View style={styles.metal}>
                <MetalFace tier={moment.rank.tier} division={moment.rank.division} width={232} label={null} left={moment.eyebrow} onPlateLoad={onPlateLoad} />
              </View>
              {moment.title ? <AppText style={styles.title} numberOfLines={2}>{moment.title}</AppText> : null}
              {moment.sub ? <AppText style={styles.sub} numberOfLines={2}>{moment.sub}</AppText> : null}
            </View>
          ) : (
            <View>
              <AppText style={styles.eyebrow} numberOfLines={1}>{moment.eyebrow}</AppText>
              <AppText style={styles.big} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.3}>{moment.big}</AppText>
              {moment.title ? <AppText style={styles.title} numberOfLines={2}>{moment.title}</AppText> : null}
              {moment.sub ? <AppText style={styles.sub} numberOfLines={2}>{moment.sub}</AppText> : null}
            </View>
          )}

          <View>
            {stats.length ? (
              <View style={styles.stats}>
                {stats.map((s, i) => (
                  <View key={s.label} style={[styles.stat, i > 0 && styles.statDivided]}>
                    <AppText style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{s.value}</AppText>
                    <AppText style={styles.small} numberOfLines={1}>{s.label}</AppText>
                  </View>
                ))}
              </View>
            ) : null}
            <View style={styles.footer}>
              {moment.inviteCode ? (
                <View>
                  <AppText style={styles.small}>Join with code</AppText>
                  <AppText style={styles.inviteCode}>{moment.inviteCode}</AppText>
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
  const n = name.trim();
  return n.length > 20 ? `${n.slice(0, 19).trimEnd()}…` : n;
}

const HAIR = 'rgba(255,255,255,0.18)';
const PAD = 30;

const styles = StyleSheet.create({
  offscreen: { position: 'absolute', left: -W * 3, top: 0, width: W, height: H },
  card: { width: W, height: H, backgroundColor: colors.background, overflow: 'hidden', paddingHorizontal: PAD, paddingTop: 32, paddingBottom: 28, justifyContent: 'space-between' },

  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lockup: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brand: { color: colors.textPrimary, fontSize: 19, fontFamily: display.bold, textTransform: 'uppercase', letterSpacing: 0.5 },
  group: { flex: 1, marginLeft: 18, color: colors.onWash, fontSize: 13, fontFamily: inter.semibold, textAlign: 'right' },

  metal: { marginBottom: 22, transform: [{ rotate: '-3deg' }], alignSelf: 'flex-start' },
  eyebrow: { color: colors.onWash, fontSize: 26, lineHeight: 28, fontFamily: display.bold, textTransform: 'uppercase' },
  big: { color: colors.primary, fontSize: 184, lineHeight: 176, fontFamily: display.extrabold, letterSpacing: -2, marginLeft: -4, includeFontPadding: false },
  title: { color: colors.textPrimary, fontSize: 38, lineHeight: 38, fontFamily: display.extrabold, textTransform: 'uppercase' },
  sub: { color: colors.onWash, fontSize: 15, lineHeight: 21, fontFamily: inter.regular, marginTop: 8, maxWidth: 270 },

  stats: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: HAIR, paddingVertical: 16 },
  stat: { flex: 1 },
  statDivided: { borderLeftWidth: 1, borderLeftColor: HAIR, paddingLeft: 16 },
  statValue: { color: colors.textPrimary, fontSize: 32, lineHeight: 34, fontFamily: display.bold, includeFontPadding: false },

  footer: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: HAIR, paddingTop: 16 },
  small: { color: colors.textSecondary, fontSize: 12, fontFamily: inter.medium },
  inviteCode: { color: colors.primary, fontSize: 32, lineHeight: 34, fontFamily: display.bold, letterSpacing: 2, marginTop: 2, includeFontPadding: false },
  tag: { color: colors.textSecondary, fontSize: 13, fontFamily: inter.medium, marginBottom: 4 },
});

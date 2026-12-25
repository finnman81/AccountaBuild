import React, { useContext, useEffect, useRef } from 'react';
import { View, StyleSheet, Animated, TouchableOpacity, Share, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { NativeStackScreenProps } from '@react-navigation/native-stack';

import { RootStackParamList } from '../navigation/types';
import AppText from '../components/ui/AppText';
import MetalRankCard from '../components/rank/MetalRankCard';
import RankWash from '../components/rank/RankWash';
import { useReduceMotion } from '../hooks/useReduceMotion';
import RankEmblem from '../components/ui/RankEmblem';
import { colors, radius, spacing } from '../theme';
import { display } from '../theme/fonts';
import { duration, easing, spring } from '../theme/motion';
import ShareCardHost, { type ShareCardHandle } from '../components/share/ShareCard';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { APP_STORE_URL, inviteUrl } from '../constants/links';
import { inviteCodeOf } from '../services/groups';
import { textInvite } from '../services/invites';
import { AuthContext } from '../store/AuthContext';
import { askForRatingAfterWin } from '../services/rating';
import type { Division } from '../mmr/types';

type Props = NativeStackScreenProps<RootStackParamList, 'RankUp'>;

const ROMAN = ['', 'I', 'II', 'III', 'IV'];

export default function RankUpScreen({ route, navigation }: Props) {
  const { tier, division, kind, mmr } = route.params;
  const promo = kind === 'promotion';
  const reduceMotion = useReduceMotion();
  const win = useWindowDimensions();
  // Short phones: the card gives way before the buttons do.
  const cardWidth = Math.round(Math.min(win.width - 88, (win.height - 380) / 1.25, 320));
  const shareRef = useRef<ShareCardHandle>(null);
  const { activeGroupId, groups } = useActiveGroup();
  const { user } = useContext(AuthContext);
  const myGroup = groups.find((x) => x.groupId === activeGroupId);
  const myCode = inviteCodeOf(myGroup);

  const scale = useRef(new Animated.Value(0.6)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Haptics.notificationAsync(promo ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning).catch(() => {});
    // Start once the screen's own fade has finished. Starting at mount put
    // the emblem's pop inside the navigation fade, so it looked like a hitch.
    // (Native-stack transitions don't register with InteractionManager, so
    // wait on the navigator's own transitionEnd, with a timer as a backstop.)
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      Animated.parallel([
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, ...spring.pop }),
        Animated.timing(opacity, { toValue: 1, duration: duration.base, easing: easing.enter, useNativeDriver: true }),
      ]).start();
    };
    const off = navigation.addListener('transitionEnd', start);
    const backstop = setTimeout(start, 500);
    return () => {
      off();
      clearTimeout(backstop);
    };
  }, []);

  const share = async () => {
    const label = `${tier}${division ? ` ${ROMAN[division]}` : ''}`;
    if (promo) {
      // Story card + this group's invite link: a promotion is the brag people post.
      const g = groups.find((x) => x.groupId === activeGroupId);
      const code = inviteCodeOf(g);
      const link = code ? inviteUrl(code) : APP_STORE_URL;
      await shareRef.current?.share(
        { eyebrow: 'Promoted', big: label, title: 'Moved up.', sub: 'Earned a week at a time.', rank: { tier, division: (division ?? null) as Division | null }, groupName: g?.name ?? null, inviteCode: code },
        `Just ranked up to ${label} on AccountaBuild.${g?.name ? ` Join ${g.name}:` : ''} ${link}`,
      );
      return;
    }
    try {
      await Share.share({
        message: promo
          ? `I just ranked up to ${tier}${division ? ` ${ROMAN[division]}` : ''} on AccountaBuild`
          : `Slipped to ${tier}${division ? ` ${ROMAN[division]}` : ''}. Climbing back this week.`,
      });
    } catch {
      /* cancelled */
    }
  };

  return (
    <View style={styles.container}>
      {promo ? <RankWash tier={tier} height="100%" /> : null}

      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.center}>
          <Animated.View style={{ transform: [{ scale }], opacity }}>
            {promo ? (
              <MetalRankCard
                tier={tier}
                division={division}
                width={cardWidth}
                label={myGroup?.name ?? null}
                left="Promoted"
                right={mmr != null ? `${Math.round(mmr).toLocaleString()} FP` : null}
                still={reduceMotion}
              />
            ) : (
              <RankEmblem tier={tier} size={104} division={(division ?? undefined) as any} showPips />
            )}
          </Animated.View>
          {promo ? null : <AppText style={styles.rankText}>{`${tier}${division ? ` ${ROMAN[division]}` : ''}`}</AppText>}
          <AppText variant="body" style={styles.subcopy}>
            {promo ? 'Your week paid off. Nobody hands this out.' : 'A soft week cost you ground. One strong week puts it right back.'}
          </AppText>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity style={[styles.shareBtn, { backgroundColor: promo ? colors.primary : colors.danger }]} onPress={share} activeOpacity={0.85}>
            <AppText variant="rowTitle" style={{ color: promo ? colors.onPrimary : colors.textPrimary }}>
              {promo ? 'Share with your group' : 'Plan my comeback'}
            </AppText>
          </TouchableOpacity>
          {promo && user && myGroup && myCode ? (
            <TouchableOpacity
              style={styles.inviteBtn}
              onPress={() => void textInvite({ uid: user.uid, groupId: myGroup.groupId, groupName: myGroup.name, code: myCode })}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <AppText variant="rowTitle" color="primary">Invite someone to chase you</AppText>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={styles.continueBtn} onPress={() => { navigation.goBack(); if (promo) void askForRatingAfterWin(); }} activeOpacity={0.7}>
            <AppText variant="rowTitle" color="secondary">Continue</AppText>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
      <ShareCardHost ref={shareRef} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  safe: { flex: 1, paddingHorizontal: spacing.xl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  rankText: { marginTop: spacing.xl, fontSize: 44, lineHeight: 46, fontFamily: display.extrabold, textTransform: 'uppercase', color: colors.textPrimary },
  subcopy: { textAlign: 'center', color: colors.onWash, marginTop: spacing.xl, lineHeight: 21, paddingHorizontal: spacing.base },
  actions: { gap: spacing.sm, paddingBottom: spacing.base },
  shareBtn: { height: 54, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center' },
  inviteBtn: { height: 50, borderRadius: radius.button, borderWidth: 1, borderColor: colors.dashedBorder, alignItems: 'center', justifyContent: 'center' },
  continueBtn: { height: 48, alignItems: 'center', justifyContent: 'center' },
});

import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';
import { Icon } from 'react-native-paper';

import AppText from '../ui/AppText';
import Avatar from '../ui/Avatar';
import PressableScale from '../ui/PressableScale';
import type { Seat } from '../../hooks/useJanuarySeats';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import type { Tier } from '../../mmr/types';
import { colors } from '../../theme';
import { NEW_YEAR } from '../../viewmodels/newYear';
import { LockDial, type useLockHold } from './LockDial';
import { Big, buzz, Pop, Rise } from './parts';
import { Title } from './QuestionScenes';

export type Term = { name: string; value: string; onPress?: () => void };

export function LockScene({ hold, terms, size, sub, tier, title = 'Lock in January', label }: { hold: ReturnType<typeof useLockHold>; terms: Term[]; size: number; sub: string; tier?: Tier | null; title?: string; label?: string }) {
  return (
    <>
      <Title onWash={!!tier && hold.locked} sub={sub}>{title}</Title>
      <Rise i={1} style={{ marginTop: 20 }}><LockDial p={hold.p} shut={hold.shut} lit={hold.lit} size={size} tier={tier} locked={hold.locked} label={label} /></Rise>
      <Rise i={2} style={styles.terms}>
        {terms.map((t) => (
          <PressableScale key={t.name} style={styles.term} disabled={!t.onPress || hold.locked} onPress={t.onPress} accessibilityRole={t.onPress ? 'button' : undefined}>
            <AppText variant="body" color="secondary" style={{ flex: 1 }}>{t.name}</AppText>
            <AppText variant="rowTitle" color="primary">{t.value}</AppText>
            {t.onPress ? <Icon source="chevron-right" size={18} color={colors.textSecondary} /> : null}
          </PressableScale>
        ))}
      </Rise>
    </>
  );
}

function MySeat({ children }: { children: React.ReactNode }) {
  const reduce = useReduceMotion();
  const v = useSharedValue(0);
  useEffect(() => { v.value = reduce ? 1 : withDelay(550, withSpring(1, { damping: 9, stiffness: 160 })); }, [reduce, v]);
  const anim = useAnimatedStyle(() => ({ opacity: Math.min(1, v.value * 2), transform: [{ scale: 0.4 + 0.6 * v.value }] }));
  return <Animated.View style={anim}>{children}</Animated.View>;
}

const SHOWN = 15; // three rows; a big group is still counted in full above

export function DoneScene({ seats, inLockdown, me, size, tier }: { seats: Seat[]; inLockdown: boolean; me: { name: string; photoURL: string | null }; size: number; tier?: Tier | null }) {
  const [counted, setCounted] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => { setCounted(true); buzz.medium(); }, 700);
    return () => clearTimeout(t);
  }, []);
  const full = useSharedValue(1);
  if (!seats.length) {
    return (
      <>
        <Title onWash={!!tier} sub="Four weeks of your goals.">You're locked in</Title>
        <Rise i={1} style={{ marginTop: 40 }}><LockDial p={full} shut={full} lit={NEW_YEAR.days} size={size} tier={tier} locked /></Rise>
      </>
    );
  }
  const others = seats.filter((s) => s.locked).length;
  const row = [
    ...seats.filter((s) => s.locked),
    { uid: 'me', name: 'You', photoURL: me.photoURL, locked: true },
    ...seats.filter((s) => !s.locked),
  ].slice(0, Math.max(SHOWN, others + 1));
  return (
    <>
      <Title onWash={!!tier} sub={inLockdown ? 'January Lockdown is on. Four weeks, together.' : 'Four weeks, together.'}>You're locked in</Title>
      <Rise i={1} style={styles.count}>
        <Pop k={counted ? 1 : 0}><Big size={120}>{others + (counted ? 1 : 0)}</Big></Pop>
        <Big size={30} style={{ color: tier ? colors.onWash : colors.textSecondary, marginBottom: 18 }}>{`of ${seats.length + 1} in your group`}</Big>
      </Rise>
      <Rise i={2} style={styles.seats}>
        {row.map((s) => {
          const face = (
            <View style={!s.locked && { opacity: 0.4 }}>
              <Avatar photoURL={s.photoURL} name={s.uid === 'me' ? me.name : s.name} size={54} status={s.locked ? 'logged' : 'notLogged'} />
            </View>
          );
          return (
            <View key={s.uid} style={styles.seat} accessible accessibilityLabel={`${s.name}: ${s.locked ? 'locked in' : 'not yet'}`}>
              {s.uid === 'me' ? <MySeat>{face}</MySeat> : face}
              <AppText variant="rowSubtitle" color={s.locked ? 'primary' : 'secondary'} numberOfLines={1} style={{ marginTop: 7 }}>{s.name}</AppText>
            </View>
          );
        })}
      </Rise>
    </>
  );
}

const styles = StyleSheet.create({
  terms: { marginTop: 18, borderTopWidth: 1, borderTopColor: colors.divider },
  term: { flexDirection: 'row', alignItems: 'center', minHeight: 46, gap: 8, borderBottomWidth: 1, borderBottomColor: colors.divider },
  count: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: 22 },
  seats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 20, marginTop: 28 },
  seat: { width: '20%', alignItems: 'center', paddingHorizontal: 3 },
});

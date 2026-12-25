import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Icon } from 'react-native-paper';
import * as Haptics from 'expo-haptics';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';

import ShareCardHost, { type ShareCardHandle } from '../components/share/ShareCard';
import LoadingState from '../components/state/LoadingState';
import PrimaryButton from '../components/ui/PrimaryButton';
import RankEmblem from '../components/ui/RankEmblem';
import Text from '../components/ui/Text';
import { APP_STORE_URL, inviteUrl } from '../constants/links';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { DEFAULT_TZ, isoWeekRangeInTz } from '../mmr/time';
import type { RootStackParamList } from '../navigation/types';
import { inviteCodeOf } from '../services/groups';
import { loadMyYearRecap, type MyYearRecap } from '../services/yearRecap';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { AuthContext } from '../store/AuthContext';
import { colors } from '../theme/colors';
import { display } from '../theme/fonts';
import { duration, easing } from '../theme/motion';

type Props = NativeStackScreenProps<RootStackParamList, 'YearRecap'>;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ROMAN = ['', 'I', 'II', 'III', 'IV'];
const OFF = '#343B4B';
const rankName = (r: { tier: string; division: number | null }) => `${r.tier}${r.division ? ` ${ROMAN[r.division]}` : ''}`;
const n = (v: number) => v.toLocaleString();
const monthOf = (weekId: string) => MONTHS[Number(isoWeekRangeInTz(weekId, DEFAULT_TZ).end.slice(5, 7)) - 1];

/** Lines of a page arrive one after another. Plays when the page opens. */
function Rise({ i, children, style }: { i: number; children: React.ReactNode; style?: object }) {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) { v.setValue(1); return; }
    const a = Animated.timing(v, { toValue: 1, duration: duration.slow, delay: 80 + i * 110, easing: easing.enter, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v, i, reduce]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** One mark per day, one row per month, drawn as two paths so 365 marks stay cheap. */
function YearGrid({ grid, year, width }: { grid: boolean[]; year: number; width: number }) {
  const cell = width / 31;
  const w = cell * 0.62;
  const h = cell * 1.5;
  const rowH = h + cell * 0.5;
  const spots = grid.map((_, i) => {
    const d = new Date(Date.UTC(year, 0, 1 + i));
    return { x: (d.getUTCDate() - 1) * cell, y: d.getUTCMonth() * rowH };
  });
  const draw = (on: boolean) =>
    grid.map((g, i) => (g === on ? `M${spots[i]!.x.toFixed(1)} ${spots[i]!.y.toFixed(1)}h${w.toFixed(1)}v${h.toFixed(1)}h${(-w).toFixed(1)}z` : '')).join('');
  return (
    <Svg width={width} height={12 * rowH}>
      <Path d={draw(false)} fill={OFF} />
      <Path d={draw(true)} fill={colors.primary} />
    </Svg>
  );
}

function MonthBars({ months, best }: { months: number[]; best: number | null }) {
  const max = Math.max(1, ...months);
  return (
    <View style={styles.bars}>
      {months.map((m, i) => (
        <View key={i} style={{ flex: 1, alignItems: 'center' }}>
          <View style={{ width: '100%', height: Math.max(3, (m / max) * 160), borderRadius: 4, backgroundColor: i === best ? colors.primary : OFF }} />
          <Text style={styles.barLabel}>{MONTHS[i]![0]}</Text>
        </View>
      ))}
    </View>
  );
}

export default function YearRecapScreen({ route, navigation }: Props) {
  const year = route.params.year;
  const { user } = useContext(AuthContext);
  const { groups, activeGroupId } = useActiveGroup();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const shareRef = useRef<ShareCardHandle>(null);
  const [recap, setRecap] = useState<MyYearRecap | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading');
  const [page, setPage] = useState(0);

  const uid = user?.uid;
  const groupKey = groups.map((g) => g.groupId).sort().join(',');
  const load = useCallback(() => {
    if (!uid || !groupKey) return;
    setStatus('loading');
    loadMyYearRecap(uid, groupKey.split(','), year)
      .then((r) => { setRecap(r); setStatus(r ? 'ready' : 'empty'); })
      .catch(() => setStatus('error'));
  }, [uid, groupKey, year]);
  useEffect(load, [load]);

  const inner = width - 48;
  const pages = useMemo(() => {
    if (!recap) return [];
    const r = recap;
    const fullYear = r.firstDate <= `${year}-01-14`;
    const since = new Date(`${r.firstDate}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
    const out: Array<{ key: string; body: React.ReactNode }> = [
      {
        key: 'days',
        body: (
          <>
            <Rise i={0}><Text style={styles.lead}>You showed up</Text></Rise>
            <Rise i={1}><Text style={styles.hero}>{n(r.days)}</Text></Rise>
            <Rise i={2}><Text style={styles.after}>{fullYear ? `${r.days === 1 ? 'day' : 'days'} in ${year}` : `of ${n(r.span)} days since ${since}`}</Text></Rise>
            <Rise i={3} style={styles.push}><YearGrid grid={r.grid} year={year} width={inner} /></Rise>
          </>
        ),
      },
    ];
    if (r.workouts > 0) {
      out.push({
        key: 'workouts',
        body: (
          <>
            <Rise i={0}><Text style={styles.lead}>You put in</Text></Rise>
            <Rise i={1}><Text style={styles.hero}>{n(r.workouts)}</Text></Rise>
            <Rise i={2}>
              <Text style={styles.after}>
                {r.workouts === 1 ? 'workout' : 'workouts'}
                {r.minutes >= 120 ? `, ${n(Math.round(r.minutes / 60))} hours` : ''}
              </Text>
            </Rise>
            <Rise i={3} style={styles.push}>
              {r.bestMonth != null ? <Text style={styles.note}>{MONTHS[r.bestMonth]} was your biggest month.</Text> : null}
              <MonthBars months={r.months} best={r.bestMonth} />
            </Rise>
          </>
        ),
      });
    }
    if (r.peak) {
      out.push({
        key: 'rank',
        body: (
          <>
            <Rise i={0}><Text style={styles.lead}>Your highest rank</Text></Rise>
            <Rise i={1}><Text style={[styles.hero, styles.heroWord]}>{rankName(r.peak)}</Text></Rise>
            <Rise i={2} style={styles.push}>
              {[...r.climb].sort((a, b) => b.weekId.localeCompare(a.weekId)).map((c) => (
                <View key={c.weekId + c.tier} style={styles.stop}>
                  <RankEmblem tier={c.tier} division={c.division} size={44} showPips={false} />
                  <Text style={styles.stopName}>{rankName(c)}</Text>
                  <Text style={styles.stopWhen}>{monthOf(c.weekId)}</Text>
                </View>
              ))}
            </Rise>
          </>
        ),
      });
    }
    if (r.bestStreak >= 3) {
      out.push({
        key: 'streak',
        body: (
          <>
            <Rise i={0}><Text style={styles.lead}>Your longest streak</Text></Rise>
            <Rise i={1}><Text style={styles.hero}>{n(r.bestStreak)}</Text></Rise>
            <Rise i={2}><Text style={styles.after}>days without a miss</Text></Rise>
          </>
        ),
      });
    }
    out.push({
      key: 'next',
      body: (
        <>
          <Rise i={0}><Text style={[styles.hero, styles.heroLine]}>New season. Clean slate.</Text></Rise>
          <Rise i={1}><Text style={styles.after}>Everyone starts fresh Monday, Jan 4. January Lockdown starts the same day.</Text></Rise>
        </>
      ),
    });
    return out;
  }, [recap, year, inner]);

  const last = page >= pages.length - 1;
  const go = (to: number) => {
    if (to < 0 || to >= pages.length) return;
    void Haptics.selectionAsync().catch(() => {});
    setPage(to);
  };

  const share = () => {
    if (!recap) return;
    const g = groups.find((x) => x.groupId === activeGroupId) ?? groups[0];
    const code = inviteCodeOf(g);
    const stats = [
      { value: n(recap.workouts), label: recap.workouts === 1 ? 'workout' : 'workouts' },
      ...(recap.peak ? [{ value: rankName(recap.peak), label: 'top rank' }] : []),
      ...(recap.bestStreak >= 3 ? [{ value: n(recap.bestStreak), label: 'best streak' }] : []),
    ];
    void shareRef.current?.share(
      { eyebrow: `My ${year}`, big: n(recap.days), title: 'days I showed up.', stats, tier: recap.peak?.tier ?? null, groupName: g?.name ?? null, inviteCode: code },
      `I showed up ${recap.days} days in ${year}.${g?.name && code ? ` Join ${g.name} on AccountaBuild: ${inviteUrl(code)}` : ` ${APP_STORE_URL}`}`,
    );
  };

  return (
    <View
      style={[
        styles.container,
        { paddingTop: Math.max(insets.top, initialWindowMetrics?.insets.top ?? 0) + 8, paddingBottom: Math.max(insets.bottom, initialWindowMetrics?.insets.bottom ?? 0) + 16 },
      ]}
    >
      <View style={styles.top}>
        <View style={styles.progress}>
          {pages.map((p, i) => <View key={p.key} style={[styles.tick, i <= page && styles.tickOn]} />)}
        </View>
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
          <Icon source="close" size={22} color={colors.textSecondary} />
        </Pressable>
      </View>

      {status === 'ready' && pages[page] ? (
        <View style={{ flex: 1 }}>
          <View key={pages[page]!.key} style={styles.page}>{pages[page]!.body}</View>
          {/* Tap zones over the page: left third goes back, the rest goes on. */}
          <View style={styles.zones}>
            <Pressable style={{ flex: 1 }} onPress={() => go(page - 1)} accessibilityRole="button" accessibilityLabel="Back" />
            <Pressable style={{ flex: 2 }} onPress={() => go(page + 1)} accessibilityRole="button" accessibilityLabel="Next" />
          </View>
          {last ? (
            <Rise i={2} style={styles.cta}><PrimaryButton onPress={share}>{`Share your ${year}`}</PrimaryButton></Rise>
          ) : null}
        </View>
      ) : status === 'loading' ? (
        <View style={styles.center}><LoadingState skeletonCount={2} /></View>
      ) : (
        <View style={styles.center}>
          <Text style={[styles.after, { textAlign: 'center', marginBottom: 20 }]}>
            {status === 'error' ? "Your year didn't load. Check your connection." : `Nothing logged in ${year} yet. Your next one starts now.`}
          </Text>
          {status === 'error' ? <PrimaryButton onPress={load}>Try again</PrimaryButton> : null}
        </View>
      )}
      <ShareCardHost ref={shareRef} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 24, overflow: 'hidden' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 16, height: 40 },
  progress: { flex: 1, flexDirection: 'row', gap: 5 },
  tick: { flex: 1, height: 3, borderRadius: 2, backgroundColor: OFF },
  tickOn: { backgroundColor: colors.primary },
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  page: { flex: 1, paddingTop: 40, paddingBottom: 8 },
  center: { flex: 1, justifyContent: 'center' },
  zones: { ...StyleSheet.absoluteFillObject, flexDirection: 'row' },
  cta: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  lead: { color: colors.textSecondary, fontSize: 18 },
  hero: { color: colors.textPrimary, fontFamily: display.extrabold, fontSize: 150, lineHeight: 150, letterSpacing: -2, marginLeft: -4, includeFontPadding: false },
  heroWord: { fontSize: 80, lineHeight: 84, letterSpacing: 0, marginLeft: -1, marginTop: 6, textTransform: 'uppercase' },
  heroLine: { fontSize: 64, lineHeight: 64, letterSpacing: 0, marginLeft: -1, marginBottom: 16, textTransform: 'uppercase' },
  after: { color: colors.textSecondary, fontSize: 18, lineHeight: 26 },
  note: { color: colors.textSecondary, fontSize: 15, marginBottom: 16 },
  push: { marginTop: 'auto' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  barLabel: { color: colors.textMuted, fontSize: 12, marginTop: 8 },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderTopWidth: 1, borderTopColor: colors.divider },
  stopName: { flex: 1, color: colors.textPrimary, fontFamily: display.bold, fontSize: 28, lineHeight: 32 },
  stopWhen: { color: colors.textSecondary, fontSize: 15 },
});

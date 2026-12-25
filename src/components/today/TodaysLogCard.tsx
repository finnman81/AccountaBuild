import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { Icon } from 'react-native-paper';

import { easeIfChanged } from '../../hooks/useCached';
import Text from '../ui/Text';

import Card from '../ui/Card';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import type { ChecklistItem, ChecklistType, TodayChecklist } from '../../viewmodels/today';
import PressableScale from '../ui/PressableScale';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { duration, easing, spring } from '../../theme/motion';

function fmtTime(ms: number | null): string {
  if (!ms) return '';
  const d = new Date(ms);
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

function StatusCircle({ logged }: { logged: boolean }) {
  if (logged) {
    return (
      <View style={[styles.circle, { backgroundColor: colors.successTint }]}>
        <Text style={{ color: colors.success, fontSize: 15, fontWeight: '800', lineHeight: 18 }}>✓</Text>
      </View>
    );
  }
  return <View style={[styles.circle, styles.dashed]} />;
}

/**
 * The Log button closing into a check: the pill shrinks, turns green, holds a
 * beat, then hands over to the time and Edit. Plays once, the first time Today
 * is on screen after the log lands (the log form covers it until then).
 */
function LogDone({ onDone }: { onDone: () => void }) {
  const close = useRef(new Animated.Value(0)).current;
  const out = useRef(new Animated.Value(1)).current;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const a = Animated.sequence([
      Animated.delay(duration.base),
      Animated.spring(close, { toValue: 1, ...spring.pop, useNativeDriver: false }),
      Animated.delay(duration.slow),
      Animated.timing(out, { toValue: 0, duration: duration.fast, easing: easing.exit, useNativeDriver: false }),
    ]);
    a.start(({ finished }) => finished && doneRef.current());
    return () => a.stop();
  }, [close, out]);
  const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
  return (
    <Animated.View
      style={[
        styles.donePill,
        {
          opacity: out,
          width: close.interpolate({ inputRange: [0, 1], outputRange: [68, 40], extrapolateLeft: 'clamp', extrapolateRight: 'extend' }),
          borderRadius: close.interpolate({ inputRange: [0, 1], outputRange: [10, 20], ...clamp }),
          backgroundColor: close.interpolate({ inputRange: [0, 1], outputRange: [colors.primary, colors.success], ...clamp }),
        },
      ]}
    >
      <Animated.View style={{ opacity: close.interpolate({ inputRange: [0.4, 1], outputRange: [0, 1], ...clamp }) }}>
        <Icon source="check-bold" size={20} color={colors.onPrimary} />
      </Animated.View>
      <Animated.Text style={[styles.logBtnText, styles.doneText, { opacity: close.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0], ...clamp }) }]}>Log</Animated.Text>
    </Animated.View>
  );
}

function Row({ item, resting, active, onLog, onOpenEntries }: { item: ChecklistItem; resting?: boolean; active: boolean; onLog: (t: ChecklistType) => void; onOpenEntries?: (item: ChecklistItem) => void }) {
  const reduce = useReduceMotion();
  const [landing, setLanding] = useState(false);
  const wasLogged = useRef(item.logged);
  if (wasLogged.current !== item.logged) {
    wasLogged.current = item.logged;
    setLanding(item.logged && !reduce);
  }
  const content = (
    <View style={styles.row}>
      <StatusCircle logged={item.logged} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={styles.rowTitle}>{item.title}</Text>
        {item.valueLine ? <Text style={styles.rowSub}>{item.valueLine}</Text> : null}
      </View>
      {item.logged && landing ? (
        active ? <LogDone onDone={() => setLanding(false)} /> : <View style={styles.donePill} />
      ) : item.logged ? (
        <View style={styles.loggedRight}>
          <Text style={styles.time}>{fmtTime(item.loggedAtMs)}</Text>
          <Text style={styles.editHint}>Edit</Text>
        </View>
      ) : (
        <PressableScale onPress={() => onLog(item.type)} hitSlop={6} style={[styles.logBtn, resting && styles.quietBtn]} accessibilityRole="button" accessibilityLabel={`Log ${item.title}`}>
          <Text style={[styles.logBtnText, resting && styles.quietBtnText]}>Log</Text>
        </PressableScale>
      )}
    </View>
  );

  // A logged row is tappable to view/edit/delete its entries.
  if (item.logged && onOpenEntries) {
    return (
      <PressableScale onPress={() => onOpenEntries(item)} accessibilityRole="button" accessibilityHint="View, edit, or delete entries">
        {content}
      </PressableScale>
    );
  }
  return content;
}

/**
 * Rest day row, built like the log rows so it reads as a real choice. Offered
 * last, only while nothing is logged (a rest day after a workout makes no
 * sense). Once logged it moves to the top of the card, checked, with Undo.
 */
function RestRow({ resting, onRest, onUndo }: { resting: boolean; onRest: () => void; onUndo: () => void }) {
  return (
    <View style={styles.row}>
      <View style={[styles.circle, { backgroundColor: resting ? colors.successTint : colors.surface2 }]}>
        <Icon source="weather-night" size={16} color={resting ? colors.success : colors.textSecondary} />
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={styles.rowTitle}>{resting ? 'Rest day logged' : 'Rest day'}</Text>
        <Text style={styles.rowSub}>{resting ? 'Your group can see it' : 'Taking the day off?'}</Text>
      </View>
      <PressableScale
        onPress={resting ? onUndo : onRest}
        hitSlop={6}
        style={[styles.logBtn, styles.quietBtn]}
        accessibilityRole="button"
        accessibilityLabel={resting ? 'Undo rest day' : 'Log a rest day'}
      >
        <Text style={[styles.logBtnText, styles.quietBtnText]}>{resting ? 'Undo' : 'Rest'}</Text>
      </PressableScale>
    </View>
  );
}

export default function TodaysLogCard({ checklist, active = true, onLog, onOpenEntries, aside, rest }: { checklist: TodayChecklist; active?: boolean; onLog: (t: ChecklistType) => void; onOpenEntries?: (item: ChecklistItem) => void; aside?: React.ReactNode; rest?: { resting: boolean; onRest: () => void; onUndo: () => void } }) {
  // A row flipping to "logged" (a synced workout landing) eases in instead
  // of snapping: the reshuffle-on-open was the visible part of sync lag.
  const resting = !!rest?.resting;
  const sig = `${resting ? 'rest' : ''}|` + checklist.items.map((i) => `${i.type}:${i.logged ? 1 : 0}:${i.valueLine}`).join('|');
  const prevSig = useRef(sig);
  easeIfChanged(prevSig, sig);
  return (
    <Card tier="hero">
      <View style={styles.header}>
        <Text style={styles.cardLabel}>Today</Text>
        {aside ? <View style={{ flex: 1, alignItems: 'center' }}>{aside}</View> : null}
        <Text style={styles.doneLabel}>
          {resting && checklist.doneCount === 0 ? 'Rest day' : checklist.doneCount === checklist.total ? 'All done' : `${checklist.doneCount} of ${checklist.total}`}
        </Text>
      </View>
      <View style={{ marginTop: 6 }}>
        {rest && resting ? (
          <>
            <RestRow {...rest} />
            <View style={styles.divider} />
          </>
        ) : null}
        {checklist.items.map((item, i) => (
          <View key={item.type}>
            {i > 0 && <View style={styles.divider} />}
            <Row item={item} resting={resting} active={active} onLog={onLog} onOpenEntries={onOpenEntries} />
          </View>
        ))}
      </View>
      {rest && !resting && checklist.doneCount === 0 ? (
        <>
          <View style={styles.divider} />
          <RestRow {...rest} />
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardLabel: { ...typography.cardTitle, color: colors.textPrimary },
  doneLabel: { ...typography.stat, color: colors.primary },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  divider: { height: 1, backgroundColor: colors.divider },
  circle: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  dashed: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#56607A' },
  rowTitle: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  rowSub: { fontSize: 12.5, color: colors.textSecondary, marginTop: 2 },
  time: { fontSize: 12.5, color: colors.textSecondary },
  loggedRight: { alignItems: 'flex-end' },
  editHint: { fontSize: 11, color: colors.textSecondary, fontWeight: '600', marginTop: 2 },
  logBtn: { backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 20, height: 40, alignItems: 'center', justifyContent: 'center' },
  logBtnText: { ...typography.button, color: colors.onPrimary },
  donePill: { height: 40, minWidth: 40, alignItems: 'center', justifyContent: 'center' },
  doneText: { position: 'absolute' },
  quietBtn: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.dashedBorder },
  quietBtnText: { color: colors.primary },
});

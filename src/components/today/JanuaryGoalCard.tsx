import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';

import AppText from '../ui/AppText';
import Card from '../ui/Card';
import PressableScale from '../ui/PressableScale';
import PrimaryButton from '../ui/PrimaryButton';
import { usePromptSlot } from './PromptSlot';
import { applyJanuaryGoalToProfile, saveJanuaryGoal } from '../../services/januaryGoal';
import { JANUARY_GOAL, januaryGoalOpen, profileTargetDue } from '../../viewmodels/januaryGoal';
import { colors, radius, spacing } from '../../theme';

type Props = { uid: string; goals: Record<string, any> | null; today: string; weekId: string };

/** Jan 1 to 3: pick how many workouts a week, starting Monday. */
export default function JanuaryGoalCard({ uid, goals, today, weekId }: Props) {
  const key = `januaryGoal2027:${uid}`;
  const [answered, setAnswered] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(key).then((v) => setAnswered(v === '1')).catch(() => setAnswered(false));
  }, [key]);

  // From Monday on: the streak and the group's goal board follow the new goal.
  const due = profileTargetDue(goals?.workouts, weekId);
  const applying = useRef(false);
  useEffect(() => {
    if (due == null || applying.current) return;
    applying.current = true;
    void applyJanuaryGoalToProfile(uid, due).catch(() => {}).finally(() => { applying.current = false; });
  }, [uid, due]);

  const tracksWorkouts = goals?.workouts?.status === 'active';
  const show = usePromptSlot('januaryGoal', 2, januaryGoalOpen(today) && tracksWorkouts && answered === false);
  if (!show) return null;

  const current = Math.min(7, Math.max(1, Math.round(Number(goals?.workouts?.targetWorkoutsPerWeek)) || 3));
  const value = picked ?? current;
  const finish = () => void AsyncStorage.setItem(key, '1').catch(() => {});

  const save = async () => {
    setBusy(true);
    setError(false);
    try {
      await saveJanuaryGoal(uid, value);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      finish();
      setSaved(value);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  if (saved != null) {
    return (
      <Card tier="hero" style={styles.done}>
        <AppText variant="cardTitle" color="primary">{`${saved} a week it is`}</AppText>
        <AppText variant="body" color="secondary">{`Starts ${JANUARY_GOAL.startLabel}.`}</AppText>
      </Card>
    );
  }

  return (
    <Card tier="hero" style={styles.card}>
      <View>
        <AppText variant="cardTitle" color="primary">Your January goal</AppText>
        <AppText variant="body" color="secondary">{`Workouts a week, from ${JANUARY_GOAL.startLabel}.`}</AppText>
      </View>
      <View style={styles.row}>
        {[1, 2, 3, 4, 5, 6, 7].map((n) => {
          const on = n === value;
          return (
            <PressableScale
              key={n}
              scaleTo={0.92}
              onPress={() => {
                if (!on) void Haptics.selectionAsync().catch(() => {});
                setPicked(n);
              }}
              style={[styles.num, on && styles.numOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${n} a week`}
            >
              <AppText variant="cardTitle" style={{ color: on ? colors.onPrimary : colors.textSecondary }}>{n}</AppText>
            </PressableScale>
          );
        })}
      </View>
      {error ? <AppText variant="cardLabel" color="danger">Couldn't save. Try again.</AppText> : null}
      <View>
        <PrimaryButton onPress={() => void save()} loading={busy} disabled={busy}>
          {value === current ? `Keep ${value} a week` : `Set ${value} a week`}
        </PrimaryButton>
        <PressableScale onPress={() => { finish(); setAnswered(true); }} style={styles.later} accessibilityRole="button">
          <AppText variant="cardLabel" color="muted">Not now</AppText>
        </PressableScale>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.base, marginBottom: spacing.base },
  done: { gap: 4, marginBottom: spacing.base },
  row: { flexDirection: 'row', gap: 6 },
  num: { flex: 1, height: 48, borderRadius: radius.button, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' },
  numOn: { backgroundColor: colors.primary },
  later: { alignSelf: 'center', paddingHorizontal: spacing.base, paddingTop: spacing.md },
});

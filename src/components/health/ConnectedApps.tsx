import React, { useCallback, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Icon } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';

import { readRecentWorkouts } from '../../services/health/healthService';
import { colors, spacing } from '../../theme';
import { connectGuides, countBySource, type GuideApp } from '../../viewmodels/healthSources';
import AppText from '../ui/AppText';
import Card from '../ui/Card';
import PressableScale from '../ui/PressableScale';

const DAYS = 30;
const OS = Platform.OS === 'android' ? 'android' : 'ios';
const STORE = OS === 'ios' ? 'Apple Health' : 'Health Connect';
const GUIDES = connectGuides(OS);

/**
 * Garmin, Strava and WHOOP, through Apple Health. No app may read another app's
 * switches, so "connected" means what we can see: workouts that app wrote.
 */
export default function ConnectedApps({ ready }: { ready: boolean }) {
  const [counts, setCounts] = useState<ReturnType<typeof countBySource>>({});
  const [open, setOpen] = useState<GuideApp | null>(null);

  useFocusEffect(useCallback(() => {
    if (!ready) return;
    let live = true;
    readRecentWorkouts(DAYS)
      .then((list) => { if (live) setCounts(countBySource(list.map((w) => w.sourceId))); })
      .catch(() => {});
    return () => { live = false; };
  }, [ready]));

  return (
    <Card style={styles.card}>
      <AppText variant="cardLabel" color="primary">Garmin, Strava and WHOOP</AppText>
      <AppText variant="rowSubtitle" color="secondary" style={styles.intro}>
        {`All three can send your workouts to ${STORE}. Set it up once and they log here too.`}
      </AppText>
      {GUIDES.map((g) => {
        const n = counts[g.app] ?? 0;
        const isOpen = open === g.app;
        return (
          <View key={g.app} style={styles.app}>
            <PressableScale
              style={styles.head}
              onPress={() => setOpen(isOpen ? null : g.app)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              accessibilityLabel={`${g.name}, ${n ? `${n} workouts in the last ${DAYS} days` : 'how to connect'}`}
            >
              <View style={{ flex: 1 }}>
                <AppText variant="rowTitle" color="primary">{g.name}</AppText>
                <AppText variant="rowSubtitle" color={n ? 'accent' : 'muted'} style={styles.gap}>
                  {n ? `${n} ${n === 1 ? 'workout' : 'workouts'} in the last ${DAYS} days` : 'How to connect'}
                </AppText>
              </View>
              <Icon source={isOpen ? 'chevron-up' : 'chevron-down'} size={22} color={colors.textSecondary} />
            </PressableScale>
            {isOpen ? (
              <View style={styles.steps}>
                {g.steps.map((s, i) => (
                  <View key={s} style={styles.step}>
                    <AppText variant="rowTitle" color="muted" style={styles.num}>{i + 1}</AppText>
                    <AppText variant="body" color="primary" style={{ flex: 1 }}>{s}</AppText>
                  </View>
                ))}
                <AppText variant="rowSubtitle" color="secondary" style={styles.note}>{g.note}</AppText>
              </View>
            ) : null}
          </View>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: spacing.md },
  intro: { marginTop: spacing.xs, marginBottom: spacing.md, lineHeight: 18 },
  app: { borderTopWidth: 1, borderTopColor: colors.divider },
  head: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md },
  gap: { marginTop: 2 },
  steps: { gap: spacing.sm, paddingBottom: spacing.base },
  step: { flexDirection: 'row' },
  num: { width: 24 },
  note: { marginTop: spacing.xs, lineHeight: 18 },
});

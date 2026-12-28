import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Icon } from 'react-native-paper';

import PressableScale from '../ui/PressableScale';
import Text from '../ui/Text';
import { navigateToYearRecap } from '../../navigation/navigationRef';
import { subscribeYearRecapWindow, type YearRecapWindow } from '../../services/yearRecap';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { todayYYYYMMDD } from '../../utils/dates';

const WINDOW_KEY = 'yearRecapWindow';

/** The way into "Your 2026" while its window is open. */
export default function YearRecapCard({ uid }: { uid: string }) {
  const [win, setWin] = useState<YearRecapWindow | null>(null);
  const [hidden, setHidden] = useState<boolean | null>(null);
  // The card leads Today, so a late mount shoves the whole screen down. Start
  // from the last window this device saw; the live one replaces it.
  useEffect(() => {
    let live = false;
    AsyncStorage.getItem(WINDOW_KEY)
      .then((v) => { if (!live && v) setWin(JSON.parse(v)); })
      .catch(() => {});
    return subscribeYearRecapWindow((w) => {
      live = true;
      setWin(w);
      void (w ? AsyncStorage.setItem(WINDOW_KEY, JSON.stringify(w)) : AsyncStorage.removeItem(WINDOW_KEY)).catch(() => {});
    });
  }, []);
  const key = win ? `yearRecapHidden:${win.year}:${uid}` : null;
  useEffect(() => {
    if (!key) return;
    AsyncStorage.getItem(key).then((v) => setHidden(v === '1')).catch(() => setHidden(false));
  }, [key]);

  const today = todayYYYYMMDD();
  if (!win || hidden !== false || today < win.openYmd || today > win.untilYmd) return null;
  return (
    <PressableScale onPress={() => navigateToYearRecap(win.year)} style={styles.card} accessibilityRole="button">
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>Your {win.year}</Text>
        <Text style={styles.sub}>See what you put in this year.</Text>
      </View>
      <PressableScale
        onPress={() => {
          setHidden(true);
          if (key) void AsyncStorage.setItem(key, '1').catch(() => {});
        }}
        hitSlop={12}
        style={styles.close}
        accessibilityRole="button"
        accessibilityLabel="Hide"
      >
        <Icon source="close" size={18} color={colors.onPrimary} />
      </PressableScale>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primary, borderRadius: 14, padding: 16, marginBottom: 16 },
  title: { ...typography.cardTitle, fontSize: 32, lineHeight: 34, color: colors.onPrimary },
  sub: { color: colors.onPrimary, fontSize: 14, marginTop: 2 },
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});

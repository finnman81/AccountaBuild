import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from '../ui/AppText';
import { colors, spacing } from '../../theme';

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

type Props = {
  title: string;
  /** Plain result on the right: "3 days, 2h 10m". */
  value: string;
  /** Monday first, 1 = logged. */
  days: number[];
};

/** One habit's week as a row: name, result, seven marks. Sits inside a card. */
export default function ConsistencyStrip({ title, value, days }: Props) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${title}: ${value}`}>
      <View style={styles.line}>
        <AppText variant="rowTitle" color="primary">{title}</AppText>
        <AppText variant="cardLabel" color="secondary">{value}</AppText>
      </View>
      <View style={styles.days}>
        {days.map((on, i) => (
          <View key={i} style={styles.day}>
            <View style={[styles.mark, { backgroundColor: on ? colors.primary : colors.divider }]} />
            <AppText variant="label" color={on ? 'secondary' : 'muted'}>{DAYS[i]}</AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.md, gap: spacing.md },
  line: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  days: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, alignItems: 'center', gap: 6 },
  mark: { alignSelf: 'stretch', height: 6, borderRadius: 2 },
});

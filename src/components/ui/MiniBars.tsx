import React from 'react';
import { StyleSheet, View } from 'react-native';

import { colors } from '../../theme';

const HEIGHT = 28;

/** Seven small bars, Monday first. Today is bright, days to come are a faint base line. */
export default function MiniBars({ values, todayIndex }: { values: number[]; todayIndex: number }) {
  const max = Math.max(...values, 0);
  return (
    <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {values.map((v, i) => (
        <View
          key={i}
          style={[
            styles.bar,
            {
              height: max > 0 && v > 0 ? Math.max(4, Math.round((v / max) * HEIGHT)) : 2,
              backgroundColor: v <= 0 ? colors.divider : i === todayIndex ? colors.primary : colors.textMuted,
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: HEIGHT, marginTop: 8 },
  bar: { flex: 1, maxWidth: 8, borderRadius: 2 },
});

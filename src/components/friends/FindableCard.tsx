import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, TouchableOpacity, View } from 'react-native';

import { getFindable, setFindable, type Findable } from '../../services/friends';
import { colors, spacing } from '../../theme';
import AppText from '../ui/AppText';
import Card from '../ui/Card';
import PrimaryButton from '../ui/PrimaryButton';
import TextField from '../ui/TextField';

/** The switch that lets people with your number or email find you. Off until the member turns it on. */
export default function FindableCard() {
  const [state, setState] = useState<Findable | null>(null);
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getFindable().then((s) => { if (live) setState(s); }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);

  const save = async (on: boolean, phone?: string) => {
    const was = state;
    setBusy(true);
    setError(null);
    if (!phone) setState({ on, phoneEnd: null });
    try {
      setState(await setFindable(on, phone));
      setNumber('');
    } catch (e) {
      setState(was);
      setError(e instanceof Error ? e.message : "That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const on = state?.on === true;
  return (
    <Card>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <AppText variant="rowTitle" color="primary">Let friends find you</AppText>
          <AppText variant="rowSubtitle" color="secondary" style={styles.sub}>
            People who have your email or number see your name, photo and groups. Never the number itself.
          </AppText>
        </View>
        <Switch
          value={on}
          onValueChange={(v) => void save(v)}
          disabled={!state || busy}
          trackColor={{ false: colors.ringNotLogged, true: colors.success }}
          ios_backgroundColor={colors.ringNotLogged}
          thumbColor={colors.textPrimary}
          accessibilityLabel="Let friends find you"
        />
      </View>
      {on && state?.phoneEnd ? (
        <View style={[styles.row, styles.number]}>
          <AppText variant="rowSubtitle" color="secondary" style={{ flex: 1 }}>{`Number ending ${state.phoneEnd}`}</AppText>
          <TouchableOpacity onPress={() => void save(true)} disabled={busy} hitSlop={10} accessibilityRole="button">
            <AppText variant="cardLabel" color="primary">Remove</AppText>
          </TouchableOpacity>
        </View>
      ) : on ? (
        <View style={styles.number}>
          <TextField
            label="Your number (optional)"
            value={number}
            onChangeText={(t) => { setNumber(t); setError(null); }}
            placeholder="201 555 0123"
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            editable={!busy}
          />
          <AppText variant="rowSubtitle" color="muted" style={styles.sub}>Most friends have your number saved, not your email.</AppText>
          {number.trim() ? (
            <PrimaryButton secondary onPress={() => void save(true, number)} loading={busy} disabled={busy} style={{ marginTop: spacing.md }}>Add number</PrimaryButton>
          ) : null}
        </View>
      ) : null}
      {error ? <AppText variant="rowSubtitle" color="danger" style={{ marginTop: spacing.sm }}>{error}</AppText> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.base },
  sub: { marginTop: spacing.xs, lineHeight: 18 },
  number: { marginTop: spacing.base, paddingTop: spacing.base, borderTopWidth: 1, borderTopColor: colors.divider },
});

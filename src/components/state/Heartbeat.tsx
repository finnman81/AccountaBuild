import { useContext, useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import Constants from 'expo-constants';

import { AuthContext } from '../../store/AuthContext';
import { authPersistenceMode, db } from '../../firebase/firebase';
import { noteAlive } from '../../services/sessionDiag';
import { setErrorReporterUser, flushPendingErrors } from '../../services/errorReporter';
import { whenAppSettled } from '../../services/startupGate';
import { isSentryActive } from '../../services/sentry';

/**
 * App-health heartbeat: on open/foreground (throttled to hourly), stamp the
 * user doc with when + what they're running. Answers "is this user even able
 * to open the app, and on which build?" remotely — the exact questions we
 * couldn't answer during the Matt Mologne crash report (2026-07-16).
 * Also flushes any crash reports queued by a previous session.
 */
const THROTTLE_MS = 60 * 60 * 1000;

/**
 * The build installed on the phone. Constants.nativeBuildVersion is null on
 * SDK 54; expo-application has it, and ships in build 41+ (older builds: null).
 * The server reads this to decide who can take a silent sync push.
 */
function nativeBuildVersion(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const v = require('expo-application').nativeBuildVersion;
    if (v) return String(v);
  } catch {
    /* module not in this build */
  }
  return (Constants as any).nativeBuildVersion ?? null;
}
const LAST_BEAT_KEY = 'lastHeartbeatAt';

export default function Heartbeat() {
  const { user } = useContext(AuthContext);

  useEffect(() => {
    setErrorReporterUser(user?.uid ?? null);
    if (!user?.uid) return;
    const uid = user.uid;

    const beat = async () => {
      noteAlive();
      try {
        let updateId: string | null = null;
        try {
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          updateId = require('expo-updates').updateId ?? null;
        } catch {
          /* dev client */
        }

        // Hourly throttle — EXCEPT when the running bundle changed since the
        // last beat. OTA adoption must be visible immediately: while debugging
        // the 2026-07-20 weekly-report no-show, the stale hourly heartbeat
        // made it impossible to tell whether a device had the fix at all.
        const bundleKey = `${LAST_BEAT_KEY}:bundle:${uid}`;
        const lastBundle = await AsyncStorage.getItem(bundleKey).catch(() => null);
        const bundleChanged = (updateId ?? '') !== (lastBundle ?? '');
        const last = Number(await AsyncStorage.getItem(`${LAST_BEAT_KEY}:${uid}`).catch(() => null)) || 0;
        if (!bundleChanged && Date.now() - last < THROTTLE_MS) return;
        await AsyncStorage.setItem(`${LAST_BEAT_KEY}:${uid}`, String(Date.now())).catch(() => {});
        await AsyncStorage.setItem(bundleKey, updateId ?? '').catch(() => {});
        await setDoc(
          doc(db, 'users', uid),
          {
            appHealth: {
              lastOpenedAt: serverTimestamp(),
              platform: Platform.OS,
              osVersion: String(Platform.Version ?? ''),
              appVersion: (Constants as any).nativeAppVersion ?? (Constants.expoConfig?.version as string | undefined) ?? null,
              // nativeBuildVersion is the build ACTUALLY installed on the
              // device — expoConfig values would just echo the OTA bundle's
              // config and report the same build number for everyone.
              nativeBuild: nativeBuildVersion(),
              otaUpdateId: updateId,
              // 'memory' here means this device WILL sign the user out on
              // restart (the Android logout report, 2026-07-18).
              authPersistence: authPersistenceMode,
              // Proxy for "is this device on the Sentry-enabled build (36/vc17+)"
              // AND confirmation that Sentry actually initialized there.
              sentryActive: isSentryActive(),
            },
          },
          { merge: true },
        );
      } catch {
        /* offline — next foreground will retry */
      }
    };

    // After Home's data lands, not alongside it (startupGate).
    void whenAppSettled().then(() => {
      void beat();
      void flushPendingErrors();
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void beat();
    });
    return () => sub.remove();
  }, [user?.uid]);

  return null;
}

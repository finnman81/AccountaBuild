import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import { useFonts } from 'expo-font';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold } from '@expo-google-fonts/inter';
import { BarlowCondensed_600SemiBold, BarlowCondensed_700Bold, BarlowCondensed_800ExtraBold } from '@expo-google-fonts/barlow-condensed';
import * as SplashScreen from 'expo-splash-screen';

import AppNavigator from './src/navigation/AppNavigator';
import { AuthProvider } from './src/store/AuthContext';
import { ActiveGroupProvider } from './src/store/ActiveGroupContext';
import { NotificationProvider } from './src/components/notifications/NotificationProvider';
import HealthAutoSync from './src/components/health/HealthAutoSync';
import SafeUpdateChecker from './src/components/state/SafeUpdateChecker';
import { appTheme } from './src/theme/theme';
import { initSentry } from './src/services/sentry';
import { installErrorReporter } from './src/services/errorReporter';
import { primeProfileCache } from './src/services/profileCache';
import { primeHydrationCache } from './src/services/hydrationCache';
import Heartbeat from './src/components/state/Heartbeat';
import { launchedInBackground } from './src/services/health/backgroundHealthSync';

// Crash reporting. No-ops until a DSN is set AND a build ships the native
// module, so this is safe to carry through OTA updates in the meantime.
initSentry();
// JS-level error reporting works TODAY on all builds (no native module):
// fatal JS errors queue locally and upload to `clientErrors` on next launch.
installErrorReporter();

// Hold the native splash until the app is ready (fonts + auth + onboarding).
// AppNavigator hides it once it knows which screen to show — so the user goes
// straight splash -> Today (no bare spinner screens, no onboarding flash).
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function App() {
  // A font that fails to load must not hold the splash forever: carry on
  // with the system font.
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
    BarlowCondensed_800ExtraBold,
  });
  const loaded = fontsLoaded || fontError != null;

  // iOS launched the app with no screen (a Health change or a silent push).
  // The background sync runs by itself at module scope; mounting the screens
  // would open a dozen Firestore listeners and fight it for the few seconds
  // iOS gives. Mount when someone can see the app. The timer is a second way
  // out, in case the state change arrives before the listener is attached.
  const [onScreen, setOnScreen] = useState(!launchedInBackground);
  useEffect(() => {
    if (onScreen) return;
    const check = () => {
      if (AppState.currentState !== 'background') setOnScreen(true);
    };
    const sub = AppState.addEventListener('change', check);
    const timer = setInterval(check, 400);
    check();
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [onScreen]);

  // Load the disk caches into memory BEFORE first render so screens paint
  // last-known data synchronously (the whole point of cache-then-network —
  // an async read after mount can't help the first paint). Runs in parallel
  // with fonts, under the same held splash, so it adds no visible wait.
  const [cacheReady, setCacheReady] = useState(false);
  useEffect(() => {
    Promise.all([primeProfileCache(), primeHydrationCache()]).finally(() => setCacheReady(true));
  }, []);

  // Keep the native splash up while fonts + caches load (return null, not a spinner).
  if (!loaded || !cacheReady || !onScreen) return null;

  return (
    <AuthProvider>
      <ActiveGroupProvider>
        <NotificationProvider>
          <PaperProvider theme={appTheme}>
            <AppNavigator />
            <HealthAutoSync />
            <SafeUpdateChecker />
            <Heartbeat />
            <StatusBar style="light" />
          </PaperProvider>
        </NotificationProvider>
      </ActiveGroupProvider>
    </AuthProvider>
  );
}

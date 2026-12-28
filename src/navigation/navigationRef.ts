import { createNavigationContainerRef } from '@react-navigation/native';

import type { RootStackParamList } from './types';

/** Root nav ref so non-screen code (push notification handlers) can navigate. */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

// A deep-link request that arrives before NavigationContainer has mounted
// (e.g. app cold-started by tapping a push) is queued here and flushed once
// the container reports ready via AppNavigator's onReady.
let pending: (() => void) | null = null;

function runOrQueue(action: () => void) {
  if (navigationRef.isReady()) action();
  else pending = action;
}

export function flushPendingNavigation() {
  if (!pending) return;
  const action = pending;
  pending = null;
  action();
}

/** Deep-link to the Activity feed (used by cheer/nudge push taps). */
export function navigateToActivity() {
  runOrQueue(() => {
    navigationRef.navigate('MainTabs', { screen: 'HomeTab', params: { screen: 'Activity' } } as any);
  });
}

/** Deep-link to a group's chat (used by chat/team-activity push taps). */
export function navigateToGroupChat(groupId: string) {
  runOrQueue(() => {
    navigationRef.navigate('MainTabs', { screen: 'HomeTab', params: { screen: 'GroupChat', params: { groupId } } } as any);
  });
}

/** Deep-link to the join screen with a code from an invite link. */
export function navigateToJoinGroup(joinCode: string) {
  runOrQueue(() => {
    navigationRef.navigate('MainTabs', { screen: 'GroupsTab', params: { screen: 'JoinGroup', params: { joinCode } } } as any);
  });
}

/** Deep-link to a group's page (a join request, or a yes to yours). */
export function navigateToGroupInfo(groupId: string) {
  runOrQueue(() => {
    navigationRef.navigate('MainTabs', { screen: 'GroupsTab', params: { screen: 'GroupInfo', params: { groupId }, initial: false } } as any);
  });
}

/** Open the weekly report (auto-open launcher + recap banner). Queues until
 * the container is ready — a component-hook navigate that fires on the first
 * Firestore snapshot can silently no-op during startup. */
export function navigateToWeekReview(weekId?: string) {
  runOrQueue(() => {
    navigationRef.navigate('WeekReview', { weekId } as any);
  });
}

/** Open "Your 2026" (Today card, push tap). Root-level modal. */
export function navigateToYearRecap(year: number) {
  runOrQueue(() => {
    navigationRef.navigate('YearRecap', { year } as any);
  });
}

/** Open the January 4 flow. Root-level modal. */
export function navigateToNewYear(params: RootStackParamList['NewYear']) {
  runOrQueue(() => {
    navigationRef.navigate('NewYear', params);
  });
}

/** Open the weight goal flow (the "goal ran out of time" push tap). Root-level modal. */
export function navigateToGoals() {
  runOrQueue(() => {
    navigationRef.navigate('WeightGoal' as any);
  });
}

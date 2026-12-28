import React, { useContext, useMemo, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { TouchableOpacity, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Icon, useTheme } from 'react-native-paper';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';

import type {
  GroupsStackParamList,
  HomeStackParamList,
  ProfileStackParamList,
  ProgressStackParamList,
  RootStackParamList,
  TabsParamList,
} from './types';

import GroupChatScreen from '../screens/GroupChatScreen';
import ViewPhotosScreen from '../screens/ViewPhotosScreen';
import IssuesScreen from '../screens/IssuesScreen';
import GroupSettingsScreen from '../screens/GroupSettingsScreen';
import GroupListScreen from '../screens/GroupListScreen';
import GroupInfoScreen from '../screens/GroupInfoScreen';
import ChallengeScreen from '../screens/ChallengeScreen';
import CreateGroupScreen from '../screens/CreateGroupScreen';
import JoinGroupScreen from '../screens/JoinGroupScreen';
import FindFriendsScreen from '../screens/FindFriendsScreen';
import ProfileScreen from '../screens/ProfileScreen';
import SettingsScreen from '../screens/SettingsScreen';
import RankChangeWatcher from '../components/mmr/RankChangeWatcher';
import FpGainOverlay from '../components/mmr/FpGainOverlay';
import FirstLogCelebration from '../components/mmr/FirstLogCelebration';
import StreakCelebration from '../components/mmr/StreakCelebration';
import MmrLiveSettler from '../components/mmr/MmrLiveSettler';
import StreakMirror from '../components/state/StreakMirror';
import WhatsNewModal from '../components/today/WhatsNewModal';
import BadgeCelebrationWatcher from '../components/mmr/BadgeCelebrationWatcher';
import WeekReviewLauncher from '../components/mmr/WeekReviewLauncher';
import PushRegistrar from '../components/system/PushRegistrar';
import SeasonHistoryScreen from '../screens/SeasonHistoryScreen';
import MMRHistoryScreen from '../screens/MMRHistoryScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import HealthSettingsScreen from '../screens/HealthSettingsScreen';
import BlockedUsersScreen from '../screens/BlockedUsersScreen';
import HibernationScreen from '../screens/HibernationScreen';
import VacationScreen from '../screens/VacationScreen';
import LegalScreen from '../screens/LegalScreen';
import ProgressScreen from '../screens/ProgressScreen';
import HistoryScreen from '../screens/HistoryScreen';
import MyStatsScreen from '../screens/MyStatsScreen';
import HomeScreen from '../screens/HomeScreen';
import LeaderboardScreen from '../screens/LeaderboardScreen';
import { colors } from '../theme/colors';
import { inter } from '../theme/fonts';
import HomeTodayScreen from '../screens/HomeTodayScreen';
import { appHeader } from '../components/ui/AppHeader';
import ActivityScreen from '../screens/ActivityScreen';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { AuthContext } from '../store/AuthContext';
import { useNewYearHold } from '../hooks/useNewYear';

const Tab = createBottomTabNavigator<TabsParamList>();
const HomeStack = createNativeStackNavigator<HomeStackParamList>();
const GroupsStack = createNativeStackNavigator<GroupsStackParamList>();
const ProgressStack = createNativeStackNavigator<ProgressStackParamList>();
const ProfileStack = createNativeStackNavigator<ProfileStackParamList>();

function HomeStackNavigator() {
  // Cold start: with a cached group, open straight on Today. Going through
  // Home first painted a blank frame and then animated Today in. Read once:
  // initialRouteName only matters at mount.
  const { activeGroupId } = useActiveGroup();
  const [initialRoute] = useState<'Home' | 'Today'>(() => (activeGroupId ? 'Today' : 'Home'));
  return (
    <HomeStack.Navigator screenOptions={{ header: appHeader }} initialRouteName={initialRoute}>
      <HomeStack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
      <HomeStack.Screen name="Today" component={HomeTodayScreen} options={{ headerShown: false, animation: 'none' }} />
      <HomeStack.Screen name="Activity" component={ActivityScreen} options={{ headerShown: false }} />
      <HomeStack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Notifications' }} />
      <HomeStack.Screen name="Challenge" component={ChallengeScreen} options={{ headerShown: false }} />
      <HomeStack.Screen name="Leaderboard" component={LeaderboardScreen} options={{ headerShown: false }} />
      <HomeStack.Screen name="GroupChat" component={GroupChatScreen} options={{ title: 'Chat' }} />
      <HomeStack.Screen name="ViewPhotos" component={ViewPhotosScreen} options={{ title: 'Photos' }} />
      <HomeStack.Screen name="Issues" component={IssuesScreen} options={{ title: 'Issues & suggestions' }} />
      <HomeStack.Screen name="GroupSettings" component={GroupSettingsScreen} options={{ headerShown: false }} />
    </HomeStack.Navigator>
  );
}

function GroupsStackNavigator() {
  return (
    <GroupsStack.Navigator screenOptions={{ header: appHeader }}>
      <GroupsStack.Screen name="GroupList" component={GroupListScreen} options={{ headerShown: false }} />
      <GroupsStack.Screen name="CreateGroup" component={CreateGroupScreen} options={{ title: 'Create group' }} />
      <GroupsStack.Screen name="JoinGroup" component={JoinGroupScreen} options={{ title: 'Join group' }} />
      <GroupsStack.Screen name="FindFriends" component={FindFriendsScreen} options={{ headerShown: false }} />
      <GroupsStack.Screen name="GroupInfo" component={GroupInfoScreen} options={{ headerShown: false }} />
      <GroupsStack.Screen name="Challenge" component={ChallengeScreen} options={{ headerShown: false }} />
      <GroupsStack.Screen name="GroupChat" component={GroupChatScreen} options={{ title: 'Chat' }} />
      <GroupsStack.Screen name="ViewPhotos" component={ViewPhotosScreen} options={{ title: 'Photos' }} />
      <GroupsStack.Screen name="Leaderboard" component={LeaderboardScreen} options={{ headerShown: false }} />
      <GroupsStack.Screen name="Issues" component={IssuesScreen} options={{ title: 'Issues & suggestions' }} />
      <GroupsStack.Screen name="GroupSettings" component={GroupSettingsScreen} options={{ headerShown: false }} />
    </GroupsStack.Navigator>
  );
}

function ProgressStackNavigator() {
  return (
    <ProgressStack.Navigator screenOptions={{ header: appHeader }}>
      <ProgressStack.Screen name="Progress" component={ProgressScreen} options={{ title: 'Progress' }} />
      <ProgressStack.Screen name="History" component={HistoryScreen} options={{ headerShown: false }} />
      <ProgressStack.Screen name="MyStats" component={MyStatsScreen} options={{ headerShown: false }} />
    </ProgressStack.Navigator>
  );
}

function ProfileStackNavigator() {
  return (
    <ProfileStack.Navigator screenOptions={{ header: appHeader }}>
      <ProfileStack.Screen name="Profile" component={ProfileScreen} options={{ headerShown: false }} />
      <ProfileStack.Screen name="Settings" component={SettingsScreen} options={{ headerShown: false }} />
      <ProfileStack.Screen name="SeasonHistory" component={SeasonHistoryScreen} options={{ title: 'Season history' }} />
      <ProfileStack.Screen name="MMRHistory" component={MMRHistoryScreen} options={{ title: 'FP history' }} />
      <ProfileStack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Notifications' }} />
      <ProfileStack.Screen name="HealthSettings" component={HealthSettingsScreen} options={{ title: 'Health & Fitness' }} />
      <ProfileStack.Screen name="BlockedUsers" component={BlockedUsersScreen} options={{ headerShown: false }} />
      <ProfileStack.Screen name="FindFriends" component={FindFriendsScreen} options={{ headerShown: false }} />
      <ProfileStack.Screen name="Hibernation" component={HibernationScreen} options={{ title: 'Hibernation' }} />
      <ProfileStack.Screen name="Vacation" component={VacationScreen} options={{ title: 'Vacation' }} />
      <ProfileStack.Screen name="Legal" component={LegalScreen} options={{ headerShown: false }} />
    </ProfileStack.Navigator>
  );
}

function LogPlaceholder() {
  return <View />;
}

export default function TabsNavigator() {
  const theme = useTheme();
  const { user } = useContext(AuthContext);
  // On Jan 4 the welcome back comes first; the news and the weekly report wait for it.
  const newYear = useNewYearHold(user?.uid);
  const rootNav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const tabBarStyle = useMemo(
    () => ({
      backgroundColor: colors.tabBar,
      borderTopColor: colors.divider,
    }),
    [],
  );

  return (
    <>
      <Tab.Navigator
        screenListeners={{
          tabPress: () => void Haptics.selectionAsync().catch(() => {}),
        }}
        screenOptions={{
          headerShown: false,
          // 'shift': a short slide + fade between tabs instead of a hard cut.
          // freezeOnBlur: hidden tabs stop re-rendering (their listeners keep
          // data current) so Home stays smooth while Progress updates behind it.
          animation: 'shift',
          freezeOnBlur: true,
          tabBarStyle,
          tabBarActiveTintColor: theme.colors.primary,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarLabelStyle: { fontFamily: inter.semibold },
        }}
      >
        <Tab.Screen
          name="HomeTab"
          component={HomeStackNavigator}
          options={{
            title: 'Home',
            tabBarIcon: ({ color, size }) => <Icon source="home-variant" color={color} size={size} />,
          }}
        />

        <Tab.Screen
          name="ProgressTab"
          component={ProgressStackNavigator}
          options={{
            title: 'Progress',
            tabBarIcon: ({ color, size }) => <Icon source="chart-line" color={color} size={size} />,
          }}
        />

        <Tab.Screen
          name="LogTab"
          component={LogPlaceholder}
          options={{
            title: '',
            tabBarIcon: ({ color, size }) => <Icon source="plus" color={color} size={size} />,
            tabBarButton: (props) => (
              <TouchableOpacity
                {...(props as any)}
                accessibilityRole="button"
                accessibilityLabel="Log"
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                  rootNav.navigate('LogComposer');
                }}
                style={{
                  marginTop: -18,
                  width: 64,
                  height: 64,
                  borderRadius: 18,
                  backgroundColor: theme.colors.primary,
                  justifyContent: 'center',
                  alignItems: 'center',
                  shadowColor: '#000',
                  shadowOpacity: 0.15,
                  shadowRadius: 8,
                  elevation: 2,
                }}
              >
                <Icon source="plus" color={theme.colors.onPrimary} size={26} />
              </TouchableOpacity>
            ),
          }}
          listeners={{
            tabPress: (e) => {
              e.preventDefault();
              rootNav.navigate('LogComposer');
            },
          }}
        />

        <Tab.Screen
          name="GroupsTab"
          component={GroupsStackNavigator}
          options={{
            title: 'Groups',
            tabBarIcon: ({ color, size }) => <Icon source="account-group" color={color} size={size} />,
          }}
        />

        <Tab.Screen
          name="ProfileTab"
          component={ProfileStackNavigator}
          options={{
            title: 'Profile',
            tabBarIcon: ({ color, size }) => <Icon source="account" color={color} size={size} />,
          }}
        />
      </Tab.Navigator>
      <RankChangeWatcher />
      <FpGainOverlay />
      <FirstLogCelebration />
      <StreakCelebration />
      <MmrLiveSettler />
      <StreakMirror />
      {newYear ? null : <WhatsNewModal />}
      <BadgeCelebrationWatcher />
      {newYear ? null : <WeekReviewLauncher />}
      <PushRegistrar />
    </>
  );
}


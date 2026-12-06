import 'react-native-gesture-handler';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { StyleSheet, Text, View, Alert, Pressable, TextInput, ScrollView, Platform, Modal, Dimensions, useWindowDimensions, Keyboard, KeyboardAvoidingView, AppState, Image, Linking, BackHandler, LayoutAnimation, UIManager } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'react-native';
import * as NavigationBar from 'expo-navigation-bar';
import * as DocumentPicker from 'expo-document-picker';
import * as Crypto from 'expo-crypto';
import { Feather } from '@expo/vector-icons';
import { Collection, FOLDER_COLORS } from './src/types';
import { AppNav } from './src/components/AppNav';
import { useLayout } from './src/hooks/useLayout';
import { FolderColorModal } from './src/components/FolderColorModal';
import { SettingsProvider, useSettings, ThemePalette, THEMES } from './src/context/SettingsContext';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { SettingsSidebar, SettingsPane } from './src/components/SettingsSidebar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ReviewerScreen } from './src/screens/ReviewerScreen';
import { SearchScreen } from './src/screens/SearchScreen';
import { AlertsScreen, AlertItem } from './src/screens/AlertsScreen';
import { TokensScreen } from './src/screens/TokensScreen';
import { InboxScreen } from './src/screens/InboxScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import { UsageDetailScreen } from './src/screens/UsageDetailScreen';
import { StreakDetailScreen } from './src/screens/StreakDetailScreen';
import { AdminDashboardScreen } from './src/screens/AdminDashboardScreen';
import { AdminUsersScreen } from './src/screens/AdminUsersScreen';
import { AdminNotifyScreen } from './src/screens/AdminNotifyScreen';
import { AdminAIUsageScreen } from './src/screens/AdminAIUsageScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { CardlySplash } from './src/components/CardlySplash';
import { ProfileScreen } from './src/screens/ProfileScreen';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { useStreak } from './src/hooks/useStreak';
import { supabase } from './src/lib/supabase';
import { Session } from '@supabase/supabase-js';
import { useFonts, ArchivoBlack_400Regular } from '@expo-google-fonts/archivo-black';
import { UploadProgressModal } from './src/components/UploadProgressModal';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { useWorkspace } from './src/hooks/useWorkspace';
import { useAlerts } from './src/hooks/useAlerts';
import { logger } from './src/utils/logger';
import { checkForAppUpdate } from './src/utils/updateChecker';
import {
  setupNotificationChannels,
  showIncomingMessageNotification,
  syncStudyReminders,
} from './src/utils/notifications';
import {
  saveWidgetCredits,
  syncWidgetFlashcardsFromCache,
} from './src/widgets/widgetStorage';
import * as Notifications from 'expo-notifications';



const formatSize = (bytes?: number) => {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const LAST_ACTIVE_KEY = 'cardly_last_active_at';
const INACTIVITY_LIMIT_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isAuthLoaded, setIsAuthLoaded] = useState(false);
  const [showAppSplash, setShowAppSplash] = useState(true);
  useFonts({ ArchivoBlack_400Regular });

  useEffect(() => {
    let isMounted = true;

    const verifyAndRefreshSession = async () => {
      const { data: { session: currentSession } } = await supabase.auth.getSession();
      if (!isMounted) return;

      if (!currentSession) {
        setSession(null);
        setIsAuthLoaded(true);
        return;
      }

      // Check 7-day inactivity expiry
      const rawLastActive = await AsyncStorage.getItem(LAST_ACTIVE_KEY);
      const lastActive = rawLastActive ? Number(rawLastActive) : 0;
      if (lastActive > 0 && Date.now() - lastActive > INACTIVITY_LIMIT_MS) {
        await supabase.auth.signOut();
        await AsyncStorage.removeItem(LAST_ACTIVE_KEY);
        if (isMounted) {
          setSession(null);
          setIsAuthLoaded(true);
        }
        return;
      }

      await AsyncStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
      if (isMounted) {
        setSession(currentSession);
        setIsAuthLoaded(true);
      }

      // Proactively refresh token on every app open / foreground
      try {
        const { data: refreshed, error } = await supabase.auth.refreshSession();
        if (error) {
          // Only sign out if the refresh token itself is rejected (not on offline network errors)
          if (error.status && error.status >= 400 && error.status < 500) {
            await supabase.auth.signOut();
            await AsyncStorage.removeItem(LAST_ACTIVE_KEY);
            if (isMounted) setSession(null);
          }
        } else if (refreshed.session && isMounted) {
          setSession(refreshed.session);
          await AsyncStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
        }
      } catch {
        // Offline — keep cached session until network returns
      }
    };

    void verifyAndRefreshSession();
    supabase.auth.startAutoRefresh();

    if (Platform.OS === 'android') {
      NavigationBar.setStyle('dark');
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;
      setSession(nextSession);
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        void AsyncStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
      } else if (event === 'SIGNED_OUT') {
        void AsyncStorage.removeItem(LAST_ACTIVE_KEY);
      }
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        supabase.auth.startAutoRefresh();
        void verifyAndRefreshSession();
      } else {
        supabase.auth.stopAutoRefresh();
        void AsyncStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      appStateSub.remove();
      supabase.auth.stopAutoRefresh();
    };
  }, []);

  if (!isAuthLoaded) {
    return <View style={{ flex: 1, backgroundColor: '#FFFDF9' }} />;
  }

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <SystemNavGuard>
            <SettingsProvider>
              {session ? <MainApp session={session} /> : <LoginScreen onLogin={() => {}} skipSplash />}
              {showAppSplash && <CardlySplash theme={THEMES[0]} onDone={() => setShowAppSplash(false)} />}
            </SettingsProvider>
          </SystemNavGuard>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

function SystemNavGuard({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isAndroid = Platform.OS === 'android';
  const isLandscape = width > height;

  useEffect(() => {
    if (isAndroid && UIManager.setLayoutAnimationEnabledExperimental) {
      UIManager.setLayoutAnimationEnabledExperimental(true);
    }
  }, [isAndroid]);

  useEffect(() => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    StatusBar.setHidden(isLandscape, 'fade');
    if (isAndroid) {
      void NavigationBar.setVisibilityAsync(isLandscape ? 'hidden' : 'visible').catch(() => {});
    }
  }, [isLandscape, isAndroid]);

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: '#000000',
        paddingBottom: isAndroid && !isLandscape ? insets.bottom : 0,
        paddingLeft: isAndroid && !isLandscape ? insets.left : 0,
        paddingRight: isAndroid && !isLandscape ? insets.right : 0,
      }}
    >
      {children}
    </View>
  );
}

function MainApp({ session }: { session: Session }) {
  const { width: winW, height: winH } = useWindowDimensions();
  const isLandscape = winW > winH;
  // Screens & Navigation
  // Screens & Navigation
  const [screen, setScreen] = useState<'HOME' | 'FOLDER' | 'REVIEWER' | 'PROFILE' | 'INBOX' | 'SETTINGS' | 'ALERTS' | 'TOKENS' | 'SEARCH' | 'USAGE_DETAIL' | 'STREAK_DETAIL' | 'ADMIN_DASHBOARD' | 'ADMIN_USERS' | 'ADMIN_NOTIFY' | 'ADMIN_AI_USAGE'>('HOME');
  const [currentTab, setCurrentTab] = useState<'home'|'search'|'profile'|'bell'|'mail'|'tokens'>('home');
  const [isAdmin, setIsAdmin] = useState(false);
  const streakData = useStreak();

  // Data State (extracted to useWorkspace)
  const {
    folders,
    setFolders,
    filesByFolder,
    setFilesByFolder,
    isUploading,
    isPullingCloud,
    uploadProgress,
    pickDocument: pickWorkspaceDocument,
    pullCloudFiles,
  } = useWorkspace(session);
  const [folderNavStack, setFolderNavStack] = useState<Collection[]>([]);
  const activeFolder = folderNavStack[folderNavStack.length - 1] || null;

  // Selection Mode State
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);

  // Persistence Hooks
  useEffect(() => {
    if (!session) return;
    const setupAuth = async () => {
      // Check admin status (and ensure profile row exists after DB resets)
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, is_admin, avatar_url, credits')
        .eq('id', session.user.id)
        .maybeSingle();

      const avatarUrl =
        session.user.user_metadata?.avatar_url ??
        session.user.user_metadata?.picture ??
        null;

      if (!profile) {
        const fallbackUsername =
          (session.user.email ? session.user.email.split('@')[0] : 'user') + '_' + session.user.id.slice(0, 6);
        const displayName =
          session.user.user_metadata?.full_name ?? session.user.user_metadata?.name ?? fallbackUsername;
        await supabase.from('profiles').upsert(
          {
            id: session.user.id,
            username: fallbackUsername,
            display_name: displayName,
            avatar_url: avatarUrl,
          },
          { onConflict: 'id', ignoreDuplicates: true }
        );
      } else if (avatarUrl && profile.avatar_url !== avatarUrl) {
        await supabase
          .from('profiles')
          .update({ avatar_url: avatarUrl })
          .eq('id', session.user.id);
      }
      
      setIsAdmin(profile?.role === 'admin' || profile?.is_admin === true);
      void saveWidgetCredits({
        creditsCents: typeof profile?.credits === 'number' ? profile.credits : (session.user.is_anonymous ? 100 : 1000),
        dailyCapCents: session.user.is_anonymous ? 100 : 1000,
        isGuest: Boolean(session.user.is_anonymous),
      });
      void syncWidgetFlashcardsFromCache();
      registerForPushNotifications(session.user.id);
    };
    setupAuth();

    async function registerForPushNotifications(userId: string) {
      if (Constants.appOwnership === 'expo') {
        logger.log("Push notifications not supported in Expo Go");
        return;
      }
      
      if (!Device.isDevice) return;
      
      try {
        const Notifications = require('expo-notifications');
        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;
        if (existingStatus !== 'granted') {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }
        if (finalStatus !== 'granted') return;
        
        const token = await Notifications.getExpoPushTokenAsync({ 
          projectId: 'c7d40216-5fcd-4d6f-a4df-090defbf5b7f' 
        });
        
        await supabase.from('push_tokens').upsert({
          user_id: userId,
          token: token.data,
          platform: Platform.OS,
        });
      } catch (error) {
        logger.error("Error registering for push notifications:", error);
      }
    }
  }, [session]);
  
  // Modals & Sidebars
  const [isAddFolderModalOpen, setIsAddFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderDesc, setNewFolderDesc] = useState('');
  const [folderError, setFolderError] = useState('');
  
  // Folder Options Modal
  const [isFolderOptionsOpen, setIsFolderOptionsOpen] = useState(false);
  const [folderToEdit, setFolderToEdit] = useState<Collection | null>(null);
  const [isColorModalOpen, setIsColorModalOpen] = useState(false);
  const [isRenamingFolder, setIsRenamingFolder] = useState(false);
  const [renameFolderInput, setRenameFolderInput] = useState('');
  
  // File Options Modal
  const [isFileOptionsOpen, setIsFileOptionsOpen] = useState(false);
  const [fileToEdit, setFileToEdit] = useState<any>(null);
  const [isFolderFabOpen, setIsFolderFabOpen] = useState(false);
  
  // Search & Sort State
  const [searchQuery, setSearchQuery] = useState('');
  const [sortType, setSortType] = useState<'A-Z' | 'Z-A' | 'Newest' | 'Oldest'>('Newest');
  const [isSortModalOpen, setIsSortModalOpen] = useState(false);
  
  // User Profile
  const [userProfilePic, setUserProfilePic] = useState<string | null>(null);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  // Active File for Reviewer
  const [activeFile, setActiveFile] = useState<any>(null);
  
  // Active Chat State
  const [activeChat, setActiveChat] = useState<{ id: string; otherUser: any } | null>(null);

  // Alerts State (extracted to useAlerts)
  const {
    alerts,
    setAlerts,
    removeAlert,
    markAlertAsRead,
    markAllAlertsAsRead,
    clearAllAlerts,
  } = useAlerts();

  const [pendingFriendRequests, setPendingFriendRequests] = useState(0);
  const [unreadInboxCount, setUnreadInboxCount] = useState(0);
  const activeChatRef = useRef(activeChat);
  activeChatRef.current = activeChat;

  const refreshPendingFriendRequests = useCallback(async () => {
    const uid = session?.user?.id;
    if (!uid || session?.user?.is_anonymous) {
      setPendingFriendRequests(0);
      return;
    }
    const { count } = await supabase
      .from('friend_requests')
      .select('*', { count: 'exact', head: true })
      .eq('receiver_id', uid)
      .eq('status', 'pending');
    setPendingFriendRequests(count ?? 0);
  }, [session?.user?.id, session?.user?.is_anonymous]);

  const refreshUnreadInbox = useCallback(async () => {
    const uid = session?.user?.id;
    if (!uid || session?.user?.is_anonymous) {
      setUnreadInboxCount(0);
      return;
    }
    try {
      const { data: msgs } = await supabase
        .from('messages')
        .select('conversation_id, created_at')
        .neq('sender_id', uid)
        .order('created_at', { ascending: false })
        .limit(100);

      const latestByConv = new Map<string, string>();
      for (const m of msgs ?? []) {
        if (m.conversation_id && !latestByConv.has(m.conversation_id)) {
          latestByConv.set(m.conversation_id, m.created_at);
        }
      }

      if (latestByConv.size === 0) {
        setUnreadInboxCount(0);
        return;
      }

      const checks = await Promise.all(
        Array.from(latestByConv.entries()).map(async ([cid, lastAt]) => {
          const seenAt = await AsyncStorage.getItem(`cardly_conv_seen_${uid}_${cid}`);
          return !seenAt || lastAt > seenAt;
        })
      );
      setUnreadInboxCount(checks.filter(Boolean).length);
    } catch {
      // Non-blocking badge refresh
    }
  }, [session?.user?.id, session?.user?.is_anonymous]);

  useEffect(() => {
    void refreshPendingFriendRequests();
    void refreshUnreadInbox();
    const uid = session?.user?.id;
    if (!uid || session?.user?.is_anonymous) return;

    const channel = supabase
      .channel(`friend_reqs:${uid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friend_requests', filter: `receiver_id=eq.${uid}` },
        () => {
          void refreshPendingFriendRequests();
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const msg = payload.new as any;
          if (msg?.sender_id && msg.sender_id !== uid) {
            if (activeChatRef.current?.id === msg.conversation_id) {
              void AsyncStorage.setItem(
                `cardly_conv_seen_${uid}_${msg.conversation_id}`,
                new Date().toISOString()
              ).then(() => refreshUnreadInbox());
            } else {
              void refreshUnreadInbox();
              if (pushEnabledRef.current) {
                void showIncomingMessageNotification({
                  senderId: msg.sender_id,
                  conversationId: msg.conversation_id,
                  content: msg.content,
                  attachmentType: msg.attachment_type,
                  folderTitle: msg.attachment_payload?.folderTitle,
                });
              }
            }
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id, session?.user?.is_anonymous, refreshPendingFriendRequests, refreshUnreadInbox]);

  useEffect(() => {
    const uid = session?.user?.id;
    if (activeChat?.id && uid && !session?.user?.is_anonymous) {
      void AsyncStorage.setItem(
        `cardly_conv_seen_${uid}_${activeChat.id}`,
        new Date().toISOString()
      ).then(() => refreshUnreadInbox());
    }
  }, [activeChat?.id, session?.user?.id, session?.user?.is_anonymous, refreshUnreadInbox]);

  useEffect(() => {
    void setupNotificationChannels();
    void checkForAppUpdate((updateAlert) => {
      setAlerts((prev) =>
        prev.some((a) => a.id === updateAlert.id) ? prev : [updateAlert, ...prev]
      );
    });

    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener(async (response) => {
      const data = response?.notification?.request?.content?.data as any;
      if (data?.type === 'message' && data?.conversationId && data?.senderId) {
        let otherUser: any = { id: data.senderId, display_name: null, username: null };
        try {
          const { data: profiles } = await supabase.rpc('get_public_profiles', {
            p_ids: [data.senderId],
          });
          if (Array.isArray(profiles) && profiles[0]) {
            otherUser = profiles[0];
          }
        } catch {
          // Fallback to id-only stub
        }
        setScreen('INBOX');
        setCurrentTab('mail');
        setActiveChat({ id: data.conversationId, otherUser });
        return;
      }
      if (data?.type === 'review_reminder' || data?.type === 'streak_reminder') {
        setScreen('HOME');
        setCurrentTab('home');
        return;
      }
      const url = data?.url;
      if (typeof url === 'string' && url.startsWith('https://')) {
        void Linking.openURL(url);
      }
    });
    return () => sub.remove();
  }, [setAlerts]);

  const {
    width: windowWidth,
    insets,
    navMode,
    railWidth,
    columns: numColumns,
    contentMax,
    headingSize,
  } = useLayout();
  const { 
    currentTheme, syncEnabledFolders, toggleFolderSync,
    notificationPrefs,
    isGlobalPomodoroActive, setIsGlobalPomodoroActive,
    globalPomodoroTimeLeft, setGlobalPomodoroTimeLeft,
    globalPomodoroMode, setGlobalPomodoroMode
  } = useSettings();
  const pushEnabledRef = useRef(notificationPrefs.pushEnabled);
  pushEnabledRef.current = notificationPrefs.pushEnabled;

  useEffect(() => {
    void syncStudyReminders({
      streakCount: streakData?.streakCount ?? 0,
      enabled: notificationPrefs.dailyReminders,
    });
  }, [streakData?.streakCount, notificationPrefs.dailyReminders]);
  const styles = React.useMemo(() => getStyles(currentTheme), [currentTheme]);

  // Global Pomodoro Ticker
  useEffect(() => {
    let interval: ReturnType<typeof setTimeout>;
    if (isGlobalPomodoroActive && globalPomodoroMode !== 'off' && screen === 'REVIEWER') {
      interval = setInterval(() => {
        setGlobalPomodoroTimeLeft(prev => {
          if (prev <= 1) {
            if (globalPomodoroMode === 'focus') {
               setGlobalPomodoroMode('break');
               return 5 * 60;
            } else {
               setGlobalPomodoroMode('off');
               setIsGlobalPomodoroActive(false);
               return 0;
            }
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isGlobalPomodoroActive, globalPomodoroMode, screen, setGlobalPomodoroTimeLeft, setGlobalPomodoroMode, setIsGlobalPomodoroActive]);

  useEffect(() => {
    if (screen !== 'REVIEWER' && isGlobalPomodoroActive) {
      setGlobalPomodoroMode('off');
      setIsGlobalPomodoroActive(false);
      setGlobalPomodoroTimeLeft(25 * 60);
    }
  }, [screen, isGlobalPomodoroActive, setGlobalPomodoroMode, setIsGlobalPomodoroActive, setGlobalPomodoroTimeLeft]);
  const NAV_SCREENS = ['HOME', 'PROFILE', 'INBOX', 'ALERTS', 'TOKENS', 'SEARCH'];
  const showsNav =
    navMode !== 'bottom'
      ? NAV_SCREENS.includes(screen)
      : NAV_SCREENS.includes(screen) &&
        !isKeyboardVisible &&
        !(screen === 'INBOX' && activeChat);

  const containerWidth = Math.min(windowWidth, 1200);
  let availableWidth = Math.min(windowWidth, contentMax) - Math.max(insets.left, 0) - Math.max(insets.right, 0);
  if (showsNav && navMode !== 'bottom') {
    availableWidth -= railWidth;
  }
  availableWidth -= 40; // MainApp container padding (20 on each side)

  const gap = 15;
  const cardWidth = availableWidth > 0 ? Math.max(1, Math.floor((availableWidth - gap * (numColumns - 1)) / numColumns) - 1) : `${100 / numColumns - 2}%`;

  const processedFolders = useMemo(() => {
    let result = folders.filter(f => f.title.toLowerCase().includes(searchQuery.toLowerCase()) && !f.parentId);
    result.sort((a, b) => {
      if (sortType === 'A-Z') return a.title.localeCompare(b.title);
      if (sortType === 'Z-A') return b.title.localeCompare(a.title);
      if (sortType === 'Newest') return Number(b.id) - Number(a.id);
      if (sortType === 'Oldest') return Number(a.id) - Number(b.id);
      return 0;
    });
    return result;
  }, [folders, searchQuery, sortType]);



  // Settings Sidebar Animation State
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activeSettingsPane, setActiveSettingsPane] = useState<SettingsPane | null>(null);

  const pickDocument = () => pickWorkspaceDocument(activeFolder?.id ?? null);

  const handleAddFolder = () => {
    if (!newFolderName.trim()) {
      setFolderError('Folder name cannot be empty.');
      return;
    }
    const randomColor = FOLDER_COLORS[folders.length % FOLDER_COLORS.length];
    
    const newFolder: Collection = {
      id: Crypto.randomUUID(),
      title: newFolderName,
      description: newFolderDesc,
      icon: 'folder',
      color: randomColor.color,
      tabColor: randomColor.tabColor,
      parentId: (activeFolder && !activeFolder.parentId) ? activeFolder.id : undefined,
    };
    
    setFolders([...folders, newFolder]);
    setIsAddFolderModalOpen(false);
    setNewFolderName('');
    setNewFolderDesc('');
    setFolderError('');
  };
  
  const handleDeleteFolder = () => {
    if (!folderToEdit) return;
    const target = folderToEdit;
    Alert.alert(
      'Delete Folder?',
      `Delete "${target.title}" and all files inside it?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            setFolders((prev) => prev.filter((f) => f.id !== target.id));
            setFilesByFolder((prev) => {
              const next = { ...prev };
              delete next[target.id];
              return next;
            });
            setIsFolderOptionsOpen(false);
            setIsRenamingFolder(false);
            setFolderToEdit(null);
          },
        },
      ]
    );
  };

  const handleRenameFolder = () => {
    const trimmed = renameFolderInput.trim();
    if (!folderToEdit || !trimmed) return;
    setFolders((prev) =>
      prev.map((f) => (f.id === folderToEdit.id ? { ...f, title: trimmed } : f))
    );
    setFolderToEdit((prev) => (prev ? { ...prev, title: trimmed } : prev));
    setIsRenamingFolder(false);
  };
  
  const handleChangeFolderColor = () => {
    if (folderToEdit) {
      setIsFolderOptionsOpen(false);
      setIsColorModalOpen(true);
    }
  };

  const openFolder = (folder: Collection) => {
    if (folder.parentId) {
      setFolderNavStack(prev => [...prev, folder]);
    } else {
      setFolderNavStack([folder]);
    }
    setScreen('FOLDER');
  };
  
  const navToHome = () => {
    setScreen('HOME');
    setCurrentTab('home');
  };

  const navToProfile = () => {
    setScreen('PROFILE');
    setCurrentTab('profile');
  };

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const onBackPress = () => {
      if (isAddFolderModalOpen) { setIsAddFolderModalOpen(false); return true; }
      if (isSortModalOpen) { setIsSortModalOpen(false); return true; }
      if (isColorModalOpen) { setIsColorModalOpen(false); return true; }
      if (isFolderOptionsOpen) {
        setIsFolderOptionsOpen(false);
        setIsRenamingFolder(false);
        return true;
      }
      if (isFileOptionsOpen) { setIsFileOptionsOpen(false); return true; }
      if (isFolderFabOpen) { setIsFolderFabOpen(false); return true; }
      if (isSettingsOpen) { setIsSettingsOpen(false); return true; }
      if (isSelectionMode) {
        setIsSelectionMode(false);
        setSelectedFiles([]);
        return true;
      }

      if (screen === 'REVIEWER') {
        setScreen('FOLDER');
        return true;
      }
      if (screen === 'FOLDER') {
        if (folderNavStack.length > 1) {
          setFolderNavStack(prev => prev.slice(0, -1));
        } else {
          setFolderNavStack([]);
          setScreen('HOME');
          setCurrentTab('home');
        }
        return true;
      }
      if (screen === 'USAGE_DETAIL' || screen === 'STREAK_DETAIL') {
        setScreen('TOKENS');
        setCurrentTab('tokens');
        return true;
      }
      if (screen === 'ADMIN_USERS' || screen === 'ADMIN_NOTIFY' || screen === 'ADMIN_AI_USAGE') {
        setScreen('ADMIN_DASHBOARD');
        return true;
      }
      if (screen !== 'HOME') {
        setScreen('HOME');
        setCurrentTab('home');
        return true;
      }
      return false;
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [
    screen,
    folderNavStack.length,
    isAddFolderModalOpen,
    isSortModalOpen,
    isColorModalOpen,
    isFolderOptionsOpen,
    isFileOptionsOpen,
    isFolderFabOpen,
    isSettingsOpen,
    isSelectionMode,
  ]);

  const currentFiles = activeFolder ? (filesByFolder[activeFolder.id] || []) : [];

  // --- RENDER FUNCTIONS ---

  const renderTopBarHome = () => (
    <View style={styles.topBar}>
      <View style={styles.iconBtnWrapper}>
        <View style={styles.iconBtnShadow} />
        <Pressable 
          style={({pressed}) => [styles.iconBtn, pressed && styles.pressedEffect]} 
          onPress={() => setIsSettingsOpen(true)}
        >
          <Feather name="settings" size={20} color={currentTheme.text} />
        </Pressable>
      </View>
      <View style={styles.topBarRight}>
        <View style={styles.avatarBtnWrapper}>
          <View style={styles.avatarBtnShadow} />
          <Pressable
            onPress={navToProfile}
            style={({ pressed }) => [{ width: 44, height: 44 }, pressed && styles.pressedEffect]}
          >
            <View style={[styles.avatarBtn, { overflow: 'hidden' }]}>
              {session?.user?.user_metadata?.avatar_url || userProfilePic ? (
                <Image
                  source={{ uri: session?.user?.user_metadata?.avatar_url || userProfilePic || '' }}
                  style={{ width: '100%', height: '100%' }}
                />
              ) : (
                <Text style={{ fontSize: 18, fontWeight: '900', color: currentTheme.text }}>
                  {(session?.user?.user_metadata?.full_name || session?.user?.email || 'C').charAt(0).toUpperCase()}
                </Text>
              )}
            </View>
            <View
              style={{
                position: 'absolute',
                bottom: -1,
                right: -1,
                width: 13,
                height: 13,
                borderRadius: 7,
                backgroundColor: '#4ECDC4',
                borderWidth: 2,
                borderColor: currentTheme.border,
              }}
            />
          </Pressable>
        </View>
      </View>
    </View>
  );

  const renderAddFolderModal = () => (
    <Modal visible={isAddFolderModalOpen} transparent animationType="fade">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center' }} keyboardShouldPersistTaps="handled" style={{ width: '100%' }}>
          <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>New Collection</Text>
          
          <Text style={styles.inputLabel}>Folder Name</Text>
          <View style={styles.modalInputWrapper}>
            <View style={styles.modalInputShadow} />
            <TextInput 
              style={[styles.modalInput, folderError ? { borderColor: '#FF6B8B' } : {}]} 
              placeholder="e.g. Science"
              placeholderTextColor="#999"
              onFocus={() => setIsKeyboardVisible(true)}
              onBlur={() => setIsKeyboardVisible(false)}
              value={newFolderName}
              onChangeText={(text) => {
                setNewFolderName(text);
                if (folderError) setFolderError('');
              }}
            />
          </View>
          {folderError ? <Text style={{ color: '#FF6B8B', fontWeight: 'bold', marginBottom: 15, marginTop: -10 }}>{folderError}</Text> : null}
          
          <Text style={styles.inputLabel}>Description / Tags</Text>
          <View style={styles.modalInputWrapper}>
            <View style={styles.modalInputShadow} />
            <TextInput 
              style={styles.modalInput} 
              placeholder="e.g. Biology, Chemistry"
              placeholderTextColor="#999"
              onFocus={() => setIsKeyboardVisible(true)}
              onBlur={() => setIsKeyboardVisible(false)}
              value={newFolderDesc}
              onChangeText={setNewFolderDesc}
            />
          </View>

          <View style={styles.modalBtnRow}>
            <Pressable 
              style={({pressed}) => [styles.modalBtn, { backgroundColor: '#FFF' }, pressed && { transform: [{translateX: 2}, {translateY: 2}] }]} 
              onPress={() => {
                setIsAddFolderModalOpen(false);
                setFolderError('');
                setNewFolderName('');
                setNewFolderDesc('');
              }}
            >
              <Text style={styles.modalBtnText}>Cancel</Text>
            </Pressable>
            <View style={{ width: 15 }} />
            <View style={{ flex: 1, position: 'relative' }}>
               <View style={styles.addBtnShadow} />
               <Pressable 
                 style={({pressed}) => [styles.modalBtn, { backgroundColor: '#FFD166', flex: 1 }, pressed && styles.pressedEffect]} 
                 onPress={handleAddFolder}
               >
                 <Text style={styles.modalBtnText}>Create</Text>
               </Pressable>
            </View>
          </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );

  const renderFolderOptionsModal = () => {
    const folderFileCount = folderToEdit ? (filesByFolder[folderToEdit.id] || []).length : 0;
    const isSyncEnabled = folderToEdit ? Boolean(syncEnabledFolders[folderToEdit.id]) : false;

    const closeFolderOptions = () => {
      setIsFolderOptionsOpen(false);
      setIsRenamingFolder(false);
    };

    return (
      <Modal visible={isFolderOptionsOpen} transparent animationType="fade" onRequestClose={closeFolderOptions}>
        <Pressable style={styles.modalOverlay} onPress={closeFolderOptions}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '100%', alignItems: 'center' }}>
            <View style={styles.sortModalWrapper} onStartShouldSetResponder={() => true}>
              <View style={styles.sortModalShadow} />
              <View style={styles.sortModalContent}>
                {/* Compact Header */}
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      backgroundColor: folderToEdit?.color || '#FFD166',
                      borderWidth: 2,
                      borderColor: currentTheme.border,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 10,
                    }}
                  >
                    <Feather name={(folderToEdit?.icon as any) || 'folder'} size={16} color="#000" />
                  </View>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={{ fontSize: 15, fontWeight: '900', color: currentTheme.text }} numberOfLines={1}>
                      {folderToEdit?.title || 'Folder'}
                    </Text>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: currentTheme.textSecondary }}>
                      {folderFileCount} {folderFileCount === 1 ? 'file' : 'files'} · Local
                    </Text>
                  </View>
                  <Pressable onPress={closeFolderOptions} style={({ pressed }) => [styles.sortCloseBtn, pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] }]}>
                    <Feather name="x" size={16} color={currentTheme.text} />
                  </Pressable>
                </View>

                {isRenamingFolder ? (
                  <View style={{ marginBottom: 8, padding: 10, borderRadius: 10, borderWidth: 2, borderColor: currentTheme.border, backgroundColor: currentTheme.primary }}>
                    <TextInput
                      value={renameFolderInput}
                      onChangeText={setRenameFolderInput}
                      placeholder="Folder name"
                      placeholderTextColor={currentTheme.textSecondary}
                      autoFocus
                      style={{
                        borderWidth: 2,
                        borderColor: currentTheme.border,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        fontSize: 14,
                        fontWeight: '700',
                        color: currentTheme.text,
                        backgroundColor: '#FFF',
                        marginBottom: 8,
                      }}
                    />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable
                        onPress={() => setIsRenamingFolder(false)}
                        style={({ pressed }) => [styles.sortOptionBtn, { flex: 1, justifyContent: 'center', paddingVertical: 7 }, pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] }]}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '800', color: currentTheme.text }}>Cancel</Text>
                      </Pressable>
                      <Pressable
                        onPress={handleRenameFolder}
                        style={({ pressed }) => [styles.sortOptionBtn, { flex: 1, justifyContent: 'center', paddingVertical: 7, backgroundColor: '#FFD166' }, pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] }]}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '900', color: '#000' }}>Save</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View style={{ gap: 8 }}>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable
                        style={({ pressed }) => [styles.sortOptionBtn, { flex: 1, justifyContent: 'center', gap: 6, backgroundColor: '#FFD166' }, pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] }]}
                        onPress={() => {
                          setRenameFolderInput(folderToEdit?.title || '');
                          setIsRenamingFolder(true);
                        }}
                      >
                        <Feather name="edit-2" size={14} color="#000" />
                        <Text style={{ fontSize: 13, fontWeight: '900', color: '#000' }}>Rename</Text>
                      </Pressable>
                      <Pressable
                        style={({ pressed }) => [styles.sortOptionBtn, { flex: 1, justifyContent: 'center', gap: 6, backgroundColor: '#4ECDC4' }, pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] }]}
                        onPress={handleChangeFolderColor}
                      >
                        <Feather name="droplet" size={14} color="#000" />
                        <Text style={{ fontSize: 13, fontWeight: '900', color: '#000' }}>Color</Text>
                      </Pressable>
                    </View>

                    <Pressable
                      style={({ pressed }) => [styles.sortOptionBtn, { justifyContent: 'center', gap: 8, backgroundColor: '#C1FF9B' }, pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] }]}
                      onPress={() => {
                        if (folderToEdit) toggleFolderSync(folderToEdit.id);
                      }}
                    >
                      <Feather name={isSyncEnabled ? 'cloud' : 'hard-drive'} size={15} color="#000" />
                      <Text style={{ fontSize: 13, fontWeight: '900', color: '#000' }}>
                        {isSyncEnabled ? 'Cloud Backup: On' : 'Backup: Local Only'}
                      </Text>
                    </Pressable>

                    <Pressable
                      style={({ pressed }) => [styles.sortOptionBtn, { justifyContent: 'center', gap: 8, backgroundColor: '#FF6B8B' }, pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] }]}
                      onPress={handleDeleteFolder}
                    >
                      <Feather name="trash-2" size={15} color="#000" />
                      <Text style={{ fontSize: 13, fontWeight: '900', color: '#000' }}>Delete Folder</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            </View>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    );
  };

  const renderFileOptionsModal = () => (
    <Modal visible={isFileOptionsOpen} transparent animationType="fade" onRequestClose={() => setIsFileOptionsOpen(false)}>
      <Pressable style={styles.modalOverlay} onPress={() => setIsFileOptionsOpen(false)}>
        <View style={styles.sortModalWrapper} onStartShouldSetResponder={() => true}>
          <View style={styles.sortModalShadow} />
          <View style={styles.sortModalContent}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
              <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: '#FFE9A6', borderWidth: 2, borderColor: currentTheme.border, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                <Feather name="file-text" size={16} color="#000" />
              </View>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={{ fontSize: 15, fontWeight: '900', color: currentTheme.text }} numberOfLines={1}>
                  {fileToEdit?.name || 'File'}
                </Text>
                <Text style={{ fontSize: 11, fontWeight: '700', color: currentTheme.textSecondary }}>
                  {fileToEdit?.storagePath ? 'Local + R2 Backup' : 'Local Only'}
                </Text>
              </View>
              <Pressable onPress={() => setIsFileOptionsOpen(false)} style={({ pressed }) => [styles.sortCloseBtn, pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] }]}>
                <Feather name="x" size={16} color={currentTheme.text} />
              </Pressable>
            </View>

            <View style={{ gap: 8 }}>
              <Pressable
                style={({ pressed }) => [
                  styles.sortOptionBtn,
                  { backgroundColor: '#C1FF9B', justifyContent: 'center', gap: 8 },
                  pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] },
                ]}
                onPress={() => {
                  setIsFileOptionsOpen(false);
                  Alert.alert('Sync File', 'File sync preferences updated.');
                }}
              >
                <Feather name="hard-drive" size={16} color="#000" />
                <Text style={{ fontSize: 14, fontWeight: '900', color: '#000' }}>Toggle Sync</Text>
              </Pressable>

              <Pressable
                style={({ pressed }) => [
                  styles.sortOptionBtn,
                  { backgroundColor: '#FF6B8B', justifyContent: 'center', gap: 8 },
                  pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] },
                ]}
                onPress={() => {
                  if (!activeFolder || !fileToEdit) return;
                  const target = fileToEdit;
                  Alert.alert('Delete File?', `Remove "${target.name}" from this folder?`, [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: () => {
                        setFilesByFolder((prev) => ({
                          ...prev,
                          [activeFolder.id]: (prev[activeFolder.id] || []).filter((f) => f.uri !== target.uri),
                        }));
                        setIsFileOptionsOpen(false);
                      },
                    },
                  ]);
                }}
              >
                <Feather name="trash-2" size={16} color="#000" />
                <Text style={{ fontSize: 14, fontWeight: '900', color: '#000' }}>Delete File</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Pressable>
    </Modal>
  );




  return (
    <View style={styles.rootContainer}>
      <View style={[
        styles.safeArea, 
        { 
          paddingTop: screen === 'REVIEWER' ? 0 : Math.max(insets.top, 0),
          paddingLeft: showsNav && navMode !== 'bottom' ? railWidth + Math.max(insets.left, 0) : (Platform.OS === 'android' ? 0 : Math.max(insets.left, 0)),
          paddingRight: Platform.OS === 'android' ? 0 : Math.max(insets.right, 0),
          paddingBottom: showsNav && navMode === 'bottom'
            ? 72 + (Platform.OS === 'android' ? 0 : Math.max(insets.bottom, 0))
            : (Platform.OS === 'android' ? 10 : Math.max(insets.bottom, 0)),
        }
      ]}>
        {screen === 'HOME' && (
          <View style={{ flex: 1, width: '100%', maxWidth: contentMax, alignSelf: 'center' }}>
            <ScrollView contentContainerStyle={styles.container}>
              {navMode === 'bottom' && renderTopBarHome()}

              {/* Heading */}
              <Text style={[styles.heading, { fontSize: headingSize, lineHeight: headingSize + 6 }]}>Flip it with{"\n"}CARDLY</Text>

              {/* Search / Action Bar */}
              <View style={styles.actionBar}>
                <View style={styles.inputWrapper}>
                  <View style={styles.inputShadow} />
                  <View style={styles.inputContainer}>
                    <Feather name="search" size={20} color={currentTheme.text} style={styles.inputIcon} />
                    <TextInput 
                      style={styles.input} 
                      placeholder="Search collections..." 
                      placeholderTextColor="#666" 
                      onFocus={() => setIsKeyboardVisible(true)}
                      onBlur={() => setIsKeyboardVisible(false)}
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                    />
                  </View>
                </View>
                <View style={styles.addBtnWrapper}>
                  <View style={styles.addBtnShadow} />
                  <Pressable 
                    style={({pressed}) => [styles.addBtn, pressed && styles.pressedEffect]} 
                    onPress={() => setIsAddFolderModalOpen(true)}
                  >
                    <Feather name="plus" size={24} color={currentTheme.text} />
                  </Pressable>
                </View>
              </View>

              {/* Collections Grid */}
              <View style={styles.collectionsHeader}>
                <Text style={styles.sectionTitle}>My Collections</Text>
                <Pressable 
                  style={({pressed}) => [styles.smallSortBtn, pressed && { transform: [{translateX: 1.5}, {translateY: 1.5}] }]}
                  onPress={() => setIsSortModalOpen(true)}
                >
                  <Feather name="sliders" size={13} color="#000" />
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#000' }}>{sortType}</Text>
                  <Feather name="chevron-down" size={13} color="#000" />
                </Pressable>
              </View>
              
              {folders.length === 0 ? (
                <View style={styles.emptyStateContainer}>
                  <Feather name="folder" size={48} color="#999" />
                  <Text style={styles.emptyStateTitle}>No collections yet</Text>
                  <Text style={styles.emptyStateDesc}>Tap the + button to create a new folder and organize your reviewers.</Text>
                </View>
              ) : (
                <View style={styles.grid}>
                  {processedFolders.map(item => {
                    const count = (filesByFolder[item.id] || []).length;
                    return (
                      <View key={item.id} style={[styles.cardWrapper, { width: cardWidth as any }]}>
                        <View style={styles.cardShadow} />
                        <Pressable 
                          style={({pressed}) => [styles.cardPressable, pressed && styles.pressedEffect]} 
                          onPress={() => openFolder(item)}
                          onLongPress={() => {
                            setFolderToEdit(item);
                            setIsFolderOptionsOpen(true);
                          }}
                          delayLongPress={300}
                        >
                          <View style={[styles.cardTab, { backgroundColor: item.tabColor }]} />
                          <View style={styles.cardMain}>
                            <View style={styles.cardHeader}>
                              <View style={[styles.iconBox, { backgroundColor: item.color }]}>
                                <Feather name={item.icon} size={20} color={currentTheme.text} />
                              </View>
                              <Text style={styles.cardCountText}>
                                {count} {count === 1 ? 'file' : 'files'}
                              </Text>
                            </View>
                            <Text style={styles.cardTitle}>{item.title}</Text>
                            {item.description ? (
                              <Text style={styles.cardDesc} numberOfLines={1}>{item.description}</Text>
                            ) : null}
                          </View>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          </View>
        )}

        {screen === 'FOLDER' && activeFolder && (
          <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 14, width: '100%', maxWidth: contentMax, alignSelf: 'center' }}>
            <View style={[styles.topBar, { marginBottom: 14 }]}>
              <View style={styles.iconBtnWrapper}>
                <View style={styles.iconBtnShadow} />
                <Pressable 
                  style={({pressed}) => [styles.iconBtn, pressed && styles.pressedEffect]} 
                  onPress={() => {
                    if (isSelectionMode) {
                      setIsSelectionMode(false);
                      setSelectedFiles([]);
                    } else {
                      if (folderNavStack.length > 1) {
                        setFolderNavStack(prev => prev.slice(0, -1));
                      } else {
                        setFolderNavStack([]);
                        navToHome();
                      }
                    }
                  }}
                >
                  <Feather name={isSelectionMode ? "x" : "arrow-left"} size={20} color={currentTheme.text} />
                </Pressable>
              </View>
              <Text style={styles.folderTitle} numberOfLines={1} ellipsizeMode="tail">
                {isSelectionMode ? `${selectedFiles.length} Selected` : folderNavStack.map(f => f.title).join(' > ')}
              </Text>
              
              {isSelectionMode ? (
                <View style={{ flexDirection: 'row', gap: 15, alignItems: 'center' }}>
                  <Pressable onPress={() => {
                    if (selectedFiles.length === currentFiles.length) {
                      setSelectedFiles([]);
                    } else {
                      setSelectedFiles(currentFiles.map(f => f.uri));
                    }
                  }}>
                    <Feather name="check-square" size={24} color={currentTheme.text} />
                  </Pressable>
                  <Pressable onPress={() => {
                    if (selectedFiles.length === 0) return;
                    Alert.alert(
                      "Delete Files",
                      `Are you sure you want to delete ${selectedFiles.length} file(s)?`,
                      [
                        { text: "Cancel", style: "cancel" },
                        { 
                          text: "Delete", 
                          style: "destructive",
                          onPress: () => {
                            setFilesByFolder(prev => ({
                              ...prev,
                              [activeFolder.id]: prev[activeFolder.id].filter(f => !selectedFiles.includes(f.uri))
                            }));
                            setIsSelectionMode(false);
                            setSelectedFiles([]);
                          }
                        }
                      ]
                    );
                  }}>
                    <Feather name="trash-2" size={24} color="#FF6B8B" />
                  </Pressable>
                </View>
              ) : (
                <View style={{ width: 44 }} />
              )}
            </View>

            {isLandscape ? (
              <View style={{ flex: 1, flexDirection: 'row', gap: 16 }}>
                {/* Left Column: Subfolders */}
                <ScrollView style={{ flex: 0.9 }} contentContainerStyle={{ paddingTop: 4, paddingBottom: 90 }} showsVerticalScrollIndicator={false}>
                  <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>Subfolders</Text>
                  {folders.filter(f => f.parentId === activeFolder.id).length === 0 ? (
                    <View style={{ padding: 16, borderRadius: 14, borderWidth: 2.5, borderColor: currentTheme.border, backgroundColor: '#FFF', alignItems: 'center' }}>
                      <Feather name="folder" size={24} color="#999" />
                      <Text style={{ fontSize: 13, fontWeight: '700', color: currentTheme.textSecondary, marginTop: 6 }}>No subfolders</Text>
                    </View>
                  ) : (
                    folders.filter(f => f.parentId === activeFolder.id).map((item, idx) => {
                      const count = (filesByFolder[item.id] || []).length;
                      return (
                        <View key={idx} style={[styles.fileCardWrapper, { marginBottom: 12 }]}>
                          <View style={[styles.fileCardShadow, { borderRadius: 14 }]} />
                          <Pressable
                            style={({pressed}) => [styles.fileCard, { borderRadius: 14, padding: 12 }, pressed && styles.pressedEffect]}
                            onPress={() => openFolder(item)}
                            onLongPress={() => {
                              setFolderToEdit(item);
                              setIsFolderOptionsOpen(true);
                            }}
                            delayLongPress={300}
                          >
                            <View style={[styles.iconBox, { backgroundColor: item.color, marginRight: 10, width: 34, height: 34, borderRadius: 10 }]}>
                              <Feather name={item.icon} size={16} color="#000" />
                            </View>
                            <View style={[styles.fileCardText, { marginLeft: 2 }]}>
                              <Text style={styles.fileName} numberOfLines={1}>{item.title}</Text>
                              <Text style={styles.fileMeta}>{count} {count === 1 ? 'file' : 'files'}</Text>
                            </View>
                            <Pressable
                              style={{ padding: 6 }}
                              onPress={(e) => {
                                e.stopPropagation();
                                setFolderToEdit(item);
                                setIsFolderOptionsOpen(true);
                              }}
                            >
                              <Feather name="more-vertical" size={18} color={currentTheme.text} />
                            </Pressable>
                          </Pressable>
                        </View>
                      );
                    })
                  )}
                </ScrollView>

                {/* Right Column: Files as Smooth Boxes */}
                <ScrollView style={{ flex: 1.35 }} contentContainerStyle={{ paddingTop: 4, paddingBottom: 90 }} showsVerticalScrollIndicator={false}>
                  <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>Files</Text>
                  {currentFiles.length === 0 ? (
                    <View style={[styles.emptyStateContainer, { padding: 24, marginTop: 0 }]}>
                      <Feather name="file-plus" size={34} color="#999" />
                      <Text style={[styles.emptyStateTitle, { fontSize: 16, marginTop: 10 }]}>No files here yet</Text>
                      <Text style={styles.emptyStateDesc}>Tap + to import PDF, DOCX, or TXT files.</Text>
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                      {currentFiles.map((file, idx) => {
                        const isSelected = selectedFiles.includes(file.uri);
                        return (
                          <View key={idx} style={{ width: '47%', position: 'relative', marginBottom: 4 }}>
                            <View style={[styles.fileCardShadow, { borderRadius: 14 }, isSelected && { backgroundColor: '#FF6B8B' }]} />
                            <Pressable
                              style={({pressed}) => [
                                {
                                  backgroundColor: currentTheme.primary,
                                  borderWidth: isSelected ? 4 : 3,
                                  borderColor: isSelected ? '#FF6B8B' : currentTheme.border,
                                  borderRadius: 14,
                                  padding: 12,
                                  minHeight: 112,
                                  justifyContent: 'space-between',
                                },
                                pressed && styles.pressedEffect,
                              ]}
                              onLongPress={() => {
                                if (!isSelectionMode) {
                                  setIsSelectionMode(true);
                                  setSelectedFiles([file.uri]);
                                }
                              }}
                              onPress={() => {
                                if (isSelectionMode) {
                                  if (isSelected) {
                                    setSelectedFiles(prev => prev.filter(uri => uri !== file.uri));
                                  } else {
                                    setSelectedFiles(prev => [...prev, file.uri]);
                                  }
                                } else {
                                  setActiveFile(file);
                                  setScreen('REVIEWER');
                                }
                              }}
                            >
                              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                <View style={{ width: 38, height: 38, borderRadius: 11, borderWidth: 2, borderColor: currentTheme.border, backgroundColor: '#FFE9A6', alignItems: 'center', justifyContent: 'center' }}>
                                  <Feather name={isSelectionMode ? (isSelected ? 'check-circle' : 'circle') : 'file-text'} size={18} color={isSelected ? '#FF6B8B' : '#000'} />
                                </View>
                                {!isSelectionMode && (
                                  <Pressable
                                    style={{ padding: 4, marginRight: -4, marginTop: -2 }}
                                    onPress={(e) => {
                                      e.stopPropagation();
                                      setFileToEdit(file);
                                      setIsFileOptionsOpen(true);
                                    }}
                                  >
                                    <Feather name="more-vertical" size={18} color={currentTheme.text} />
                                  </Pressable>
                                )}
                              </View>
                              <View style={{ marginTop: 10 }}>
                                <Text style={[styles.fileName, { fontSize: 14 }]} numberOfLines={2}>{file.name}</Text>
                                <Text style={[styles.fileMeta, { fontSize: 11, marginTop: 3 }]}>{formatSize(file.size)}</Text>
                              </View>
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </ScrollView>
              </View>
            ) : (
            <ScrollView style={styles.fileList} contentContainerStyle={{ paddingHorizontal: 2, paddingTop: 4, paddingBottom: 100 }}>
              
              {/* Subfolders List */}
              {folders.filter(f => f.parentId === activeFolder.id).length > 0 && (
                <View style={{ marginBottom: 16 }}>
                  <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>Subfolders</Text>
                  {folders.filter(f => f.parentId === activeFolder.id).map((item, idx) => {
                    const count = (filesByFolder[item.id] || []).length;
                    return (
                      <View key={idx} style={styles.fileCardWrapper}>
                        <View style={styles.fileCardShadow} />
                        <Pressable 
                          style={({pressed}) => [styles.fileCard, pressed && styles.pressedEffect]}
                          onPress={() => openFolder(item)}
                          onLongPress={() => {
                            setFolderToEdit(item);
                            setIsFolderOptionsOpen(true);
                          }}
                          delayLongPress={300}
                        >
                          <View style={[styles.iconBox, { backgroundColor: item.color, marginRight: 15, width: 36, height: 36 }]}>
                            <Feather name={item.icon} size={18} color="#000" />
                          </View>
                          <View style={styles.fileCardText}>
                            <Text style={styles.fileName} numberOfLines={1}>{item.title}</Text>
                            <Text style={styles.fileMeta}>{count} {count === 1 ? 'file' : 'files'}</Text>
                          </View>
                          <Pressable 
                            style={{ padding: 10, marginRight: -10 }} 
                            onPress={(e) => {
                              e.stopPropagation();
                              setFolderToEdit(item);
                              setIsFolderOptionsOpen(true);
                            }}
                          >
                            <Feather name="more-vertical" size={24} color={currentTheme.text} />
                          </Pressable>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              )}

              {currentFiles.length > 0 && <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>Files</Text>}

              {(currentFiles.length === 0 && folders.filter(f => f.parentId === activeFolder.id).length === 0) ? (
                <Text style={styles.emptyText}>Empty folder. Import a file or create a subfolder!</Text>
              ) : (
                currentFiles.map((file, idx) => {
                  const isSelected = selectedFiles.includes(file.uri);
                  return (
                    <View key={idx} style={styles.fileCardWrapper}>
                      <View style={[styles.fileCardShadow, isSelected && { backgroundColor: '#FF6B8B' }]} />
                      <Pressable 
                        style={({pressed}) => [styles.fileCard, isSelected && { borderColor: '#FF6B8B', borderWidth: 4 }, pressed && styles.pressedEffect]}
                        onLongPress={() => {
                          if (!isSelectionMode) {
                            setIsSelectionMode(true);
                            setSelectedFiles([file.uri]);
                          }
                        }}
                        onPress={() => {
                          if (isSelectionMode) {
                            if (isSelected) {
                              setSelectedFiles(prev => prev.filter(uri => uri !== file.uri));
                            } else {
                              setSelectedFiles(prev => [...prev, file.uri]);
                            }
                          } else {
                            setActiveFile(file);
                            setScreen('REVIEWER');
                          }
                        }}
                      >
                        {isSelectionMode && (
                          <Feather 
                            name={isSelected ? "check-circle" : "circle"} 
                            size={24} 
                            color={isSelected ? '#FF6B8B' : currentTheme.textSecondary} 
                            style={{ marginRight: 10 }}
                          />
                        )}
                        <Feather name="file-text" size={24} color={currentTheme.text} />
                        <View style={styles.fileCardText}>
                          <Text style={styles.fileName} numberOfLines={1}>{file.name}</Text>
                          <Text style={styles.fileMeta}>{formatSize(file.size)} • PDF/DOCX</Text>
                        </View>
                        {!isSelectionMode && (
                          <Pressable 
                            style={{ padding: 10, marginRight: -10 }} 
                            onPress={(e) => {
                              e.stopPropagation(); // Don't trigger the card's onPress
                              setFileToEdit(file);
                              setIsFileOptionsOpen(true);
                            }}
                          >
                            <Feather name="more-vertical" size={24} color={currentTheme.text} />
                          </Pressable>
                        )}
                      </Pressable>
                    </View>
                  );
                })
              )}
            </ScrollView>
            )}

            <View style={{ position: 'absolute', bottom: 30, right: 30, alignItems: 'flex-end' }}>
              {isFolderFabOpen && (
                <View style={{ marginBottom: 15, gap: 15, alignItems: 'flex-end' }}>
                  {!activeFolder.parentId && (
                    <View style={{ position: 'relative' }}>
                      <View style={[styles.fabMenuBtnShadow, { borderRadius: 12 }]} />
                      <Pressable 
                        style={({pressed}) => [styles.fabMenuBtn, { backgroundColor: '#FFD166' }, pressed && styles.pressedEffect]}
                        onPress={() => {
                          setIsFolderFabOpen(false);
                          setIsAddFolderModalOpen(true);
                        }}
                      >
                        <Feather name="folder-plus" size={20} color="#000" style={{ marginRight: 8 }} />
                        <Text style={styles.fabMenuBtnText}>New Subfolder</Text>
                      </Pressable>
                    </View>
                  )}
                  <View style={{ position: 'relative' }}>
                    <View style={[styles.fabMenuBtnShadow, { borderRadius: 12 }]} />
                    <Pressable 
                      style={({pressed}) => [styles.fabMenuBtn, { backgroundColor: '#C1FF9B' }, pressed && styles.pressedEffect]}
                      onPress={() => {
                        setIsFolderFabOpen(false);
                        pickDocument();
                      }}
                      disabled={isUploading}
                    >
                      {isUploading ? (
                        <Text style={styles.fabMenuBtnText}>Uploading...</Text>
                      ) : (
                        <>
                          <Feather name="upload" size={20} color="#000" style={{ marginRight: 8 }} />
                          <Text style={styles.fabMenuBtnText}>Import File</Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                </View>
              )}
              
              <View style={{ position: 'relative' }}>
                <View style={[styles.fabShadow, { borderRadius: 32 }]} />
                <Pressable 
                  style={({pressed}) => [styles.fabBtn, pressed && styles.pressedEffect]}
                  onPress={() => setIsFolderFabOpen(!isFolderFabOpen)}
                >
                  <Feather name={isFolderFabOpen ? "x" : "plus"} size={32} color="#000" />
                </Pressable>
              </View>
            </View>
          </View>
        )}

        {screen === 'REVIEWER' && (
          <ReviewerScreen 
            activeFile={activeFile} 
            theme={currentTheme} 
            onClose={() => setScreen('FOLDER')} 
          />
        )}

        {screen === 'PROFILE' && (
          <View style={[StyleSheet.absoluteFill, { zIndex: 50, backgroundColor: currentTheme.primary }]}>
            <ProfileScreen 
              theme={currentTheme} 
              session={session} 
              onLogout={() => { /* Logout handled in ProfileScreen, App will automatically unmount MainApp */ }} 
              onBack={() => { setScreen('HOME'); setCurrentTab('home'); }} 
              onOpenSettings={() => setIsSettingsOpen(true)}
            />
          </View>
        )}
        {screen === 'INBOX' && !activeChat && (
          <InboxScreen
            theme={currentTheme}
            onOpenChat={(convId, otherUser) => setActiveChat({ id: convId, otherUser })}
            onInboxReadChanged={() => void refreshUnreadInbox()}
          />
        )}
        {screen === 'INBOX' && activeChat && (
          <ChatScreen 
            conversationId={activeChat.id} 
            otherUser={activeChat.otherUser} 
            theme={currentTheme} 
            folders={folders}
            filesByFolder={filesByFolder}
            setFolders={setFolders}
            setFilesByFolder={setFilesByFolder}
            onOpenFolder={(folder) => {
              setActiveChat(null);
              openFolder(folder);
            }}
            onBack={() => setActiveChat(null)} 
          />
        )}
        {screen === 'ALERTS' && (
          <AlertsScreen 
            theme={currentTheme} 
            alerts={alerts} 
            onRemove={removeAlert} 
            onMarkAsRead={markAlertAsRead} 
            onMarkAllAsRead={markAllAlertsAsRead} 
            onClearAll={clearAllAlerts} 
          />
        )}
        {screen === 'SEARCH' && (
          <SearchScreen 
            theme={currentTheme} 
            onOpenChat={(conversationId, otherUser) => {
              setScreen('INBOX');
              setCurrentTab('mail');
              setActiveChat({ id: conversationId, otherUser });
            }}
            onFriendRequestsChanged={() => void refreshPendingFriendRequests()}
          />
        )}
        {screen === 'TOKENS' && (
          <TokensScreen 
            theme={currentTheme} 
            streakData={streakData} 
            onClose={() => { setScreen('HOME'); setCurrentTab('home'); }}
            onViewUsage={() => setScreen('USAGE_DETAIL')}
            onViewStreak={() => setScreen('STREAK_DETAIL')}
          />
        )}
        
        {screen === 'USAGE_DETAIL' && (
          <View style={[StyleSheet.absoluteFill, { zIndex: 50, backgroundColor: currentTheme.primary }]}>
            <UsageDetailScreen theme={currentTheme} onClose={() => setScreen('TOKENS')} />
          </View>
        )}
        
        {screen === 'STREAK_DETAIL' && (
          <View style={[StyleSheet.absoluteFill, { zIndex: 50, backgroundColor: currentTheme.primary }]}>
            <StreakDetailScreen theme={currentTheme} streak={streakData} onClose={() => setScreen('TOKENS')} />
          </View>
        )}
        {screen === 'SETTINGS' && activeSettingsPane && (
          <SettingsScreen 
            pane={activeSettingsPane} 
            folders={folders}
            onPullCloudFiles={pullCloudFiles}
            isPullingCloud={isPullingCloud}
            onBack={() => {
              setScreen('HOME');
              setCurrentTab('home');
            }}
            onOpenTokens={() => {
              setIsSettingsOpen(false);
              setScreen('TOKENS');
              setCurrentTab('tokens');
            }}
          />
        )}

        {screen === 'ADMIN_DASHBOARD' && (
          <View style={[StyleSheet.absoluteFill, { zIndex: 50, backgroundColor: currentTheme.primary }]}>
            <AdminDashboardScreen 
              theme={currentTheme} 
              onBack={() => setScreen('HOME')}
              onNavigate={(s) => setScreen(s as any)}
            />
          </View>
        )}

        {screen === 'ADMIN_USERS' && (
          <View style={[StyleSheet.absoluteFill, { zIndex: 50, backgroundColor: currentTheme.primary }]}>
            <AdminUsersScreen theme={currentTheme} onBack={() => setScreen('ADMIN_DASHBOARD')} />
          </View>
        )}

        {screen === 'ADMIN_NOTIFY' && (
          <View style={[StyleSheet.absoluteFill, { zIndex: 50, backgroundColor: currentTheme.primary }]}>
            <AdminNotifyScreen theme={currentTheme} onBack={() => setScreen('ADMIN_DASHBOARD')} />
          </View>
        )}

        {screen === 'ADMIN_AI_USAGE' && (
          <View style={[StyleSheet.absoluteFill, { zIndex: 50, backgroundColor: currentTheme.primary }]}>
            <AdminAIUsageScreen theme={currentTheme} onBack={() => setScreen('ADMIN_DASHBOARD')} />
          </View>
        )}

        {renderAddFolderModal()}
        {renderFolderOptionsModal()}
        {renderFileOptionsModal()}
        
        <FolderColorModal 
          isOpen={isColorModalOpen}
          onClose={() => setIsColorModalOpen(false)}
          folder={folderToEdit}
          onSelectColor={(color, tabColor) => {
            setFolders(folders.map(f => f.id === folderToEdit?.id ? { ...f, color, tabColor } : f));
            setIsColorModalOpen(false);
          }}
        />

        {/* Compact Sort Modal */}
        <Modal visible={isSortModalOpen} transparent animationType="fade" onRequestClose={() => setIsSortModalOpen(false)}>
          <Pressable style={styles.modalOverlay} onPress={() => setIsSortModalOpen(false)}>
            <View style={styles.sortModalWrapper} onStartShouldSetResponder={() => true}>
              <View style={styles.sortModalShadow} />
              <View style={styles.sortModalContent}>
                <View style={styles.sortModalHeader}>
                  <Text style={styles.sortModalTitle}>Sort by</Text>
                  <Pressable onPress={() => setIsSortModalOpen(false)} style={({pressed}) => [styles.sortCloseBtn, pressed && { transform: [{translateX: 1.5}, {translateY: 1.5}] }]}>
                    <Feather name="x" size={16} color={currentTheme.text} />
                  </Pressable>
                </View>
                
                <View style={styles.sortOptionsContainer}>
                  {([
                    { id: 'Newest', icon: 'clock' }, 
                    { id: 'Oldest', icon: 'archive' }, 
                    { id: 'A-Z', icon: 'arrow-down' }, 
                    { id: 'Z-A', icon: 'arrow-up' }
                  ] as const).map(opt => (
                    <Pressable 
                      key={opt.id}
                      style={({pressed}) => [
                        styles.sortOptionBtn, 
                        sortType === opt.id && styles.sortOptionBtnActive,
                        pressed && { transform: [{ translateX: 1.5 }, { translateY: 1.5 }] }
                      ]}
                      onPress={() => { setSortType(opt.id); setIsSortModalOpen(false); }}
                    >
                      <View style={styles.sortOptionLeft}>
                        <Feather name={opt.icon as any} size={15} color="#000" />
                        <Text style={[styles.sortOptionText, sortType === opt.id && styles.sortOptionTextActive]}>{opt.id}</Text>
                      </View>
                      {sortType === opt.id && <Feather name="check" size={16} color="#000" />}
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
          </Pressable>
        </Modal>
        {/* Settings Sidebar Overlay */}
        <SettingsSidebar 
          isOpen={isSettingsOpen} 
          isAdmin={isAdmin}
          onClose={() => setIsSettingsOpen(false)} 
          onSelectPane={(pane) => {
            if (pane === 'admin') {
              setIsSettingsOpen(false);
              setScreen('ADMIN_DASHBOARD');
            } else {
              setActiveSettingsPane(pane);
              setScreen('SETTINGS');
              setIsSettingsOpen(false);
            }
          }}
        />
        {showsNav && (
          <AppNav
            currentTab={currentTab}
            setCurrentTab={setCurrentTab}
            setScreen={setScreen}
            userProfilePic={userProfilePic}
            isSettingsOpen={isSettingsOpen}
            onOpenSettings={() => setIsSettingsOpen(true)}
            containerWidth={containerWidth}
            badges={{
              search: pendingFriendRequests,
              mail: unreadInboxCount,
              bell: alerts.filter((a) => !a.read).length,
            }}
          />
        )}

        <UploadProgressModal theme={currentTheme} state={uploadProgress} />

        <StatusBar barStyle="dark-content" />
      </View>
    </View>
  );
}

const getStyles = (theme: ThemePalette) => StyleSheet.create({
  rootContainer: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: theme.primary,
  },
  sideNavContainer: {
    width: 250,
    backgroundColor: theme.primary,
    borderRightWidth: 4,
    borderColor: theme.border,
    paddingTop: 40,
    paddingHorizontal: 20,
    alignItems: 'stretch',
  },
  sideNavLogoText: {
    fontSize: 40,
    fontWeight: '900',
    color: theme.text,
    marginBottom: 40,
    letterSpacing: -2,
  },
  sideNavLinks: {
    gap: 15,
  },
  sideNavBtnWrapper: {
    position: 'relative',
    marginBottom: 15,
  },
  sideNavBtnShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 8,
  },
  sideNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 15,
    borderRadius: 8,
    borderWidth: 3,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
  },
  sideNavBtnActive: {
    backgroundColor: '#FFE9A6',
    borderColor: theme.border,
  },
  sideNavBtnText: {
    fontSize: 18,
    fontWeight: '700',
    marginLeft: 15,
    color: theme.textSecondary,
  },
  sideNavBtnTextActive: {
    color: theme.text,
    fontWeight: '900',
  },
  safeArea: {
    flex: 1,
    backgroundColor: theme.primary, 
  },
  pressedEffect: {
    transform: [{ translateX: 4 }, { translateY: 4 }],
  },
  pressedNavEffect: {
    transform: [{ translateY: 4 }],
  },
  container: {
    padding: 20,
    flexGrow: 1,
    paddingBottom: 100, 
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 30,
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBtnWrapper: {
    position: 'relative',
    width: 44,
    height: 44,
  },
  iconBtnShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 8,
  },
  iconBtn: {
    width: 44,
    height: 44,
    backgroundColor: theme.primary,
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarBtnWrapper: {
    position: 'relative',
    width: 44,
    height: 44,
  },
  avatarBtnShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 22,
  },
  avatarBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: theme.border,
    backgroundColor: '#FFE9A6',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  heading: {
    fontSize: 42,
    fontFamily: 'ArchivoBlack_400Regular',
    color: theme.text,
    lineHeight: 48,
    letterSpacing: -1,
    marginBottom: 16,
  },
  actionBar: {
    flexDirection: 'row',
    marginBottom: 18,
  },
  inputWrapper: {
    flex: 1,
    position: 'relative',
    marginRight: 15,
    height: 56,
  },
  inputShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 8,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.primary,
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 15,
    height: 56,
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    color: theme.text,
  },
  addBtnWrapper: {
    position: 'relative',
    width: 56,
    height: 56,
  },
  addBtnShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 8,
  },
  addBtn: {
    width: 56,
    height: 56,
    backgroundColor: '#FFD166',
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  collectionsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
    marginTop: 0,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: theme.text,
  },
  smallSortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFE9A6',
    borderWidth: 2,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderColor: theme.border,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  emptyStateContainer: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F5F5F5',
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 12,
    marginTop: 10,
  },
  emptyStateTitle: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 15,
    marginBottom: 10,
  },
  emptyStateDesc: {
    fontSize: 14,
    color: theme.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
  },
  cardWrapper: {
    width: '47%',
    marginBottom: 12,
    position: 'relative',
  },
  cardShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 12,
  },
  cardPressable: {
    position: 'relative',
    flex: 1,
  },
  cardTab: {
    position: 'absolute',
    top: -12,
    left: 10,
    width: 60,
    height: 24,
    borderWidth: 3,
    borderColor: theme.border,
    borderBottomWidth: 0,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    zIndex: 1,
  },
  cardMain: {
    flex: 1,
    backgroundColor: theme.primary,
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 12,
    padding: 15,
    zIndex: 2,
    minHeight: 120,
    justifyContent: 'space-between',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  iconBox: {
    width: 36,
    height: 36,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardCountText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.textSecondary,
    marginTop: 4,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.text,
    marginTop: 15,
  },
  cardDesc: {
    fontSize: 12,
    fontWeight: '600',
    color: '#777',
    marginTop: 4,
  },
  folderTitle: {
    fontSize: 24,
    fontWeight: '900',
    color: theme.text,
  },
  fileList: {
    flex: 1,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    color: theme.textSecondary,
    textAlign: 'center',
    marginTop: 40,
  },
  fileCardWrapper: {
    position: 'relative',
    marginBottom: 20,
  },
  fileCardShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 8,
  },
  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.primary,
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 15,
  },
  fileCardText: {
    flex: 1,
    marginLeft: 15,
  },
  fileName: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.text,
  },
  fileMeta: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.textSecondary,
    marginTop: 4,
  },
  importBtnWrapper: {
    position: 'relative',
    marginTop: 20,
  },
  importBtnShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 8,
  },
  importBtn: {
    backgroundColor: '#4ECDC4',
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 18,
    alignItems: 'center',
  },
  importBtnText: {
    fontSize: 18,
    fontWeight: '900',
    color: theme.text,
  },
  reviewerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  reviewerText: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 30,
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: theme.primary,
    borderWidth: 4,
    borderColor: theme.border,
    borderRadius: 12,
    padding: 25,
    width: '100%',
    maxWidth: 500,
    alignSelf: 'center',
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: '900',
    marginBottom: 20,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 8,
  },
  modalInputWrapper: {
    position: 'relative',
    marginBottom: 20,
  },
  modalInputShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 8,
  },
  modalInput: {
    backgroundColor: theme.primary,
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 15,
    height: 50,
    fontSize: 16,
    fontWeight: '600',
    color: theme.text,
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  modalBtn: {
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 15,
    paddingHorizontal: 20,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  modalBtnText: {
    fontSize: 16,
    fontWeight: '900',
  },
  // Sidebar
  sidebarContent: {
    position: 'absolute',
    top: 0, bottom: 0, left: 0,
    width: '80%',
    backgroundColor: '#F5F5F5',
    borderRightWidth: 4,
    borderColor: theme.border,
    padding: 20,
    paddingTop: Platform.OS === 'android' ? 40 : 20,
    zIndex: 101,
  },
  sidebarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 40,
  },
  sidebarTitle: {
    fontSize: 28,
    fontWeight: '900',
  },
  sidebarItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.primary,
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 15,
  },
  sidebarIconBox: {
    width: 32, height: 32,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: theme.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15,
  },
  sidebarItemText: {
    fontSize: 16,
    fontWeight: '800',
    flex: 1,
  },
  logoutBtn: {
    backgroundColor: '#FF6B8B',
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 15,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  logoutBtnText: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFF',
  },
  // Bottom Nav
  bottomNavContainer: {
    position: 'absolute',
    bottom: 0, left: 0, right: 0,
    backgroundColor: theme.primary,
    borderTopWidth: 4,
    borderColor: theme.border,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'flex-start',
    paddingTop: 10,
  },
  navItem: {
    padding: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  navActiveDot: {
    width: 6,
    height: 6,
    backgroundColor: theme.border,
    borderRadius: 3,
    marginTop: 4,
  },
  // Profile
  profileContainer: {
    flex: 1,
    backgroundColor: theme.primary,
  },
  profileBanner: {
    height: 120,
    backgroundColor: '#FF9EBB',
    borderBottomWidth: 4,
    borderColor: theme.border,
    position: 'relative',
    overflow: 'hidden',
  },
  bannerGeo1: {
    position: 'absolute',
    top: 20, left: 30,
    width: 50, height: 50,
    borderRadius: 25,
    backgroundColor: theme.primary,
    borderWidth: 3, borderColor: theme.border,
  },
  bannerGeo2: {
    position: 'absolute',
    bottom: -20, right: 40,
    width: 100, height: 40,
    borderRadius: 20,
    backgroundColor: '#FFE9A6',
    borderWidth: 3, borderColor: theme.border,
  },
  bannerGeo3: {
    position: 'absolute',
    top: 40, right: 120,
    width: 30, height: 30,
    backgroundColor: '#4ECDC4',
    borderWidth: 3, borderColor: theme.border,
  },
  profileAvatarRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: -40,
    paddingHorizontal: 20,
  },
  profileAvatarBox: {
    width: 90, height: 90,
    borderRadius: 45,
    backgroundColor: '#E6E6E6',
    borderWidth: 4, borderColor: theme.border,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  followBtnWrapper: {
    position: 'relative',
    marginBottom: 10,
  },
  followBtnShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 20,
  },
  followBtn: {
    backgroundColor: '#B19BFF',
    borderWidth: 3, borderColor: theme.border,
    borderRadius: 20,
    paddingHorizontal: 24, paddingVertical: 8,
  },
  followBtnText: {
    fontSize: 16, fontWeight: '900', color: '#FFF'
  },
  profileBioSection: {
    paddingHorizontal: 20,
    marginTop: 15,
  },
  profileName: {
    fontSize: 24, fontWeight: '900',
  },
  profileHandle: {
    fontSize: 16, fontWeight: '600', color: theme.textSecondary,
  },
  profileBio: {
    fontSize: 16, fontWeight: '500', marginTop: 10,
  },
  statsBoxWrapper: {
    position: 'relative', marginTop: 20, width: 200,
  },
  statsBoxShadow: {
    position: 'absolute', top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border, borderRadius: 8,
  },
  statsBox: {
    backgroundColor: theme.primary, borderWidth: 3, borderColor: theme.border,
    borderRadius: 8, flexDirection: 'row', paddingVertical: 10,
  },
  statItem: {
    flex: 1, alignItems: 'center',
  },
  statDivider: {
    width: 3, backgroundColor: theme.border,
  },
  statNumber: {
    fontSize: 18, fontWeight: '900',
  },
  statLabel: {
    fontSize: 12, fontWeight: '600', color: theme.textSecondary,
  },
  profileTabs: {
    flexDirection: 'row', justifyContent: 'space-around',
    borderBottomWidth: 3, borderColor: theme.border,
    marginTop: 20, paddingBottom: 15,
  },
  tabActive: {
    backgroundColor: '#B19BFF', borderWidth: 3, borderColor: theme.border,
    borderRadius: 20, paddingHorizontal: 15, paddingVertical: 6,
  },
  tabActiveText: {
    fontSize: 14, fontWeight: '900', color: '#FFF'
  },
  tabInactiveText: {
    fontSize: 14, fontWeight: '800', color: theme.textSecondary, alignSelf: 'center'
  },
  sortModalWrapper: {
    width: '78%',
    maxWidth: 270,
    position: 'relative',
  },
  sortModalShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 14,
  },
  sortModalContent: {
    backgroundColor: theme.primary,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: theme.border,
    padding: 14,
  },
  sortModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    paddingBottom: 8,
    borderBottomWidth: 2.5,
    borderColor: theme.border,
  },
  sortModalTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: theme.text,
  },
  sortCloseBtn: {
    backgroundColor: '#FFE9A6',
    padding: 4,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: 8,
  },
  sortOptionsContainer: {
    gap: 8,
  },
  sortOptionBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: theme.primary,
    borderWidth: 2.5,
    borderColor: theme.border,
    borderRadius: 10,
  },
  sortOptionBtnActive: {
    backgroundColor: '#FFE9A6',
  },
  sortOptionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sortIconWrapper: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E0E0E0',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: theme.border,
  },
  sortIconWrapperActive: {
    backgroundColor: theme.border,
  },
  sortOptionText: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.text,
  },
  sortOptionDesc: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.textSecondary,
    marginTop: 2,
  },
  sortOptionTextActive: {
    color: theme.text,
  },
  sortOptionDescActive: {
    color: '#444',
  },
  inboxContainer: {
    flex: 1,
    backgroundColor: theme.primary,
  },
  inboxHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 30,
    paddingBottom: 20,
    borderBottomWidth: 4,
    borderColor: theme.border,
    backgroundColor: theme.primary,
  },
  inboxTitle: {
    fontSize: 40,
    fontWeight: '900',
    color: theme.text,
    letterSpacing: -2,
  },
  inboxHeaderActions: {
    flexDirection: 'row',
  },
  inboxActionBtnWrapper: {
    position: 'relative',
    width: 48,
    height: 48,
  },
  inboxActionBtnShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 24,
  },
  inboxActionBtn: {
    width: 48,
    height: 48,
    backgroundColor: '#FFE9A6',
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  inboxList: {
    flex: 1,
  },
  inboxRow: {
    flexDirection: 'row',
    padding: 20,
    borderBottomWidth: 4,
    borderColor: theme.border,
  },
  inboxRowUnread: {
    backgroundColor: theme.primary, 
  },
  inboxRowRead: {
    backgroundColor: theme.primary,
  },
  inboxAvatarContainer: {
    position: 'relative',
    marginRight: 16,
  },
  inboxAvatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 4,
    borderColor: theme.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  inboxAvatarText: {
    fontSize: 28,
    fontWeight: '900',
    color: theme.text,
  },
  inboxUnreadIndicator: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FF6B8B',
    borderWidth: 3,
    borderColor: theme.border,
  },
  inboxRowContent: {
    flex: 1,
    justifyContent: 'center',
  },
  inboxRowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  inboxSenderName: {
    fontSize: 18,
    fontWeight: '900',
    color: theme.text,
  },
  inboxTimeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: theme.border,
    backgroundColor: theme.primary,
  },
  inboxTimeText: {
    fontSize: 11,
    fontWeight: '900',
    color: theme.text,
  },
  inboxMessagePreview: {
    fontSize: 15,
    fontWeight: '600',
    color: '#333',
    lineHeight: 22,
  },
  fabBtn: {
    width: 64,
    height: 64,
    backgroundColor: '#FF6B8B',
    borderRadius: 32,
    borderWidth: 4,
    borderColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fabShadow: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: -6,
    bottom: -6,
    backgroundColor: '#000',
    borderRadius: 32,
  },
  fabMenuBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 3,
    borderColor: '#000',
  },
  fabMenuBtnShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: -4,
    bottom: -4,
    backgroundColor: '#000',
    borderRadius: 12,
  },
  fabMenuBtnText: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000',
  },
});

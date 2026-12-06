import 'react-native-gesture-handler';
import React, { useState, useEffect, useMemo } from 'react';
import { StyleSheet, Text, View, Alert, Pressable, TextInput, ScrollView, Platform, Modal, Dimensions, useWindowDimensions, Keyboard, KeyboardAvoidingView } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'react-native';
import * as NavigationBar from 'expo-navigation-bar';
import * as DocumentPicker from 'expo-document-picker';
import { Feather } from '@expo/vector-icons';
import { Collection, FOLDER_COLORS } from './src/types';
import { BottomNav } from './src/components/BottomNav';
import { FolderColorModal } from './src/components/FolderColorModal';
import { SettingsProvider, useSettings, ThemePalette } from './src/context/SettingsContext';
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
import { ProfileScreen } from './src/screens/ProfileScreen';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { useStreak } from './src/hooks/useStreak';
import { supabase } from './src/lib/supabase';
import { Session } from '@supabase/supabase-js';



const formatSize = (bytes?: number) => {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isAuthLoaded, setIsAuthLoaded] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setIsAuthLoaded(true);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  if (!isAuthLoaded) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SettingsProvider>
          {session ? <MainApp session={session} /> : <LoginScreen onLogin={() => {}} />}
        </SettingsProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function MainApp({ session }: { session: Session }) {
  // Screens & Navigation
  // Screens & Navigation
  const [screen, setScreen] = useState<'HOME' | 'FOLDER' | 'REVIEWER' | 'PROFILE' | 'INBOX' | 'SETTINGS' | 'ALERTS' | 'TOKENS' | 'SEARCH' | 'USAGE_DETAIL' | 'STREAK_DETAIL' | 'ADMIN_DASHBOARD' | 'ADMIN_USERS' | 'ADMIN_NOTIFY' | 'ADMIN_AI_USAGE'>('HOME');
  const [currentTab, setCurrentTab] = useState<'home'|'search'|'profile'|'bell'|'mail'|'tokens'>('home');
  const [isAdmin, setIsAdmin] = useState(false);
  const streakData = useStreak();

  // Data State
  const [folders, setFolders] = useState<Collection[]>([]);
  const [folderNavStack, setFolderNavStack] = useState<Collection[]>([]);
  const activeFolder = folderNavStack[folderNavStack.length - 1] || null;
  const [filesByFolder, setFilesByFolder] = useState<Record<string, DocumentPicker.DocumentPickerAsset[]>>({});
  const [isDataLoaded, setIsDataLoaded] = useState(false);

  // Selection Mode State
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);

  // Persistence Hooks
  useEffect(() => {
    if (!session) return;
    const setupAuth = async () => {
      // Check admin status
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, is_admin')
        .eq('id', session.user.id)
        .single();
      
      setIsAdmin(profile?.role === 'admin' || profile?.is_admin === true);
      registerForPushNotifications(session.user.id);
    };
    setupAuth();

    async function registerForPushNotifications(userId: string) {
      if (Constants.appOwnership === 'expo') {
        console.log("Push notifications not supported in Expo Go");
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
        console.error("Error registering for push notifications:", error);
      }
    }

    const loadData = async () => {
      try {
        const savedFolders = await AsyncStorage.getItem('cardly_folders');
        const savedFiles = await AsyncStorage.getItem('cardly_filesByFolder');
        let parsedFiles = {};
        let parsedFolders = [];
        if (savedFolders) {
          parsedFolders = JSON.parse(savedFolders);
          setFolders(parsedFolders);
        }
        if (savedFiles) {
          parsedFiles = JSON.parse(savedFiles);
          setFilesByFolder(parsedFiles);
        }

      } catch (e) {
        console.error('Failed to load data', e);
      } finally {
        setIsDataLoaded(true);
      }
    };
    loadData();
  }, [session]);

  useEffect(() => {
    if (isDataLoaded) {
      AsyncStorage.setItem('cardly_folders', JSON.stringify(folders));
      AsyncStorage.setItem('cardly_filesByFolder', JSON.stringify(filesByFolder));
    }
  }, [folders, filesByFolder, isDataLoaded]);
  
  // Modals & Sidebars
  const [isAddFolderModalOpen, setIsAddFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderDesc, setNewFolderDesc] = useState('');
  const [folderError, setFolderError] = useState('');
  
  // Folder Options Modal
  const [isFolderOptionsOpen, setIsFolderOptionsOpen] = useState(false);
  const [folderToEdit, setFolderToEdit] = useState<Collection | null>(null);
  const [isColorModalOpen, setIsColorModalOpen] = useState(false);
  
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

  // Alerts State
  const [alerts, setAlerts] = useState<AlertItem[]>([
    {
      id: 'welcome',
      title: 'Welcome!',
      message: 'Welcome to Cardly! 🔥 Start creating your first collection and master any topic today.',
      date: new Date().toISOString(),
      type: 'info',
      read: false
    }
  ]);

  const removeAlert = (id: string) => setAlerts(prev => prev.filter(a => a.id !== id));
  const markAlertAsRead = (id: string) => setAlerts(prev => prev.map(a => a.id === id ? { ...a, read: true } : a));
  const markAllAlertsAsRead = () => setAlerts(prev => prev.map(a => ({ ...a, read: true })));
  const clearAllAlerts = () => setAlerts([]);

  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { 
    currentTheme, syncEnabledFolders, toggleFolderSync,
    isGlobalPomodoroActive, setIsGlobalPomodoroActive,
    globalPomodoroTimeLeft, setGlobalPomodoroTimeLeft,
    globalPomodoroMode, setGlobalPomodoroMode
  } = useSettings();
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
  const containerWidth = Platform.OS === 'web' ? Math.min(windowWidth, 1200) : windowWidth;
  
  // Responsive grid logic
  const isLandscape = windowWidth > windowHeight;
  const isDesktop = windowWidth >= 1024;

  let availableWidth = containerWidth - Math.max(insets.left, 0) - Math.max(insets.right, 0);
  if (isDesktop) {
    availableWidth -= 250; // SideNav width
  } else if (isLandscape) {
    availableWidth -= 80; // BottomNav left width
  }
  availableWidth -= 40; // MainApp container padding (20 on each side)

  const numColumns = availableWidth > 1000 ? 5 : (availableWidth > 768 ? 4 : (availableWidth > 600 || isLandscape ? 3 : 2));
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

  const pickDocument = async () => {
    if (!activeFolder) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true, 
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const newFile = result.assets[0];
        
        // Check file extension for cross-platform reliability
        const fileName = newFile.name.toLowerCase();
        const isValid = fileName.endsWith('.pdf') || 
                        fileName.endsWith('.docx') || 
                        fileName.endsWith('.doc') || 
                        fileName.endsWith('.pptx') || 
                        fileName.endsWith('.ppt') || 
                        fileName.endsWith('.txt') || 
                        fileName.endsWith('.csv') ||
                        fileName.endsWith('.json');

        if (!isValid) {
          if (Platform.OS === 'web') {
            window.alert('Invalid file type. Please upload a PDF, DOCX, PPTX, TXT, CSV, or JSON file.');
          } else {
            Alert.alert('Invalid File', 'Please upload a PDF, DOCX, PPTX, TXT, CSV, or JSON file.');
          }
          return;
        }

        setIsUploading(true);
        try {
          // 1. Get current user
          const { data: { session } } = await supabase.auth.getSession();
          const userId = session?.user?.id;
          
          if (!userId) throw new Error("Not logged in");

          // 2. Read the local file as an ArrayBuffer (avoids React Native's slow Blob warning!)
          const fileResponse = await fetch(newFile.uri);
          const fileBuffer = await fileResponse.arrayBuffer();

          // 3. Upload to Supabase Storage bucket 'documents'
          const cleanFileName = newFile.name.replace(/[^a-zA-Z0-9.-]/g, '_');
          const storagePath = `${userId}/${Date.now()}_${cleanFileName}`;
          
          const { error: uploadError } = await supabase.storage
            .from('documents')
            .upload(storagePath, fileBuffer);

          if (uploadError) throw uploadError;

          // 4. Attach the storage path to the local asset so we can send it to the AI later!
          (newFile as any).storagePath = storagePath;

          setFilesByFolder(prev => ({
            ...prev,
            [activeFolder.id]: [...(prev[activeFolder.id] || []), newFile]
          }));
        } catch (uploadErr: any) {
          console.error("Upload error:", uploadErr);
          Alert.alert("Upload Failed", "Could not upload file to the cloud for AI extraction: " + uploadErr.message);
        } finally {
          setIsUploading(false);
        }
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to pick a document');
    }
  };

  const handleAddFolder = () => {
    if (!newFolderName.trim()) {
      setFolderError('Folder name cannot be empty.');
      return;
    }
    const randomColor = FOLDER_COLORS[folders.length % FOLDER_COLORS.length];
    
    const newFolder: Collection = {
      id: crypto.randomUUID(),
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
    if (folderToEdit) {
      setFolders(folders.filter(f => f.id !== folderToEdit.id));
      setFilesByFolder(prev => ({
        ...prev,
        [folderToEdit.id]: prev[folderToEdit.id]?.filter(() => false) || []
      }));
      setIsFolderOptionsOpen(false);
      setFolderToEdit(null);
    }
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
        <Pressable onPress={navToProfile} style={({pressed}) => [styles.avatarBtnWrapper, pressed && styles.pressedEffect]}>
          <View style={styles.avatarBtnShadow} />
          <View style={styles.avatarBtn}>
            <Feather name="user" size={24} color={currentTheme.text} />
          </View>
        </Pressable>
      </View>
    </View>
  );

  const renderAddFolderModal = () => (
    <Modal visible={isAddFolderModalOpen} transparent animationType="fade">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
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
      </KeyboardAvoidingView>
    </Modal>
  );

  const renderFolderOptionsModal = () => (
    <Modal visible={isFolderOptionsOpen} transparent animationType="fade">
      <Pressable style={styles.modalOverlay} onPress={() => setIsFolderOptionsOpen(false)}>
        <View style={styles.modalContent} onStartShouldSetResponder={() => true}>
          <Text style={styles.modalTitle}>{`Options for '${folderToEdit?.title}'`}</Text>
          
          <View style={{ position: 'relative', marginBottom: 15 }}>
             <View style={styles.addBtnShadow} />
             <Pressable 
               style={({pressed}) => [styles.modalBtn, { backgroundColor: '#4ECDC4' }, pressed && styles.pressedEffect]} 
               onPress={handleChangeFolderColor}
             >
               <Feather name="droplet" size={20} color={currentTheme.text} style={{marginRight: 10}} />
               <Text style={styles.modalBtnText}>Change Color</Text>
             </Pressable>
          </View>

          <View style={{ position: 'relative', marginBottom: 15 }}>
             <View style={styles.addBtnShadow} />
             <Pressable 
               style={({pressed}) => [styles.modalBtn, { backgroundColor: '#C1FF9B' }, pressed && styles.pressedEffect]} 
               onPress={() => {
                 if (folderToEdit) toggleFolderSync(folderToEdit.id);
                 setIsFolderOptionsOpen(false);
               }}
             >
               <Feather name="hard-drive" size={20} color={currentTheme.text} style={{marginRight: 10}} />
               <Text style={styles.modalBtnText}>Marked for local sync</Text>
             </Pressable>
             <Text style={[{ fontSize: 12, color: '#666', marginTop: 8, textAlign: 'center' }]}>
               Cloud sync coming soon — your folder stays on this device only.
             </Text>
          </View>

          <View style={{ position: 'relative', marginBottom: 15 }}>
             <View style={styles.addBtnShadow} />
             <Pressable 
               style={[styles.modalBtn, { backgroundColor: '#B19BFF', opacity: 0.5 }]} 
               onPress={() => {}}
             >
               <Feather name="share-2" size={20} color={currentTheme.text} style={{marginRight: 10}} />
               <Text style={styles.modalBtnText}>Share Folder (coming soon)</Text>
             </Pressable>
          </View>

          <View style={{ position: 'relative' }}>
             <View style={styles.addBtnShadow} />
             <Pressable 
               style={({pressed}) => [styles.modalBtn, { backgroundColor: '#FF6B8B' }, pressed && styles.pressedEffect]} 
               onPress={handleDeleteFolder}
             >
               <Feather name="trash-2" size={20} color={currentTheme.text} style={{marginRight: 10}} />
               <Text style={styles.modalBtnText}>Delete Folder</Text>
             </Pressable>
          </View>
        </View>
      </Pressable>
    </Modal>
  );

  const renderFileOptionsModal = () => (
    <Modal visible={isFileOptionsOpen} transparent animationType="fade">
      <Pressable style={styles.modalOverlay} onPress={() => setIsFileOptionsOpen(false)}>
        <View style={styles.modalContent} onStartShouldSetResponder={() => true}>
          <Text style={styles.modalTitle}>{`Options for '${fileToEdit?.name}'`}</Text>
          
          <View style={{ position: 'relative', marginBottom: 15 }}>
             <View style={styles.addBtnShadow} />
             <Pressable 
               style={({pressed}) => [styles.modalBtn, { backgroundColor: '#C1FF9B' }, pressed && styles.pressedEffect]} 
               onPress={() => {
                 // In a real app, file sync logic would be here
                 setIsFileOptionsOpen(false);
                 Alert.alert("Sync File", "File sync preferences updated.");
               }}
             >
               <Feather name="hard-drive" size={20} color={currentTheme.text} style={{marginRight: 10}} />
               <Text style={styles.modalBtnText}>Toggle Sync</Text>
             </Pressable>
          </View>

          <View style={{ position: 'relative', marginBottom: 15 }}>
             <View style={styles.addBtnShadow} />
             <Pressable 
               style={[styles.modalBtn, { backgroundColor: '#B19BFF', opacity: 0.5 }]} 
               onPress={() => {}}
             >
               <Feather name="share-2" size={20} color={currentTheme.text} style={{marginRight: 10}} />
               <Text style={styles.modalBtnText}>Share File (coming soon)</Text>
             </Pressable>
          </View>

          <View style={{ position: 'relative' }}>
             <View style={styles.addBtnShadow} />
             <Pressable 
               style={({pressed}) => [styles.modalBtn, { backgroundColor: '#FF6B8B' }, pressed && styles.pressedEffect]} 
               onPress={() => {
                 if (activeFolder && fileToEdit) {
                   setFilesByFolder(prev => ({
                     ...prev,
                     [activeFolder.id]: prev[activeFolder.id].filter(f => f.uri !== fileToEdit.uri)
                   }));
                 }
                 setIsFileOptionsOpen(false);
               }}
             >
               <Feather name="trash-2" size={20} color={currentTheme.text} style={{marginRight: 10}} />
               <Text style={styles.modalBtnText}>Delete File</Text>
             </Pressable>
          </View>
        </View>
      </Pressable>
    </Modal>
  );




  const renderSideNav = () => {
    const isCompact = isLandscape && windowWidth < 768;
    return (
    <View style={[styles.sideNavContainer, { 
      width: isCompact ? 90 : 250, 
      paddingHorizontal: isCompact ? 10 : 20, 
      alignItems: isCompact ? 'center' : 'stretch' 
    }]}>
      <Text style={[styles.sideNavLogoText, { fontSize: isCompact ? 24 : 40 }]}>
        {isCompact ? 'C.' : 'Cardly.'}
      </Text>
      
      <View style={styles.sideNavLinks}>
        {([
          { id: 'home', icon: 'home', label: 'Home', screen: 'HOME' },
          { id: 'search', icon: 'search', label: 'Search', screen: 'HOME' },
          { id: 'tokens', icon: 'pie-chart', label: 'Tokens', screen: 'TOKENS' },
          { id: 'mail', icon: 'mail', label: 'Inbox', screen: 'INBOX' },
          { id: 'bell', icon: 'bell', label: 'Alerts', screen: 'HOME' },
          { id: 'profile', icon: 'user', label: 'Profile', screen: 'PROFILE' },
        ] as const).map(item => {
          const isActive = currentTab === item.id;
          return (
            <View key={item.id} style={styles.sideNavBtnWrapper}>
              {isActive && <View style={styles.sideNavBtnShadow} />}
              <Pressable 
                style={({pressed}) => [
                  styles.sideNavBtn, 
                  isActive && styles.sideNavBtnActive,
                  pressed && { transform: [{translateX: 2}, {translateY: 2}] },
                  isCompact && { padding: 15, justifyContent: 'center' }
                ]}
                onPress={() => {
                  setCurrentTab(item.id as any);
                  if (item.screen) setScreen(item.screen as any);
                }}
              >
                <Feather name={item.icon as any} size={24} color={isActive ? "#000" : "#666"} />
                {!isCompact && <Text style={[styles.sideNavBtnText, isActive && styles.sideNavBtnTextActive]}>{item.label}</Text>}
              </Pressable>
            </View>
          )
        })}
      </View>
      
      <View style={{ flex: 1 }} />
      
      <View style={styles.sideNavBtnWrapper}>
        {isSettingsOpen && <View style={styles.sideNavBtnShadow} />}
        <Pressable 
          style={({pressed}) => [
            styles.sideNavBtn, 
            isSettingsOpen && styles.sideNavBtnActive,
            pressed && { transform: [{translateX: 2}, {translateY: 2}] },
            isCompact && { padding: 15, justifyContent: 'center' }
          ]}
          onPress={() => setIsSettingsOpen(true)}
        >
          <Feather name="settings" size={24} color={isSettingsOpen ? "#000" : "#666"} />
          {!isCompact && <Text style={[styles.sideNavBtnText, isSettingsOpen && styles.sideNavBtnTextActive]}>Settings</Text>}
        </Pressable>
      </View>
    </View>
  );
  };



  return (
    <View style={styles.rootContainer}>
      {isDesktop && renderSideNav()}
      <View style={[
        styles.safeArea, 
        { 
          paddingTop: Math.max(insets.top, 0),
          paddingLeft: (!isDesktop && isLandscape) ? (80 + Math.max(insets.left, 0)) : Math.max(insets.left, 0),
          paddingRight: Math.max(insets.right, 0)
        }
      ]}>
        {screen === 'HOME' && (
          <View style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={styles.container}>
              {!isDesktop && renderTopBarHome()}

              {/* Heading */}
              <Text style={styles.heading}>Review now.{"\n"}Master anytime.</Text>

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
                  style={({pressed}) => [styles.smallSortBtn, pressed && { transform: [{translateX: 2}, {translateY: 2}] }]}
                  onPress={() => setIsSortModalOpen(true)}
                >
                  <Feather name="filter" size={20} color={currentTheme.text} />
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
          <View style={[styles.container, { width: '100%', maxWidth: 700, alignSelf: 'center' }]}>
            <View style={styles.topBar}>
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

            <ScrollView style={styles.fileList} contentContainerStyle={{ padding: 20, paddingBottom: 120 }}>
              
              {/* Subfolders List */}
              {folders.filter(f => f.parentId === activeFolder.id).length > 0 && (
                <View style={{ marginBottom: 30 }}>
                  <Text style={[styles.sectionTitle, { marginBottom: 15 }]}>Subfolders</Text>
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
            />
          </View>
        )}
        {screen === 'INBOX' && !activeChat && (
          <InboxScreen theme={currentTheme} onOpenChat={(convId, otherUser) => setActiveChat({ id: convId, otherUser })} />
        )}
        {screen === 'INBOX' && activeChat && (
          <ChatScreen 
            conversationId={activeChat.id} 
            otherUser={activeChat.otherUser} 
            theme={currentTheme} 
            onBack={() => setActiveChat(null)} 
            onSharePress={() => Alert.alert('Share File', 'File browser coming soon')} 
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
            onOpenChat={(userId, otherUser) => {
              setScreen('INBOX');
              setCurrentTab('mail');
              setActiveChat({ id: 'new', otherUser });
            }} 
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

        {/* Sort Modal */}
        <Modal visible={isSortModalOpen} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.sortModalWrapper}>
              <View style={styles.sortModalShadow} />
              <View style={styles.sortModalContent}>
                <View style={styles.sortModalHeader}>
                  <Text style={styles.sortModalTitle}>Sort Collections</Text>
                  <Pressable onPress={() => setIsSortModalOpen(false)} style={({pressed}) => [styles.sortCloseBtn, pressed && { transform: [{translateX: 2}, {translateY: 2}] }]}>
                    <Feather name="x" size={24} color={currentTheme.text} />
                  </Pressable>
                </View>
                
                <ScrollView style={{ maxHeight: Dimensions.get('window').height * 0.6 }} contentContainerStyle={styles.sortOptionsContainer}>
                  {([
                    { id: 'Newest', icon: 'clock', desc: 'Recently added first' }, 
                    { id: 'Oldest', icon: 'archive', desc: 'Oldest added first' }, 
                    { id: 'A-Z', icon: 'arrow-down', desc: 'Alphabetical order' }, 
                    { id: 'Z-A', icon: 'arrow-up', desc: 'Reverse alphabetical' }
                  ] as const).map(opt => (
                    <Pressable 
                      key={opt.id}
                      style={({pressed}) => [
                        styles.sortOptionBtn, 
                        sortType === opt.id && styles.sortOptionBtnActive,
                        pressed && { transform: [{ translateX: 2 }, { translateY: 2 }] }
                      ]}
                      onPress={() => { setSortType(opt.id); setIsSortModalOpen(false); }}
                    >
                      <View style={styles.sortOptionLeft}>
                        <View style={[styles.sortIconWrapper, sortType === opt.id && styles.sortIconWrapperActive]}>
                          <Feather name={opt.icon as any} size={18} color={sortType === opt.id ? "#FFF" : "#000"} />
                        </View>
                        <View>
                          <Text style={[styles.sortOptionText, sortType === opt.id && styles.sortOptionTextActive]}>{opt.id}</Text>
                          <Text style={[styles.sortOptionDesc, sortType === opt.id && styles.sortOptionDescActive]}>{opt.desc}</Text>
                        </View>
                      </View>
                      {sortType === opt.id && <Feather name="check-circle" size={24} color={currentTheme.text} />}
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            </View>
          </View>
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
        {!isDesktop && ['HOME', 'PROFILE', 'INBOX', 'ALERTS', 'TOKENS', 'SEARCH'].includes(screen) && !isKeyboardVisible && !(screen === 'INBOX' && activeChat) && (
          <BottomNav 
            currentTab={currentTab} 
            setCurrentTab={setCurrentTab} 
            setScreen={setScreen} 
            userProfilePic={userProfilePic} 
            containerWidth={containerWidth}
          />
        )}
        
        <StatusBar barStyle="dark-content" backgroundColor="#FFFDF9" translucent={false} hidden={isLandscape} />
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
    fontWeight: '900',
    color: theme.text,
    lineHeight: 48,
    letterSpacing: -1,
    marginBottom: 30,
  },
  actionBar: {
    flexDirection: 'row',
    marginBottom: 40,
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
    marginBottom: 20,
    marginTop: 10,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: theme.text,
  },
  smallSortBtn: {
    backgroundColor: '#FFE9A6',
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 8,
    shadowColor: '#000',
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 4,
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
    gap: 15,
  },
  cardWrapper: {
    width: '47%',
    marginBottom: 30,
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
    width: '90%',
    maxWidth: 400,
    position: 'relative',
  },
  sortModalShadow: {
    position: 'absolute',
    top: 8, left: 8, right: -8, bottom: -8,
    backgroundColor: theme.border,
    borderRadius: 16,
  },
  sortModalContent: {
    backgroundColor: theme.primary,
    borderRadius: 16,
    borderWidth: 4,
    borderColor: theme.border,
    padding: 24,
  },
  sortModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    paddingBottom: 15,
    borderBottomWidth: 4,
    borderColor: theme.border,
  },
  sortModalTitle: {
    fontSize: 24,
    fontWeight: '900',
    color: theme.text,
  },
  sortCloseBtn: {
    backgroundColor: '#FFE9A6',
    padding: 6,
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
  },
  sortOptionsContainer: {
    gap: 12,
  },
  sortOptionBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: theme.primary,
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 12,
  },
  sortOptionBtnActive: {
    backgroundColor: '#FFE9A6',
  },
  sortOptionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sortIconWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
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
    fontSize: 16,
    fontWeight: '900',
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

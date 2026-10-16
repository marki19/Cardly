import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ThemeType = 'light' | 'dark' | 'system';

export interface ThemePalette {
  id: string;
  name: string;
  primary: string; // Background color
  accent: string; // The highlight color (like the yellow)
  border: string; // The solid border color (usually black or white)
  text: string;
  textSecondary: string;
}

export const THEMES: ThemePalette[] = [
  { id: 'default', name: 'Default', primary: '#FFFDF9', accent: '#FFE9A6', border: '#000000', text: '#000000', textSecondary: '#666666' },
  { id: 'bubblegum', name: 'Bubblegum', primary: '#FFEBF0', accent: '#FF6B8B', border: '#000000', text: '#000000', textSecondary: '#666666' },
  { id: 'ocean', name: 'Ocean', primary: '#E8F8F5', accent: '#4ECDC4', border: '#000000', text: '#000000', textSecondary: '#555555' },
  { id: 'lavender', name: 'Lavender', primary: '#F4F0FF', accent: '#B19BFF', border: '#000000', text: '#000000', textSecondary: '#666666' },
  { id: 'tangerine', name: 'Tangerine', primary: '#FFF5E6', accent: '#FF9F1C', border: '#000000', text: '#000000', textSecondary: '#666666' },
  { id: 'sunset', name: 'Sunset', primary: '#FFF1F0', accent: '#FF6F61', border: '#000000', text: '#000000', textSecondary: '#666666' },
];

export interface ApiKey {
  provider: 'OpenAI' | 'Anthropic' | 'Gemini' | 'Other';
  key: string;
}

export interface ConnectedAccount {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
}

export interface NotificationPrefs {
  pushEnabled: boolean;
  dailyReminders: boolean;
  syncErrors: boolean;
}

export interface AppAlert {
  id: string;
  title: string;
  message: string;
  type: 'warning' | 'info' | 'error';
  date: number;
}

interface SettingsContextType {
  // Appearance
  themeMode: ThemeType;
  setThemeMode: (mode: ThemeType) => void;
  activePaletteId: string;
  setActivePaletteId: (id: string) => void;
  currentTheme: ThemePalette;

  // Account
  accounts: ConnectedAccount[];
  addAccount: (account: ConnectedAccount) => void;
  removeAccount: (id: string) => void;
  activeAccountId: string | null;
  setActiveAccountId: (id: string) => void;

  // BYOK
  apiKeys: ApiKey[];
  setApiKeys: (keys: ApiKey[]) => void;

  // Sync
  syncEnabledFolders: Record<string, boolean>;
  toggleFolderSync: (folderId: string) => void;

  // Notifications
  notificationPrefs: NotificationPrefs;
  setNotificationPrefs: (prefs: NotificationPrefs) => void;

  // Alerts
  alerts: AppAlert[];
  addAlert: (alert: Omit<AppAlert, 'id' | 'date'>) => void;
  removeAlert: (id: string) => void;

  // Global Pomodoro
  isGlobalPomodoroActive: boolean;
  setIsGlobalPomodoroActive: (active: boolean) => void;
  globalPomodoroTimeLeft: number;
  setGlobalPomodoroTimeLeft: (time: number | ((prev: number) => number)) => void;
  globalPomodoroMode: 'focus' | 'break' | 'off';
  setGlobalPomodoroMode: (mode: 'focus' | 'break' | 'off') => void;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeMode, setThemeMode] = useState<ThemeType>('light');
  const [activePaletteId, setActivePaletteId] = useState<string>('default');
  
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([
    { id: '1', email: 'user@example.com', name: 'Demo User' }
  ]);
  const [activeAccountId, setActiveAccountId] = useState<string | null>('1');
  
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [syncEnabledFolders, setSyncEnabledFolders] = useState<Record<string, boolean>>({});
  
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>({
    pushEnabled: true,
    dailyReminders: true,
    syncErrors: true,
  });

  const [alerts, setAlerts] = useState<AppAlert[]>([]);

  // Global Pomodoro State
  const [isGlobalPomodoroActive, setIsGlobalPomodoroActive] = useState<boolean>(false);
  const [globalPomodoroTimeLeft, setGlobalPomodoroTimeLeft] = useState<number>(25 * 60);
  const [globalPomodoroMode, setGlobalPomodoroMode] = useState<'focus' | 'break' | 'off'>('off');

  useEffect(() => {
    AsyncStorage.getItem('cardly_global_pomodoro').then(data => {
      if (data) {
        try {
          const parsed = JSON.parse(data);
          if (parsed.timeLeft !== undefined) setGlobalPomodoroTimeLeft(parsed.timeLeft);
          if (parsed.isActive !== undefined) setIsGlobalPomodoroActive(parsed.isActive);
          if (parsed.mode !== undefined) setGlobalPomodoroMode(parsed.mode);
        } catch (e) {}
      }
    });
  }, []);

  useEffect(() => {
    AsyncStorage.setItem('cardly_global_pomodoro', JSON.stringify({
      timeLeft: globalPomodoroTimeLeft,
      isActive: isGlobalPomodoroActive,
      mode: globalPomodoroMode
    }));
  }, [globalPomodoroTimeLeft, isGlobalPomodoroActive, globalPomodoroMode]);

  const currentTheme = THEMES.find(t => t.id === activePaletteId) || THEMES[0];

  const addAccount = (acc: ConnectedAccount) => {
    if (accounts.length >= 2) return;
    setAccounts(prev => [...prev, acc]);
  };

  const removeAccount = (id: string) => {
    setAccounts(prev => prev.filter(a => a.id !== id));
  };

  const toggleFolderSync = (folderId: string) => {
    setSyncEnabledFolders(prev => ({
      ...prev,
      [folderId]: !prev[folderId]
    }));
  };

  const addAlert = (alert: Omit<AppAlert, 'id' | 'date'>) => {
    setAlerts(prev => [{ ...alert, id: Math.random().toString(), date: Date.now() }, ...prev]);
  };

  const removeAlert = (id: string) => {
    setAlerts(prev => prev.filter(a => a.id !== id));
  };

  return (
    <SettingsContext.Provider value={{
      themeMode, setThemeMode,
      activePaletteId, setActivePaletteId,
      currentTheme,
      accounts, addAccount, removeAccount, activeAccountId, setActiveAccountId,
      apiKeys, setApiKeys,
      syncEnabledFolders, toggleFolderSync,
      notificationPrefs, setNotificationPrefs,
      alerts, addAlert, removeAlert,
      isGlobalPomodoroActive, setIsGlobalPomodoroActive,
      globalPomodoroTimeLeft, setGlobalPomodoroTimeLeft,
      globalPomodoroMode, setGlobalPomodoroMode
    }}>
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within SettingsProvider");
  return ctx;
};

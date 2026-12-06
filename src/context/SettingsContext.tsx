import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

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
  accessToken?: string;
  refreshToken?: string;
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
  switchAccount: (id: string) => Promise<{ ok: boolean; needsReauth?: boolean; error?: string }>;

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
  
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);
  const [accountsLoaded, setAccountsLoaded] = useState<boolean>(false);
  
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

  const upsertAccountFromUser = (
    prev: ConnectedAccount[],
    acc: ConnectedAccount
  ): ConnectedAccount[] => {
    const cleaned = prev.filter(
      a => !(a.id === '1' && a.email === 'user@example.com')
    );
    const idx = cleaned.findIndex(
      a => a.id === acc.id || a.email.toLowerCase() === acc.email.toLowerCase()
    );
    if (idx >= 0) {
      const next = [...cleaned];
      next[idx] = {
        ...next[idx],
        ...acc,
        accessToken: acc.accessToken ?? next[idx].accessToken,
        refreshToken: acc.refreshToken ?? next[idx].refreshToken,
      };
      return next;
    }
    if (cleaned.length >= 2) return cleaned;
    return [...cleaned, acc];
  };

  useEffect(() => {
    let mounted = true;
    const initAccounts = async () => {
      try {
        const raw = await AsyncStorage.getItem('cardly_connected_accounts');
        if (raw && mounted) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setAccounts(parsed);
          }
        }
      } catch {
        // Ignore storage read errors
      }

      try {
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;
        if (mounted && user && !user.is_anonymous && user.email) {
          const realAcc: ConnectedAccount = {
            id: user.id,
            email: user.email,
            name: user.user_metadata?.full_name || user.user_metadata?.name || user.email.split('@')[0],
            avatarUrl: user.user_metadata?.avatar_url || user.user_metadata?.picture,
            accessToken: session.access_token,
            refreshToken: session.refresh_token,
          };
          setAccounts(prev => upsertAccountFromUser(prev, realAcc));
          setActiveAccountId(user.id);
        }
      } catch {
        // Ignore auth read errors
      } finally {
        if (mounted) setAccountsLoaded(true);
      }
    };

    void initAccounts();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      const user = nextSession?.user;
      if (user && !user.is_anonymous && user.email) {
        const realAcc: ConnectedAccount = {
          id: user.id,
          email: user.email,
          name: user.user_metadata?.full_name || user.user_metadata?.name || user.email.split('@')[0],
          avatarUrl: user.user_metadata?.avatar_url || user.user_metadata?.picture,
          accessToken: nextSession.access_token,
          refreshToken: nextSession.refresh_token,
        };
        setAccounts(prev => upsertAccountFromUser(prev, realAcc));
        setActiveAccountId(user.id);
      } else if (!nextSession) {
        setActiveAccountId(null);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!accountsLoaded) return;
    void AsyncStorage.setItem('cardly_connected_accounts', JSON.stringify(accounts));
  }, [accounts, accountsLoaded]);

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
    setAccounts(prev => upsertAccountFromUser(prev, acc));
  };

  const switchAccount = async (
    id: string
  ): Promise<{ ok: boolean; needsReauth?: boolean; error?: string }> => {
    const target = accounts.find(a => a.id === id);
    if (!target) return { ok: false, error: 'Account not found.' };

    // Snapshot current session tokens before switching away (refresh tokens rotate)
    try {
      const { data: { session: currentSession } } = await supabase.auth.getSession();
      if (currentSession?.user && !currentSession.user.is_anonymous && currentSession.user.email) {
        const currentAcc: ConnectedAccount = {
          id: currentSession.user.id,
          email: currentSession.user.email,
          name:
            currentSession.user.user_metadata?.full_name ||
            currentSession.user.user_metadata?.name ||
            currentSession.user.email.split('@')[0],
          avatarUrl:
            currentSession.user.user_metadata?.avatar_url ||
            currentSession.user.user_metadata?.picture,
          accessToken: currentSession.access_token,
          refreshToken: currentSession.refresh_token,
        };
        setAccounts(prev => upsertAccountFromUser(prev, currentAcc));
      }
    } catch {
      // Proceed with switch attempt even if snapshot failed
    }

    if (!target.refreshToken) {
      return { ok: false, needsReauth: true };
    }

    try {
      const { data, error } = await supabase.auth.setSession({
        access_token: target.accessToken || '',
        refresh_token: target.refreshToken,
      });

      if (error || !data.session || !data.user) {
        return { ok: false, needsReauth: true, error: error?.message };
      }

      const refreshedAcc: ConnectedAccount = {
        ...target,
        id: data.user.id,
        email: data.user.email || target.email,
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
      };
      setAccounts(prev => upsertAccountFromUser(prev, refreshedAcc));
      setActiveAccountId(data.user.id);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to switch account.' };
    }
  };

  const removeAccount = (id: string) => {
    setAccounts(prev => {
      const next = prev.filter(a => a.id !== id);
      if (activeAccountId === id) {
        setActiveAccountId(next[0]?.id ?? null);
      }
      return next;
    });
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
      accounts, addAccount, removeAccount, activeAccountId, setActiveAccountId, switchAccount,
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

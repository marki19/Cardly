import { useEffect, useState, useRef, useCallback } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

export interface StreakData {
  lastActiveDate: string; // YYYY-MM-DD
  dailyMinutes: number;
  streakCount: number;
  streakAwardedToday: boolean;
  history: string[]; // array of YYYY-MM-DD strings where streak was achieved
}

const STREAK_KEY = '@cardly_streak_data';
const TARGET_MINUTES = 60; // 1 hour target

const getTodayString = () => new Date().toISOString().split('T')[0];

const getYesterdayString = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().split('T')[0];
};

const syncToDatabase = async (data: StreakData) => {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      await supabase.from('profiles').update({
        streak_count: data.streakCount,
        streak_data: data as any
      }).eq('id', session.user.id);
    }
  } catch (err) {
    console.error('Streak DB sync error', err);
  }
};

export const useStreak = () => {
  const [streakData, setStreakData] = useState<StreakData | null>(null);
  const appState = useRef(AppState.currentState);
  const timerRef = useRef<any>(null);

  const initStreakSystem = useCallback(async () => {
    try {
      const today = getTodayString();
      const yesterday = getYesterdayString();
      
      // 1. Fetch remote data
      let remoteData: StreakData | null = null;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          const { data: profile } = await supabase.from('profiles').select('streak_data').eq('id', session.user.id).single();
          if (profile?.streak_data && (profile.streak_data as any).lastActiveDate) {
            remoteData = profile.streak_data as StreakData;
          }
        }
      } catch (err) { }

      // 2. Fetch local data
      const stored = await AsyncStorage.getItem(STREAK_KEY);
      let localData: StreakData | null = stored ? JSON.parse(stored) : null;
      
      // 3. Determine best data (latest lastActiveDate wins, or higher streakCount if same day)
      let bestData = localData;
      if (remoteData) {
        if (!localData) bestData = remoteData;
        else if (new Date(remoteData.lastActiveDate) > new Date(localData.lastActiveDate)) bestData = remoteData;
        else if (remoteData.lastActiveDate === localData.lastActiveDate && remoteData.streakCount > localData.streakCount) bestData = remoteData;
      }

      let data: StreakData = {
        lastActiveDate: today,
        dailyMinutes: 0,
        streakCount: 0,
        streakAwardedToday: false,
        history: [],
      };

      if (bestData) {
        if (bestData.lastActiveDate === today) {
          data = bestData;
          data.history = data.history || [];
        } else if (bestData.lastActiveDate === yesterday) {
          data = {
            lastActiveDate: today,
            dailyMinutes: 0,
            streakCount: bestData.streakCount,
            streakAwardedToday: false,
            history: bestData.history || [],
          };
        } else {
          // Missed a day! Streak reset.
          data = {
            lastActiveDate: today,
            dailyMinutes: 0,
            streakCount: 0,
            streakAwardedToday: false,
            history: [], // Cleared
          };
        }
      }

      await AsyncStorage.setItem(STREAK_KEY, JSON.stringify(data));
      setStreakData(data);
      
      // Sync the initialized/merged state back to DB
      await syncToDatabase(data);
    } catch (error) {
      console.error('Failed to init streak', error);
    }
  }, []);

  const startTimer = useCallback(() => {
    if (timerRef.current) return;
    timerRef.current = setInterval(async () => {
      try {
        const stored = await AsyncStorage.getItem(STREAK_KEY);
        if (!stored) return;
        
        const data: StreakData = JSON.parse(stored);
        const today = getTodayString();
        
        if (data.lastActiveDate !== today) {
          await initStreakSystem();
          return;
        }

        data.dailyMinutes += 1;
        let milestoneReached = false;

        if (data.dailyMinutes >= TARGET_MINUTES && !data.streakAwardedToday) {
          data.streakAwardedToday = true;
          data.streakCount += 1;
          data.history = data.history || [];
          if (!data.history.includes(today)) {
            data.history.push(today);
          }
          milestoneReached = true;
        }

        await AsyncStorage.setItem(STREAK_KEY, JSON.stringify(data));
        setStreakData(data);

        // Sync to db immediately if they just earned a streak!
        if (milestoneReached) {
          await syncToDatabase(data);
        }
      } catch (error) {
        console.error('Timer error', error);
      }
    }, 60000); // 1 minute
  }, [initStreakSystem]);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    // Initialize streak system - wrapped in async IIFE to defer setState calls
    // to a microtask, preventing cascading renders per React Compiler rules.
    (async () => {
      await initStreakSystem();
    })();

    const subscription = AppState.addEventListener('change', nextAppState => {
      if (appState.current?.match(/inactive|background/) && nextAppState === 'active') {
        // App came to foreground
        (async () => { await initStreakSystem(); })();
        startTimer();
      } else if (appState.current === 'active' && nextAppState.match(/inactive|background/)) {
        // App went to background
        stopTimer();
        // Sync to DB on backgrounding to save current minutes.
        AsyncStorage.getItem(STREAK_KEY).then(stored => {
          if (!stored) return;
          try {
            syncToDatabase(JSON.parse(stored));
          } catch (e) {
            console.warn('Background streak sync skipped', e);
          }
        });
      }
      appState.current = nextAppState;
    });

    if (appState.current === 'active') {
      startTimer();
    }

    return () => {
      subscription.remove();
      stopTimer();
    };
  }, [initStreakSystem, startTimer, stopTimer]);

  return streakData;
};

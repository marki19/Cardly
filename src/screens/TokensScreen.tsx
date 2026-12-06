import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Dimensions, useWindowDimensions, ActivityIndicator, Animated } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Svg, { Circle, G, Text as SvgText } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { ThemePalette, useSettings } from '../context/SettingsContext';

interface TokensScreenProps {
  theme: ThemePalette;
  streakData: any;
  onClose: () => void;
  onViewUsage?: () => void;
  onViewStreak?: () => void;
}

const PASTEL_GREEN = '#C5E1A5';
const PASTEL_PURPLE = '#B39DDB';
const PASTEL_ORANGE = '#FFCC80';
const PASTEL_PINK = '#F48FB1';
const BORDER_COLOR = '#000000';

interface DailyUsage {
  date: string;
  credits_used: number;
}

// Module-level persistent cache across screen navigations
let cachedTotalTokens: number | null = null;
let cachedDailyUsage: DailyUsage[] = [];
const TOKENS_CACHE_KEY = 'cardly_tokens_balance_cache';

export const TokensScreen: React.FC<TokensScreenProps> = ({ theme, streakData, onClose, onViewUsage, onViewStreak }) => {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isLandscape = windowWidth > windowHeight;
  const isDesktop = windowWidth > 768 || isLandscape;

  const [totalTokens, setTotalTokens] = useState<number | null>(cachedTotalTokens);
  const [dailyUsage, setDailyUsage] = useState<DailyUsage[]>(cachedDailyUsage);
  
  const { apiKeys } = useSettings();
  const isBYOK = apiKeys && apiKeys.length > 0;

  const getTodayString = () => new Date().toISOString().split('T')[0];

  const getCurrentWeek = () => {
    const today = new Date();
    const day = today.getDay(); // 0 (Sun) to 6 (Sat)
    const diff = today.getDate() - day + (day === 0 ? -6 : 1); // Adjust when day is Sunday
    
    const week = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(today);
      d.setDate(diff + i);
      week.push({
        label: ['M','T','W','T','F','S','S'][i],
        dateStr: d.toISOString().split('T')[0],
      });
    }
    return week;
  };
  const weekDays = getCurrentWeek();

  // Neo-Brutalist Circular Pie Chart (Token Usage)
  const renderUsageChart = (usedTokens: number) => {
    const availableTokens = totalTokens === -1 || totalTokens === 999999 ? 100 : (totalTokens || 0); 
    const capacity = usedTokens + availableTokens;
    const usedPercent = capacity > 0 ? Math.round((usedTokens / capacity) * 100) : 0;
    
    const radius = 28;
    const strokeWidth = 12;
    const circumference = 2 * Math.PI * radius;
    const strokeDashoffset = circumference - (usedPercent / 100) * circumference;

    return (
      <View style={{ alignItems: 'center', justifyContent: 'center', marginVertical: 0 }}>
        <View style={{ width: 80, height: 80, justifyContent: 'center', alignItems: 'center' }}>
          <Svg width={80} height={80} viewBox="0 0 80 80" style={{ position: 'absolute' }}>
            <G rotation="-90" origin="40, 40">
              <Circle
                cx="40" cy="40" r={radius}
                stroke="#FFF" strokeWidth={strokeWidth}
                fill="none"
              />
              <Circle
                cx="40" cy="40" r={radius}
                stroke="#FF6B8B" strokeWidth={strokeWidth}
                strokeDasharray={circumference} strokeDashoffset={strokeDashoffset}
                strokeLinecap="butt" fill="none"
              />
            </G>
          </Svg>
          <View style={{ position: 'absolute', justifyContent: 'center', alignItems: 'center' }}>
            <Text style={{ fontSize: 14, fontWeight: '900', color: '#000' }}>
              {usedPercent}%
            </Text>
            <Text style={{ fontSize: 8, fontWeight: '700', color: '#555', marginTop: -2 }}>
              USED
            </Text>
          </View>
        </View>
      </View>
    );
  };

  // Fetch token data - MUST be declared BEFORE useEffect that uses it
  const fetchTokenData = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const user_id = session.user.id;

      let currentCredits = 0;
      // 1. Get total credits — check admin_credits override first, fall back to profiles.credits
      const { data: adminCreditData } = await supabase.from('admin_credits').select('credits').eq('user_id', user_id).single();
      if (adminCreditData) {
        currentCredits = adminCreditData.credits;
        setTotalTokens(adminCreditData.credits);
      } else {
        // Fall back to profile credits
        const { data: profileData } = await supabase.from('profiles').select('credits').eq('id', user_id).single();
        currentCredits = profileData?.credits ?? 0;
        setTotalTokens(currentCredits);
      }

      // 2. Get last 5 days of usage
      const { data: usageData } = await supabase
        .from('daily_credit_usage')
        .select('date, credits_used')
        .eq('user_id', user_id)
        .order('date', { ascending: false })
        .limit(5);

      let usageList: DailyUsage[] = [];
      if (usageData) {
        usageList = usageData.reverse();
        setDailyUsage(usageList);
      }

      cachedTotalTokens = currentCredits;
      cachedDailyUsage = usageList;
      AsyncStorage.setItem(TOKENS_CACHE_KEY, JSON.stringify({ totalTokens: currentCredits, dailyUsage: usageList })).catch(() => {});
    } catch (error) {
      console.error(error);
    }
  };

  // useEffect MUST come after function declarations for React Compiler immutability rules
  useEffect(() => {
    // 1. Immediately hydrate from AsyncStorage if memory cache was empty
    if (cachedTotalTokens === null) {
      AsyncStorage.getItem(TOKENS_CACHE_KEY).then(data => {
        if (data) {
          try {
            const parsed = JSON.parse(data);
            if (parsed.totalTokens !== undefined && parsed.totalTokens !== null) {
              cachedTotalTokens = parsed.totalTokens;
              setTotalTokens(parsed.totalTokens);
            }
            if (parsed.dailyUsage && Array.isArray(parsed.dailyUsage)) {
              cachedDailyUsage = parsed.dailyUsage;
              setDailyUsage(parsed.dailyUsage);
            }
          } catch {}
        }
      });
    }

    // 2. Fetch fresh updates silently in the background using async IIFE
    (async () => { await fetchTokenData(); })();

    // Subscribe to profile credits changes
    const creditsSub = supabase
      .channel('profile_credits_changes')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles' },
        (payload) => {
          if (payload.new && (payload.new as any).credits !== undefined) {
            const newCredits = (payload.new as any).credits;
            cachedTotalTokens = newCredits;
            setTotalTokens(newCredits);
            AsyncStorage.setItem(TOKENS_CACHE_KEY, JSON.stringify({ totalTokens: newCredits, dailyUsage: cachedDailyUsage })).catch(() => {});
          }
        }
      )
      .subscribe();

    // Also subscribe to admin_credits overrides
    const adminCreditsSub = supabase
      .channel('admin_credits_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admin_credits' },
        () => {
          (async () => { await fetchTokenData(); })();
        }
      )
      .subscribe();

    // Subscribe to daily_credit_usage changes
    const usageSub = supabase
      .channel('daily_usage_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'daily_credit_usage' },
        () => {
          (async () => { await fetchTokenData(); })();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(creditsSub);
      supabase.removeChannel(adminCreditsSub);
      supabase.removeChannel(usageSub);
    };
  }, []);

  return (
    <View style={[styles.container, { backgroundColor: PASTEL_GREEN }]}>
      <View style={[styles.contentWrapper, isDesktop && styles.contentWrapperDesktop]}>
        
        <View style={styles.header}>
          <Pressable style={({pressed}) => [styles.backBtn, pressed && styles.pressed]} onPress={onClose}>
             <Feather name="arrow-left" size={24} color="#000" />
          </Pressable>
          <Text style={styles.headerTitle}>Tracking Balance</Text>
          <View style={styles.backBtn}>
            <Feather name="more-horizontal" size={24} color="#000" />
          </View>
        </View>

        <View style={styles.heroCard}>
              <View style={{ marginBottom: 10 }}>
                <Text style={styles.heroSubtitle}>{isBYOK ? 'BYOK Active' : 'Available Balance'}</Text>
                {!isBYOK && (
                  <Text style={[styles.heroTitle, { marginBottom: 5 }]}>
                    {totalTokens === -1 || totalTokens === 999999 ? '∞ Infinite' : ('$' + (totalTokens?.toLocaleString() || '0'))}
                  </Text>
                )}
              </View>

              {!isBYOK && renderUsageChart(dailyUsage.reduce((sum, d) => sum + d.credits_used, 0))}
            </View>

            {/* API Requests Bar (Moved here) */}
            <View style={[styles.statCard, { backgroundColor: '#A0E8AF', marginBottom: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={[styles.statIconWrapper, { marginBottom: 0, marginRight: 10 }]}>
                  <Feather name="server" size={14} color="#000" />
                </View>
                <Text style={[styles.statLabel, { marginBottom: 0, fontSize: 14 }]}>API Requests Sent</Text>
              </View>
              <Text style={styles.statValue}>{dailyUsage.reduce((sum, d) => sum + d.credits_used, 0)}</Text>
            </View>

            <View style={styles.statsGrid}>
              <Pressable 
                style={({ pressed }) => [styles.statCard, { backgroundColor: PASTEL_ORANGE, flex: 1 }, pressed && styles.pressedCard]} 
                onPress={onViewUsage}
              >
                <View style={styles.statIconWrapper}>
                  <Feather name="trending-up" size={14} color="#000" />
                </View>
                <Text style={styles.statLabel}>Spent Today</Text>
                <Text style={styles.statValue}>-${dailyUsage[0]?.credits_used || 0}</Text>
              </Pressable>

              <Pressable 
                style={({ pressed }) => [styles.statCard, { backgroundColor: PASTEL_PINK, flex: 1.2 }, pressed && styles.pressedCard]} 
                onPress={onViewStreak}
              >
                <View style={styles.statIconWrapper}>
                  <Feather name="zap" size={14} color="#000" />
                </View>
                <Text style={styles.statLabel}>Daily Streak</Text>
                <Text style={styles.statValue}>🔥 {streakData?.streakCount || 0}</Text>
                
                {/* Week Calendar */}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', width: '100%', marginTop: 8, marginBottom: 8 }}>
                  {weekDays.map((d, i) => {
                    const isToday = d.dateStr === getTodayString();
                    const ignited = streakData?.history?.includes(d.dateStr) || (isToday && streakData?.streakAwardedToday);
                    return (
                      <View key={i} style={{ alignItems: 'center' }}>
                        <Text style={{ 
                          fontSize: 8, 
                          fontWeight: '800', 
                          marginBottom: 3, 
                          color: isToday ? '#FFF' : '#000',
                          textShadowColor: isToday ? '#000' : 'transparent',
                          textShadowOffset: isToday ? { width: 1, height: 1 } : undefined,
                          textShadowRadius: 0
                        }}>
                          {d.label}
                        </Text>
                        <View style={{ 
                          width: 14, height: 14, borderRadius: 7, 
                          backgroundColor: ignited ? '#FF4500' : '#FFF', 
                          borderWidth: 2, borderColor: '#000', 
                          justifyContent: 'center', alignItems: 'center' 
                        }}>
                          {ignited && <Feather name="zap" size={8} color="#FFF" />}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </Pressable>
            </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentWrapper: {
    padding: 10,
    paddingTop: 10,
    flex: 1,
    justifyContent: 'flex-start',
  },
  contentWrapperDesktop: {
    maxWidth: 800,
    alignSelf: 'center',
    width: '100%',
    paddingTop: 15,
  },
  pressed: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  pressedCard: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
    shadowOffset: { width: 2, height: 2 },
    elevation: 2,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#000',
    letterSpacing: -0.5,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: BORDER_COLOR,
    backgroundColor: '#FFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  heroCard: {
    backgroundColor: PASTEL_PURPLE,
    borderRadius: 20,
    borderWidth: 4,
    borderColor: BORDER_COLOR,
    padding: 15,
    marginBottom: 10,
    // Hard shadow
    shadowColor: BORDER_COLOR,
    shadowOffset: { width: 6, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 8,
  },
  heroSubtitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000',
    marginBottom: 4,
  },
  heroTitle: {
    fontSize: 32,
    fontWeight: '900',
    color: '#000',
    letterSpacing: -1,
    marginBottom: 6,
  },
  chartContainer: {
    marginTop: 10,
    alignItems: 'center',
  },
  chartInner: {
    width: '100%',
    position: 'relative',
    alignItems: 'center',
  },
  chartHighlight: {
    backgroundColor: '#333',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    position: 'absolute',
    top: -15,
    left: '25%',
    zIndex: 10,
  },
  chartHighlightText: {
    color: '#FFF',
    fontWeight: '900',
    fontSize: 12,
  },
  barsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    height: 180,
    paddingTop: 10,
  },
  barColumn: {
    alignItems: 'center',
    flex: 1,
  },
  barOuter: {
    width: '70%',
    maxWidth: 45,
    height: 140,
    backgroundColor: '#FFF',
    borderWidth: 3,
    borderColor: BORDER_COLOR,
    borderRadius: 40,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  barFill: {
    width: '100%',
    borderTopWidth: 3,
    borderColor: BORDER_COLOR,
  },
  barLabel: {
    marginTop: 12,
    fontSize: 12,
    fontWeight: '800',
    color: '#000',
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  statCard: {
    borderRadius: 16,
    borderWidth: 3,
    borderColor: BORDER_COLOR,
    padding: 12,
    // Hard shadow
    shadowColor: BORDER_COLOR,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 4,
  },
  statIconWrapper: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: BORDER_COLOR,
    backgroundColor: '#FFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#000',
    marginBottom: 2,
  },
  statValue: {
    fontSize: 20,
    fontWeight: '900',
    color: '#000',
  }
});
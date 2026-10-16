import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Dimensions, useWindowDimensions, ActivityIndicator, Animated } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Svg, { Circle, G, Text as SvgText } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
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

export const TokensScreen: React.FC<TokensScreenProps> = ({ theme, streakData, onClose, onViewUsage, onViewStreak }) => {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isLandscape = windowWidth > windowHeight;
  const isDesktop = windowWidth > 768 || isLandscape;

  const [totalTokens, setTotalTokens] = useState<number | null>(null);
  const [dailyUsage, setDailyUsage] = useState<DailyUsage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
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

  useEffect(() => {
    fetchTokenData();

    // Subscribe to profile credits changes
    const creditsSub = supabase
      .channel('profile_credits_changes')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles' },
        (payload) => {
          if (payload.new && (payload.new as any).credits !== undefined) {
            setTotalTokens((payload.new as any).credits);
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
          fetchTokenData(); // Re-fetch to pick up admin override
        }
      )
      .subscribe();

    // Subscribe to daily_credit_usage changes
    const usageSub = supabase
      .channel('daily_usage_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'daily_credit_usage' },
        (payload) => {
          fetchTokenData(); // Re-fetch the 5 days list to keep it simple and accurate
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(creditsSub);
      supabase.removeChannel(adminCreditsSub);
      supabase.removeChannel(usageSub);
    };
  }, []);

  const fetchTokenData = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const user_id = session.user.id;

      // 1. Get total credits — check admin_credits override first, fall back to profiles.credits
      const { data: adminCreditData } = await supabase.from('admin_credits').select('credits').eq('user_id', user_id).single();
      if (adminCreditData) {
        setTotalTokens(adminCreditData.credits);
      } else {
        // Fall back to profile credits
        const { data: profileData } = await supabase.from('profiles').select('credits').eq('id', user_id).single();
        setTotalTokens(profileData?.credits ?? 0);
      }

      // 2. Get last 5 days of usage
      const { data: usageData } = await supabase
        .from('daily_credit_usage')
        .select('date, credits_used')
        .eq('user_id', user_id)
        .order('date', { ascending: false })
        .limit(5);

      if (usageData) {
        // Reverse to show chronological order (oldest to newest left to right)
        setDailyUsage(usageData.reverse());
      }
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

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
          {/* Perfectly Centered Text Using React Native View */}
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

        {isLoading ? (
          <View style={{ gap: 20 }}>
            {/* Hero Skeleton */}
            <View style={{ position: 'relative' }}>
              <View style={[styles.heroCard, { backgroundColor: '#000', position: 'absolute', top: 6, left: 6, right: -6, bottom: -6 }]} />
              <Animated.View style={[styles.heroCard, { backgroundColor: '#F5F0E8', height: 250, overflow: 'hidden' }]}>
                <View style={{ padding: 20, gap: 12 }}>
                  <View style={{ width: 120, height: 14, backgroundColor: '#E8E0D0', borderRadius: 8, borderWidth: 2, borderColor: '#000' }} />
                  <View style={{ width: 180, height: 36, backgroundColor: '#FFE9A6', borderRadius: 10, borderWidth: 3, borderColor: '#000' }} />
                  <View style={{ width: '60%', height: 12, backgroundColor: '#E8E0D0', borderRadius: 8, borderWidth: 2, borderColor: '#000', marginTop: 8 }} />
                </View>
                <View style={{ alignItems: 'center', marginTop: 10 }}>
                  <View style={{ width: 130, height: 130, borderRadius: 65, backgroundColor: '#FFE9A6', borderWidth: 4, borderColor: '#000' }} />
                </View>
              </Animated.View>
            </View>

            {/* Status Bar Skeleton */}
            <View style={{ position: 'relative' }}>
              <View style={[styles.statCard, { backgroundColor: '#000', position: 'absolute', top: 5, left: 5, right: -5, bottom: -5 }]} />
              <View style={[styles.statCard, { backgroundColor: '#F5F0E8', height: 70, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, gap: 12 }]}>
                <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: '#C1FF9B', borderWidth: 2, borderColor: '#000' }} />
                <View style={{ flex: 1, gap: 6 }}>
                  <View style={{ width: '70%', height: 14, backgroundColor: '#E8E0D0', borderRadius: 6, borderWidth: 2, borderColor: '#000' }} />
                  <View style={{ width: '40%', height: 10, backgroundColor: '#E8E0D0', borderRadius: 6, borderWidth: 2, borderColor: '#000' }} />
                </View>
              </View>
            </View>

            {/* Grid Skeleton */}
            <View style={styles.statsGrid}>
              <View style={{ flex: 1, position: 'relative' }}>
                <View style={[styles.statCard, { backgroundColor: '#000', position: 'absolute', top: 5, left: 5, right: -5, bottom: -5 }]} />
                <View style={[styles.statCard, { backgroundColor: '#FFD166', height: 160, padding: 16, justifyContent: 'space-between' }]}>
                  <View style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: '#FFF', borderWidth: 2, borderColor: '#000' }} />
                  <View style={{ gap: 6 }}>
                    <View style={{ width: '50%', height: 28, backgroundColor: '#FFF', borderRadius: 8, borderWidth: 2, borderColor: '#000' }} />
                    <View style={{ width: '70%', height: 10, backgroundColor: '#FFF', borderRadius: 6, borderWidth: 2, borderColor: '#000' }} />
                  </View>
                </View>
              </View>
              <View style={{ flex: 1.2, position: 'relative' }}>
                <View style={[styles.statCard, { backgroundColor: '#000', position: 'absolute', top: 5, left: 5, right: -5, bottom: -5 }]} />
                <View style={[styles.statCard, { backgroundColor: '#B19BFF', height: 160, padding: 16, justifyContent: 'space-between' }]}>
                  <View style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: '#FFF', borderWidth: 2, borderColor: '#000' }} />
                  <View style={{ gap: 6 }}>
                    <View style={{ width: '40%', height: 28, backgroundColor: '#FFF', borderRadius: 8, borderWidth: 2, borderColor: '#000' }} />
                    <View style={{ width: '80%', height: 10, backgroundColor: '#FFF', borderRadius: 6, borderWidth: 2, borderColor: '#000' }} />
                  </View>
                </View>
              </View>
            </View>
          </View>
        ) : (
          <>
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

                {/* Fire Bar */}
                <View style={{ height: 12, backgroundColor: '#FFF', borderRadius: 6, overflow: 'hidden', borderWidth: 2, borderColor: '#000' }}>
                  <LinearGradient
                    colors={['#FFB347', '#FF7B00', '#FF4500']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={{ 
                      width: `${Math.min(((streakData?.dailyMinutes || 0) / 60) * 100, 100)}%`, 
                      height: '100%', 
                    }} 
                  />
                </View>
                <Text style={{ fontSize: 10, fontWeight: '900', marginTop: 5, color: '#000', textAlign: 'right' }}>
                  {streakData?.dailyMinutes || 0} / 60 MINS
                </Text>
              </Pressable>
            </View>
          </>
        )}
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
    // The background color is applied inline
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

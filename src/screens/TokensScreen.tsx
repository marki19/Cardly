import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Svg, { Circle, G } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { ThemePalette, useSettings } from '../context/SettingsContext';
import { useLayout } from '../hooks/useLayout';
import { formatDollars } from '../utils/credits';
import { saveWidgetCredits } from '../widgets/widgetStorage';

interface TokensScreenProps {
  theme: ThemePalette;
  streakData: any;
  onClose: () => void;
  onViewUsage?: () => void;
  onViewStreak?: () => void;
}

const PASTEL_PURPLE = '#C4B5FD';
const PASTEL_ORANGE = '#FFD166';
const PASTEL_PINK = '#FF9EBB';
const PASTEL_TEAL = '#4ECDC4';

interface DailyUsage {
  date: string;
  credits_used: number;
}

// Module-level persistent cache across screen navigations
let cachedTotalTokens: number | null = null;
let cachedDailyUsage: DailyUsage[] = [];
const TOKENS_CACHE_KEY = 'cardly_tokens_balance_cache';

export const TokensScreen: React.FC<TokensScreenProps> = ({
  theme,
  streakData,
  onClose,
  onViewUsage,
  onViewStreak,
}) => {
  const { navMode, contentMax } = useLayout();
  const isDesktop = navMode !== 'bottom';

  const [totalTokens, setTotalTokens] = useState<number | null>(cachedTotalTokens);
  const [dailyUsage, setDailyUsage] = useState<DailyUsage[]>(cachedDailyUsage);

  const { apiKeys } = useSettings();
  const isBYOK = apiKeys && apiKeys.length > 0;

  const getTodayString = () => new Date().toISOString().split('T')[0];

  const getCurrentWeek = () => {
    const today = new Date();
    const day = today.getDay();
    const diff = today.getDate() - day + (day === 0 ? -6 : 1);

    const week = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(today);
      d.setDate(diff + i);
      week.push({
        label: ['M', 'T', 'W', 'T', 'F', 'S', 'S'][i],
        dateStr: d.toISOString().split('T')[0],
      });
    }
    return week;
  };
  const weekDays = getCurrentWeek();

  const renderUsageChart = (usedTokens: number) => {
    const availableTokens = totalTokens === -1 || totalTokens === 999999 ? 100 : (totalTokens || 0);
    const capacity = usedTokens + availableTokens;
    const usedPercent = capacity > 0 ? Math.round((usedTokens / capacity) * 100) : 0;

    const radius = 32;
    const strokeWidth = 11;
    const circumference = 2 * Math.PI * radius;
    const strokeDashoffset = circumference - (usedPercent / 100) * circumference;

    return (
      <View style={styles.ringWrap}>
        <View style={[styles.ringBgCircle, { borderColor: theme.border }]}>
          <Svg width={88} height={88} viewBox="0 0 88 88" style={{ position: 'absolute' }}>
            <G rotation="-90" origin="44, 44">
              <Circle
                cx="44"
                cy="44"
                r={radius}
                stroke="#F3EFE6"
                strokeWidth={strokeWidth}
                fill="none"
              />
              <Circle
                cx="44"
                cy="44"
                r={radius}
                stroke="#FF6B8B"
                strokeWidth={strokeWidth}
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                fill="none"
              />
            </G>
          </Svg>
          <View style={styles.ringCenter}>
            <Text style={styles.ringPercent}>{usedPercent}%</Text>
            <Text style={styles.ringSub}>USED</Text>
          </View>
        </View>
      </View>
    );
  };

  const fetchTokenData = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const user_id = session.user.id;

      let currentCredits = 0;
      const { data: adminCreditData } = await supabase
        .from('admin_credits')
        .select('credits')
        .eq('user_id', user_id)
        .single();
      if (adminCreditData) {
        currentCredits = adminCreditData.credits;
        setTotalTokens(adminCreditData.credits);
      } else {
        const { data: profileData } = await supabase
          .from('profiles')
          .select('credits')
          .eq('id', user_id)
          .single();
        currentCredits = profileData?.credits ?? 0;
        setTotalTokens(currentCredits);
      }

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
      void saveWidgetCredits({
        creditsCents: currentCredits,
        dailyCapCents: session.user.is_anonymous ? 100 : 1000,
        isGuest: Boolean(session.user.is_anonymous),
      });
      AsyncStorage.setItem(
        TOKENS_CACHE_KEY,
        JSON.stringify({ totalTokens: currentCredits, dailyUsage: usageList })
      ).catch(() => {});
    } catch (error) {
      console.error(error);
    }
  };

  useEffect(() => {
    if (cachedTotalTokens === null) {
      AsyncStorage.getItem(TOKENS_CACHE_KEY).then((data) => {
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

    (async () => {
      await fetchTokenData();
    })();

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
            AsyncStorage.setItem(
              TOKENS_CACHE_KEY,
              JSON.stringify({ totalTokens: newCredits, dailyUsage: cachedDailyUsage })
            ).catch(() => {});
          }
        }
      )
      .subscribe();

    const adminCreditsSub = supabase
      .channel('admin_credits_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admin_credits' },
        () => {
          (async () => {
            await fetchTokenData();
          })();
        }
      )
      .subscribe();

    const usageSub = supabase
      .channel('daily_usage_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'daily_credit_usage' },
        () => {
          (async () => {
            await fetchTokenData();
          })();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(creditsSub);
      supabase.removeChannel(adminCreditsSub);
      supabase.removeChannel(usageSub);
    };
  }, []);

  const todayStr = getTodayString();
  const totalRecentUsed = dailyUsage.reduce((sum, d) => sum + d.credits_used, 0);
  const spentToday = dailyUsage.find((d) => d.date === todayStr)?.credits_used ?? 0;

  // Build 5-day chart buckets ending today
  const last5Days = Array.from({ length: 5 }, (_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() - (4 - idx));
    const dateStr = d.toISOString().split('T')[0];
    const match = dailyUsage.find((u) => u.date === dateStr);
    return {
      dateStr,
      label: d.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3),
      used: match?.credits_used ?? 0,
      isToday: dateStr === todayStr,
    };
  });
  const maxDayUsed = Math.max(1, ...last5Days.map((d) => d.used));

  return (
    <View style={[styles.container, { backgroundColor: theme.primary }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: isDesktop ? contentMax : 700, alignSelf: 'center', width: '100%' },
        ]}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.iconBtnWrap}>
            <View style={[styles.iconBtnShadow, { backgroundColor: theme.border }]} />
            <Pressable
              style={({ pressed }) => [
                styles.iconBtn,
                { borderColor: theme.border, backgroundColor: '#FFF' },
                pressed && styles.pressed,
              ]}
              onPress={onClose}
            >
              <Feather name="arrow-left" size={22} color="#000" />
            </Pressable>
          </View>

          <Text style={[styles.headerTitle, { color: theme.text }]}>Tracking Balance</Text>

          <View style={{ width: 42 }} />
        </View>

        {/* Hero Balance Card */}
        <View style={styles.cardWrap}>
          <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 20 }]} />
          <View style={[styles.heroCard, { borderColor: theme.border }]}>
            <View style={styles.heroLeft}>
              <View style={[styles.pillBadge, { borderColor: theme.border }]}>
                <Text style={styles.pillBadgeText}>
                  {isBYOK ? 'BYOK ACTIVE' : 'AVAILABLE BALANCE'}
                </Text>
              </View>
              <Text style={styles.heroTitle} numberOfLines={1} adjustsFontSizeToFit>
                {isBYOK
                  ? 'Own Key'
                  : totalTokens === -1 || totalTokens === 999999
                  ? '∞ Infinite'
                  : formatDollars(totalTokens)}
              </Text>
              <Text style={styles.heroHint}>
                {isBYOK
                  ? 'Using your personal AI API key'
                  : `${formatDollars(totalRecentUsed)} used in last 5 days`}
              </Text>
            </View>

            {!isBYOK && renderUsageChart(totalRecentUsed)}
          </View>
        </View>

        {/* 2-Column Stats Row */}
        <View style={styles.statsGrid}>
          {/* Spent Today */}
          <View style={[styles.cardWrap, { flex: 1, marginBottom: 0 }]}>
            <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 18 }]} />
            <Pressable
              style={({ pressed }) => [
                styles.statCard,
                { backgroundColor: PASTEL_ORANGE, borderColor: theme.border },
                pressed && styles.pressedCard,
              ]}
              onPress={onViewUsage}
            >
              <View style={styles.statTopRow}>
                <View style={[styles.statIconWrapper, { borderColor: theme.border }]}>
                  <Feather name="trending-up" size={14} color="#000" />
                </View>
                <Feather name="chevron-right" size={16} color="#000" style={{ opacity: 0.6 }} />
              </View>
              <Text style={styles.statLabel}>Spent Today</Text>
              <Text style={styles.statValue}>-{formatDollars(spentToday)}</Text>
              <Text style={styles.statFooter}>Tap for breakdown</Text>
            </Pressable>
          </View>

          {/* Daily Streak */}
          <View style={[styles.cardWrap, { flex: 1.15, marginBottom: 0 }]}>
            <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 18 }]} />
            <Pressable
              style={({ pressed }) => [
                styles.statCard,
                { backgroundColor: PASTEL_PINK, borderColor: theme.border },
                pressed && styles.pressedCard,
              ]}
              onPress={onViewStreak}
            >
              <View style={styles.statTopRow}>
                <View style={[styles.statIconWrapper, { borderColor: theme.border }]}>
                  <Feather name="zap" size={14} color="#000" />
                </View>
                <Feather name="chevron-right" size={16} color="#000" style={{ opacity: 0.6 }} />
              </View>
              <Text style={styles.statLabel}>Daily Streak</Text>
              <Text style={styles.statValue}>🔥 {streakData?.streakCount || 0}</Text>

              <View style={styles.weekRow}>
                {weekDays.map((d, i) => {
                  const isToday = d.dateStr === todayStr;
                  const ignited =
                    streakData?.history?.includes(d.dateStr) ||
                    (isToday && streakData?.streakAwardedToday);
                  return (
                    <View key={i} style={{ alignItems: 'center' }}>
                      <Text
                        style={[
                          styles.weekDayText,
                          isToday && { fontWeight: '900', textDecorationLine: 'underline' },
                        ]}
                      >
                        {d.label}
                      </Text>
                      <View
                        style={[
                          styles.weekDot,
                          {
                            backgroundColor: ignited ? '#FF4500' : '#FFF',
                            borderColor: theme.border,
                          },
                        ]}
                      >
                        {ignited && <Feather name="zap" size={8} color="#FFF" />}
                      </View>
                    </View>
                  );
                })}
              </View>
            </Pressable>
          </View>
        </View>

        {/* 5-Day Activity Chart */}
        <View style={[styles.cardWrap, { marginTop: 14 }]}>
          <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 20 }]} />
          <Pressable
            style={({ pressed }) => [
              styles.chartCard,
              { borderColor: theme.border },
              pressed && styles.pressedCard,
            ]}
            onPress={onViewUsage}
          >
            <View style={styles.chartHeader}>
              <View>
                <Text style={styles.chartTitle}>5-Day Credit Activity</Text>
                <Text style={styles.chartSub}>Daily AI usage history</Text>
              </View>
              <View style={[styles.pillBadge, { backgroundColor: PASTEL_TEAL, borderColor: theme.border }]}>
                <Text style={styles.pillBadgeText}>{formatDollars(totalRecentUsed)} TOTAL</Text>
              </View>
            </View>

            <View style={styles.barsRow}>
              {last5Days.map((day) => {
                const pct = Math.max(8, Math.round((day.used / maxDayUsed) * 100));
                return (
                  <View key={day.dateStr} style={styles.barColumn}>
                    <Text style={styles.barCount}>{formatDollars(day.used)}</Text>
                    <View style={[styles.barOuter, { borderColor: theme.border }]}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            height: `${pct}%`,
                            backgroundColor: day.isToday ? PASTEL_ORANGE : PASTEL_TEAL,
                            borderTopWidth: day.used > 0 ? 3 : 0,
                            borderColor: theme.border,
                          },
                        ]}
                      />
                    </View>
                    <Text
                      style={[
                        styles.barLabel,
                        day.isToday && { fontWeight: '900', color: '#000' },
                      ]}
                    >
                      {day.isToday ? 'Today' : day.label}
                    </Text>
                  </View>
                );
              })}
            </View>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
  },
  pressed: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  pressedCard: {
    transform: [{ translateX: 3 }, { translateY: 3 }],
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  iconBtnWrap: {
    position: 'relative',
    width: 42,
    height: 42,
  },
  iconBtnShadow: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: -3,
    bottom: -3,
    borderRadius: 21,
  },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardWrap: {
    position: 'relative',
    marginBottom: 14,
  },
  cardShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: -4,
    bottom: -4,
  },
  heroCard: {
    backgroundColor: PASTEL_PURPLE,
    borderRadius: 20,
    borderWidth: 3.5,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroLeft: {
    flex: 1,
  },
  pillBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFDF9',
    borderWidth: 2.5,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 8,
  },
  pillBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
    color: '#000',
  },
  heroTitle: {
    fontSize: 38,
    fontWeight: '900',
    color: '#000',
    letterSpacing: -1.5,
  },
  heroHint: {
    fontSize: 12,
    fontWeight: '700',
    color: '#222',
    marginTop: 4,
  },
  ringWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringBgCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#FFFDF9',
    borderWidth: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  ringCenter: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  ringPercent: {
    fontSize: 15,
    fontWeight: '900',
    color: '#000',
  },
  ringSub: {
    fontSize: 8,
    fontWeight: '800',
    color: '#555',
    marginTop: -2,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 14,
  },
  statCard: {
    borderRadius: 18,
    borderWidth: 3.5,
    padding: 14,
    minHeight: 148,
    justifyContent: 'space-between',
  },
  statTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  statIconWrapper: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    backgroundColor: '#FFFDF9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000',
  },
  statValue: {
    fontSize: 26,
    fontWeight: '900',
    color: '#000',
    letterSpacing: -0.8,
    marginVertical: 2,
  },
  statFooter: {
    fontSize: 11,
    fontWeight: '700',
    color: '#222',
    opacity: 0.75,
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    marginTop: 6,
  },
  weekDayText: {
    fontSize: 9,
    fontWeight: '700',
    marginBottom: 3,
    color: '#000',
  },
  weekDot: {
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chartCard: {
    backgroundColor: '#FFFDF9',
    borderRadius: 20,
    borderWidth: 3.5,
    padding: 16,
  },
  chartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  chartTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000',
    letterSpacing: -0.3,
  },
  chartSub: {
    fontSize: 12,
    fontWeight: '600',
    color: '#555',
  },
  barsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 136,
    gap: 10,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    height: '100%',
    justifyContent: 'flex-end',
  },
  barCount: {
    fontSize: 11,
    fontWeight: '800',
    color: '#000',
    marginBottom: 4,
  },
  barOuter: {
    width: '100%',
    maxWidth: 42,
    height: 88,
    backgroundColor: '#F3EFE6',
    borderWidth: 2.5,
    borderRadius: 12,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  barFill: {
    width: '100%',
  },
  barLabel: {
    marginTop: 6,
    fontSize: 11,
    fontWeight: '700',
    color: '#555',
  },
});

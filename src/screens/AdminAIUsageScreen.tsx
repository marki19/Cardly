import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/edgeFunctions';
import { ThemePalette } from '../context/SettingsContext';

interface UsageEntry {
  id: string;
  user_id: string;
  provider: string;
  model: string;
  flashcard_count: number;
  status: string;
  error_message: string | null;
  is_byok: boolean;
  created_at: string;
}

interface AdminAIUsageScreenProps {
  theme: ThemePalette;
  onBack: () => void;
}

export function AdminAIUsageScreen({ theme, onBack }: AdminAIUsageScreenProps) {
  const insets = useSafeAreaInsets();
  const [usage, setUsage] = useState<UsageEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [days, setDays] = useState(7);

  const fetchUsage = useCallback(async () => {
    try {
      const { data, error } = await supabase.functions.invoke('admin-action', {
        body: { action: 'get_ai_usage', payload: { days } },
      });
      if (error) throw new Error(await functionErrorMessage(error, 'Failed to load AI usage.'));
      if (data?.error) throw new Error(data.error);
      setUsage(data.usage || []);
    } catch (e: any) {
      console.error('AI usage error:', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [days]);

  useEffect(() => {
    void (async () => { await fetchUsage(); })();
  }, [fetchUsage]);

  const onRefresh = () => { setRefreshing(true); fetchUsage(); };

  // Aggregate stats
  const totalRequests = usage.length;
  const totalFlashcards = usage.reduce((sum, u) => sum + (u.flashcard_count || 0), 0);
  const failures = usage.filter(u => u.status === 'failed').length;
  const byokCount = usage.filter(u => u.is_byok).length;

  // Provider breakdown
  const providerMap: Record<string, { requests: number; flashcards: number; failures: number }> = {};
  usage.forEach(u => {
    if (!providerMap[u.provider]) {
      providerMap[u.provider] = { requests: 0, flashcards: 0, failures: 0 };
    }
    providerMap[u.provider].requests++;
    providerMap[u.provider].flashcards += u.flashcard_count || 0;
    if (u.status === 'failed') providerMap[u.provider].failures++;
  });

  const DAY_OPTIONS = [1, 7, 30];

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: theme.primary, paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={theme.text} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.primary, paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={onBack} style={styles.backBtn}>
          <Feather name="arrow-left" size={22} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>AI Usage</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Day filter */}
      <View style={styles.dayFilter}>
        {DAY_OPTIONS.map(d => (
          <Pressable
            key={d}
            onPress={() => setDays(d)}
            style={[
              styles.dayChip,
              {
                backgroundColor: days === d ? '#FFD16622' : theme.primary,
                borderColor: days === d ? '#FFD166' : theme.border,
              },
            ]}
          >
            <Text style={[styles.dayText, { color: days === d ? '#FFD166' : theme.text + '88' }]}>
              {d === 1 ? 'Today' : `${d}d`}
            </Text>
          </Pressable>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.text} />}
      >
        {/* Summary Cards */}
        <View style={styles.summaryRow}>
          <View style={[styles.summaryCard, { backgroundColor: theme.primary, borderColor: theme.border }]}>
            <View style={[styles.summaryCardShadow, { backgroundColor: theme.border }]} />
            <Text style={[styles.summaryValue, { color: '#4ECDC4' }]}>{totalRequests}</Text>
            <Text style={[styles.summaryLabel, { color: theme.text + '88' }]}>Requests</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: theme.primary, borderColor: theme.border }]}>
            <View style={[styles.summaryCardShadow, { backgroundColor: theme.border }]} />
            <Text style={[styles.summaryValue, { color: '#FFD166' }]}>{totalFlashcards}</Text>
            <Text style={[styles.summaryLabel, { color: theme.text + '88' }]}>Flashcards</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: theme.primary, borderColor: theme.border }]}>
            <View style={[styles.summaryCardShadow, { backgroundColor: theme.border }]} />
            <Text style={[styles.summaryValue, { color: '#FF6B8B' }]}>{failures}</Text>
            <Text style={[styles.summaryLabel, { color: theme.text + '88' }]}>Failures</Text>
          </View>
        </View>

        {byokCount > 0 && (
          <View style={[styles.byokBanner, { backgroundColor: '#B8E98622', borderColor: '#B8E986' }]}>
            <Feather name="key" size={14} color="#B8E986" />
            <Text style={[styles.byokText, { color: '#B8E986' }]}>{byokCount} BYOK request{byokCount !== 1 ? 's' : ''}</Text>
          </View>
        )}

        {/* Provider Breakdown */}
        <Text style={[styles.sectionTitle, { color: theme.text }]}>Provider Breakdown</Text>
        {Object.keys(providerMap).length === 0 ? (
          <Text style={[styles.emptyText, { color: theme.text + '44' }]}>No data for this period</Text>
        ) : (
          Object.entries(providerMap)
            .sort(([, a], [, b]) => b.requests - a.requests)
            .map(([provider, data]) => (
              <View key={provider} style={[styles.providerCard, { backgroundColor: theme.primary, borderColor: theme.border }]}>
                <View style={[styles.providerCardShadow, { backgroundColor: theme.border }]} />
                <View style={styles.providerHeader}>
                  <Text style={[styles.providerName, { color: theme.text }]} numberOfLines={1}>{provider}</Text>
                  <View style={[styles.reqBadge, { backgroundColor: '#4ECDC422' }]}>
                    <Text style={[styles.reqBadgeText, { color: '#4ECDC4' }]}>{data.requests} req</Text>
                  </View>
                </View>
                <View style={styles.providerMeta}>
                  <Text style={[styles.providerStat, { color: theme.text + '88' }]}>
                    ⚡ {data.flashcards} cards
                  </Text>
                  {data.failures > 0 && (
                    <Text style={[styles.providerStat, { color: '#FF6B8B' }]}>
                      ❌ {data.failures} fail{data.failures !== 1 ? 's' : ''}
                    </Text>
                  )}
                </View>
                {/* Simple bar */}
                <View style={[styles.bar, { backgroundColor: theme.border + '44' }]}>
                  <View style={[
                    styles.barFill,
                    {
                      backgroundColor: '#4ECDC4',
                      width: `${Math.min(100, (data.requests / totalRequests) * 100)}%` as any,
                    },
                  ]} />
                </View>
              </View>
            ))
        )}

        {/* Recent Activity */}
        <Text style={[styles.sectionTitle, { color: theme.text }]}>Recent Activity</Text>
        {usage.slice(0, 20).map(entry => (
          <View key={entry.id} style={[styles.activityRow, { borderBottomColor: theme.border + '33' }]}>
            <View style={[
              styles.statusDot,
              { backgroundColor: entry.status === 'success' ? '#B8E986' : '#FF6B8B' },
            ]} />
            <View style={styles.activityInfo}>
              <Text style={[styles.activityProvider, { color: theme.text }]} numberOfLines={1}>
                {entry.provider} → {entry.model}
              </Text>
              <Text style={[styles.activityMeta, { color: theme.text + '66' }]}>
                {entry.flashcard_count} cards • {new Date(entry.created_at).toLocaleString()}
                {entry.is_byok ? ' • BYOK' : ''}
              </Text>
            </View>
          </View>
        ))}

        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 14,
  },
  backBtn: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '900', letterSpacing: -0.5 },
  dayFilter: { flexDirection: 'row', paddingHorizontal: 16, gap: 8, marginBottom: 16 },
  dayChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10, borderWidth: 2 },
  dayText: { fontSize: 13, fontWeight: '800' },
  scrollContent: { paddingHorizontal: 16 },
  summaryRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  summaryCard: {
    flex: 1, borderRadius: 14, borderWidth: 2.5,
    padding: 14, alignItems: 'center', position: 'relative',
  },
  summaryCardShadow: {
    position: 'absolute', top: 3, left: 0, right: -3,
    bottom: -3, borderRadius: 14, zIndex: -1,
  },
  summaryValue: { fontSize: 24, fontWeight: '900', letterSpacing: -1 },
  summaryLabel: { fontSize: 11, fontWeight: '700', marginTop: 2 },
  byokBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderRadius: 10, borderWidth: 1.5, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 16,
  },
  byokText: { fontSize: 12, fontWeight: '700' },
  sectionTitle: { fontSize: 16, fontWeight: '900', marginBottom: 12, letterSpacing: -0.3 },
  emptyText: { fontSize: 14, fontWeight: '600', textAlign: 'center', marginVertical: 20 },
  providerCard: {
    borderRadius: 14, borderWidth: 2.5, padding: 14,
    marginBottom: 10, position: 'relative',
  },
  providerCardShadow: {
    position: 'absolute', top: 3, left: 0, right: -3,
    bottom: -3, borderRadius: 14, zIndex: -1,
  },
  providerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  providerName: { fontSize: 14, fontWeight: '800', flex: 1, letterSpacing: -0.3 },
  reqBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  reqBadgeText: { fontSize: 11, fontWeight: '800' },
  providerMeta: { flexDirection: 'row', gap: 14, marginBottom: 8 },
  providerStat: { fontSize: 12, fontWeight: '700' },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  activityRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 10, borderBottomWidth: 1,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  activityInfo: { flex: 1 },
  activityProvider: { fontSize: 13, fontWeight: '700' },
  activityMeta: { fontSize: 11, fontWeight: '600', marginTop: 2 },
});

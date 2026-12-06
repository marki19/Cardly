import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator,
  RefreshControl, useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { ThemePalette } from '../context/SettingsContext';

interface DashboardStats {
  totalUsers: number;
  todayGenerations: number;
  providerStats: Record<string, { requests: number; failures: number }>;
  totalCreditsGranted: number;
  totalCreditsInSystem: number;
}

interface StatCardProps {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  value: number;
  color: string;
  width: number;
  theme: ThemePalette;
  onPress?: () => void;
}

function StatCard({ icon, label, value, color, width, theme, onPress }: StatCardProps) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.statCard,
        { width, backgroundColor: theme.primary, borderColor: theme.border },
        pressed && onPress && { transform: [{ scale: 0.97 }] },
      ]}
    >
      <View style={[styles.statCardShadow, { backgroundColor: theme.border }]} />
      <View style={[styles.statIconWrap, { backgroundColor: color + '22' }]}>
        <Feather name={icon} size={20} color={color} />
      </View>
      <Text style={[styles.statValue, { color: theme.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: theme.text + '88' }]}>{label}</Text>
    </Pressable>
  );
}

interface MenuButtonProps {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  color: string;
  screen: 'ADMIN_USERS' | 'ADMIN_NOTIFY' | 'ADMIN_AI_USAGE';
  theme: ThemePalette;
  onNavigate: (screen: 'ADMIN_USERS' | 'ADMIN_NOTIFY' | 'ADMIN_AI_USAGE') => void;
}

function MenuButton({ icon, label, color, screen, theme, onNavigate }: MenuButtonProps) {
  return (
    <Pressable
      onPress={() => onNavigate(screen)}
      style={({ pressed }) => [
        styles.menuButton,
        { backgroundColor: theme.primary, borderColor: theme.border },
        pressed && { transform: [{ scale: 0.97 }] },
      ]}
    >
      <View style={[styles.menuBtnShadow, { backgroundColor: theme.border }]} />
      <View style={[styles.menuIconWrap, { backgroundColor: color + '22' }]}>
        <Feather name={icon} size={22} color={color} />
      </View>
      <Text style={[styles.menuLabel, { color: theme.text }]}>{label}</Text>
      <Feather name="chevron-right" size={18} color={theme.text + '66'} />
    </Pressable>
  );
}

interface AdminDashboardScreenProps {
  theme: ThemePalette;
  onNavigate: (screen: 'ADMIN_USERS' | 'ADMIN_NOTIFY' | 'ADMIN_AI_USAGE') => void;
  onBack: () => void;
}

export function AdminDashboardScreen({ theme, onNavigate, onBack }: AdminDashboardScreenProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const statCardWidth = (windowWidth - 48) / 2;
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchStats = useCallback(async () => {
    try {
      const { data, error } = await supabase.functions.invoke('admin-action', {
        body: { action: 'get_dashboard', payload: {} },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setStats(data);
    } catch (e: any) {
      console.error('Admin dashboard error:', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void (async () => { await fetchStats(); })();
  }, [fetchStats]);

  const onRefresh = () => { setRefreshing(true); fetchStats(); };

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
        <Text style={[styles.headerTitle, { color: theme.text }]}>Admin Dashboard</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.text} />}
      >
        {/* Stats Grid */}
        <View style={styles.statsGrid}>
          <StatCard
            icon="users"
            label="Total Users"
            value={stats?.totalUsers || 0}
            color="#4ECDC4"
            width={statCardWidth}
            theme={theme}
            onPress={() => onNavigate('ADMIN_USERS')}
          />
          <StatCard
            icon="zap"
            label="Today's Generations"
            value={stats?.todayGenerations || 0}
            color="#FFD166"
            width={statCardWidth}
            theme={theme}
            onPress={() => onNavigate('ADMIN_AI_USAGE')}
          />
          <StatCard
            icon="bar-chart-2"
            label="Providers Active"
            value={Object.keys(stats?.providerStats || {}).length}
            color="#FF6B8B"
            width={statCardWidth}
            theme={theme}
            onPress={() => onNavigate('ADMIN_AI_USAGE')}
          />
          <StatCard
            icon="credit-card"
            label="Credits In System"
            value={stats?.totalCreditsInSystem || 0}
            color="#B8E986"
            width={statCardWidth}
            theme={theme}
          />
        </View>

        {/* Provider Breakdown */}
        {stats?.providerStats && Object.keys(stats.providerStats).length > 0 && (
          <View style={[styles.section, { backgroundColor: theme.primary, borderColor: theme.border }]}>
            <View style={[styles.sectionShadow, { backgroundColor: theme.border }]} />
            <Text style={[styles.sectionTitle, { color: theme.text }]}>{"Today's Provider Usage"}</Text>
            {Object.entries(stats.providerStats).map(([provider, data]) => (
              <View key={provider} style={styles.providerRow}>
                <Text style={[styles.providerName, { color: theme.text }]}>{provider}</Text>
                <View style={styles.providerStats}>
                  <Text style={[styles.providerReq, { color: '#4ECDC4' }]}>{data.requests} req</Text>
                  {data.failures > 0 && (
                    <Text style={[styles.providerFail, { color: '#FF6B8B' }]}>{data.failures} fail</Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Quick Actions */}
        <Text style={[styles.quickActionsTitle, { color: theme.text }]}>Quick Actions</Text>
        <MenuButton icon="users" label="Manage Users" color="#4ECDC4" screen="ADMIN_USERS" theme={theme} onNavigate={onNavigate} />
        <MenuButton icon="bell" label="Send Notification" color="#FFD166" screen="ADMIN_NOTIFY" theme={theme} onNavigate={onNavigate} />
        <MenuButton icon="bar-chart-2" label="AI Usage Analytics" color="#FF6B8B" screen="ADMIN_AI_USAGE" theme={theme} onNavigate={onNavigate} />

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
  scrollContent: { paddingHorizontal: 16 },
  statsGrid: {
    flexDirection: 'row', flexWrap: 'wrap',
    justifyContent: 'space-between', marginBottom: 20,
  },
  statCard: {
    borderRadius: 16, borderWidth: 2.5,
    padding: 16, marginBottom: 12, position: 'relative',
  },
  statCardShadow: {
    position: 'absolute', top: 4, left: 0, right: -4,
    bottom: -4, borderRadius: 16, zIndex: -1,
  },
  statIconWrap: {
    width: 40, height: 40, borderRadius: 12,
    justifyContent: 'center', alignItems: 'center', marginBottom: 12,
  },
  statValue: { fontSize: 28, fontWeight: '900', letterSpacing: -1 },
  statLabel: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  section: {
    borderRadius: 16, borderWidth: 2.5, padding: 16,
    marginBottom: 20, position: 'relative',
  },
  sectionShadow: {
    position: 'absolute', top: 4, left: 0, right: -4,
    bottom: -4, borderRadius: 16, zIndex: -1,
  },
  sectionTitle: { fontSize: 16, fontWeight: '900', marginBottom: 12, letterSpacing: -0.3 },
  providerRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: '#00000011',
  },
  providerName: { fontSize: 14, fontWeight: '700' },
  providerStats: { flexDirection: 'row', gap: 12 },
  providerReq: { fontSize: 13, fontWeight: '800' },
  providerFail: { fontSize: 13, fontWeight: '800' },
  quickActionsTitle: { fontSize: 16, fontWeight: '900', marginBottom: 12, letterSpacing: -0.3 },
  menuButton: {
    flexDirection: 'row', alignItems: 'center', borderRadius: 16,
    borderWidth: 2.5, padding: 16, marginBottom: 12, position: 'relative',
  },
  menuBtnShadow: {
    position: 'absolute', top: 4, left: 0, right: -4,
    bottom: -4, borderRadius: 16, zIndex: -1,
  },
  menuIconWrap: {
    width: 44, height: 44, borderRadius: 14,
    justifyContent: 'center', alignItems: 'center', marginRight: 14,
  },
  menuLabel: { fontSize: 15, fontWeight: '800', flex: 1, letterSpacing: -0.3 },
});

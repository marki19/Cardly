import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Image, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemePalette } from '../context/SettingsContext';
import { useStreak } from '../hooks/useStreak';
import { supabase } from '../lib/supabase';
import { Session } from '@supabase/supabase-js';

interface ProfileScreenProps {
  theme: ThemePalette;
  session: Session | null;
  onLogout: () => void;
  onBack?: () => void;
}

export function ProfileScreen({ theme, session, onLogout, onBack }: ProfileScreenProps) {
  const insets = useSafeAreaInsets();
  const streakData = useStreak();
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState({ cardsMastered: 0, reviewSessions: 0 });

  const isGuest = session?.user?.is_anonymous || !session?.user?.email;
  const userEmail = session?.user?.email || 'Guest User';
  const userName = session?.user?.user_metadata?.full_name || 'Cardly Explorer';
  const avatarUrl = session?.user?.user_metadata?.avatar_url;

  useEffect(() => {
    let cancelled = false;

    const loadStats = async () => {
      const userId = session?.user?.id;
      if (!userId) {
        if (!cancelled) setStats({ cardsMastered: 0, reviewSessions: 0 });
        return;
      }

      try {
        // Cards the user has progress recorded for
        const { count: mastered, error: masteredError } = await supabase
          .from('user_progress')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId);

        if (masteredError) console.warn('Failed to load mastered cards:', masteredError.message);

        // Each flashcard generation costs one credit and logs a 'usage' transaction
        const { count: sessions, error: sessionsError } = await supabase
          .from('credit_transactions')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('type', 'usage');

        if (sessionsError) console.warn('Failed to load review sessions:', sessionsError.message);

        if (!cancelled) {
          setStats({
            cardsMastered: mastered ?? 0,
            reviewSessions: sessions ?? 0,
          });
        }
      } catch (error) {
        console.warn('Failed to load profile stats:', error);
      }
    };

    loadStats();
    return () => { cancelled = true; };
  }, [session?.user?.id]);

  const handleLogout = async () => {
    setLoading(true);
    await supabase.auth.signOut();
    setLoading(false);
    onLogout();
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.primary, paddingTop: insets.top }]}>
      
      {/* Header */}
      <View style={styles.header}>
        {onBack && (
          <Pressable onPress={onBack} style={styles.backBtn}>
            <Feather name="arrow-left" size={24} color={theme.text} />
          </Pressable>
        )}
        <Text style={[styles.headerTitle, { color: theme.text }]}>Profile</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        
        {/* Profile Card */}
        <View style={styles.profileCardWrapper}>
          <View style={[styles.cardShadow, { backgroundColor: theme.border }]} />
          <View style={[styles.profileCard, { backgroundColor: theme.accent, borderColor: theme.border }]}>
            <View style={styles.avatarContainer}>
              {avatarUrl ? (
                <Image source={{ uri: avatarUrl }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatarPlaceholder, { borderColor: theme.border, backgroundColor: theme.primary }]}>
                  <Feather name="user" size={40} color={theme.text} />
                </View>
              )}
            </View>
            <View style={styles.profileInfo}>
              <Text style={[styles.userName, { color: theme.text }]}>{userName}</Text>
              <Text style={[styles.userEmail, { color: theme.textSecondary }]}>{userEmail}</Text>
              {isGuest && (
                <View style={[styles.guestBadge, { borderColor: theme.border }]}>
                  <Text style={styles.guestBadgeText}>GUEST ACCOUNT</Text>
                </View>
              )}
            </View>
          </View>
        </View>

        {/* Stats Grid */}
        <View style={styles.statsGrid}>
          {/* Streak Stat */}
          <View style={styles.statBoxWrapper}>
            <View style={[styles.cardShadow, { backgroundColor: theme.border }]} />
            <View style={[styles.statBox, { backgroundColor: '#FFD166', borderColor: theme.border }]}>
              <Feather name="zap" size={28} color={theme.text} />
              <Text style={[styles.statNumber, { color: theme.text }]}>{streakData?.streakCount ?? 0}</Text>
              <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Day Streak</Text>
            </View>
          </View>

          {/* Cards Mastered */}
          <View style={styles.statBoxWrapper}>
            <View style={[styles.cardShadow, { backgroundColor: theme.border }]} />
            <View style={[styles.statBox, { backgroundColor: '#C1FF9B', borderColor: theme.border }]}>
              <Feather name="check-circle" size={28} color={theme.text} />
              <Text style={[styles.statNumber, { color: theme.text }]}>{stats.cardsMastered}</Text>
              <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Mastered</Text>
            </View>
          </View>

          {/* Review Sessions */}
          <View style={[styles.statBoxWrapper, { width: '100%' }]}>
            <View style={[styles.cardShadow, { backgroundColor: theme.border }]} />
            <View style={[styles.statBox, { backgroundColor: '#B19BFF', borderColor: theme.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
              <View>
                <Text style={[styles.statNumber, { color: theme.text, fontSize: 32 }]}>{stats.reviewSessions}</Text>
                <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Total Review Sessions</Text>
              </View>
              <Feather name="clock" size={48} color={theme.text} style={{ opacity: 0.8 }} />
            </View>
          </View>
        </View>

        {/* Account Actions */}
        <View style={styles.actionsContainer}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Account</Text>
          
          <View style={styles.actionBtnWrapper}>
            <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 12 }]} />
            <Pressable 
              style={({pressed}) => [
                styles.actionBtn, 
                { backgroundColor: theme.primary, borderColor: theme.border },
                pressed && styles.pressedEffect
              ]}
            >
              <Feather name="settings" size={20} color={theme.text} />
              <Text style={[styles.actionBtnText, { color: theme.text }]}>Settings</Text>
              <Feather name="chevron-right" size={20} color={theme.text} style={{ marginLeft: 'auto' }} />
            </Pressable>
          </View>

          <View style={styles.actionBtnWrapper}>
            <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 12 }]} />
            <Pressable 
              style={({pressed}) => [
                styles.actionBtn, 
                { backgroundColor: '#FF6B8B', borderColor: theme.border },
                pressed && styles.pressedEffect
              ]}
              onPress={handleLogout}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <>
                  <Feather name="log-out" size={20} color="#FFF" />
                  <Text style={[styles.actionBtnText, { color: '#FFF' }]}>Log Out</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderBottomWidth: 4,
    borderColor: '#000',
    backgroundColor: '#FFFDF9',
    zIndex: 10,
  },
  backBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#FFF',
    borderWidth: 2,
    borderColor: '#000',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 100,
  },
  profileCardWrapper: {
    position: 'relative',
    marginBottom: 30,
  },
  cardShadow: {
    position: 'absolute',
    top: 6, left: 6, right: -6, bottom: -6,
    borderRadius: 16,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    borderRadius: 16,
    borderWidth: 4,
  },
  avatarContainer: {
    marginRight: 20,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 3,
    borderColor: '#000',
  },
  avatarPlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 24,
    fontWeight: '900',
    marginBottom: 4,
  },
  userEmail: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },
  guestBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 2,
  },
  guestBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#000',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 15,
    marginBottom: 40,
  },
  statBoxWrapper: {
    width: '47%',
    position: 'relative',
  },
  statBox: {
    padding: 20,
    borderRadius: 16,
    borderWidth: 4,
  },
  statNumber: {
    fontSize: 40,
    fontWeight: '900',
    marginTop: 10,
  },
  statLabel: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 5,
  },
  actionsContainer: {
    gap: 15,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '900',
    marginBottom: 5,
  },
  actionBtnWrapper: {
    position: 'relative',
    height: 60,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    borderWidth: 3,
    borderRadius: 12,
  },
  actionBtnText: {
    fontSize: 18,
    fontWeight: '800',
    marginLeft: 15,
  },
  pressedEffect: {
    transform: [{ translateX: 4 }, { translateY: 4 }],
  },
});

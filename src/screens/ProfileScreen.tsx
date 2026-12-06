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
  onOpenSettings?: () => void;
}

export function ProfileScreen({ theme, session, onLogout, onBack, onOpenSettings }: ProfileScreenProps) {
  const insets = useSafeAreaInsets();
  const streakData = useStreak();
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState({ cardsMastered: 0, reviewSessions: 0, friendsCount: 0 });

  const isGuest = session?.user?.is_anonymous || !session?.user?.email;
  const userEmail = session?.user?.email || 'Guest User';
  const userName = session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.name || 'Cardly Explorer';
  const avatarUrl = session?.user?.user_metadata?.avatar_url || session?.user?.user_metadata?.picture;

  useEffect(() => {
    let cancelled = false;

    const loadStats = async () => {
      const userId = session?.user?.id;
      if (!userId) {
        if (!cancelled) setStats({ cardsMastered: 0, reviewSessions: 0, friendsCount: 0 });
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

        const { count: friendsCount, error: friendsError } = await supabase
          .from('friends')
          .select('*', { count: 'exact', head: true })
          .or(`user_id1.eq.${userId},user_id2.eq.${userId}`);

        if (friendsError) console.warn('Failed to load friends count:', friendsError.message);

        if (!cancelled) {
          setStats({
            cardsMastered: mastered ?? 0,
            reviewSessions: sessions ?? 0,
            friendsCount: friendsCount ?? 0,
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
      <View style={[styles.header, { backgroundColor: theme.primary, borderColor: theme.border }]}>
        {onBack ? (
          <View style={styles.headerBtnWrap}>
            <View style={[styles.headerBtnShadow, { backgroundColor: theme.border }]} />
            <Pressable
              onPress={onBack}
              style={({ pressed }) => [styles.backBtn, { borderColor: theme.border }, pressed && styles.pressedSmall]}
            >
              <Feather name="arrow-left" size={22} color={theme.text} />
            </Pressable>
          </View>
        ) : (
          <View style={{ width: 42 }} />
        )}
        <Text style={[styles.headerTitle, { color: theme.text }]}>Profile</Text>
        {onOpenSettings ? (
          <View style={styles.headerBtnWrap}>
            <View style={[styles.headerBtnShadow, { backgroundColor: theme.border }]} />
            <Pressable
              onPress={onOpenSettings}
              style={({ pressed }) => [styles.backBtn, { borderColor: theme.border, backgroundColor: theme.accent }, pressed && styles.pressedSmall]}
            >
              <Feather name="settings" size={20} color={theme.text} />
            </Pressable>
          </View>
        ) : (
          <View style={{ width: 42 }} />
        )}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        
        {/* Profile Card */}
        <View style={styles.profileCardWrapper}>
          <View style={[styles.cardShadow, { backgroundColor: theme.border }]} />
          <View style={[styles.profileCard, { backgroundColor: theme.accent, borderColor: theme.border }]}>
            <View style={styles.avatarContainer}>
              {avatarUrl ? (
                <Image source={{ uri: avatarUrl }} style={[styles.avatar, { borderColor: theme.border }]} />
              ) : (
                <View style={[styles.avatarPlaceholder, { borderColor: theme.border, backgroundColor: theme.primary }]}>
                  <Text style={{ fontSize: 30, fontWeight: '900', color: theme.text }}>
                    {userName.charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
              <View style={[styles.avatarOnlineDot, { borderColor: theme.border }]} />
            </View>
            <View style={styles.profileInfo}>
              <Text style={[styles.userName, { color: theme.text }]} numberOfLines={1}>{userName}</Text>
              <Text style={[styles.userEmail, { color: theme.textSecondary }]} numberOfLines={1}>{userEmail}</Text>
              <View style={[styles.guestBadge, { borderColor: theme.border, backgroundColor: isGuest ? '#FFF' : '#E8F8F5' }]}>
                <Feather name={isGuest ? 'user' : 'check-circle'} size={11} color="#000" />
                <Text style={styles.guestBadgeText}>{isGuest ? 'GUEST ACCOUNT' : 'GOOGLE CONNECTED'}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Compact 2x2 Stats Grid */}
        <View style={{ gap: 10, marginBottom: 20 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={[styles.statBoxWrapper, { flex: 1, width: undefined, marginBottom: 0 }]}>
              <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 14 }]} />
              <View style={[styles.statBox, { backgroundColor: '#FFD166', borderColor: theme.border, padding: 12, borderRadius: 14, alignItems: 'center' }]}>
                <Feather name="zap" size={18} color="#000" />
                <Text style={[styles.statNumber, { color: '#000', fontSize: 22, marginTop: 6 }]}>{streakData?.streakCount ?? 0}</Text>
                <Text style={[styles.statLabel, { color: '#222', fontSize: 11 }]}>Day Streak</Text>
              </View>
            </View>

            <View style={[styles.statBoxWrapper, { flex: 1, width: undefined, marginBottom: 0 }]}>
              <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 14 }]} />
              <View style={[styles.statBox, { backgroundColor: '#A8E6CF', borderColor: theme.border, padding: 12, borderRadius: 14, alignItems: 'center' }]}>
                <Feather name="users" size={18} color="#000" />
                <Text style={[styles.statNumber, { color: '#000', fontSize: 22, marginTop: 6 }]}>{stats.friendsCount}</Text>
                <Text style={[styles.statLabel, { color: '#222', fontSize: 11 }]}>Friends</Text>
              </View>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={[styles.statBoxWrapper, { flex: 1, width: undefined, marginBottom: 0 }]}>
              <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 14 }]} />
              <View style={[styles.statBox, { backgroundColor: '#C1FF9B', borderColor: theme.border, padding: 12, borderRadius: 14, alignItems: 'center' }]}>
                <Feather name="check-circle" size={18} color="#000" />
                <Text style={[styles.statNumber, { color: '#000', fontSize: 22, marginTop: 6 }]}>{stats.cardsMastered}</Text>
                <Text style={[styles.statLabel, { color: '#222', fontSize: 11 }]}>Mastered</Text>
              </View>
            </View>

            <View style={[styles.statBoxWrapper, { flex: 1, width: undefined, marginBottom: 0 }]}>
              <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 14 }]} />
              <View style={[styles.statBox, { backgroundColor: '#B19BFF', borderColor: theme.border, padding: 12, borderRadius: 14, alignItems: 'center' }]}>
                <Feather name="clock" size={18} color="#000" />
                <Text style={[styles.statNumber, { color: '#000', fontSize: 22, marginTop: 6 }]}>{stats.reviewSessions}</Text>
                <Text style={[styles.statLabel, { color: '#222', fontSize: 11 }]}>Sessions</Text>
              </View>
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
                { backgroundColor: '#FF6B8B', borderColor: theme.border, paddingVertical: 14 },
                pressed && styles.pressedEffect
              ]}
              onPress={handleLogout}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#000" />
              ) : (
                <>
                  <View style={[styles.actionIconBox, { borderColor: theme.border, backgroundColor: 'rgba(255,255,255,0.45)' }]}>
                    <Feather name="log-out" size={18} color="#000" />
                  </View>
                  <Text style={[styles.actionBtnText, { color: '#000' }]}>Log Out</Text>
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
  headerBtnWrap: {
    position: 'relative',
    width: 42,
    height: 42,
  },
  headerBtnShadow: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: -3,
    bottom: -3,
    borderRadius: 10,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#FFF',
    borderWidth: 3,
    borderColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pressedSmall: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 120,
  },
  profileCardWrapper: {
    position: 'relative',
    marginBottom: 22,
  },
  cardShadow: {
    position: 'absolute',
    top: 5, left: 5, right: -5, bottom: -5,
    borderRadius: 16,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    borderRadius: 16,
    borderWidth: 3.5,
  },
  avatarContainer: {
    position: 'relative',
    marginRight: 16,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 3,
    borderColor: '#000',
  },
  avatarPlaceholder: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarOnlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#4ECDC4',
    borderWidth: 3,
  },
  profileInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 22,
    fontWeight: '900',
    marginBottom: 2,
  },
  userEmail: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  guestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: '#FFF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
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
    gap: 14,
    marginBottom: 26,
  },
  statBoxWrapper: {
    width: '47.5%',
    position: 'relative',
  },
  statBox: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 3.5,
  },
  statIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 2.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statNumber: {
    fontSize: 34,
    fontWeight: '900',
    marginTop: 10,
  },
  statLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  actionsContainer: {
    gap: 14,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '900',
    marginBottom: 2,
  },
  actionBtnWrapper: {
    position: 'relative',
    height: 60,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderWidth: 3.5,
    borderRadius: 12,
  },
  actionIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 2.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionBtnText: {
    fontSize: 17,
    fontWeight: '900',
    marginLeft: 12,
  },
  pressedEffect: {
    transform: [{ translateX: 4 }, { translateY: 4 }],
  },
});

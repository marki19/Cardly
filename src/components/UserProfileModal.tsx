import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { ThemePalette } from '../context/SettingsContext';
import { supabase } from '../lib/supabase';

export interface PublicProfileUser {
  id: string;
  display_name?: string | null;
  username?: string | null;
  avatar_url?: string | null;
}

interface UserProfileModalProps {
  visible: boolean;
  user: PublicProfileUser | null;
  theme: ThemePalette;
  onClose: () => void;
  onMessage?: (user: PublicProfileUser) => void;
}

interface PublicProfileStats {
  id: string;
  streak_count: number;
  friends_count: number;
  cards_mastered: number;
  sessions_count: number;
  avatar_url?: string | null;
  display_name?: string | null;
  username?: string | null;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  visible,
  user,
  theme,
  onClose,
  onMessage,
}) => {
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<PublicProfileStats | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!visible || !user?.id) return;

    const load = async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase.rpc('get_user_public_profile', {
          p_user_id: user.id,
        });
        if (error) {
          console.warn('get_user_public_profile failed:', error.message);
        } else if (!cancelled && Array.isArray(data) && data[0]) {
          const row = data[0];
          setProfile({
            id: user.id,
            streak_count: Number(row.streak_count ?? 0),
            friends_count: Number(row.friends_count ?? 0),
            cards_mastered: Number(row.cards_mastered ?? 0),
            sessions_count: Number(row.sessions_count ?? 0),
            avatar_url: row.avatar_url,
            display_name: row.display_name,
            username: row.username,
          });
        }
      } catch {
        // Keep fallback fields from `user`
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [visible, user?.id]);

  if (!visible || !user) return null;

  const activeProfile = profile?.id === user.id ? profile : null;
  const displayName = activeProfile?.display_name || user.display_name || user.username || 'Cardly User';
  const username = activeProfile?.username || user.username || 'user';
  const avatarUrl = activeProfile?.avatar_url || user.avatar_url;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable
          style={[styles.card, { backgroundColor: theme.primary, borderColor: theme.border }]}
          onPress={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            <Text style={[styles.headerTitle, { color: theme.text }]}>Profile</Text>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [
                styles.closeBtn,
                { borderColor: theme.border, backgroundColor: '#FFF' },
                pressed && styles.pressedSmall,
              ]}
            >
              <Feather name="x" size={18} color={theme.text} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {/* Identity Card */}
            <View style={styles.identityWrap}>
              <View style={[styles.cardShadow, { backgroundColor: theme.border }]} />
              <View style={[styles.identityCard, { backgroundColor: theme.accent, borderColor: theme.border }]}>
                <View style={styles.avatarWrap}>
                  {avatarUrl ? (
                    <Image source={{ uri: avatarUrl }} style={[styles.avatar, { borderColor: theme.border }]} />
                  ) : (
                    <View style={[styles.avatar, { borderColor: theme.border, backgroundColor: theme.primary }]}>
                      <Text style={{ fontSize: 28, fontWeight: '900', color: theme.text }}>
                        {displayName.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={[styles.onlineDot, { borderColor: theme.border }]} />
                </View>

                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
                    {displayName}
                  </Text>
                  <Text style={[styles.handle, { color: theme.textSecondary }]} numberOfLines={1}>
                    @{username}
                  </Text>
                  <View style={[styles.badge, { borderColor: theme.border }]}>
                    <Feather name="user-check" size={11} color="#000" />
                    <Text style={styles.badgeText}>CARDLY MEMBER</Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Stats 2x2 Grid */}
            {loading ? (
              <ActivityIndicator size="small" color={theme.text} style={{ marginVertical: 24 }} />
            ) : (
              <View style={{ gap: 10, marginTop: 16 }}>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={styles.statWrap}>
                    <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 14 }]} />
                    <View style={[styles.statBox, { backgroundColor: '#FFD166', borderColor: theme.border }]}>
                      <Feather name="zap" size={16} color="#000" />
                      <Text style={styles.statNum}>{activeProfile?.streak_count ?? 0}</Text>
                      <Text style={styles.statLabel}>Day Streak</Text>
                    </View>
                  </View>

                  <View style={styles.statWrap}>
                    <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 14 }]} />
                    <View style={[styles.statBox, { backgroundColor: '#A8E6CF', borderColor: theme.border }]}>
                      <Feather name="users" size={16} color="#000" />
                      <Text style={styles.statNum}>{activeProfile?.friends_count ?? 0}</Text>
                      <Text style={styles.statLabel}>Friends</Text>
                    </View>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={styles.statWrap}>
                    <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 14 }]} />
                    <View style={[styles.statBox, { backgroundColor: '#C1FF9B', borderColor: theme.border }]}>
                      <Feather name="check-circle" size={16} color="#000" />
                      <Text style={styles.statNum}>{activeProfile?.cards_mastered ?? 0}</Text>
                      <Text style={styles.statLabel}>Mastered</Text>
                    </View>
                  </View>

                  <View style={styles.statWrap}>
                    <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 14 }]} />
                    <View style={[styles.statBox, { backgroundColor: '#B19BFF', borderColor: theme.border }]}>
                      <Feather name="clock" size={16} color="#000" />
                      <Text style={styles.statNum}>{activeProfile?.sessions_count ?? 0}</Text>
                      <Text style={styles.statLabel}>Sessions</Text>
                    </View>
                  </View>
                </View>
              </View>
            )}

            {onMessage && (
              <View style={{ position: 'relative', marginTop: 18 }}>
                <View style={[styles.cardShadow, { backgroundColor: theme.border, borderRadius: 14 }]} />
                <Pressable
                  onPress={() => {
                    onClose();
                    onMessage(user);
                  }}
                  style={({ pressed }) => [
                    styles.msgBtn,
                    { borderColor: theme.border },
                    pressed && styles.pressedSmall,
                  ]}
                >
                  <Feather name="message-circle" size={18} color="#000" />
                  <Text style={styles.msgBtnText}>Message</Text>
                </Pressable>
              </View>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    borderRadius: 20,
    borderWidth: 3,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 3,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '900',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressedSmall: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  body: {
    padding: 18,
  },
  identityWrap: {
    position: 'relative',
  },
  cardShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: -4,
    bottom: -4,
    borderRadius: 16,
  },
  identityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 16,
    borderWidth: 3,
  },
  avatarWrap: {
    position: 'relative',
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: '#4ECDC4',
    borderWidth: 2.5,
  },
  name: {
    fontSize: 19,
    fontWeight: '900',
  },
  handle: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
    borderWidth: 2,
    backgroundColor: '#E8F8F5',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#000',
  },
  statWrap: {
    flex: 1,
    position: 'relative',
  },
  statBox: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 3,
    alignItems: 'center',
  },
  statNum: {
    fontSize: 21,
    fontWeight: '900',
    color: '#000',
    marginTop: 4,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#222',
    marginTop: 2,
  },
  msgBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 3,
    backgroundColor: '#4ECDC4',
  },
  msgBtnText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#000',
  },
});

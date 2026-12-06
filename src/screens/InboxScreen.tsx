import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator, Alert, Image } from 'react-native';
import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { ThemePalette } from '../context/SettingsContext';
import { UserProfileModal, PublicProfileUser } from '../components/UserProfileModal';

interface InboxScreenProps {
  theme: ThemePalette;
  onOpenChat: (conversationId: string, otherUser: any) => void;
  onInboxReadChanged?: () => void;
}

export const InboxScreen: React.FC<InboxScreenProps> = ({ theme, onOpenChat, onInboxReadChanged }) => {
  const [conversations, setConversations] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [viewingUser, setViewingUser] = useState<PublicProfileUser | null>(null);

  const deleteConversation = async (convId: string) => {
    try {
      const { error } = await supabase.from('conversations').delete().eq('id', convId);
      if (error) throw error;
      await fetchConversations();
    } catch {
      Alert.alert('Error', 'Failed to delete conversation');
    }
  };

  const handleLongPress = (convId: string, otherUserName: string) => {
    Alert.alert(
      "Delete Conversation",
      `Are you sure you want to delete your conversation with ${otherUserName}?`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => deleteConversation(convId) }
      ]
    );
  };

  // Function MUST be declared before useEffect that calls it (React Compiler immutability rule)
  const fetchConversations = useCallback(async () => {
    try {
      setIsLoading(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      setCurrentUserId(session.user.id);

      const [{ data: convData, error: convError }, { data: friendsData, error: friendsError }] = await Promise.all([
        supabase
          .from('conversations')
          .select('id, last_message_at, user1_id, user2_id')
          .order('last_message_at', { ascending: false }),
        supabase
          .from('friends')
          .select('user_id1, user_id2')
          .or(`user_id1.eq.${session.user.id},user_id2.eq.${session.user.id}`),
      ]);

      if (convError) throw convError;
      if (friendsError) throw friendsError;

      const convOtherIds = (convData ?? []).map(conv =>
        conv.user1_id === session.user.id ? conv.user2_id : conv.user1_id
      );
      const friendIds = (friendsData ?? []).map(f =>
        f.user_id1 === session.user.id ? f.user_id2 : f.user_id1
      );
      const allOtherIds = [...new Set([...convOtherIds, ...friendIds].filter(Boolean))];

      let profileMap = new Map<string, { id: string; display_name: string | null; username: string | null }>();
      if (allOtherIds.length > 0) {
        const { data: profiles } = await supabase.rpc('get_public_profiles', {
          p_ids: allOtherIds,
        });
        if (Array.isArray(profiles)) {
          profileMap = new Map(profiles.map((p: any) => [p.id, p]));
        }
      }

      const convIds = (convData ?? []).map(c => c.id).filter(Boolean);
      const lastMsgMap = new Map<string, any>();
      if (convIds.length > 0) {
        const { data: msgsData } = await supabase
          .from('messages')
          .select('conversation_id, sender_id, content, attachment_type, created_at')
          .in('conversation_id', convIds)
          .order('created_at', { ascending: false });
        for (const msg of msgsData ?? []) {
          if (!lastMsgMap.has(msg.conversation_id)) {
            lastMsgMap.set(msg.conversation_id, msg);
          }
        }
      }

      const formatPreview = (msg: any | undefined): string => {
        if (!msg) return 'Tap to message';
        const isMe = msg.sender_id === session.user.id;
        if (msg.attachment_type && msg.attachment_type !== 'none') {
          return isMe ? 'You sent an attachment.' : 'Sent an attachment.';
        }
        const text = (msg.content || '').trim();
        if (!text) return 'Tap to message';
        return isMe ? `You: ${text}` : text;
      };

      const formatTime = (iso?: string | null): string => {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        const now = new Date();
        if (d.toDateString() === now.toDateString()) {
          return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        }
        return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
      };

      const seenEntries = await Promise.all(
        convIds.map(async (cid) => {
          const val = await AsyncStorage.getItem(`cardly_conv_seen_${session.user.id}_${cid}`);
          return [cid, val] as const;
        })
      );
      const seenMap = new Map(seenEntries);

      const convOtherSet = new Set(convOtherIds);
      const convItems = (convData ?? []).map(conv => {
        const otherId = conv.user1_id === session.user.id ? conv.user2_id : conv.user1_id;
        const lastMsg = lastMsgMap.get(conv.id);
        const seenAt = seenMap.get(conv.id);
        const hasUnread = Boolean(
          lastMsg &&
            lastMsg.sender_id !== session.user.id &&
            (!seenAt || lastMsg.created_at > seenAt)
        );
        return {
          key: conv.id,
          conversationId: conv.id as string | null,
          otherUser: profileMap.get(otherId) ?? { id: otherId, display_name: null, username: null },
          lastMessageAt: lastMsg?.created_at || conv.last_message_at,
          lastPreview: formatPreview(lastMsg),
          lastTimeLabel: formatTime(lastMsg?.created_at || conv.last_message_at),
          hasUnread,
        };
      });

      const friendOnlyItems = friendIds
        .filter(fid => !convOtherSet.has(fid))
        .map(fid => ({
          key: `friend-${fid}`,
          conversationId: null as string | null,
          otherUser: profileMap.get(fid) ?? { id: fid, display_name: null, username: null },
          lastMessageAt: null,
          lastPreview: 'Tap to message',
          lastTimeLabel: '',
          hasUnread: false,
        }));

      setConversations([...convItems, ...friendOnlyItems]);
    } catch (error) {
      console.error('Error fetching conversations:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const markConvSeen = async (convId: string) => {
    if (!currentUserId) return;
    await AsyncStorage.setItem(`cardly_conv_seen_${currentUserId}_${convId}`, new Date().toISOString());
    setConversations(prev =>
      prev.map(c => (c.conversationId === convId ? { ...c, hasUnread: false } : c))
    );
    onInboxReadChanged?.();
  };

  const openItemChat = async (item: any) => {
    if (item.conversationId) {
      await markConvSeen(item.conversationId);
      onOpenChat(item.conversationId, item.otherUser);
      return;
    }
    const otherId = item.otherUser?.id;
    if (!currentUserId || !otherId) return;
    try {
      const user1_id = currentUserId < otherId ? currentUserId : otherId;
      const user2_id = currentUserId < otherId ? otherId : currentUserId;
      const { data: existing } = await supabase
        .from('conversations')
        .select('id')
        .eq('user1_id', user1_id)
        .eq('user2_id', user2_id)
        .maybeSingle();
      if (existing?.id) {
        onOpenChat(existing.id, item.otherUser);
        return;
      }
      const { data: created, error } = await supabase
        .from('conversations')
        .insert({ user1_id, user2_id })
        .select('id')
        .single();
      if (error || !created?.id) throw error || new Error('Could not start conversation.');
      onOpenChat(created.id, item.otherUser);
    } catch (err: any) {
      Alert.alert('Chat Error', err?.message || 'Could not open conversation.');
    }
  };

  // useEffect MUST come after function declarations
  useEffect(() => {
    (async () => { await fetchConversations(); })();
    const sub = supabase
      .channel('inbox-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => {
        void fetchConversations();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(sub);
    };
  }, [fetchConversations]);

  return (
    <View style={[styles.container, { backgroundColor: theme.primary }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>Inbox</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
        {isLoading ? (
          <ActivityIndicator size="large" color={theme.text} style={{ marginTop: 50 }} />
        ) : conversations.length === 0 ? (
          <View style={{ alignItems: 'center', marginTop: 50 }}>
            <Feather name="message-square" size={48} color={theme.textSecondary} />
            <Text style={{ fontSize: 18, color: theme.textSecondary, marginTop: 15, fontWeight: '700' }}>No conversations yet</Text>
          </View>
        ) : (
          conversations.map(conv => (
            <Pressable 
              key={conv.key || conv.id}
              style={({pressed}) => [
                styles.convCard, 
                { borderColor: theme.border, backgroundColor: conv.hasUnread ? '#FFF9E6' : '#FFF' },
                pressed && { transform: [{scale: 0.98}] }
              ]}
              onPress={() => void openItemChat(conv)}
              onLongPress={() => {
                if (conv.conversationId) {
                  handleLongPress(
                    conv.conversationId,
                    conv.otherUser?.display_name || conv.otherUser?.username || 'Unknown User'
                  );
                }
              }}
            >
              {conv.hasUnread && <View style={styles.unreadCardDot} />}
              <Pressable
                onPress={() => setViewingUser(conv.otherUser)}
                style={[styles.avatar, { overflow: 'hidden' }]}
                accessibilityLabel="View profile"
              >
                {conv.otherUser?.avatar_url ? (
                  <Image source={{ uri: conv.otherUser.avatar_url }} style={{ width: '100%', height: '100%' }} />
                ) : (
                  <Text style={{ fontSize: 19, fontWeight: '900', color: '#000' }}>
                    {(conv.otherUser?.display_name || conv.otherUser?.username || 'U').charAt(0).toUpperCase()}
                  </Text>
                )}
              </Pressable>
              <View style={styles.convDetails}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[styles.convName, { color: theme.text, flex: 1 }]} numberOfLines={1}>
                    {conv.otherUser?.display_name || conv.otherUser?.username || 'Unknown User'}
                  </Text>
                  {conv.lastTimeLabel ? (
                    <Text style={{ fontSize: 12, color: theme.textSecondary, fontWeight: '600' }}>
                      {conv.lastTimeLabel}
                    </Text>
                  ) : null}
                </View>
                <Text
                  style={{
                    fontSize: 13,
                    color: conv.hasUnread ? theme.text : theme.textSecondary,
                    fontWeight: conv.hasUnread ? '800' : '600',
                    marginTop: 3,
                  }}
                  numberOfLines={1}
                >
                  {conv.lastPreview || 'Tap to message'}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>

      <UserProfileModal
        visible={viewingUser !== null}
        user={viewingUser}
        theme={theme}
        onClose={() => setViewingUser(null)}
        onMessage={(user) => {
          const existing = conversations.find(c => c.otherUser?.id === user.id);
          if (existing) {
            void openItemChat(existing);
          } else {
            void openItemChat({ conversationId: null, otherUser: user });
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    paddingTop: 20,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 30,
  },
  title: {
    fontSize: 32,
    fontWeight: '900',
  },
  actionBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    backgroundColor: '#FFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  convCard: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 3,
    borderRadius: 16,
    padding: 15,
    marginBottom: 15,
  },
  unreadCardDot: {
    position: 'absolute',
    top: -5,
    right: -5,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#FF3B30',
    borderWidth: 2,
    borderColor: '#000',
    zIndex: 5,
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#FFE9A6',
    borderWidth: 3,
    borderColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15,
  },
  convDetails: {
    flex: 1,
  },
  convName: {
    fontSize: 18,
    fontWeight: '900',
    marginBottom: 4,
  },
});
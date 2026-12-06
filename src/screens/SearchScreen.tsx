import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TextInput, Pressable, ScrollView, ActivityIndicator, Image } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { ThemePalette } from '../context/SettingsContext';
import { NeoAlert } from '../components/NeoAlert';
import { UserProfileModal, PublicProfileUser } from '../components/UserProfileModal';

interface SearchScreenProps {
  theme: ThemePalette;
  onOpenChat: (conversationId: string, otherUser: any) => void;
  onFriendRequestsChanged?: () => void;
}

export const SearchScreen: React.FC<SearchScreenProps> = ({ theme, onOpenChat, onFriendRequestsChanged }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [suggestedUsers, setSuggestedUsers] = useState<any[]>([]);
  const [friendRequests, setFriendRequests] = useState<any[]>([]);
  const [friends, setFriends] = useState<string[]>([]); // Array of friend user IDs
  const [pendingSent, setPendingSent] = useState<string[]>([]); // Array of user IDs we sent requests to
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingRequests, setIsLoadingRequests] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [alertState, setAlertState] = useState<{ title: string; message: string } | null>(null);
  const [viewingUser, setViewingUser] = useState<PublicProfileUser | null>(null);

  const openDirectChat = async (otherUser: any) => {
    if (!currentUserId || !otherUser?.id) return;
    try {
      const user1_id = currentUserId < otherUser.id ? currentUserId : otherUser.id;
      const user2_id = currentUserId < otherUser.id ? otherUser.id : currentUserId;

      const { data: existing } = await supabase
        .from('conversations')
        .select('id')
        .eq('user1_id', user1_id)
        .eq('user2_id', user2_id)
        .maybeSingle();

      if (existing?.id) {
        onOpenChat(existing.id, otherUser);
        return;
      }

      const { data: created, error } = await supabase
        .from('conversations')
        .insert({ user1_id, user2_id })
        .select('id')
        .single();
      if (error || !created?.id) throw error || new Error('Could not start conversation.');
      onOpenChat(created.id, otherUser);
    } catch (e: any) {
      setAlertState({ title: 'Chat Error', message: e?.message || 'Could not open conversation.' });
    }
  };

  // Functions declared before useEffects to satisfy React Compiler immutability rules
  const respondToRequest = async (requestId: string, senderId: string, accept: boolean) => {
    if (!currentUserId) return;
    try {
      if (accept) {
        const { error: updateErr } = await supabase
          .from('friend_requests')
          .update({ status: 'accepted' })
          .eq('id', requestId);
        if (updateErr) throw updateErr;

        const user_id1 = currentUserId < senderId ? currentUserId : senderId;
        const user_id2 = currentUserId < senderId ? senderId : currentUserId;

        const { error: insertErr } = await supabase
          .from('friends')
          .insert({ user_id1, user_id2 });
        if (insertErr && insertErr.code !== '23505') throw insertErr;

        setFriends(prev => (prev.includes(senderId) ? prev : [...prev, senderId]));
      } else {
        const { error: rejectErr } = await supabase
          .from('friend_requests')
          .update({ status: 'rejected' })
          .eq('id', requestId);
        if (rejectErr) throw rejectErr;
      }
      
      setFriendRequests(prev => prev.filter(req => req.id !== requestId));
      onFriendRequestsChanged?.();
    } catch (e) {
      console.error(e);
      setAlertState({ title: 'Error', message: 'Failed to respond to request.' });
    }
  };

  const getActionButton = (user: any) => {
    if (friends.includes(user.id)) {
      return (
        <Pressable 
          style={({pressed}) => [styles.actionBtn, { backgroundColor: theme.primary, borderColor: theme.border }, pressed && { transform: [{translateY: 2}] }]}
          onPress={() => openDirectChat(user)}
        >
          <Feather name="message-circle" size={18} color={theme.text} />
          <Text style={[styles.actionBtnText, { color: theme.text }]}>Message</Text>
        </Pressable>
      );
    }
    
    // If they sent US a request, tell them to check the requests section
    const hasIncoming = friendRequests.some(req => req.sender_id === user.id);
    if (hasIncoming) {
      return (
        <View style={[styles.statusBadge, { backgroundColor: '#FFF5E6', borderColor: '#FFB84D' }]}>
          <Text style={[styles.statusText, { color: '#B37400' }]}>Pending Incoming</Text>
        </View>
      );
    }

    if (pendingSent.includes(user.id)) {
      return (
        <View style={[styles.statusBadge, { backgroundColor: '#F0F0F0', borderColor: '#CCC' }]}>
          <Text style={[styles.statusText, { color: '#666' }]}>Request Sent</Text>
        </View>
      );
    }

    return (
      <Pressable 
        style={({pressed}) => [styles.actionBtn, { backgroundColor: '#4ECDC4', borderColor: theme.border }, pressed && { transform: [{translateY: 2}] }]}
        onPress={() => sendFriendRequest(user.id)}
      >
        <Feather name="user-plus" size={18} color="#000" />
        <Text style={[styles.actionBtnText, { color: '#000' }]}>Add</Text>
      </Pressable>
    );
  };

  const fetchInitialData = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      setCurrentUserId(session.user.id);

      // Fetch pending incoming requests
      const { data: requestsData, error: reqError } = await supabase
        .from('friend_requests')
        .select('id, sender_id, status, created_at')
        .eq('receiver_id', session.user.id)
        .eq('status', 'pending');

      if (!reqError && requestsData) {
        const senderIds = [...new Set(requestsData.map((r: any) => r.sender_id).filter(Boolean))];
        let senderMap = new Map<string, { id: string; display_name: string | null; username: string | null }>();
        if (senderIds.length > 0) {
          const { data: senderProfiles } = await supabase.rpc('get_public_profiles', {
            p_ids: senderIds,
          });
          if (Array.isArray(senderProfiles)) {
            senderMap = new Map(senderProfiles.map((p: any) => [p.id, p]));
          }
        }
        setFriendRequests(
          requestsData.map((r: any) => ({
            ...r,
            sender: senderMap.get(r.sender_id) ?? null,
          }))
        );
      }

      // Fetch pending sent requests
      const { data: sentData } = await supabase
        .from('friend_requests')
        .select('receiver_id')
        .eq('sender_id', session.user.id)
        .eq('status', 'pending');

      if (sentData) setPendingSent(sentData.map(r => r.receiver_id));

      // Fetch accepted friends
      const { data: friendsData } = await supabase
        .from('friends')
        .select('user_id1, user_id2')
        .or(`user_id1.eq.${session.user.id},user_id2.eq.${session.user.id}`);
        
      if (friendsData) {
        const friendIds = friendsData.map(f => f.user_id1 === session.user.id ? f.user_id2 : f.user_id1);
        setFriends(friendIds);
      }

      // Fetch suggested logged-in users in the app via public directory RPC
      const { data: suggested } = await supabase.rpc('search_public_profiles', {
        p_query: '',
        p_limit: 15,
      });

      if (suggested) {
        setSuggestedUsers(suggested);
      }

    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingRequests(false);
    }
  };

  const performSearch = async () => {
    if (!currentUserId) return;
    setIsSearching(true);
    try {
      const { data, error } = await supabase.rpc('search_public_profiles', {
        p_query: searchQuery.trim(),
        p_limit: 20,
      });

      if (error) throw error;
      setSearchResults(data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setIsSearching(false);
    }
  };

  const sendFriendRequest = async (receiverId: string) => {
    if (!currentUserId) return;
    try {
      const { error } = await supabase.from('friend_requests').insert({
        sender_id: currentUserId,
        receiver_id: receiverId,
        status: 'pending'
      });
      if (error) throw error;
      
      setPendingSent(prev => [...prev, receiverId]);
      setAlertState({ title: 'Success', message: 'Friend request sent!' });
    } catch (e: any) {
      if (e.code === '23505') {
         setAlertState({ title: 'Notice', message: 'Friend request already exists.' });
         setPendingSent(prev => [...prev, receiverId]);
       } else {
         setAlertState({ title: 'Error', message: 'Failed to send request.' });
       }
    }
  };

  // useEffects declared AFTER function definitions (immutability requirement)
  useEffect(() => {
    (async () => { await fetchInitialData(); })();
  }, []);

  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      if (searchQuery.trim().length >= 2) {
        (async () => { await performSearch(); })();
      } else {
        setSearchResults([]);
      }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery]);

  return (
    <View style={[styles.container, { backgroundColor: theme.primary }]}>
      <View style={[styles.header, { backgroundColor: theme.primary, borderBottomColor: theme.border }]}>
        <Text style={[styles.title, { color: theme.text }]}>Friends</Text>
        
        <View style={styles.searchWrapper}>
          <View style={styles.inputShadow} />
          <View style={[styles.inputContainer, { backgroundColor: '#FFF', borderColor: theme.border }]}>
            <Feather name="search" size={20} color={theme.textSecondary} style={styles.inputIcon} />
            <TextInput
              style={[styles.input, { color: theme.text }]}
              placeholder="Search username..."
              placeholderTextColor={theme.textSecondary}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {searchQuery.length > 0 && (
              <Pressable onPress={() => setSearchQuery('')} style={{ padding: 5 }}>
                <Feather name="x" size={18} color={theme.textSecondary} />
              </Pressable>
            )}
          </View>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        {/* Pending Requests Section */}
        {!isLoadingRequests && friendRequests.length > 0 && searchQuery.length === 0 && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Friend Requests</Text>
            {friendRequests.map(req => (
              <View key={req.id} style={[styles.userCard, { backgroundColor: '#FFF', borderColor: theme.border }]}>
                <Pressable
                  style={styles.userInfo}
                  onPress={() => req.sender && setViewingUser(req.sender)}
                >
                  <View style={[styles.avatarPlaceholder, { backgroundColor: theme.accent, borderColor: theme.border, overflow: 'hidden' }]}>
                    {req.sender?.avatar_url ? (
                      <Image source={{ uri: req.sender.avatar_url }} style={{ width: '100%', height: '100%' }} />
                    ) : (
                      <Text style={{ fontSize: 20, fontWeight: '900', color: theme.text }}>
                        {(req.sender?.display_name || req.sender?.username || '?')[0].toUpperCase()}
                      </Text>
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.userName, { color: theme.text }]} numberOfLines={1}>{req.sender?.display_name || 'User'}</Text>
                    <Text style={[styles.userHandle, { color: theme.textSecondary }]} numberOfLines={1}>@{req.sender?.username || 'unknown'}</Text>
                  </View>
                </Pressable>
                <View style={styles.requestActions}>
                  <Pressable 
                    style={({pressed}) => [styles.iconBtn, { backgroundColor: '#4ECDC4', borderColor: theme.border }, pressed && { transform: [{translateY: 2}] }]}
                    onPress={() => respondToRequest(req.id, req.sender_id, true)}
                  >
                    <Feather name="check" size={20} color="#000" />
                  </Pressable>
                  <Pressable 
                    style={({pressed}) => [styles.iconBtn, { backgroundColor: '#FF6B6B', borderColor: theme.border }, pressed && { transform: [{translateY: 2}] }]}
                    onPress={() => respondToRequest(req.id, req.sender_id, false)}
                  >
                    <Feather name="x" size={20} color="#000" />
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Search Results */}
        {searchQuery.length > 0 ? (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Results</Text>
            {isSearching ? (
              <ActivityIndicator size="large" color={theme.text} style={{ marginTop: 20 }} />
            ) : searchResults.length === 0 ? (
              <Text style={[styles.emptyText, { color: theme.textSecondary }]}>No users found.</Text>
            ) : (
              searchResults.map(user => (
                <View key={user.id} style={[styles.userCard, { backgroundColor: '#FFF', borderColor: theme.border }]}>
                  <Pressable style={styles.userInfo} onPress={() => setViewingUser(user)}>
                    <View style={[styles.avatarPlaceholder, { backgroundColor: theme.accent, borderColor: theme.border, overflow: 'hidden' }]}>
                      {user.avatar_url ? (
                        <Image source={{ uri: user.avatar_url }} style={{ width: '100%', height: '100%' }} />
                      ) : (
                        <Text style={{ fontSize: 20, fontWeight: '900', color: theme.text }}>
                          {(user.display_name || user.username || '?')[0].toUpperCase()}
                        </Text>
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.userName, { color: theme.text }]} numberOfLines={1}>{user.display_name || 'User'}</Text>
                      <Text style={[styles.userHandle, { color: theme.textSecondary }]} numberOfLines={1}>@{user.username || 'unknown'}</Text>
                    </View>
                  </Pressable>
                  {getActionButton(user)}
                </View>
              ))
            )}
          </View>
        ) : (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Suggested Friends</Text>
            {suggestedUsers.filter(u => !friends.includes(u.id)).length === 0 ? (
              <View style={styles.emptyState}>
                <Feather name="users" size={48} color={theme.border} />
                <Text style={[styles.emptyStateTitle, { color: theme.textSecondary }]}>No new suggestions</Text>
                <Text style={[styles.emptyStateDesc, { color: theme.textSecondary }]}>
                  Message your friends directly in Inbox, or search by username!
                </Text>
              </View>
            ) : (
              suggestedUsers
                .filter(u => !friends.includes(u.id))
                .map(user => (
                <View key={user.id} style={[styles.userCard, { backgroundColor: '#FFF', borderColor: theme.border }]}>
                  <Pressable style={styles.userInfo} onPress={() => setViewingUser(user)}>
                    <View style={[styles.avatarPlaceholder, { backgroundColor: theme.accent, borderColor: theme.border, overflow: 'hidden' }]}>
                      {user.avatar_url ? (
                        <Image source={{ uri: user.avatar_url }} style={{ width: '100%', height: '100%' }} />
                      ) : (
                        <Text style={{ fontSize: 20, fontWeight: '900', color: theme.text }}>
                          {(user.display_name || user.username || '?')[0].toUpperCase()}
                        </Text>
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.userName, { color: theme.text }]} numberOfLines={1}>{user.display_name || 'User'}</Text>
                      <Text style={[styles.userHandle, { color: theme.textSecondary }]} numberOfLines={1}>@{user.username || 'user'}</Text>
                    </View>
                  </Pressable>
                  {getActionButton(user)}
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>
      <NeoAlert
        visible={alertState !== null}
        title={alertState?.title || ''}
        message={alertState?.message || ''}
        onDismiss={() => setAlertState(null)}
      />
      <UserProfileModal
        visible={viewingUser !== null}
        user={viewingUser}
        theme={theme}
        onClose={() => setViewingUser(null)}
        onMessage={
          viewingUser && friends.includes(viewingUser.id)
            ? (user) => void openDirectChat(user)
            : undefined
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingTop: 20,
    paddingHorizontal: 20,
    paddingBottom: 20,
    borderBottomWidth: 3,
  },
  title: { fontSize: 32, fontWeight: '900', marginBottom: 20 },
  searchWrapper: { position: 'relative' },
  inputShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: -4,
    bottom: -4,
    backgroundColor: '#000',
    borderRadius: 12,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 3,
    borderRadius: 12,
    paddingHorizontal: 15,
    height: 54,
  },
  inputIcon: { marginRight: 10 },
  input: { flex: 1, fontSize: 16, fontWeight: '600' },
  section: { padding: 20 },
  sectionTitle: { fontSize: 20, fontWeight: '900', marginBottom: 15 },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 15,
    borderWidth: 3,
    borderRadius: 12,
    marginBottom: 15,
  },
  userInfo: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  avatarPlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 15,
  },
  userName: { fontSize: 18, fontWeight: '800' },
  userHandle: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderWidth: 3,
    borderRadius: 10,
    gap: 5,
  },
  actionBtnText: { fontSize: 14, fontWeight: '800' },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 2,
    borderRadius: 8,
  },
  statusText: { fontSize: 12, fontWeight: '800' },
  requestActions: { flexDirection: 'row', gap: 10 },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderRadius: 10,
  },
  emptyText: { fontSize: 16, textAlign: 'center', marginTop: 20, fontWeight: '600' },
  emptyState: { alignItems: 'center', justifyContent: 'center', padding: 40, marginTop: 40 },
  emptyStateTitle: { fontSize: 24, fontWeight: '900', marginTop: 20 },
  emptyStateDesc: { fontSize: 16, textAlign: 'center', marginTop: 10, fontWeight: '600', lineHeight: 24 },
});
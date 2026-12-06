import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Dimensions, ActivityIndicator, Alert } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { ThemePalette } from '../context/SettingsContext';

interface InboxScreenProps {
  theme: ThemePalette;
  onOpenChat: (conversationId: string, otherUser: any) => void;
}

export const InboxScreen: React.FC<InboxScreenProps> = ({ theme, onOpenChat }) => {
  const [conversations, setConversations] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const deleteConversation = async (convId: string) => {
    try {
      const { error } = await supabase.from('conversations').delete().eq('id', convId);
      if (error) throw error;
      setConversations(prev => prev.filter(c => c.id !== convId));
    } catch (e) {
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
      
      const { data, error } = await supabase
        .from('conversations')
        .select(`
          id,
          last_message_at,
          user1:user1_id ( id, display_name, username ),
          user2:user2_id ( id, display_name, username )
        `)
        .order('last_message_at', { ascending: false });

      if (error) throw error;

      // Format data: identify the "other user" for the current logged-in user
      const formatted = (data ?? []).map(conv => {
        const isUser1 = (conv.user1 as any)?.id === session.user.id;
        const otherUser = isUser1 ? (conv.user2 as any) : (conv.user1 as any);
        return {
          id: conv.id,
          otherUser,
          lastMessageAt: conv.last_message_at
        };
      });

      setConversations(formatted);
    } catch (error) {
      console.error('Error fetching conversations:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // useEffect MUST come after function declarations
  useEffect(() => {
    (async () => { await fetchConversations(); })();
  }, [fetchConversations]);

  return (
    <View style={[styles.container, { backgroundColor: theme.primary }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>Inbox</Text>
        <Pressable style={({pressed}) => [styles.actionBtn, { borderColor: theme.border }, pressed && { transform: [{translateY: 2}] }]}>
          <Feather name="plus" size={24} color={theme.text} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 100 }}>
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
              key={conv.id}
              style={({pressed}) => [
                styles.convCard, 
                { borderColor: theme.border, backgroundColor: '#FFF' },
                pressed && { transform: [{scale: 0.98}] }
              ]}
              onPress={() => onOpenChat(conv.id, conv.otherUser)}
              onLongPress={() => handleLongPress(conv.id, conv.otherUser?.display_name || conv.otherUser?.username || 'Unknown User')}
            >
              <View style={styles.avatar}>
                <Feather name="user" size={20} color="#000" />
              </View>
              <View style={styles.convDetails}>
                <Text style={[styles.convName, { color: theme.text }]}>
                  {conv.otherUser?.display_name || conv.otherUser?.username || 'Unknown User'}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>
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
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 3,
    borderRadius: 16,
    padding: 15,
    marginBottom: 15,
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
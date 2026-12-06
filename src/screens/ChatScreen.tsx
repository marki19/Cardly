import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';

interface ChatScreenProps {
  conversationId: string;
  otherUser: any;
  onBack: () => void;
  theme: any;
  onSharePress: () => void; // Trigger a modal to share a reviewer
}

export const ChatScreen: React.FC<ChatScreenProps> = ({ conversationId, otherUser, onBack, theme, onSharePress }) => {
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [userId, setUserId] = useState('');

  const fetchMessages = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) setUserId(session.user.id);

    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });

    if (!error && data) {
      // Merge instead of replace: a realtime message can land while this
      // request is in flight, and replacing would drop it.
      setMessages(prev => {
        const seen = new Set(data.map((m: any) => m.id));
        return [...data, ...prev.filter((m: any) => !seen.has(m.id))];
      });
    }
    setIsLoading(false);
  }, [conversationId]);

  useEffect(() => {
    void (async () => { await fetchMessages(); })();
    const subscription = supabase
      .channel(`chat:${conversationId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` }, payload => {
        setMessages(prev => [...prev, payload.new]);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(subscription);
    };
  }, [conversationId, fetchMessages]);

  const handleSend = async () => {
    const body = newMessage.trim();
    if (!body || !userId) return;

    const { error } = await supabase.from('messages').insert({
      conversation_id: conversationId,
      sender_id: userId,
      content: body,
      attachment_type: 'none'
    });

    // Keep the text on screen when the insert fails, so a dropped send is
    // recoverable instead of silently disappearing.
    if (error) {
      console.error('Message send failed', error);
      return;
    }
    setNewMessage('');
  };

  const renderMessage = (msg: any) => {
    const isMe = msg.sender_id === userId;
    return (
      <View key={msg.id} style={[styles.messageBubble, isMe ? styles.messageMe : styles.messageThem]}>
        {msg.attachment_type === 'reviewer_file' ? (
          <View style={styles.attachmentCard}>
             <Feather name="file-text" size={24} color="#000" />
             <Text style={{ fontWeight: '700', marginLeft: 10 }}>{msg.attachment_payload?.fileName}</Text>
             <Pressable style={styles.saveBtn}>
                <Text style={{ fontWeight: '900', color: '#FFF' }}>Save</Text>
             </Pressable>
          </View>
        ) : (
          <Text style={[styles.messageText, isMe ? styles.textMe : styles.textThem]}>{msg.content}</Text>
        )}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.container, { backgroundColor: theme.primary }]}>
      <View style={styles.header}>
        <Pressable onPress={onBack} style={styles.backBtn}>
          <Feather name="arrow-left" size={24} color={theme.text} />
        </Pressable>
        <Text style={[styles.title, { color: theme.text }]}>{otherUser?.display_name || otherUser?.username}</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {isLoading ? (
          <ActivityIndicator size="large" color={theme.text} />
        ) : (
          messages.map(renderMessage)
        )}
      </ScrollView>

      <View style={styles.inputContainer}>
        <Pressable onPress={onSharePress} style={styles.attachBtn}>
          <Feather name="paperclip" size={20} color="#000" />
        </Pressable>
        <TextInput
          style={[styles.input, { color: theme.text, borderColor: theme.border }]}
          placeholder="Send a message..."
          placeholderTextColor={theme.textSecondary}
          value={newMessage}
          onChangeText={setNewMessage}
        />
        <Pressable onPress={handleSend} style={styles.sendBtn}>
          <Feather name="send" size={20} color="#FFF" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 20,
    paddingTop: 50,
  },
  title: {
    fontSize: 20,
    fontWeight: '900',
  },
  backBtn: {
    padding: 10,
    marginLeft: -10,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  messageBubble: {
    maxWidth: '80%',
    padding: 15,
    borderRadius: 20,
    marginBottom: 10,
    borderWidth: 3,
    borderColor: '#000',
  },
  messageMe: {
    alignSelf: 'flex-end',
    backgroundColor: '#FFE9A6',
    borderBottomRightRadius: 4,
  },
  messageThem: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF',
    borderBottomLeftRadius: 4,
  },
  messageText: {
    fontSize: 16,
    fontWeight: '600',
  },
  textMe: { color: '#000' },
  textThem: { color: '#000' },
  attachmentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    padding: 10,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#000',
  },
  saveBtn: {
    backgroundColor: '#000',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    marginLeft: 'auto',
  },
  inputContainer: {
    flexDirection: 'row',
    padding: 15,
    paddingBottom: 30,
    backgroundColor: '#FFF',
    borderTopWidth: 3,
    borderColor: '#000',
    alignItems: 'center',
  },
  input: {
    flex: 1,
    borderWidth: 3,
    borderRadius: 20,
    paddingHorizontal: 15,
    paddingVertical: 10,
    marginHorizontal: 10,
    fontSize: 16,
    fontWeight: '600',
  },
  attachBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#EAEAEA',
    borderWidth: 3,
    borderColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FF6B8B',
    borderWidth: 3,
    borderColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  }
});

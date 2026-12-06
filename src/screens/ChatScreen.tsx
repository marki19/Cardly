import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator, Modal, Alert, Image } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { Collection } from '../types';
import { shareFolderWithFriend, importSharedFolderFromR2 } from '../utils/folderShare';
import { UserProfileModal } from '../components/UserProfileModal';

interface ChatScreenProps {
  conversationId: string;
  otherUser: any;
  onBack: () => void;
  theme: any;
  onSharePress?: () => void;
  folders?: Collection[];
  filesByFolder?: Record<string, any[]>;
  setFolders?: React.Dispatch<React.SetStateAction<Collection[]>>;
  setFilesByFolder?: React.Dispatch<React.SetStateAction<Record<string, any[]>>>;
  onOpenFolder?: (folder: Collection) => void;
}

export const ChatScreen: React.FC<ChatScreenProps> = ({
  conversationId,
  otherUser,
  onBack,
  theme,
  onSharePress,
  folders = [],
  filesByFolder = {},
  setFolders,
  setFilesByFolder,
  onOpenFolder,
}) => {
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [userId, setUserId] = useState('');
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [sharingFolderId, setSharingFolderId] = useState<string | null>(null);
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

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

  const handleShareFolder = async (folder: Collection) => {
    if (!userId || !otherUser?.id || sharingFolderId) return;
    setSharingFolderId(folder.id);
    try {
      await shareFolderWithFriend({
        senderId: userId,
        recipientId: otherUser.id,
        conversationId,
        folder,
        files: filesByFolder[folder.id] || [],
      });
      setIsShareModalOpen(false);
    } catch (e: any) {
      Alert.alert('Share Failed', e?.message || 'Could not share folder to R2.');
    } finally {
      setSharingFolderId(null);
    }
  };

  const handleOpenSharedFolder = async (msg: any) => {
    const title = msg.attachment_payload?.folderTitle;
    const existing = title
      ? folders.find((f) => f.title.toLowerCase() === String(title).toLowerCase())
      : undefined;

    if (existing && onOpenFolder) {
      onOpenFolder(existing);
      return;
    }

    if (!setFolders || !setFilesByFolder || savingMsgId) return;
    setSavingMsgId(msg.id);
    try {
      const res = await importSharedFolderFromR2({
        payload: msg.attachment_payload,
        setFolders,
        setFilesByFolder,
      });
      if (onOpenFolder) {
        onOpenFolder(res.folder);
      } else {
        Alert.alert(
          'Saved to Library',
          `Added "${res.folderTitle}" (${res.fileCount} file${res.fileCount === 1 ? '' : 's'}, ${res.cardCount} flashcards).`
        );
      }
    } catch (e: any) {
      Alert.alert('Open Failed', e?.message || 'Could not open shared folder.');
    } finally {
      setSavingMsgId(null);
    }
  };

  const formatMsgTime = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };

  const renderMessage = (msg: any) => {
    const isMe = msg.sender_id === userId;
    const timeLabel = formatMsgTime(msg.created_at);

    if (msg.attachment_type === 'shared_folder') {
      const folderTitle = msg.attachment_payload?.folderTitle || 'Shared Folder';
      const folderColor = msg.attachment_payload?.folderColor || '#FFD166';
      const fileCount = msg.attachment_payload?.fileCount ?? 0;
      const cardCount = msg.attachment_payload?.cardCount ?? 0;
      const alreadySaved = folders.some(
        (f) => f.title.toLowerCase() === String(folderTitle).toLowerCase()
      );
      const isBusy = savingMsgId === msg.id;

      return (
        <View key={msg.id} style={[styles.msgRow, isMe ? styles.msgRowMe : styles.msgRowThem]}>
          <View style={styles.folderCardWrap}>
            <View style={[styles.folderCardShadow, { backgroundColor: theme.border }]} />
            <Pressable
              disabled={isBusy}
              onPress={() => void handleOpenSharedFolder(msg)}
              style={({ pressed }) => [
                styles.folderCard,
                { borderColor: theme.border, backgroundColor: isMe ? '#FFFDF9' : '#FFF' },
                pressed && styles.pressedSmall,
              ]}
            >
              <View style={styles.folderCardTop}>
                <View style={[styles.folderIconBox, { backgroundColor: folderColor, borderColor: theme.border }]}>
                  <Feather name="folder" size={18} color="#000" />
                </View>
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.folderCardTitle} numberOfLines={1}>
                    {folderTitle}
                  </Text>
                  <Text style={styles.folderCardMeta}>
                    {fileCount} {fileCount === 1 ? 'file' : 'files'} · {cardCount} {cardCount === 1 ? 'card' : 'cards'}
                  </Text>
                </View>
              </View>
              <View style={[styles.folderOpenPill, { borderColor: theme.border, backgroundColor: isMe || alreadySaved ? '#FFE9A6' : '#4ECDC4' }]}>
                <Feather name={isMe || alreadySaved ? 'folder' : 'download'} size={13} color="#000" />
                <Text style={styles.folderOpenPillText}>
                  {isBusy ? 'Opening...' : isMe || alreadySaved ? 'Open Folder' : 'Save & Open'}
                </Text>
              </View>
            </Pressable>
          </View>
          {timeLabel ? <Text style={[styles.msgTime, { color: theme.textSecondary }]}>{timeLabel}</Text> : null}
        </View>
      );
    }

    return (
      <View key={msg.id} style={[styles.msgRow, isMe ? styles.msgRowMe : styles.msgRowThem]}>
        <View style={[styles.messageBubble, isMe ? styles.messageMe : styles.messageThem]}>
          {msg.attachment_type === 'reviewer_file' ? (
            <View style={styles.attachmentCard}>
              <Feather name="file-text" size={22} color="#000" />
              <Text style={{ fontWeight: '700', marginLeft: 8, color: '#000' }}>{msg.attachment_payload?.fileName}</Text>
            </View>
          ) : (
            <Text style={[styles.messageText, isMe ? styles.textMe : styles.textThem]}>{msg.content}</Text>
          )}
        </View>
        {timeLabel ? <Text style={[styles.msgTime, { color: theme.textSecondary }]}>{timeLabel}</Text> : null}
      </View>
    );
  };

  const displayName = otherUser?.display_name || otherUser?.username || 'Friend';

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={[styles.container, { backgroundColor: theme.primary }]}>
      <View style={[styles.header, { backgroundColor: theme.primary, borderBottomColor: theme.border }]}>
        <Pressable
          onPress={onBack}
          style={({ pressed }) => [styles.backBtn, { borderColor: theme.border }, pressed && styles.pressedSmall]}
        >
          <Feather name="arrow-left" size={20} color={theme.text} />
        </Pressable>

        <Pressable style={styles.headerCenter} onPress={() => setIsProfileOpen(true)}>
          <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
            {displayName}
          </Text>
          {otherUser?.username ? (
            <Text style={[styles.subtitle, { color: theme.textSecondary }]} numberOfLines={1}>
              @{otherUser.username}
            </Text>
          ) : null}
        </Pressable>

        <Pressable
          onPress={() => setIsProfileOpen(true)}
          style={({ pressed }) => [styles.topRightProfileWrap, pressed && styles.pressedSmall]}
          accessibilityLabel="View user profile"
        >
          <View style={[styles.topRightAvatar, { borderColor: theme.border, backgroundColor: theme.accent }]}>
            {otherUser?.avatar_url ? (
              <Image source={{ uri: otherUser.avatar_url }} style={{ width: '100%', height: '100%' }} />
            ) : (
              <Text style={{ fontSize: 16, fontWeight: '900', color: theme.text }}>
                {displayName.charAt(0).toUpperCase()}
              </Text>
            )}
          </View>
          <View style={[styles.topRightOnlineDot, { borderColor: theme.border }]} />
        </Pressable>
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={[styles.scrollContent, messages.length === 0 && { flexGrow: 1, justifyContent: 'center' }]}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
      >
        {isLoading ? (
          <ActivityIndicator size="large" color={theme.text} />
        ) : messages.length === 0 ? (
          <View style={styles.emptyChat}>
            <View style={[styles.emptyAvatar, { borderColor: theme.border, backgroundColor: theme.accent }]}>
              {otherUser?.avatar_url ? (
                <Image source={{ uri: otherUser.avatar_url }} style={{ width: '100%', height: '100%' }} />
              ) : (
                <Text style={{ fontSize: 28, fontWeight: '900', color: theme.text }}>
                  {displayName.charAt(0).toUpperCase()}
                </Text>
              )}
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>{displayName}</Text>
            <Text style={[styles.emptyHint, { color: theme.textSecondary }]}>
              Send a message or share a study folder below.
            </Text>
          </View>
        ) : (
          messages.map(renderMessage)
        )}
      </ScrollView>

      <View style={styles.inputContainer}>
        <Pressable
          onPress={() => {
            if (folders.length > 0) {
              setIsShareModalOpen(true);
            } else if (onSharePress) {
              onSharePress();
            } else {
              Alert.alert('No Folders', 'Create a folder on Home first to share it.');
            }
          }}
          style={styles.attachBtn}
        >
          <Feather name="folder-plus" size={20} color="#000" />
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

      <Modal visible={isShareModalOpen} transparent animationType="fade" onRequestClose={() => setIsShareModalOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 }} onPress={() => setIsShareModalOpen(false)}>
          <View style={{ backgroundColor: theme.primary, borderRadius: 16, borderWidth: 3, borderColor: theme.border, padding: 18, maxHeight: '75%' }} onStartShouldSetResponder={() => true}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ fontSize: 18, fontWeight: '900', color: theme.text }}>Share Folder via R2</Text>
              <Pressable onPress={() => setIsShareModalOpen(false)}>
                <Feather name="x" size={20} color={theme.text} />
              </Pressable>
            </View>
            <ScrollView>
              {folders.map((folder) => {
                const count = (filesByFolder[folder.id] || []).length;
                const isBusy = sharingFolderId === folder.id;
                return (
                  <Pressable
                    key={folder.id}
                    disabled={Boolean(sharingFolderId)}
                    onPress={() => handleShareFolder(folder)}
                    style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 12, borderWidth: 2.5, borderColor: theme.border, backgroundColor: '#FFF', marginBottom: 10, opacity: sharingFolderId && !isBusy ? 0.5 : 1 }}
                  >
                    <View style={{ width: 34, height: 34, borderRadius: 8, borderWidth: 2, borderColor: '#000', backgroundColor: folder.color || '#FFD166', alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
                      <Feather name="folder" size={16} color="#000" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '900', fontSize: 15, color: '#000' }} numberOfLines={1}>{folder.title}</Text>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#666' }}>{count} {count === 1 ? 'file' : 'files'}</Text>
                    </View>
                    <Text style={{ fontWeight: '900', color: '#000' }}>{isBusy ? 'Sharing...' : 'Send'}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
      <UserProfileModal
        visible={isProfileOpen}
        user={otherUser}
        theme={theme}
        onClose={() => setIsProfileOpen(false)}
      />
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
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 3,
    gap: 10,
  },
  headerCenter: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '600',
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 2.5,
    backgroundColor: '#FFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  topRightProfileWrap: {
    position: 'relative',
    width: 40,
    height: 40,
  },
  topRightAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2.5,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  topRightOnlineDot: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#4ECDC4',
    borderWidth: 2,
  },
  pressedSmall: {
    transform: [{ translateX: 1.5 }, { translateY: 1.5 }],
  },
  emptyChat: {
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  emptyAvatar: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 3,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    marginBottom: 10,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '900',
  },
  emptyHint: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 4,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 12,
  },
  msgRow: {
    marginBottom: 12,
    maxWidth: '82%',
  },
  msgRowMe: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
  },
  msgRowThem: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
  },
  msgTime: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
    marginHorizontal: 4,
  },
  messageBubble: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 2.5,
    borderColor: '#000',
  },
  messageMe: {
    backgroundColor: '#FFE9A6',
    borderBottomRightRadius: 4,
  },
  messageThem: {
    backgroundColor: '#FFF',
    borderBottomLeftRadius: 4,
  },
  messageText: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  textMe: { color: '#000' },
  textThem: { color: '#000' },
  folderCardWrap: {
    position: 'relative',
    width: 245,
  },
  folderCardShadow: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: -3,
    bottom: -3,
    borderRadius: 16,
  },
  folderCard: {
    width: 245,
    borderWidth: 2.5,
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  folderCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  folderIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderCardTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#000',
  },
  folderCardMeta: {
    fontSize: 12,
    fontWeight: '700',
    color: '#555',
    marginTop: 2,
  },
  folderOpenPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 2,
  },
  folderOpenPillText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000',
  },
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
    paddingHorizontal: 12,
    paddingVertical: 10,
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

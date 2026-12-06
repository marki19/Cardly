import React, { useState } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, TextInput, Alert,
  ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/edgeFunctions';
import { ThemePalette } from '../context/SettingsContext';

interface AdminNotifyScreenProps {
  theme: ThemePalette;
  onBack: () => void;
}

const AUDIENCES = [
  { id: 'all', label: 'All Users', icon: 'users', color: '#4ECDC4' },
  { id: 'active', label: 'Active Users', icon: 'activity', color: '#B8E986' },
];

export function AdminNotifyScreen({ theme, onBack }: AdminNotifyScreenProps) {
  const insets = useSafeAreaInsets();
  const [audience, setAudience] = useState('all');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ count: number; title: string } | null>(null);

  const handleSend = async () => {
    if (!title.trim() || !body.trim()) {
      Alert.alert('Missing Fields', 'Please fill in both title and message.');
      return;
    }

    Alert.alert(
      'Send Notification?',
      `Send "${title}" to ${audience === 'all' ? 'all users' : 'active users'}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send',
          onPress: async () => {
            setSending(true);
            try {
              const { data, error } = await supabase.functions.invoke('send-notification', {
                body: { title: title.trim(), body: body.trim(), audience },
              });
              if (error) throw new Error(await functionErrorMessage(error, 'Failed to send notification.'));
              if (data?.error) throw new Error(data.error);
              
              setSent({ count: data.sent || 0, title: title.trim() });
              setTitle('');
              setBody('');
            } catch (e: any) {
              Alert.alert('Error', e.message);
            } finally {
              setSending(false);
            }
          },
        },
      ]
    );
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.primary, paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={onBack} style={styles.backBtn}>
          <Feather name="arrow-left" size={22} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Send Notification</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Success Banner */}
        {sent && (
          <View style={[styles.successBanner, { backgroundColor: '#B8E98622', borderColor: '#B8E986' }]}>
            <Feather name="check-circle" size={18} color="#B8E986" />
            <Text style={[styles.successText, { color: '#B8E986' }]}>
              {`"${sent.title}" sent to ${sent.count} device${sent.count !== 1 ? 's' : ''}!`}
            </Text>
            <Pressable onPress={() => setSent(null)}>
              <Feather name="x" size={16} color="#B8E986" />
            </Pressable>
          </View>
        )}

        {/* Audience Picker */}
        <Text style={[styles.fieldLabel, { color: theme.text }]}>Audience</Text>
        <View style={styles.audienceRow}>
          {AUDIENCES.map(a => (
            <Pressable
              key={a.id}
              onPress={() => setAudience(a.id)}
              style={[
                styles.audienceChip,
                {
                  backgroundColor: audience === a.id ? a.color + '22' : theme.primary,
                  borderColor: audience === a.id ? a.color : theme.border,
                },
              ]}
            >
              <Feather name={a.icon as any} size={16} color={audience === a.id ? a.color : theme.text + '66'} />
              <Text style={[
                styles.audienceText,
                { color: audience === a.id ? a.color : theme.text + '88' },
              ]}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Title Input */}
        <Text style={[styles.fieldLabel, { color: theme.text }]}>Title</Text>
        <View style={[styles.inputWrap, { borderColor: theme.border, backgroundColor: theme.primary }]}>
          <View style={[styles.inputShadow, { backgroundColor: theme.border }]} />
          <TextInput
            style={[styles.input, { color: theme.text }]}
            placeholder="Notification title..."
            placeholderTextColor={theme.text + '44'}
            value={title}
            onChangeText={setTitle}
            maxLength={100}
          />
        </View>

        {/* Body Input */}
        <Text style={[styles.fieldLabel, { color: theme.text }]}>Message</Text>
        <View style={[styles.inputWrap, styles.inputWrapLarge, { borderColor: theme.border, backgroundColor: theme.primary }]}>
          <View style={[styles.inputShadow, { backgroundColor: theme.border }]} />
          <TextInput
            style={[styles.input, styles.inputLarge, { color: theme.text }]}
            placeholder="Notification message..."
            placeholderTextColor={theme.text + '44'}
            value={body}
            onChangeText={setBody}
            multiline
            numberOfLines={5}
            textAlignVertical="top"
            maxLength={500}
          />
        </View>
        <Text style={[styles.charCount, { color: theme.text + '44' }]}>{body.length}/500</Text>

        {/* Send Button */}
        <Pressable
          onPress={handleSend}
          disabled={sending || !title.trim() || !body.trim()}
          style={({ pressed }) => [
            styles.sendBtn,
            {
              backgroundColor: sending || !title.trim() || !body.trim() ? theme.border : '#FFD166',
              borderColor: '#000',
            },
            pressed && { transform: [{ translateY: 3 }] },
          ]}
        >
          <View style={[styles.sendBtnShadow, { backgroundColor: '#000' }]} />
          {sending ? (
            <ActivityIndicator color="#000" />
          ) : (
            <>
              <Feather name="send" size={18} color="#000" />
              <Text style={styles.sendBtnText}>Send Notification</Text>
            </>
          )}
        </Pressable>

        <View style={{ height: 100 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 14,
  },
  backBtn: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '900', letterSpacing: -0.5 },
  scrollContent: { paddingHorizontal: 16 },
  successBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderRadius: 12, borderWidth: 2, padding: 14, marginBottom: 20,
  },
  successText: { flex: 1, fontSize: 13, fontWeight: '700' },
  fieldLabel: { fontSize: 14, fontWeight: '800', marginBottom: 8, letterSpacing: -0.3 },
  audienceRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  audienceChip: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 2,
  },
  audienceText: { fontSize: 13, fontWeight: '700' },
  inputWrap: {
    borderRadius: 14, borderWidth: 2.5, paddingHorizontal: 14, paddingVertical: 12,
    marginBottom: 20, position: 'relative',
  },
  inputShadow: {
    position: 'absolute', top: 4, left: 0, right: -4,
    bottom: -4, borderRadius: 14, zIndex: -1,
  },
  inputWrapLarge: { minHeight: 120 },
  input: { fontSize: 15, fontWeight: '600' },
  inputLarge: { minHeight: 96 },
  charCount: { fontSize: 11, fontWeight: '600', textAlign: 'right', marginTop: -14, marginBottom: 20 },
  sendBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 10, borderRadius: 14, borderWidth: 2.5, paddingVertical: 16,
    position: 'relative',
  },
  sendBtnShadow: {
    position: 'absolute', top: 4, left: 0, right: -4,
    bottom: -4, borderRadius: 14, zIndex: -1,
  },
  sendBtnText: { fontSize: 16, fontWeight: '900', color: '#000' },
});

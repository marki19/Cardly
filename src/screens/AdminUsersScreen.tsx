import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator,
  RefreshControl, TextInput, Alert,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/edgeFunctions';
import { ThemePalette } from '../context/SettingsContext';

interface User {
  id: string;
  email: string;
  display_name: string | null;
  username: string | null;
  role: string;
  is_admin: boolean;
  credits: number;
  created_at: string;
}

interface AdminUsersScreenProps {
  theme: ThemePalette;
  onBack: () => void;
}

export function AdminUsersScreen({ theme, onBack }: AdminUsersScreenProps) {
  const insets = useSafeAreaInsets();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [editingCredits, setEditingCredits] = useState<string | null>(null);
  const [creditInput, setCreditInput] = useState('');

  const fetchUsers = useCallback(async () => {
    try {
      const { data, error } = await supabase.functions.invoke('admin-action', {
        body: { action: 'get_users', payload: {} },
      });
      if (error) throw new Error(await functionErrorMessage(error, 'Failed to load users.'));
      if (data?.error) throw new Error(data.error);
      setUsers(data.users || []);
    } catch (e: any) {
      console.error('Admin users error:', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void (async () => { await fetchUsers(); })();
  }, [fetchUsers]);

  const onRefresh = () => { setRefreshing(true); fetchUsers(); };

  const handleSetCredits = async (userId: string) => {
    const amount = parseInt(creditInput);
    if (isNaN(amount) || amount < 0) {
      Alert.alert('Invalid', 'Enter a valid number');
      return;
    }
    try {
      const { data, error } = await supabase.functions.invoke('admin-action', {
        body: { action: 'set_credits', payload: { userId, credits: amount } },
      });
      if (error) throw new Error(await functionErrorMessage(error, 'Failed to update credits.'));
      if (data?.error) throw new Error(data.error);
      setEditingCredits(null);
      setCreditInput('');
      fetchUsers();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const handleToggleRole = async (userId: string, currentRole: string) => {
    const newRole = currentRole === 'admin' ? 'user' : 'admin';
    Alert.alert(
      'Change Role',
      `Set this user to "${newRole}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          onPress: async () => {
            try {
              const { data, error } = await supabase.functions.invoke('admin-action', {
                body: { action: 'set_role', payload: { userId, role: newRole } },
              });
              if (error) throw new Error(await functionErrorMessage(error, 'Failed to update role.'));
              if (data?.error) throw new Error(data.error);
              fetchUsers();
            } catch (e: any) {
              Alert.alert('Error', e.message);
            }
          },
        },
      ]
    );
  };

  const filteredUsers = users.filter(u =>
    (u.email || '').toLowerCase().includes(search.toLowerCase()) ||
    (u.display_name || '').toLowerCase().includes(search.toLowerCase()) ||
    (u.username || '').toLowerCase().includes(search.toLowerCase())
  );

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
        <Text style={[styles.headerTitle, { color: theme.text }]}>Manage Users</Text>
        <Text style={[styles.userCount, { color: theme.text + '66' }]}>{users.length}</Text>
      </View>

      {/* Search */}
      <View style={[styles.searchWrap, { borderColor: theme.border, backgroundColor: theme.primary }]}>
        <Feather name="search" size={16} color={theme.text + '66'} />
        <TextInput
          style={[styles.searchInput, { color: theme.text }]}
          placeholder="Search users..."
          placeholderTextColor={theme.text + '44'}
          value={search}
          onChangeText={setSearch}
        />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.text} />}
      >
        {filteredUsers.map(user => (
          <View key={user.id} style={[styles.userCard, { backgroundColor: theme.primary, borderColor: theme.border }]}>
            <View style={[styles.userCardShadow, { backgroundColor: theme.border }]} />
            
            <View style={styles.userHeader}>
              <View style={styles.userInfo}>
                <Text style={[styles.userName, { color: theme.text }]} numberOfLines={1}>
                  {user.display_name || user.username || 'No Name'}
                </Text>
                <Text style={[styles.userEmail, { color: theme.text + '88' }]} numberOfLines={1}>
                  {user.email}
                </Text>
              </View>
              <Pressable
                onPress={() => handleToggleRole(user.id, user.role)}
                style={[
                  styles.roleBadge,
                  { backgroundColor: user.role === 'admin' ? '#FF6B8B22' : '#4ECDC422' },
                ]}
              >
                <Text style={[
                  styles.roleText,
                  { color: user.role === 'admin' ? '#FF6B8B' : '#4ECDC4' },
                ]}>
                  {user.role}
                </Text>
              </Pressable>
            </View>

            <View style={styles.userMeta}>
              <View style={styles.creditRow}>
                <Feather name="credit-card" size={14} color="#FFD166" />
                {editingCredits === user.id ? (
                  <View style={styles.creditEdit}>
                    <TextInput
                      style={[styles.creditInput, { color: theme.text, borderColor: theme.border }]}
                      value={creditInput}
                      onChangeText={setCreditInput}
                      keyboardType="numeric"
                      autoFocus
                      placeholder="0"
                      placeholderTextColor={theme.text + '44'}
                    />
                    <Pressable onPress={() => handleSetCredits(user.id)} style={[styles.creditSaveBtn, { backgroundColor: '#B8E986' }]}>
                      <Feather name="check" size={14} color="#000" />
                    </Pressable>
                    <Pressable onPress={() => { setEditingCredits(null); setCreditInput(''); }} style={[styles.creditSaveBtn, { backgroundColor: '#FF6B8B' }]}>
                      <Feather name="x" size={14} color="#FFF" />
                    </Pressable>
                  </View>
                ) : (
                  <Pressable onPress={() => { setEditingCredits(user.id); setCreditInput(String(user.credits)); }}>
                    <Text style={[styles.creditText, { color: theme.text }]}>
                      {user.credits} credits  ✏️
                    </Text>
                  </Pressable>
                )}
              </View>
              <Text style={[styles.dateText, { color: theme.text + '44' }]}>
                Joined {new Date(user.created_at).toLocaleDateString()}
              </Text>
            </View>
          </View>
        ))}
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
  userCount: { fontSize: 14, fontWeight: '800', width: 40, textAlign: 'right' },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', marginHorizontal: 16,
    borderRadius: 12, borderWidth: 2, paddingHorizontal: 12, paddingVertical: 10,
    marginBottom: 16, gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, fontWeight: '600', padding: 0 },
  scrollContent: { paddingHorizontal: 16 },
  userCard: {
    borderRadius: 16, borderWidth: 2.5, padding: 16,
    marginBottom: 12, position: 'relative',
  },
  userCardShadow: {
    position: 'absolute', top: 4, left: 0, right: -4,
    bottom: -4, borderRadius: 16, zIndex: -1,
  },
  userHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  userInfo: { flex: 1, marginRight: 10 },
  userName: { fontSize: 15, fontWeight: '800', letterSpacing: -0.3 },
  userEmail: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  roleBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  roleText: { fontSize: 11, fontWeight: '900', textTransform: 'uppercase' },
  userMeta: { gap: 6 },
  creditRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  creditText: { fontSize: 13, fontWeight: '700' },
  creditEdit: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  creditInput: {
    borderWidth: 2, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4,
    width: 70, fontSize: 14, fontWeight: '700',
  },
  creditSaveBtn: {
    width: 28, height: 28, borderRadius: 8,
    justifyContent: 'center', alignItems: 'center',
  },
  dateText: { fontSize: 11, fontWeight: '600' },
});

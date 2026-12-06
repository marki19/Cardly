import React from 'react';
import { ActivityIndicator, View, Text, StyleSheet, Pressable, ScrollView, Platform, TextInput, Switch, Image, Alert } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Feather } from '@expo/vector-icons';
import {
  GoogleSignin,
  isCancelledResponse,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import { useSettings, THEMES, ThemePalette, ApiKey, ConnectedAccount } from '../context/SettingsContext';
import { supabase } from '../lib/supabase';
import { getCacheStats, clearCache, setCacheLimit, CURRENT_CACHE_LIMIT, CacheStats } from '../utils/aiCache';
import { sendSampleNotification } from '../utils/notifications';

const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

export type SettingsPane = 'account' | 'appearance' | 'notifications' | 'sync' | 'about' | 'admin';

interface SettingsScreenProps {
  pane: SettingsPane;
  onBack: () => void;
  folders?: { id: string; title: string; color: string }[];
  onOpenTokens?: () => void;
  onPullCloudFiles?: () => void;
  isPullingCloud?: boolean;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  pane,
  onBack,
  folders = [],
  onOpenTokens,
  onPullCloudFiles,
  isPullingCloud = false,
}) => {
  const { 
    currentTheme, activePaletteId, setActivePaletteId, 
    apiKeys, setApiKeys, 
    notificationPrefs, setNotificationPrefs, 
    accounts, addAccount, removeAccount, activeAccountId, setActiveAccountId, switchAccount,
    alerts, addAlert,
    syncEnabledFolders, toggleFolderSync
  } = useSettings();
  const [newApiKey, setNewApiKey] = React.useState('');
  const [selectedProvider, setSelectedProvider] = React.useState<ApiKey['provider']>('Gemini');
  const [showNewKey, setShowNewKey] = React.useState(false);
  const [revealedIdx, setRevealedIdx] = React.useState<number | null>(null);
  const [addingAccount, setAddingAccount] = React.useState(false);
  const [switchingAccountId, setSwitchingAccountId] = React.useState<string | null>(null);
  const [cacheStats, setCacheStats] = React.useState<CacheStats | null>(null);
  const [limitInput, setLimitInput] = React.useState((CURRENT_CACHE_LIMIT / (1024 * 1024)).toString());
  const styles = React.useMemo(() => getStyles(currentTheme), [currentTheme]);

  React.useEffect(() => {
    if (pane === 'sync') {
      getCacheStats().then(stats => {
        setCacheStats(stats);
        if (stats.percentUsed >= 90) {
          addAlert({
            title: 'AI Cache Almost Full',
            message: `Your AI Cache is ${stats.percentUsed}% full. Consider clearing it soon.`,
            type: 'warning'
          });
        }
      });
    }
  }, [pane]);

  const PROVIDER_OPTIONS: { id: ApiKey['provider']; placeholder: string; color: string }[] = [
    { id: 'Gemini', placeholder: 'AIza...', color: '#FFD166' },
    { id: 'OpenAI', placeholder: 'sk-...', color: '#4ECDC4' },
    { id: 'Anthropic', placeholder: 'sk-ant-...', color: '#B19BFF' },
    { id: 'Other', placeholder: 'Paste API key...', color: '#FF9EBB' },
  ];

  const activeProviderMeta =
    PROVIDER_OPTIONS.find((p) => p.id === selectedProvider) ?? PROVIDER_OPTIONS[0];
  const isKeyValid = newApiKey.trim().length >= 8;

  const handlePasteKey = async () => {
    try {
      const text = await Clipboard.getStringAsync();
      const cleaned = text?.replace(/[\r\n]+/g, '').trim();
      if (cleaned) {
        setNewApiKey(cleaned);
      }
    } catch {
      // Clipboard unavailable
    }
  };

  const handleAddGoogleAccount = async () => {
    if (addingAccount || accounts.length >= 2) return;
    if (!GOOGLE_WEB_CLIENT_ID) {
      Alert.alert(
        'Google Sign-In Setup',
        'Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in .env to link a Google account.'
      );
      return;
    }

    setAddingAccount(true);
    try {
      // Snapshot current session tokens before switching to the new Google account
      const { data: { session: prevSession } } = await supabase.auth.getSession();
      if (prevSession?.user && !prevSession.user.is_anonymous && prevSession.user.email) {
        addAccount({
          id: prevSession.user.id,
          email: prevSession.user.email,
          name:
            prevSession.user.user_metadata?.full_name ||
            prevSession.user.user_metadata?.name ||
            prevSession.user.email.split('@')[0],
          avatarUrl:
            prevSession.user.user_metadata?.avatar_url ||
            prevSession.user.user_metadata?.picture,
          accessToken: prevSession.access_token,
          refreshToken: prevSession.refresh_token,
        });
      }

      GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      try {
        // Sign out cached GoogleSignin selection so the account picker lets user choose another account
        await GoogleSignin.signOut();
      } catch {
        // Ignore if no previous GoogleSignin session exists
      }
      const response = await GoogleSignin.signIn();

      if (isCancelledResponse(response)) {
        return;
      }

      if (!isSuccessResponse(response) || !response.data.user || !response.data.idToken) {
        Alert.alert('Google Sign-In', 'Could not read Google account token.');
        return;
      }

      const gUser = response.data.user;
      const alreadyLinked = accounts.some(
        a => a.email.toLowerCase() === gUser.email.toLowerCase()
      );
      if (alreadyLinked) {
        Alert.alert('Already Linked', `${gUser.email} is already in your Google Accounts list.`);
        return;
      }

      const { data: authData, error: authError } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: response.data.idToken,
      });

      if (authError || !authData.session || !authData.user) {
        Alert.alert('Google Sign-In Error', authError?.message || 'Could not authenticate Google account.');
        return;
      }

      addAccount({
        id: authData.user.id,
        email: authData.user.email || gUser.email,
        name: gUser.name || gUser.email.split('@')[0],
        avatarUrl: gUser.photo || undefined,
        accessToken: authData.session.access_token,
        refreshToken: authData.session.refresh_token,
      });
      setActiveAccountId(authData.user.id);
    } catch (error: any) {
      if (error?.code === statusCodes.SIGN_IN_CANCELLED || error?.code === statusCodes.IN_PROGRESS) {
        return;
      }
      if (error?.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        Alert.alert('Google Sign-In Error', 'Google Play Services is not available or outdated.');
        return;
      }
      Alert.alert('Google Sign-In Error', error?.message || 'Could not link Google account.');
    } finally {
      setAddingAccount(false);
    }
  };

  const handleSwitchAccount = async (acc: ConnectedAccount) => {
    if (switchingAccountId || acc.id === activeAccountId) return;
    setSwitchingAccountId(acc.id);
    try {
      const res = await switchAccount(acc.id);
      if (res.ok) return;

      if (res.needsReauth) {
        if (!GOOGLE_WEB_CLIENT_ID) {
          Alert.alert('Switch Account', 'Please sign in again to switch to this account.');
          return;
        }
        GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
        await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        try {
          await GoogleSignin.signOut();
        } catch {
          // Ignore if no cached GoogleSignin session
        }
        const response = await GoogleSignin.signIn();
        if (isCancelledResponse(response)) return;
        if (!isSuccessResponse(response) || !response.data.idToken || !response.data.user) {
          Alert.alert('Switch Account', 'Could not verify Google account.');
          return;
        }
        const { data: authData, error: authError } = await supabase.auth.signInWithIdToken({
          provider: 'google',
          token: response.data.idToken,
        });
        if (authError || !authData.session || !authData.user) {
          Alert.alert('Switch Account Error', authError?.message || 'Could not switch account.');
          return;
        }
        const gUser = response.data.user;
        addAccount({
          id: authData.user.id,
          email: authData.user.email || gUser.email,
          name: gUser.name || gUser.email.split('@')[0],
          avatarUrl: gUser.photo || undefined,
          accessToken: authData.session.access_token,
          refreshToken: authData.session.refresh_token,
        });
        setActiveAccountId(authData.user.id);
        return;
      }

      if (res.error) {
        Alert.alert('Switch Account Error', res.error);
      }
    } catch (error: any) {
      if (error?.code === statusCodes.SIGN_IN_CANCELLED || error?.code === statusCodes.IN_PROGRESS) {
        return;
      }
      Alert.alert('Switch Account Error', error?.message || 'Could not switch account.');
    } finally {
      setSwitchingAccountId(null);
    }
  };

  const renderAccountPane = () => (
    <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
      <View style={styles.byokHeaderRow}>
        <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Google Accounts</Text>
        <View style={[styles.slotCounterBadge, { borderColor: currentTheme.border, backgroundColor: accounts.length === 2 ? '#E8F8F5' : '#FFF' }]}>
          <View style={styles.slotDotsRow}>
            {[0, 1].map((slot) => (
              <View
                key={slot}
                style={[
                  styles.slotDot,
                  {
                    borderColor: currentTheme.border,
                    backgroundColor: slot < accounts.length ? '#4ECDC4' : '#FFF',
                  },
                ]}
              />
            ))}
          </View>
          <Text style={styles.slotCounterText}>{accounts.length}/2</Text>
        </View>
      </View>
      <Text style={{ fontSize: 14, color: currentTheme.textSecondary, marginTop: 6, marginBottom: 16, fontWeight: '600' }}>
        Switch active profile or link a secondary Google account.
      </Text>

      {accounts.map(acc => {
        const isActive = acc.id === activeAccountId;
        const initial = (acc.name || acc.email || 'G').trim().charAt(0).toUpperCase();
        return (
          <View key={acc.id} style={[styles.menuItemWrapper, { marginBottom: 14 }]}>
            <View style={styles.cardShadow} />
            <Pressable
              style={({ pressed }) => [
                styles.accountCard,
                {
                  borderColor: currentTheme.border,
                  backgroundColor: isActive ? '#E8F8F5' : '#FFF',
                },
                !isActive && pressed && styles.pressedEffect,
              ]}
              onPress={() => {
                if (!isActive) void handleSwitchAccount(acc);
              }}
            >
              <View style={styles.avatarWrap}>
                {acc.avatarUrl ? (
                  <Image source={{ uri: acc.avatarUrl }} style={[styles.accountAvatar, { borderColor: currentTheme.border }]} />
                ) : (
                  <View style={[styles.accountAvatar, { borderColor: currentTheme.border, backgroundColor: isActive ? '#4ECDC4' : '#FFE9A6' }]}>
                    <Text style={[styles.accountAvatarText, { color: isActive ? '#FFF' : '#000' }]}>{initial}</Text>
                  </View>
                )}
                {isActive && <View style={[styles.activeOnlineDot, { borderColor: currentTheme.border }]} />}
              </View>

              <View style={{ flex: 1, marginLeft: 12, marginRight: 8 }}>
                <Text style={styles.accountName} numberOfLines={1}>{acc.name}</Text>
                <Text style={[styles.accountEmail, { color: currentTheme.textSecondary }]} numberOfLines={1}>{acc.email}</Text>
              </View>

              {isActive ? (
                <View style={[styles.activeAccountPill, { borderColor: currentTheme.border }]}>
                  <Feather name="check" size={13} color="#FFF" />
                  <Text style={styles.activeAccountPillText}>Active</Text>
                </View>
              ) : (
                <View style={styles.accountActionsRow}>
                  <Pressable
                    style={({ pressed }) => [styles.switchAccountBtn, { borderColor: currentTheme.border }, pressed && styles.pressedEffect]}
                    onPress={() => void handleSwitchAccount(acc)}
                    disabled={switchingAccountId !== null}
                  >
                    {switchingAccountId === acc.id ? (
                      <ActivityIndicator size="small" color="#000" />
                    ) : (
                      <Text style={styles.switchAccountBtnText}>Switch</Text>
                    )}
                  </Pressable>
                  {accounts.length > 1 && (
                    <Pressable
                      style={({ pressed }) => [styles.removeAccountBtn, { borderColor: currentTheme.border }, pressed && styles.pressedEffect]}
                      onPress={() => removeAccount(acc.id)}
                      accessibilityLabel="Remove account"
                    >
                      <Feather name="trash-2" size={15} color="#FF4D4D" />
                    </Pressable>
                  )}
                </View>
              )}
            </Pressable>
          </View>
        );
      })}

      {accounts.length < 2 && (
        <View style={{ position: 'relative', marginTop: 2, marginBottom: 28 }}>
          <View style={styles.cardShadow} />
          <Pressable
            style={({ pressed }) => [
              styles.addAccountCard,
              { borderColor: currentTheme.border },
              pressed && styles.pressedEffect,
            ]}
            disabled={addingAccount}
            onPress={handleAddGoogleAccount}
          >
            <View style={[styles.addAccountIconBadge, { borderColor: currentTheme.border }]}>
              {addingAccount ? (
                <ActivityIndicator size="small" color="#000" />
              ) : (
                <Feather name="user-plus" size={18} color="#000" />
              )}
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.addAccountTitle}>
                {addingAccount ? 'Opening Google Sign-In...' : 'Add Secondary Account'}
              </Text>
              <Text style={[styles.addAccountSub, { color: currentTheme.textSecondary }]}>Link another Google profile</Text>
            </View>
            <View style={[styles.addAccountPlusPill, { borderColor: currentTheme.border }]}>
              <Feather name="plus" size={16} color="#000" />
            </View>
          </Pressable>
        </View>
      )}
      {accounts.length >= 2 && <View style={{ marginBottom: 20 }} />}

      {/* ── BYOK Section ── */}
      <View style={styles.byokHeaderRow}>
        <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Bring Your Own Key</Text>
        <View style={[styles.slotCounterBadge, { borderColor: currentTheme.border, backgroundColor: apiKeys.length > 0 ? '#FFE9A6' : '#FFF' }]}>
          <View style={styles.slotDotsRow}>
            {[0, 1, 2].map((slot) => (
              <View
                key={slot}
                style={[
                  styles.slotDot,
                  {
                    borderColor: currentTheme.border,
                    backgroundColor: slot < apiKeys.length ? '#4ECDC4' : '#FFF',
                  },
                ]}
              />
            ))}
          </View>
          <Text style={styles.slotCounterText}>{apiKeys.length}/3</Text>
        </View>
      </View>

      <Text style={{ fontSize: 14, color: currentTheme.textSecondary, marginTop: 6, marginBottom: 16, fontWeight: '600' }}>
        Stored securely on your device. Tap a provider, paste your key, and switch anytime.
      </Text>

      {/* Active Mode Banner */}
      <View style={[styles.menuItemWrapper, { marginBottom: 18 }]}>
        <View style={styles.cardShadow} />
        <View
          style={[
            styles.byokBanner,
            {
              borderColor: currentTheme.border,
              backgroundColor: apiKeys.length > 0 ? '#FFE9A6' : '#E8F8F5',
            },
          ]}
        >
          <View
            style={[
              styles.iconBox,
              {
                width: 40,
                height: 40,
                backgroundColor: apiKeys.length > 0 ? '#FFD166' : '#4ECDC4',
              },
            ]}
          >
            <Feather name={apiKeys.length > 0 ? 'zap' : 'cpu'} size={20} color="#000" />
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={{ fontSize: 16, fontWeight: '900', color: '#000' }}>
              {apiKeys.length > 0 ? 'Personal API Key Active' : 'Using Standard Cardly AI'}
            </Text>
            <Text style={{ fontSize: 12, fontWeight: '600', color: '#444' }}>
              {apiKeys.length > 0
                ? `${apiKeys.length} key${apiKeys.length > 1 ? 's' : ''} saved locally`
                : 'Add a key below to bypass credit limits'}
            </Text>
          </View>
        </View>
      </View>

      {/* Saved Keys List */}
      {apiKeys.length > 0 && (
        <View style={{ gap: 12, marginBottom: 20 }}>
          {apiKeys.map((k, idx) => {
            const isRevealed = revealedIdx === idx;
            const meta = PROVIDER_OPTIONS.find((p) => p.id === k.provider) ?? PROVIDER_OPTIONS[3];
            return (
              <View key={idx} style={{ position: 'relative' }}>
                <View style={styles.cardShadow} />
                <View style={[styles.keyCard, { borderColor: currentTheme.border, backgroundColor: '#FFFDF9' }]}>
                  <View style={[styles.providerTag, { backgroundColor: meta.color, borderColor: currentTheme.border }]}>
                    <Text style={styles.providerTagText}>{k.provider}</Text>
                  </View>

                  <Text style={styles.keyMaskText} numberOfLines={1}>
                    {isRevealed ? k.key : `•••• •••• ${k.key.slice(-4)}`}
                  </Text>

                  <Pressable
                    onPress={() => setRevealedIdx(isRevealed ? null : idx)}
                    style={styles.keyActionBtn}
                    hitSlop={8}
                  >
                    <Feather name={isRevealed ? 'eye-off' : 'eye'} size={18} color="#000" />
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      if (revealedIdx === idx) setRevealedIdx(null);
                      setApiKeys(apiKeys.filter((_, i) => i !== idx));
                    }}
                    style={styles.keyActionBtn}
                    hitSlop={8}
                  >
                    <Feather name="trash-2" size={18} color="#FF3B30" />
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* Add New Key Card */}
      {apiKeys.length < 3 && (
        <View style={[styles.menuItemWrapper, { marginBottom: 20 }]}>
          <View style={styles.cardShadow} />
          <View style={[styles.addKeyCard, { borderColor: currentTheme.border, backgroundColor: '#FFFDF9' }]}>
            <Text style={styles.addKeyLabel}>1. Choose Provider</Text>
            <View style={styles.providerChipsRow}>
              {PROVIDER_OPTIONS.map((prov) => {
                const active = selectedProvider === prov.id;
                return (
                  <Pressable
                    key={prov.id}
                    onPress={() => setSelectedProvider(prov.id)}
                    style={({ pressed }) => [
                      styles.providerChip,
                      {
                        borderColor: currentTheme.border,
                        backgroundColor: active ? prov.color : '#FFF',
                      },
                      pressed && styles.pressedEffect,
                    ]}
                  >
                    <Text style={[styles.providerChipText, active && { fontWeight: '900' }]}>
                      {prov.id}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.addKeyLabel, { marginTop: 14 }]}>2. Paste API Key</Text>
            <View style={[styles.keyInputRow, { borderColor: currentTheme.border }]}>
              <TextInput
                style={styles.keyInputField}
                placeholder={`Enter ${selectedProvider} key (${activeProviderMeta.placeholder})`}
                placeholderTextColor="#999"
                secureTextEntry={!showNewKey}
                multiline={false}
                numberOfLines={1}
                autoCapitalize="none"
                autoCorrect={false}
                value={newApiKey}
                onChangeText={(t) => setNewApiKey(t.replace(/[\r\n]+/g, ''))}
              />
              <Pressable onPress={() => setShowNewKey((s) => !s)} style={styles.inputIconBtn} hitSlop={6}>
                <Feather name={showNewKey ? 'eye-off' : 'eye'} size={18} color="#555" />
              </Pressable>
              <Pressable
                onPress={handlePasteKey}
                style={[styles.pasteBtn, { borderColor: currentTheme.border }]}
              >
                <Feather name="clipboard" size={14} color="#000" />
                <Text style={styles.pasteBtnText}>Paste</Text>
              </Pressable>
            </View>

            <View style={{ position: 'relative', marginTop: 16 }}>
              <View style={[styles.inputShadow, { borderRadius: 12 }]} />
              <Pressable
                disabled={!isKeyValid}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  !isKeyValid && { backgroundColor: '#E5E7EB', opacity: 0.7 },
                  pressed && isKeyValid && styles.pressedEffect,
                ]}
                onPress={() => {
                  if (!isKeyValid) return;
                  setApiKeys([...apiKeys, { provider: selectedProvider, key: newApiKey.trim() }]);
                  setNewApiKey('');
                  setShowNewKey(false);
                }}
              >
                <Text style={styles.secondaryBtnText}>
                  {isKeyValid ? `Save ${selectedProvider} Key` : 'Enter a valid API Key'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </ScrollView>
  );

  const renderAppearancePane = () => (
    <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 32 }}>
      <Text style={styles.sectionTitle}>Neo-Brutalist Themes</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {THEMES.map(theme => {
          const isActive = activePaletteId === theme.id;
          return (
            <View key={theme.id} style={{ width: '48%', marginBottom: 16, position: 'relative' }}>
              <View style={[styles.themeShadow, { backgroundColor: theme.border, top: 4, left: 4, right: -4, bottom: -4, borderRadius: 14 }]} />
              <Pressable 
                style={({pressed}) => [
                  styles.themeCard, 
                  { backgroundColor: theme.primary, borderColor: theme.border, borderWidth: 3, borderRadius: 14, padding: 12 },
                  pressed && styles.pressedEffect
                ]}
                onPress={() => setActivePaletteId(theme.id)}
              >
                <View style={[styles.themeColorBlock, { backgroundColor: theme.accent, borderColor: theme.border, height: 54, borderRadius: 10, justifyContent: 'flex-end', padding: 6 }]}>
                  <View style={{ flexDirection: 'row', gap: 4 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.primary, borderWidth: 1.5, borderColor: theme.border }} />
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.text, borderWidth: 1.5, borderColor: theme.border }} />
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
                  <Text style={[styles.themeName, { color: theme.text, marginTop: 0, fontSize: 15 }]}>{theme.name}</Text>
                  {isActive && (
                    <View style={{ backgroundColor: '#B8E986', borderWidth: 2, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 }}>
                      <Text style={{ fontSize: 10, fontWeight: '900', color: '#000' }}>Active</Text>
                    </View>
                  )}
                </View>
              </Pressable>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );

  const renderNotificationsPane = () => (
    <ScrollView style={styles.content}>
      <Text style={styles.sectionTitle}>Notification Preferences</Text>
      
      {[
        { id: 'pushEnabled', label: 'Push Notifications', desc: 'Receive system level push notifications.' },
        { id: 'dailyReminders', label: 'Daily Reminders', desc: 'Get reminded to review your flashcards.' },
        { id: 'syncErrors', label: 'Sync Alerts', desc: 'Notify when cloud sync fails.' },
      ].map((item) => (
        <View key={item.id} style={styles.toggleRowWrapper}>
          <View style={styles.cardShadow} />
          <View style={styles.toggleRow}>
            <View style={{ flex: 1, paddingRight: 20 }}>
              <Text style={styles.toggleTitle}>{item.label}</Text>
              <Text style={styles.toggleDesc}>{item.desc}</Text>
            </View>
            <Switch 
              value={(notificationPrefs as any)[item.id]} 
              onValueChange={(val) => setNotificationPrefs({ ...notificationPrefs, [item.id]: val })} 
              trackColor={{ false: '#CCC', true: '#FFD166' }}
              thumbColor="#000"
            />
          </View>
        </View>
      ))}

      <View style={{ position: 'relative', marginTop: 8, marginBottom: 24 }}>
        <View style={[styles.cardShadow, { borderRadius: 14 }]} />
        <Pressable
          style={({ pressed }) => [
            {
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              backgroundColor: '#4ECDC4',
              borderWidth: 3,
              borderColor: currentTheme.border,
              borderRadius: 14,
              paddingVertical: 14,
            },
            pressed && styles.pressedEffect,
          ]}
          onPress={async () => {
            const res = await sendSampleNotification();
            if (res.ok) {
              Alert.alert('Test Scheduled', 'Lock your screen or wait 3 seconds to see the sample notification.');
            } else {
              Alert.alert('Notification Error', res.error || 'Could not send test notification.');
            }
          }}
        >
          <Feather name="bell" size={18} color="#000" />
          <Text style={{ fontSize: 15, fontWeight: '900', color: '#000' }}>Send Sample Notification (3s)</Text>
        </Pressable>
      </View>
    </ScrollView>
  );

  const renderAboutPane = () => (
    <ScrollView style={[styles.content, { backgroundColor: currentTheme.primary }]} contentContainerStyle={{ alignItems: 'center', paddingTop: 28, paddingBottom: 32 }}>
      <View style={{ position: 'relative', marginBottom: 18 }}>
        <View style={{ position: 'absolute', top: 6, left: 6, right: -6, bottom: -6, borderRadius: 22, backgroundColor: currentTheme.border, transform: [{ rotate: '-4deg' }] }} />
        <Image source={require('../../assets/splash.jpg')} style={{ width: 108, height: 108, borderRadius: 22, borderWidth: 4, borderColor: currentTheme.border, transform: [{ rotate: '-4deg' }] }} />
      </View>

      <Text style={{ fontSize: 24, fontWeight: '900', color: currentTheme.text, letterSpacing: -0.5 }}>Cardly</Text>
      <View style={{ marginTop: 6, marginBottom: 22, backgroundColor: '#FFE9A6', borderWidth: 2.5, borderColor: currentTheme.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}>
        <Text style={{ fontSize: 12, fontWeight: '900', color: '#000' }}>Version 1.0.0</Text>
      </View>

      <View style={{ width: '100%', position: 'relative', marginBottom: 16 }}>
        <View style={[styles.cardShadow, { borderRadius: 16 }]} />
        <View style={{ width: '100%', padding: 18, backgroundColor: '#FFF', borderWidth: 3, borderColor: currentTheme.border, borderRadius: 16 }}>
          <Text style={{ fontSize: 17, fontWeight: '900', color: '#000', marginBottom: 6 }}>Developed by Mark</Text>
          <Text style={{ fontSize: 14, fontWeight: '600', color: '#555', lineHeight: 21 }}>
            A Neo-Brutalist flashcard reviewer for fast recall, offline study, and AI deck generation.
          </Text>
        </View>
      </View>

      <View style={{ width: '100%', flexDirection: 'row', gap: 8 }}>
        {['React Native', 'Expo', 'Supabase + R2'].map((tech) => (
          <View key={tech} style={{ flex: 1, backgroundColor: '#E8F8F5', borderWidth: 2.5, borderColor: currentTheme.border, borderRadius: 12, paddingVertical: 10, alignItems: 'center' }}>
            <Text style={{ fontSize: 11, fontWeight: '900', color: '#000' }}>{tech}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );

  return (
    <View style={[styles.container, { backgroundColor: currentTheme.primary }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: currentTheme.primary, borderColor: currentTheme.border }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Pressable 
            style={({pressed}) => [styles.backBtn, pressed && { transform: [{translateX: -2}] }]} 
            onPress={onBack}
          >
            <Feather name="arrow-left" size={32} color={currentTheme.text} />
          </Pressable>
          <Text style={[styles.title, { color: currentTheme.text }]}>
            {pane === 'account' ? 'Account & API' : 
             pane === 'appearance' ? 'Appearance' : 
             pane === 'notifications' ? 'Notifications' : 
             pane === 'sync' ? 'Data & Storage' : 'About'}
          </Text>
        </View>
      </View>

      {/* Content */}
      <View style={{ flex: 1, backgroundColor: currentTheme.primary }}>
        {pane === 'account' && renderAccountPane()}
        {pane === 'appearance' && renderAppearancePane()}
        {pane === 'notifications' && renderNotificationsPane()}
        {pane === 'sync' && (
          <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 32 }}>
            <Text style={styles.sectionTitle}>Data & AI Cache</Text>

            <View style={{ position: 'relative', marginBottom: 18 }}>
              <View style={[styles.cardShadow, { borderRadius: 16 }]} />
              <View style={{ backgroundColor: '#FFF', borderWidth: 3, borderColor: currentTheme.border, borderRadius: 16, padding: 16 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <Text style={{ fontSize: 16, fontWeight: '900', color: '#000' }}>AI Cache Storage</Text>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#555' }}>
                    {((cacheStats?.sizeBytes || 0) / (1024 * 1024)).toFixed(2)} MB · {cacheStats?.itemCount || 0} items
                  </Text>
                </View>

                <View style={{ height: 14, backgroundColor: '#EFECE4', borderRadius: 999, borderWidth: 2, borderColor: currentTheme.border, overflow: 'hidden', marginBottom: 14 }}>
                  <View style={{ height: '100%', width: `${Math.max(4, cacheStats?.percentUsed || 0)}%`, backgroundColor: (cacheStats?.percentUsed || 0) > 85 ? '#FF6B8B' : '#4ECDC4' }} />
                </View>

                <Text style={{ fontSize: 12, fontWeight: '800', color: '#555', marginBottom: 6 }}>Cache Limit (MB)</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput 
                    style={[styles.input, { flex: 1, borderWidth: 2.5, borderColor: currentTheme.border, backgroundColor: currentTheme.primary, color: currentTheme.text, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, fontWeight: '800' }]} 
                    keyboardType="numeric"
                    value={limitInput}
                    onChangeText={setLimitInput}
                  />
                  <Pressable 
                    style={({ pressed }) => [{ backgroundColor: '#FFD166', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, borderWidth: 2.5, borderColor: currentTheme.border }, pressed && styles.pressedEffect]}
                    onPress={() => {
                      const mb = parseInt(limitInput, 10);
                      if (!isNaN(mb) && mb > 0) {
                        setCacheLimit(mb);
                        getCacheStats().then(setCacheStats);
                      }
                    }}
                  >
                    <Text style={{ fontWeight: '900', color: '#000' }}>Apply</Text>
                  </Pressable>
                </View>

                <Pressable 
                  style={({pressed}) => [styles.secondaryBtn, pressed && styles.pressedEffect, { backgroundColor: '#FF6B8B', borderColor: currentTheme.border, marginTop: 12, paddingVertical: 11, borderRadius: 10 }]}
                  onPress={() => {
                    Alert.alert(
                      'Clear Cache?',
                      'This will delete all locally cached AI flashcards. You will need to use AI balance to re-generate them if viewed offline.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Clear', style: 'destructive', onPress: async () => {
                            await clearCache();
                            getCacheStats().then(setCacheStats);
                        }}
                      ]
                    );
                  }}
                >
                  <Text style={[styles.secondaryBtnText, { color: '#000', fontSize: 14 }]}>Clear Cached Flashcards</Text>
                </Pressable>
              </View>
            </View>

            {onPullCloudFiles && (
              <View style={{ position: 'relative' }}>
                <View style={[styles.cardShadow, { borderRadius: 16 }]} />
                <View style={{ backgroundColor: '#FFF', borderWidth: 3, borderColor: currentTheme.border, borderRadius: 16, padding: 16 }}>
                  <Text style={{ fontSize: 16, fontWeight: '900', color: '#000', marginBottom: 4 }}>Cloud Library Sync</Text>
                  <Text style={{ fontSize: 12, color: '#555', fontWeight: '600', marginBottom: 12, lineHeight: 17 }}>
                    Files stay local by default. Pull from Cloudflare R2 only when moving to another device.
                  </Text>
                  <Pressable
                    disabled={isPullingCloud}
                    style={({ pressed }) => [
                      styles.secondaryBtn,
                      pressed && styles.pressedEffect,
                      { backgroundColor: '#4ECDC4', borderColor: currentTheme.border, paddingVertical: 11, borderRadius: 10, opacity: isPullingCloud ? 0.65 : 1 },
                    ]}
                    onPress={onPullCloudFiles}
                  >
                    <Text style={[styles.secondaryBtnText, { color: '#000', fontSize: 14 }]}>
                      {isPullingCloud ? 'Pulling Cloud Files...' : 'Pull Files from Cloud'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}
          </ScrollView>
        )}
        {pane === 'about' && renderAboutPane()}
      </View>
    </View>
  );
};

const getStyles = (theme: ThemePalette) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.primary,
    flexDirection: 'column',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'web' ? 20 : 0,
    paddingBottom: 20,
    borderBottomWidth: 4,
    borderColor: theme.border,
    backgroundColor: theme.primary,
  },
  title: {
    fontSize: 32,
    fontWeight: '900',
    color: theme.text,
    letterSpacing: -1,
  },
  backBtn: {
    marginRight: 15,
  },
  content: {
    flex: 1,
    padding: 20,
    backgroundColor: theme.primary,
  },
  menuItemWrapper: {
    position: 'relative',
    marginBottom: 25,
  },
  cardShadow: {
    position: 'absolute',
    top: 5, left: 5, right: -5, bottom: -5,
    backgroundColor: theme.border,
    borderRadius: 12,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.primary,
    borderWidth: 4,
    borderColor: theme.border,
    borderRadius: 12,
    padding: 20,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 3,
    borderColor: theme.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pressedEffect: {
    transform: [{ translateX: 3 }, { translateY: 3 }],
  },
  sectionTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: theme.text,
    marginBottom: 20,
    marginTop: 10,
  },
  inputWrapper: {
    position: 'relative',
    marginBottom: 20,
  },
  inputShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: theme.border,
    borderRadius: 8,
  },
  input: {
    backgroundColor: theme.primary,
    borderWidth: 3,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 15,
    fontSize: 16,
    fontWeight: '700',
    color: theme.text,
  },
  primaryBtn: {
    backgroundColor: '#B19BFF',
    borderWidth: 4,
    borderColor: theme.border,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
  },
  primaryBtnText: {
    fontSize: 20,
    fontWeight: '900',
    color: theme.text,
  },
  secondaryBtn: {
    backgroundColor: '#4ECDC4',
    borderWidth: 4,
    borderColor: theme.border,
    borderRadius: 12,
    padding: 15,
    alignItems: 'center',
  },
  secondaryBtnText: {
    fontSize: 18,
    fontWeight: '900',
    color: theme.text,
  },
  menuItemText: {
    fontSize: 20,
    fontWeight: '900',
    color: theme.text,
    marginLeft: 15,
  },
  themeShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    borderRadius: 12,
  },
  themeCard: {
    borderWidth: 4,
    borderRadius: 12,
    padding: 15,
  },
  themeColorBlock: {
    height: 60,
    borderWidth: 3,
    borderRadius: 8,
    marginBottom: 10,
  },
  themeName: {
    fontSize: 18,
    fontWeight: '900',
  },
  themeActiveBadge: {
    position: 'absolute',
    top: -10,
    right: -10,
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: theme.border, 
  },
  toggleRowWrapper: {
    position: 'relative',
    marginBottom: 20,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.primary,
    borderWidth: 4,
    borderColor: theme.border,
    borderRadius: 12,
    padding: 20,
  },
  toggleTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: theme.text,
    marginBottom: 5,
  },
  toggleDesc: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.textSecondary,
  },
  byokHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  slotCounterBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 3,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  slotDotsRow: {
    flexDirection: 'row',
    gap: 4,
  },
  slotDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
  slotCounterText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#000',
  },
  byokBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 3.5,
    borderRadius: 14,
    padding: 14,
  },
  keyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 3.5,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  providerTag: {
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  providerTagText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#000',
  },
  keyMaskText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: '#000',
  },
  keyActionBtn: {
    padding: 6,
  },
  addKeyCard: {
    borderWidth: 3.5,
    borderRadius: 14,
    padding: 16,
  },
  addKeyLabel: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000',
    marginBottom: 8,
  },
  providerChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  providerChip: {
    borderWidth: 2.5,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  providerChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#000',
  },
  keyInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderWidth: 3,
    borderRadius: 10,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 4,
  },
  keyInputField: {
    flex: 1,
    height: 44,
    fontSize: 14,
    fontWeight: '700',
    color: '#000',
    paddingVertical: 10,
  },
  inputIconBtn: {
    padding: 8,
  },
  pasteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFE9A6',
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  pasteBtnText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#000',
  },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 3.5,
    borderRadius: 14,
    padding: 14,
  },
  avatarWrap: {
    position: 'relative',
  },
  accountAvatar: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  accountAvatarText: {
    fontSize: 18,
    fontWeight: '900',
  },
  activeOnlineDot: {
    position: 'absolute',
    bottom: -3,
    right: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#2EC4B6',
    borderWidth: 2.5,
  },
  accountName: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000',
  },
  accountEmail: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  activeAccountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#4ECDC4',
    borderWidth: 2.5,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  activeAccountPillText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#FFF',
  },
  accountActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  switchAccountBtn: {
    backgroundColor: '#FFD166',
    borderWidth: 2.5,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  switchAccountBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000',
  },
  removeAccountBtn: {
    backgroundColor: '#FFF',
    borderWidth: 2.5,
    borderRadius: 10,
    padding: 6,
  },
  addAccountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F4F0FF',
    borderWidth: 3.5,
    borderStyle: 'dashed',
    borderRadius: 14,
    padding: 14,
  },
  addAccountIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 2.5,
    backgroundColor: '#B19BFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  addAccountTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#000',
  },
  addAccountSub: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  addAccountPlusPill: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2.5,
    backgroundColor: '#FFE9A6',
    justifyContent: 'center',
    alignItems: 'center',
  },
});

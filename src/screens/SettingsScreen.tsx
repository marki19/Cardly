import React from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Platform, TextInput, Switch, Image, Alert } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSettings, THEMES, ThemePalette } from '../context/SettingsContext';
import { getCacheStats, clearCache, setCacheLimit, CURRENT_CACHE_LIMIT, CacheStats } from '../utils/aiCache';

export type SettingsPane = 'account' | 'appearance' | 'notifications' | 'sync' | 'about' | 'admin';

interface SettingsScreenProps {
  pane: SettingsPane;
  onBack: () => void;
  folders?: { id: string; title: string; color: string }[];
  onOpenTokens?: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({ pane, onBack, folders = [], onOpenTokens }) => {
  const { 
    currentTheme, activePaletteId, setActivePaletteId, 
    apiKeys, setApiKeys, 
    notificationPrefs, setNotificationPrefs, 
    accounts, addAccount, activeAccountId, setActiveAccountId,
    alerts, addAlert,
    syncEnabledFolders, toggleFolderSync
  } = useSettings();
  const [newApiKey, setNewApiKey] = React.useState('');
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

  const renderAccountPane = () => (
    <ScrollView style={styles.content}>
      <Text style={styles.sectionTitle}>Google Accounts</Text>
      {accounts.map(acc => {
        const isActive = acc.id === activeAccountId;
        return (
          <View key={acc.id} style={styles.menuItemWrapper}>
            <View style={styles.cardShadow} />
            <View style={[styles.menuItem, isActive && { borderColor: '#4ECDC4', backgroundColor: '#E8F8F5' }]}>
              <View style={[styles.iconBox, { backgroundColor: isActive ? '#4ECDC4' : '#FFF' }]}>
                <Feather name="user" size={24} color={isActive ? '#FFF' : '#000'} />
              </View>
              <View style={{ flex: 1, marginLeft: 15 }}>
                <Text style={{ fontSize: 18, fontWeight: '900', color: '#000' }}>{acc.name}</Text>
                <Text style={{ fontSize: 14, fontWeight: '600', color: '#666' }}>{acc.email}</Text>
              </View>
              {isActive ? (
                <View style={{ backgroundColor: '#4ECDC4', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, borderWidth: 2 }}>
                  <Text style={{ fontWeight: '900', color: '#FFF' }}>Current</Text>
                </View>
              ) : (
                <Pressable 
                  style={{ backgroundColor: '#FFD166', paddingHorizontal: 15, paddingVertical: 8, borderRadius: 8, borderWidth: 3 }}
                  onPress={() => setActiveAccountId(acc.id)}
                >
                  <Text style={{ fontWeight: '900', color: '#000' }}>Switch</Text>
                </Pressable>
              )}
            </View>
          </View>
        );
      })}
      
      {accounts.length < 2 && (
        <Pressable 
          style={({pressed}) => [styles.primaryBtn, pressed && styles.pressedEffect, { marginTop: 10, marginBottom: 40 }]}
          onPress={() => addAccount({ id: '2', name: 'Work Account', email: 'work@example.com' })}
        >
          <Text style={styles.primaryBtnText}>+ Add Secondary Account</Text>
        </Pressable>
      )}
      {accounts.length === 2 && <View style={{ marginBottom: 20 }} />}



      <Text style={styles.sectionTitle}>Bring Your Own Key (BYOK)</Text>
      <Text style={{ fontSize: 14, color: '#666', marginBottom: 20, fontWeight: '600' }}>
        Add your own AI API keys to generate flashcards locally (Max 3). Keys are stored securely on your device.
      </Text>
      
      {/* Active Keys List */}
      <View style={{ marginBottom: 20 }}>
        {apiKeys.length === 0 ? (
          <View style={[styles.menuItem, { backgroundColor: '#E8F8F5', borderColor: '#4ECDC4' }]}>
            <Feather name="cpu" size={24} color="#4ECDC4" />
            <Text style={[styles.menuItemText, { color: '#4ECDC4' }]}>Using Standard Cardly AI</Text>
          </View>
        ) : (
          apiKeys.map((k, idx) => (
            <View key={idx} style={[styles.menuItem, { marginBottom: 10, padding: 15 }]}>
              <Feather name="key" size={20} color={currentTheme.text} />
              <Text style={{ flex: 1, marginLeft: 15, fontSize: 16, fontWeight: '700', color: '#000' }}>
                API Key {idx + 1}
              </Text>
              <Text style={{ color: '#666', fontWeight: '900' }}>••••{k.key.slice(-4)}</Text>
              <Pressable 
                onPress={() => setApiKeys(apiKeys.filter((_, i) => i !== idx))}
                style={{ padding: 10, marginLeft: 10 }}
              >
                <Feather name="trash-2" size={20} color="#FF6B8B" />
              </Pressable>
            </View>
          ))
        )}
      </View>

      {/* Add New Key */}
      {apiKeys.length < 3 && (
        <>
          <View style={styles.inputWrapper}>
            <View style={styles.inputShadow} />
            <TextInput 
              style={styles.input} 
              placeholder="Enter API Key (sk-...)" 
              placeholderTextColor="#999" 
              secureTextEntry
              value={newApiKey}
              onChangeText={setNewApiKey}
            />
          </View>
          <Pressable 
            style={({pressed}) => [styles.secondaryBtn, pressed && styles.pressedEffect, { marginBottom: 40 }]}
            onPress={() => {
              if (newApiKey.trim().length > 4) {
                setApiKeys([...apiKeys, { provider: 'Other', key: newApiKey.trim() }]);
                setNewApiKey('');
              }
            }}
          >
            <Text style={styles.secondaryBtnText}>Save API Key</Text>
          </Pressable>
        </>
      )}
    </ScrollView>
  );

  const renderAppearancePane = () => (
    <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 100 }}>
      <Text style={styles.sectionTitle}>Neo-Brutalist Themes</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {THEMES.map(theme => {
          const isActive = activePaletteId === theme.id;
          return (
            <View key={theme.id} style={{ width: '47%', marginBottom: 20, position: 'relative' }}>
              <View style={[styles.themeShadow, { backgroundColor: theme.border }]} />
              <Pressable 
                style={({pressed}) => [
                  styles.themeCard, 
                  { backgroundColor: theme.primary, borderColor: theme.border },
                  pressed && styles.pressedEffect
                ]}
                onPress={() => setActivePaletteId(theme.id)}
              >
                <View style={[styles.themeColorBlock, { backgroundColor: theme.accent, borderColor: theme.border }]} />
                <Text style={[styles.themeName, { color: theme.text }]}>{theme.name}</Text>
                {isActive && (
                  <View style={[styles.themeActiveBadge, { backgroundColor: theme.border }]}>
                    <Feather name="check" size={16} color={theme.primary} />
                  </View>
                )}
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
    </ScrollView>
  );

  const renderAboutPane = () => (
    <View style={[styles.content, { alignItems: 'center', paddingTop: 60, backgroundColor: currentTheme.primary }]}>
      <Image source={require('../../assets/splash.jpg')} style={{ width: 120, height: 120, borderRadius: 20, marginBottom: 30, borderWidth: 5, borderColor: currentTheme.border, transform: [{ rotate: '-5deg' }] }} />
      <Text style={{ fontSize: 20, fontWeight: '700', color: currentTheme.textSecondary, marginBottom: 40 }}>Version 1.0.0</Text>
      
      <View style={{ width: '100%', padding: 20, backgroundColor: currentTheme.primary, borderWidth: 4, borderColor: currentTheme.border, borderRadius: 12 }}>
        <Text style={{ fontSize: 18, fontWeight: '900', color: currentTheme.text, marginBottom: 10 }}>Developed by Mark</Text>
        <Text style={{ fontSize: 16, fontWeight: '600', color: currentTheme.textSecondary, lineHeight: 24 }}>
          A Neo-Brutalist flashcard reviewer. Built with React Native, Expo, and a lot of caffeine.
        </Text>
      </View>
    </View>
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
          <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 100 }}>
            <Text style={styles.sectionTitle}>Data & AI Cache</Text>
            <Text style={{ fontSize: 14, color: currentTheme.textSecondary, marginBottom: 20, fontWeight: '600' }}>
              Cardly automatically saves AI-generated flashcards on your device. This avoids re-generating the same flashcards, significantly reducing AI credit usage across the board.
            </Text>
            
            <View style={{ backgroundColor: currentTheme.primary, borderWidth: 4, borderColor: currentTheme.border, borderRadius: 12, padding: 20, marginBottom: 30 }}>
              <Text style={{ fontSize: 18, fontWeight: '900', color: currentTheme.text, marginBottom: 15 }}>Storage Usage</Text>
              
              <View style={{ height: 24, backgroundColor: '#E0E0E0', borderRadius: 12, borderWidth: 2, borderColor: currentTheme.border, overflow: 'hidden', marginBottom: 10 }}>
                <View style={{ height: '100%', width: `${cacheStats?.percentUsed || 0}%`, backgroundColor: (cacheStats?.percentUsed || 0) > 85 ? '#FF6B8B' : '#4ECDC4', borderRightWidth: 2, borderColor: currentTheme.border }} />
              </View>
              
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 }}>
                <Text style={{ fontWeight: '700', color: currentTheme.textSecondary }}>{((cacheStats?.sizeBytes || 0) / (1024 * 1024)).toFixed(2)} MB used</Text>
                <Text style={{ fontWeight: '700', color: currentTheme.textSecondary }}>{cacheStats?.itemCount || 0} items</Text>
              </View>
              
              <Text style={{ fontWeight: '800', color: currentTheme.text, marginBottom: 8 }}>Cache Limit (MB)</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <TextInput 
                  style={[styles.input, { flex: 1, borderWidth: 3, borderColor: currentTheme.border, backgroundColor: currentTheme.primary, color: currentTheme.text, padding: 10, borderRadius: 8 }]} 
                  keyboardType="numeric"
                  value={limitInput}
                  onChangeText={setLimitInput}
                />
                <Pressable 
                  style={{ marginLeft: 10, backgroundColor: '#FFD166', padding: 12, borderRadius: 8, borderWidth: 3, borderColor: currentTheme.border }}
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
            </View>

            <Pressable 
              style={({pressed}) => [styles.secondaryBtn, pressed && styles.pressedEffect, { backgroundColor: '#FF6B8B', borderColor: currentTheme.border }]}
              onPress={() => {
                Alert.alert(
                  'Clear Cache?',
                  'This will delete all locally cached AI flashcards. You will need to use AI credits to re-generate them if viewed offline.',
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
              <Text style={[styles.secondaryBtnText, { color: '#FFF' }]}>Clear Cache</Text>
            </Pressable>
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
  }
});

import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSettings } from '../context/SettingsContext';
import { Feather } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { makeRedirectUri } from 'expo-auth-session';
import { supabase } from '../lib/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import Svg, { Path } from 'react-native-svg';
import { CardlySplash } from '../components/CardlySplash';
import { FlipStudyCard } from '../components/FlipStudyCard';

WebBrowser.maybeCompleteAuthSession();

function GoogleIcon({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={styles.btnIcon}>
      <Path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.66v3.02h3.87c2.26-2.09 3.67-5.17 3.67-9.12z"
      />
      <Path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.87-3.02c-1.08.72-2.45 1.16-4.06 1.16-3.13 0-5.78-2.11-6.73-4.96H1.26v3.12C3.25 21.36 7.33 24 12 24z"
      />
      <Path
        fill="#FBBC05"
        d="M5.27 14.27c-.25-.72-.38-1.49-.38-2.27s.14-1.55.38-2.27V6.61H1.26C.46 8.23 0 10.06 0 12s.46 3.77 1.26 5.39l4.01-3.12z"
      />
      <Path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.25 2.64 1.26 6.61l4.01 3.12c.95-2.85 3.6-4.98 6.73-4.98z"
      />
    </Svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Guest session storage
//
// The guest user id and its refresh token are long-lived credentials, so they
// live in the OS-encrypted store (Android Keystore / iOS Keychain) on native.
// SecureStore does not exist on web, where the web build falls back to
// AsyncStorage. Values written by older versions in plaintext AsyncStorage are
// migrated on first read and then removed.
// ─────────────────────────────────────────────────────────────────────────────

const GUEST_USER_ID_KEY = 'cardly_guest_user_id';
const GUEST_REFRESH_TOKEN_KEY = 'cardly_guest_refresh_token';

async function secureGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return AsyncStorage.getItem(key);
  try {
    return await SecureStore.getItemAsync(key);
  } catch (error) {
    console.warn('SecureStore read failed:', key, error);
    return null;
  }
}

async function secureSet(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function secureRemove(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(key);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Nothing stored under this key — nothing to remove.
  }
}

async function readGuestValue(key: string): Promise<string | null> {
  const current = await secureGet(key);
  if (current) return current;

  // One-time migration from the old plaintext AsyncStorage storage.
  const legacy = await AsyncStorage.getItem(key);
  if (!legacy) return null;

  try {
    await secureSet(key, legacy);
    await AsyncStorage.removeItem(key);
  } catch (error) {
    console.warn('Guest storage migration failed:', key, error);
  }
  return legacy;
}

interface LoginScreenProps {
  onLogin: () => void;
}

type AuthLoading = 'google' | 'guest' | null;

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const { currentTheme: theme } = useSettings();
  const { width, height } = useWindowDimensions();
  const [authLoading, setAuthLoading] = React.useState<AuthLoading>(null);
  const [showSplash, setShowSplash] = React.useState(true);

  // Two columns only when the left column can hold the flip card without
  // squeezing it. Smaller tablets and landscape phones get the stacked layout.
  const isWide = width >= 900;
  const isShort = height < 720;
  const showFlipCard = isWide || !isShort;
  // Loaded once at the app root (App.tsx) so the splash and login share it.
  const displayFont = 'ArchivoBlack_400Regular';

  const handleSplashDone = React.useCallback(() => setShowSplash(false), []);

  const handleGoogleLogin = async () => {
    if (authLoading) return;
    setAuthLoading('google');
    try {
      const redirectUrl = makeRedirectUri({
        scheme: 'cardly',
        path: '/auth/callback',
      });
      
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          skipBrowserRedirect: true,
        },
      });
      
      if (error) throw error;
      
      if (data?.url) {
        const result = await WebBrowser.openAuthSessionAsync(data.url, redirectUrl);

        if (result.type !== 'success' || !result.url) {
          // 'cancel' and 'dismiss' are normal user actions; anything else is a failure.
          if (result.type !== 'cancel' && result.type !== 'dismiss') {
            console.warn('Google login browser result:', result.type);
            Alert.alert('Google Login Error', `Sign-in was not completed (${result.type}).`);
          }
          return;
        }

        const urlObj = new URL(result.url);
        const rawHash = urlObj.hash ? urlObj.hash.substring(1) : '';
        const params = new URLSearchParams(rawHash || urlObj.search);
        // Supabase redirects here with error/error_description when account creation
        // fails (for example, a broken trigger on auth.users). Surface it instead of
        // pretending the login succeeded.
        const oauthError = params.get('error_description') || params.get('error');

        if (oauthError) {
          console.error('Google OAuth callback error:', oauthError, params.get('error_code'));
          Alert.alert('Google Login Error', oauthError);
          return;
        }

        const access_token = params.get('access_token');
        const refresh_token = params.get('refresh_token');
        const code = params.get('code');

        let sessionError: Error | null = null;
        if (access_token && refresh_token) {
          const { error: setSessionError } = await supabase.auth.setSession({ access_token, refresh_token });
          sessionError = setSessionError;
        } else if (code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          sessionError = exchangeError;
        } else {
          sessionError = new Error('Google sign-in returned no session. Check the Supabase redirect URL allowlist.');
        }

        if (sessionError) {
          console.error('Google session exchange failed:', sessionError.message);
          Alert.alert('Google Login Error', sessionError.message);
          return;
        }

        onLogin();
      }
    } catch (error: any) {
      console.error('Google login error:', error);
      Alert.alert('Google Login Error', error?.message || 'Google login failed.');
    } finally {
      setAuthLoading(null);
    }
  };

  const handleGuestLogin = async () => {
    if (authLoading) return;
    setAuthLoading('guest');
    try {
      // Check if there's already an active session
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        onLogin();
        return;
      }

      // Check if we previously had a guest session on this device
      const savedGuestId = await readGuestValue(GUEST_USER_ID_KEY);

      if (savedGuestId) {
        // Try to recover the previous anonymous session via the stored refresh token
        const savedRefreshToken = await readGuestValue(GUEST_REFRESH_TOKEN_KEY);
        if (savedRefreshToken) {
          const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession({ refresh_token: savedRefreshToken });
          if (!refreshError && refreshData.session) {
            onLogin();
            return;
          }
          // Token is dead — drop it so the next attempt starts clean.
          await secureRemove(GUEST_REFRESH_TOKEN_KEY);
        }
      }

      // No recoverable session — create a new anonymous user
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
      if (data.user && data.session) {
        // Create profile if it doesn't exist
        const { error: profileError } = await supabase
          .from('profiles')
          .upsert({ id: data.user.id }, { onConflict: 'id', ignoreDuplicates: true });
        if (profileError) {
          // Non-fatal: log but don't block login. Profile may already exist.
          console.warn('Profile upsert warning:', profileError.message);
        }

        // Save the guest identity to encrypted device storage for future recovery
        await secureSet(GUEST_USER_ID_KEY, data.user.id);
        if (data.session.refresh_token) {
          await secureSet(GUEST_REFRESH_TOKEN_KEY, data.session.refresh_token);
        }
      }
      onLogin();
    } catch (error: any) {
      console.error('Guest login error:', error);
      Alert.alert('Guest Login Error', error?.message || 'Failed to start guest session.');
    } finally {
      setAuthLoading(null);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.primary }]}>
      <View style={styles.decorLayer} pointerEvents="none">
        <View
          style={[
            styles.decorSquare,
            { backgroundColor: theme.accent, borderColor: theme.border },
          ]}
        />
        <View
          style={[
            styles.decorCircle,
            { backgroundColor: '#C1FF9B', borderColor: theme.border },
          ]}
        />
      </View>

      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.page,
            isWide && styles.pageWide,
            isShort && styles.pageShort,
          ]}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View
            style={[
              styles.brandColumn,
              isWide && styles.brandColumnWide,
              isShort && styles.brandColumnShort,
            ]}
          >
            <View style={[styles.brandHeader, isWide && styles.brandHeaderWide]}>
              <View style={styles.markWrap}>
                <View style={[styles.markShadow, { backgroundColor: theme.border }]} />
                <View
                  style={[
                    styles.markCard,
                    { backgroundColor: theme.primary, borderColor: theme.border },
                  ]}
                >
                  <Image
                    source={require('../../assets/adaptive-icon.png')}
                    style={styles.markImage}
                    resizeMode="contain"
                  />
                </View>
              </View>

              <View style={[styles.brandText, isWide && styles.brandTextWide]}>
                <View style={styles.wordmarkWrap}>
                  <Text
                    style={[
                      styles.wordmark,
                      styles.wordmarkShadow,
                      { color: theme.border, fontFamily: displayFont },
                    ]}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  >
                    CARDLY
                  </Text>
                  <Text
                    style={[
                      styles.wordmark,
                      { color: theme.text, fontFamily: displayFont },
                    ]}
                  >
                    CARDLY
                  </Text>
                </View>
                <Text style={[styles.tagline, { color: theme.textSecondary }]}>
                  Flip it with CARDLY
                </Text>
              </View>
            </View>

            {showFlipCard && (
              <View style={styles.flipCardWrap}>
                <FlipStudyCard theme={theme} />
              </View>
            )}

            {isWide && (
              <Text style={[styles.brandBlurb, { color: theme.textSecondary }]}>
                Turn your notes into flashcards, then review them anywhere.
              </Text>
            )}
          </View>

          <View style={[styles.authColumn, isWide && styles.authColumnWide]}>
            <View style={styles.authCardWrap}>
              <View style={[styles.authCardShadow, { backgroundColor: theme.border }]} />
              <View
                style={[
                  styles.authCard,
                  { backgroundColor: theme.primary, borderColor: theme.border },
                  isShort && styles.authCardShort,
                ]}
              >
                <View
                  style={[
                    styles.kicker,
                    { backgroundColor: theme.accent, borderColor: theme.border },
                  ]}
                >
                  <Text style={[styles.kickerText, { color: theme.text }]}>WELCOME</Text>
                </View>

                <Text
                  style={[
                    styles.authTitle,
                    { color: theme.text, fontFamily: displayFont },
                    isShort && styles.authTitleShort,
                  ]}
                >
                  {isWide ? 'Pick up where you left off.' : 'Start your next deck.'}
                </Text>

                <Text style={[styles.authBody, { color: theme.textSecondary }]}>
                  Sign in to sync your collections, or jump straight in as a guest.
                </Text>

                <View style={styles.buttons}>
                  <View style={styles.btnWrap}>
                    <View style={[styles.btnShadow, { backgroundColor: theme.border }]} />
                    <Pressable
                      accessibilityRole="button"
                      disabled={authLoading !== null}
                      onPress={handleGoogleLogin}
                      style={({ pressed }) => [
                        styles.btn,
                        { backgroundColor: theme.accent, borderColor: theme.border },
                        pressed && !authLoading && styles.pressedEffect,
                        authLoading !== null &&
                          authLoading !== 'google' && {
                            backgroundColor: theme.primary,
                            borderColor: `${theme.border}66`,
                          },
                      ]}
                    >
                      {authLoading === 'google' ? (
                        <>
                          <ActivityIndicator size="small" color={theme.text} style={styles.btnIcon} />
                          <Text style={[styles.btnText, { color: theme.text }]}>Opening Google…</Text>
                        </>
                      ) : (
                        <>
                          <GoogleIcon size={22} />
                          <Text style={[styles.btnText, { color: theme.text }]}>Continue with Google</Text>
                        </>
                      )}
                    </Pressable>
                  </View>

                  <View style={styles.btnWrap}>
                    <View style={[styles.btnShadow, { backgroundColor: theme.border }]} />
                    <Pressable
                      accessibilityRole="button"
                      disabled={authLoading !== null}
                      onPress={handleGuestLogin}
                      style={({ pressed }) => [
                        styles.btn,
                        { backgroundColor: theme.primary, borderColor: theme.border },
                        pressed && !authLoading && styles.pressedEffect,
                        authLoading !== null &&
                          authLoading !== 'guest' && {
                            borderColor: `${theme.border}66`,
                          },
                      ]}
                    >
                      {authLoading === 'guest' ? (
                        <>
                          <ActivityIndicator size="small" color={theme.text} style={styles.btnIcon} />
                          <Text style={[styles.btnText, { color: theme.text }]}>Starting guest…</Text>
                        </>
                      ) : (
                        <>
                          <Feather name="user" size={22} color={theme.text} style={styles.btnIcon} />
                          <Text style={[styles.btnText, { color: theme.text }]}>Continue as Guest</Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                </View>

                <Text style={[styles.legal, { color: theme.textSecondary }]}>
                  Guest progress stays on this device.
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>

      {showSplash && <CardlySplash theme={theme} onDone={handleSplashDone} />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  decorLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  decorSquare: {
    position: 'absolute',
    top: -76,
    right: -58,
    width: 220,
    height: 220,
    borderWidth: 4,
    borderRadius: 42,
    transform: [{ rotate: '18deg' }],
  },
  decorCircle: {
    position: 'absolute',
    bottom: -116,
    left: -86,
    width: 270,
    height: 270,
    borderWidth: 4,
    borderRadius: 135,
  },
  page: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 34,
    paddingBottom: 36,
    gap: 30,
    justifyContent: 'center',
  },
  pageWide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 48,
    paddingHorizontal: 44,
    paddingVertical: 44,
  },
  pageShort: {
    paddingTop: 18,
    paddingBottom: 20,
    gap: 18,
  },
  brandColumn: {
    width: '100%',
    maxWidth: 430,
    alignSelf: 'center',
    alignItems: 'center',
    gap: 26,
  },
  brandColumnWide: {
    flex: 1,
    maxWidth: 520,
    alignItems: 'flex-start',
    gap: 28,
  },
  brandColumnShort: {
    gap: 14,
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  brandHeaderWide: {
    alignItems: 'flex-start',
  },
  markWrap: {
    width: 84,
    height: 84,
    position: 'relative',
  },
  markShadow: {
    position: 'absolute',
    top: 5,
    left: 5,
    right: -5,
    bottom: -5,
    borderRadius: 18,
  },
  markCard: {
    width: 84,
    height: 84,
    borderWidth: 4,
    borderRadius: 18,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  markImage: {
    width: 160,
    height: 160,
  },
  brandText: {
    flexShrink: 1,
    alignItems: 'center',
  },
  brandTextWide: {
    alignItems: 'flex-start',
    paddingTop: 4,
  },
  wordmarkWrap: {
    position: 'relative',
  },
  wordmark: {
    fontSize: 44,
    fontWeight: '900',
    letterSpacing: -2,
    lineHeight: 48,
  },
  wordmarkShadow: {
    position: 'absolute',
    top: 3,
    left: 3,
  },
  tagline: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 6,
  },
  flipCardWrap: {
    transform: [{ rotate: '-1.5deg' }],
    marginTop: 2,
  },
  brandBlurb: {
    fontSize: 17,
    fontWeight: '600',
    lineHeight: 24,
    maxWidth: 360,
  },
  authColumn: {
    width: '100%',
    maxWidth: 430,
    alignSelf: 'center',
  },
  authColumnWide: {
    width: 400,
    flexShrink: 0,
  },
  authCardWrap: {
    position: 'relative',
  },
  authCardShadow: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: -6,
    bottom: -6,
    borderRadius: 20,
  },
  authCard: {
    borderWidth: 4,
    borderRadius: 20,
    padding: 22,
  },
  authCardShort: {
    padding: 18,
  },
  kicker: {
    alignSelf: 'flex-start',
    borderWidth: 2.5,
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  kickerText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.1,
  },
  authTitle: {
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: -1.2,
    lineHeight: 34,
    marginTop: 14,
  },
  authTitleShort: {
    fontSize: 26,
    lineHeight: 30,
    marginTop: 10,
  },
  authBody: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
    marginTop: 8,
    marginBottom: 20,
  },
  buttons: {
    gap: 14,
  },
  btnWrap: {
    position: 'relative',
    height: 62,
  },
  btnShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: -4,
    bottom: -4,
    borderRadius: 12,
  },
  btn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderRadius: 12,
    paddingHorizontal: 18,
  },
  btnIcon: {
    marginRight: 12,
  },
  btnText: {
    fontSize: 17,
    fontWeight: '800',
  },
  pressedEffect: {
    transform: [{ translateX: 4 }, { translateY: 4 }],
  },
  legal: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 16,
    lineHeight: 16,
  },
});

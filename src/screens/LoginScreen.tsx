import React from 'react';
import { View, Text, StyleSheet, Pressable, Platform, Image, Dimensions, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSettings } from '../context/SettingsContext';
import { Feather } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { makeRedirectUri } from 'expo-auth-session';
import { supabase } from '../lib/supabase';
import Animated, { useAnimatedStyle, withTiming, withDelay, withRepeat, Easing, useSharedValue } from 'react-native-reanimated';
import { useFonts, ArchivoBlack_400Regular } from '@expo-google-fonts/archivo-black';

WebBrowser.maybeCompleteAuthSession();

interface LoginScreenProps {
  onLogin: () => void;
}

const animConfig = {
  duration: 150,
  easing: Easing.out(Easing.cubic),
};

const { width, height } = Dimensions.get('window');

const FLOATING_CARDS = [
  { term: 'Mitochondria', color: '#FFD166', top: height * 0.1, delay: 0 },
  { term: 'Photosynthesis', color: '#4ECDC4', top: height * 0.35, delay: 3000 },
  { term: 'Q: What is React?', color: '#FF9EBB', top: height * 0.6, delay: 1500 },
  { term: 'O(n log n)', color: '#B19BFF', top: height * 0.85, delay: 4500 },
];

const FloatingCard = ({ term, color, top, delay }: { term: string, color: string, top: number, delay: number }) => {
  const translateX = useSharedValue(width + 50);
  
  React.useEffect(() => {
    translateX.value = withDelay(
      delay, 
      withRepeat(
        withTiming(-width - 300, { duration: 12000, easing: Easing.linear }),
        -1,
        false
      )
    );
  }, []);
  
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }]
  }));
  
  return (
    <Animated.View style={[
      styles.floatingCard, 
      animatedStyle, 
      { backgroundColor: color, top }
    ]}>
      <Text style={styles.floatingCardText}>{term}</Text>
    </Animated.View>
  );
};

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const { currentTheme: theme } = useSettings();
  let [fontsLoaded] = useFonts({
    ArchivoBlack_400Regular,
  });

  const handleGoogleLogin = async () => {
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
        if (result.type === 'success' && result.url) {
          const urlObj = new URL(result.url);
          const rawHash = urlObj.hash ? urlObj.hash.substring(1) : '';
          const params = new URLSearchParams(rawHash || urlObj.search);
          const access_token = params.get('access_token');
          const refresh_token = params.get('refresh_token');
          const code = params.get('code');

          if (access_token && refresh_token) {
            await supabase.auth.setSession({ access_token, refresh_token });
          } else if (code) {
            await supabase.auth.exchangeCodeForSession(code);
          }
          onLogin();
        }
      }
    } catch (error: any) {
      console.error('Google login error:', error);
      Alert.alert('Google Login Error', error?.message || 'Google login failed.');
    }
  };

  const handleGuestLogin = async () => {
    try {
      // Check if there's already an active session
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        onLogin();
        return;
      }

      // Check if we previously had a guest session on this device
      const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
      const savedGuestId = await AsyncStorage.getItem('cardly_guest_user_id');

      if (savedGuestId) {
        // Try to recover the previous anonymous session via a stored refresh token
        const savedRefreshToken = await AsyncStorage.getItem('cardly_guest_refresh_token');
        if (savedRefreshToken) {
          const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession({ refresh_token: savedRefreshToken });
          if (!refreshError && refreshData.session) {
            onLogin();
            return;
          }
        }
      }

      // No recoverable session — create a new anonymous user
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
      if (data.user && data.session) {
        // Create profile if it doesn't exist
        const { error: profileError } = await supabase.from('profiles').upsert({ id: data.user.id });
        if (profileError) {
          console.error('Failed to create guest profile:', profileError);
        }

        // Save the guest identity to device storage for future recovery
        await AsyncStorage.setItem('cardly_guest_user_id', data.user.id);
        if (data.session.refresh_token) {
          await AsyncStorage.setItem('cardly_guest_refresh_token', data.session.refresh_token);
        }
      }
      onLogin();
    } catch (error: any) {
      console.error('Guest login error:', error);
      Alert.alert('Guest Login Error', error?.message || 'Failed to start guest session.');
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.primary }]}>
      {/* Interactive Background Marquee */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {FLOATING_CARDS.map((card, idx) => (
          <FloatingCard key={idx} {...card} />
        ))}
      </View>

      <View style={styles.container}>
        
        {/* Header Section */}
        <View style={styles.headerSection}>
          <View style={[styles.logoIconBox, { backgroundColor: '#FFE9A6', borderColor: theme.border }]}>
            <Image 
              source={require('../../assets/splash.jpg')} 
              style={{ width: 152, height: 152, borderRadius: 28, resizeMode: 'cover' }} 
            />
          </View>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Review now. Master anytime.
          </Text>
        </View>

        {/* Buttons Section */}
        <View style={styles.buttonsSection}>
          
          {/* Google Login Button */}
          <View style={styles.btnWrapper}>
            <View style={[styles.btnShadow, { backgroundColor: theme.border }]} />
            <Pressable 
              style={({pressed}) => [
                styles.btn, 
                { backgroundColor: theme.primary, borderColor: theme.border },
                pressed && styles.pressedEffect
              ]}
              onPress={handleGoogleLogin}
            >
              <Feather name="globe" size={24} color={theme.text} style={styles.btnIcon} />
              <Text style={[styles.btnText, { color: theme.text }]}>Continue with Google</Text>
            </Pressable>
          </View>

          {/* Guest Login Button */}
          <View style={styles.btnWrapper}>
            <View style={[styles.btnShadow, { backgroundColor: theme.border }]} />
            <Pressable 
              style={({pressed}) => [
                styles.btn, 
                { backgroundColor: '#C1FF9B', borderColor: theme.border },
                pressed && styles.pressedEffect
              ]}
              onPress={handleGuestLogin}
            >
              <Feather name="user" size={24} color={theme.text} style={styles.btnIcon} />
              <Text style={[styles.btnText, { color: theme.text }]}>Continue as Guest</Text>
            </Pressable>
          </View>

        </View>
        
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    padding: 20,
    justifyContent: 'space-between',
    paddingTop: 80,
    paddingBottom: 60,
  },
  headerSection: {
    alignItems: 'center',
    marginTop: 40,
  },
  floatingCard: {
    position: 'absolute',
    paddingHorizontal: 24,
    paddingVertical: 16,
    borderRadius: 16,
    borderWidth: 4,
    borderColor: '#000',
    opacity: 0.8,
  },
  floatingCardText: {
    fontSize: 20,
    fontWeight: '900',
    color: '#000',
  },
  logoIconBox: {
    width: 160,
    height: 160,
    borderWidth: 4,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
    shadowColor: '#000',
    shadowOffset: { width: 8, height: 8 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 8,
  },
  title: {
    fontSize: 56,
    fontWeight: '900',
    letterSpacing: -2,
    marginBottom: 10,
  },
  subtitle: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  buttonsSection: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    gap: 20,
  },
  btnWrapper: {
    position: 'relative',
    height: 64,
  },
  btnShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    borderRadius: 12,
  },
  btn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderRadius: 12,
    paddingHorizontal: 20,
  },
  btnIcon: {
    marginRight: 12,
  },
  btnText: {
    fontSize: 18,
    fontWeight: '800',
  },
  pressedEffect: {
    transform: [{ translateX: 4 }, { translateY: 4 }],
  },
});

import React, { useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, Platform, Image, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, withTiming, Easing, useSharedValue } from 'react-native-reanimated';

type TabId = 'home' | 'search' | 'tokens' | 'bell' | 'mail' | 'profile';

interface BottomNavProps {
  currentTab: TabId;
  setCurrentTab: (tab: TabId) => void;
  setScreen: (screen: 'HOME' | 'FOLDER' | 'REVIEWER' | 'PROFILE' | 'INBOX' | 'SETTINGS' | 'ALERTS' | 'TOKENS' | 'SEARCH' | 'USAGE_DETAIL' | 'STREAK_DETAIL' | 'ADMIN_DASHBOARD' | 'ADMIN_USERS' | 'ADMIN_NOTIFY' | 'ADMIN_AI_USAGE') => void;
  userProfilePic?: string | null;
  containerWidth?: number;
}

const YELLOW = '#FFE9A6'; 
const APP_BG = '#FFFDF9';
const INACTIVE_COLOR = '#888';

const animConfig = {
  duration: 150,
  easing: Easing.out(Easing.cubic),
};

const TABS: { id: TabId, icon: any, label: string }[] = [
  { id: 'search', icon: 'search', label: 'Search' },
  { id: 'tokens', icon: 'pie-chart', label: 'AI Usage' },
  { id: 'home', icon: 'home', label: 'Home' },
  { id: 'mail', icon: 'mail', label: 'Inbox' },
  { id: 'bell', icon: 'bell', label: 'Alerts' }
];

const AnimatedIcon = ({ isActive, iconName, isProfile, userProfilePic, isLandscape }: any) => {
  const translateY = useSharedValue(isActive && !isLandscape ? -38 : 0);
  
  useEffect(() => {
    translateY.value = withTiming(isActive && !isLandscape ? -38 : 0, animConfig);
  }, [isActive, isLandscape]);

  const iconStyle = useAnimatedStyle(() => {
    return {
      transform: [{ translateY: translateY.value }]
    };
  });

  return (
    <Animated.View style={[styles.iconContainer, iconStyle, isLandscape && { position: 'relative' }]}>
      {isLandscape && isActive && (
        <View style={{ position: 'absolute', width: 50, height: 50, borderRadius: 25, backgroundColor: YELLOW, borderWidth: 3, borderColor: '#000' }} />
      )}
      {isProfile && userProfilePic ? (
        <Image source={{ uri: userProfilePic }} style={styles.profilePic} />
      ) : (
        <Feather name={iconName} size={24} color={isActive ? '#000' : INACTIVE_COLOR} />
      )}
    </Animated.View>
  );
};

export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, setCurrentTab, setScreen, userProfilePic, containerWidth }) => {
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  
  const insets = useSafeAreaInsets();
  
  const paddingBottom = Math.max(insets.bottom, 0);
  const paddingLeft = Math.max(insets.left, 10);
  
  const actualWidth = isLandscape ? height : (containerWidth || width);
  const tabSize = actualWidth / TABS.length;
  const activeIndex = TABS.findIndex(t => t.id === currentTab);
  const safeIndex = activeIndex >= 0 ? activeIndex : 0;

  const translateSlider = useSharedValue(safeIndex * tabSize + (tabSize / 2) - 36);
  const opacity = useSharedValue(activeIndex >= 0 ? 1 : 0);

  useEffect(() => {
    translateSlider.value = withTiming(safeIndex * tabSize + (tabSize / 2) - 36, animConfig);
    opacity.value = withTiming(activeIndex >= 0 ? 1 : 0, animConfig);
  }, [safeIndex, tabSize, activeIndex, isLandscape]);

  const sliderStyle = useAnimatedStyle(() => {
    if (isLandscape) {
      return {
        transform: [{ translateY: translateSlider.value }, { translateX: 0 }],
        opacity: opacity.value
      };
    } else {
      return {
        transform: [{ translateX: translateSlider.value }, { translateY: 0 }],
        opacity: opacity.value
      };
    }
  });

  const handleTabPress = (tabId: TabId) => {
    setCurrentTab(tabId);
    if (tabId === 'tokens') setScreen('TOKENS');
    else if (tabId === 'home') setScreen('HOME');
    else if (tabId === 'mail') setScreen('INBOX');
    else if (tabId === 'bell') setScreen('ALERTS');
    else if (tabId === 'search') setScreen('SEARCH');
  };

  return (
    <View style={[
      styles.container, 
      isLandscape 
        ? { top: 0, left: 0, bottom: 0, width: 80 + Math.max(insets.left, 0), right: 'auto', borderTopWidth: 0, borderRightWidth: 4, flexDirection: 'column', paddingTop: 0, paddingLeft: Math.max(insets.left, 0) }
        : { bottom: 0, left: 0, right: 0, height: 80 + paddingBottom, top: 'auto', borderTopWidth: 4, borderRightWidth: 0, flexDirection: 'row', paddingBottom }
    ]}>
      
      {!isLandscape && (
        <Animated.View style={[
          styles.slider, 
          { left: 0, top: 0 },
          sliderStyle
        ]}>
          <View style={styles.notchContainer}>
            <View style={styles.notchCircle} />
          </View>
          <View style={styles.bubble} />
        </Animated.View>
      )}

      <View style={[styles.tabsWrapper, isLandscape ? { flexDirection: 'column', width: '100%', height: '100%' } : { flexDirection: 'row', width: '100%', height: 65 }]}>
        {TABS.map((tab, index) => {
          const isActive = activeIndex === index;
          return (
            <Pressable 
              key={tab.id} 
              style={({pressed}) => [
                styles.tabItem, 
                pressed && { opacity: 0.7 }
              ]} 
              onPress={() => handleTabPress(tab.id)}
            >
              <AnimatedIcon 
                isActive={isActive} 
                iconName={tab.icon} 
                isProfile={tab.id === 'profile'} 
                userProfilePic={userProfilePic} 
                isLandscape={isLandscape}
              />
              {!isLandscape && (
                <Text style={[styles.tabLabel, { 
                  color: isActive ? '#000' : INACTIVE_COLOR, 
                  fontWeight: isActive ? '900' : '600',
                  marginTop: 40
                }]}>
                  {tab.label}
                </Text>
              )}
              {isLandscape && (
                <Text style={[styles.tabLabel, {
                  color: isActive ? '#000' : INACTIVE_COLOR,
                  fontWeight: isActive ? '900' : '600',
                  marginTop: 18,
                  position: 'relative',
                  bottom: 0
                }]}>
                  {tab.label}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    backgroundColor: APP_BG,
    borderColor: '#000',
    zIndex: 9999,
  },
  tabsWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: '100%',
  },
  iconContainer: {
    position: 'absolute',
    justifyContent: 'center',
    alignItems: 'center',
    width: 32,
    height: 32,
    zIndex: 20,
  },
  profilePic: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#000',
  },
  tabLabel: {
    fontSize: 11,
  },
  slider: {
    position: 'absolute',
    width: 72,
    height: 72,
    zIndex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notchContainer: {
    position: 'absolute',
    top: -4, left: 0,
    width: 72, height: 36,
    backgroundColor: APP_BG,
    overflow: 'hidden',
  },
  notchCircle: {
    position: 'absolute',
    top: -36, left: 0,
    width: 72, height: 72,
    borderRadius: 36,
    borderWidth: 4,
    borderColor: '#000',
    backgroundColor: 'transparent',
  },
  bubble: {
    position: 'absolute',
    top: -32, left: 8,
    width: 56, height: 56,
    borderRadius: 28,
    backgroundColor: YELLOW,
    borderWidth: 4,
    borderColor: '#000',
  }
});

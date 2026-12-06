import React, { useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Animated, { useAnimatedStyle, withTiming, Easing, useSharedValue } from 'react-native-reanimated';
import { useLayout } from '../hooks/useLayout';

export type TabId = 'home' | 'search' | 'tokens' | 'bell' | 'mail' | 'profile';
export type AppScreenId =
  | 'HOME'
  | 'FOLDER'
  | 'REVIEWER'
  | 'PROFILE'
  | 'INBOX'
  | 'SETTINGS'
  | 'ALERTS'
  | 'TOKENS'
  | 'SEARCH'
  | 'USAGE_DETAIL'
  | 'STREAK_DETAIL'
  | 'ADMIN_DASHBOARD'
  | 'ADMIN_USERS'
  | 'ADMIN_NOTIFY'
  | 'ADMIN_AI_USAGE';

interface AppNavProps {
  currentTab: TabId;
  setCurrentTab: (tab: TabId) => void;
  setScreen: (screen: AppScreenId) => void;
  userProfilePic?: string | null;
  isSettingsOpen?: boolean;
  onOpenSettings?: () => void;
  containerWidth?: number;
  badges?: Partial<Record<TabId, number>>;
}

const YELLOW = '#FFE9A6';
const APP_BG = '#FFFDF9';
const INACTIVE_COLOR = '#888';

const animConfig = {
  duration: 150,
  easing: Easing.out(Easing.cubic),
};

const BOTTOM_TABS: { id: TabId; icon: keyof typeof Feather.glyphMap; label: string; screen: AppScreenId }[] = [
  { id: 'search', icon: 'users', label: 'Friends', screen: 'SEARCH' },
  { id: 'tokens', icon: 'pie-chart', label: 'AI Usage', screen: 'TOKENS' },
  { id: 'home', icon: 'home', label: 'Home', screen: 'HOME' },
  { id: 'mail', icon: 'mail', label: 'Inbox', screen: 'INBOX' },
  { id: 'bell', icon: 'bell', label: 'Alerts', screen: 'ALERTS' },
];

const RAIL_TABS = BOTTOM_TABS;

const BottomTabIcon = ({
  isActive,
  iconName,
  hasDot,
}: {
  isActive: boolean;
  iconName: keyof typeof Feather.glyphMap;
  hasDot?: boolean;
}) => {
  const scale = useSharedValue(isActive ? 1.08 : 1);

  useEffect(() => {
    scale.value = withTiming(isActive ? 1.08 : 1, animConfig);
  }, [isActive, scale]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={[styles.iconContainer, iconStyle]}>
      <Feather name={iconName} size={22} color={isActive ? '#000' : INACTIVE_COLOR} />
      {hasDot && <View style={styles.notifDot} />}
    </Animated.View>
  );
};

export const AppNav: React.FC<AppNavProps> = ({
  currentTab,
  setCurrentTab,
  setScreen,
  userProfilePic,
  isSettingsOpen = false,
  onOpenSettings,
  containerWidth,
  badges,
}) => {
  const { width, height, insets, navMode, railWidth } = useLayout();

  const effectiveWidth = containerWidth || width;
  const tabSize = effectiveWidth / BOTTOM_TABS.length;
  const activeBottomIndex = BOTTOM_TABS.findIndex((t) => t.id === currentTab);
  const safeIndex = activeBottomIndex >= 0 ? activeBottomIndex : 0;

  const translateSlider = useSharedValue(safeIndex * tabSize + tabSize / 2 - 28);
  const opacity = useSharedValue(activeBottomIndex >= 0 ? 1 : 0);

  useEffect(() => {
    translateSlider.value = withTiming(safeIndex * tabSize + tabSize / 2 - 28, animConfig);
    opacity.value = withTiming(activeBottomIndex >= 0 ? 1 : 0, animConfig);
  }, [safeIndex, tabSize, activeBottomIndex, translateSlider, opacity]);

  const sliderStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateSlider.value }],
    opacity: opacity.value,
  }));

  const handleTabPress = (tabId: TabId, targetScreen: AppScreenId) => {
    setCurrentTab(tabId);
    setScreen(targetScreen);
  };

  if (navMode === 'bottom') {
    const paddingBottom = Platform.OS === 'android' ? 4 : Math.max(insets.bottom, 6);
    return (
      <View
        style={[
          styles.bottomContainer,
          { height: 72 + paddingBottom, paddingBottom },
        ]}
      >
        <Animated.View style={[styles.slider, { left: 0, top: 6 }, sliderStyle]}>
          <View style={styles.bubbleShadow} />
          <View style={styles.bubble} />
        </Animated.View>

        <View style={styles.bottomTabsWrapper}>
          {BOTTOM_TABS.map((tab, index) => {
            const isActive = activeBottomIndex === index;
            return (
              <Pressable
                key={tab.id}
                style={({ pressed }) => [styles.bottomTabItem, pressed && styles.pressedEffect]}
                onPress={() => handleTabPress(tab.id, tab.screen)}
              >
                <BottomTabIcon isActive={isActive} iconName={tab.icon} hasDot={(badges?.[tab.id] ?? 0) > 0} />
                <Text
                  style={[
                    styles.bottomLabel,
                    {
                      color: isActive ? '#000' : INACTIVE_COLOR,
                      fontWeight: isActive ? '900' : '600',
                    },
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }

  // Rail (88px) or Labeled (250px) left sidebar
  const isLabeled = navMode === 'labeled';
  const compactRailLabels = !isLabeled && height <= 360;
  const topPad = height < 500 ? 10 : Math.max(insets.top, 12);
  const bottomPad = height < 500 ? 10 : Math.max(insets.bottom, 12);
  const leftPad = 0;

  return (
    <View
      style={[
        styles.railContainer,
        {
          width: railWidth + leftPad,
          paddingTop: topPad,
          paddingBottom: bottomPad,
          paddingLeft: leftPad,
        },
      ]}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.railScrollContent,
          { alignItems: isLabeled ? 'stretch' : 'center' },
        ]}
      >
        {isLabeled && (
          <Text style={styles.labeledLogo}>Cardly.</Text>
        )}

        <View style={[styles.railLinks, !isLabeled && { flex: 1, justifyContent: 'space-evenly', alignItems: 'center' }]}>
          {RAIL_TABS.map((tab) => {
            const isActive = currentTab === tab.id && !isSettingsOpen;
            if (isLabeled) {
              return (
                <View key={tab.id} style={styles.labeledBtnWrapper}>
                  {isActive && <View style={styles.labeledBtnShadow} />}
                  <Pressable
                    style={({ pressed }) => [
                      styles.labeledBtn,
                      isActive && styles.labeledBtnActive,
                      pressed && styles.pressedEffect,
                    ]}
                    onPress={() => handleTabPress(tab.id, tab.screen)}
                  >
                    <View style={{ position: 'relative' }}>
                      <Feather name={tab.icon} size={22} color={isActive ? '#000' : INACTIVE_COLOR} />
                      {(badges?.[tab.id] ?? 0) > 0 && <View style={styles.notifDotSidebar} />}
                    </View>
                    <Text style={[styles.labeledBtnText, isActive && styles.labeledBtnTextActive]}>
                      {tab.label}
                    </Text>
                  </Pressable>
                </View>
              );
            }

            return (
              <Pressable
                key={tab.id}
                style={({ pressed }) => [styles.railItem, pressed && styles.pressedEffect]}
                onPress={() => handleTabPress(tab.id, tab.screen)}
              >
                <View style={styles.railPillWrap}>
                  {isActive && <View style={styles.railPillShadow} />}
                  <View style={[styles.railPill, isActive && styles.railPillActive]}>
                    <Feather name={tab.icon} size={20} color={isActive ? '#000' : INACTIVE_COLOR} />
                    {(badges?.[tab.id] ?? 0) > 0 && <View style={styles.notifDotRail} />}
                  </View>
                </View>
                {!compactRailLabels && (
                  <Text
                    style={[
                      styles.railLabel,
                      {
                        color: isActive ? '#000' : INACTIVE_COLOR,
                        fontWeight: isActive ? '900' : '600',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>

        {onOpenSettings && (
          <View style={{ marginTop: 'auto', paddingTop: 8 }}>
            {isLabeled ? (
              <View style={styles.labeledBtnWrapper}>
                {isSettingsOpen && <View style={styles.labeledBtnShadow} />}
                <Pressable
                  style={({ pressed }) => [
                    styles.labeledBtn,
                    isSettingsOpen && styles.labeledBtnActive,
                    pressed && styles.pressedEffect,
                  ]}
                  onPress={onOpenSettings}
                >
                  <Feather name="settings" size={24} color={isSettingsOpen ? '#000' : INACTIVE_COLOR} />
                  <Text style={[styles.labeledBtnText, isSettingsOpen && styles.labeledBtnTextActive]}>
                    Settings
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                style={({ pressed }) => [styles.railItem, pressed && styles.pressedEffect]}
                onPress={onOpenSettings}
              >
                <View style={styles.railPillWrap}>
                  {isSettingsOpen && <View style={styles.railPillShadow} />}
                  <View style={[styles.railPill, isSettingsOpen && styles.railPillActive]}>
                    <Feather name="settings" size={20} color={isSettingsOpen ? '#000' : INACTIVE_COLOR} />
                  </View>
                </View>
                {!compactRailLabels && (
                  <Text
                    style={[
                      styles.railLabel,
                      {
                        color: isSettingsOpen ? '#000' : INACTIVE_COLOR,
                        fontWeight: isSettingsOpen ? '900' : '600',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    Settings
                  </Text>
                )}
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  pressedEffect: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  // Bottom bar
  bottomContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: APP_BG,
    borderTopWidth: 3.5,
    borderColor: '#000',
    flexDirection: 'row',
    zIndex: 9999,
  },
  bottomTabsWrapper: {
    flexDirection: 'row',
    width: '100%',
    height: 68,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  bottomTabItem: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
  },
  iconContainer: {
    position: 'absolute',
    top: 7,
    justifyContent: 'center',
    alignItems: 'center',
    width: 32,
    height: 32,
    zIndex: 20,
  },
  bottomLabel: {
    fontSize: 11,
    marginTop: 44,
  },
  slider: {
    position: 'absolute',
    width: 56,
    height: 34,
    zIndex: 1,
  },
  bubbleShadow: {
    position: 'absolute',
    top: 3,
    left: 3,
    width: 56,
    height: 34,
    borderRadius: 12,
    backgroundColor: '#000',
  },
  bubble: {
    width: 56,
    height: 34,
    borderRadius: 12,
    backgroundColor: YELLOW,
    borderWidth: 3,
    borderColor: '#000',
  },
  // Rail & Labeled sidebar
  railContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    backgroundColor: APP_BG,
    borderRightWidth: 4,
    borderColor: '#000',
    zIndex: 9999,
  },
  railScrollContent: {
    flexGrow: 1,
    paddingHorizontal: 12,
    gap: 8,
  },
  railLinks: {
    gap: 8,
  },
  railItem: {
    minWidth: 44,
    minHeight: 44,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  railPillWrap: {
    position: 'relative',
    width: 56,
    height: 34,
  },
  railPillShadow: {
    position: 'absolute',
    top: 3,
    left: 3,
    width: 56,
    height: 34,
    borderRadius: 12,
    backgroundColor: '#000',
  },
  railPill: {
    width: 56,
    height: 34,
    borderRadius: 12,
    borderWidth: 3,
    borderColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  railPillActive: {
    backgroundColor: YELLOW,
    borderWidth: 3,
    borderRadius: 12,
    borderColor: '#000',
  },
  railLabel: {
    fontSize: 11,
  },
  labeledLogo: {
    fontSize: 36,
    fontWeight: '900',
    color: '#000',
    marginBottom: 24,
    paddingHorizontal: 8,
    letterSpacing: -1.5,
  },
  labeledBtnWrapper: {
    position: 'relative',
    marginBottom: 6,
  },
  labeledBtnShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: -4,
    bottom: -4,
    backgroundColor: '#000',
    borderRadius: 10,
  },
  labeledBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 3,
    borderColor: 'transparent',
    gap: 14,
  },
  labeledBtnActive: {
    backgroundColor: YELLOW,
    borderColor: '#000',
  },
  labeledBtnText: {
    fontSize: 18,
    fontWeight: '700',
    color: INACTIVE_COLOR,
  },
  labeledBtnTextActive: {
    color: '#000',
    fontWeight: '900',
  },
  profilePic: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#000',
  },
  notifDot: {
    position: 'absolute',
    top: -2,
    right: -5,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FF3B30',
    borderWidth: 1.5,
    borderColor: '#000',
  },
  notifDotSidebar: {
    position: 'absolute',
    top: -3,
    right: -4,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#FF3B30',
    borderWidth: 1.5,
    borderColor: '#000',
  },
  notifDotRail: {
    position: 'absolute',
    top: 4,
    right: 6,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#FF3B30',
    borderWidth: 1.5,
    borderColor: '#000',
  },
});

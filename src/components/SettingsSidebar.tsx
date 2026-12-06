import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Animated, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';

export type SettingsPane = 'account' | 'appearance' | 'notifications' | 'sync' | 'about' | 'admin';

interface SettingsSidebarProps {
  isOpen: boolean;
  isAdmin?: boolean;
  onClose: () => void;
  onSelectPane: (pane: SettingsPane) => void;
}

export const SettingsSidebar: React.FC<SettingsSidebarProps> = ({ isOpen, isAdmin, onClose, onSelectPane }) => {
  const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = useWindowDimensions();
  const isLandscape = SCREEN_WIDTH > SCREEN_HEIGHT;
  // State, not a ref: the animated value is read during render to build the
  // interpolations below, which a ref may not be.
  const [sidebarAnim] = useState(() => new Animated.Value(isOpen ? 1 : 0));

  useEffect(() => {
    Animated.timing(sidebarAnim, {
      toValue: isOpen ? 1 : 0,
      duration: isOpen ? 300 : 250,
      useNativeDriver: true,
    }).start();
  }, [isOpen]);

  const SIDEBAR_WIDTH = Math.min(SCREEN_WIDTH * 0.78, 320);

  const translateX = sidebarAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-SIDEBAR_WIDTH - 20, 0] // -20 for extra shadow clearance
  });
  
  const opacity = sidebarAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1]
  });

  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: isOpen ? 'auto' : 'none', zIndex: 20000, elevation: 20000 }]} pointerEvents={isOpen ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)', opacity }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View style={[styles.sidebarContent, { width: SIDEBAR_WIDTH, paddingTop: isLandscape ? 16 : 44, transform: [{ translateX }] }]}>
        <View style={[styles.sidebarHeader, { marginBottom: isLandscape ? 14 : 22 }]}>
          <Text style={[styles.sidebarTitle, isLandscape && { fontSize: 24 }]}>Settings</Text>
          <Pressable 
            style={({pressed}) => [styles.closeBtn, pressed && styles.closeBtnPressed]} 
            onPress={onClose}
          >
            <Feather name="x" size={20} color="#000" />
          </Pressable>
        </View>
        
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
          {[
            { id: 'account', icon: 'user', label: 'Account', color: '#B19BFF' },
            { id: 'notifications', icon: 'bell', label: 'Notifications', color: '#FFD166' },
            { id: 'appearance', icon: 'monitor', label: 'Appearance', color: '#4ECDC4' },
            { id: 'sync', icon: 'hard-drive', label: 'Data & Storage', color: '#C1FF9B' },
            { id: 'about', icon: 'info', label: 'About', color: '#FF9EBB' },
            ...(isAdmin ? [{ id: 'admin', icon: 'shield', label: 'Admin Panel', color: '#FF6B8B' }] : [])
          ].map((item, idx) => (
            <View key={idx} style={{ position: 'relative', marginBottom: 10 }}>
              <View style={[styles.cardShadow, { borderRadius: 12 }]} />
              <Pressable 
                style={({pressed}) => [styles.sidebarItemCard, pressed && styles.pressedEffect]}
                onPress={() => onSelectPane(item.id as SettingsPane)}
              >
                <View style={[styles.sidebarIconBox, { backgroundColor: item.color }]}>
                  <Feather name={item.icon as any} size={16} color="#000" />
                </View>
                <Text style={styles.sidebarItemText}>{item.label}</Text>
                <Feather name="chevron-right" size={18} color="#000" />
              </Pressable>
            </View>
          ))}
          
          <View style={{ marginTop: 14, position: 'relative' }}>
            <View style={[styles.cardShadow, { borderRadius: 12 }]} />
            <Pressable 
              style={({pressed}) => [styles.logoutBtn, pressed && styles.pressedEffect]}
              onPress={async () => {
                await supabase.auth.signOut();
                onClose();
              }}
            >
              <Feather name="log-out" size={17} color="#000" style={{marginRight: 8}} />
              <Text style={styles.logoutBtnText}>Log Out</Text>
            </Pressable>
          </View>
        </ScrollView>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  sidebarContent: {
    position: 'absolute',
    top: 0, bottom: 0, left: 0,
    backgroundColor: '#FFFDF9',
    borderRightWidth: 3.5,
    borderColor: '#000',
    padding: 16,
    paddingTop: 44,
  },
  sidebarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  sidebarTitle: {
    fontSize: 26,
    fontWeight: '900',
    color: '#000',
    letterSpacing: -0.8,
  },
  closeBtn: {
    padding: 6, 
    borderRadius: 10, 
    borderWidth: 2, 
    borderColor: '#000',
    backgroundColor: '#FFE9A6',
  },
  closeBtnPressed: {
    backgroundColor: '#FFD166',
  },
  cardShadow: {
    position: 'absolute',
    top: 3, left: 3, right: -3, bottom: -3,
    backgroundColor: '#000',
  },
  sidebarItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderWidth: 2.5,
    borderColor: '#000',
    borderRadius: 12,
    padding: 11,
  },
  sidebarIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarItemText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '900',
    color: '#000',
    marginLeft: 12,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FF6B8B',
    borderWidth: 2.5,
    borderColor: '#000',
    borderRadius: 12,
    padding: 12,
  },
  logoutBtnText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#000',
  },
  pressedEffect: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
});

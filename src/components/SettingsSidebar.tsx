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
  const { width: SCREEN_WIDTH } = useWindowDimensions();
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

  const SIDEBAR_WIDTH = Math.min(SCREEN_WIDTH * 0.8, 350);

  const translateX = sidebarAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-SIDEBAR_WIDTH - 20, 0] // -20 for extra shadow clearance
  });
  
  const opacity = sidebarAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1]
  });

  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: isOpen ? 'auto' : 'none', zIndex: 100 }]} pointerEvents={isOpen ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)', opacity }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View style={[styles.sidebarContent, { width: SIDEBAR_WIDTH, transform: [{ translateX }] }]}>
        <View style={styles.sidebarHeader}>
          <Text style={styles.sidebarTitle}>Settings</Text>
          <Pressable 
            style={({pressed}) => [styles.closeBtn, pressed && styles.closeBtnPressed]} 
            onPress={onClose}
          >
            <Feather name="x" size={24} color="#000" />
          </Pressable>
        </View>
        
        <ScrollView showsVerticalScrollIndicator={false}>
          {[
            { id: 'account', icon: 'user', label: 'Account', color: '#B19BFF' },
            { id: 'notifications', icon: 'bell', label: 'Notifications', color: '#FFD166' },
            { id: 'appearance', icon: 'monitor', label: 'Appearance', color: '#4ECDC4' },
            { id: 'sync', icon: 'hard-drive', label: 'Data & Storage', color: '#C1FF9B' },
            { id: 'about', icon: 'info', label: 'About', color: '#FF9EBB' },
            ...(isAdmin ? [{ id: 'admin', icon: 'shield', label: 'Admin Panel', color: '#FF6B8B' }] : [])
          ].map((item, idx) => (
            <View key={idx} style={{ position: 'relative', marginBottom: 20 }}>
              <View style={[styles.cardShadow, { borderRadius: 8 }]} />
              <Pressable 
                style={({pressed}) => [styles.sidebarItemCard, pressed && styles.pressedEffect]}
                onPress={() => onSelectPane(item.id as SettingsPane)}
              >
                <View style={[styles.sidebarIconBox, { backgroundColor: item.color }]}>
                  <Feather name={item.icon as any} size={20} color="#000" />
                </View>
                <Text style={styles.sidebarItemText}>{item.label}</Text>
                <Feather name="chevron-right" size={20} color="#000" />
              </Pressable>
            </View>
          ))}
          
          <View style={{ marginTop: 40, position: 'relative' }}>
            <View style={[styles.cardShadow, { borderRadius: 8 }]} />
            <Pressable 
              style={({pressed}) => [styles.logoutBtn, pressed && styles.pressedEffect]}
              onPress={async () => {
                await supabase.auth.signOut();
                onClose();
              }}
            >
              <Feather name="log-out" size={20} color="#FFF" style={{marginRight: 10}} />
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
    borderRightWidth: 4,
    borderColor: '#000',
    padding: 20,
    paddingTop: 60,
  },
  sidebarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 30,
  },
  sidebarTitle: {
    fontSize: 32,
    fontWeight: '900',
    color: '#000',
    letterSpacing: -1,
  },
  closeBtn: {
    padding: 5, 
    borderRadius: 5, 
    borderWidth: 2, 
    borderColor: 'transparent'
  },
  closeBtnPressed: {
    backgroundColor: '#EEE', 
    borderColor: '#000'
  },
  cardShadow: {
    position: 'absolute',
    top: 4, left: 4, right: -4, bottom: -4,
    backgroundColor: '#000',
  },
  sidebarItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderWidth: 3,
    borderColor: '#000',
    borderRadius: 8,
    padding: 15,
  },
  sidebarIconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarItemText: {
    flex: 1,
    fontSize: 18,
    fontWeight: '900',
    color: '#000',
    marginLeft: 15,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FF6B8B',
    borderWidth: 3,
    borderColor: '#000',
    borderRadius: 8,
    padding: 15,
  },
  logoutBtnText: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFF',
  },
  pressedEffect: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
});

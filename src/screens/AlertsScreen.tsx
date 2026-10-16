import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Animated, LayoutAnimation } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { ThemePalette } from '../context/SettingsContext';

export interface AlertItem {
  id: string;
  title: string;
  message: string;
  date: string;
  type: 'info' | 'error' | 'warning';
  read?: boolean;
}

interface AlertsScreenProps {
  theme: ThemePalette;
  alerts: AlertItem[];
  onRemove: (id: string) => void;
  onMarkAsRead: (id: string) => void;
  onMarkAllAsRead: () => void;
  onClearAll: () => void;
}

export const AlertsScreen: React.FC<AlertsScreenProps> = ({
  theme,
  alerts,
  onRemove,
  onMarkAsRead,
  onMarkAllAsRead,
  onClearAll
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const toggleExpand = (id: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    if (expandedId === id) {
      setExpandedId(null);
    } else {
      setExpandedId(id);
      onMarkAsRead(id);
    }
  };

  const handleMarkAll = () => {
    onMarkAllAsRead();
    setMenuOpen(false);
  };

  const handleClearAll = () => {
    onClearAll();
    setMenuOpen(false);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.primary }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>Alerts</Text>
        
        <View style={{ position: 'relative', zIndex: 10 }}>
          <Pressable 
            style={({pressed}) => [styles.actionBtn, { borderColor: theme.border }, pressed && { transform: [{translateY: 2}] }]}
            onPress={() => setMenuOpen(!menuOpen)}
          >
            <Feather name="more-horizontal" size={24} color={theme.text} />
          </Pressable>

          {menuOpen && (
            <View style={[styles.menu, { borderColor: theme.border, shadowColor: theme.border }]}>
              <Pressable style={styles.menuItem} onPress={handleMarkAll}>
                <Feather name="check" size={16} color="#000" />
                <Text style={styles.menuText}>Mark all as read</Text>
              </Pressable>
              <View style={{ height: 1, backgroundColor: theme.border, marginVertical: 4 }} />
              <Pressable style={styles.menuItem} onPress={handleClearAll}>
                <Feather name="trash-2" size={16} color="#FF4500" />
                <Text style={[styles.menuText, { color: '#FF4500' }]}>Clear all</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 100 }}>
        {alerts.length === 0 ? (
          <View style={{ alignItems: 'center', marginTop: 50 }}>
            <Feather name="bell-off" size={64} color={theme.border} />
            <Text style={{ fontSize: 20, fontWeight: '700', color: theme.textSecondary, marginTop: 20 }}>No new alerts</Text>
          </View>
        ) : (
          alerts.map(alert => {
            const isExpanded = expandedId === alert.id;
            const isRead = alert.read;
            
            let bgColor = '#FFF';
            if (!isRead) {
               bgColor = alert.type === 'error' ? '#FFEBF0' : alert.type === 'warning' ? '#FFF5E6' : '#E8F8F5';
            }

            return (
              <Pressable 
                key={alert.id}
                onPress={() => toggleExpand(alert.id)}
                style={({pressed}) => [
                  styles.alertCard,
                  { 
                    backgroundColor: bgColor,
                    borderColor: theme.border,
                    opacity: isRead ? 0.7 : 1,
                  },
                  pressed && { transform: [{ scale: 0.98 }] }
                ]}
              >
                <View style={styles.alertHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                    {!isRead && (
                      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#FF4500', marginRight: 8 }} />
                    )}
                    <Text style={[styles.alertTitle, { color: '#000' }]} numberOfLines={1}>
                      {alert.title}
                    </Text>
                  </View>
                  <Text style={styles.alertDate}>
                    {new Date(alert.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>

                {isExpanded ? (
                  <View style={styles.expandedContent}>
                    <Text style={styles.alertMessage}>{alert.message}</Text>
                    <View style={styles.expandedActions}>
                      <Pressable 
                        style={styles.deleteBtn}
                        onPress={(e) => { e.stopPropagation(); onRemove(alert.id); }}
                      >
                        <Feather name="trash-2" size={16} color="#FFF" />
                        <Text style={styles.deleteBtnText}>Delete</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <Text style={styles.alertSnippet} numberOfLines={1}>
                    {alert.message}
                  </Text>
                )}
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    paddingTop: 20,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    zIndex: 10,
  },
  title: {
    fontSize: 32,
    fontWeight: '900',
  },
  actionBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    backgroundColor: '#FFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  menu: {
    position: 'absolute',
    top: 50,
    right: 0,
    backgroundColor: '#FFF',
    borderWidth: 3,
    borderRadius: 12,
    padding: 8,
    width: 180,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
    zIndex: 20,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
  },
  menuText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#000',
    marginLeft: 8,
  },
  alertCard: {
    borderWidth: 3,
    borderRadius: 16,
    padding: 15,
    marginBottom: 12,
  },
  alertHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  alertTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  alertDate: {
    fontSize: 12,
    fontWeight: '700',
    color: '#666',
  },
  alertSnippet: {
    fontSize: 14,
    color: '#555',
    fontWeight: '500',
  },
  expandedContent: {
    marginTop: 10,
  },
  alertMessage: {
    fontSize: 15,
    color: '#333',
    fontWeight: '600',
    lineHeight: 22,
  },
  expandedActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 15,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FF4500',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#000',
  },
  deleteBtnText: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 12,
    marginLeft: 4,
  },
});

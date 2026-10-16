import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Calendar } from 'react-native-calendars';
import { ThemePalette } from '../context/SettingsContext';

interface StreakDetailScreenProps {
  theme: ThemePalette;
  onClose: () => void;
}

export const StreakDetailScreen: React.FC<StreakDetailScreenProps> = ({ theme, onClose }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);
  
  // Dummy data
  const currentStreak = 0;
  const bestStreak = 12;
  const isStreakLost = true; // For UI testing
  
  const recoveryTasks = [
    { id: 1, title: 'Walk or Run 5km', progress: 0, total: 5, unit: 'km', completed: false, icon: 'activity' },
    { id: 2, title: 'Find a house plant (Camera)', progress: 0, total: 1, unit: 'item', completed: false, icon: 'camera' },
    { id: 3, title: 'Review for 1 Hour', progress: 0, total: 60, unit: 'mins', completed: false, icon: 'clock' },
  ];

  return (
    <View style={[styles.container, { backgroundColor: theme.primary }]}>
      <View style={styles.header}>
        <Pressable style={({pressed}) => [styles.backBtn, { borderColor: theme.border }, pressed && styles.pressed]} onPress={onClose}>
           <Feather name="arrow-left" size={24} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Streak Details</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView style={{ paddingHorizontal: 20, paddingTop: 5, paddingBottom: 20 }}>
        
        {/* Streak Stats */}
        <View style={{ flexDirection: 'row', gap: 15, marginBottom: 20 }}>
          <View style={[styles.card, { borderColor: theme.border, flex: 1, alignItems: 'center' }]}>
            <Text style={{ fontSize: 40 }}>🔥</Text>
            <Text style={{ fontSize: 24, fontWeight: '900', color: theme.text }}>{currentStreak}</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.textSecondary }}>Current Streak</Text>
          </View>
          <View style={[styles.card, { borderColor: theme.border, flex: 1, alignItems: 'center' }]}>
            <Text style={{ fontSize: 40 }}>🏆</Text>
            <Text style={{ fontSize: 24, fontWeight: '900', color: theme.text }}>{bestStreak}</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.textSecondary }}>Best Streak</Text>
          </View>
        </View>

        {/* Calendar */}
        <View style={[styles.card, { borderColor: theme.border, padding: 10, marginBottom: 20 }]}>
          <Calendar
            current={selectedDate}
            onDayPress={(day: any) => setSelectedDate(day.dateString)}
            theme={{
              calendarBackground: '#FFF',
              textSectionTitleColor: '#666',
              selectedDayBackgroundColor: '#FF6B8B',
              selectedDayTextColor: '#FFF',
              todayTextColor: '#4ECDC4',
              dayTextColor: '#000',
              textDisabledColor: '#D9E1E8',
              arrowColor: '#000',
              monthTextColor: '#000',
              textDayFontWeight: 'bold',
              textMonthFontWeight: 'bold',
              textDayHeaderFontWeight: 'bold'
            }}
          />
        </View>

        {/* Streak Recovery */}
        {isStreakLost && (
          <View style={[styles.card, { borderColor: theme.border, backgroundColor: '#FFEBF0', marginBottom: 40 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 15 }}>
              <Feather name="alert-triangle" size={24} color="#FF6B8B" />
              <Text style={{ fontSize: 18, fontWeight: '900', color: '#FF6B8B', marginLeft: 10 }}>Streak Lost!</Text>
            </View>
            <Text style={{ fontSize: 14, fontWeight: '600', color: theme.text, marginBottom: 15 }}>
              You have 3 days to recover your streak. Complete the following tasks to restore it!
            </Text>

            {recoveryTasks.map(task => (
              <View key={task.id} style={[styles.taskRow, { borderColor: theme.border }]}>
                <View style={[styles.taskIconWrapper, { borderColor: theme.border }]}>
                  <Feather name={task.icon as any} size={20} color={theme.text} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: theme.text }}>{task.title}</Text>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: theme.textSecondary }}>
                    {task.progress} / {task.total} {task.unit}
                  </Text>
                </View>
                <Pressable style={({pressed}) => [styles.startBtn, { borderColor: theme.border }, pressed && styles.pressed]}>
                  <Text style={{ fontWeight: '800', color: theme.text }}>Start</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}

      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 10,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '900',
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pressed: {
    opacity: 0.7,
    transform: [{ scale: 0.95 }],
  },
  card: {
    backgroundColor: '#FFF',
    borderWidth: 4,
    borderRadius: 16,
    padding: 20,
  },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderWidth: 3,
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  taskIconWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    backgroundColor: '#F4F0FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  startBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#4ECDC4',
    borderWidth: 2,
    borderRadius: 8,
  }
});

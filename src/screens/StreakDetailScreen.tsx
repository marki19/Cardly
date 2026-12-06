import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Calendar } from 'react-native-calendars';
import { ThemePalette } from '../context/SettingsContext';
import type { StreakData } from '../hooks/useStreak';

interface StreakDetailScreenProps {
  theme: ThemePalette;
  streak: StreakData | null;
  onClose: () => void;
}

/** Longest run of consecutive days in the streak history. */
const longestRun = (history: string[]): number => {
  const days = [...new Set(history)].sort();
  let best = 0;
  let run = 0;
  let previous: number | null = null;

  for (const day of days) {
    const time = Date.parse(day);
    if (Number.isNaN(time)) continue;
    const dayNumber = Math.floor(time / 86_400_000);
    run = previous !== null && dayNumber - previous === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = dayNumber;
  }

  return best;
};

export const StreakDetailScreen: React.FC<StreakDetailScreenProps> = ({ theme, streak, onClose }) => {
  const today = new Date().toISOString().split('T')[0];
  const [selectedDate, setSelectedDate] = useState<string>(today);

  const history = streak?.history ?? [];
  const currentStreak = streak?.streakCount ?? 0;
  const bestStreak = Math.max(longestRun(history), currentStreak);

  const markedDates = Object.fromEntries(
    history.map((day) => [day, { marked: true, dotColor: '#FF6B8B' }]),
  );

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

        <View style={[styles.card, { borderColor: theme.border, padding: 10 }]}>
          <Calendar
            current={selectedDate}
            markedDates={markedDates}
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
});

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Calendar } from 'react-native-calendars';
import { supabase } from '../lib/supabase';
import { ThemePalette, useSettings } from '../context/SettingsContext';
import { formatDollars } from '../utils/credits';

interface UsageDetailScreenProps {
  theme: ThemePalette;
  onClose: () => void;
}

export const UsageDetailScreen: React.FC<UsageDetailScreenProps> = ({ theme, onClose }) => {
  const [dailyUsage, setDailyUsage] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const { apiKeys } = useSettings();
  const isBYOK = apiKeys && apiKeys.length > 0;

  // Function MUST be declared before useEffect (React Compiler immutability requirement)
  const fetchUsageData = async () => {
    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      
      const { data } = await supabase
        .from('daily_credit_usage')
        .select('date, credits_used')
        .eq('user_id', session.user.id)
        .order('date', { ascending: false });

      if (data) {
        setDailyUsage(data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  // useEffect MUST come after function declarations
  useEffect(() => {
    (async () => { await fetchUsageData(); })();
  }, []);

  const getMarkedDates = () => {
    const marks: any = {};
    dailyUsage.forEach(record => {
      marks[record.date] = { 
        marked: true, 
        dotColor: '#FF6B8B',
        selected: record.date === selectedDate,
        selectedColor: record.date === selectedDate ? '#4ECDC4' : undefined,
      };
    });
    if (!marks[selectedDate]) {
      marks[selectedDate] = { selected: true, selectedColor: '#4ECDC4' };
    }
    return marks;
  };

  const selectedDayUsage = dailyUsage.find(d => d.date === selectedDate)?.credits_used || 0;
  const currentMonth = selectedDate.substring(0, 7);
  const monthlyUsage = dailyUsage
    .filter(d => d.date.startsWith(currentMonth))
    .reduce((sum, d) => sum + d.credits_used, 0);

  const currentYear = selectedDate.substring(0, 4);
  const yearlyUsage = dailyUsage
    .filter(d => d.date.startsWith(currentYear))
    .reduce((sum, d) => sum + d.credits_used, 0);

  return (
    <View style={[styles.container, { backgroundColor: theme.primary }]}>
      <View style={styles.header}>
        <Pressable style={({pressed}) => [styles.backBtn, { borderColor: theme.border }, pressed && styles.pressed]} onPress={onClose}>
           <Feather name="arrow-left" size={24} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Usage Details</Text>
        <View style={{ width: 44 }} />
      </View>

      {isLoading ? (
        <ActivityIndicator size="large" color={theme.text} style={{ marginTop: 50 }} />
      ) : (
        <ScrollView style={{ paddingHorizontal: 20, paddingTop: 5, paddingBottom: 20 }}>
          <View style={[styles.card, { borderColor: theme.border }]}>
            <Calendar
              current={selectedDate}
              onDayPress={(day: any) => setSelectedDate(day.dateString)}
              markedDates={getMarkedDates()}
              theme={{
                calendarBackground: '#FFF',
                textSectionTitleColor: '#666',
                selectedDayBackgroundColor: '#4ECDC4',
                selectedDayTextColor: '#000',
                todayTextColor: '#FF6B8B',
                dayTextColor: '#000',
                textDisabledColor: '#D9E1E8',
                dotColor: '#FF6B8B',
                selectedDotColor: '#000',
                arrowColor: '#000',
                monthTextColor: '#000',
                textDayFontWeight: 'bold',
                textMonthFontWeight: 'bold',
                textDayHeaderFontWeight: 'bold'
              }}
            />
          </View>

          <View style={{ marginTop: 20 }}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Spend Summary</Text>
            
            <View style={[styles.statRow, { backgroundColor: '#FFE9A6', borderColor: theme.border }]}>
              <Text style={styles.statLabel}>Selected Day ({selectedDate})</Text>
              <Text style={styles.statValue}>{formatDollars(selectedDayUsage)}</Text>
            </View>

            <View style={[styles.statRow, { backgroundColor: '#C5E1A5', borderColor: theme.border }]}>
              <Text style={styles.statLabel}>Monthly ({currentMonth})</Text>
              <Text style={styles.statValue}>{formatDollars(monthlyUsage)}</Text>
            </View>

            <View style={[styles.statRow, { backgroundColor: '#B39DDB', borderColor: theme.border }]}>
              <Text style={styles.statLabel}>Yearly ({currentYear})</Text>
              <Text style={styles.statValue}>{formatDollars(yearlyUsage)}</Text>
            </View>
          </View>

          <View style={{ height: 100 }} />
        </ScrollView>
      )}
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
    overflow: 'hidden',
    padding: 10,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '900',
    marginBottom: 15,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderWidth: 3,
    borderRadius: 12,
    marginBottom: 15,
  },
  statLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: '#000',
  },
  statValue: {
    fontSize: 20,
    fontWeight: '900',
    color: '#000',
  }
});
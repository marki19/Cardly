import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import { supabase } from '../lib/supabase';

export const MESSAGE_CHANNEL_ID = 'messages';
export const REMINDER_CHANNEL_ID = 'reminders';
const LAST_STUDIED_KEY = 'cardly_last_studied_date';

function getLocalDateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function setupNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(MESSAGE_CHANNEL_ID, {
      name: 'Messages',
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 120, 200],
      lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
      enableVibrate: true,
      showBadge: true,
    });

    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: 'Review & Streak Reminders',
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 120, 200],
      lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
      enableVibrate: true,
      showBadge: true,
    });
  } catch {
    // Ignore on unsupported environments (e.g. Expo Go / web)
  }
}

export async function showIncomingMessageNotification(params: {
  senderId: string;
  conversationId: string;
  content?: string | null;
  attachmentType?: string | null;
  folderTitle?: string | null;
}): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    let senderName = 'New Message';
    const { data: profiles } = await supabase.rpc('get_public_profiles', {
      p_ids: [params.senderId],
    });
    if (Array.isArray(profiles) && profiles[0]) {
      senderName = profiles[0].display_name || profiles[0].username || 'New Message';
    }

    const body =
      params.attachmentType === 'shared_folder'
        ? `Sent you a folder: ${params.folderTitle || 'Shared Folder'}`
        : (params.content || '').trim() || 'Sent you a message';

    await Notifications.scheduleNotificationAsync({
      content: {
        title: senderName,
        body,
        sound: true,
        data: {
          type: 'message',
          conversationId: params.conversationId,
          senderId: params.senderId,
        },
        ...(Platform.OS === 'android' ? { channelId: MESSAGE_CHANNEL_ID } : {}),
      },
      trigger: null,
    });
  } catch {
    // Non-blocking notification
  }
}

function nextTriggerDate(hour: number, minute: number, skipToday: boolean): Date {
  const now = new Date();
  const target = new Date(now);
  target.setHours(hour, minute, 0, 0);
  if (skipToday || target.getTime() <= now.getTime() + 5000) {
    target.setDate(target.getDate() + 1);
  }
  return target;
}

export async function hasStudiedToday(): Promise<boolean> {
  try {
    const val = await AsyncStorage.getItem(LAST_STUDIED_KEY);
    return val === getLocalDateKey();
  } catch {
    return false;
  }
}

export async function syncStudyReminders(params: {
  streakCount: number;
  studiedToday?: boolean;
  enabled: boolean;
}): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((n) => {
          const t = (n.content?.data as any)?.type;
          return t === 'review_reminder' || t === 'streak_reminder';
        })
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
    );

    if (!params.enabled) return;

    const alreadyStudied =
      params.studiedToday !== undefined ? params.studiedToday : await hasStudiedToday();

    const reviewDate = nextTriggerDate(18, 0, alreadyStudied); // 6:00 PM
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Time to review your flashcards',
        body: 'Take 5 minutes to review a deck and keep your memory sharp.',
        sound: true,
        data: { type: 'review_reminder' },
        ...(Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: reviewDate,
      },
    });

    const streakDate = nextTriggerDate(20, 30, alreadyStudied); // 8:30 PM
    const streakTitle =
      params.streakCount > 0
        ? `Don't lose your ${params.streakCount}-day streak!`
        : 'Start your study streak today';
    const streakBody =
      params.streakCount > 0
        ? 'Complete one quick flashcard session before midnight to keep your streak alive.'
        : 'Review a few flashcards today to start Day 1 of your streak.';

    await Notifications.scheduleNotificationAsync({
      content: {
        title: streakTitle,
        body: streakBody,
        sound: true,
        data: { type: 'streak_reminder' },
        ...(Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: streakDate,
      },
    });
  } catch {
    // Ignore scheduling errors on unsupported environments
  }
}

export async function markStudiedTodayAndRefreshReminders(
  streakCount: number,
  enabled: boolean
): Promise<void> {
  try {
    await AsyncStorage.setItem(LAST_STUDIED_KEY, getLocalDateKey());
    await syncStudyReminders({ streakCount, studiedToday: true, enabled });
  } catch {
    // Non-blocking
  }
}

export async function sendSampleNotification(): Promise<{ ok: boolean; error?: string }> {
  if (Platform.OS === 'web') {
    return { ok: false, error: 'Notifications are only supported on mobile devices.' };
  }
  try {
    await setupNotificationChannels();
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync();
      if (req.status !== 'granted') {
        return { ok: false, error: 'Notification permission denied.' };
      }
    }

    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Mark Antipo',
        body: 'Hey! Sent you the Cybersecurity Reviewer folder — ready to study?',
        sound: true,
        data: { type: 'review_reminder' },
        ...(Platform.OS === 'android' ? { channelId: MESSAGE_CHANNEL_ID } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 3,
      },
    });
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to schedule sample notification.' };
  }
}

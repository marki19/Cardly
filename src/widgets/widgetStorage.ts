import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requestWidgetUpdate } from 'react-native-android-widget';
import React from 'react';
import { CreditsWidget, CreditsWidgetProps } from './CreditsWidget';
import { FlashcardWidget, WidgetFlashcardItem } from './FlashcardWidget';

const WIDGET_CREDITS_KEY = 'cardly_widget_credits';
const WIDGET_FLASHCARDS_KEY = 'cardly_widget_flashcards';
const MAX_WIDGET_CARDS = 60;

export interface WidgetFlashcardsState {
  cards: WidgetFlashcardItem[];
  index: number;
  isFlipped: boolean;
}

export async function getWidgetCredits(): Promise<CreditsWidgetProps> {
  try {
    const raw = await AsyncStorage.getItem(WIDGET_CREDITS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        creditsCents: Number(parsed.creditsCents ?? 0),
        dailyCapCents: Number(parsed.dailyCapCents ?? 1000),
        isGuest: Boolean(parsed.isGuest),
      };
    }
  } catch {
    // Fallback
  }
  return { creditsCents: 0, dailyCapCents: 1000, isGuest: false };
}

export async function saveWidgetCredits(credits: CreditsWidgetProps): Promise<void> {
  try {
    await AsyncStorage.setItem(WIDGET_CREDITS_KEY, JSON.stringify(credits));
    if (Platform.OS === 'android') {
      await requestWidgetUpdate({
        widgetName: 'CreditsWidget',
        renderWidget: () => React.createElement(CreditsWidget, credits),
      });
    }
  } catch {
    // No-op on unsupported environments (e.g. Expo Go / web)
  }
}

export async function getWidgetFlashcardsState(): Promise<WidgetFlashcardsState> {
  try {
    const raw = await AsyncStorage.getItem(WIDGET_FLASHCARDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        cards: Array.isArray(parsed.cards) ? parsed.cards : [],
        index: Number(parsed.index ?? 0),
        isFlipped: Boolean(parsed.isFlipped),
      };
    }
  } catch {
    // Fallback
  }
  return { cards: [], index: 0, isFlipped: false };
}

export async function saveWidgetFlashcardsState(state: WidgetFlashcardsState): Promise<void> {
  try {
    await AsyncStorage.setItem(WIDGET_FLASHCARDS_KEY, JSON.stringify(state));
  } catch {
    // Non-blocking
  }
}

export async function syncWidgetFlashcardsFromCache(): Promise<void> {
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const fcKeys = allKeys.filter(
      (k) => k.startsWith('flashcards_') && !k.startsWith('flashcards_chunk_')
    );
    const seen = new Set<string>();
    const cards: WidgetFlashcardItem[] = [];

    for (const key of fcKeys) {
      if (cards.length >= MAX_WIDGET_CARDS) break;
      const raw = await AsyncStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) continue;
        for (const item of parsed) {
          if (cards.length >= MAX_WIDGET_CARDS) break;
          const question = typeof item?.question === 'string' ? item.question.trim() : '';
          const answer = typeof item?.correct_answer === 'string' ? item.correct_answer.trim() : '';
          if (!question || !answer) continue;
          const qKey = question.toLowerCase();
          if (seen.has(qKey)) continue;
          seen.add(qKey);
          cards.push({ question, answer });
        }
      } catch {
        // Ignore malformed deck
      }
    }

    const prev = await getWidgetFlashcardsState();
    const nextState: WidgetFlashcardsState = {
      cards,
      index: cards.length > 0 ? prev.index % cards.length : 0,
      isFlipped: false,
    };
    await saveWidgetFlashcardsState(nextState);

    if (Platform.OS === 'android') {
      await requestWidgetUpdate({
        widgetName: 'FlashcardWidget',
        renderWidget: () => React.createElement(FlashcardWidget, nextState),
      });
    }
  } catch {
    // No-op on unsupported environments
  }
}

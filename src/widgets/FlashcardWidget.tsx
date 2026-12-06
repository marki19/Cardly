import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';

export interface WidgetFlashcardItem {
  question: string;
  answer: string;
}

export interface FlashcardWidgetProps {
  cards: WidgetFlashcardItem[];
  index: number;
  isFlipped: boolean;
}

export function FlashcardWidget({ cards, index, isFlipped }: FlashcardWidgetProps) {
  const total = cards.length;
  const safeIndex = total > 0 ? ((index % total) + total) % total : 0;
  const card = total > 0 ? cards[safeIndex] : null;

  if (!card) {
    return (
      <FlexWidget
        clickAction="OPEN_APP"
        style={{
          height: 'match_parent',
          width: 'match_parent',
          backgroundColor: '#FFFDF9',
          borderRadius: 16,
          borderWidth: 3,
          borderColor: '#000000',
          padding: 14,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <TextWidget
          text="CARDLY FLASHCARDS"
          style={{ fontSize: 11, fontWeight: '900', color: '#555555', marginBottom: 6 }}
        />
        <TextWidget
          text="No cached flashcards yet. Open Cardly to generate a deck!"
          style={{ fontSize: 13, fontWeight: '700', color: '#000000', textAlign: 'center' }}
        />
      </FlexWidget>
    );
  }

  return (
    <FlexWidget
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: '#FFFDF9',
        borderRadius: 16,
        borderWidth: 3,
        borderColor: '#000000',
        padding: 12,
        justifyContent: 'space-between',
      }}
    >
      {/* Header */}
      <FlexWidget
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          width: 'match_parent',
        }}
      >
        <FlexWidget
          style={{
            backgroundColor: isFlipped ? '#C1FF9B' : '#FFE9A6',
            borderRadius: 8,
            borderWidth: 2,
            borderColor: '#000000',
            paddingHorizontal: 8,
            paddingVertical: 3,
          }}
        >
          <TextWidget
            text={isFlipped ? 'ANSWER' : 'QUESTION'}
            style={{ fontSize: 10, fontWeight: '900', color: '#000000' }}
          />
        </FlexWidget>

        <TextWidget
          text={`${safeIndex + 1} / ${total}`}
          style={{ fontSize: 11, fontWeight: '800', color: '#444444' }}
        />
      </FlexWidget>

      {/* Tap-to-Flip Body */}
      <FlexWidget
        clickAction="FLIP_CARD"
        style={{
          flex: 1,
          width: 'match_parent',
          backgroundColor: isFlipped ? '#EAF9E4' : '#FFFFFF',
          borderRadius: 12,
          borderWidth: 2,
          borderColor: '#000000',
          padding: 10,
          marginVertical: 8,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <TextWidget
          text={isFlipped ? card.answer : card.question}
          maxLines={4}
          style={{
            fontSize: isFlipped ? 15 : 14,
            fontWeight: isFlipped ? '900' : '700',
            color: '#000000',
            textAlign: 'center',
          }}
        />
      </FlexWidget>

      {/* Footer Controls */}
      <FlexWidget
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          width: 'match_parent',
        }}
      >
        <FlexWidget
          clickAction="PREV_CARD"
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: 8,
            borderWidth: 2,
            borderColor: '#000000',
            paddingHorizontal: 12,
            paddingVertical: 5,
          }}
        >
          <TextWidget text="‹ Prev" style={{ fontSize: 11, fontWeight: '900', color: '#000000' }} />
        </FlexWidget>

        <TextWidget
          clickAction="FLIP_CARD"
          text={isFlipped ? 'Tap to question' : 'Tap card to flip'}
          style={{ fontSize: 10, fontWeight: '700', color: '#666666' }}
        />

        <FlexWidget
          clickAction="NEXT_CARD"
          style={{
            backgroundColor: '#4ECDC4',
            borderRadius: 8,
            borderWidth: 2,
            borderColor: '#000000',
            paddingHorizontal: 12,
            paddingVertical: 5,
          }}
        >
          <TextWidget text="Next ›" style={{ fontSize: 11, fontWeight: '900', color: '#000000' }} />
        </FlexWidget>
      </FlexWidget>
    </FlexWidget>
  );
}

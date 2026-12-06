import React from 'react';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { CreditsWidget } from './CreditsWidget';
import { FlashcardWidget } from './FlashcardWidget';
import {
  getWidgetCredits,
  getWidgetFlashcardsState,
  saveWidgetFlashcardsState,
} from './widgetStorage';

export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
  const { widgetInfo, widgetAction, clickAction, renderWidget } = props;

  if (widgetInfo.widgetName === 'CreditsWidget') {
    const credits = await getWidgetCredits();
    renderWidget(React.createElement(CreditsWidget, credits));
    return;
  }

  if (widgetInfo.widgetName === 'FlashcardWidget') {
    const state = await getWidgetFlashcardsState();
    const total = state.cards.length;

    if (widgetAction === 'WIDGET_CLICK' && total > 0) {
      if (clickAction === 'FLIP_CARD') {
        const next = { ...state, isFlipped: !state.isFlipped };
        await saveWidgetFlashcardsState(next);
        renderWidget(React.createElement(FlashcardWidget, next));
        return;
      }
      if (clickAction === 'NEXT_CARD') {
        const next = { ...state, index: (state.index + 1) % total, isFlipped: false };
        await saveWidgetFlashcardsState(next);
        renderWidget(React.createElement(FlashcardWidget, next));
        return;
      }
      if (clickAction === 'PREV_CARD') {
        const next = { ...state, index: (state.index - 1 + total) % total, isFlipped: false };
        await saveWidgetFlashcardsState(next);
        renderWidget(React.createElement(FlashcardWidget, next));
        return;
      }
    }

    renderWidget(React.createElement(FlashcardWidget, state));
  }
}

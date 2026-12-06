# Implementation Plan: Notifications, Home Screen Widgets & Tap-to-Flip Flashcards

> Note: Saved separately from `tasks/todo.md` (which tracks the Skia drawing tasks) so existing checklists are preserved.

## Overview
Three vertical feature slices for Cardly:
1. **Classic Tap-to-Flip Flashcards (`flip` mode):** Add a pure question-front / tap-to-flip-answer mode to AI Flashcards (no multiple choices, works with both newly generated and cached decks).
2. **Detailed Lockscreen & Notification Bar Alerts:** High-priority Android notification channels with `PUBLIC` lockscreen visibility showing sender name + message text for incoming messages (even when app is closed via `push_tokens`), plus smart daily **Review** and **Streak-at-Risk** reminders.
3. **Android Home Screen Widgets (`react-native-android-widget`):** A **Credits Balance** widget and a **Tap-to-Flip Cached Flashcard** widget (question front → tap to flip answer, Next card button, no multiple-choice options).

---

## Architecture Decisions
- **Tap-to-Flip mode reuses existing card schema:** Every `FlashcardMCQ` already has `question`, `correct_answer`, and `explanation`, so `'flip'` works immediately on existing cached decks without regenerating AI cards.
- **Background message push via Supabase Edge Function + `push_tokens`:** Local `Notifications.scheduleNotificationAsync` only fires when the app process is alive; a Supabase Database Webhook on `public.messages` (`INSERT`) calling a lightweight `notify-message` Edge Function guarantees lockscreen delivery when the app is closed.
- **Smart reminder cancellation:** Daily Review & Streak reminders are scheduled locally with `expo-notifications` (`AndroidNotificationVisibility.PUBLIC`) and cancelled/rescheduled for tomorrow as soon as a study session or streak check-in is completed today.
- **Android Widgets via `react-native-android-widget`:** Expo config plugin integrates cleanly with `expo prebuild` / EAS Build and GitHub Actions (`android-apk.yml`), reading lightweight JSON snapshots written to Android `SharedPreferences`.

---

## Task List

### Phase 1: Classic Tap-to-Flip Flashcards (No Code Dependencies)

- [ ] **Task 1: Add `'flip'` mode to `StudyQuestionMode` and `FlashcardSessionOverlay`**
  - **Description:** Add `'flip'` to `StudyQuestionMode` in `src/utils/flashcardSanitize.ts`, add a `Flip` option to the Study Session / Offline Deck mode selector in `src/screens/ReviewerScreen.tsx`, and implement a 3D/spring tap-to-flip card view in `src/components/FlashcardSessionOverlay.tsx` (front = question, tap card = flip to reveal `correct_answer` + `explanation`, bottom buttons = `Missed` / `Got it` feeding Retry Wrong).
  - **Acceptance criteria:**
    - [ ] Selecting `Flip` hides all multiple-choice options and typed input boxes
    - [ ] Tapping the card smoothly flips between Question (front) and Answer + Explanation (back)
    - [ ] `Got it` / `Missed` buttons advance the deck and populate `Retry Wrong` accurately
  - **Verification:** `npx expo lint && npx tsc --noEmit`; manual test on an existing cached deck and a newly generated deck
  - **Files likely touched:** `src/utils/flashcardSanitize.ts`, `src/components/FlashcardSessionOverlay.tsx`, `src/screens/ReviewerScreen.tsx`
  - **Estimated scope:** M (3 files)

### Checkpoint: Phase 1
- [ ] `npx expo lint` (0 errors) and `npx tsc --noEmit` (exit 0)
- [ ] Tap-to-Flip study session works end-to-end in portrait and landscape

---

### Phase 2: Detailed Notification Bar & Lockscreen Notifications

- [ ] **Task 2: Configure Android `PUBLIC` lockscreen notification channels & foreground/tap handlers**
  - **Description:** Create `src/utils/notifications.ts` to register Android channels (`messages`, `reminders`) with `Importance.HIGH` and `lockscreenVisibility: AndroidNotificationVisibility.PUBLIC`, and handle notification taps in `App.tsx` to deep-link directly into the matching `ChatScreen` (`conversationId`) or `HOME`.
  - **Acceptance criteria:**
    - [ ] `messages` and `reminders` channels appear in Android App Notification Settings with lockscreen content visible (`PUBLIC`)
    - [ ] Tapping a message notification opens the corresponding conversation
  - **Verification:** `npx tsc --noEmit`; inspect Android notification channel settings on device
  - **Files likely touched:** `src/utils/notifications.ts`, `App.tsx`
  - **Estimated scope:** S (2 files)

- [ ] **Task 3: Detailed Message Push Notifications (Sender Name + Message Preview)**
  - **Description:** Create `supabase/functions/notify-message/index.ts` triggered on `public.messages` `INSERT` (via Supabase Database Webhook), looking up sender's `display_name`/`username` and recipient's Expo push token(s) in `public.push_tokens`, and sending `{ title: senderName, body: messagePreview, channelId: 'messages', data: { type: 'message', conversationId, senderId } }`. Also handle foreground/realtime fallback when app is open on another tab.
  - **Acceptance criteria:**
    - [ ] Lockscreen and notification bar display the sender's name as title and actual message text (or `"Sent a folder: <name>"`) as body
    - [ ] Delivered even when the recipient app is backgrounded or killed
    - [ ] No notification sent to the sender themselves (`sender_id != recipient_id`)
  - **Verification:** Deploy `notify-message`, configure `messages` `INSERT` webhook in Supabase, send a message between two accounts with screen locked
  - **Files likely touched:** `supabase/functions/notify-message/index.ts`, `App.tsx`
  - **Estimated scope:** M (2 files + Supabase webhook)

- [ ] **Task 4: Daily Review & Streak-at-Risk Reminders**
  - **Description:** Add `syncStudyReminders({ streakCount, studiedToday, prefs })` in `src/utils/notifications.ts`, respecting `notificationPrefs.dailyReminders` from `SettingsContext`. Schedule a daily Review Reminder (e.g. 6:00 PM) and Streak-at-Risk Reminder (e.g. 8:30 PM when `streakCount > 0` and `!studiedToday`), and cancel today's reminder immediately when a study session completes.
  - **Acceptance criteria:**
    - [ ] If user has not reviewed today, Review Reminder and Streak Reminder fire on lockscreen/notification bar
    - [ ] Completing a flashcard session cancels today's pending reminders and schedules for tomorrow
    - [ ] Turning off `dailyReminders` in Settings cancels scheduled reminders
  - **Verification:** `npx tsc --noEmit`; test with a short test trigger or time advance on Android
  - **Files likely touched:** `src/utils/notifications.ts`, `src/hooks/useStreak.ts`, `src/components/FlashcardSessionOverlay.tsx`, `src/screens/SettingsScreen.tsx`
  - **Estimated scope:** M (4 files)

### Checkpoint: Phase 2
- [ ] Lockscreen displays sender name + message text when screen is off
- [ ] Streak & review reminders cancel cleanly after completing a session
- [ ] `npx expo lint` (0 errors) and `npx tsc --noEmit` (exit 0)

---

### Phase 3: Android Home Screen Widgets (Credits & Tap-to-Flip Flashcards)

- [ ] **Task 5: Install `react-native-android-widget` & shared widget state bridge**
  - **Description:** Install `react-native-android-widget`, add its Expo config plugin to `app.json` (registering `CreditsWidget` and `FlashcardWidget`), and create `src/widgets/widgetStorage.ts` to persist `{ creditsCents, dailyCapCents, isGuest }` and a flattened list of cached flashcards (`{ question, answer, deckTitle }`) into Android `SharedPreferences` whenever credits or flashcards update.
  - **Acceptance criteria:**
    - [ ] `npx expo prebuild --platform android` generates valid widget XML metadata and `AppWidgetProvider` entries
    - [ ] Credits and cached flashcards sync to widget storage after login, generation, and credit updates
  - **Verification:** `npx expo prebuild --platform android --clean` succeeds; `npx tsc --noEmit` passes
  - **Files likely touched:** `package.json`, `app.json`, `src/widgets/widgetStorage.ts`, `src/utils/credits.ts`, `src/screens/ReviewerScreen.tsx`
  - **Estimated scope:** M (5 files)

- [ ] **Task 6: Build `CreditsWidget` (Available Credits Home Widget)**
  - **Description:** Create `src/widgets/CreditsWidget.tsx` in Cardly's neobrutalist style showing available credits (`$X.XX`), daily allowance / Guest vs Logged-in badge, and a tap action that opens Cardly directly to `TOKENS` (`AI Usage`).
  - **Acceptance criteria:**
    - [ ] Widget renders cleanly on Android launcher (2×1 / 3×1) with crisp contrast
    - [ ] Reflects updated credit balance after AI generation or account switch
    - [ ] Tapping the widget opens Cardly
  - **Verification:** Build APK via EAS/GitHub Actions and pin widget on Android home screen
  - **Files likely touched:** `src/widgets/CreditsWidget.tsx`, `src/widgets/widgetTaskHandler.ts`, `index.ts`
  - **Estimated scope:** S (3 files)

- [ ] **Task 7: Build `FlashcardWidget` (Tap-to-Flip Cached Flashcard Widget)**
  - **Description:** Create `src/widgets/FlashcardWidget.tsx` displaying 1 cached flashcard at a time with **zero multiple-choice options**: shows deck title + card index (`1/15`), **Question** on front, tapping the card flips to **Answer** (`correct_answer`), plus `Prev` / `Next` buttons handled in `widgetTaskHandler.ts` without even opening the app!
  - **Acceptance criteria:**
    - [ ] Displays only Question (front) and flips to Answer (back) on tap — no A/B/C/D options
    - [ ] `Next` / `Prev` buttons cycle through cached flashcards directly on the home screen
    - [ ] Shows a friendly empty state (`"Open Cardly to cache flashcards"`) when no cards are cached yet
  - **Verification:** Build APK (`preview-arm64`), add Flashcard widget to Android home screen, tap to flip and cycle cards
  - **Files likely touched:** `src/widgets/FlashcardWidget.tsx`, `src/widgets/widgetTaskHandler.ts`
  - **Estimated scope:** M (2 files)

### Checkpoint: Complete
- [ ] `npx expo lint` (0 errors) and `npx tsc --noEmit` (exit 0)
- [ ] `node tests/creditAndSync.test.mjs` passes
- [ ] Split `arm64-v8a` / `armeabi-v7a` APK builds cleanly with widgets & notifications working on device

---

## Risks and Mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| Android widgets require native build (not supported in Expo Go) | High | Test using `preview-arm64` EAS build or GitHub Actions APK |
| `SharedPreferences` size limit if user caches thousands of flashcards | Med | Cap widget deck snapshot to e.g. 50–100 recent cards |
| Expo Push notifications require physical device + FCM/Google Services config | High | `google-services.json` is already configured; verify `push_tokens` registration on real Android device |
| Android 12+ exact alarm restrictions for scheduled reminders | Low | Use standard `expo-notifications` daily calendar triggers (no `SCHEDULE_EXACT_ALARM` permission needed) |

## Open Questions
1. Do you want **Classic Tap-to-Flip (`flip`)** to be the **default** study mode for AI Flashcards, or an option alongside MCQ / Identification / Fill Blank?
2. Should the **Widget Flashcards** cycle through **all** cached decks on the account or let you pick a specific folder/deck?

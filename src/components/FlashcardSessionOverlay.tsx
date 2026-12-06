import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  StyleSheet, View, Text, Modal, Pressable, StatusBar, ScrollView
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSettings, ThemePalette } from '../context/SettingsContext';
import { NeoAlert, NeoAlertButton } from './NeoAlert';
import { sanitizeFlashcards } from '../utils/flashcardSanitize';
import type { FlashcardMCQ } from '../utils/flashcardSanitize';

// Each card gets a colour pair: [outer frame, inner face]
const CARD_PALETTES: [string, string][] = [
  ['#7B61FF', '#FFE156'], // purple + yellow
  ['#FF6B6B', '#FFFDF9'], // red + cream
  ['#4ECDC4', '#FFF'],    // teal + white
  ['#FF8FAB', '#E6E6FA'], // pink + lavender
  ['#6BCB77', '#FFF9C4'], // green + pale yellow
  ['#4D96FF', '#FFF'],    // blue + white
  ['#FF9F43', '#FFF'],    // orange + white
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

// Sentinel so a timed-out card can be told apart from a real wrong answer.
export const FLASHCARD_TIMEOUT = '__TIMEOUT__';

const GREEN = '#6BCB77';
const LIME = '#B8E986';
const PINK = '#FF6B8B';
const RED = '#FF3B30';

interface FlashcardSessionProps {
  visible: boolean;
  flashcards: FlashcardMCQ[];
  fcTimerSecs: number;
  fcSessionTimerMins?: number;
  fcSkipEnabled: boolean;
  pomoReviewMins?: number;
  pomoRestMins?: number;
  onClose: () => void;
}

const shuffled = <T,>(items: T[]): T[] => [...items].sort(() => Math.random() - 0.5);

// ─────────────────────────────────────────────────────────────────────────────
// One play-through. Mounted fresh for every session (and re-mounted by the
// parent when the player taps Restart), so nothing here needs a "reset"
// effect — state is simply created with the run.
// ─────────────────────────────────────────────────────────────────────────────
interface RunProps {
  deck: FlashcardMCQ[];
  fcTimerSecs: number;
  fcSessionTimerMins?: number;
  fcSkipEnabled: boolean;
  theme: ThemePalette;
  onClose: () => void;
  onRestart: () => void;
}

const FlashcardRun: React.FC<RunProps> = ({
  deck, fcTimerSecs, fcSessionTimerMins, fcSkipEnabled, theme, onClose, onRestart
}) => {
  const [queue, setQueue] = useState<FlashcardMCQ[]>(() => shuffled(deck));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [cardTimeLeft, setCardTimeLeft] = useState(fcTimerSecs);
  const [sessionTimeLeft, setSessionTimeLeft] = useState(fcSessionTimerMins ? fcSessionTimerMins * 60 : 0);
  const [isDone, setIsDone] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  // Cards deferred since the last answer. Bounds skipping: once every
  // remaining card has been deferred once there is nothing new to show.
  const [deferredCount, setDeferredCount] = useState(0);
  const [neoAlertState, setNeoAlertState] = useState<{ title: string; message: string; buttons?: NeoAlertButton[] } | null>(null);

  // Auto-advance after a correct answer. Written only from handlers, never
  // during render, and cleared on unmount so a late tick can't set state on a
  // dead modal.
  const advanceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (advanceRef.current) clearTimeout(advanceRef.current);
  }, []);

  const total = queue.length;
  const currentCard = queue[currentIndex];
  const isRevealed = selectedAnswer !== null;
  const isCorrect = isRevealed && !!currentCard && selectedAnswer === currentCard.correct_answer;
  const isTimeout = selectedAnswer === FLASHCARD_TIMEOUT;
  const [outerColor, innerColor] = CARD_PALETTES[currentIndex % CARD_PALETTES.length];

  // ── Timers ──────────────────────────────────────────────
  // Both are plain countdowns; the timeout side effect happens inside the
  // tick callback, never synchronously in the effect body.
  useEffect(() => {
    if (isDone || isRevealed || total === 0 || fcTimerSecs <= 0) return;
    const t = setTimeout(() => {
      if (cardTimeLeft <= 1) {
        setCardTimeLeft(0);
        setWrongCount(c => c + 1);
        setSelectedAnswer(FLASHCARD_TIMEOUT);
      } else {
        setCardTimeLeft(p => p - 1);
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [isDone, isRevealed, total, currentIndex, fcTimerSecs, cardTimeLeft]);

  useEffect(() => {
    if (isDone || total === 0 || !(fcSessionTimerMins && fcSessionTimerMins > 0)) return;
    const t = setTimeout(() => {
      if (sessionTimeLeft <= 1) {
        setSessionTimeLeft(0);
        setIsDone(true);
      } else {
        setSessionTimeLeft(p => p - 1);
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [isDone, total, fcSessionTimerMins, sessionTimeLeft]);

  // ── Actions ─────────────────────────────────────────────
  const nextCard = (isSkip: boolean) => {
    if (advanceRef.current) {
      clearTimeout(advanceRef.current);
      advanceRef.current = null;
    }
    setSelectedAnswer(null);
    setCardTimeLeft(fcTimerSecs);

    if (isSkip && fcSkipEnabled) {
      const remaining = total - currentIndex;
      // Skipping the last remaining card (or every card in the deck, once
      // each) has to end the session — rotating the deck onto itself left
      // Skip doing nothing forever.
      if (deferredCount + 1 >= remaining) {
        setIsDone(true);
        return;
      }
      setDeferredCount(c => c + 1);
      setQueue(q => {
        const n = [...q];
        const [card] = n.splice(currentIndex, 1);
        n.push(card);
        return n;
      });
      return;
    }

    setDeferredCount(0);
    if (currentIndex + 1 >= total) {
      setIsDone(true);
    } else {
      setCurrentIndex(i => i + 1);
    }
  };

  const handleAnswer = (option: string) => {
    if (selectedAnswer || !currentCard) return;
    setSelectedAnswer(option);
    if (option === currentCard.correct_answer) {
      setCorrectCount(c => c + 1);
      // Right answers need no reading time — keep the rhythm going.
      advanceRef.current = setTimeout(() => nextCard(false), 1100);
    } else {
      // Wrong answers stay put: the correct option and the reason are shown,
      // and the reader decides when to move on.
      setWrongCount(c => c + 1);
    }
  };

  const handleSkip = () => {
    if (selectedAnswer) return;
    nextCard(true);
  };

  const handleCloseReq = () => {
    if (isDone) { onClose(); return; }
    setNeoAlertState({
      title: 'Quit Session?',
      message: 'Are you sure you want to quit? Your progress will be lost.',
      buttons: [
        { text: 'Cancel', onPress: () => setNeoAlertState(null) },
        { text: 'Quit', style: 'destructive', onPress: () => { setNeoAlertState(null); onClose(); } }
      ]
    });
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  // ── Session complete ────────────────────────────────────
  if (isDone || !currentCard) {
    const pct = total > 0 ? Math.round((correctCount / total) * 100) : 0;
    return (
      <Modal visible animationType="fade" transparent={false} onRequestClose={onClose}>
        <StatusBar hidden />
        <View style={[styles.screen, { backgroundColor: theme.primary }]}>
          <View style={[styles.topBar, { backgroundColor: GREEN, borderColor: theme.border }]}>
            <View style={[styles.statBadge, { borderColor: theme.border }]}>
              <Text style={styles.statText}>✅ {correctCount}/{total}</Text>
            </View>
            <Text style={styles.doneTitle}>DONE!</Text>
            <View style={[styles.statBadge, { borderColor: theme.border }]}>
              <Text style={styles.statText}>❌ {wrongCount}/{total}</Text>
            </View>
          </View>

          <View style={styles.cardWrapper}>
            <View style={[styles.cardOuter, { backgroundColor: GREEN, borderColor: theme.border }]}>
              <View style={[styles.cardInner, { backgroundColor: '#FFF9C4', borderColor: theme.border, minHeight: 240 }]}>
                <Feather name="award" size={58} color="#000" style={styles.awardIcon} />
                <Text style={styles.questionText}>Session Complete!</Text>
                <Text style={styles.doneBody}>
                  {pct}% right{'\n'}{correctCount} correct · {wrongCount} wrong out of {total}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.choicesRow}>
            <View style={styles.choicesRowItem}>
              <Pressable
                style={({ pressed }) => [styles.choiceBtn, { backgroundColor: '#B19BFF', borderColor: theme.border }, pressed && styles.pressed]}
                onPress={onRestart}
                accessibilityRole="button"
              >
                <Feather name="rotate-ccw" size={16} color="#000" />
                <Text style={[styles.choiceText, styles.choiceTextSpaced]}>Restart</Text>
              </Pressable>
            </View>
            <View style={styles.choicesRowItem}>
              <Pressable
                style={({ pressed }) => [styles.choiceBtn, { backgroundColor: '#FFE9A6', borderColor: theme.border }, pressed && styles.pressed]}
                onPress={onClose}
                accessibilityRole="button"
              >
                <Feather name="arrow-left" size={16} color="#000" />
                <Text style={[styles.choiceText, styles.choiceTextSpaced]}>Back</Text>
              </Pressable>
            </View>
          </View>

          <NeoAlert visible={neoAlertState !== null} title={neoAlertState?.title || ''} message={neoAlertState?.message || ''} buttons={neoAlertState?.buttons} onDismiss={() => setNeoAlertState(null)} />
        </View>
      </Modal>
    );
  }

  // ── Active card ─────────────────────────────────────────
  const progressPct = total > 0 ? (currentIndex / total) * 100 : 0;
  const timerPct = fcTimerSecs > 0 ? (Math.max(0, cardTimeLeft) / fcTimerSecs) * 100 : 0;
  const isLastCard = currentIndex + 1 >= total;
  const timerIsUrgent = cardTimeLeft <= 3 && !isRevealed;

  const optionState = (option: string): 'idle' | 'correct' | 'wrong' | 'muted' => {
    if (!isRevealed) return 'idle';
    if (option === currentCard.correct_answer) return 'correct';
    if (option === selectedAnswer) return 'wrong';
    return 'muted';
  };

  const optionSurface: Record<string, string> = {
    idle: '#FFFFFF',
    correct: LIME,
    wrong: PINK,
    muted: '#EDEDED',
  };
  const optionInk: Record<string, string> = {
    idle: theme.text,
    correct: '#000',
    wrong: '#FFFFFF',
    muted: '#8A8A8A',
  };

  return (
    <Modal visible animationType="fade" transparent={false} onRequestClose={handleCloseReq}>
      <StatusBar hidden />
      <View style={[styles.screen, { backgroundColor: theme.primary }]}>

        {/* ── Stats bar ─────────────────────────────────── */}
        <View style={[styles.topBar, { backgroundColor: outerColor, borderColor: theme.border }]}>
          <View style={[styles.statBadge, { borderColor: theme.border }]}>
            <Text style={styles.statText}>{Math.min(currentIndex + 1, total)}/{total}</Text>
          </View>

          <View style={styles.timerGroup}>
            {(fcSessionTimerMins || 0) > 0 && (
              <View style={[styles.statBadge, { borderColor: theme.border, backgroundColor: sessionTimeLeft <= 60 ? RED : 'rgba(255,255,255,0.9)' }]}>
                <Feather name="clock" size={13} color={sessionTimeLeft <= 60 ? '#FFF' : '#000'} />
                <Text style={[styles.statText, styles.statTextTight, { color: sessionTimeLeft <= 60 ? '#FFF' : '#000' }]}>
                  {formatTime(sessionTimeLeft)}
                </Text>
              </View>
            )}
            {fcTimerSecs > 0 && (
              <View style={[styles.statBadge, { borderColor: theme.border, backgroundColor: timerIsUrgent ? RED : 'rgba(255,255,255,0.9)' }]}>
                <Feather name="zap" size={13} color={timerIsUrgent ? '#FFF' : '#000'} />
                <Text style={[styles.statText, styles.statTextTight, { color: timerIsUrgent ? '#FFF' : '#000' }]}>
                  {cardTimeLeft}s
                </Text>
              </View>
            )}
          </View>

          <Pressable
            onPress={handleCloseReq}
            style={[styles.statBadge, { borderColor: theme.border }]}
            accessibilityRole="button"
            accessibilityLabel="Quit session"
          >
            <Feather name="x" size={16} color="#000" />
          </Pressable>
        </View>

        {/* ── Session progress ──────────────────────────── */}
        <View style={[styles.progressTrack, { borderColor: theme.border }]}>
          <View style={[styles.progressFill, { width: `${progressPct}%` as `${number}%`, backgroundColor: outerColor }]} />
        </View>

        {/* ── Card timer ────────────────────────────────── */}
        {fcTimerSecs > 0 && !isRevealed && (
          <View style={[styles.timerTrack, { borderColor: theme.border }]}>
            <View style={[styles.timerFill, { width: `${timerPct}%` as `${number}%`, backgroundColor: timerIsUrgent ? RED : GREEN }]} />
          </View>
        )}

        <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          {/* ── Question ────────────────────────────────── */}
          <View style={styles.cardWrapper}>
            <View style={[styles.cardOuter, { backgroundColor: outerColor, borderColor: theme.border }]}>
              <View style={[styles.cardInner, { backgroundColor: innerColor, borderColor: theme.border }]}>
                <View style={[styles.cardTag, { borderColor: theme.border }]}>
                  <Text style={styles.cardTagText}>QUESTION {Math.min(currentIndex + 1, total)}</Text>
                </View>
                <Text style={styles.questionText} accessibilityRole="header">{currentCard.question}</Text>
              </View>
            </View>
          </View>

          {/* ── Options ─────────────────────────────────── */}
          <View style={styles.optionsList}>
            {currentCard.options.map((option, idx) => {
              const state = optionState(option);
              const letter = OPTION_LETTERS[idx] || String(idx + 1);
              const suffix =
                state === 'correct' ? '. Correct answer' :
                state === 'wrong' ? '. Your answer, incorrect' : '';
              return (
                <Pressable
                  key={option}
                  onPress={() => handleAnswer(option)}
                  disabled={isRevealed}
                  accessibilityRole="button"
                  accessibilityLabel={`Option ${letter}. ${option}${suffix}`}
                  accessibilityState={{ disabled: isRevealed }}
                  style={({ pressed }) => [
                    styles.optionBtn,
                    { backgroundColor: optionSurface[state], borderColor: theme.border },
                    pressed && !isRevealed && styles.pressed,
                  ]}
                >
                  <View style={[styles.optionBadge, { borderColor: theme.border }]}>
                    <Text style={styles.optionBadgeText}>{letter}</Text>
                  </View>
                  <Text style={[styles.optionText, { color: optionInk[state] }]}>{option}</Text>
                  {state === 'correct' && <Feather name="check" size={20} color="#000" />}
                  {state === 'wrong' && <Feather name="x" size={20} color="#FFF" />}
                </Pressable>
              );
            })}
          </View>

          {/* ── Answer ──────────────────────────────────── */}
          {isRevealed && (
            <View style={[styles.revealPanel, { borderColor: theme.border, backgroundColor: isCorrect ? '#EAF9E4' : '#FFE9EE' }]}>
              <View style={styles.revealHead}>
                <Feather name={isCorrect ? 'check-circle' : isTimeout ? 'clock' : 'x-circle'} size={18} color="#000" />
                <Text style={styles.revealHeadText}>
                  {isCorrect ? 'Correct' : isTimeout ? "Time's up" : 'Not quite'}
                </Text>
              </View>

              <Text style={styles.revealLabel}>CORRECT ANSWER</Text>
              <Text style={styles.revealAnswer} accessibilityLiveRegion="polite">{currentCard.correct_answer}</Text>

              {!!currentCard.explanation && (
                <>
                  <Text style={styles.revealLabel}>WHY</Text>
                  <Text style={styles.revealWhy}>{currentCard.explanation}</Text>
                </>
              )}
            </View>
          )}
        </ScrollView>

        {/* ── Bottom bar ────────────────────────────────── */}
        <View style={styles.bottomBar}>
          {isRevealed ? (
            <Pressable
              style={({ pressed }) => [styles.bottomBtn, { backgroundColor: GREEN, borderColor: theme.border }, pressed && styles.pressed]}
              onPress={() => nextCard(false)}
              accessibilityRole="button"
            >
              <Text style={styles.bottomBtnTextDark}>{isLastCard ? 'Finish' : 'Next card'}</Text>
              <Feather name={isLastCard ? 'flag' : 'arrow-right'} size={18} color="#000" style={styles.bottomBtnIcon} />
            </Pressable>
          ) : fcSkipEnabled ? (
            <Pressable
              style={({ pressed }) => [styles.bottomBtn, { backgroundColor: PINK, borderColor: theme.border }, pressed && styles.pressed]}
              onPress={handleSkip}
              accessibilityRole="button"
            >
              <Text style={styles.bottomBtnText}>Skip for later</Text>
              <Feather name="corner-down-right" size={18} color="#FFF" style={styles.bottomBtnIcon} />
            </Pressable>
          ) : (
            <Pressable
              style={({ pressed }) => [styles.bottomBtn, { backgroundColor: PINK, borderColor: theme.border }, pressed && styles.pressed]}
              onPress={handleCloseReq}
              accessibilityRole="button"
            >
              <Text style={styles.bottomBtnText}>Quit Session</Text>
              <Feather name="x" size={18} color="#FFF" style={styles.bottomBtnIcon} />
            </Pressable>
          )}
        </View>

      </View>

      <NeoAlert
        visible={neoAlertState !== null}
        title={neoAlertState?.title || 'Alert'}
        message={neoAlertState?.message || ''}
        buttons={neoAlertState?.buttons}
        onDismiss={() => setNeoAlertState(null)}
      />
    </Modal>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Entry point: cleans the cards, then hands a fresh play-through to FlashcardRun.
// Returning null when hidden means the run unmounts on close, so every session
// starts from a clean slate without any reset plumbing.
// ─────────────────────────────────────────────────────────────────────────────
export const FlashcardSessionOverlay: React.FC<FlashcardSessionProps> = ({
  visible, flashcards, fcTimerSecs, fcSessionTimerMins, fcSkipEnabled, onClose
}) => {
  const { currentTheme: theme } = useSettings();
  const deck = useMemo(() => sanitizeFlashcards(flashcards), [flashcards]);
  const [runId, setRunId] = useState(0);

  if (!visible) return null;

  if (deck.length === 0) {
    return (
      <Modal visible animationType="fade" transparent={false} onRequestClose={onClose}>
        <StatusBar hidden />
        <View style={[styles.screen, { backgroundColor: theme.primary }]}>
          <View style={styles.emptyState}>
            <View style={[styles.emptyIcon, { borderColor: theme.border }]}>
              <Feather name="alert-triangle" size={30} color="#000" />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>No usable cards</Text>
            <Text style={[styles.emptyBody, { color: theme.textSecondary }]}>
              {flashcards.length > 0
                ? `All ${flashcards.length} card${flashcards.length === 1 ? '' : 's'} were missing a question, an answer, or usable answer options.`
                : 'There were no cards to study.'}
              {'\n\n'}Generate a fresh set, or clear the offline cache and try again.
            </Text>
          </View>
          <View style={styles.bottomBar}>
            <Pressable
              style={({ pressed }) => [styles.bottomBtn, { backgroundColor: GREEN, borderColor: theme.border }, pressed && styles.pressed]}
              onPress={onClose}
              accessibilityRole="button"
            >
              <Text style={styles.bottomBtnTextDark}>Close</Text>
              <Feather name="x" size={18} color="#000" style={styles.bottomBtnIcon} />
            </Pressable>
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <FlashcardRun
      key={runId}
      deck={deck}
      fcTimerSecs={fcTimerSecs}
      fcSessionTimerMins={fcSessionTimerMins}
      fcSkipEnabled={fcSkipEnabled}
      theme={theme}
      onClose={onClose}
      onRestart={() => setRunId(n => n + 1)}
    />
  );
};

// NOTE ON LAYOUT: there are deliberately no percentage *heights* in this file.
// A percentage height only resolves against a parent with a definite height,
// and this screen lives inside a ScrollView whose vertical axis is unbounded —
// that is exactly what made one of the old answer layouts slab out to the full
// viewport height and push the remaining options off-screen.
const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 26,
    paddingBottom: 18,
  },

  // ── Stats bar ──
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 3,
  },
  timerGroup: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  statBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 2,
  },
  statText: { fontWeight: '900', fontSize: 14, color: '#000' },
  statTextTight: { marginLeft: 4 },
  doneTitle: { fontWeight: '900', fontSize: 18, color: '#FFF', letterSpacing: 1 },

  // ── Bars ──
  progressTrack: {
    height: 14,
    borderRadius: 999,
    borderWidth: 3,
    backgroundColor: '#FFF',
    marginTop: 12,
    overflow: 'hidden',
  },
  progressFill: { height: 8, borderRadius: 999 },
  timerTrack: {
    height: 10,
    borderRadius: 999,
    borderWidth: 2,
    backgroundColor: '#FFF',
    marginTop: 8,
    overflow: 'hidden',
  },
  timerFill: { height: 6, borderRadius: 999 },

  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 16 },

  // ── Card ──
  cardWrapper: { marginTop: 16 },
  cardOuter: { borderRadius: 24, padding: 12, borderWidth: 4 },
  cardInner: {
    borderRadius: 18,
    padding: 26,
    paddingTop: 42,
    minHeight: 190,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
  },
  cardTag: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: '#FFF',
    borderWidth: 2,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  cardTagText: { fontSize: 10, fontWeight: '900', letterSpacing: 1, color: '#000' },
  questionText: {
    fontSize: 21,
    fontWeight: '900',
    color: '#000',
    textAlign: 'center',
    lineHeight: 30,
  },
  awardIcon: { marginBottom: 14 },

  // ── Options ──
  optionsList: { marginTop: 18, gap: 12 },
  optionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 3,
    borderBottomWidth: 6,
    borderRightWidth: 6,
    paddingVertical: 14,
    paddingHorizontal: 14,
    minHeight: 64,
  },
  optionBadge: {
    width: 26,
    height: 26,
    borderRadius: 9,
    borderWidth: 2,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionBadgeText: { fontSize: 12, fontWeight: '900', color: '#000' },
  optionText: { flex: 1, fontSize: 15, fontWeight: '800', color: '#000', lineHeight: 21 },

  // ── Answer ──
  revealPanel: {
    marginTop: 16,
    borderRadius: 18,
    borderWidth: 3,
    padding: 16,
  },
  revealHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  revealHeadText: { fontSize: 16, fontWeight: '900', color: '#000' },
  revealLabel: { fontSize: 10, fontWeight: '900', letterSpacing: 1, color: '#555', marginBottom: 4 },
  revealAnswer: { fontSize: 15, fontWeight: '900', color: '#000', marginBottom: 12, lineHeight: 21 },
  revealWhy: { fontSize: 14, fontWeight: '600', color: '#333', lineHeight: 20 },

  // ── Empty deck ──
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  emptyIcon: {
    width: 60,
    height: 60,
    borderRadius: 18,
    borderWidth: 3,
    backgroundColor: '#FFE9A6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  emptyTitle: { fontSize: 22, fontWeight: '900', marginBottom: 10, textAlign: 'center' },
  emptyBody: { fontSize: 15, fontWeight: '600', textAlign: 'center', lineHeight: 22 },

  // ── Session complete ──
  doneBody: {
    marginTop: 14,
    fontSize: 15,
    fontWeight: '700',
    color: '#333',
    textAlign: 'center',
    lineHeight: 24,
  },
  choicesRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
  choicesRowItem: { width: '48%' },
  choiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 3,
    borderBottomWidth: 6,
    borderRightWidth: 6,
    paddingVertical: 16,
    minHeight: 56,
  },
  choiceText: { fontSize: 15, fontWeight: '900', color: '#000' },
  choiceTextSpaced: { marginLeft: 6 },

  // ── Bottom bar ──
  bottomBar: { paddingTop: 10 },
  bottomBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 3,
    borderBottomWidth: 6,
    borderRightWidth: 6,
    paddingVertical: 18,
    width: '100%',
  },
  bottomBtnText: { fontSize: 17, fontWeight: '900', color: '#FFF' },
  bottomBtnTextDark: { fontSize: 17, fontWeight: '900', color: '#000' },
  bottomBtnIcon: { marginLeft: 8 },
  pressed: { transform: [{ translateX: 3 }, { translateY: 3 }] },
});

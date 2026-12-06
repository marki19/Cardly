import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  StyleSheet, View, Text, Modal, Pressable, StatusBar, ScrollView,
  useWindowDimensions, Animated, PanResponder, Platform, TextInput, KeyboardAvoidingView,
} from 'react-native';
import * as NavigationBar from 'expo-navigation-bar';
import { Feather } from '@expo/vector-icons';
import { useSettings, ThemePalette } from '../context/SettingsContext';
import { NeoAlert, NeoAlertButton } from './NeoAlert';
import { sanitizeFlashcards, isTypedAnswerCorrect } from '../utils/flashcardSanitize';
import type { FlashcardMCQ, StudyQuestionMode } from '../utils/flashcardSanitize';
import { markStudiedTodayAndRefreshReminders } from '../utils/notifications';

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
  studyMode?: StudyQuestionMode;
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
  studyMode?: StudyQuestionMode;
  fcTimerSecs: number;
  fcSessionTimerMins?: number;
  fcSkipEnabled: boolean;
  theme: ThemePalette;
  onClose: () => void;
  onRestart: () => void;
}

const FlashcardRun: React.FC<RunProps> = ({
  deck, studyMode = 'mcq', fcTimerSecs, fcSessionTimerMins, fcSkipEnabled, theme, onClose, onRestart
}) => {
  const [queue, setQueue] = useState<FlashcardMCQ[]>(() => {
    const mixed = shuffled(deck);
    if (studyMode === 'mixed' && mixed.every((c) => !c.type || c.type === 'mcq')) {
      return mixed.map((c, idx) => ({
        ...c,
        type: idx % 2 === 1 ? 'identification' : 'mcq',
      }));
    }
    return mixed;
  });
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [typedInput, setTypedInput] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [overriddenCorrect, setOverriddenCorrect] = useState(false);
  const [isFlipped, setIsFlipped] = useState(false);
  const [flipAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.spring(flipAnim, {
      toValue: isFlipped ? 1 : 0,
      friction: 8,
      tension: 65,
      useNativeDriver: true,
    }).start();
  }, [isFlipped, flipAnim]);
  const [cardTimeLeft, setCardTimeLeft] = useState(fcTimerSecs);
  const [sessionTimeLeft, setSessionTimeLeft] = useState(fcSessionTimerMins ? fcSessionTimerMins * 60 : 0);
  const [isDone, setIsDone] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  const [answerHistory, setAnswerHistory] = useState<{ card: FlashcardMCQ; userAnswer: string; isCorrect: boolean }[]>([]);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'wrong'>('all');
  // Cards deferred since the last answer. Bounds skipping: once every
  // remaining card has been deferred once there is nothing new to show.
  const [deferredCount, setDeferredCount] = useState(0);
  const [neoAlertState, setNeoAlertState] = useState<{ title: string; message: string; buttons?: NeoAlertButton[] } | null>(null);

  const { notificationPrefs } = useSettings();
  const hasMarkedStudiedRef = useRef(false);
  useEffect(() => {
    if (!hasMarkedStudiedRef.current && (correctCount + wrongCount > 0 || isDone)) {
      hasMarkedStudiedRef.current = true;
      void markStudiedTodayAndRefreshReminders(0, notificationPrefs.dailyReminders);
    }
  }, [correctCount, wrongCount, isDone, notificationPrefs.dailyReminders]);

  // Auto-advance after a correct answer. Written only from handlers, never
  // during render, and cleared on unmount so a late tick can't set state on a
  // dead modal.
  const advanceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (advanceRef.current) clearTimeout(advanceRef.current);
  }, []);

  const total = queue.length;
  const currentCard = queue[currentIndex];
  const isFlipCard = studyMode === 'flip';
  const isTypedCard = !isFlipCard && Boolean(
    currentCard &&
      (currentCard.type === 'identification' ||
        currentCard.type === 'fill_blank' ||
        studyMode === 'identification' ||
        studyMode === 'fill_blank' ||
        !currentCard.options ||
        currentCard.options.length < 2)
  );
  const isRevealed = selectedAnswer !== null;
  const isTimeout = selectedAnswer === FLASHCARD_TIMEOUT;
  const isCorrect =
    isRevealed &&
    !isTimeout &&
    !!currentCard &&
    (overriddenCorrect ||
      (isTypedCard
        ? isTypedAnswerCorrect(selectedAnswer, currentCard)
        : selectedAnswer === currentCard.correct_answer));
  const [outerColor, innerColor] = CARD_PALETTES[currentIndex % CARD_PALETTES.length];

  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const dimsRef = useRef({ width, height });

  const fabOffsetRef = useRef({ x: 0, y: 0 });
  const [fabPan] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const fabActionRef = useRef<() => void>(() => {});
  const isDraggingRef = useRef(false);

  const [fabPanHandlers, setFabPanHandlers] = useState<Partial<ReturnType<typeof PanResponder.create>['panHandlers']>>({});

  useEffect(() => {
    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        isDraggingRef.current = false;
        fabPan.setOffset({ x: fabOffsetRef.current.x, y: fabOffsetRef.current.y });
        fabPan.setValue({ x: 0, y: 0 });
      },
      onPanResponderMove: (_, gesture) => {
        if (Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6) {
          isDraggingRef.current = true;
        }
        fabPan.setValue({ x: gesture.dx, y: gesture.dy });
      },
      onPanResponderRelease: (_, gesture) => {
        fabPan.flattenOffset();
        const { width: w, height: h } = dimsRef.current;
        const nextX = Math.max(-(w - 150), Math.min(8, fabOffsetRef.current.x + gesture.dx));
        const nextY = Math.max(-(h - 140), Math.min(8, fabOffsetRef.current.y + gesture.dy));
        fabOffsetRef.current = { x: nextX, y: nextY };
        fabPan.setValue({ x: nextX, y: nextY });
        if (!isDraggingRef.current) {
          fabActionRef.current();
        }
      },
    });
    setFabPanHandlers(responder.panHandlers);
  }, [fabPan]);

  useEffect(() => {
    dimsRef.current = { width, height };
  }, [width, height]);

  const hintText = useMemo(() => {
    const ans = (currentCard?.correct_answer || '').trim();
    if (!ans) return '';
    const letterCount = ans.replace(/\s+/g, '').length;
    return `${letterCount} chars · starts with "${ans[0].toUpperCase()}"`;
  }, [currentCard?.correct_answer]);

  // ── Timers ──────────────────────────────────────────────
  // Both are plain countdowns; the timeout side effect happens inside the
  // tick callback, never synchronously in the effect body.
  useEffect(() => {
    if (isDone || isRevealed || (isFlipCard && isFlipped) || total === 0 || fcTimerSecs <= 0) return;
    const t = setTimeout(() => {
      if (cardTimeLeft <= 1) {
        setCardTimeLeft(0);
        if (isFlipCard) {
          setIsFlipped(true);
        } else {
          setWrongCount(c => c + 1);
          setSelectedAnswer(FLASHCARD_TIMEOUT);
        }
      } else {
        setCardTimeLeft(p => p - 1);
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [isDone, isRevealed, isFlipCard, isFlipped, total, currentIndex, fcTimerSecs, cardTimeLeft]);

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
    setTypedInput('');
    setShowHint(false);
    setOverriddenCorrect(false);
    flipAnim.stopAnimation();
    flipAnim.setValue(0);
    setIsFlipped(false);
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
    const right = option === currentCard.correct_answer;
    setAnswerHistory(prev => [...prev, { card: currentCard, userAnswer: option, isCorrect: right }]);
    if (right) {
      setCorrectCount(c => c + 1);
      // Right answers need no reading time — keep the rhythm going.
      advanceRef.current = setTimeout(() => nextCard(false), 1100);
    } else {
      // Wrong answers stay put: the correct option and the reason are shown,
      // and the reader decides when to move on.
      setWrongCount(c => c + 1);
    }
  };

  const handleTypedSubmit = () => {
    if (selectedAnswer || !currentCard) return;
    const trimmed = typedInput.trim();
    if (!trimmed) return;
    setSelectedAnswer(trimmed);
    const right = isTypedAnswerCorrect(trimmed, currentCard);
    setAnswerHistory(prev => [...prev, { card: currentCard, userAnswer: trimmed, isCorrect: right }]);
    if (right) {
      setCorrectCount(c => c + 1);
      advanceRef.current = setTimeout(() => nextCard(false), 1100);
    } else {
      setWrongCount(c => c + 1);
    }
  };

  const handleSelfOverride = () => {
    if (!isRevealed || isCorrect || isTimeout) return;
    setOverriddenCorrect(true);
    setWrongCount(c => Math.max(0, c - 1));
    setCorrectCount(c => c + 1);
    setAnswerHistory(prev =>
      prev.map((item, idx) => (idx === prev.length - 1 ? { ...item, isCorrect: true } : item))
    );
  };

  const handleRetryWrong = () => {
    const missedCards = answerHistory.filter(h => !h.isCorrect).map(h => h.card);
    if (missedCards.length === 0) return;
    setQueue(shuffled(missedCards));
    setCurrentIndex(0);
    setSelectedAnswer(null);
    setTypedInput('');
    setShowHint(false);
    setOverriddenCorrect(false);
    flipAnim.stopAnimation();
    flipAnim.setValue(0);
    setIsFlipped(false);
    setCorrectCount(0);
    setWrongCount(0);
    setAnswerHistory([]);
    setDeferredCount(0);
    setCardTimeLeft(fcTimerSecs);
    setIsDone(false);
  };

  const handleFlipGrade = (gotIt: boolean) => {
    if (!currentCard) return;
    setAnswerHistory(prev => [
      ...prev,
      {
        card: currentCard,
        userAnswer: gotIt ? currentCard.correct_answer : 'Missed',
        isCorrect: gotIt,
      },
    ]);
    if (gotIt) {
      setCorrectCount(c => c + 1);
    } else {
      setWrongCount(c => c + 1);
    }
    nextCard(false);
  };

  const handleSkip = () => {
    if (selectedAnswer) return;
    nextCard(true);
  };

  const handleCloseReq = () => {
    if (isDone) { onClose(); return; }
    const answered = correctCount + wrongCount;
    setNeoAlertState({
      title: 'Quit Session?',
      message: answered > 0
        ? `You answered ${answered} of ${total} cards. Quit and view your score summary?`
        : 'Are you sure you want to quit? Your progress will be lost.',
      buttons: [
        { text: 'Cancel', onPress: () => setNeoAlertState(null) },
        {
          text: answered > 0 ? 'View Score' : 'Quit',
          style: 'destructive',
          onPress: () => {
            setNeoAlertState(null);
            if (answered > 0) {
              if (advanceRef.current) {
                clearTimeout(advanceRef.current);
                advanceRef.current = null;
              }
              setIsDone(true);
            } else {
              onClose();
            }
          },
        },
      ],
    });
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  useEffect(() => {
    fabActionRef.current = () => {
      if (isRevealed) {
        nextCard(false);
      } else if (fcSkipEnabled) {
        handleSkip();
      } else {
        handleCloseReq();
      }
    };
  });

  // ── Session complete ────────────────────────────────────
  if (isDone || !currentCard) {
    const answeredCount = correctCount + wrongCount;
    const denom = answeredCount > 0 ? answeredCount : total;
    const pct = denom > 0 ? Math.round((correctCount / denom) * 100) : 0;
    const unansweredCount = Math.max(0, total - answeredCount);
    const gradeLabel = pct >= 90 ? 'Mastered!' : pct >= 70 ? 'Great Focus!' : pct >= 50 ? 'Keep Going!' : 'Needs Review';
    const filteredHistory = reviewFilter === 'wrong'
      ? answerHistory.filter(h => !h.isCorrect)
      : answerHistory;

    const summaryHeroAndActions = (
      <>
        {/* Hero Accuracy Card */}
        <View style={[styles.cardWrapper, isLandscape && { marginTop: 0 }]}>
          <View style={[styles.cardOuter, { backgroundColor: '#FFF9C4', borderColor: theme.border, padding: isLandscape ? 12 : 16, borderRadius: 18 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <View>
                <Text style={{ fontSize: isLandscape ? 30 : 38, fontWeight: '900', color: '#000', lineHeight: isLandscape ? 34 : 42 }}>{pct}%</Text>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#444' }}>
                  {correctCount} of {answeredCount} answered correctly
                </Text>
              </View>
              <View style={{ backgroundColor: pct >= 70 ? '#C1FF9B' : '#FFE9A6', borderWidth: 2.5, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                <Text style={{ fontSize: 11, fontWeight: '900', color: '#000' }}>{gradeLabel}</Text>
              </View>
            </View>

            {/* Correct / Wrong Ratio Bar */}
            <View style={{ height: 10, borderRadius: 999, borderWidth: 2, borderColor: theme.border, backgroundColor: '#FF9EBB', overflow: 'hidden', flexDirection: 'row' }}>
              <View style={{ width: `${pct}%`, height: '100%', backgroundColor: '#6BCB77' }} />
            </View>

            {/* 3-Column Stat Pills */}
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
              <View style={{ flex: 1, backgroundColor: '#C1FF9B', borderWidth: 2, borderColor: theme.border, borderRadius: 10, paddingVertical: 6, alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '900', color: '#000' }}>{correctCount}</Text>
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#222' }}>Correct</Text>
              </View>
              <View style={{ flex: 1, backgroundColor: '#FF9EBB', borderWidth: 2, borderColor: theme.border, borderRadius: 10, paddingVertical: 6, alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '900', color: '#000' }}>{wrongCount}</Text>
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#222' }}>Wrong</Text>
              </View>
              <View style={{ flex: 1, backgroundColor: '#FFF', borderWidth: 2, borderColor: theme.border, borderRadius: 10, paddingVertical: 6, alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '900', color: '#000' }}>{unansweredCount > 0 ? unansweredCount : total}</Text>
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#222' }}>{unansweredCount > 0 ? 'Left' : 'Total'}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Interactive Action Buttons */}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          {wrongCount > 0 && (
            <Pressable
              style={({ pressed }) => [styles.choiceBtn, { flex: 1.2, backgroundColor: '#FF9EBB', borderColor: theme.border, paddingVertical: 10, minHeight: 44 }, pressed && styles.pressed]}
              onPress={handleRetryWrong}
            >
              <Feather name="refresh-cw" size={14} color="#000" />
              <Text style={[styles.choiceText, styles.choiceTextSpaced, { fontSize: 12 }]}>Retry ({wrongCount})</Text>
            </Pressable>
          )}
          <Pressable
            style={({ pressed }) => [styles.choiceBtn, { flex: 1, backgroundColor: '#B19BFF', borderColor: theme.border, paddingVertical: 10, minHeight: 44 }, pressed && styles.pressed]}
            onPress={onRestart}
          >
            <Feather name="rotate-ccw" size={14} color="#000" />
            <Text style={[styles.choiceText, styles.choiceTextSpaced, { fontSize: 12 }]}>Restart</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.choiceBtn, { flex: 0.85, backgroundColor: '#FFE9A6', borderColor: theme.border, paddingVertical: 10, minHeight: 44 }, pressed && styles.pressed]}
            onPress={onClose}
          >
            <Feather name="arrow-left" size={14} color="#000" />
            <Text style={[styles.choiceText, styles.choiceTextSpaced, { fontSize: 12 }]}>Back</Text>
          </Pressable>
        </View>
      </>
    );

    const breakdownSection = answerHistory.length > 0 ? (
      <View style={{ marginTop: isLandscape ? 0 : 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: '900', color: theme.text }}>Answer Breakdown</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(['all', 'wrong'] as const).map((tab) => {
              const active = reviewFilter === tab;
              return (
                <Pressable
                  key={tab}
                  onPress={() => setReviewFilter(tab)}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                    borderRadius: 999,
                    borderWidth: 2,
                    borderColor: theme.border,
                    backgroundColor: active ? '#FFD166' : '#FFF',
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '900', color: '#000' }}>
                    {tab === 'all' ? `All (${answerHistory.length})` : `Wrong (${wrongCount})`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {filteredHistory.length === 0 ? (
          <View style={{ padding: 14, borderRadius: 14, borderWidth: 2.5, borderColor: theme.border, backgroundColor: '#EAF9E4', alignItems: 'center' }}>
            <Text style={{ fontSize: 13, fontWeight: '800', color: '#000' }}>No wrong answers!</Text>
          </View>
        ) : (
          filteredHistory.map((item, idx) => (
            <View
              key={`${item.card.question}_${idx}`}
              style={{
                marginBottom: 8,
                padding: 10,
                borderRadius: 12,
                borderWidth: 2.5,
                borderColor: theme.border,
                backgroundColor: item.isCorrect ? '#EAF9E4' : '#FFE9EE',
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                <Feather name={item.isCorrect ? 'check-circle' : 'x-circle'} size={15} color="#000" style={{ marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: '900', color: '#000', marginBottom: 3 }}>{item.card.question}</Text>
                  {!item.isCorrect && (
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#B00020', marginBottom: 2 }}>
                      Your answer: {item.userAnswer}
                    </Text>
                  )}
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#1B5E20' }}>
                    Correct: {item.card.correct_answer}
                  </Text>
                  {!!item.card.explanation && (
                    <Text style={{ fontSize: 11, fontWeight: '600', color: '#444', marginTop: 3 }}>{item.card.explanation}</Text>
                  )}
                </View>
              </View>
            </View>
          ))
        )}
      </View>
    ) : null;

    return (
      <Modal visible animationType="fade" transparent={false} statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
        <StatusBar hidden />
        <View style={[styles.screen, { backgroundColor: theme.primary }, isLandscape && { paddingTop: 8, paddingBottom: 8 }]}>
          <View style={[styles.topBar, { backgroundColor: GREEN, borderColor: theme.border }]}>
            <View style={[styles.statBadge, { borderColor: theme.border }]}>
              <Text style={styles.statText}>{correctCount}/{denom}</Text>
            </View>
            <Text style={styles.doneTitle}>{unansweredCount > 0 ? 'SESSION ENDED' : 'COMPLETE'}</Text>
            <Pressable onPress={onClose} style={[styles.statBadge, { borderColor: theme.border }]}>
              <Feather name="x" size={15} color="#000" />
            </Pressable>
          </View>

          {isLandscape ? (
            <View style={styles.landscapeSplit}>
              <ScrollView style={styles.landscapeColLeft} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
                {summaryHeroAndActions}
              </ScrollView>
              <ScrollView style={styles.landscapeColRight} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
                {breakdownSection}
              </ScrollView>
            </View>
          ) : (
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
              {summaryHeroAndActions}
              {breakdownSection}
            </ScrollView>
          )}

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

  const cardBadgeLabel =
    isFlipCard
      ? (isFlipped ? `ANSWER · ${Math.min(currentIndex + 1, total)}` : `FLASHCARD · ${Math.min(currentIndex + 1, total)}`)
      : currentCard.type === 'fill_blank' || (!currentCard.type && studyMode === 'fill_blank')
      ? `FILL IN THE BLANK · ${Math.min(currentIndex + 1, total)}`
      : isTypedCard
      ? `IDENTIFICATION · ${Math.min(currentIndex + 1, total)}`
      : `QUESTION ${Math.min(currentIndex + 1, total)}`;

  const frontRotateY = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });
  const backRotateY = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['180deg', '360deg'],
  });
  const frontOpacity = flipAnim.interpolate({
    inputRange: [0, 0.49, 0.5, 1],
    outputRange: [1, 1, 0, 0],
  });
  const backOpacity = flipAnim.interpolate({
    inputRange: [0, 0.49, 0.5, 1],
    outputRange: [0, 0, 1, 1],
  });

  const questionCard = isFlipCard ? (
    <View style={[styles.deckStage, isLandscape && { marginTop: 0, minHeight: 220 }]}>
      {/* Stacked physical deck cards behind the active card */}
      <View
        pointerEvents="none"
        style={[
          styles.deckLayer,
          styles.deckLayerBack2,
          { borderColor: theme.border, backgroundColor: '#B19BFF' },
          isLandscape && { minHeight: 205 },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.deckLayer,
          styles.deckLayerBack1,
          { borderColor: theme.border, backgroundColor: '#4ECDC4' },
          isLandscape && { minHeight: 205 },
        ]}
      />

      <Pressable
        onPress={() => setIsFlipped(f => !f)}
        accessibilityRole="button"
        accessibilityLabel={isFlipped ? 'Flip card to question' : 'Flip card to answer'}
        style={[styles.flipCardHitArea, isLandscape && { minHeight: 210 }]}
      >
        {/* Front Face (Question) */}
        <Animated.View
          pointerEvents={isFlipped ? 'none' : 'auto'}
          style={[
            styles.flipFace,
            {
              backgroundColor: outerColor,
              borderColor: theme.border,
              opacity: frontOpacity,
              transform: [{ perspective: 1100 }, { rotateY: frontRotateY }],
            },
            isLandscape && { minHeight: 210, padding: 18 },
          ]}
        >
          <View style={styles.flipFaceTopRow}>
            <View style={[styles.flipBadge, { borderColor: theme.border, backgroundColor: '#FFFDF9' }]}>
              <Text style={styles.flipBadgeText}>QUESTION</Text>
            </View>
            <View style={[styles.flipCounterPill, { borderColor: theme.border }]}>
              <Text style={styles.flipCounterText}>
                {Math.min(currentIndex + 1, total)} / {total}
              </Text>
            </View>
          </View>

          <View style={styles.flipFaceCenter}>
            <View style={[styles.flipPaperBox, { borderColor: theme.border, backgroundColor: innerColor }]}>
              <Text
                style={[styles.flipQuestionText, isLandscape && { fontSize: 18, lineHeight: 25 }]}
                accessibilityRole="header"
              >
                {currentCard.question}
              </Text>
            </View>
          </View>

          <View style={styles.flipHintRow}>
            <Feather name="refresh-cw" size={12} color="#000" />
            <Text style={styles.flipHintText}>Tap card to flip</Text>
          </View>
        </Animated.View>

        {/* Back Face (Answer) */}
        <Animated.View
          pointerEvents={isFlipped ? 'auto' : 'none'}
          style={[
            styles.flipFace,
            styles.flipFaceBack,
            {
              backgroundColor: '#C1FF9B',
              borderColor: theme.border,
              opacity: backOpacity,
              transform: [{ perspective: 1100 }, { rotateY: backRotateY }],
            },
            isLandscape && { minHeight: 210, padding: 18 },
          ]}
        >
          <View style={styles.flipFaceTopRow}>
            <View style={[styles.flipBadge, { borderColor: theme.border, backgroundColor: '#FFFDF9' }]}>
              <Text style={styles.flipBadgeText}>ANSWER</Text>
            </View>
            <View style={[styles.flipCounterPill, { borderColor: theme.border }]}>
              <Text style={styles.flipCounterText}>
                {Math.min(currentIndex + 1, total)} / {total}
              </Text>
            </View>
          </View>

          <View style={styles.flipFaceCenter}>
            <View style={[styles.flipPaperBox, { borderColor: theme.border, backgroundColor: '#FFFDF9' }]}>
              <Text style={[styles.flipAnswerText, isLandscape && { fontSize: 19, lineHeight: 26 }]}>
                {currentCard.correct_answer}
              </Text>
              {!!currentCard.explanation && (
                <Text style={styles.flipWhyText}>{currentCard.explanation}</Text>
              )}
            </View>
          </View>

          <View style={styles.flipHintRow}>
            <Feather name="refresh-cw" size={12} color="#000" />
            <Text style={styles.flipHintText}>Tap card to see question</Text>
          </View>
        </Animated.View>
      </Pressable>
    </View>
  ) : (
    <View style={[styles.cardWrapper, isLandscape && { marginTop: 0 }]}>
      <View style={[styles.cardOuter, { backgroundColor: outerColor, borderColor: theme.border }, isLandscape && { padding: 8, borderRadius: 18 }]}>
        <View style={[styles.cardInner, { backgroundColor: innerColor, borderColor: theme.border }, isLandscape && { minHeight: 140, padding: 18, paddingTop: 36, borderRadius: 14 }]}>
          <View style={[styles.cardTag, { borderColor: theme.border }]}>
            <Text style={styles.cardTagText}>{cardBadgeLabel}</Text>
          </View>
          <Text style={[styles.questionText, isLandscape && { fontSize: 18, lineHeight: 25 }]} accessibilityRole="header">
            {currentCard.question}
          </Text>
        </View>
      </View>
    </View>
  );

  const optionsList = isFlipCard ? (
    isFlipped ? (
      <View style={[styles.optionsList, isLandscape && { marginTop: 0, gap: 10 }]}>
        <View style={styles.flipActionsRow}>
          <Pressable
            onPress={() => handleFlipGrade(false)}
            style={({ pressed }) => [
              styles.flipGradeBtn,
              { backgroundColor: '#FF9EBB', borderColor: theme.border },
              pressed && styles.pressed,
            ]}
          >
            <Feather name="x" size={18} color="#000" />
            <Text style={styles.flipGradeText}>Missed</Text>
          </Pressable>
          <Pressable
            onPress={() => handleFlipGrade(true)}
            style={({ pressed }) => [
              styles.flipGradeBtn,
              { backgroundColor: '#C1FF9B', borderColor: theme.border },
              pressed && styles.pressed,
            ]}
          >
            <Feather name="check" size={18} color="#000" />
            <Text style={styles.flipGradeText}>Got it</Text>
          </Pressable>
        </View>
      </View>
    ) : null
  ) : isTypedCard ? (
    <View style={[styles.optionsList, isLandscape && { marginTop: 0, gap: 10 }]}>
      <View style={[styles.typedBox, { borderColor: theme.border, backgroundColor: isRevealed ? (isCorrect ? '#EAF9E4' : '#FFE9EE') : '#FFF' }]}>
        <Text style={styles.typedLabel}>YOUR ANSWER (EXACT SPELLING)</Text>
        <TextInput
          value={typedInput}
          onChangeText={setTypedInput}
          editable={!isRevealed}
          disableFullscreenUI
          placeholder="Type your answer..."
          placeholderTextColor="#888"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={handleTypedSubmit}
          style={[styles.typedInput, { borderColor: theme.border, color: '#000' }]}
        />
        {!isRevealed && (
          <View style={styles.typedActionsRow}>
            <Pressable
              onPress={() => setShowHint(h => !h)}
              style={({ pressed }) => [styles.hintBtn, { borderColor: theme.border }, pressed && styles.pressed]}
            >
              <Feather name="help-circle" size={14} color="#000" />
              <Text style={styles.hintBtnText}>{showHint ? hintText : 'Hint'}</Text>
            </Pressable>
            <Pressable
              onPress={handleTypedSubmit}
              disabled={!typedInput.trim()}
              style={({ pressed }) => [
                styles.checkBtn,
                { borderColor: theme.border, opacity: typedInput.trim() ? 1 : 0.45 },
                pressed && !!typedInput.trim() && styles.pressed,
              ]}
            >
              <Text style={styles.checkBtnText}>Check</Text>
              <Feather name="check" size={16} color="#000" />
            </Pressable>
          </View>
        )}
      </View>
    </View>
  ) : (
    <View style={[styles.optionsList, isLandscape && { marginTop: 0, gap: 8 }]}>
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
              isLandscape && { minHeight: 50, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 13 },
              { backgroundColor: optionSurface[state], borderColor: theme.border },
              pressed && !isRevealed && styles.pressed,
            ]}
          >
            <View style={[styles.optionBadge, { borderColor: theme.border }]}>
              <Text style={styles.optionBadgeText}>{letter}</Text>
            </View>
            <Text style={[styles.optionText, { color: optionInk[state] }, isLandscape && { fontSize: 14, lineHeight: 19 }]}>{option}</Text>
            {state === 'correct' && <Feather name="check" size={18} color="#000" />}
            {state === 'wrong' && <Feather name="x" size={18} color="#FFF" />}
          </Pressable>
        );
      })}
    </View>
  );

  const revealPanel = !isFlipCard && isRevealed ? (
    <View style={[styles.revealPanel, { borderColor: theme.border, backgroundColor: isCorrect ? '#EAF9E4' : '#FFE9EE' }, isLandscape && { marginTop: 10, padding: 12 }]}>
      <View style={[styles.revealHead, isLandscape && { marginBottom: 6 }]}>
        <Feather name={isCorrect ? 'check-circle' : isTimeout ? 'clock' : 'x-circle'} size={17} color="#000" />
        <Text style={styles.revealHeadText}>
          {isCorrect ? 'Correct' : isTimeout ? "Time's up" : 'Not quite'}
        </Text>
      </View>

      <Text style={styles.revealLabel}>CORRECT ANSWER</Text>
      <Text style={[styles.revealAnswer, isLandscape && { marginBottom: 8 }]} accessibilityLiveRegion="polite">{currentCard.correct_answer}</Text>

      {!!currentCard.explanation && (
        <>
          <Text style={styles.revealLabel}>WHY</Text>
          <Text style={styles.revealWhy}>{currentCard.explanation}</Text>
        </>
      )}

      {isTypedCard && !isCorrect && !isTimeout && (
        <Pressable
          onPress={handleSelfOverride}
          style={({ pressed }) => [styles.overrideBtn, { borderColor: theme.border }, pressed && styles.pressed]}
        >
          <Feather name="check-square" size={14} color="#000" />
          <Text style={styles.overrideBtnText}>I was right (mark correct)</Text>
        </Pressable>
      )}
    </View>
  ) : null;

  const fabBg = isRevealed ? GREEN : PINK;
  const fabInk = isRevealed ? '#000' : '#FFF';
  const fabLabel = isRevealed ? (isLastCard ? 'Finish' : 'Next') : fcSkipEnabled ? 'Skip' : 'Quit';
  const fabIcon: keyof typeof Feather.glyphMap = isRevealed
    ? isLastCard
      ? 'flag'
      : 'arrow-right'
    : fcSkipEnabled
    ? 'corner-down-right'
    : 'x';

  return (
    <Modal
      visible
      animationType="fade"
      transparent={false}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={handleCloseReq}
    >
      <StatusBar hidden />
      <View style={[styles.screen, { backgroundColor: theme.primary }, isLandscape && { paddingTop: 8, paddingBottom: 8, paddingHorizontal: 14 }]}>

        {/* ── Slim Stats & Timer Bar ────────────────────── */}
        <View style={[styles.topBar, { backgroundColor: outerColor, borderColor: theme.border }]}>
          <View style={[styles.statBadge, { borderColor: theme.border }]}>
            <Text style={styles.statText}>{Math.min(currentIndex + 1, total)}/{total}</Text>
          </View>

          <View style={styles.timerGroup}>
            {(fcSessionTimerMins || 0) > 0 && (
              <View style={[styles.statBadge, { borderColor: theme.border, backgroundColor: sessionTimeLeft <= 60 ? RED : 'rgba(255,255,255,0.9)' }]}>
                <Feather name="clock" size={12} color={sessionTimeLeft <= 60 ? '#FFF' : '#000'} />
                <Text style={[styles.statText, styles.statTextTight, { color: sessionTimeLeft <= 60 ? '#FFF' : '#000' }]}>
                  {formatTime(sessionTimeLeft)}
                </Text>
              </View>
            )}
            {fcTimerSecs > 0 && (
              <View style={[styles.statBadge, { borderColor: theme.border, backgroundColor: timerIsUrgent ? RED : 'rgba(255,255,255,0.9)' }]}>
                <Feather name="zap" size={12} color={timerIsUrgent ? '#FFF' : '#000'} />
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
            <Feather name="x" size={15} color="#000" />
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

        {/* ── Dual-screen in landscape / stacked in portrait */}
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          {isLandscape ? (
            <View style={styles.landscapeSplit}>
              <ScrollView style={styles.landscapeColLeft} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.landscapeColContent}>
                {questionCard}
                {revealPanel}
              </ScrollView>
              <ScrollView style={styles.landscapeColRight} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.landscapeColContent}>
                {optionsList}
              </ScrollView>
            </View>
          ) : isFlipCard ? (
            <View style={[styles.flipFullViewport, { paddingBottom: isFlipped ? 18 : 68 }]}>
              {questionCard}
              {optionsList}
            </View>
          ) : (
            <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scrollContent}>
              {questionCard}
              {optionsList}
              {revealPanel}
            </ScrollView>
          )}
        </KeyboardAvoidingView>

        {/* ── Draggable Floating Action Button ──────────── */}
        {!(isFlipCard && isFlipped) && (
          <Animated.View
            {...fabPanHandlers}
            style={[
              styles.floatingFabWrap,
              { transform: [{ translateX: fabPan.x }, { translateY: fabPan.y }] },
            ]}
          >
            <View
              style={[styles.floatingFab, { backgroundColor: fabBg, borderColor: theme.border }]}
              accessibilityRole="button"
              accessibilityLabel={fabLabel}
            >
              <Feather name="move" size={12} color={fabInk} style={{ opacity: 0.55 }} />
              <Text style={[styles.floatingFabText, { color: fabInk }]}>{fabLabel}</Text>
              <Feather name={fabIcon} size={16} color={fabInk} />
            </View>
          </Animated.View>
        )}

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
  visible, flashcards, studyMode = 'mcq', fcTimerSecs, fcSessionTimerMins, fcSkipEnabled, onClose
}) => {
  const { currentTheme: theme } = useSettings();
  const { width, height } = useWindowDimensions();
  const deck = useMemo(() => sanitizeFlashcards(flashcards), [flashcards]);
  const [runId, setRunId] = useState(0);

  // Immersive fullscreen during an active flashcard session (re-assert on rotation)
  useEffect(() => {
    if (!visible) return;
    StatusBar.setHidden(true, 'fade');
    if (Platform.OS === 'android') {
      void NavigationBar.setVisibilityAsync('hidden').catch(() => {});
    }
  }, [visible, width, height]);

  // Restore system bars when leaving the flashcard session
  useEffect(() => {
    if (!visible) return;
    return () => {
      StatusBar.setHidden(false, 'fade');
      if (Platform.OS === 'android') {
        void NavigationBar.setVisibilityAsync('visible').catch(() => {});
      }
    };
  }, [visible]);

  if (!visible) return null;

  if (deck.length === 0) {
    return (
      <Modal
        visible
        animationType="fade"
        transparent={false}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={onClose}
      >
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
      studyMode={studyMode}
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
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
  },

  // ── Slim Stats bar ──
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderWidth: 2.5,
  },
  timerGroup: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  statBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 2,
  },
  statText: { fontWeight: '900', fontSize: 13, color: '#000' },
  statTextTight: { marginLeft: 4 },
  doneTitle: { fontWeight: '900', fontSize: 18, color: '#FFF', letterSpacing: 1 },

  // ── Bars ──
  progressTrack: {
    height: 8,
    borderRadius: 999,
    borderWidth: 2,
    backgroundColor: '#FFF',
    marginTop: 6,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 999 },
  timerTrack: {
    height: 6,
    borderRadius: 999,
    borderWidth: 1.5,
    backgroundColor: '#FFF',
    marginTop: 4,
    overflow: 'hidden',
  },
  timerFill: { height: '100%', borderRadius: 999 },

  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 72 },

  // ── Landscape Dual-Screen ──
  landscapeSplit: {
    flex: 1,
    flexDirection: 'row',
    gap: 14,
    marginTop: 10,
  },
  landscapeColLeft: {
    flex: 0.95,
  },
  landscapeColRight: {
    flex: 1.15,
  },
  landscapeColContent: {
    paddingBottom: 68,
  },

  // ── Draggable Floating Action Pill ──
  floatingFabWrap: {
    position: 'absolute',
    right: 16,
    bottom: 18,
    zIndex: 50,
    elevation: 10,
  },
  floatingFab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
    borderWidth: 3,
    borderBottomWidth: 5,
    borderRightWidth: 5,
  },
  floatingFabText: {
    fontSize: 14,
    fontWeight: '900',
  },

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

  // ── Typed Answer (Identification / Fill-in-the-Blank) ──
  typedBox: {
    borderRadius: 16,
    borderWidth: 3,
    padding: 14,
  },
  typedLabel: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1,
    color: '#555',
    marginBottom: 8,
  },
  typedInput: {
    borderWidth: 2.5,
    borderRadius: 12,
    backgroundColor: '#FFF',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    fontWeight: '800',
  },
  typedActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 10,
  },
  hintBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFE9A6',
    borderWidth: 2,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  hintBtnText: { fontSize: 12, fontWeight: '800', color: '#000' },
  checkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#6BCB77',
    borderWidth: 2.5,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  checkBtnText: { fontSize: 14, fontWeight: '900', color: '#000' },
  overrideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 10,
    backgroundColor: '#FFE9A6',
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  overrideBtnText: { fontSize: 12, fontWeight: '800', color: '#000' },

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

  // ── Flip card mode (3D stacked deck) ──
  flipFullViewport: {
    flex: 1,
    paddingTop: 10,
    gap: 12,
  },
  deckStage: {
    flex: 1,
    position: 'relative',
    minHeight: 240,
    justifyContent: 'center',
    paddingHorizontal: 4,
    paddingBottom: 8,
  },
  deckLayer: {
    position: 'absolute',
    top: 8,
    left: 10,
    right: 10,
    bottom: 10,
    borderRadius: 24,
    borderWidth: 3.5,
  },
  deckLayerBack2: {
    transform: [{ translateY: 10 }, { rotate: '-2deg' }],
  },
  deckLayerBack1: {
    transform: [{ translateY: 5 }, { rotate: '1.5deg' }],
  },
  flipCardHitArea: {
    flex: 1,
    position: 'relative',
    minHeight: 220,
  },
  flipFace: {
    flex: 1,
    minHeight: 220,
    borderRadius: 24,
    borderWidth: 3.5,
    padding: 18,
    justifyContent: 'space-between',
    backfaceVisibility: 'hidden',
  },
  flipFaceBack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  flipFaceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  flipBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 2,
  },
  flipBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.9,
    color: '#000',
  },
  flipCounterPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
    borderWidth: 2,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  flipCounterText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#000',
  },
  flipFaceCenter: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 14,
  },
  flipPaperBox: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 2.5,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 160,
  },
  flipQuestionText: {
    fontSize: 21,
    fontWeight: '900',
    color: '#000',
    textAlign: 'center',
    lineHeight: 29,
  },
  flipAnswerText: { fontSize: 22, fontWeight: '900', color: '#000', textAlign: 'center', lineHeight: 30 },
  flipWhyText: { fontSize: 13, fontWeight: '600', color: '#444', textAlign: 'center', lineHeight: 19, marginTop: 10 },
  flipHintRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  flipHintText: { fontSize: 11, fontWeight: '800', color: '#000', opacity: 0.7 },
  flipActionsRow: { flexDirection: 'row', gap: 12 },
  flipGradeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: 14,
    borderWidth: 3,
  },
  flipGradeText: { fontSize: 15, fontWeight: '900', color: '#000' },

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

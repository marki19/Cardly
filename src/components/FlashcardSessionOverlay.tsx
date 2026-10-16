import React, { useState, useEffect } from 'react';
import {
  StyleSheet, View, Text, Modal, Pressable, Dimensions, StatusBar, ScrollView
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSettings } from '../context/SettingsContext';
import { NeoAlert, NeoAlertButton } from './NeoAlert';

const { width: SW, height: SH } = Dimensions.get('window');

// Each card gets a colour pair: [border/outer, face/inner]
const CARD_PALETTES: [string, string][] = [
  ['#7B61FF', '#FFE156'], // purple + yellow
  ['#FF6B6B', '#FFFDF9'], // red + cream
  ['#4ECDC4', '#FFF'],    // teal + white
  ['#FF8FAB', '#E6E6FA'], // pink + lavender
  ['#6BCB77', '#FFF9C4'], // green + pale yellow
  ['#4D96FF', '#FFF'],    // blue + white
  ['#FF9F43', '#FFF'],    // orange + white
];

export interface FlashcardMCQ {
  question: string;
  options: string[];
  correct_answer: string;
}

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

export const FlashcardSessionOverlay: React.FC<FlashcardSessionProps> = ({
  visible, flashcards, fcTimerSecs, fcSessionTimerMins, fcSkipEnabled, onClose
}) => {
  const { currentTheme: theme } = useSettings();

  const [queue, setQueue] = useState<FlashcardMCQ[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [cardTimeLeft, setCardTimeLeft] = useState(fcTimerSecs);
  const [sessionTimeLeft, setSessionTimeLeft] = useState(fcSessionTimerMins ? fcSessionTimerMins * 60 : 0);
  const [isDone, setIsDone] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  const [neoAlertState, setNeoAlertState] = useState<{ title: string; message: string; buttons?: NeoAlertButton[] } | null>(null);

  useEffect(() => {
    if (visible && flashcards.length > 0) {
      setQueue([...flashcards].sort(() => Math.random() - 0.5));
      setCurrentIndex(0);
      setSelectedAnswer(null);
      setCardTimeLeft(fcTimerSecs);
      setSessionTimeLeft(fcSessionTimerMins ? fcSessionTimerMins * 60 : 0);
      setIsDone(false);
      setCorrectCount(0);
      setWrongCount(0);
    }
  }, [visible, flashcards, fcTimerSecs, fcSessionTimerMins]);

  // Card timer
  useEffect(() => {
    if (!visible || isDone || selectedAnswer || queue.length === 0 || fcTimerSecs <= 0) return;
    const iv = setInterval(() => {
      setCardTimeLeft(p => { if (p <= 1) { handleTimeout(); return 0; } return p - 1; });
    }, 1000);
    return () => clearInterval(iv);
  }, [visible, isDone, selectedAnswer, queue, currentIndex, fcTimerSecs]);

  // Session timer
  useEffect(() => {
    if (!visible || isDone || queue.length === 0 || !fcSessionTimerMins || fcSessionTimerMins <= 0) return;
    const iv = setInterval(() => {
      setSessionTimeLeft(p => { if (p <= 1) { setIsDone(true); return 0; } return p - 1; });
    }, 1000);
    return () => clearInterval(iv);
  }, [visible, isDone, queue, fcSessionTimerMins]);

  const currentCard = queue[currentIndex];
  const [outerColor, innerColor] = CARD_PALETTES[currentIndex % CARD_PALETTES.length];

  const handleTimeout = () => {
    setWrongCount(c => c + 1);
    setSelectedAnswer('TIMEOUT');
    setTimeout(() => nextCard(false), 1500);
  };

  const handleAnswer = (option: string) => {
    if (selectedAnswer) return;
    setSelectedAnswer(option);
    if (option === currentCard.correct_answer) {
      setCorrectCount(c => c + 1);
      setTimeout(() => nextCard(false), 900);
    } else {
      setWrongCount(c => c + 1);
      setTimeout(() => nextCard(false), 1800);
    }
  };

  const handleSkip = () => {
    if (selectedAnswer) return;
    nextCard(true);
  };

  const nextCard = (isSkip: boolean) => {
    if (isSkip && fcSkipEnabled) {
      setQueue(q => {
        const n = [...q];
        const card = n.splice(currentIndex, 1)[0];
        n.push(card);
        return n;
      });
    } else {
      if (currentIndex + 1 >= queue.length) { setIsDone(true); }
      else { setCurrentIndex(i => i + 1); }
    }
    setSelectedAnswer(null);
    setCardTimeLeft(fcTimerSecs);
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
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

  // ── Done Screen ─────────────────────────────────────────
  if (!visible) return null;

  if (isDone) {
    return (
      <Modal visible animationType="fade" transparent={false} onRequestClose={onClose}>
        <StatusBar hidden />
        <View style={[styles.screen, { backgroundColor: '#E8E8E8' }]}>
          {/* Top bar */}
          <View style={[styles.topBar, { backgroundColor: '#6BCB77' }]}>
            <View style={styles.statBadge}><Text style={styles.statText}>✅ {correctCount}/{flashcards.length}</Text></View>
            <Text style={{ fontWeight: '900', fontSize: 18, color: '#FFF', letterSpacing: 1 }}>DONE!</Text>
            <View style={styles.statBadge}><Text style={styles.statText}>❌ {wrongCount}/{flashcards.length}</Text></View>
          </View>

          {/* Card */}
          <View style={styles.cardWrapper}>
            <View style={[styles.cardOuter, { backgroundColor: '#6BCB77' }]}>
              <View style={[styles.cardInner, { backgroundColor: '#FFF9C4', justifyContent: 'center', alignItems: 'center', minHeight: SH * 0.38 }]}>
                <Feather name="award" size={64} color="#000" style={{ marginBottom: 18 }} />
                <Text style={styles.questionText}>Session Complete!</Text>
                <Text style={{ marginTop: 14, fontSize: 15, fontWeight: '700', color: '#333', textAlign: 'center', lineHeight: 24 }}>
                  {correctCount} correct · {wrongCount} wrong{'\n'}out of {flashcards.length} cards
                </Text>
              </View>
            </View>
          </View>

          {/* Action buttons grid */}
          <View style={styles.choicesGrid}>
            <View style={{ width: '48%' }}>
              <Pressable
                style={({ pressed }) => [styles.choiceBtn, { backgroundColor: '#B19BFF' }, pressed && styles.pressed]}
                onPress={() => {
                  setQueue([...flashcards].sort(() => Math.random() - 0.5));
                  setCurrentIndex(0); setSelectedAnswer(null);
                  setCardTimeLeft(fcTimerSecs);
                  setSessionTimeLeft(fcSessionTimerMins ? fcSessionTimerMins * 60 : 0);
                  setIsDone(false); setCorrectCount(0); setWrongCount(0);
                }}
              >
                <Feather name="rotate-ccw" size={16} color="#000" />
                <Text style={[styles.choiceText, { marginLeft: 6 }]}>Restart</Text>
              </Pressable>
            </View>
            <View style={{ width: '48%' }}>
              <Pressable
                style={({ pressed }) => [styles.choiceBtn, { backgroundColor: '#FFE9A6' }, pressed && styles.pressed]}
                onPress={onClose}
              >
                <Feather name="arrow-left" size={16} color="#000" />
                <Text style={[styles.choiceText, { marginLeft: 6 }]}>Back</Text>
              </Pressable>
            </View>
          </View>

          <NeoAlert visible={neoAlertState !== null} title={neoAlertState?.title || ''} message={neoAlertState?.message || ''} buttons={neoAlertState?.buttons} onDismiss={() => setNeoAlertState(null)} />
        </View>
      </Modal>
    );
  }

  if (!currentCard) return null;

  // Determine option colors for 2×2 grid display
  const optionColors = ['#6BCB77', '#6BCB77', '#6BCB77', '#6BCB77']; // default green
  const optionTextColors = ['#000', '#000', '#000', '#000'];
  if (selectedAnswer) {
    currentCard.options.forEach((opt, i) => {
      if (opt === currentCard.correct_answer) {
        optionColors[i] = '#B8E986';
      } else if (opt === selectedAnswer) {
        optionColors[i] = '#FF6B8B';
        optionTextColors[i] = '#FFF';
      } else {
        optionColors[i] = '#DDD';
      }
    });
  }

  const hasLongAnswer = currentCard.options.slice(0, 4).some(opt => opt.length > 40);

  // ── Active Card Screen ──────────────────────────────────
  return (
    <Modal visible animationType="fade" transparent={false} onRequestClose={handleCloseReq}>
      <StatusBar hidden />
      <View style={[styles.screen, { backgroundColor: '#E8E8E8' }]}>

        {/* ── Top Stats Bar ────────────────────────────── */}
        <View style={[styles.topBar, { backgroundColor: outerColor }]}>
          <View style={styles.statBadge}>
            <Text style={styles.statText}>
              {Math.min(currentIndex + 1, flashcards.length)}/{flashcards.length}
            </Text>
          </View>

          {/* Centre: timers or close */}
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            {(fcSessionTimerMins || 0) > 0 && (
              <View style={[styles.statBadge, { backgroundColor: sessionTimeLeft <= 60 ? '#FF3B30' : 'rgba(255,255,255,0.85)' }]}>
                <Feather name="clock" size={13} color={sessionTimeLeft <= 60 ? '#FFF' : '#000'} />
                <Text style={[styles.statText, { marginLeft: 4, color: sessionTimeLeft <= 60 ? '#FFF' : '#000' }]}>
                  {formatTime(sessionTimeLeft)}
                </Text>
              </View>
            )}
            {fcTimerSecs > 0 && (
              <View style={[styles.statBadge, { backgroundColor: cardTimeLeft <= 3 ? '#FF3B30' : 'rgba(255,255,255,0.85)' }]}>
                <Feather name="zap" size={13} color={cardTimeLeft <= 3 ? '#FFF' : '#000'} />
                <Text style={[styles.statText, { marginLeft: 4, color: cardTimeLeft <= 3 ? '#FFF' : '#000' }]}>
                  {cardTimeLeft}s
                </Text>
              </View>
            )}
          </View>

          <Pressable onPress={handleCloseReq} style={styles.statBadge}>
            <Feather name="x" size={16} color="#000" />
          </Pressable>
        </View>

        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
          {/* ── Question Card ────────────────────────────── */}
          <View style={styles.cardWrapper}>
            <View style={[styles.cardOuter, { backgroundColor: outerColor }]}>
              <View style={[styles.cardInner, { backgroundColor: innerColor }]}>
                <Text style={styles.questionText}>{currentCard.question}</Text>
              </View>
            </View>
          </View>

          {/* ── Choices Grid (overlaps card bottom) ─── */}
          <View style={[styles.choicesGrid, { flexDirection: 'column', flexWrap: 'nowrap' }]}>
            {hasLongAnswer ? (
              currentCard.options.slice(0, 4).map((option, idx) => (
                <View key={idx} style={{ width: '100%', marginBottom: 10 }}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.choiceBtn,
                      { backgroundColor: optionColors[idx] },
                      pressed && styles.pressed
                    ]}
                    onPress={() => handleAnswer(option)}
                    disabled={!!selectedAnswer}
                  >
                    <Text style={[styles.choiceText, { color: optionTextColors[idx] }]}>{option}</Text>
                  </Pressable>
                </View>
              ))
            ) : (
              [0, 2].map(startIndex => {
                const rowOptions = currentCard.options.slice(startIndex, startIndex + 2);
                if (rowOptions.length === 0) return null;
                return (
                  <View key={startIndex} style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10, width: '100%' }}>
                    {rowOptions.map((option, rowIdx) => {
                      const idx = startIndex + rowIdx;
                      return (
                        <View key={idx} style={{ width: '48%' }}>
                          <Pressable
                            style={({ pressed }) => [
                              styles.choiceBtn,
                              { backgroundColor: optionColors[idx], height: '100%' },
                              pressed && styles.pressed
                            ]}
                            onPress={() => handleAnswer(option)}
                            disabled={!!selectedAnswer}
                          >
                            <Text style={[styles.choiceText, { color: optionTextColors[idx] }]}>{option}</Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>

        {/* ── Bottom Skip/Quit Bar ─────────────────────── */}
        <View style={styles.bottomBar}>
          {fcSkipEnabled ? (
            <Pressable
              style={({ pressed }) => [styles.bottomBtn, { backgroundColor: '#FF6B6B' }, pressed && styles.pressed]}
              onPress={handleSkip}
              disabled={!!selectedAnswer}
            >
              <Text style={styles.bottomBtnText}>Skip for later</Text>
              <Feather name="corner-down-right" size={18} color="#FFF" style={{ marginLeft: 8 }} />
            </Pressable>
          ) : (
            <Pressable
              style={({ pressed }) => [styles.bottomBtn, { backgroundColor: '#FF6B6B' }, pressed && styles.pressed]}
              onPress={handleCloseReq}
            >
              <Text style={styles.bottomBtnText}>Quit Session</Text>
              <Feather name="x" size={18} color="#FFF" style={{ marginLeft: 8 }} />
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

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 28,
    paddingBottom: 24,
  },

  // ── Top Stats Bar ──
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 20,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 18,
    borderWidth: 3,
    borderColor: '#000',
  },
  statBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 2,
    borderColor: '#000',
  },
  statText: {
    fontWeight: '900',
    fontSize: 14,
    color: '#000',
  },

  // ── Card ──
  cardWrapper: {
    marginBottom: -30, // let choices overlap
    zIndex: 1,
  },
  cardOuter: {
    borderRadius: 24,
    padding: 14,
    borderWidth: 4,
    borderColor: '#000',
  },
  cardInner: {
    borderRadius: 16,
    padding: 28,
    minHeight: SH * 0.35,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#000',
  },
  questionText: {
    fontSize: 22,
    fontWeight: '900',
    color: '#000',
    textAlign: 'center',
    lineHeight: 32,
  },

  // ── 2×2 Choices ──
  choicesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    zIndex: 2,
    paddingTop: 38, // extra padding because of overlap
  },
  choiceBtn: {
    borderRadius: 14,
    borderWidth: 3,
    borderBottomWidth: 6,
    borderRightWidth: 6,
    borderColor: '#000',
    paddingVertical: 16,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    minHeight: 60,
  },
  choiceText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000',
    textAlign: 'center',
    flexShrink: 1,
  },
  pressed: {
    transform: [{ translateX: 3 }, { translateY: 3 }],
  },

  // ── Bottom bar ──
  bottomBar: {
    paddingTop: 10,
  },
  bottomBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 3,
    borderBottomWidth: 6,
    borderRightWidth: 6,
    borderColor: '#000',
    paddingVertical: 18,
    width: '100%',
  },
  bottomBtnText: {
    fontSize: 17,
    fontWeight: '900',
    color: '#FFF',
  },
});

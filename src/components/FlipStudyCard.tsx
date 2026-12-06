import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { ThemePalette } from '../context/SettingsContext';

type FlipStudyCardProps = {
  theme: ThemePalette;
};

const FLIP_DURATION = 620;
const AUTO_FLIP_MS = 5200;

const SAMPLE_CARDS = [
  {
    question: 'What does ATP synthase use to produce ATP?',
    answer: 'A proton gradient across the inner mitochondrial membrane.',
  },
  {
    question: 'State the Second Law of Thermodynamics.',
    answer: 'Entropy in an isolated system never decreases.',
  },
  {
    question: 'What is opportunity cost in microeconomics?',
    answer: 'The value of the next best forgone alternative.',
  },
  {
    question: 'What is the time complexity of binary search?',
    answer: 'O(log n) on a sorted array.',
  },
  {
    question: 'What does the Central Limit Theorem state?',
    answer: 'Sample means approach a normal distribution as n grows.',
  },
  {
    question: 'What is the role of mRNA in protein synthesis?',
    answer: 'Carries genetic code from DNA to the ribosome.',
  },
  {
    question: 'What defines a Brønsted–Lowry acid?',
    answer: 'A substance that donates a proton (H+).',
  },
  {
    question: 'What does the derivative f′(x) measure?',
    answer: 'The instantaneous rate of change of f at x.',
  },
  {
    question: 'What is cognitive dissonance in psychology?',
    answer: 'Mental tension from holding conflicting beliefs.',
  },
  {
    question: 'What triggered the 1929 Wall Street Crash?',
    answer: 'Speculative margin buying and a sudden loss of confidence.',
  },
  {
    question: 'What is the function of myelin on an axon?',
    answer: 'Insulates it to speed up action potential conduction.',
  },
  {
    question: 'What distinguishes ionic from covalent bonds?',
    answer: 'Electrons are transferred in ionic, shared in covalent.',
  },
];

function shuffleCards<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function FlipStudyCard({ theme }: FlipStudyCardProps) {
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [isFlipped, setIsFlipped] = React.useState(false);
  const [deck] = React.useState(() => shuffleCards(SAMPLE_CARDS));
  const [deckIndex, setDeckIndex] = React.useState(0);
  const sample = deck[deckIndex];
  const flip = useSharedValue(0);

  const cardWidth = Math.min(width - 88, 330);
  const cardHeight = Math.round(Math.max(170, cardWidth * 0.64));
  const titleSize = Math.max(17, Math.min(22, cardWidth * 0.068));

  const toggleFlip = React.useCallback(() => {
    setIsFlipped((prev) => {
      const next = !prev;
      if (!next) {
        // Returning to front: advance to next random card after midpoint fade
        setTimeout(() => {
          setDeckIndex((idx) => (idx + 1) % deck.length);
        }, reducedMotion ? 0 : Math.round(FLIP_DURATION * 0.45));
      }
      return next;
    });
  }, [deck.length, reducedMotion]);

  React.useEffect(() => {
    if (reducedMotion) return;
    const timer = setTimeout(toggleFlip, AUTO_FLIP_MS);
    return () => clearTimeout(timer);
  }, [isFlipped, reducedMotion, toggleFlip]);

  React.useEffect(() => {
    flip.value = withTiming(isFlipped ? 1 : 0, {
      duration: reducedMotion ? 0 : FLIP_DURATION,
      easing: Easing.inOut(Easing.cubic),
    });
  }, [flip, isFlipped, reducedMotion]);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 1000 },
      { rotateY: `${flip.value * 180}deg` },
    ],
  }));

  const frontStyle = useAnimatedStyle(() => ({
    opacity: flip.value < 0.5 ? 1 : 0,
  }));

  const backStyle = useAnimatedStyle(() => ({
    opacity: flip.value < 0.5 ? 0 : 1,
  }));

  return (
    <Pressable
      onPress={toggleFlip}
      accessibilityRole="button"
      accessibilityLabel={isFlipped ? 'Answer card. Tap to show the next question.' : 'Question card. Tap to show the answer.'}
      style={styles.stage}
    >
      <View
        style={[
          styles.shadow,
          {
            backgroundColor: theme.border,
          },
        ]}
      />

      <Animated.View
        style={[
          styles.card,
          { width: cardWidth, height: cardHeight },
          cardStyle,
        ]}
      >
        <Animated.View
          style={[
            styles.face,
            styles.frontFace,
            { borderColor: theme.border },
            frontStyle,
          ]}
        >
          <View style={styles.faceTopRow}>
            <View style={[styles.badge, { borderColor: theme.border }]}>
              <Text style={[styles.badgeText, { color: theme.text }]}>QUESTION</Text>
            </View>
            <Text style={[styles.cardIndex, { color: theme.text }]}>
              {String(deckIndex + 1).padStart(2, '0')} / {String(deck.length).padStart(2, '0')}
            </Text>
          </View>
          <Text style={[styles.cardTitle, { color: theme.text, fontSize: titleSize, lineHeight: titleSize * 1.16 }]}>{sample.question}</Text>
          <View style={styles.faceBottomRow}>
            <Text style={[styles.hint, { color: theme.text }]}>Tap to flip</Text>
            <Feather name="refresh-cw" size={16} color={theme.text} />
          </View>
        </Animated.View>

        <Animated.View
          style={[
            styles.face,
            styles.backFace,
            { borderColor: theme.border },
            backStyle,
          ]}
        >
          <View style={styles.faceTopRow}>
            <View style={[styles.badge, { borderColor: theme.border }]}>
              <Text style={[styles.badgeText, { color: theme.text }]}>ANSWER</Text>
            </View>
            <Feather name="check" size={20} color={theme.text} />
          </View>
          <Text style={[styles.cardTitle, { color: theme.text, fontSize: titleSize, lineHeight: titleSize * 1.16 }]}>
            {sample.answer}
          </Text>
          <View style={styles.faceBottomRow}>
            <Text style={[styles.hint, { color: theme.text }]}>Tap to flip back</Text>
            <Feather name="refresh-cw" size={16} color={theme.text} />
          </View>
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shadow: {
    position: 'absolute',
    top: 7,
    left: 7,
    right: -7,
    bottom: -7,
    borderRadius: 18,
  },
  card: {
    position: 'relative',
  },
  face: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: 4,
    borderRadius: 18,
    padding: 18,
    justifyContent: 'space-between',
    // No backfaceVisibility: Android evaluates it per-face, so the pre-rotated
    // back face stays hidden even when the card is turned around. The opacity
    // swap above already shows exactly one face at a time.
  },
  frontFace: {
    backgroundColor: '#FFD166',
  },
  backFace: {
    backgroundColor: '#B19BFF',
    transform: [{ rotateY: '180deg' }],
  },
  faceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badge: {
    borderWidth: 2.5,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: '#FFFDF9',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  cardIndex: {
    fontSize: 12,
    fontWeight: '800',
    opacity: 0.65,
  },
  cardTitle: {
    fontSize: 25,
    fontWeight: '900',
    letterSpacing: -1,
    lineHeight: 29,
  },
  faceBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hint: {
    fontSize: 12,
    fontWeight: '700',
    opacity: 0.7,
  },
});

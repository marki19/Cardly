import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useFonts, ArchivoBlack_400Regular } from '@expo-google-fonts/archivo-black';
import { ThemePalette } from '../context/SettingsContext';

const DECK_CARDS = [
  { label: 'Q', text: 'Spaced repetition?', color: '#FFD166' },
  { label: 'A', text: 'Review over time', color: '#B19BFF' },
  { label: 'Q', text: 'Active recall?', color: '#FF9EBB' },
  { label: 'A', text: 'Retrieve, not reread', color: '#4ECDC4' },
];

type DeckCardProps = {
  index: number;
  label: string;
  text: string;
  color: string;
  reducedMotion: boolean;
  borderColor: string;
  textColor: string;
  tapPulse: SharedValue<number>;
};

function DeckCard({
  index,
  label,
  text,
  color,
  reducedMotion,
  borderColor,
  textColor,
  tapPulse,
}: DeckCardProps) {
  const progress = useSharedValue(reducedMotion ? 1 : 0);
  const floatOffset = useSharedValue(0);
  const waveHop = useSharedValue(0);
  const flipTwist = useSharedValue(0);

  React.useEffect(() => {
    if (reducedMotion) {
      progress.value = 1;
      return;
    }

    // 1. Initial spring fan-in
    progress.value = 0;
    progress.value = withDelay(
      index * 95,
      withSpring(1, { damping: 9, stiffness: 175, mass: 0.72 }),
    );

    // 2. Staggered bouncy hop + 3D tilt wave across the 4 cards (~900ms)
    waveHop.value = withDelay(
      880 + index * 120,
      withSequence(
        withSpring(1, { damping: 7, stiffness: 240, mass: 0.65 }),
        withSpring(0, { damping: 10, stiffness: 190 }),
      ),
    );

    // 3. Second deck-shuffle ripple (~1850ms)
    flipTwist.value = withDelay(
      1800 + (3 - index) * 90,
      withSequence(
        withSpring(1, { damping: 8, stiffness: 230, mass: 0.65 }),
        withSpring(0, { damping: 10, stiffness: 185 }),
      ),
    );

    // 4. Gentle idle float
    floatOffset.value = withDelay(
      450 + index * 110,
      withRepeat(
        withSequence(
          withTiming(-5, { duration: 700, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 700, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
  }, [flipTwist, floatOffset, index, progress, reducedMotion, waveHop]);

  const animatedStyle = useAnimatedStyle(() => {
    const p = progress.value;
    const pulse = tapPulse.value;
    const hop = waveHop.value;
    const twist = flipTwist.value;
    const spread = 1 + pulse * 0.28 + twist * 0.16;
    const enterY = (1 - p) * 95;
    const fanY = Math.abs(index - 1.5) * 12 * p + floatOffset.value;
    const hopY = -hop * 22 - twist * 12 - pulse * 10;

    return {
      opacity: Math.min(1, p * 1.4),
      transform: [
        { perspective: 900 },
        { translateX: (index - 1.5) * 46 * p * spread },
        { translateY: enterY + fanY + hopY },
        { rotate: `${(index - 1.5) * (7 + pulse * 4 + twist * 5) * p}deg` },
        { rotateY: `${hop * 18 - twist * 14}deg` },
        { scale: 0.45 + 0.55 * p + hop * 0.08 + pulse * 0.06 },
      ],
    };
  });

  return (
    <Animated.View style={[styles.deckCard, animatedStyle]}>
      <View style={[styles.deckCardShadow, { backgroundColor: borderColor }]} />
      <View style={[styles.deckCardFace, { backgroundColor: color, borderColor }]}>
        <View style={[styles.deckLabel, { borderColor }]}>
          <Text style={[styles.deckLabelText, { color: textColor }]}>{label}</Text>
        </View>
        <Text style={[styles.deckText, { color: textColor }]} numberOfLines={2}>
          {text}
        </Text>
      </View>
    </Animated.View>
  );
}

type CardlySplashProps = {
  theme: ThemePalette;
  onDone: () => void;
};

export function CardlySplash({ theme, onDone }: CardlySplashProps) {
  const [fontsLoaded] = useFonts({ ArchivoBlack_400Regular });
  const displayFontStyle = fontsLoaded
    ? { fontFamily: 'ArchivoBlack_400Regular', fontWeight: '400' as const }
    : { fontWeight: '900' as const };
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(1);
  const exitScale = useSharedValue(1);
  const titleProgress = useSharedValue(reducedMotion ? 1 : 0);
  const titleSpotlight = useSharedValue(0);
  const taglineProgress = useSharedValue(reducedMotion ? 1 : 0);
  const tapPulse = useSharedValue(0);
  const exitingRef = React.useRef(false);

  React.useEffect(() => {
    if (!reducedMotion) {
      titleProgress.value = withDelay(
        340,
        withSpring(1, { damping: 8, stiffness: 190, mass: 0.75 }),
      );
      taglineProgress.value = withDelay(
        520,
        withSpring(1, { damping: 12, stiffness: 160 }),
      );
      // Spotlight pop on CARDLY once the card transitions settle (~2550ms)
      titleSpotlight.value = withDelay(
        2550,
        withSequence(
          withSpring(1, { damping: 7, stiffness: 240, mass: 0.65 }),
          withSpring(0, { damping: 10, stiffness: 180 }),
        ),
      );
    }

    const dur = reducedMotion ? 120 : 350;
    const holdMs = reducedMotion ? 500 : 3650;
    const timer = setTimeout(() => {
      if (exitingRef.current) return;
      exitingRef.current = true;
      exitScale.value = withTiming(reducedMotion ? 1 : 1.06, {
        duration: dur,
        easing: Easing.out(Easing.cubic),
      });
      opacity.value = withTiming(0, { duration: dur }, (finished) => {
        if (finished) runOnJS(onDone)();
      });
    }, holdMs);

    return () => clearTimeout(timer);
  }, [exitScale, onDone, opacity, reducedMotion, taglineProgress, titleProgress, titleSpotlight]);

  const handleStageTap = () => {
    if (reducedMotion) return;
    tapPulse.value = withSequence(
      withSpring(1, { damping: 6, stiffness: 280 }),
      withSpring(0, { damping: 10, stiffness: 200 }),
    );
  };

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: exitScale.value }],
  }));

  const titleStyle = useAnimatedStyle(() => {
    const p = titleProgress.value;
    const spot = titleSpotlight.value;
    return {
      opacity: Math.min(1, p * 1.5),
      transform: [
        { translateY: 28 * (1 - p) - spot * 4 },
        { scale: 0.65 + 0.35 * p + spot * 0.12 },
      ],
    };
  });

  const taglineStyle = useAnimatedStyle(() => ({
    opacity: taglineProgress.value,
    transform: [{ translateY: 12 * (1 - taglineProgress.value) }],
  }));

  return (
    <Animated.View
      style={[styles.overlay, { backgroundColor: theme.primary }, overlayStyle]}
      accessibilityViewIsModal
      importantForAccessibility="yes"
    >
      <Pressable
        onPress={handleStageTap}
        style={styles.stagePressable}
        accessibilityRole="button"
        accessibilityLabel="Cardly splash screen. Tap to bounce cards."
      >
        <View style={styles.deckStage}>
          {DECK_CARDS.map((card, index) => (
            <DeckCard
              key={card.text}
              index={index}
              label={card.label}
              text={card.text}
              color={card.color}
              reducedMotion={reducedMotion}
              borderColor={theme.border}
              textColor={theme.text}
              tapPulse={tapPulse}
            />
          ))}
        </View>

        <Animated.View style={[styles.wordmarkWrap, titleStyle]}>
          <Text
            style={[styles.wordmark, styles.wordmarkShadow, displayFontStyle, { color: theme.accent }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            CARDLY
          </Text>
          <Text style={[styles.wordmark, displayFontStyle, { color: theme.text }]}>CARDLY</Text>
        </Animated.View>

        <Animated.Text style={[styles.tagline, taglineStyle, { color: theme.textSecondary }]}>
          Flip it with CARDLY
        </Animated.Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 99999,
    elevation: 99999,
  },
  stagePressable: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  deckStage: {
    width: 330,
    height: 230,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  deckCard: {
    position: 'absolute',
    width: 210,
    height: 136,
  },
  deckCardShadow: {
    position: 'absolute',
    top: 5,
    left: 5,
    right: -5,
    bottom: -5,
    borderRadius: 14,
  },
  deckCardFace: {
    flex: 1,
    borderWidth: 4,
    borderRadius: 14,
    padding: 14,
    justifyContent: 'space-between',
  },
  deckLabel: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFDF9',
  },
  deckLabelText: {
    fontSize: 13,
    fontWeight: '900',
  },
  deckText: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.8,
    lineHeight: 25,
  },
  wordmarkWrap: {
    alignItems: 'center',
    position: 'relative',
  },
  wordmark: {
    fontSize: 44,
    letterSpacing: -2,
  },
  wordmarkShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
  },
  tagline: {
    marginTop: 6,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
});

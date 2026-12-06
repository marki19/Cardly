import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type NavMode = 'bottom' | 'rail' | 'labeled';

const RAIL_MIN_WIDTH = 1024;  // Material adaptive: sidebar at tablet+
const SHORT_HEIGHT = 520;     // phone in landscape / split screen
const LABEL_MIN_WIDTH = 1200; // room for a 250px labeled sidebar
const COMPACT_WIDTH = 600;

export function useLayout() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isLandscape = width > height;
  const isShort = height < SHORT_HEIGHT;

  const navMode: NavMode =
    width >= RAIL_MIN_WIDTH || (isLandscape && isShort)
      ? width >= LABEL_MIN_WIDTH
        ? 'labeled'
        : 'rail'
      : 'bottom';

  const railWidth = navMode === 'labeled' ? 250 : 88;
  const columns =
    width < COMPACT_WIDTH ? 2 : width < 900 ? 3 : width < 1200 ? 4 : 5;
  const contentMax = navMode === 'bottom' ? 700 : 1100;
  const headingSize = width < 360 ? 32 : width < 440 ? 38 : 42;

  return {
    width,
    height,
    insets,
    isLandscape,
    isShort,
    navMode,
    railWidth,
    columns,
    contentMax,
    headingSize,
  };
}

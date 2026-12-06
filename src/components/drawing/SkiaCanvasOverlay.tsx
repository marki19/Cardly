import React, { useMemo, useEffect, useCallback, useState } from 'react';
import { StyleSheet, View, Pressable } from 'react-native';
import { Canvas, Path, Group, Skia, SkPath, SkPathBuilder } from '@shopify/react-native-skia';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import Animated, { SharedValue, useSharedValue, useDerivedValue, useAnimatedStyle, runOnJS } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';

export interface DrawnPath {
  d: string;
  color: string;
  size: number;
  opacity: number;
  isHighlighter?: boolean;
  isEraser?: boolean;
}

export interface StickyNote {
  id: string;
  x: number;
  y: number;
  text: string;
}

interface SkiaCanvasOverlayProps {
  paths: DrawnPath[];
  onPathsChange: (paths: DrawnPath[]) => void;
  scrollY?: number;
  scrollYShared?: SharedValue<number>;
  mode: 'read' | 'edit' | 'draw' | 'highlight' | 'comment';
  drawColor: string;
  drawSize: number;
  drawOpacity: number;
  isEraser: boolean;
  isHighlighter: boolean;
  highlightColor: string;
  stickyNotes: StickyNote[];
  onAddNoteTap?: (point: { x: number; y: number }) => void;
  onOpenNote?: (note: StickyNote) => void;
  theme?: any;
}

const HIGHLIGHT_WIDTH = 24;
const HIGHLIGHT_OPACITY = 0.35;

export const SkiaCanvasOverlay: React.FC<SkiaCanvasOverlayProps> = ({
  paths,
  onPathsChange,
  scrollY = 0,
  scrollYShared,
  mode,
  drawColor,
  drawSize,
  drawOpacity,
  isEraser,
  isHighlighter,
  highlightColor,
  stickyNotes,
  onAddNoteTap,
  onOpenNote,
}) => {
  // Cache parsed SkPath instances by SVG string so adding a stroke is O(1) instead of O(n)
  const [pathCache] = useState<Map<string, SkPath>>(() => new Map());

  const parsedPaths = useMemo(() => {
    return paths.map((p) => {
      let skPath = pathCache.get(p.d) ?? null;
      if (!skPath) {
        try {
          skPath = Skia.Path.MakeFromSVGString(p.d);
          if (skPath) {
            pathCache.set(p.d, skPath);
          }
        } catch (err) {
          console.warn('Failed to parse Skia path:', p.d, err);
        }
      }
      return {
        ...p,
        skPath,
      };
    });
  }, [paths, pathCache]);

  const isHl = mode === 'highlight' || isHighlighter;
  const activeColor = isHl ? highlightColor : drawColor;
  const activeSize = isHl ? HIGHLIGHT_WIDTH : drawSize;
  const activeOpacity = isHl ? HIGHLIGHT_OPACITY : drawOpacity;

  const commitStroke = useCallback(
    (svg: string) => {
      if (!svg || svg.length <= 5) return;
      const completedStroke: DrawnPath = {
        d: svg,
        color: activeColor,
        size: activeSize,
        opacity: activeOpacity,
        isHighlighter: isHl,
        isEraser: isEraser,
      };
      onPathsChange([...paths, completedStroke]);
    },
    [paths, onPathsChange, activeColor, activeSize, activeOpacity, isHl, isEraser]
  );

  // UI-thread shared values for zero-rerender drawing and scrolling
  const emptyPath = useMemo(() => Skia.Path.Make(), []);
  const livePath = useSharedValue<SkPath>(emptyPath);
  const builder = useSharedValue<SkPathBuilder | null>(null);
  const lastX = useSharedValue(0);
  const lastY = useSharedValue(0);
  const fallbackScrollY = useSharedValue(scrollY);

  useEffect(() => {
    fallbackScrollY.value = scrollY;
  }, [scrollY, fallbackScrollY]);

  const activeScrollY = scrollYShared ?? fallbackScrollY;
  const transform = useDerivedValue(() => [{ translateY: -activeScrollY.value }]);
  const notesLayerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -activeScrollY.value }],
  }));

  // Worklet pan gesture for smooth UI-thread freehand drawing & highlighting
  const panGesture = Gesture.Pan()
    .enabled(mode === 'draw' || mode === 'highlight')
    .onStart((e) => {
      const startX = e.x;
      const startY = e.y + activeScrollY.value;
      const b = Skia.PathBuilder.Make();
      b.moveTo(startX, startY);
      builder.value = b;
      lastX.value = startX;
      lastY.value = startY;
      livePath.value = b.build();
    })
    .onUpdate((e) => {
      const b = builder.value;
      if (!b) return;
      const curX = e.x;
      const curY = e.y + activeScrollY.value;
      const px = lastX.value;
      const py = lastY.value;

      // Minimum step to avoid redundant vertices
      const dist = Math.hypot(curX - px, curY - py);
      if (dist < 2.5) return;

      const midX = (px + curX) / 2;
      const midY = (py + curY) / 2;

      b.quadTo(px, py, midX, midY);
      lastX.value = curX;
      lastY.value = curY;
      livePath.value = b.build();
    })
    .onEnd((e) => {
      const b = builder.value;
      let committed = false;
      if (b) {
        const finalX = e.x;
        const finalY = e.y + activeScrollY.value;
        if (finalX === lastX.value && finalY === lastY.value) {
          b.lineTo(finalX, finalY + 0.1);
        } else {
          b.lineTo(finalX, finalY);
        }
        const finalPath = b.build();
        const svg = finalPath.toSVGString();
        b.detach();
        if (svg && svg.length > 5) {
          committed = true;
          runOnJS(commitStroke)(svg);
        }
      }
      builder.value = null;
      if (!committed) {
        livePath.value = emptyPath;
      }
    })
    .onFinalize(() => {
      if (builder.value) {
        builder.value.detach();
        builder.value = null;
        livePath.value = emptyPath;
      }
    });

  // Clear livePath only AFTER React commits the new `paths` prop to Skia
  // so there is never a blank frame between lifting the finger and rendering the committed stroke.
  useEffect(() => {
    livePath.value = emptyPath;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paths]);

  // Tap gesture to drop sticky note in comment mode
  const tapGesture = Gesture.Tap()
    .enabled(mode === 'comment')
    .runOnJS(true)
    .onEnd((e) => {
      const dropX = e.x;
      const dropY = e.y + activeScrollY.value;
      onAddNoteTap?.({ x: Math.round(dropX), y: Math.round(dropY) });
    });

  const combinedGestures = Gesture.Race(panGesture, tapGesture);

  const isInteractive = mode === 'draw' || mode === 'highlight' || mode === 'comment';

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents={isInteractive ? 'auto' : 'none'}
    >
      <GestureDetector gesture={combinedGestures}>
        <View style={StyleSheet.absoluteFill}>
          {/* Hardware-accelerated GPU Skia Canvas */}
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <Group transform={transform}>
              <Group layer={true}>
                {/* Committed saved paths */}
                {parsedPaths.map((p, idx) => {
                  if (!p.skPath) return null;
                  const isHighlightStroke = p.isHighlighter === true;
                  const isEraserStroke = p.isEraser === true;
                  return (
                    <Path
                      key={idx}
                      path={p.skPath}
                      color={isEraserStroke ? '#FFFFFF' : p.color}
                      style="stroke"
                      strokeWidth={isEraserStroke ? p.size * 4 : (isHighlightStroke ? HIGHLIGHT_WIDTH : p.size)}
                      strokeCap="round"
                      strokeJoin="round"
                      opacity={isEraserStroke ? 1.0 : (isHighlightStroke ? HIGHLIGHT_OPACITY : p.opacity)}
                      blendMode={isEraserStroke ? 'clear' : 'srcOver'}
                    />
                  );
                })}

                {/* Active stroke currently under finger (UI-thread SharedValue, no React re-renders) */}
                <Path
                  path={livePath}
                  color={isEraser ? '#FFFFFF' : activeColor}
                  style="stroke"
                  strokeWidth={isEraser ? activeSize * 4 : activeSize}
                  strokeCap="round"
                  strokeJoin="round"
                  opacity={isEraser ? 1.0 : activeOpacity}
                  blendMode={isEraser ? 'clear' : 'srcOver'}
                />
              </Group>
            </Group>
          </Canvas>

          {/* Sticky Note Pins Overlay (UI-thread synced with scrollYShared) */}
          <Animated.View style={[StyleSheet.absoluteFill, notesLayerStyle]} pointerEvents="box-none">
            {stickyNotes.map((note) => (
              <Pressable
                key={note.id}
                style={[
                  styles.notePin,
                  {
                    left: note.x - 14,
                    top: note.y - 14,
                  },
                ]}
                onPress={() => onOpenNote?.(note)}
                hitSlop={10}
              >
                <View style={styles.pinShadow} />
                <View style={styles.pinIconBox}>
                  <Feather name="message-circle" size={24} color="#FF9500" />
                </View>
              </Pressable>
            ))}
          </Animated.View>
        </View>
      </GestureDetector>
    </View>
  );
};

const styles = StyleSheet.create({
  notePin: {
    position: 'absolute',
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 20,
  },
  pinShadow: {
    position: 'absolute',
    width: 30,
    height: 30,
    backgroundColor: '#000',
    borderRadius: 8,
    top: 2,
    left: 2,
  },
  pinIconBox: {
    width: 30,
    height: 30,
    backgroundColor: '#FFE9A6',
    borderWidth: 2,
    borderColor: '#000',
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

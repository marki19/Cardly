import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ActivityIndicator, StyleSheet, Text, View, Pressable, Platform, StatusBar,
  Modal, Switch, TextInput,
  useWindowDimensions, KeyboardAvoidingView, ScrollView, Linking
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, withTiming, useSharedValue } from 'react-native-reanimated';
import * as Speech from 'expo-speech';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemePalette, useSettings } from '../context/SettingsContext';
import { estimateGenerationCostCents, formatDollars } from '../utils/credits';
import * as NavigationBar from 'expo-navigation-bar';
import { supabase } from '../lib/supabase';
import * as FileSystem from 'expo-file-system/legacy';
import { RichEditor, actions } from 'react-native-pell-rich-editor';
import * as Crypto from 'expo-crypto';
import { WebView } from 'react-native-webview';
import { FlashcardSessionOverlay } from '../components/FlashcardSessionOverlay';
import type { FlashcardMCQ, StudyQuestionMode } from '../utils/flashcardSanitize';
import { NeoAlert, NeoAlertButton } from '../components/NeoAlert';
import { SkiaCanvasOverlay, DrawnPath, StickyNote } from '../components/drawing/SkiaCanvasOverlay';
import { syncCloudWorkspaceFromLocal } from '../utils/cloudSync';

// ─── Drawing constants ────────────────────────────────────────────────
const DRAW_COLORS = [
  '#000000', '#FF3B30', '#FF9500', '#FFCC00',
  '#34C759', '#007AFF', '#AF52DE', '#FF69B4',
];
const STROKE_SIZES = [
  { label: 'S', value: 2 },
  { label: 'M', value: 5 },
  { label: 'L', value: 12 },
];
const EDIT_ACTIONS = [
  { action: actions.setBold, icon: 'bold' },
  { action: actions.setItalic, icon: 'italic' },
  { action: actions.setUnderline, icon: 'underline' },
  { action: actions.setStrikethrough, icon: 'minus' },
  { action: actions.heading1, icon: 'type' },
  { action: actions.heading2, icon: 'hash' },
];

// ─── Props ────────────────────────────────────────────────────────────
interface ReviewerScreenProps {
  activeFile: any;
  theme: ThemePalette;
  onClose: () => void;
  onFlashcardsGenerated?: (cards: any[]) => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────
const htmlToReadableText = (html: string) =>
  html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

// ─────────────────────────────────────────────────────────────────────
export const ReviewerScreen: React.FC<ReviewerScreenProps> = ({
  activeFile, theme, onClose, onFlashcardsGenerated,
}) => {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isLandscape = windowWidth > windowHeight;

  // ── Toolbar visibility ───────────────────────────────────────────────
  const [isToolbarsVisible, setIsToolbarsVisible] = useState(true);
  const [isDockOpen, setIsDockOpen] = useState(false);

  // Fullscreen in landscape automatically (hides phone status bar + nav bar)
  useEffect(() => {
    const hideSystem = isLandscape || !isToolbarsVisible;
    StatusBar.setHidden(hideSystem, 'fade');
    if (Platform.OS === 'android') {
      void NavigationBar.setVisibilityAsync(hideSystem ? 'hidden' : 'visible').catch(() => { });
    }
    return () => {
      StatusBar.setHidden(false, 'fade');
      if (Platform.OS === 'android') {
        void NavigationBar.setVisibilityAsync('visible').catch(() => { });
      }
    };
  }, [isLandscape, isToolbarsVisible]);
  const scrollYShared = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollYShared.value = event.contentOffset.y;
    },
  });
  const toolbarAnim = useSharedValue(1);

  const showToolbars = () => {
    setIsToolbarsVisible(true);
    toolbarAnim.value = withTiming(1, { duration: 280 });
    if (Platform.OS === 'android') NavigationBar.setVisibilityAsync('visible');
  };
  const hideToolbars = () => {
    setIsToolbarsVisible(false);
    toolbarAnim.value = withTiming(0, { duration: 280 });
    if (Platform.OS === 'android') NavigationBar.setVisibilityAsync('hidden');
  };
  const toggleToolbars = () => (isToolbarsVisible ? hideToolbars() : showToolbars());

  const rightBarStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: withTiming(toolbarAnim.value === 1 ? 0 : 120) }],
    opacity: withTiming(toolbarAnim.value),
  }));

  // ── Modes ────────────────────────────────────────────────────────────
  type Mode = 'read' | 'edit' | 'draw' | 'highlight' | 'comment';
  const [mode, setMode] = useState<Mode>('read');

  const setModeSafe = (m: Mode) => {
    setMode(m);
    if (m !== 'edit') setIsEditMode(false);
  };

  // ── File content ─────────────────────────────────────────────────────
  const [fileContent, setFileContent] = useState('');
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);

  // ── Extract Mode ──
  const [viewMode, setViewMode] = useState<'original' | 'extracted'>('original');
  const [extractedContent, setExtractedContent] = useState<string | null>(null);

  const extractDocument = async () => {
    if (extractedContent) {
      const newMode = viewMode === 'original' ? 'extracted' : 'original';
      setViewMode(newMode);
      AsyncStorage.setItem(`view_mode_${fileHash}`, newMode).catch(console.warn);
      return;
    }
    setIsLoading(true);
    try {
      const fileName = activeFile.name.toLowerCase();
      const { data, error } = await supabase.functions.invoke('extract-text', {
        body: { storagePath: activeFile.storagePath, fileName: activeFile.name }
      });
      if (error) throw new Error(error.message || 'Failed to extract text');

      let html = `<div style="font-family:sans-serif;font-size:18px;line-height:1.6;color:${theme.text};">${data.text}</div>`;
      if (fileName.endsWith('.pdf')) {
        html = `<div style="font-family:sans-serif;font-size:18px;line-height:1.6;color:${theme.text};">${data.text.replace(/\n/g, '<br/>')}</div>`;
      }
      setExtractedContent(html);
      setViewMode('extracted');
      AsyncStorage.setItem(`view_mode_${fileHash}`, 'extracted').catch(console.warn);

      if (Platform.OS !== 'web') {
        const extractPath = `${FileSystem.documentDirectory}extracted_${fileHash}.html`;
        FileSystem.writeAsStringAsync(extractPath, html).catch(console.warn);
      }
    } catch (err: any) {
      setNeoAlertState({ title: 'Extraction Error', message: err.message });
      setViewMode('original');
    } finally {
      setIsLoading(false);
    }
  };
  const [editorReady, setEditorReady] = useState(false);
  const richText = useRef<RichEditor>(null);
  const pendingContent = useRef<string | null>(null);

  const fileHash = (activeFile?.storagePath || activeFile?.name || '').replace(/[^a-zA-Z0-9]/g, '');
  const cachedHtmlPath = Platform.OS !== 'web' ? `${FileSystem.documentDirectory}${fileHash}.html` : '';
  const drawStorageKey = `draw_${fileHash}`;
  const notesStorageKey = `notes_${fileHash}`;

  const pushContent = (html: string) => {
    setFileContent(html);
    if (editorReady) {
      richText.current?.setContentHTML(html);
      pendingContent.current = null;
    } else {
      pendingContent.current = html;
    }
  };

  useEffect(() => {
    const loadFile = async () => {
      if (!activeFile?.uri) return;
      const fileName = (activeFile.name || '').toLowerCase();

      if (fileName.endsWith('.txt') || fileName.endsWith('.csv') || fileName.endsWith('.json')) {
        try { pushContent(await (await fetch(activeFile.uri)).text()); }
        catch { pushContent('Failed to load file content.'); }
        return;
      }

      if (Platform.OS !== 'web' && cachedHtmlPath) {
        try {
          const info = await FileSystem.getInfoAsync(cachedHtmlPath);
          if (info.exists) { pushContent(await FileSystem.readAsStringAsync(cachedHtmlPath)); return; }
        } catch (e) { console.warn('Cache read failed', e); }
      }

      if (fileName.endsWith('.pdf') || fileName.endsWith('.pptx') || fileName.endsWith('.ppt') || fileName.endsWith('.docx') || fileName.endsWith('.doc')) {
        setIsLoading(true);
        try {
          // Instead of extracting text, display slides/pages natively using Google Docs Viewer
          const { data, error } = await supabase.functions.invoke('r2-storage', {
            body: { action: 'download', storagePath: activeFile.storagePath },
          });
          if (error) throw new Error(error.message);

          // Direct presigned R2 URL. Previously this was wrapped in
          // docs.google.com/gview, which handed every document's signed URL —
          // and therefore its contents — to Google.
          if (data?.signedUrl) {
            setViewerUrl(data.signedUrl);
          } else {
            pushContent('Failed to generate viewer URL.');
          }

          // Check if extracted content exists locally first
          const extractPath = Platform.OS !== 'web' ? `${FileSystem.documentDirectory}extracted_${fileHash}.html` : null;
          let hasExtracted = false;
          if (extractPath) {
            const info = await FileSystem.getInfoAsync(extractPath);
            if (info.exists) {
              const html = await FileSystem.readAsStringAsync(extractPath);
              setExtractedContent(html);
              pushContent(html);
              hasExtracted = true;
              const savedMode = await AsyncStorage.getItem(`view_mode_${fileHash}`);
              if (savedMode === 'extracted' || Platform.OS === 'android' || !fileName.endsWith('.pdf')) {
                setViewMode('extracted');
              }
            }
          }

          // On Android (where WebView cannot render PDFs inline) or Office docs,
          // auto-extract text so clicking the file immediately displays its contents.
          if (!hasExtracted && (Platform.OS === 'android' || !fileName.endsWith('.pdf'))) {
            try {
              const { data: extData, error: extErr } = await supabase.functions.invoke('extract-text', {
                body: { storagePath: activeFile.storagePath, fileName: activeFile.name },
              });
              if (!extErr && extData?.text) {
                const trimmed = String(extData.text).trim();
                const formatted = fileName.endsWith('.pdf')
                  ? trimmed.replace(/\n/g, '<br/>')
                  : trimmed;
                const html = `<div style="font-family:sans-serif;font-size:17px;line-height:1.65;color:${theme.text};">${formatted}</div>`;
                setExtractedContent(html);
                pushContent(html);
                setViewMode('extracted');
                if (extractPath) {
                  FileSystem.writeAsStringAsync(extractPath, html).catch(console.warn);
                }
              }
            } catch (extError) {
              console.warn('Auto text extraction fallback:', extError);
            }
          }
        } catch (err: any) {
          pushContent(`[Viewer Error] ${err.message}`);
        } finally {
          void (async () => { setIsLoading(false); })();
        }
      } else {
        pushContent('Unsupported file type for preview.');
      }
    };
    void (async () => {
      setEditorReady(false);
      pendingContent.current = null;
      setFileContent('');
      setViewerUrl(null);
      setExtractedContent(null);
      setViewMode('original');
      await loadFile();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFile]);

  const toggleEditMode = async () => {
    if (isEditMode) {
      const html = await richText.current?.getContentHtml();
      if (html) {
        setFileContent(html);
        if (Platform.OS !== 'web') await FileSystem.writeAsStringAsync(cachedHtmlPath, html);
      }
      setIsEditMode(false);
      setModeSafe('read');
    } else {
      setIsEditMode(true);
      setModeSafe('edit');
    }
  };

  // ── Text-to-speech ────────────────────────────────────────────────────
  const [isSpeaking, setIsSpeaking] = useState(false);

  const readAloud = (html: string) => {
    setIsSpeaking(true);
    const plain = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
    const sentences = plain.match(/[^.!?\n]+[.!?\n]+/g) || [plain];
    const queue: string[] = [];
    let chunk = '';
    for (const s of sentences) {
      if (chunk.length + s.length < 3500) chunk += s;
      else { queue.push(chunk); chunk = s; }
    }
    if (chunk.trim()) queue.push(chunk);
    if (queue.length === 0 || !queue[0].trim()) {
      setIsSpeaking(false);
      setNeoAlertState({ title: 'Speech Error', message: 'No text found to read.' });
      return;
    }
    const playNext = (i: number) => {
      if (i >= queue.length) { setIsSpeaking(false); return; }
      Speech.speak(queue[i], { onDone: () => playNext(i + 1), onStopped: () => setIsSpeaking(false), onError: () => setIsSpeaking(false) });
    };
    playNext(0);
  };

  const toggleSpeech = async () => {
    if (isSpeaking) { Speech.stop(); setIsSpeaking(false); return; }

    let contentToRead = fileContent;
    if (viewMode === 'original' && viewerUrl && !extractedContent) {
      setNeoAlertState({
        title: 'Extract Text Required',
        message: 'To read this document aloud, we need to extract the text first. This may take a moment.',
        buttons: [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Extract & Read', onPress: async () => {
              try {
                setIsLoading(true);
                const { data, error } = await supabase.functions.invoke('extract-text', {
                  body: { storagePath: activeFile.storagePath, fileName: activeFile.name }
                });
                if (error) throw new Error(error.message);
                let html = `<div style="font-family:sans-serif;font-size:18px;line-height:1.6;color:${theme.text};">${data.text}</div>`;
                if (activeFile.name.toLowerCase().endsWith('.pdf')) {
                  html = `<div style="font-family:sans-serif;font-size:18px;line-height:1.6;color:${theme.text};">${data.text.replace(/\n/g, '<br/>')}</div>`;
                }
                setExtractedContent(html);
                if (Platform.OS !== 'web') FileSystem.writeAsStringAsync(`${FileSystem.documentDirectory}extracted_${fileHash}.html`, html);
                readAloud(html);
              } catch (err: any) {
                setNeoAlertState({ title: 'Error', message: err.message });
              } finally {
                setIsLoading(false);
              }
            }
          }
        ]
      });
      return;
    } else if (viewMode === 'original' && viewerUrl && extractedContent) {
      contentToRead = extractedContent;
    } else if (viewMode === 'extracted' && extractedContent) {
      contentToRead = extractedContent;
    }

    readAloud(contentToRead);
  };
  useEffect(() => () => { Speech.stop(); }, []);

  // ── Drawing ───────────────────────────────────────────────────────────
  const [paths, setPaths] = useState<DrawnPath[]>([]);
  const [drawColor, setDrawColor] = useState('#FF3B30');
  const [drawSize, setDrawSize] = useState(5);
  const [drawOpacity, setDrawOpacity] = useState(1.0);
  const [isEraser, setIsEraser] = useState(false);
  const [isHighlighter, setIsHighlighter] = useState(false);
  const [highlightColor] = useState('#FFCC00');
  const [redoStack, setRedoStack] = useState<DrawnPath[]>([]);
  const [activeDrawTool, setActiveDrawTool] = useState<'color' | 'size' | 'opacity' | null>(null);

  const [stickyNotes, setStickyNotes] = useState<StickyNote[]>([]);

  // Load saved drawing
  useEffect(() => {
    if (!fileHash) return;
    void (async () => {
      const raw1 = await AsyncStorage.getItem(drawStorageKey);
      if (raw1) { try { setPaths(JSON.parse(raw1)); } catch { } }
    })();
    void (async () => {
      const raw2 = await AsyncStorage.getItem(notesStorageKey);
      if (raw2) { try { setStickyNotes(JSON.parse(raw2)); } catch { } }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileHash]);

  const savePaths = useCallback(async (newPaths: DrawnPath[]) => {
    await AsyncStorage.setItem(drawStorageKey, JSON.stringify(newPaths));
  }, [drawStorageKey]);

  const [pendingNote, setPendingNote] = useState<{ x: number; y: number } | null>(null);
  const [noteText, setNoteText] = useState('');
  const [viewingNote, setViewingNote] = useState<StickyNote | null>(null);

  const saveNotes = useCallback(async (notes: StickyNote[]) => {
    await AsyncStorage.setItem(notesStorageKey, JSON.stringify(notes));
  }, [notesStorageKey]);

  const [scrollY, setScrollY] = useState(0);

  // Undo/Redo/Clear for drawing paths
  const undoDraw = () => {
    if (!paths.length) return;
    const last = paths[paths.length - 1];
    const updated = paths.slice(0, -1);
    setPaths(updated);
    setRedoStack((r) => [...r, last]);
    savePaths(updated);
  };

  const redoDraw = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    const updatedRedo = redoStack.slice(0, -1);
    const updatedPaths = [...paths, next];
    setRedoStack(updatedRedo);
    setPaths(updatedPaths);
    savePaths(updatedPaths);
  };

  const clearInk = (kind: 'pen' | 'highlight') => {
    const isHighlight = kind === 'highlight';
    const targets = paths.filter(p => !p.isEraser && (isHighlight ? p.isHighlighter === true : !p.isHighlighter));
    if (!targets.length) {
      setNeoAlertState({
        title: isHighlight ? 'No highlights' : 'No pen strokes',
        message: isHighlight ? 'Nothing to clear on the highlight layer.' : 'Nothing to clear on the pen layer.',
      });
      return;
    }
    setNeoAlertState({
      title: isHighlight ? 'Clear highlights?' : 'Clear pen strokes?',
      message: isHighlight
        ? `${targets.length} highlight${targets.length === 1 ? '' : 's'} will be removed. Pen strokes stay.`
        : `${targets.length} pen stroke${targets.length === 1 ? '' : 's'} will be removed. Highlights stay.`,
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => {
            const updated = paths.filter(p => p.isEraser || (isHighlight ? !p.isHighlighter : p.isHighlighter));
            setPaths(updated);
            setRedoStack([]);
            savePaths(updated);
          }
        },
      ]
    });
  };

  const saveNote = () => {
    if (!pendingNote || !noteText.trim()) { setPendingNote(null); return; }
    const note: StickyNote = { id: `${Date.now()}-${Crypto.randomUUID()}`, x: pendingNote.x, y: pendingNote.y, text: noteText.trim() };
    setStickyNotes(ns => {
      const updated = [...ns, note];
      saveNotes(updated);
      return updated;
    });
    setPendingNote(null);
    setNoteText('');
  };

  const deleteNote = (id: string) => {
    setStickyNotes(ns => {
      const updated = ns.filter(n => n.id !== id);
      saveNotes(updated);
      return updated;
    });
    setViewingNote(null);
  };

  // ── AI flashcards ─────────────────────────────────────────────────────
  const [isAIModalOpen, setIsAIModalOpen] = useState(false);
  const [isCachedModalOpen, setIsCachedModalOpen] = useState(false);
  const [isPomodoroModalOpen, setIsPomodoroModalOpen] = useState(false);

  const {
    apiKeys,
    isGlobalPomodoroActive: isReadingPomoActive,
    globalPomodoroMode: readingPomoMode,
    globalPomodoroTimeLeft: readingPomoTimeLeft,
    setIsGlobalPomodoroActive: setIsReadingPomoActive,
    setGlobalPomodoroMode: setReadingPomoMode,
    setGlobalPomodoroTimeLeft: setReadingPomoTimeLeft
  } = useSettings();

  const [includeImages, setIncludeImages] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [queueStatus, setQueueStatus] = useState<string | null>(null);

  const triggerGeneration = async (existingQueueId?: string, skipByok = false) => {
    if (!activeFile.storagePath) {
      setNeoAlertState({ title: 'Upload Required', message: 'File not uploaded yet. Re-import it!' });
      return;
    }
    const activeByok = !skipByok && apiKeys.length > 0 ? apiKeys[0] : null;
    setIsGenerating(true);
    try {
      const hasExtractedText = typeof fileContent === 'string' && fileContent.trim().length > 0;
      let effectiveChunkIndex = chunkIndex;
      let chunkSlice = hasExtractedText
        ? fileContent.slice(effectiveChunkIndex * 15000, (effectiveChunkIndex + 1) * 15000)
        : undefined;

      // Wrap back to chunk 0 if we've already covered every chunk of this document
      if (hasExtractedText && (!chunkSlice || !chunkSlice.trim()) && effectiveChunkIndex > 0) {
        effectiveChunkIndex = 0;
        chunkSlice = fileContent.slice(0, 15000);
      }

      const { data, error } = await supabase.functions.invoke('generate-flashcards', {
        body: {
          storagePath: activeFile.storagePath,
          fileName: activeFile.name,
          chunkIndex: effectiveChunkIndex,
          includeImages,
          editedText: chunkSlice,
          isPreSliced: hasExtractedText,
          questionType,
          queueId: existingQueueId,
          userApiKey: activeByok?.key,
          byokProvider: activeByok?.provider,
          skipByok,
        },
      });
      if (error) {
        let parsedBody: any = null;
        try {
          if (typeof (error as any)?.context?.json === 'function') {
            parsedBody = await (error as any).context.json();
          }
        } catch {
          // Ignore non-JSON error context
        }
        if (parsedBody?.errorCode && String(parsedBody.errorCode).startsWith('BYOK_') && parsedBody?.canFallbackToDaily) {
          setQueueStatus(null);
          setIsGenerating(false);
          setNeoAlertState({
            title: `${parsedBody.provider || 'BYOK'} Key Error`,
            message: `${parsedBody.error}\n\nWould you like to use your daily balance instead?`,
            buttons: [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Use Daily Balance',
                onPress: () => {
                  void triggerGeneration(undefined, true);
                },
              },
            ],
          });
          return;
        }
        throw new Error(parsedBody?.error || error.message || 'Failed to generate flashcards.');
      }

      // Handle Queue
      if (data?.status === 'queued') {
        const qId = data.queueId;
        setQueueStatus('Waiting in Queue...');

        let settled = false;
        const channel = supabase.channel(`queue_${qId}`);
        const queueTimeout = setTimeout(async () => {
          if (settled) return;
          settled = true;
          supabase.removeChannel(channel);
          if (qId) {
            await supabase.from('generation_queue').update({ status: 'failed' }).eq('id', qId);
          }
          setQueueStatus(null);
          setIsGenerating(false);
          setNeoAlertState({
            title: 'Queue Timed Out',
            message: 'The generation queue took too long. Stuck items were cleared — please try again.',
          });
        }, 60_000);

        // Listen to Database Trigger changing it to 'your_turn'
        channel
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'generation_queue', filter: `id=eq.${qId}` },
            (payload) => {
              if (settled) return;
              if (payload.new.status === 'your_turn') {
                settled = true;
                clearTimeout(queueTimeout);
                supabase.removeChannel(channel);
                setQueueStatus('Your turn! Processing...');
                void triggerGeneration(qId);
              } else if (payload.new.status === 'failed') {
                settled = true;
                clearTimeout(queueTimeout);
                supabase.removeChannel(channel);
                setQueueStatus(null);
                setIsGenerating(false);
                setNeoAlertState({
                  title: 'AI Generation Error',
                  message: 'Queued generation failed. Please try again.',
                });
              }
            }
          )
          .subscribe();
        return; // Exit early, keep isGenerating true!
      }

      if (data?.flashcards) {
        const nextChunk = effectiveChunkIndex + 1;
        setChunkIndex(nextChunk);
        void AsyncStorage.setItem(`flashcards_chunk_${fileHash}_${questionType}`, nextChunk.toString());
        setSessionFlashcards(data.flashcards);
        setQueueStatus(null);
        setIsGenerating(false);

        // Save to per-style cache (plus legacy key for MCQ)
        const styleCacheKey = `flashcards_${fileHash}_${questionType}`;
        AsyncStorage.getItem(styleCacheKey).then(async (existing) => {
          let arr = [];
          if (existing) arr = JSON.parse(existing);
          arr = [...arr, ...data.flashcards];
          await AsyncStorage.setItem(styleCacheKey, JSON.stringify(arr));
          if (questionType === 'mcq') {
            await AsyncStorage.setItem(`flashcards_${fileHash}`, JSON.stringify(arr));
          }
          void syncCloudWorkspaceFromLocal();
        }).catch(console.warn);

        setIsSessionActive(true);
        setIsAIModalOpen(false);
      }
      else if (data?.error) {
        throw new Error(data.error);
      }
    } catch (err: any) {
      setNeoAlertState({ title: 'AI Generation Error', message: err.message });
      setQueueStatus(null);
      setIsGenerating(false);
    }
  };

  // ── Study Settings ──
  const [fcTimerSecs, setFcTimerSecs] = useState('10');
  const [fcSessionTimerMins, setFcSessionTimerMins] = useState('0');
  const [fcSkipEnabled, setFcSkipEnabled] = useState(true);
  const [questionType, setQuestionType] = useState<StudyQuestionMode>('mcq');
  const [pomoReviewMins, setPomoReviewMins] = useState('20');
  const [pomoRestMins, setPomoRestMins] = useState('5');
  const [chunkIndex, setChunkIndex] = useState(0);

  // Restore chunkIndex per card style
  useEffect(() => {
    setChunkIndex(0);
    AsyncStorage.getItem(`flashcards_chunk_${fileHash}_${questionType}`).then(idx => {
      if (idx) setChunkIndex(parseInt(idx, 10) || 0);
    });
  }, [fileHash, questionType]);

  // ── Global Pomodoro Timer Effect handles ticking in App.tsx ──
  const formatPomoTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  // Auto-finish is handled globally in App.tsx

  // ── Active Flashcard Session ──
  const [sessionFlashcards, setSessionFlashcards] = useState<FlashcardMCQ[]>([]);
  const [isSessionActive, setIsSessionActive] = useState(false);

  // ── Custom Neo Alert ──
  const [neoAlertState, setNeoAlertState] = useState<{ title: string; message: string; buttons?: NeoAlertButton[] } | null>(null);

  // ─────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────
  return (
    <View style={[styles.container, { backgroundColor: theme.primary }]}>
      <StatusBar hidden={isLandscape || !isToolbarsVisible} />

      {/* ── TOP BAR ───────────────────────────────────────────────── */}
      {isToolbarsVisible && (
        <View style={[styles.topBar, { paddingTop: isLandscape ? 6 : insets.top + 2, paddingBottom: isLandscape ? 12 : 8, backgroundColor: isReadingPomoActive ? (readingPomoMode === 'break' ? '#4ECDC4' : theme.primary) : theme.primary }]}>
          <View style={styles.iconBtnWrapper}>
            <View style={[styles.iconBtnShadow, { backgroundColor: theme.border }]} />
            <Pressable
              style={({ pressed }) => [styles.iconBtn, { backgroundColor: theme.primary, borderColor: theme.border, opacity: isReadingPomoActive ? 0.5 : 1 }, pressed && styles.pressed]}
              onPress={() => {
                if (isReadingPomoActive) {
                  setNeoAlertState({ title: 'Focus Lock', message: 'You are in a focus session. Finish it before leaving!' });
                  return;
                }
                onClose();
              }}
            >
              <Feather name="arrow-left" size={22} color={theme.text} />
            </Pressable>
          </View>

          <Text style={[styles.headerTitle, { color: isReadingPomoActive && readingPomoMode !== 'focus' ? '#FFF' : theme.text }]} numberOfLines={1}>
            {isReadingPomoActive
              ? (readingPomoMode === 'focus' ? `FOCUS - ${formatPomoTime(readingPomoTimeLeft)}` : `BREAK - ${formatPomoTime(readingPomoTimeLeft)}`)
              : (activeFile?.name || 'Reviewer')}
          </Text>

          {!isReadingPomoActive && (
            <Pressable
              onPress={() => setMode((prev) => (prev === 'read' ? 'edit' : 'read'))}
              style={({ pressed }) => [
                styles.modeBadge,
                {
                  backgroundColor:
                    mode === 'edit'
                      ? '#FFE9A6'
                      : mode === 'draw'
                        ? '#FF6B8B'
                        : mode === 'highlight'
                          ? '#FFCC00'
                          : mode === 'comment'
                            ? '#FF9500'
                            : '#E8F8F5',
                  borderColor: theme.border,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text style={{ fontSize: 11, fontWeight: '900', color: theme.text }}>
                {mode === 'edit' ? 'EDIT' : mode === 'draw' ? 'DRAW' : mode === 'highlight' ? 'HLGHT' : mode === 'comment' ? 'NOTE' : 'READ'}
              </Text>
            </Pressable>
          )}

          <View style={{ flexDirection: 'row', gap: 10 }}>
            {viewerUrl && (
              <View style={styles.iconBtnWrapper}>
                <View style={[styles.iconBtnShadow, { backgroundColor: theme.border }]} />
                <Pressable
                  style={({ pressed }) => [styles.iconBtn, { backgroundColor: viewMode === 'extracted' ? '#4ECDC4' : theme.primary, borderColor: theme.border }, pressed && styles.pressed]}
                  onPress={extractDocument}>
                  <Feather name={viewMode === 'extracted' ? 'file-text' : 'type'} size={18} color={viewMode === 'extracted' ? '#FFF' : theme.text} />
                </Pressable>
              </View>
            )}

            <View style={styles.iconBtnWrapper}>
              <View style={[styles.iconBtnShadow, { backgroundColor: theme.border }]} />
              <Pressable style={({ pressed }) => [styles.iconBtn, { backgroundColor: theme.primary, borderColor: theme.border }, pressed && styles.pressed]} onPress={toggleToolbars}>
                <Feather name={isToolbarsVisible ? 'maximize' : 'minimize'} size={18} color={theme.text} />
              </Pressable>
            </View>
          </View>
        </View>
      )}

      {/* ── Document (RichEditor) ──────────────────────────────────── */}
      <View style={[styles.editorContainer, !isToolbarsVisible && { paddingTop: isLandscape ? 4 : insets.top }, isLandscape && isToolbarsVisible && mode === 'read' && { paddingLeft: 62 }]}>
        {isReadingPomoActive && readingPomoMode === 'break' && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: '#4ECDC4', zIndex: 999, justifyContent: 'center', alignItems: 'center' }]}>
            <Feather name="coffee" size={80} color="#FFF" />
            <Text style={{ fontSize: 32, fontWeight: '900', color: '#FFF', marginTop: 20 }}>Take a breather!</Text>
            <Text style={{ fontSize: 18, fontWeight: '700', color: '#FFF', marginTop: 10, textAlign: 'center', paddingHorizontal: 20 }}>
              Look away from the screen, stretch, and relax.
            </Text>
          </View>
        )}
        {isLoading ? (
          <View style={styles.loadingBox}>
            <View style={{ position: 'relative' }}>
              <View style={{ position: 'absolute', top: 4, left: 4, right: -4, bottom: -4, borderRadius: 16, backgroundColor: theme.border }} />
              <View style={{ backgroundColor: '#FFFDF9', borderWidth: 3.5, borderColor: theme.border, borderRadius: 16, paddingHorizontal: 24, paddingVertical: 18, alignItems: 'center', gap: 10 }}>
                <ActivityIndicator size="large" color="#000" />
                <Text style={{ color: theme.text, fontSize: 15, fontWeight: '900' }}>Loading & preparing document…</Text>
              </View>
            </View>
          </View>
        ) : viewerUrl && viewMode === 'original' ? (
          // WKWebView renders PDFs inline; Android's WebView cannot, and no
          // WebView can render .docx/.pptx. Those hand off to the device's own
          // viewer instead of routing the file through a third party.
          Platform.OS !== 'android' && activeFile?.name?.toLowerCase().endsWith('.pdf') ? (
            <WebView
              source={{ uri: viewerUrl }}
              style={[styles.scrollView, { flex: 1, backgroundColor: theme.primary, opacity: 0.99 }]}
              startInLoadingState={true}
              scalesPageToFit={true}
              injectedJavaScript={`
                const meta = document.createElement('meta');
                meta.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=5.0, user-scalable=yes');
                meta.setAttribute('name', 'viewport');
                document.getElementsByTagName('head')[0].appendChild(meta);
                true;
              `}
              onScroll={(e: any) => {
                const y = e.nativeEvent.contentOffset.y;
                scrollYShared.value = y;
                setScrollY(y);
              }}
              renderLoading={() => (
                <View style={[styles.loadingBox, { position: 'absolute', width: '100%', height: '100%' }]}>
                  <Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>Loading preview…</Text>
                </View>
              )}
            />
          ) : (
            <View style={styles.loadingBox}>
              <View style={[styles.actionBtnWrapper, { alignSelf: 'stretch', marginLeft: 24, marginRight: 78 }]}>
                <View style={[styles.actionBtnShadow, { backgroundColor: theme.border }]} />
                <Pressable
                  style={({ pressed }) => [styles.actionBtn, { backgroundColor: '#FFE9A6', borderColor: theme.border }, pressed && styles.pressed]}
                  onPress={() => { void Linking.openURL(viewerUrl); }}
                >
                  <Text style={[styles.actionBtnText, { color: theme.text }]}>Open document</Text>
                </Pressable>
              </View>
            </View>
          )
        ) : mode === 'edit' ? (
          <RichEditor
            key={`${fileHash || 'editor'}-${viewMode}`}
            ref={richText}
            initialContentHTML=""
            disabled={!isEditMode}
            useContainer={false}
            editorStyle={{
              backgroundColor: theme.primary,
              color: theme.text,
              contentCSSText: `font-size:17px;line-height:30px;font-weight:500;font-family:sans-serif;padding-top:12px;padding-bottom:28px;padding-left:16px;padding-right:16px;`,
            }}
            style={[styles.scrollView, { opacity: 0.99 }]}
            editorInitializedCallback={() => {
              setEditorReady(true);
              const content = (viewerUrl && viewMode === 'extracted') ? extractedContent : (pendingContent.current ?? fileContent);
              if (content) { richText.current?.setContentHTML(content); pendingContent.current = null; }
            }}
          />
        ) : (
          <Animated.ScrollView
            key={`scroll-${fileHash || 'reader'}`}
            style={[styles.scrollView, { backgroundColor: theme.primary }]}
            contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 14, paddingBottom: 40 }}
            scrollEventThrottle={16}
            onScroll={scrollHandler}
            showsVerticalScrollIndicator={true}
          >
            <Text selectable style={{ fontSize: 17, lineHeight: 30, fontWeight: '500', color: theme.text }}>
              {htmlToReadableText((viewerUrl && viewMode === 'extracted' ? extractedContent : fileContent) || '')}
            </Text>
          </Animated.ScrollView>
        )}

        {/* ── Native Skia GPU Drawing, Highlighting & Sticky Notes Layer ── */}
        <SkiaCanvasOverlay
          paths={paths}
          onPathsChange={(newPaths) => {
            setPaths(newPaths);
            setRedoStack([]);
            savePaths(newPaths);
          }}
          scrollY={scrollY}
          scrollYShared={scrollYShared}
          mode={mode}
          drawColor={drawColor}
          drawSize={drawSize}
          drawOpacity={drawOpacity}
          isEraser={isEraser}
          isHighlighter={isHighlighter}
          highlightColor={highlightColor}
          stickyNotes={stickyNotes}
          onAddNoteTap={(pt) => {
            setPendingNote(pt);
            setNoteText('');
          }}
          onOpenNote={(note) => {
            setViewingNote(note);
          }}
          theme={theme}
        />
        {/* ── RIGHT SIDEBAR (inside editorContainer) ── */}
        {isToolbarsVisible && (
          <Animated.View style={[styles.rightSidebar, { top: 10 }, rightBarStyle]}>

            {/* ── READ mode: Collapsible floating tool dock ── */}
            {mode === 'read' && (
              !isDockOpen ? (
                <SideBtn icon="sliders" color="#FFE9A6" borderColor={theme.border} onPress={() => setIsDockOpen(true)} />
              ) : (
                <>
                  <SideBtn icon="x" color="#FFF" borderColor={theme.border} onPress={() => setIsDockOpen(false)} />
                  <SideBtn icon="edit-2" color="#FFE9A6" borderColor={theme.border} onPress={() => { setIsEditMode(true); setModeSafe('edit'); }} />
                  <SideBtn icon="pen-tool" color="#FFB3C1" borderColor={theme.border} onPress={() => setModeSafe('draw')} />
                  <SideBtn icon="marker" color="#FFCC00" borderColor={theme.border} isMaterial={true} onPress={() => setModeSafe('highlight')} />
                  <SideBtn icon="message-circle" color="#FFD580" borderColor={theme.border} onPress={() => setModeSafe('comment')} />
                  <SideBtn icon={isSpeaking ? 'square' : 'volume-2'} color={isSpeaking ? '#FF6B8B' : '#B8E986'} borderColor={theme.border} onPress={toggleSpeech} />
                </>
              )
            )}

            {/* ── EDIT mode: formatting tools ── */}
            {mode === 'edit' && (
              <>
                {/* Done / exit edit */}
                <SideBtn icon="check" color="#B8E986" borderColor={theme.border} onPress={toggleEditMode} />
                <View style={styles.sidebarDivider} />
                {EDIT_ACTIONS.map(({ action, icon }) => (
                  <SideBtnSmall key={action} icon={icon} borderColor={theme.border} theme={theme}
                    onPress={() => richText.current?.sendAction(action, 'result')} />
                ))}
              </>
            )}

            {/* ── DRAW mode: draw tools ── */}
            {mode === 'draw' && (
              <View style={{ alignItems: 'center' }}>
                <SideBtn icon="x" color="#FF3B30" borderColor={theme.border} onPress={() => { setModeSafe('read'); setIsEraser(false); setIsHighlighter(false); setActiveDrawTool(null); }} />
                <View style={styles.sidebarDivider} />

                {/* Color Picker Toggle */}
                <View style={{ position: 'relative' }}>
                  <Pressable onPress={() => setActiveDrawTool(a => a === 'color' ? null : 'color')}
                    style={[styles.colorDot, { backgroundColor: drawColor, borderColor: theme.border, borderWidth: 2.5, marginVertical: 4 }]} />

                  {/* Horizontal Sub-menu for Colors */}
                  {activeDrawTool === 'color' && (
                    <View style={[styles.drawSubMenu, { backgroundColor: theme.primary, borderColor: theme.border, right: 45, top: 0, width: 150, flexWrap: 'wrap', flexDirection: 'row', gap: 6 }]}>
                      {DRAW_COLORS.map(c => (
                        <Pressable key={c} onPress={() => { setDrawColor(c); setIsEraser(false); setActiveDrawTool(null); }}
                          style={[styles.colorDot, { width: 24, height: 24, backgroundColor: c, borderColor: drawColor === c ? '#000' : '#CCC', borderWidth: drawColor === c ? 2 : 1 }]} />
                      ))}
                    </View>
                  )}
                </View>

                {/* Stroke Size Toggle */}
                <View style={{ position: 'relative' }}>
                  <Pressable onPress={() => setActiveDrawTool(a => a === 'size' ? null : 'size')}
                    style={[styles.sizeBtn, { backgroundColor: '#FFF', borderColor: theme.border, marginVertical: 4 }]}>
                    <Text style={{ fontSize: 11, fontWeight: '900', color: theme.text }}>
                      {STROKE_SIZES.find(s => s.value === drawSize)?.label || 'M'}
                    </Text>
                  </Pressable>

                  {activeDrawTool === 'size' && (
                    <View style={[styles.drawSubMenu, { backgroundColor: theme.primary, borderColor: theme.border, right: 45, top: 0 }]}>
                      {STROKE_SIZES.map(({ label, value }) => (
                        <Pressable key={label} onPress={() => { setDrawSize(value); setActiveDrawTool(null); }}
                          style={[styles.sizeBtn, { backgroundColor: drawSize === value ? theme.text : '#FFF', borderColor: theme.border }]}>
                          <Text style={{ fontSize: 11, fontWeight: '900', color: drawSize === value ? theme.primary : theme.text }}>{label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>

                {/* Opacity Toggle */}
                <View style={{ position: 'relative' }}>
                  <Pressable onPress={() => setActiveDrawTool(a => a === 'opacity' ? null : 'opacity')}
                    style={[styles.sizeBtn, { backgroundColor: '#FFF', borderColor: theme.border, marginVertical: 4 }]}>
                    <Text style={{ fontSize: 9, fontWeight: '900', color: theme.text }}>
                      {drawOpacity === 1.0 ? '●●●' : drawOpacity === 0.6 ? '●●○' : '●○○'}
                    </Text>
                  </Pressable>

                  {activeDrawTool === 'opacity' && (
                    <View style={[styles.drawSubMenu, { backgroundColor: theme.primary, borderColor: theme.border, right: 45, top: 0 }]}>
                      {([1.0, 0.6, 0.3] as const).map(op => (
                        <Pressable key={op} onPress={() => { setDrawOpacity(op); setActiveDrawTool(null); }}
                          style={[styles.sizeBtn, { backgroundColor: drawOpacity === op ? theme.text : '#FFF', borderColor: theme.border }]}>
                          <Text style={{ fontSize: 9, fontWeight: '900', color: drawOpacity === op ? theme.primary : theme.text }}>
                            {op === 1.0 ? '●●●' : op === 0.6 ? '●●○' : '●○○'}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>

                <View style={styles.sidebarDivider} />
                <View style={{ gap: 8 }}>
                  <SideBtnSmall icon="eraser" isMaterial={true} borderColor={theme.border} theme={theme} highlight={isEraser} highlightColor="#FF6B8B"
                    onPress={() => { setIsEraser(e => !e); setIsHighlighter(false); setActiveDrawTool(null); }} />
                  <SideBtnSmall icon="marker" isMaterial={true} borderColor={theme.border} theme={theme} highlight={isHighlighter} highlightColor="#FFCC00"
                    onPress={() => { setIsHighlighter(e => !e); setIsEraser(false); setActiveDrawTool(null); }} />
                  <SideBtnSmall icon="rotate-ccw" borderColor={theme.border} theme={theme} onPress={undoDraw} />
                  <SideBtnSmall icon="rotate-cw" borderColor={theme.border} theme={theme} onPress={redoDraw} />
                  <SideBtnSmall icon="trash-2" borderColor={theme.border} theme={theme} iconColor="#FF3B30" onPress={() => clearInk('pen')} />
                </View>
              </View>
            )}

            {/* ── HIGHLIGHT mode: highlight tools ── */}
            {mode === 'highlight' && (
              <View style={{ alignItems: 'center' }}>
                <SideBtn icon="x" color="#FF6B8B" borderColor={theme.border} onPress={() => setModeSafe('read')} />
                <View style={styles.sidebarDivider} />
                <View style={{ gap: 8 }}>
                  <SideBtnSmall icon="eraser" isMaterial={true} borderColor={theme.border} theme={theme} highlight={isEraser} highlightColor="#FF6B8B"
                    onPress={() => { setIsEraser(e => !e); setIsHighlighter(false); setActiveDrawTool(null); }} />
                  <SideBtnSmall icon="rotate-ccw" borderColor={theme.border} theme={theme} onPress={undoDraw} />
                  <SideBtnSmall icon="rotate-cw" borderColor={theme.border} theme={theme} onPress={redoDraw} />
                  <SideBtnSmall icon="trash-2" borderColor={theme.border} theme={theme} iconColor="#FF3B30" onPress={() => clearInk('highlight')} />
                </View>
              </View>
            )}

            {/* ── COMMENT mode ── */}
            {mode === 'comment' && (
              <SideBtn icon="check" color="#FF9500" borderColor={theme.border} onPress={() => setModeSafe('read')} />
            )}
          </Animated.View>
        )}
      </View>

      {/* ── LANDSCAPE LEFT RAIL (minimized, icons-only) ───────────── */}
      {isLandscape && isToolbarsVisible && mode === 'read' && (
        <View style={{ position: 'absolute', left: 10, top: 0, bottom: 0, justifyContent: 'center', gap: 10, zIndex: 40 }}>
          <Pressable
            onPress={() => setIsPomodoroModalOpen(true)}
            accessibilityLabel="Pomodoro Timer"
            style={({ pressed }) => [{ width: 42, height: 42, borderRadius: 12, borderWidth: 2.5, borderBottomWidth: 4, borderRightWidth: 4, borderColor: theme.border, backgroundColor: '#FFD580', alignItems: 'center', justifyContent: 'center' }, pressed && styles.pressed]}
          >
            <Feather name="clock" size={18} color={theme.text} />
          </Pressable>

          <Pressable
            onPress={async () => {
              try {
                const candidateKeys = [
                  `flashcards_${fileHash}_${questionType}`,
                  `flashcards_${fileHash}`,
                  `flashcards_${fileHash}_mcq`,
                  `flashcards_${fileHash}_identification`,
                  `flashcards_${fileHash}_fill_blank`,
                  `flashcards_${fileHash}_mixed`,
                ];
                for (const key of candidateKeys) {
                  const existing = await AsyncStorage.getItem(key);
                  if (existing) {
                    const parsed = JSON.parse(existing);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                      setSessionFlashcards(parsed);
                      setIsCachedModalOpen(true);
                      return;
                    }
                  }
                }
                setNeoAlertState({ title: 'Offline Flashcards', message: 'No offline flashcards found! Please generate some using AI first.' });
              } catch {
                setNeoAlertState({ title: 'Error', message: 'Failed to load offline flashcards.' });
              }
            }}
            accessibilityLabel="Offline Decks"
            style={({ pressed }) => [{ width: 42, height: 42, borderRadius: 12, borderWidth: 2.5, borderBottomWidth: 4, borderRightWidth: 4, borderColor: theme.border, backgroundColor: '#4ECDC4', alignItems: 'center', justifyContent: 'center' }, pressed && styles.pressed]}
          >
            <Feather name="layers" size={18} color={theme.text} />
          </Pressable>

          <Pressable
            onPress={() => setIsAIModalOpen(true)}
            accessibilityLabel="Generate Flashcards"
            style={({ pressed }) => [{ width: 42, height: 42, borderRadius: 12, borderWidth: 2.5, borderBottomWidth: 4, borderRightWidth: 4, borderColor: theme.border, backgroundColor: '#FFE9A6', alignItems: 'center', justifyContent: 'center' }, pressed && styles.pressed]}
          >
            <Feather name="zap" size={18} color={theme.text} />
          </Pressable>
        </View>
      )}

      {/* ── BOTTOM BAR: portrait read mode only ───────────────────── */}
      {!isLandscape && isToolbarsVisible && mode === 'read' && (
        <View style={[styles.bottomToolbar, { paddingBottom: Platform.OS === 'android' ? 1 : Math.max(insets.bottom, 6) }]}>
          <View style={[styles.bottomActionsRow, { gap: 10 }]}>

            {/* Pomodoro Settings */}
            <View style={{ flex: 1, position: 'relative' }}>
              <View style={[styles.actionBtnShadow, { backgroundColor: theme.border, borderRadius: 12, top: 3, left: 3, right: -3, bottom: -3 }]} />
              <Pressable
                style={({ pressed }) => [styles.actionBtn, { height: 46, flexDirection: 'row', backgroundColor: '#FFD580', borderColor: theme.border, borderRadius: 12, gap: 6 }, pressed && styles.pressed]}
                onPress={() => setIsPomodoroModalOpen(true)}
              >
                <Feather name="clock" size={18} color={theme.text} />
                <Text style={{ fontWeight: '900', fontSize: 13, color: theme.text }}>Timer</Text>
              </Pressable>
            </View>

            {/* Cached Flashcards */}
            <View style={{ flex: 1, position: 'relative' }}>
              <View style={[styles.actionBtnShadow, { backgroundColor: theme.border, borderRadius: 12, top: 3, left: 3, right: -3, bottom: -3 }]} />
              <Pressable
                style={({ pressed }) => [styles.actionBtn, { height: 46, flexDirection: 'row', backgroundColor: '#4ECDC4', borderColor: theme.border, borderRadius: 12, gap: 6 }, pressed && styles.pressed]}
                onPress={async () => {
                  try {
                    const candidateKeys = [
                      `flashcards_${fileHash}_${questionType}`,
                      `flashcards_${fileHash}`,
                      `flashcards_${fileHash}_mcq`,
                      `flashcards_${fileHash}_identification`,
                      `flashcards_${fileHash}_fill_blank`,
                      `flashcards_${fileHash}_mixed`,
                    ];
                    for (const key of candidateKeys) {
                      const existing = await AsyncStorage.getItem(key);
                      if (existing) {
                        const parsed = JSON.parse(existing);
                        if (Array.isArray(parsed) && parsed.length > 0) {
                          setSessionFlashcards(parsed);
                          setIsCachedModalOpen(true);
                          return;
                        }
                      }
                    }
                    setNeoAlertState({ title: 'Offline Flashcards', message: 'No offline flashcards found! Please generate some using AI first.' });
                  } catch {
                    setNeoAlertState({ title: 'Error', message: 'Failed to load offline flashcards.' });
                  }
                }}
              >
                <Feather name="layers" size={18} color={theme.text} />
                <Text style={{ fontWeight: '900', fontSize: 13, color: theme.text }}>Decks</Text>
              </Pressable>
            </View>

            {/* AI Flashcards */}
            <View style={{ flex: 1.35, position: 'relative' }}>
              <View style={[styles.actionBtnShadow, { backgroundColor: theme.border, borderRadius: 12, top: 3, left: 3, right: -3, bottom: -3 }]} />
              <Pressable
                style={({ pressed }) => [styles.actionBtn, { height: 46, flexDirection: 'row', backgroundColor: '#FFE9A6', borderColor: theme.border, borderRadius: 12, gap: 6 }, pressed && styles.pressed]}
                onPress={() => setIsAIModalOpen(true)}
              >
                <Feather name="zap" size={18} color={theme.text} />
                <Text style={{ fontWeight: '900', fontSize: 14, color: theme.text }}>Generate</Text>
              </Pressable>
            </View>

          </View>
        </View>
      )}

      {/* ── Floating Comment Hint ── */}
      {mode === 'comment' && (
        <View style={[styles.floatingToast, { backgroundColor: '#FF9500', borderColor: theme.border, bottom: Math.max(insets.bottom, 20) + 20 }]}>
          <Feather name="info" size={16} color="#FFF" style={{ marginRight: 8 }} />
          <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>Tap anywhere to pin a note</Text>
        </View>
      )}

      {/* ── FLOATING RESTORE (full-screen) ──────────────────────── */}
      {!isToolbarsVisible && (
        <View style={[styles.iconBtnWrapper, { position: 'absolute', top: Math.max(insets.top + 10, 20), right: 20, zIndex: 1000 }]}>
          <View style={[styles.iconBtnShadow, { backgroundColor: theme.border }]} />
          <Pressable
            style={({ pressed }) => [styles.iconBtn, { backgroundColor: theme.primary, borderColor: theme.border, opacity: 0.85 }, pressed && styles.pressed]}
            onPress={showToolbars}
          >
            <Feather name="minimize" size={20} color={theme.text} />
          </Pressable>
        </View>
      )}

      {/* ── Note input dialog ─────────────────────────────────────── */}
      {pendingNote && (
        <Modal transparent animationType="fade" visible>
          <KeyboardAvoidingView style={styles.noteModalOuter} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={[styles.noteModalBox, { backgroundColor: theme.primary, borderColor: theme.border }]}>
              <Text style={[styles.noteModalTitle, { color: theme.text }]}>📌 Add sticky note</Text>
              <TextInput
                style={[styles.noteInput, { color: theme.text, borderColor: theme.border }]}
                placeholder="Type your note here..."
                placeholderTextColor="#999"
                multiline
                autoFocus
                value={noteText}
                onChangeText={setNoteText}
              />
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 15 }}>
                <Pressable style={[styles.noteBtn, { backgroundColor: '#EEE', borderColor: theme.border }]} onPress={() => setPendingNote(null)}>
                  <Text style={{ fontWeight: '800', color: '#555' }}>Cancel</Text>
                </Pressable>
                <Pressable style={[styles.noteBtn, { backgroundColor: '#FF9500', borderColor: theme.border, flex: 1 }]} onPress={saveNote}>
                  <Text style={{ fontWeight: '900', color: '#FFF' }}>Save Note</Text>
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      )}

      {/* ── View note dialog ─────────────────────────────────────── */}
      {viewingNote && (
        <Modal transparent animationType="fade" visible>
          <Pressable style={styles.noteModalOuter} onPress={() => setViewingNote(null)}>
            <View style={[styles.noteModalBox, { backgroundColor: theme.primary, borderColor: theme.border }]}>
              <Text style={[styles.noteModalTitle, { color: theme.text }]}>📌 Sticky Note</Text>
              <Text style={{ color: theme.text, fontSize: 16, fontWeight: '500', marginBottom: 20 }}>{viewingNote.text}</Text>
              <Pressable style={[styles.noteBtn, { backgroundColor: '#4ECDC4', borderColor: theme.border }]} onPress={() => deleteNote(viewingNote.id)}>
                <Text style={{ fontWeight: '900', color: theme.text }}>Delete Note</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
      )}

      {/* ── Cached Flashcards Setup Modal ─────────────────────────────────────────────── */}
      {/* ── Compact Offline Flashcards Modal ─────────────────────────────── */}
      <Modal visible={isCachedModalOpen} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setIsCachedModalOpen(false)}>
        <Pressable style={[styles.modalOverlay, isLandscape && { justifyContent: 'center', padding: 14 }]} onPress={() => setIsCachedModalOpen(false)}>
          <View
            style={[
              styles.modalContent,
              { backgroundColor: theme.primary, padding: isLandscape ? 14 : 16, maxHeight: isLandscape ? '92%' : '82%' },
              isLandscape && { borderRadius: 20, borderBottomWidth: 4, paddingBottom: 14, maxWidth: 660, width: '94%' },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={[styles.modalHeader, { marginBottom: isLandscape ? 8 : 10 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Text style={[styles.modalTitle, { color: theme.text, fontSize: isLandscape ? 18 : 20 }]}>Offline Deck</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#E8F8F5', borderWidth: 2, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                  <Feather name="hard-drive" size={11} color="#000" />
                  <Text style={{ fontSize: 11, fontWeight: '900', color: '#000' }}>Cached</Text>
                </View>
              </View>
              <Pressable onPress={() => setIsCachedModalOpen(false)} style={{ padding: 4 }}>
                <Feather name="x" size={20} color={theme.text} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View key={isCachedModalOpen ? (isLandscape ? 'cache-L' : 'cache-P') : 'cache'} style={isLandscape ? { flexDirection: 'row', gap: 10, alignItems: 'flex-start' } : undefined}>
                <View style={isLandscape ? { flex: 0.95 } : undefined}>
                  {/* Card Style Selector for Offline Deck */}
                  <View style={[styles.settingRow, { borderColor: theme.border, padding: 10, marginBottom: 8, flexDirection: 'column', alignItems: 'stretch' }]}>
                    <Text style={{ fontSize: 12, fontWeight: '900', color: theme.text, marginBottom: 6 }}>Card Style</Text>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: isLandscape ? 'wrap' : 'nowrap' }}>
                      {([
                        { id: 'mcq', label: 'MCQ' },
                        { id: 'identification', label: 'Identify' },
                        { id: 'fill_blank', label: 'Fill Blank' },
                        { id: 'mixed', label: 'Mixed' },
                      ] as const).map((mode) => {
                        const active = questionType === mode.id;
                        return (
                          <Pressable
                            key={mode.id}
                            onPress={async () => {
                              setQuestionType(mode.id);
                              try {
                                if (mode.id === 'mixed') {
                                  const allKeys = [
                                    `flashcards_${fileHash}_mixed`,
                                    `flashcards_${fileHash}_mcq`,
                                    `flashcards_${fileHash}_identification`,
                                    `flashcards_${fileHash}_fill_blank`,
                                    `flashcards_${fileHash}`,
                                  ];
                                  const combined: FlashcardMCQ[] = [];
                                  const seenQ = new Set<string>();
                                  for (const k of allKeys) {
                                    const raw = await AsyncStorage.getItem(k);
                                    if (!raw) continue;
                                    const arr = JSON.parse(raw);
                                    if (!Array.isArray(arr)) continue;
                                    for (const item of arr) {
                                      const qKey = String(item?.question || '').trim().toLowerCase();
                                      if (!qKey || seenQ.has(qKey)) continue;
                                      seenQ.add(qKey);
                                      combined.push(item);
                                    }
                                  }
                                  if (combined.length > 0) {
                                    setSessionFlashcards(combined);
                                  }
                                  return;
                                }
                                const styleRaw = await AsyncStorage.getItem(`flashcards_${fileHash}_${mode.id}`);
                                if (styleRaw) {
                                  const parsed = JSON.parse(styleRaw);
                                  if (Array.isArray(parsed) && parsed.length > 0) {
                                    setSessionFlashcards(parsed);
                                  }
                                }
                              } catch {
                                // Keep current cached deck and play in selected studyMode
                              }
                            }}
                            style={({ pressed }) => [
                              {
                                flex: 1,
                                minWidth: isLandscape ? '45%' : 0,
                                paddingVertical: 7,
                                borderRadius: 8,
                                borderWidth: 2,
                                borderColor: theme.border,
                                backgroundColor: active ? '#B19BFF' : '#FFF',
                                alignItems: 'center',
                              },
                              pressed && styles.pressed,
                            ]}
                          >
                            <Text style={{ fontSize: 12, fontWeight: active ? '900' : '700', color: '#000' }}>
                              {mode.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <Pressable
                    onPress={() => setFcSkipEnabled((v) => !v)}
                    style={[styles.settingRow, { borderColor: theme.border, paddingHorizontal: 10, paddingVertical: 7, marginBottom: isLandscape ? 0 : 8, backgroundColor: fcSkipEnabled ? '#FFF8DC' : '#FFF' }]}
                  >
                    <Feather name="skip-forward" size={15} color="#000" style={{ marginRight: 8 }} />
                    <Text style={{ flex: 1, fontSize: 12, fontWeight: '800', color: '#000' }}>Allow Skipping</Text>
                    <Switch value={fcSkipEnabled} onValueChange={setFcSkipEnabled} trackColor={{ false: '#d1d1d1', true: '#FFD166' }} thumbColor="#000" />
                  </Pressable>
                </View>

                <View style={isLandscape ? { flex: 1.1 } : undefined}>
                  {/* Combined Card & Session Timers */}
                  <View style={[styles.settingRow, { borderColor: theme.border, padding: 10, marginBottom: 8, flexDirection: 'column', alignItems: 'stretch' }]}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                      <Text style={{ fontSize: 12, fontWeight: '900', color: theme.text }}>Card Timer</Text>
                      <Text style={{ fontSize: 11, fontWeight: '900', color: theme.textSecondary }}>
                        {fcTimerSecs === '0' || !fcTimerSecs ? 'Off' : `${fcTimerSecs}s`}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 5, marginBottom: 8 }}>
                      {['0', '10', '20', '30', '60'].map((sec) => {
                        const active = fcTimerSecs === sec;
                        return (
                          <Pressable
                            key={sec}
                            onPress={() => setFcTimerSecs(sec)}
                            style={({ pressed }) => [
                              {
                                flex: 1,
                                paddingVertical: 5,
                                borderRadius: 8,
                                borderWidth: 2,
                                borderColor: theme.border,
                                backgroundColor: active ? '#FFD166' : '#FFF',
                                alignItems: 'center',
                              },
                              pressed && styles.pressed,
                            ]}
                          >
                            <Text style={{ fontSize: 11, fontWeight: active ? '900' : '700', color: '#000' }}>
                              {sec === '0' ? 'Off' : `${sec}s`}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={{ height: 1.5, backgroundColor: theme.border, opacity: 0.18, marginBottom: 6 }} />

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                      <Text style={{ fontSize: 12, fontWeight: '900', color: theme.text }}>Session Timer</Text>
                      <Text style={{ fontSize: 11, fontWeight: '900', color: theme.textSecondary }}>
                        {fcSessionTimerMins === '0' || !fcSessionTimerMins ? 'Off' : `${fcSessionTimerMins}m`}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 5 }}>
                      {['0', '5', '10', '15', '30'].map((mins) => {
                        const active = fcSessionTimerMins === mins;
                        return (
                          <Pressable
                            key={mins}
                            onPress={() => setFcSessionTimerMins(mins)}
                            style={({ pressed }) => [
                              {
                                flex: 1,
                                paddingVertical: 5,
                                borderRadius: 8,
                                borderWidth: 2,
                                borderColor: theme.border,
                                backgroundColor: active ? '#4ECDC4' : '#FFF',
                                alignItems: 'center',
                              },
                              pressed && styles.pressed,
                            ]}
                          >
                            <Text style={{ fontSize: 11, fontWeight: active ? '900' : '700', color: '#000' }}>
                              {mins === '0' ? 'Off' : `${mins}m`}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={[styles.actionBtnWrapper, { marginTop: 2 }]}>
                    <View style={[styles.actionBtnShadow, { backgroundColor: theme.border }]} />
                    <Pressable
                      style={({ pressed }) => [styles.actionBtn, { backgroundColor: '#B8E986', borderColor: theme.border, paddingVertical: isLandscape ? 11 : 14 }, pressed && styles.pressed]}
                      onPress={() => {
                        setIsCachedModalOpen(false);
                        setIsSessionActive(true);
                      }}
                    >
                      <Text style={[styles.actionBtnText, { color: theme.text }]}>Start Session</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      {/* ── Compact Study Setup Modal ─────────────────────────────────────── */}
      <Modal visible={isAIModalOpen} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setIsAIModalOpen(false)}>
        <Pressable style={[styles.modalOverlay, isLandscape && { justifyContent: 'center', padding: 14 }]} onPress={() => setIsAIModalOpen(false)}>
          <View
            style={[
              styles.modalContent,
              { backgroundColor: theme.primary, padding: isLandscape ? 14 : 16, maxHeight: isLandscape ? '92%' : '86%' },
              isLandscape && { borderRadius: 20, borderBottomWidth: 4, paddingBottom: 14, maxWidth: 660, width: '94%' },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={[styles.modalHeader, { marginBottom: isLandscape ? 8 : 10 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Text style={[styles.modalTitle, { color: theme.text, fontSize: isLandscape ? 18 : 20 }]}>Study Session</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: apiKeys.length > 0 ? '#FFE9A6' : '#E8F8F5', borderWidth: 2, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                  <Feather name={apiKeys.length > 0 ? 'key' : 'zap'} size={12} color="#000" />
                  <Text style={{ fontSize: 11, fontWeight: '900', color: '#000' }}>
                    {apiKeys.length > 0
                      ? `BYOK · $0.00`
                      : `Est. ${formatDollars(
                        estimateGenerationCostCents(
                          (fileContent || '').length || 6000,
                          includeImages && activeFile.name.toLowerCase().endsWith('.pdf')
                        )
                      )}`}
                  </Text>
                </View>
              </View>
              <Pressable onPress={() => setIsAIModalOpen(false)} style={{ padding: 4 }}>
                <Feather name="x" size={20} color={theme.text} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View key={isCachedModalOpen ? (isLandscape ? 'cache-L' : 'cache-P') : 'cache'} style={isLandscape ? { flexDirection: 'row', gap: 10, alignItems: 'flex-start' } : undefined}>
                <View style={isLandscape ? { flex: 0.95 } : undefined}>
                  {/* Card Style Selector */}
                  <View style={[styles.settingRow, { borderColor: theme.border, padding: 10, marginBottom: 8, flexDirection: 'column', alignItems: 'stretch' }]}>
                    <Text style={{ fontSize: 12, fontWeight: '900', color: theme.text, marginBottom: 6 }}>Card Style</Text>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: isLandscape ? 'wrap' : 'nowrap' }}>
                      {([
                        { id: 'mcq', label: 'MCQ' },
                        { id: 'identification', label: 'Identify' },
                        { id: 'fill_blank', label: 'Fill Blank' },
                        { id: 'mixed', label: 'Mixed' },
                      ] as const).map((mode) => {
                        const active = questionType === mode.id;
                        return (
                          <Pressable
                            key={mode.id}
                            onPress={() => setQuestionType(mode.id)}
                            style={({ pressed }) => [
                              {
                                flex: 1,
                                minWidth: isLandscape ? '45%' : 0,
                                paddingVertical: 7,
                                borderRadius: 8,
                                borderWidth: 2,
                                borderColor: theme.border,
                                backgroundColor: active ? '#B19BFF' : '#FFF',
                                alignItems: 'center',
                              },
                              pressed && styles.pressed,
                            ]}
                          >
                            <Text style={{ fontSize: 12, fontWeight: active ? '900' : '700', color: '#000' }}>
                              {mode.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  {/* 2-Column Toggles: Vision AI & Allow Skip */}
                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: isLandscape ? 0 : 10 }}>
                    <Pressable
                      onPress={() => setIncludeImages((v) => !v)}
                      style={[
                        styles.settingRow,
                        { flex: 1, borderColor: theme.border, paddingHorizontal: 8, paddingVertical: 6, marginBottom: 0, backgroundColor: includeImages ? '#E8F8F5' : '#FFF' },
                      ]}
                    >
                      <Feather name="image" size={14} color="#000" style={{ marginRight: 5 }} />
                      <Text style={{ flex: 1, fontSize: 11, fontWeight: '800', color: '#000' }} numberOfLines={1}>Vision AI</Text>
                      <Switch value={includeImages} onValueChange={setIncludeImages} trackColor={{ false: '#d1d1d1', true: '#4ECDC4' }} thumbColor="#000" />
                    </Pressable>

                    <Pressable
                      onPress={() => setFcSkipEnabled((v) => !v)}
                      style={[
                        styles.settingRow,
                        { flex: 1, borderColor: theme.border, paddingHorizontal: 8, paddingVertical: 6, marginBottom: 0, backgroundColor: fcSkipEnabled ? '#FFF8DC' : '#FFF' },
                      ]}
                    >
                      <Feather name="skip-forward" size={14} color="#000" style={{ marginRight: 5 }} />
                      <Text style={{ flex: 1, fontSize: 11, fontWeight: '800', color: '#000' }} numberOfLines={1}>Skip</Text>
                      <Switch value={fcSkipEnabled} onValueChange={setFcSkipEnabled} trackColor={{ false: '#d1d1d1', true: '#FFD166' }} thumbColor="#000" />
                    </Pressable>
                  </View>
                </View>

                <View style={isLandscape ? { flex: 1.1 } : undefined}>
                  {/* Combined Card & Session Timers */}
                  <View style={[styles.settingRow, { borderColor: theme.border, padding: 10, marginBottom: 8, flexDirection: 'column', alignItems: 'stretch' }]}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                      <Text style={{ fontSize: 12, fontWeight: '900', color: theme.text }}>Card Timer</Text>
                      <Text style={{ fontSize: 11, fontWeight: '900', color: theme.textSecondary }}>
                        {fcTimerSecs === '0' || !fcTimerSecs ? 'Off' : `${fcTimerSecs}s`}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 5, marginBottom: 8 }}>
                      {['0', '10', '20', '30', '60'].map((sec) => {
                        const active = fcTimerSecs === sec;
                        return (
                          <Pressable
                            key={sec}
                            onPress={() => setFcTimerSecs(sec)}
                            style={({ pressed }) => [
                              {
                                flex: 1,
                                paddingVertical: 5,
                                borderRadius: 8,
                                borderWidth: 2,
                                borderColor: theme.border,
                                backgroundColor: active ? '#FFD166' : '#FFF',
                                alignItems: 'center',
                              },
                              pressed && styles.pressed,
                            ]}
                          >
                            <Text style={{ fontSize: 11, fontWeight: active ? '900' : '700', color: '#000' }}>
                              {sec === '0' ? 'Off' : `${sec}s`}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={{ height: 1.5, backgroundColor: theme.border, opacity: 0.18, marginBottom: 6 }} />

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                      <Text style={{ fontSize: 12, fontWeight: '900', color: theme.text }}>Session Timer</Text>
                      <Text style={{ fontSize: 11, fontWeight: '900', color: theme.textSecondary }}>
                        {fcSessionTimerMins === '0' || !fcSessionTimerMins ? 'Off' : `${fcSessionTimerMins}m`}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 5 }}>
                      {['0', '5', '10', '15', '30'].map((mins) => {
                        const active = fcSessionTimerMins === mins;
                        return (
                          <Pressable
                            key={mins}
                            onPress={() => setFcSessionTimerMins(mins)}
                            style={({ pressed }) => [
                              {
                                flex: 1,
                                paddingVertical: 5,
                                borderRadius: 8,
                                borderWidth: 2,
                                borderColor: theme.border,
                                backgroundColor: active ? '#4ECDC4' : '#FFF',
                                alignItems: 'center',
                              },
                              pressed && styles.pressed,
                            ]}
                          >
                            <Text style={{ fontSize: 11, fontWeight: active ? '900' : '700', color: '#000' }}>
                              {mins === '0' ? 'Off' : `${mins}m`}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={[styles.actionBtnWrapper, { marginTop: 2 }]}>
                    <View style={[styles.actionBtnShadow, { backgroundColor: theme.border }]} />
                    <Pressable
                      style={({ pressed }) => [styles.actionBtn, { flexDirection: 'row', gap: 8, backgroundColor: '#B8E986', borderColor: theme.border, paddingVertical: isLandscape ? 11 : 14 }, pressed && !isGenerating && styles.pressed, isGenerating && { opacity: 0.7 }]}
                      disabled={isGenerating}
                      onPress={() => triggerGeneration()}
                    >
                      {isGenerating ? (
                        <ActivityIndicator size="small" color={theme.text} />
                      ) : (
                        <Feather name="zap" size={18} color={theme.text} />
                      )}
                      <Text style={[styles.actionBtnText, { color: theme.text }]}>
                        {queueStatus ? queueStatus : isGenerating ? 'Generating Flashcards…' : 'Generate & Start'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      {/* ── Compact Pomodoro Modal ────────────────────────────────────────── */}
      <Modal visible={isPomodoroModalOpen} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setIsPomodoroModalOpen(false)}>
        <Pressable style={[styles.modalOverlay, isLandscape && { justifyContent: 'center', padding: 14 }]} onPress={() => setIsPomodoroModalOpen(false)}>
          <View
            style={[
              styles.modalContent,
              { backgroundColor: theme.primary, padding: isLandscape ? 14 : 16, maxHeight: isLandscape ? '92%' : '84%' },
              isLandscape && { borderRadius: 20, borderBottomWidth: 4, paddingBottom: 14, maxWidth: 660, width: '94%' },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={[styles.modalHeader, { marginBottom: isLandscape ? 8 : 10 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Text style={[styles.modalTitle, { color: theme.text, fontSize: isLandscape ? 18 : 20 }]}>Pomodoro</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: isReadingPomoActive ? '#FFD166' : '#E8F8F5', borderWidth: 2, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                  <Feather name={isReadingPomoActive ? 'lock' : 'clock'} size={11} color="#000" />
                  <Text style={{ fontSize: 11, fontWeight: '900', color: '#000' }}>
                    {isReadingPomoActive
                      ? `${readingPomoMode === 'focus' ? 'FOCUS' : 'BREAK'} · ${formatPomoTime(readingPomoTimeLeft)}`
                      : 'Focus Lock'}
                  </Text>
                </View>
              </View>
              <Pressable onPress={() => setIsPomodoroModalOpen(false)} style={{ padding: 4 }}>
                <Feather name="x" size={20} color={theme.text} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View key={isCachedModalOpen ? (isLandscape ? 'cache-L' : 'cache-P') : 'cache'} style={isLandscape ? { flexDirection: 'row', gap: 10, alignItems: 'flex-start' } : undefined}>
                <View style={isLandscape ? { flex: 0.95 } : undefined}>
                  {/* 1-Tap Study Presets */}
                  <View style={[styles.settingRow, { borderColor: theme.border, padding: 10, marginBottom: 8, flexDirection: 'column', alignItems: 'stretch' }]}>
                    <Text style={{ fontSize: 12, fontWeight: '900', color: theme.text, marginBottom: 6 }}>Quick Presets</Text>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: isLandscape ? 'wrap' : 'nowrap' }}>
                      {([
                        { label: 'Sprint', focus: '15', rest: '3' },
                        { label: 'Classic', focus: '25', rest: '5' },
                        { label: 'Deep', focus: '45', rest: '10' },
                        { label: 'Exam', focus: '60', rest: '15' },
                      ] as const).map((preset) => {
                        const active = pomoReviewMins === preset.focus && pomoRestMins === preset.rest;
                        return (
                          <Pressable
                            key={preset.label}
                            onPress={() => {
                              setPomoReviewMins(preset.focus);
                              setPomoRestMins(preset.rest);
                            }}
                            style={({ pressed }) => [
                              {
                                flex: 1,
                                minWidth: isLandscape ? '45%' : 0,
                                paddingVertical: 6,
                                borderRadius: 8,
                                borderWidth: 2,
                                borderColor: theme.border,
                                backgroundColor: active ? '#B19BFF' : '#FFF',
                                alignItems: 'center',
                              },
                              pressed && styles.pressed,
                            ]}
                          >
                            <Text style={{ fontSize: 12, fontWeight: '900', color: '#000' }}>{preset.label}</Text>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: '#333' }}>{preset.focus}/{preset.rest}m</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  {/* Focus Lock Note */}
                  <View style={[styles.settingRow, { borderColor: theme.border, paddingHorizontal: 10, paddingVertical: 8, marginBottom: isLandscape ? 0 : 10, backgroundColor: '#FFF8DC' }]}>
                    <Feather name="shield" size={14} color="#000" style={{ marginRight: 8 }} />
                    <Text style={{ flex: 1, fontSize: 11, fontWeight: '700', color: '#000' }}>
                      Focus Lock blocks exiting until your {pomoReviewMins}m sprint finishes, then triggers a {pomoRestMins}m break.
                    </Text>
                  </View>
                </View>

                <View style={isLandscape ? { flex: 1.1 } : undefined}>
                  {/* Combined Focus & Break Intervals */}
                  <View style={[styles.settingRow, { borderColor: theme.border, padding: 10, marginBottom: 8, flexDirection: 'column', alignItems: 'stretch' }]}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                      <Text style={{ fontSize: 12, fontWeight: '900', color: theme.text }}>Focus Duration</Text>
                      <Text style={{ fontSize: 11, fontWeight: '900', color: theme.textSecondary }}>{pomoReviewMins}m</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 5, marginBottom: 8 }}>
                      {['15', '20', '25', '45', '60'].map((mins) => {
                        const active = pomoReviewMins === mins;
                        return (
                          <Pressable
                            key={mins}
                            onPress={() => setPomoReviewMins(mins)}
                            style={({ pressed }) => [
                              {
                                flex: 1,
                                paddingVertical: 5,
                                borderRadius: 8,
                                borderWidth: 2,
                                borderColor: theme.border,
                                backgroundColor: active ? '#FFD166' : '#FFF',
                                alignItems: 'center',
                              },
                              pressed && styles.pressed,
                            ]}
                          >
                            <Text style={{ fontSize: 11, fontWeight: active ? '900' : '700', color: '#000' }}>{mins}m</Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={{ height: 1.5, backgroundColor: theme.border, opacity: 0.18, marginBottom: 6 }} />

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                      <Text style={{ fontSize: 12, fontWeight: '900', color: theme.text }}>Break Duration</Text>
                      <Text style={{ fontSize: 11, fontWeight: '900', color: theme.textSecondary }}>{pomoRestMins}m</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 5 }}>
                      {['3', '5', '10', '15'].map((mins) => {
                        const active = pomoRestMins === mins;
                        return (
                          <Pressable
                            key={mins}
                            onPress={() => setPomoRestMins(mins)}
                            style={({ pressed }) => [
                              {
                                flex: 1,
                                paddingVertical: 5,
                                borderRadius: 8,
                                borderWidth: 2,
                                borderColor: theme.border,
                                backgroundColor: active ? '#4ECDC4' : '#FFF',
                                alignItems: 'center',
                              },
                              pressed && styles.pressed,
                            ]}
                          >
                            <Text style={{ fontSize: 11, fontWeight: active ? '900' : '700', color: '#000' }}>{mins}m</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {isReadingPomoActive && (
                      <View style={[styles.actionBtnWrapper, { flex: 0.85, marginTop: 2 }]}>
                        <View style={[styles.actionBtnShadow, { backgroundColor: theme.border }]} />
                        <Pressable
                          style={({ pressed }) => [styles.actionBtn, { backgroundColor: '#FF6B8B', borderColor: theme.border, paddingVertical: isLandscape ? 11 : 14 }, pressed && styles.pressed]}
                          onPress={() => {
                            setIsReadingPomoActive(false);
                            setIsPomodoroModalOpen(false);
                          }}
                        >
                          <Text style={[styles.actionBtnText, { color: '#000' }]}>Stop Lock</Text>
                        </Pressable>
                      </View>
                    )}

                    <View style={[styles.actionBtnWrapper, { flex: 1.15, marginTop: 2 }]}>
                      <View style={[styles.actionBtnShadow, { backgroundColor: theme.border }]} />
                      <Pressable
                        style={({ pressed }) => [styles.actionBtn, { backgroundColor: '#4ECDC4', borderColor: theme.border, paddingVertical: isLandscape ? 11 : 14 }, pressed && styles.pressed]}
                        onPress={() => {
                          const mins = parseInt(pomoReviewMins, 10);
                          if (!mins || mins <= 0) {
                            setNeoAlertState({ title: 'Invalid Timer', message: 'Focus time must be greater than 0.' });
                            return;
                          }
                          setIsReadingPomoActive(true);
                          setReadingPomoMode('focus');
                          setReadingPomoTimeLeft(mins * 60);
                          setIsPomodoroModalOpen(false);
                        }}
                      >
                        <Text style={[styles.actionBtnText, { color: '#000' }]}>
                          {isReadingPomoActive ? 'Restart Lock' : 'Start Focus Lock'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              </View>
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <FlashcardSessionOverlay
        visible={isSessionActive}
        flashcards={sessionFlashcards}
        studyMode={questionType}
        fcTimerSecs={parseInt(fcTimerSecs) || 0}
        fcSessionTimerMins={parseInt(fcSessionTimerMins) || 0}
        fcSkipEnabled={fcSkipEnabled}
        pomoReviewMins={parseInt(pomoReviewMins) || 20}
        pomoRestMins={parseInt(pomoRestMins) || 5}
        onClose={() => setIsSessionActive(false)}
      />

      <NeoAlert
        visible={neoAlertState !== null}
        title={neoAlertState?.title || 'Alert'}
        message={neoAlertState?.message || ''}
        buttons={neoAlertState?.buttons}
        onDismiss={() => setNeoAlertState(null)}
      />
    </View>
  );
};

// ─── Small reusable sidebar button components ──────────────────────────
const SideBtn = ({ icon, color, borderColor, onPress, isMaterial }: any) => (
  <View style={styles.toolBtnWrapper}>
    <View style={[styles.toolBtnShadow, { backgroundColor: borderColor }]} />
    <Pressable style={({ pressed }) => [styles.toolBtn, { backgroundColor: color, borderColor }, pressed && styles.pressed]} onPress={onPress}>
      {isMaterial ? (
        <MaterialCommunityIcons name={icon} size={20} color="#000" />
      ) : (
        <Feather name={icon} size={20} color="#000" />
      )}
    </Pressable>
  </View>
);

const SideBtnSmall = ({ icon, borderColor, theme, onPress, highlight = false, highlightColor = '#FFE9A6', iconColor, isMaterial }: any) => (
  <Pressable
    onPress={onPress}
    style={({ pressed }) => [
      styles.sizeBtn,
      { backgroundColor: highlight ? highlightColor : '#FFF', borderColor },
      pressed && styles.pressed,
    ]}
  >
    {isMaterial ? (
      <MaterialCommunityIcons name={icon} size={16} color={iconColor ?? (highlight ? '#FFF' : theme.text)} />
    ) : (
      <Feather name={icon} size={16} color={iconColor ?? (highlight ? '#FFF' : theme.text)} />
    )}
  </Pressable>
);

// ─── Styles ────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollView: { flex: 1 },
  editorContainer: { flex: 1 },
  loadingBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  pressed: { transform: [{ translateX: 2 }, { translateY: 2 }] },

  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingBottom: 16,
    borderBottomWidth: 3.5, borderColor: '#000', zIndex: 100,
  },
  headerTitle: { fontSize: 17, fontWeight: '800', flex: 1, textAlign: 'center', marginHorizontal: 8 },
  modeBadge: {
    paddingHorizontal: 8, paddingVertical: 4,
    borderRadius: 8, borderWidth: 2,
    marginRight: 6,
  },

  // ── Right sidebar ──
  rightSidebar: {
    position: 'absolute', right: 14,
    zIndex: 90, alignItems: 'center', gap: 8,
  },
  sidebarDivider: { width: 28, height: 3, backgroundColor: '#CCC', borderRadius: 2, marginVertical: 4 },
  sideHint: { fontSize: 10, fontWeight: '700', textAlign: 'center', opacity: 0.6, lineHeight: 14 },
  drawSubMenu: {
    position: 'absolute',
    flexDirection: 'row',
    padding: 8,
    borderRadius: 12,
    borderWidth: 3,
    gap: 8,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 5,
  },

  // ── Tool buttons ──
  toolBtnWrapper: { position: 'relative' },
  toolBtnShadow: { position: 'absolute', top: 3, left: 3, right: -3, bottom: -3, borderRadius: 22 },
  toolBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 3, justifyContent: 'center', alignItems: 'center' },
  colorDot: { width: 28, height: 28, borderRadius: 14 },
  sizeBtn: { width: 34, height: 34, borderRadius: 8, borderWidth: 2.5, justifyContent: 'center', alignItems: 'center' },

  // ── Bottom bar ──
  bottomToolbar: {
    paddingHorizontal: 14, paddingTop: 6,
    backgroundColor: '#FFFDF9', borderTopWidth: 3.5, borderColor: '#000', zIndex: 100,
  },
  bottomActionsRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  primaryActionWrapper: { position: 'relative', flex: 1 },
  primaryActionShadow: { position: 'absolute', top: 3, left: 3, right: -3, bottom: -3, borderRadius: 12 },
  primaryActionBtn: { flexDirection: 'row', height: 46, borderRadius: 12, borderWidth: 3.5, justifyContent: 'center', alignItems: 'center', gap: 8 },
  primaryActionText: { fontSize: 16, fontWeight: '900' },
  secondaryActionWrapper: { position: 'relative' },
  secondaryActionShadow: { position: 'absolute', top: 3, left: 3, right: -3, bottom: -3, borderRadius: 12 },
  secondaryActionBtn: { width: 48, height: 46, borderRadius: 12, borderWidth: 3.5, justifyContent: 'center', alignItems: 'center' },

  // ── Floating restore ──
  iconBtnWrapper: { position: 'relative' },
  iconBtnShadow: { position: 'absolute', top: 3, left: 3, right: -3, bottom: -3, borderRadius: 10 },
  iconBtn: { width: 38, height: 38, borderRadius: 10, borderWidth: 3, justifyContent: 'center', alignItems: 'center' },

  // ── Sticky notes ──
  notePinOuter: { position: 'absolute', zIndex: 500 },
  noteModalOuter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', paddingHorizontal: 30 },
  noteModalBox: { borderRadius: 20, borderWidth: 4, padding: 24 },
  noteModalTitle: { fontSize: 20, fontWeight: '900', marginBottom: 14 },
  noteInput: { borderWidth: 3, borderRadius: 10, padding: 12, fontSize: 16, minHeight: 100, textAlignVertical: 'top' },
  noteBtn: { borderRadius: 10, borderWidth: 3, padding: 14, alignItems: 'center' },

  // ── AI modal ──
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { padding: 25, borderTopLeftRadius: 30, borderTopRightRadius: 30, borderWidth: 4, borderBottomWidth: 0, borderColor: '#000', paddingBottom: 50, width: '100%', maxWidth: 700, alignSelf: 'center' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15 },
  modalTitle: { fontSize: 24, fontWeight: '900' },
  modalDescription: { fontSize: 16, marginBottom: 30, fontWeight: '500' },
  settingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 3, borderRadius: 15, padding: 20, marginBottom: 30, backgroundColor: '#FFF' },
  settingTitle: { fontSize: 18, fontWeight: '800', marginBottom: 5 },
  settingSub: { fontSize: 14, fontWeight: '500', lineHeight: 20 },
  actionBtnWrapper: { position: 'relative' },
  actionBtnShadow: { position: 'absolute', top: 4, left: 4, right: -4, bottom: -4, borderRadius: 12 },
  actionBtn: { height: 60, borderRadius: 12, borderWidth: 4, justifyContent: 'center', alignItems: 'center' },
  actionBtnText: { fontSize: 20, fontWeight: '900' },
  floatingToast: {
    position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20,
    borderWidth: 2, shadowColor: '#000', shadowOffset: { width: 2, height: 2 }, shadowOpacity: 1, shadowRadius: 0,
    elevation: 5, zIndex: 1000
  },
});

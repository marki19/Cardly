import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  StyleSheet, Text, View, Pressable, Platform, StatusBar,
  Modal, Switch, PanResponder, GestureResponderEvent, TextInput,
  TouchableOpacity, Alert, Dimensions, KeyboardAvoidingView, ScrollView
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, withTiming, useSharedValue } from 'react-native-reanimated';
import * as Speech from 'expo-speech';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemePalette, useSettings } from '../context/SettingsContext';
import * as NavigationBar from 'expo-navigation-bar';
import { supabase } from '../lib/supabase';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import { RichEditor, RichToolbar, actions } from 'react-native-pell-rich-editor';
import { WebView } from 'react-native-webview';
import { FlashcardSessionOverlay, FlashcardMCQ } from '../components/FlashcardSessionOverlay';
import { NeoAlert, NeoAlertButton } from '../components/NeoAlert';

const { width: SW, height: SH } = Dimensions.get('window');

// ─── Types ────────────────────────────────────────────────────────────
interface DrawnPath { d: string; color: string; size: number; opacity: number; }
interface StickyNote { id: string; x: number; y: number; text: string; }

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
  { action: actions.setBold,        icon: 'bold' },
  { action: actions.setItalic,      icon: 'italic' },
  { action: actions.setUnderline,   icon: 'underline' },
  { action: actions.setStrikethrough, icon: 'minus' },
  { action: actions.heading1,       icon: 'type' },
  { action: actions.heading2,       icon: 'hash' },
];

// ─── Props ────────────────────────────────────────────────────────────
interface ReviewerScreenProps {
  activeFile: any;
  theme: ThemePalette;
  onClose: () => void;
  onFlashcardsGenerated?: (cards: any[]) => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────
const hexToRgba = (hex: string, alpha: number) => {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
};

// ─────────────────────────────────────────────────────────────────────
export const ReviewerScreen: React.FC<ReviewerScreenProps> = ({
  activeFile, theme, onClose, onFlashcardsGenerated,
}) => {
  const insets = useSafeAreaInsets();

  // ── Toolbar visibility ───────────────────────────────────────────────
  const [isToolbarsVisible, setIsToolbarsVisible] = useState(true);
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

  const topBarStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: withTiming(toolbarAnim.value === 1 ? 0 : -120) }],
    opacity: withTiming(toolbarAnim.value),
  }));
  const bottomBarStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: withTiming(toolbarAnim.value === 1 ? 0 : 200) }],
    opacity: withTiming(toolbarAnim.value),
  }));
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
          const { data, error } = await supabase.storage.from('documents').createSignedUrl(activeFile.storagePath, 60 * 60 * 24);
          if (error) throw new Error(error.message);
          
          if (data?.signedUrl) {
            setViewerUrl(`https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(data.signedUrl)}`);
          } else {
            pushContent('Failed to generate viewer URL.');
          }

          // Check if extracted content exists locally
          const extractPath = Platform.OS !== 'web' ? `${FileSystem.documentDirectory}extracted_${fileHash}.html` : null;
          if (extractPath) {
            const info = await FileSystem.getInfoAsync(extractPath);
            if (info.exists) {
              const html = await FileSystem.readAsStringAsync(extractPath);
              setExtractedContent(html);
              const savedMode = await AsyncStorage.getItem(`view_mode_${fileHash}`);
              if (savedMode === 'extracted') setViewMode('extracted');
            }
          }
        } catch (err: any) {
          pushContent(`[Viewer Error] ${err.message}`);
        } finally { setIsLoading(false); }
      } else {
        pushContent('Unsupported file type for preview.');
      }
    };
    setEditorReady(false);
    pendingContent.current = null;
    setFileContent('');
    setViewerUrl(null);
    setExtractedContent(null);
    setViewMode('original');
    loadFile();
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
          { text: 'Extract & Read', onPress: async () => {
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
          }}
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
  const [currentPath, setCurrentPath] = useState('');
  const [drawColor, setDrawColor] = useState('#FF3B30');
  const [drawSize, setDrawSize] = useState(5);
  const [drawOpacity, setDrawOpacity] = useState(1.0);
  const [isEraser, setIsEraser] = useState(false);
  const [isHighlighter, setIsHighlighter] = useState(false);
  const [highlightColor, setHighlightColor] = useState('#FFCC00');
  const [redoStack, setRedoStack] = useState<DrawnPath[]>([]);
  const [activeDrawTool, setActiveDrawTool] = useState<'color' | 'size' | 'opacity' | null>(null);

  // Load saved drawing
  useEffect(() => {
    if (!fileHash) return;
    AsyncStorage.getItem(drawStorageKey).then(raw => {
      if (raw) { try { setPaths(JSON.parse(raw)); } catch {} }
    });
    AsyncStorage.getItem(notesStorageKey).then(raw => {
      if (raw) { try { setStickyNotes(JSON.parse(raw)); } catch {} }
    });
  }, [fileHash]);

  const savePaths = useCallback(async (newPaths: DrawnPath[]) => {
    await AsyncStorage.setItem(drawStorageKey, JSON.stringify(newPaths));
  }, [drawStorageKey]);

  // Fix stale closures in PanResponder by using a ref
  const drawState = useRef({ drawColor, drawSize, drawOpacity, isEraser, isHighlighter: mode === 'highlight', theme });
  const scrollYRef = useRef(0);
  const scrollYAnim = useSharedValue(0);

  const handleScroll = useCallback((e: any) => {
    const y = Math.max(0, e.nativeEvent.contentOffset.y);
    scrollYRef.current = y;
    scrollYAnim.value = y;
  }, []);

  const documentOverlayStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -scrollYAnim.value }],
    ...StyleSheet.absoluteFill,
    overflow: 'visible',
  }));

  useEffect(() => {
    const hl = mode === 'highlight';
    setIsHighlighter(hl);
    drawState.current = { drawColor, drawSize, drawOpacity, isEraser, isHighlighter: hl, theme };
  }, [mode]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        const { pageX, pageY } = e.nativeEvent;
        const docY = pageY + scrollYRef.current;
        if (!drawState.current.isEraser) {
          setCurrentPath(`M${pageX.toFixed(1)},${docY.toFixed(1)}`);
        }
      },
      onPanResponderMove: (e) => {
        const { pageX, pageY } = e.nativeEvent;
        const docY = pageY + scrollYRef.current;
        
        if (drawState.current.isEraser) {
          setPaths(ps => {
            let changed = false;
            const keep = ps.filter(p => {
              const coords = p.d.match(/[\d.]+,[\d.]+/g);
              if (!coords) return true;
              for (const coord of coords) {
                const [x, y] = coord.split(',').map(Number);
                const dist = Math.sqrt(Math.pow(x - pageX, 2) + Math.pow(y - docY, 2));
                if (dist < 30) {
                  changed = true;
                  return false; // Erase this path
                }
              }
              return true;
            });
            if (changed) savePaths(keep);
            return keep;
          });
        } else {
          setCurrentPath(prev => prev + ` L${pageX.toFixed(1)},${docY.toFixed(1)}`);
        }
      },
      onPanResponderRelease: () => {
        if (drawState.current.isEraser) {
          setCurrentPath('');
          return;
        }
        setCurrentPath(prev => {
          if (prev) {
            const { drawColor, drawSize, drawOpacity, isHighlighter } = drawState.current;
            const newPath: DrawnPath = {
              d: prev,
              color: isHighlighter ? highlightColor : drawColor,
              size: isHighlighter ? 24 : drawSize,
              opacity: isHighlighter ? 0.35 : drawOpacity,
            };
            setPaths(ps => {
              const updated = [...ps, newPath];
              savePaths(updated);
              return updated;
            });
            setRedoStack([]);
          }
          return '';
        });
      },
    })
  ).current;

  // Undo/Redo
  const undoDraw = () => {
    setPaths(ps => {
      if (!ps.length) return ps;
      const last = ps[ps.length - 1];
      const newPs = ps.slice(0, -1);
      setRedoStack(rs => [...rs, last]);
      savePaths(newPs);
      return newPs;
    });
  };
  const redoDraw = () => {
    setRedoStack(rs => {
      if (!rs.length) return rs;
      const last = rs[rs.length - 1];
      setPaths(ps => { const np = [...ps, last]; savePaths(np); return np; });
      return rs.slice(0, -1);
    });
  };
  const clearDraw = () => {
    setNeoAlertState({
      title: 'Clear drawing?',
      message: 'This cannot be undone.',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: () => { setPaths([]); setRedoStack([]); savePaths([]); } },
      ]
    });
  };

  // ── Sticky notes ──────────────────────────────────────────────────────
  const [stickyNotes, setStickyNotes] = useState<StickyNote[]>([]);
  const [pendingNote, setPendingNote] = useState<{ x: number; y: number } | null>(null);
  const [noteText, setNoteText] = useState('');
  const [viewingNote, setViewingNote] = useState<StickyNote | null>(null);

  const saveNotes = useCallback(async (notes: StickyNote[]) => {
    await AsyncStorage.setItem(notesStorageKey, JSON.stringify(notes));
  }, [notesStorageKey]);

  const handleCommentTap = (e: GestureResponderEvent) => {
    if (mode !== 'comment') return;
    const { pageX, pageY } = e.nativeEvent;
    const docY = pageY + scrollYRef.current;
    setPendingNote({ x: pageX, y: docY });
    setNoteText('');
  };

  const saveNote = () => {
    if (!pendingNote || !noteText.trim()) { setPendingNote(null); return; }
    const note: StickyNote = { id: Date.now().toString(), x: pendingNote.x, y: pendingNote.y, text: noteText.trim() };
    setStickyNotes(ns => { const updated = [...ns, note]; saveNotes(updated); return updated; });
    setPendingNote(null);
    setNoteText('');
  };

  const deleteNote = (id: string) => {
    setStickyNotes(ns => { const updated = ns.filter(n => n.id !== id); saveNotes(updated); return updated; });
    setViewingNote(null);
  };

  // ── AI flashcards ─────────────────────────────────────────────────────
  const [isAIModalOpen, setIsAIModalOpen] = useState(false);
  const [isCachedModalOpen, setIsCachedModalOpen] = useState(false);
  const [isPomodoroModalOpen, setIsPomodoroModalOpen] = useState(false);
  
  const {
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

  const triggerGeneration = async (existingQueueId?: string) => {
    if (!activeFile.storagePath) { 
      setNeoAlertState({ title: 'Upload Required', message: 'File not uploaded yet. Re-import it!' });
      return; 
    }
    setIsGenerating(true);
    try {
      // Auto-cleanup any stuck processes in the queue before starting
      await supabase.rpc('auto_cleanup_queue');
      
      const { data, error } = await supabase.functions.invoke('generate-flashcards', {
        body: { 
          storagePath: activeFile.storagePath, 
          fileName: activeFile.name, 
          chunkIndex, 
          includeImages, 
          editedText: fileContent,
          queueId: existingQueueId
        },
      });
      if (error) throw new Error(error.message || 'Failed to generate flashcards.');
      
      // Handle Queue
      if (data?.status === 'queued') {
        const qId = data.queueId;
        setQueueStatus('Waiting in Queue...');
        
        // Listen to Database Trigger changing it to 'your_turn'
        const channel = supabase.channel(`queue_${qId}`)
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'generation_queue', filter: `id=eq.${qId}` }, 
          (payload) => {
            if (payload.new.status === 'your_turn') {
               supabase.removeChannel(channel);
               setQueueStatus('Your turn! Processing...');
               triggerGeneration(qId);
            }
          }).subscribe();
        return; // Exit early, keep isGenerating true!
      }

      if (data?.flashcards) { 
        setChunkIndex(c => {
          const newIdx = c + 1;
          AsyncStorage.setItem(`flashcards_chunk_${fileHash}`, newIdx.toString());
          return newIdx;
        });
        setSessionFlashcards(data.flashcards);
        setQueueStatus(null);
        setIsGenerating(false);
        
        // Save to cache
        const cacheKey = `flashcards_${fileHash}`;
        AsyncStorage.getItem(cacheKey).then(existing => {
          let arr = [];
          if (existing) arr = JSON.parse(existing);
          arr = [...arr, ...data.flashcards];
          AsyncStorage.setItem(cacheKey, JSON.stringify(arr));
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

  // ── OCR Tool ────────────────────────────────────────────────────────
  const [isOCRProcessing, setIsOCRProcessing] = useState(false);
  const [ocrResult, setOcrResult] = useState<string | null>(null);

  const handleOCR = async () => {
    try {
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissionResult.granted) {
        setNeoAlertState({ title: 'Permission Denied', message: 'You need to allow camera roll permissions to extract text.' });
        return;
      }
      
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        base64: true,
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setIsOCRProcessing(true);
        const asset = result.assets[0];
        
        const { data, error } = await supabase.functions.invoke('ocr-extract', {
          body: {
            base64Image: asset.base64,
            mimeType: asset.mimeType || 'image/jpeg',
          },
        });

        if (error) throw new Error(error.message);
        if (data?.error) throw new Error(data.error);

        if (data?.text) {
          setOcrResult(data.text);
        } else {
          throw new Error('No text was found in this image.');
        }
      }
    } catch (err: any) {
      setNeoAlertState({ title: 'OCR Failed', message: err.message });
    } finally {
      setIsOCRProcessing(false);
    }
  };

  // ── Study Settings ──
  const [fcTimerSecs, setFcTimerSecs] = useState('10');
  const [fcSessionTimerMins, setFcSessionTimerMins] = useState('0');
  const [fcSkipEnabled, setFcSkipEnabled] = useState(true);
  const [pomoReviewMins, setPomoReviewMins] = useState('20');
  const [pomoRestMins, setPomoRestMins] = useState('5');
  const [chunkIndex, setChunkIndex] = useState(0);

  // Restore chunkIndex on mount
  useEffect(() => {
    AsyncStorage.getItem(`flashcards_chunk_${fileHash}`).then(idx => {
      if (idx) setChunkIndex(parseInt(idx));
    });
  }, [fileHash]);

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
      <StatusBar hidden={!isToolbarsVisible} />

      {/* ── Document (RichEditor) ──────────────────────────────────── */}
      <View
        style={styles.editorContainer}
        onStartShouldSetResponder={() => mode === 'comment'}
        onResponderGrant={handleCommentTap}
      >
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
            <Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>Loading document…</Text>
          </View>
        ) : viewerUrl && viewMode === 'original' ? (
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
            onScroll={handleScroll}
            scrollEventThrottle={16}
            renderLoading={() => (
              <View style={[styles.loadingBox, { position: 'absolute', width: '100%', height: '100%' }]}>
                <Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>Loading preview…</Text>
              </View>
            )}
          />
        ) : (
          <RichEditor
            key={`${fileHash || 'editor'}-${viewMode}`}
            ref={richText}
            initialContentHTML=""
            disabled={!isEditMode}
            editorStyle={{
              backgroundColor: theme.primary,
              color: theme.text,
              contentCSSText: `font-size:18px;line-height:32px;font-weight:500;font-family:sans-serif;padding-top:${insets.top + 80}px;padding-bottom:160px;padding-left:25px;padding-right:80px;`,
            }}
            style={[styles.scrollView, { opacity: 0.99 }]}
            useContainer={false}
            onScroll={handleScroll}
            editorInitializedCallback={() => {
              setEditorReady(true);
              const content = (viewerUrl && viewMode === 'extracted') ? extractedContent : (pendingContent.current ?? fileContent);
              if (content) { richText.current?.setContentHTML(content); pendingContent.current = null; }
            }}
          />
        )}

        {/* ── Document Overlay Layer (Drawing & Pins) ── */}
        <Animated.View
          style={documentOverlayStyle}
          pointerEvents={mode === 'draw' || mode === 'highlight' ? 'box-only' : 'box-none'}
          {...(mode === 'draw' || mode === 'highlight' ? panResponder.panHandlers : {})}
        >
          {(mode === 'draw' || mode === 'highlight' || paths.length > 0) && (
            <Svg width={SW} height={SH} style={[StyleSheet.absoluteFill, { overflow: 'visible' }]} pointerEvents="none">
              {paths.map((p, i) => (
                <Path
                  key={i}
                  d={p.d}
                  stroke={p.color}
                  strokeWidth={p.size}
                  strokeOpacity={p.opacity}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
              {currentPath ? (
                <Path
                  d={currentPath}
                  stroke={isEraser ? theme.primary : (isHighlighter ? highlightColor : drawColor)}
                  strokeWidth={isEraser ? drawSize * 4 : (isHighlighter ? 24 : drawSize)}
                  strokeOpacity={isEraser ? 1 : (isHighlighter ? 0.35 : drawOpacity)}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}
            </Svg>
          )}

          {/* ── Sticky note pins ── */}
          {stickyNotes.map(note => (
            <Pressable
              key={note.id}
              style={[styles.notePinOuter, { left: note.x - 14, top: note.y - 14 }]}
              onPress={() => setViewingNote(note)}
            >
              <Feather name="message-circle" size={28} color="#FF9500" />
            </Pressable>
          ))}
        </Animated.View>
      </View>

      {/* ── TOP BAR ───────────────────────────────────────────────── */}
      <Animated.View style={[styles.topBar, { paddingTop: Math.max(insets.top, 10), backgroundColor: isReadingPomoActive ? (readingPomoMode === 'break' ? '#4ECDC4' : theme.primary) : theme.primary }, topBarStyle]}>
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
            <Feather name="arrow-left" size={24} color={theme.text} />
          </Pressable>
        </View>

        <Text style={[styles.headerTitle, { color: isReadingPomoActive && readingPomoMode !== 'focus' ? '#FFF' : theme.text }]} numberOfLines={1}>
          {isReadingPomoActive 
            ? (readingPomoMode === 'focus' ? `FOCUS - ${formatPomoTime(readingPomoTimeLeft)}` : `BREAK - ${formatPomoTime(readingPomoTimeLeft)}`) 
            : (activeFile?.name || 'Reviewer')}
        </Text>

        {/* Mode badge */}
        {!isReadingPomoActive && (
          <View style={[styles.modeBadge, { backgroundColor: mode === 'edit' ? '#FFE9A6' : mode === 'draw' ? '#FF6B8B' : mode === 'highlight' ? '#FFCC00' : mode === 'comment' ? '#FF9500' : theme.primary, borderColor: theme.border }]}>
            <Text style={{ fontSize: 11, fontWeight: '900', color: theme.text }}>
              {mode === 'edit' ? 'EDIT' : mode === 'draw' ? 'DRAW' : mode === 'highlight' ? 'HLGHT' : mode === 'comment' ? 'NOTE' : 'READ'}
            </Text>
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: 12 }}>
          {viewerUrl && (
            <View style={styles.iconBtnWrapper}>
              <View style={[styles.iconBtnShadow, { backgroundColor: theme.border }]} />
              <Pressable 
                style={({ pressed }) => [styles.iconBtn, { backgroundColor: viewMode === 'extracted' ? '#4ECDC4' : theme.primary, borderColor: theme.border }, pressed && styles.pressed]} 
                onPress={extractDocument}>
                <Feather name={viewMode === 'extracted' ? 'file-text' : 'type'} size={20} color={viewMode === 'extracted' ? '#FFF' : theme.text} />
              </Pressable>
            </View>
          )}

          <View style={styles.iconBtnWrapper}>
            <View style={[styles.iconBtnShadow, { backgroundColor: theme.border }]} />
            <Pressable style={({ pressed }) => [styles.iconBtn, { backgroundColor: theme.primary, borderColor: theme.border }, pressed && styles.pressed]} onPress={toggleToolbars}>
              <Feather name={isToolbarsVisible ? 'maximize' : 'minimize'} size={20} color={theme.text} />
            </Pressable>
          </View>
        </View>
      </Animated.View>

      {/* ── RIGHT SIDEBAR ─────────────────────────────────────────── */}
      {isToolbarsVisible && (
        <Animated.View style={[styles.rightSidebar, { top: insets.top + 80 }, rightBarStyle]}>

          {/* ── READ mode: Mode switchers ── */}
          {mode === 'read' && (
            <>
              <SideBtn icon="camera" color="#4ECDC4" borderColor={theme.border} onPress={handleOCR} />
              <SideBtn icon="edit-2" color="#FFE9A6" borderColor={theme.border} onPress={() => { setIsEditMode(true); setModeSafe('edit'); }} />
              <SideBtn icon="pen-tool" color="#FFB3C1" borderColor={theme.border} onPress={() => setModeSafe('draw')} />
              <SideBtn icon="marker" color="#FFCC00" borderColor={theme.border} isMaterial={true} onPress={() => setModeSafe('highlight')} />
              <SideBtn icon="message-circle" color="#FFD580" borderColor={theme.border} onPress={() => setModeSafe('comment')} />
              <SideBtn icon={isSpeaking ? 'square' : 'volume-2'} color={isSpeaking ? '#FF6B8B' : '#B8E986'} borderColor={theme.border} onPress={toggleSpeech} />
            </>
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
                <SideBtnSmall icon="highlighter" isMaterial={true} borderColor={theme.border} theme={theme} highlight={isHighlighter} highlightColor="#FFCC00"
                  onPress={() => { setIsHighlighter(e => !e); setIsEraser(false); setActiveDrawTool(null); }} />
                <SideBtnSmall icon="rotate-ccw" borderColor={theme.border} theme={theme} onPress={undoDraw} />
                <SideBtnSmall icon="rotate-cw" borderColor={theme.border} theme={theme} onPress={redoDraw} />
                <SideBtnSmall icon="trash-2" borderColor={theme.border} theme={theme} iconColor="#FF3B30" onPress={clearDraw} />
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
                <SideBtnSmall icon="trash-2" borderColor={theme.border} theme={theme} iconColor="#FF3B30" onPress={clearDraw} />
              </View>
            </View>
          )}

          {/* ── COMMENT mode ── */}
          {mode === 'comment' && (
            <SideBtn icon="check" color="#FF9500" borderColor={theme.border} onPress={() => setModeSafe('read')} />
          )}
        </Animated.View>
      )}

      {/* ── BOTTOM BAR: read mode only ──────────────────────────── */}
      {mode === 'read' && (
        <Animated.View style={[styles.bottomToolbar, { paddingBottom: Math.max(insets.bottom, 20) }, bottomBarStyle]}>
          <View style={[styles.bottomActionsRow, { gap: 10 }]}>
            
            {/* Pomodoro Settings */}
            <View style={{ flex: 1, position: 'relative' }}>
              <View style={[styles.actionBtnShadow, { backgroundColor: theme.border, borderRadius: 12, top: 4, left: 4, right: -4, bottom: -4 }]} />
              <Pressable
                style={({ pressed }) => [styles.actionBtn, { height: 55, backgroundColor: '#FFD580', borderColor: theme.border, borderRadius: 12 }, pressed && styles.pressed]}
                onPress={() => setIsPomodoroModalOpen(true)}
              >
                <Feather name="clock" size={24} color={theme.text} />
              </Pressable>
            </View>

            {/* Cached Flashcards */}
            <View style={{ flex: 1, position: 'relative' }}>
              <View style={[styles.actionBtnShadow, { backgroundColor: theme.border, borderRadius: 12, top: 4, left: 4, right: -4, bottom: -4 }]} />
              <Pressable
                style={({ pressed }) => [styles.actionBtn, { height: 55, backgroundColor: '#4ECDC4', borderColor: theme.border, borderRadius: 12 }, pressed && styles.pressed]}
                onPress={async () => {
                  try {
                    const cacheKey = `flashcards_${fileHash}`;
                    const existing = await AsyncStorage.getItem(cacheKey);
                    if (existing) {
                      const parsed = JSON.parse(existing);
                      if (parsed && parsed.length > 0) {
                        setSessionFlashcards(parsed);
                        setIsCachedModalOpen(true);
                        return;
                      }
                    }
                    setNeoAlertState({ title: 'Offline Flashcards', message: 'No offline flashcards found! Please generate some using AI first.' });
                  } catch(e) {
                    setNeoAlertState({ title: 'Error', message: 'Failed to load offline flashcards.' });
                  }
                }}
              >
                <Feather name="layers" size={24} color={theme.text} />
              </Pressable>
            </View>

            {/* AI Flashcards */}
            <View style={{ flex: 1.5, position: 'relative' }}>
              <View style={[styles.actionBtnShadow, { backgroundColor: theme.border, borderRadius: 12, top: 4, left: 4, right: -4, bottom: -4 }]} />
              <Pressable
                style={({ pressed }) => [styles.actionBtn, { height: 55, flexDirection: 'row', backgroundColor: '#FFE9A6', borderColor: theme.border, borderRadius: 12 }, pressed && styles.pressed]}
                onPress={() => setIsAIModalOpen(true)}
              >
                <Feather name="zap" size={20} color={theme.text} />
                <Text style={{ fontWeight: '900', fontSize: 16, color: theme.text, marginLeft: 6 }}>Generate</Text>
              </Pressable>
            </View>

          </View>
        </Animated.View>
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
      <Modal visible={isCachedModalOpen} transparent animationType="slide" onRequestClose={() => setIsCachedModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.primary, maxHeight: '90%' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>Offline Flashcards</Text>
              <Pressable onPress={() => setIsCachedModalOpen(false)}>
                <Feather name="x" size={24} color={theme.text} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={[styles.modalDescription, { color: theme.text }]}>
                Configure your offline session.
              </Text>

              <View style={[styles.settingRow, { borderColor: theme.border, padding: 15 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.settingTitle, { color: theme.text }]}>Card Timer (sec)</Text>
                  <Text style={[styles.settingSub, { color: theme.textSecondary }]}>Auto-advance flashcards. 0 to disable.</Text>
                </View>
                <TextInput 
                  value={fcTimerSecs} onChangeText={setFcTimerSecs} 
                  keyboardType="number-pad"
                  style={{ borderWidth: 2, borderColor: theme.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 18, fontWeight: '800', width: 60, textAlign: 'center', backgroundColor: '#FFF' }}
                />
              </View>

              <View style={[styles.settingRow, { borderColor: theme.border, padding: 15 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.settingTitle, { color: theme.text }]}>Session Timer (min)</Text>
                  <Text style={[styles.settingSub, { color: theme.textSecondary }]}>Timer for entire session. 0 to disable.</Text>
                </View>
                <TextInput 
                  value={fcSessionTimerMins} onChangeText={setFcSessionTimerMins} 
                  keyboardType="number-pad"
                  style={{ borderWidth: 2, borderColor: theme.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 18, fontWeight: '800', width: 60, textAlign: 'center', backgroundColor: '#FFF' }}
                />
              </View>

              <View style={[styles.settingRow, { borderColor: theme.border, padding: 15 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.settingTitle, { color: theme.text }]}>Allow Skipping</Text>
                  <Text style={[styles.settingSub, { color: theme.textSecondary }]}>Skipped cards repeat at the end.</Text>
                </View>
                <Switch value={fcSkipEnabled} onValueChange={setFcSkipEnabled} trackColor={{ false: '#d1d1d1', true: theme.text }} thumbColor={fcSkipEnabled ? '#FFE9A6' : '#f4f3f4'} />
              </View>

              <View style={[styles.actionBtnWrapper, { marginTop: 10 }]}>
                <View style={[styles.actionBtnShadow, { backgroundColor: theme.border }]} />
                <Pressable
                  style={({ pressed }) => [styles.actionBtn, { backgroundColor: '#B8E986', borderColor: theme.border }, pressed && styles.pressed]}
                  onPress={() => {
                    setIsCachedModalOpen(false);
                    setIsSessionActive(true);
                  }}
                >
                  <Text style={[styles.actionBtnText, { color: theme.text }]}>
                    Start Session
                  </Text>
                </Pressable>
              </View>
              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── Study Setup Modal ─────────────────────────────────────────────── */}
      <Modal visible={isAIModalOpen} transparent animationType="slide" onRequestClose={() => setIsAIModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.primary, maxHeight: '90%' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>Study Session</Text>
              <Pressable onPress={() => setIsAIModalOpen(false)}>
                <Feather name="x" size={24} color={theme.text} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={[styles.modalDescription, { color: theme.text }]}>
                Configure your flashcards.
              </Text>

              <View style={[styles.settingRow, { borderColor: theme.border, padding: 15 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.settingTitle, { color: theme.text }]}>Extract Images (Vision AI)</Text>
                  <Text style={[styles.settingSub, { color: theme.textSecondary }]}>Reads diagrams/pictures. Uses more credits.</Text>
                </View>
                <Switch value={includeImages} onValueChange={setIncludeImages} trackColor={{ false: '#d1d1d1', true: theme.text }} thumbColor={includeImages ? '#FFE9A6' : '#f4f3f4'} />
              </View>
              
              <View style={[styles.settingRow, { borderColor: theme.border, padding: 15 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.settingTitle, { color: theme.text }]}>Card Timer (sec)</Text>
                  <Text style={[styles.settingSub, { color: theme.textSecondary }]}>Auto-advance flashcards. 0 to disable.</Text>
                </View>
                <TextInput 
                  value={fcTimerSecs} onChangeText={setFcTimerSecs} 
                  keyboardType="number-pad"
                  style={{ borderWidth: 2, borderColor: theme.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 18, fontWeight: '800', width: 60, textAlign: 'center', backgroundColor: '#FFF' }}
                />
              </View>

              <View style={[styles.settingRow, { borderColor: theme.border, padding: 15 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.settingTitle, { color: theme.text }]}>Session Timer (min)</Text>
                  <Text style={[styles.settingSub, { color: theme.textSecondary }]}>Timer for entire session. 0 to disable.</Text>
                </View>
                <TextInput 
                  value={fcSessionTimerMins} onChangeText={setFcSessionTimerMins} 
                  keyboardType="number-pad"
                  style={{ borderWidth: 2, borderColor: theme.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 18, fontWeight: '800', width: 60, textAlign: 'center', backgroundColor: '#FFF' }}
                />
              </View>

              <View style={[styles.settingRow, { borderColor: theme.border, padding: 15 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.settingTitle, { color: theme.text }]}>Allow Skipping</Text>
                  <Text style={[styles.settingSub, { color: theme.textSecondary }]}>Skipped cards repeat at the end.</Text>
                </View>
                <Switch value={fcSkipEnabled} onValueChange={setFcSkipEnabled} trackColor={{ false: '#d1d1d1', true: theme.text }} thumbColor={fcSkipEnabled ? '#FFE9A6' : '#f4f3f4'} />
              </View>

              <View style={[styles.actionBtnWrapper, { marginTop: 10 }]}>
                <View style={[styles.actionBtnShadow, { backgroundColor: theme.border }]} />
                <Pressable
                  style={({ pressed }) => [styles.actionBtn, { backgroundColor: '#B8E986', borderColor: theme.border }, pressed && !isGenerating && styles.pressed, isGenerating && { opacity: 0.5 }]}
                  disabled={isGenerating}
                  onPress={() => triggerGeneration()}
                >
                  <Text style={[styles.actionBtnText, { color: theme.text }]}>
                    {queueStatus ? queueStatus : isGenerating ? 'Generating…' : 'Start Session'}
                  </Text>
                </Pressable>
              </View>
              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── Pomodoro Modal ─────────────────────────────────────────────── */}
      <Modal visible={isPomodoroModalOpen} transparent animationType="slide" onRequestClose={() => setIsPomodoroModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.primary, maxHeight: '90%' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>Pomodoro Timer</Text>
              <Pressable onPress={() => setIsPomodoroModalOpen(false)}>
                <Feather name="x" size={24} color={theme.text} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={[styles.modalDescription, { color: theme.text }]}>
                Set up your hardcore focus intervals.
              </Text>

              <View style={[styles.settingRow, { borderColor: theme.border, padding: 15 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.settingTitle, { color: theme.text }]}>Review Time (min)</Text>
                  <Text style={[styles.settingSub, { color: theme.textSecondary }]}>Focus time lock.</Text>
                </View>
                <TextInput 
                  value={pomoReviewMins} onChangeText={setPomoReviewMins} 
                  keyboardType="number-pad"
                  style={{ borderWidth: 2, borderColor: theme.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 18, fontWeight: '800', width: 60, textAlign: 'center', backgroundColor: '#FFF' }}
                />
              </View>

              <View style={[styles.settingRow, { borderColor: theme.border, padding: 15 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.settingTitle, { color: theme.text }]}>Rest Time (min)</Text>
                  <Text style={[styles.settingSub, { color: theme.textSecondary }]}>Break time unlock.</Text>
                </View>
                <TextInput 
                  value={pomoRestMins} onChangeText={setPomoRestMins} 
                  keyboardType="number-pad"
                  style={{ borderWidth: 2, borderColor: theme.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 18, fontWeight: '800', width: 60, textAlign: 'center', backgroundColor: '#FFF' }}
                />
              </View>

              <View style={[styles.actionBtnWrapper, { marginTop: 10 }]}>
                <View style={[styles.actionBtnShadow, { backgroundColor: theme.border }]} />
                <Pressable
                  style={({ pressed }) => [styles.actionBtn, { backgroundColor: '#4ECDC4', borderColor: theme.border }, pressed && styles.pressed]}
                  onPress={() => {
                    const mins = parseInt(pomoReviewMins);
                    if (!mins || mins <= 0) {
                      setNeoAlertState({ title: 'Invalid Timer', message: 'Review time must be greater than 0.' });
                      return;
                    }
                    const newEndTime = Date.now() + (mins * 60 * 1000);
                    setIsReadingPomoActive(true);
                    setReadingPomoMode('focus');
                    setReadingPomoTimeLeft(mins * 60);
                    setIsPomodoroModalOpen(false);
                  }}
                >
                  <Text style={[styles.actionBtnText, { color: theme.text }]}>Start Focus Lock</Text>
                </Pressable>
              </View>
              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── OCR Loading Overlay ─────────────────────────────────────────────── */}
      {isOCRProcessing && (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 2000, justifyContent: 'center', alignItems: 'center' }}>
          <View style={{ backgroundColor: theme.primary, padding: 30, borderRadius: 20, borderWidth: 4, borderColor: theme.border, alignItems: 'center' }}>
            <Text style={{ fontSize: 40, marginBottom: 10 }}>👀</Text>
            <Text style={{ fontSize: 18, fontWeight: '900', color: theme.text }}>Extracting Text...</Text>
            <Text style={{ fontSize: 14, fontWeight: '500', color: theme.textSecondary, marginTop: 5 }}>Vision AI is scanning...</Text>
          </View>
        </View>
      )}

      {/* ── OCR Result Modal ─────────────────────────────────────────────── */}
      <Modal visible={ocrResult !== null} transparent animationType="slide" onRequestClose={() => setOcrResult(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.primary, maxHeight: '85%' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>Extracted Text</Text>
              <Pressable onPress={() => setOcrResult(null)}>
                <Feather name="x" size={24} color={theme.text} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} style={{ borderWidth: 2, borderColor: theme.border, borderRadius: 12, padding: 15, backgroundColor: '#FFF', minHeight: 200, marginBottom: 20 }}>
              <Text style={{ fontSize: 16, color: '#333', lineHeight: 24 }}>{ocrResult}</Text>
            </ScrollView>
            
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1, position: 'relative' }}>
                <View style={[styles.actionBtnShadow, { backgroundColor: theme.border }]} />
                <Pressable
                  style={({ pressed }) => [styles.actionBtn, { backgroundColor: '#4ECDC4', borderColor: theme.border }, pressed && styles.pressed]}
                  onPress={async () => {
                    await Clipboard.setStringAsync(ocrResult || '');
                    setOcrResult(null);
                    setNeoAlertState({ title: 'Copied!', message: 'Text copied to clipboard. You can now paste it anywhere!' });
                  }}
                >
                  <Text style={[styles.actionBtnText, { color: theme.text }]}>Copy to Clipboard</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      <FlashcardSessionOverlay
        visible={isSessionActive}
        flashcards={sessionFlashcards}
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
    position: 'absolute', top: 0, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingBottom: 15,
    borderBottomWidth: 4, borderColor: '#000', zIndex: 100,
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
  toolBtnShadow: { position: 'absolute', top: 3, left: 3, right: -3, bottom: -3, borderRadius: 25 },
  toolBtn: { width: 50, height: 50, borderRadius: 25, borderWidth: 3, justifyContent: 'center', alignItems: 'center' },
  colorDot: { width: 28, height: 28, borderRadius: 14 },
  sizeBtn: { width: 34, height: 34, borderRadius: 8, borderWidth: 2.5, justifyContent: 'center', alignItems: 'center' },

  // ── Bottom bar ──
  bottomToolbar: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    paddingHorizontal: 20, paddingTop: 15,
    backgroundColor: '#FFFDF9', borderTopWidth: 4, borderColor: '#000', zIndex: 100,
  },
  bottomActionsRow: { flexDirection: 'row', alignItems: 'center', gap: 15 },
  primaryActionWrapper: { position: 'relative', flex: 1 },
  primaryActionShadow: { position: 'absolute', top: 4, left: 4, right: -4, bottom: -4, borderRadius: 12 },
  primaryActionBtn: { flexDirection: 'row', height: 60, borderRadius: 12, borderWidth: 4, justifyContent: 'center', alignItems: 'center', gap: 10 },
  primaryActionText: { fontSize: 18, fontWeight: '900' },
  secondaryActionWrapper: { position: 'relative' },
  secondaryActionShadow: { position: 'absolute', top: 4, left: 4, right: -4, bottom: -4, borderRadius: 12 },
  secondaryActionBtn: { width: 60, height: 60, borderRadius: 12, borderWidth: 4, justifyContent: 'center', alignItems: 'center' },

  // ── Floating restore ──
  iconBtnWrapper: { position: 'relative' },
  iconBtnShadow: { position: 'absolute', top: 3, left: 3, right: -3, bottom: -3, borderRadius: 12 },
  iconBtn: { width: 44, height: 44, borderRadius: 12, borderWidth: 3, justifyContent: 'center', alignItems: 'center' },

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

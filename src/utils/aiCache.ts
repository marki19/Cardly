import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

export interface CacheStats {
  sizeBytes: number;
  limitBytes: number;
  percentUsed: number;
  itemCount: number;
}

const CACHE_PREFIX = 'cardly_ai_cache_';
const CACHE_META_KEY = 'cardly_ai_cache_meta';

// Default limit is 50MB (adjustable by user)
export let CURRENT_CACHE_LIMIT = 50 * 1024 * 1024;

export const setCacheLimit = (mb: number) => {
  CURRENT_CACHE_LIMIT = mb * 1024 * 1024;
};

// Normalize text for fuzzy matching (remove extra spaces, punctuation, lowercase)
export const normalizeText = (text: string): string => {
  return text
    .toLowerCase()
    .replace(/[^\w\s]|_/g, '') // remove punctuation
    .replace(/\s+/g, ' ') // collapse spaces
    .trim();
};

export const getHash = async (text: string): Promise<string> => {
  const norm = normalizeText(text);
  const hash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    norm
  );
  return hash;
};

export const getCachedFlashcards = async (text: string): Promise<any | null> => {
  try {
    const hash = await getHash(text);
    const result = await AsyncStorage.getItem(CACHE_PREFIX + hash);
    if (result) {
      return JSON.parse(result);
    }
    return null;
  } catch (e) {
    console.error('Failed to read cache', e);
    return null;
  }
};

export const setCachedFlashcards = async (text: string, flashcards: any) => {
  try {
    const hash = await getHash(text);
    const key = CACHE_PREFIX + hash;
    const value = JSON.stringify(flashcards);
    const size = value.length; // Approximate bytes

    // Retrieve meta
    let meta = { keys: [] as { key: string; size: number; timestamp: number }[] };
    const metaStr = await AsyncStorage.getItem(CACHE_META_KEY);
    if (metaStr) {
      meta = JSON.parse(metaStr);
    }

    // Check size and evict if necessary
    let currentTotalSize = meta.keys.reduce((acc, k) => acc + k.size, 0);
    
    // Simple LRU Eviction
    while (currentTotalSize + size > CURRENT_CACHE_LIMIT && meta.keys.length > 0) {
      // Sort by oldest
      meta.keys.sort((a, b) => a.timestamp - b.timestamp);
      const oldest = meta.keys.shift();
      if (oldest) {
        await AsyncStorage.removeItem(oldest.key);
        currentTotalSize -= oldest.size;
      }
    }

    // Add new
    // Remove if already exists to update timestamp and size
    meta.keys = meta.keys.filter(k => k.key !== key);
    meta.keys.push({ key, size, timestamp: Date.now() });

    await AsyncStorage.setItem(key, value);
    await AsyncStorage.setItem(CACHE_META_KEY, JSON.stringify(meta));
  } catch (e) {
    console.error('Failed to write to cache', e);
  }
};

export const getCacheStats = async (): Promise<CacheStats> => {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const cacheKeys = keys.filter(k => k.startsWith(CACHE_PREFIX) || k.startsWith('flashcards_'));
    let sizeBytes = 0;
    
    // Approximate size
    if (cacheKeys.length > 0) {
      const stores = await AsyncStorage.multiGet(cacheKeys);
      stores.forEach(([k, v]) => {
        if (v) sizeBytes += v.length;
      });
    }

    return {
      sizeBytes,
      limitBytes: CURRENT_CACHE_LIMIT,
      percentUsed: Math.min(100, Math.round((sizeBytes / CURRENT_CACHE_LIMIT) * 100)),
      itemCount: cacheKeys.length
    };
  } catch (e) {
    return { sizeBytes: 0, limitBytes: CURRENT_CACHE_LIMIT, percentUsed: 0, itemCount: 0 };
  }
};

export const clearCache = async () => {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const cacheKeys = keys.filter(k => k.startsWith(CACHE_PREFIX) || k.startsWith('flashcards_'));
    if (cacheKeys.length > 0) {
      await AsyncStorage.multiRemove(cacheKeys);
    }
    await AsyncStorage.removeItem(CACHE_META_KEY);
  } catch (e) {
    console.error('Failed to clear cache', e);
  }
};

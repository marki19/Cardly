import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

// SecureStore rejects values above 2048 bytes on Android, and a Supabase
// session (access + refresh JWT + user object) is comfortably larger than
// that. Values are therefore split across numbered keys.
const CHUNK_SIZE = 1500;
const COUNT_SUFFIX = '__chunks';

const sanitizeKey = (key: string) => key.replace(/[^a-zA-Z0-9._-]/g, '_');
const chunkKey = (key: string, index: number) => `${sanitizeKey(key)}__${index}`;

/** Removes every chunk previously written for `key`, plus the plain value. */
const removeChunks = async (key: string) => {
  const safeKey = sanitizeKey(key);
  const rawCount = await SecureStore.getItemAsync(safeKey + COUNT_SUFFIX);
  const count = rawCount ? Number.parseInt(rawCount, 10) : 0;

  await Promise.all(
    Array.from({ length: Number.isFinite(count) ? count : 0 }, (_, i) =>
      SecureStore.deleteItemAsync(chunkKey(safeKey, i)),
    ),
  );
  await SecureStore.deleteItemAsync(safeKey + COUNT_SUFFIX);
  await SecureStore.deleteItemAsync(safeKey);
};

export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const safeKey = sanitizeKey(key);
    const rawCount = await SecureStore.getItemAsync(safeKey + COUNT_SUFFIX);

    if (!rawCount) {
      const plain = await SecureStore.getItemAsync(safeKey);
      if (plain) return plain;

      // One-time migration: sessions written by older builds live in
      // AsyncStorage in the clear. Move them over, then wipe the plaintext.
      const legacy = await AsyncStorage.getItem(key);
      if (legacy) {
        await secureStorage.setItem(key, legacy);
        await AsyncStorage.removeItem(key);
      }
      return legacy;
    }

    const count = Number.parseInt(rawCount, 10);
    if (!Number.isFinite(count)) return null;

    const parts = await Promise.all(
      Array.from({ length: count }, (_, i) => SecureStore.getItemAsync(chunkKey(safeKey, i))),
    );
    if (parts.some((part) => part === null)) return null;
    return parts.join('');
  },

  async setItem(key: string, value: string): Promise<void> {
    const safeKey = sanitizeKey(key);
    await removeChunks(safeKey);

    const count = Math.max(1, Math.ceil(value.length / CHUNK_SIZE));
    for (let i = 0; i < count; i += 1) {
      await SecureStore.setItemAsync(chunkKey(safeKey, i), value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
    }
    await SecureStore.setItemAsync(safeKey + COUNT_SUFFIX, String(count));
  },

  async removeItem(key: string): Promise<void> {
    await removeChunks(key);
    await AsyncStorage.removeItem(key);
  },
};

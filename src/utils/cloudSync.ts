import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import { supabase } from '../lib/supabase';
import { Collection } from '../types';
import { logger } from './logger';

const BG_SYNC_NOTIFICATION_ID = 'cardly-bg-sync';
const FLASHCARD_MODES = ['default', 'mcq', 'identification', 'fill_blank', 'mixed'] as const;

function computeSyncFileHash(file: { storagePath?: string; name?: string }): string {
  return (file?.storagePath || file?.name || '').replace(/[^a-zA-Z0-9]/g, '');
}

async function attachFlashcardsToFiles(
  filesByFolder: Record<string, any[]>
): Promise<Record<string, any[]>> {
  const out: Record<string, any[]> = {};
  for (const [folderId, list] of Object.entries(filesByFolder)) {
    if (!Array.isArray(list)) continue;
    out[folderId] = await Promise.all(
      list.map(async (file) => {
        const hash = computeSyncFileHash(file);
        if (!hash) return file;
        const cachedFlashcards: Record<string, any[]> = {};
        for (const mode of FLASHCARD_MODES) {
          const key = mode === 'default' ? `flashcards_${hash}` : `flashcards_${hash}_${mode}`;
          try {
            const raw = await AsyncStorage.getItem(key);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed) && parsed.length > 0) {
                cachedFlashcards[mode] = parsed;
              }
            }
          } catch {
            // Ignore malformed local flashcard cache
          }
        }
        return Object.keys(cachedFlashcards).length > 0
          ? { ...file, cachedFlashcards }
          : file;
      })
    );
  }
  return out;
}

export async function hydrateFlashcardsFromFiles(
  filesByFolder: Record<string, any[]>
): Promise<void> {
  for (const list of Object.values(filesByFolder)) {
    if (!Array.isArray(list)) continue;
    for (const file of list) {
      const hash = computeSyncFileHash(file);
      const cached = file?.cachedFlashcards;
      if (!hash || !cached || typeof cached !== 'object') continue;
      for (const [mode, cards] of Object.entries(cached)) {
        if (!Array.isArray(cards) || cards.length === 0) continue;
        const key = mode === 'default' ? `flashcards_${hash}` : `flashcards_${hash}_${mode}`;
        try {
          const existing = await AsyncStorage.getItem(key);
          if (!existing) {
            await AsyncStorage.setItem(key, JSON.stringify(cards));
          }
        } catch {
          // Ignore storage write errors
        }
      }
    }
  }
}

/**
 * Uploads an ArrayBuffer to a presigned R2 URL with real byte-level progress.
 */
export function uploadFileWithProgress(
  signedUrl: string,
  fileBuffer: ArrayBuffer,
  mimeType: string,
  onProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signedUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType || 'application/octet-stream');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        const errBody = (xhr.responseText || '').slice(0, 160);
        logger.error('R2 PUT error:', xhr.status, xhr.responseText);
        reject(new Error(`R2 upload failed (${xhr.status}): ${errBody}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during R2 upload.'));
    xhr.ontimeout = () => reject(new Error('R2 upload timed out.'));
    xhr.send(fileBuffer);
  });
}

export interface CloudWorkspace {
  folders: Collection[];
  filesByFolder: Record<string, any[]>;
  updatedAt?: string;
}

/**
 * Non-destructive workspace merge: combines folders by id and files by storagePath/name
 * so two devices editing simultaneously don't silently overwrite each other.
 */
export function mergeWorkspaces(
  local: { folders: Collection[]; filesByFolder: Record<string, any[]> },
  cloud: { folders: Collection[]; filesByFolder: Record<string, any[]> }
): { folders: Collection[]; filesByFolder: Record<string, any[]> } {
  const folderMap = new Map<string, Collection>();
  for (const f of cloud.folders) folderMap.set(f.id, f);
  for (const f of local.folders) {
    if (!folderMap.has(f.id)) folderMap.set(f.id, f);
  }

  const mergedFiles: Record<string, any[]> = { ...cloud.filesByFolder };
  for (const [fId, list] of Object.entries(local.filesByFolder)) {
    const existing = mergedFiles[fId] || [];
    const seen = new Set(existing.map((item: any) => item.storagePath || item.name));
    const extras = (list || []).filter((item: any) => !seen.has(item.storagePath || item.name));
    mergedFiles[fId] = [...existing, ...extras];
  }

  return { folders: Array.from(folderMap.values()), filesByFolder: mergedFiles };
}

export async function fetchCloudWorkspace(userId: string): Promise<CloudWorkspace | null> {
  try {
    const { data, error } = await supabase
      .from('user_workspace')
      .select('folders, files_by_folder, updated_at')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      logger.warn('[cloudSync] fetchCloudWorkspace skipped:', error.message);
      return null;
    }
    if (!data) return null;

    const cloudFiles =
      data.files_by_folder && typeof data.files_by_folder === 'object'
        ? data.files_by_folder
        : {};
    await hydrateFlashcardsFromFiles(cloudFiles);

    return {
      folders: Array.isArray(data.folders) ? data.folders : [],
      filesByFolder: cloudFiles,
      updatedAt: typeof data.updated_at === 'string' ? data.updated_at : undefined,
    };
  } catch (err: any) {
    logger.warn('[cloudSync] fetchCloudWorkspace error:', err?.message ?? err);
    return null;
  }
}

export async function saveCloudWorkspace(
  userId: string,
  folders: Collection[],
  filesByFolder: Record<string, any[]>,
  knownUpdatedAt?: string
): Promise<{ updatedAt?: string; merged?: CloudWorkspace } | void> {
  try {
    let foldersToSave = folders;
    let filesToSave = filesByFolder;
    let mergedResult: CloudWorkspace | undefined;

    if (knownUpdatedAt) {
      const remote = await fetchCloudWorkspace(userId);
      if (remote?.updatedAt && remote.updatedAt > knownUpdatedAt) {
        const merged = mergeWorkspaces({ folders, filesByFolder }, remote);
        foldersToSave = merged.folders;
        filesToSave = merged.filesByFolder;
        mergedResult = { ...merged };
      }
    }

    const enrichedFiles = await attachFlashcardsToFiles(filesToSave);
    const nextUpdatedAt = new Date().toISOString();
    const { error } = await supabase.from('user_workspace').upsert({
      user_id: userId,
      folders: foldersToSave,
      files_by_folder: enrichedFiles,
      updated_at: nextUpdatedAt,
    });
    if (error) {
      logger.warn('[cloudSync] saveCloudWorkspace skipped:', error.message);
      return;
    }
    return {
      updatedAt: nextUpdatedAt,
      merged: mergedResult ? { ...mergedResult, updatedAt: nextUpdatedAt } : undefined,
    };
  } catch (err: any) {
    logger.warn('[cloudSync] saveCloudWorkspace error:', err?.message ?? err);
  }
}

export async function syncCloudWorkspaceFromLocal(): Promise<void> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;
    if (!userId || session?.user?.is_anonymous) return;

    const [foldersRaw, filesRaw] = await Promise.all([
      AsyncStorage.getItem(`cardly_folders_${userId}`),
      AsyncStorage.getItem(`cardly_filesByFolder_${userId}`),
    ]);
    const folders: Collection[] = foldersRaw ? JSON.parse(foldersRaw) : [];
    const filesByFolder: Record<string, any[]> = filesRaw ? JSON.parse(filesRaw) : {};
    await saveCloudWorkspace(userId, folders, filesByFolder);
  } catch {
    // Non-blocking background sync
  }
}

async function updateSyncNotification(title: string, body: string): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const perms = await Notifications.getPermissionsAsync();
    if (perms.status !== 'granted') return;

    await Notifications.scheduleNotificationAsync({
      identifier: BG_SYNC_NOTIFICATION_ID,
      content: {
        title,
        body,
        sound: false,
        sticky: false,
      },
      trigger: null,
    });
  } catch {
    // Ignore notification scheduling errors on unsupported environments
  }
}

/**
 * Checks all cloud-synced files in filesByFolder and auto-downloads any file
 * missing on this device (e.g. after logging in on a new device), posting
 * progress updates via local notifications.
 */
export async function syncMissingFilesInBackground(
  filesByFolder: Record<string, any[]>,
  onFileDownloaded: (folderId: string, storagePath: string, localUri: string) => void
): Promise<{ downloaded: number; totalMissing: number }> {
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) {
    return { downloaded: 0, totalMissing: 0 };
  }

  const missing: { folderId: string; file: any }[] = [];

  for (const [folderId, files] of Object.entries(filesByFolder)) {
    if (!Array.isArray(files)) continue;
    for (const file of files) {
      if (!file?.storagePath) continue;
      if (file.uri) {
        try {
          const info = await FileSystem.getInfoAsync(file.uri);
          if (info.exists) continue;
        } catch {
          // Treat as missing if stat fails
        }
      }
      missing.push({ folderId, file });
    }
  }

  if (missing.length === 0) return { downloaded: 0, totalMissing: 0 };

  const syncDir = `${FileSystem.documentDirectory}cardly_files/`;
  try {
    await FileSystem.makeDirectoryAsync(syncDir, { intermediates: true });
  } catch {
    // Directory may already exist
  }

  let completed = 0;
  for (let i = 0; i < missing.length; i++) {
    const { folderId, file } = missing[i];
    const displayName = file.name || 'document';
    await updateSyncNotification(
      `Syncing Cardly Library (${i + 1}/${missing.length})`,
      `Downloading ${displayName} in background...`
    );

    try {
      const { data: signData, error: signError } = await supabase.functions.invoke('r2-storage', {
        body: { action: 'download', storagePath: file.storagePath },
      });
      if (signError || !signData?.signedUrl) continue;

      const safeFileName = String(file.storagePath).split('/').pop() || `${Date.now()}_${displayName}`;
      const targetUri = `${syncDir}${safeFileName}`;
      const result = await FileSystem.downloadAsync(signData.signedUrl, targetUri);
      if (result.status >= 200 && result.status < 300) {
        completed++;
        onFileDownloaded(folderId, file.storagePath, result.uri);
      }
    } catch (err: any) {
      logger.warn('[cloudSync] Background download failed for', displayName, err?.message ?? err);
    }
  }

  if (completed > 0) {
    await updateSyncNotification(
      'Cardly Sync Complete',
      `${completed} file${completed > 1 ? 's' : ''} downloaded for offline access.`
    );
  }

  return { downloaded: completed, totalMissing: missing.length };
}

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/edgeFunctions';
import { Collection } from '../types';
import { uploadFileWithProgress } from './cloudSync';

export function computeFileHash(file: { storagePath?: string; name?: string }): string {
  return (file?.storagePath || file?.name || '').replace(/[^a-zA-Z0-9]/g, '');
}

export interface SharedFolderBundle {
  version: 1;
  folder: {
    title: string;
    description?: string;
    color: string;
    tabColor: string;
    icon: string;
  };
  files: {
    name: string;
    mimeType?: string;
    size?: number;
    storagePath?: string;
    flashcards: any[];
    flashcardsByMode?: Record<string, any[]>;
  }[];
}

const SHARE_FLASHCARD_MODES = ['default', 'mcq', 'identification', 'fill_blank', 'mixed'] as const;

export interface SharedFolderAttachmentPayload {
  folderTitle: string;
  folderColor: string;
  fileCount: number;
  cardCount: number;
  bundleStoragePath: string;
}

async function uploadLocalFileToR2(senderId: string, file: any): Promise<string> {
  const safeName = (file.name || 'document').replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${senderId}/${Date.now()}_${safeName}`;
  const localRes = await fetch(file.uri);
  const fileBuffer = await localRes.arrayBuffer();
  const { data: fileSignData, error: fileSignErr } = await supabase.functions.invoke('r2-storage', {
    body: {
      action: 'upload',
      storagePath,
      fileSize: fileBuffer.byteLength,
    },
  });
  if (fileSignErr || !fileSignData?.signedUrl) {
    throw new Error(
      await functionErrorMessage(fileSignErr, `Failed to upload "${file.name || 'file'}" for sharing.`)
    );
  }
  await uploadFileWithProgress(
    fileSignData.signedUrl,
    fileBuffer,
    file.mimeType || 'application/octet-stream',
    () => {}
  );
  return storagePath;
}

/**
 * Shares a folder, its R2 file references, and cached flashcards via Cloudflare R2 (never Supabase Storage).
 */
export async function shareFolderWithFriend(params: {
  senderId: string;
  recipientId: string;
  conversationId: string;
  folder: Collection;
  files: any[];
}): Promise<void> {
  const { senderId, recipientId, conversationId, folder, files } = params;

  const bundleFiles: SharedFolderBundle['files'] = [];
  const grantPaths: string[] = [];
  let totalCards = 0;

  for (const file of files) {
    const hash = computeFileHash(file);
    let flashcards: any[] = [];
    const flashcardsByMode: Record<string, any[]> = {};
    if (hash) {
      for (const mode of SHARE_FLASHCARD_MODES) {
        const key = mode === 'default' ? `flashcards_${hash}` : `flashcards_${hash}_${mode}`;
        try {
          const raw = await AsyncStorage.getItem(key);
          const parsed = raw ? JSON.parse(raw) : null;
          if (Array.isArray(parsed) && parsed.length > 0) {
            flashcardsByMode[mode] = parsed;
            if (mode === 'default' || (mode === 'mcq' && flashcards.length === 0)) {
              flashcards = parsed;
            }
          }
        } catch {
          // Ignore malformed cache entry
        }
      }
    }
    const modeCount = Object.entries(flashcardsByMode)
      .filter(([m]) => !(m === 'default' && flashcardsByMode.mcq))
      .reduce((sum, [, arr]) => sum + arr.length, 0);
    totalCards += modeCount;

    let effectiveStoragePath: string | undefined = file.storagePath;
    if (effectiveStoragePath) {
      const isOwner = effectiveStoragePath.startsWith(`${senderId}/`);
      let hasGrant = isOwner;
      if (!hasGrant) {
        const { data: grantRow } = await supabase
          .from('shared_r2_assets')
          .select('id')
          .eq('recipient_id', senderId)
          .eq('storage_path', effectiveStoragePath)
          .maybeSingle();
        hasGrant = Boolean(grantRow);
      }

      if (!hasGrant) {
        // File exists locally (e.g. from another account on this device) — re-upload under senderId
        if (!file.uri) {
          throw new Error(
            `Cannot share "${file.name || 'file'}": uploaded under another account and not stored locally.`
          );
        }
        effectiveStoragePath = await uploadLocalFileToR2(senderId, file);
      }
    } else if (file.uri) {
      effectiveStoragePath = await uploadLocalFileToR2(senderId, file);
    }

    if (effectiveStoragePath) grantPaths.push(effectiveStoragePath);

    bundleFiles.push({
      name: file.name || 'document',
      mimeType: file.mimeType,
      size: file.size,
      storagePath: effectiveStoragePath,
      flashcards,
      ...(Object.keys(flashcardsByMode).length > 0 ? { flashcardsByMode } : {}),
    });
  }

  const bundle: SharedFolderBundle = {
    version: 1,
    folder: {
      title: folder.title,
      description: folder.description,
      color: folder.color,
      tabColor: folder.tabColor,
      icon: folder.icon,
    },
    files: bundleFiles,
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(bundle));
  const bundleStoragePath = `${senderId}/shared_${Date.now()}_${folder.id}.json`;

  const { data: signData, error: signError } = await supabase.functions.invoke('r2-storage', {
    body: {
      action: 'upload',
      storagePath: bundleStoragePath,
      fileSize: jsonBytes.byteLength,
    },
  });
  if (signError) {
    throw new Error(await functionErrorMessage(signError, 'Failed to sign R2 folder bundle upload.'));
  }
  if (!signData?.signedUrl) {
    throw new Error('No R2 upload URL returned for shared folder.');
  }

  await uploadFileWithProgress(
    signData.signedUrl,
    jsonBytes.buffer as ArrayBuffer,
    'application/json',
    () => {}
  );

  grantPaths.push(bundleStoragePath);

  const uniquePaths = Array.from(new Set(grantPaths));
  const { error: grantError } = await supabase.from('shared_r2_assets').upsert(
    uniquePaths.map((storage_path) => ({
      sender_id: senderId,
      recipient_id: recipientId,
      storage_path,
    })),
    { onConflict: 'recipient_id,storage_path' }
  );
  if (grantError) {
    throw new Error(grantError.message || 'Could not grant friend access to shared R2 files.');
  }

  const payload: SharedFolderAttachmentPayload = {
    folderTitle: folder.title,
    folderColor: folder.color || '#FFD166',
    fileCount: bundleFiles.length,
    cardCount: totalCards,
    bundleStoragePath,
  };

  const { error: msgError } = await supabase.from('messages').insert({
    conversation_id: conversationId,
    sender_id: senderId,
    content: `Shared folder "${folder.title}" (${bundleFiles.length} files, ${totalCards} flashcards)`,
    attachment_type: 'shared_folder',
    attachment_payload: payload,
  });

  if (msgError) {
    throw new Error(msgError.message || 'Could not send shared folder message.');
  }
}

/**
 * Downloads a shared folder bundle + its files from Cloudflare R2 into local storage & AsyncStorage.
 */
export async function importSharedFolderFromR2(params: {
  payload: SharedFolderAttachmentPayload;
  setFolders: React.Dispatch<React.SetStateAction<Collection[]>>;
  setFilesByFolder: React.Dispatch<React.SetStateAction<Record<string, any[]>>>;
}): Promise<{ folder: Collection; folderTitle: string; fileCount: number; cardCount: number }> {
  const { payload, setFolders, setFilesByFolder } = params;
  if (!payload?.bundleStoragePath) {
    throw new Error('Missing shared folder bundle path.');
  }

  const { data: bundleSign, error: bundleSignErr } = await supabase.functions.invoke('r2-storage', {
    body: { action: 'download', storagePath: payload.bundleStoragePath },
  });
  if (bundleSignErr) {
    throw new Error(await functionErrorMessage(bundleSignErr, 'Could not access shared folder in R2.'));
  }
  if (!bundleSign?.signedUrl) throw new Error('Missing R2 download URL.');

  const bundleRes = await fetch(bundleSign.signedUrl);
  if (!bundleRes.ok) throw new Error(`Failed to download shared folder (${bundleRes.status}).`);
  const bundle = (await bundleRes.json()) as SharedFolderBundle;

  const newFolderId = Crypto.randomUUID();
  const newFolder: Collection = {
    id: newFolderId,
    title: bundle.folder.title || payload.folderTitle || 'Shared Folder',
    description: bundle.folder.description || 'Shared by friend',
    icon: (bundle.folder.icon as any) || 'folder',
    color: bundle.folder.color || '#FFD166',
    tabColor: bundle.folder.tabColor || '#E0B240',
  };

  const importedFiles: any[] = [];
  let totalCards = 0;

  const syncDir =
    Platform.OS !== 'web' && FileSystem.documentDirectory
      ? `${FileSystem.documentDirectory}cardly_files/`
      : null;

  if (syncDir) {
    try {
      await FileSystem.makeDirectoryAsync(syncDir, { intermediates: true });
    } catch {
      // Directory already exists
    }
  }

  for (const f of bundle.files || []) {
    let localUri = '';
    if (f.storagePath && syncDir) {
      try {
        const { data: fileSign } = await supabase.functions.invoke('r2-storage', {
          body: { action: 'download', storagePath: f.storagePath },
        });
        if (fileSign?.signedUrl) {
          const safeName = String(f.storagePath).split('/').pop() || `${Date.now()}_${f.name}`;
          const targetUri = `${syncDir}${safeName}`;
          const dl = await FileSystem.downloadAsync(fileSign.signedUrl, targetUri);
          if (dl.status >= 200 && dl.status < 300) {
            localUri = dl.uri;
          }
        }
      } catch {
        // Keep metadata even if offline download skips one file
      }
    }

    const importedFile = {
      name: f.name,
      mimeType: f.mimeType,
      size: f.size,
      storagePath: f.storagePath,
      uri: localUri || undefined,
    };
    importedFiles.push(importedFile);

    const hash = computeFileHash(importedFile);
    if (hash) {
      if (f.flashcardsByMode && typeof f.flashcardsByMode === 'object') {
        for (const [mode, cards] of Object.entries(f.flashcardsByMode)) {
          if (!Array.isArray(cards) || cards.length === 0) continue;
          const key = mode === 'default' ? `flashcards_${hash}` : `flashcards_${hash}_${mode}`;
          await AsyncStorage.setItem(key, JSON.stringify(cards));
        }
        if (!f.flashcardsByMode.default && Array.isArray(f.flashcardsByMode.mcq) && f.flashcardsByMode.mcq.length > 0) {
          await AsyncStorage.setItem(`flashcards_${hash}`, JSON.stringify(f.flashcardsByMode.mcq));
        }
        totalCards += Object.entries(f.flashcardsByMode)
          .filter(([m]) => !(m === 'default' && f.flashcardsByMode?.mcq))
          .reduce((sum, [, arr]) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
      } else if (Array.isArray(f.flashcards) && f.flashcards.length > 0) {
        await AsyncStorage.setItem(`flashcards_${hash}`, JSON.stringify(f.flashcards));
        await AsyncStorage.setItem(`flashcards_${hash}_mcq`, JSON.stringify(f.flashcards));
        totalCards += f.flashcards.length;
      }
    }
  }

  setFolders((prev) => [newFolder, ...prev]);
  setFilesByFolder((prev) => ({
    ...prev,
    [newFolderId]: importedFiles,
  }));

  return {
    folder: newFolder,
    folderTitle: newFolder.title,
    fileCount: importedFiles.length,
    cardCount: totalCards,
  };
}

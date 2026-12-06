import { useState, useEffect, useRef, useCallback } from 'react';
import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Session } from '@supabase/supabase-js';
import { Collection } from '../types';
import { supabase } from '../lib/supabase';
import { functionErrorMessage } from '../lib/edgeFunctions';
import { UploadProgressState } from '../components/UploadProgressModal';
import {
  uploadFileWithProgress,
  fetchCloudWorkspace,
  saveCloudWorkspace,
  syncMissingFilesInBackground,
  mergeWorkspaces,
} from '../utils/cloudSync';
import { logger } from '../utils/logger';

const MAX_UPLOAD_BYTES = 300 * 1024 * 1024; // 300 MB

function getWorkspaceStorageKeys(userId?: string | null) {
  const scope = userId || 'guest';
  return {
    foldersKey: `cardly_folders_${scope}`,
    filesKey: `cardly_filesByFolder_${scope}`,
  };
}

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    logger.warn('[useWorkspace] Corrupt local JSON ignored:', err);
    return fallback;
  }
}

export function useWorkspace(session: Session | null) {
  const [folders, setFolders] = useState<Collection[]>([]);
  const [filesByFolder, setFilesByFolder] = useState<Record<string, any[]>>({});
  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isPullingCloud, setIsPullingCloud] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState>({
    visible: false,
    fileName: '',
    currentIndex: 1,
    totalFiles: 1,
    progress: 0,
    stage: 'Preparing...',
  });

  const cloudUpdatedAtRef = useRef<string | undefined>(undefined);
  const loadedUserIdRef = useRef<string | null | undefined>(undefined);
  const currentUserId = session?.user?.id ?? null;
  const isAnonymous = Boolean(session?.user?.is_anonymous);

  useEffect(() => {
    let cancelled = false;

    const loadData = async () => {
      setIsDataLoaded(false);
      setFolders([]);
      setFilesByFolder({});
      cloudUpdatedAtRef.current = undefined;
      loadedUserIdRef.current = undefined;

      const { foldersKey, filesKey } = getWorkspaceStorageKeys(currentUserId);
      let initialFolders: Collection[] = [];
      let initialFiles: Record<string, any[]> = {};

      try {
        const [savedFolders, savedFiles] = await Promise.all([
          AsyncStorage.getItem(foldersKey),
          AsyncStorage.getItem(filesKey),
        ]);

        if (savedFolders !== null || savedFiles !== null) {
          initialFolders = safeJsonParse<Collection[]>(savedFolders, []);
          initialFiles = safeJsonParse<Record<string, any[]>>(savedFiles, {});
        } else if (currentUserId && !isAnonymous) {
          // One-time migration from legacy unscoped keys: only claim folders/files belonging to this userId (or local-only)
          const [legacyFoldersRaw, legacyFilesRaw] = await Promise.all([
            AsyncStorage.getItem('cardly_folders'),
            AsyncStorage.getItem('cardly_filesByFolder'),
          ]);
          const legacyFolders = safeJsonParse<Collection[]>(legacyFoldersRaw, []);
          const legacyFiles = safeJsonParse<Record<string, any[]>>(legacyFilesRaw, {});

          if (legacyFolders.length > 0 || Object.keys(legacyFiles).length > 0) {
            const hasForeignCloudFiles = Object.values(legacyFiles).some(
              (list) =>
                Array.isArray(list) &&
                list.some((f: any) => f?.storagePath && !String(f.storagePath).startsWith(`${currentUserId}/`))
            );
            const hasOwnedCloudFiles = Object.values(legacyFiles).some(
              (list) =>
                Array.isArray(list) &&
                list.some((f: any) => f?.storagePath && String(f.storagePath).startsWith(`${currentUserId}/`))
            );

            if (hasOwnedCloudFiles || !hasForeignCloudFiles) {
              initialFolders = legacyFolders;
              const filteredFiles: Record<string, any[]> = {};
              for (const [fId, list] of Object.entries(legacyFiles)) {
                filteredFiles[fId] = (list || []).filter(
                  (f: any) => !f?.storagePath || String(f.storagePath).startsWith(`${currentUserId}/`)
                );
              }
              initialFiles = filteredFiles;
              await Promise.all([
                AsyncStorage.removeItem('cardly_folders'),
                AsyncStorage.removeItem('cardly_filesByFolder'),
              ]);
            }
          }
        }

        if (!cancelled) {
          setFolders(initialFolders);
          setFilesByFolder(initialFiles);
          loadedUserIdRef.current = currentUserId;
          setIsDataLoaded(true);
        }

        // Auto-sync with this account's cloud workspace (folders + flashcards + missing R2 files)
        if (currentUserId && !isAnonymous) {
          const cloud = await fetchCloudWorkspace(currentUserId);
          if (!cancelled && cloud) {
            cloudUpdatedAtRef.current = cloud.updatedAt;
            const merged = mergeWorkspaces(
              { folders: initialFolders, filesByFolder: initialFiles },
              cloud
            );
            setFolders(merged.folders);
            setFilesByFolder(merged.filesByFolder);

            void syncMissingFilesInBackground(
              merged.filesByFolder,
              (folderId, storagePath, localUri) => {
                if (cancelled) return;
                setFilesByFolder((prev) => ({
                  ...prev,
                  [folderId]: (prev[folderId] || []).map((f: any) =>
                    f.storagePath === storagePath ? { ...f, uri: localUri } : f
                  ),
                }));
              }
            );
          }
        }
      } catch (e) {
        logger.error('Failed to load workspace data', e);
        if (!cancelled) {
          loadedUserIdRef.current = currentUserId;
          setIsDataLoaded(true);
        }
      }
    };

    void loadData();
    return () => {
      cancelled = true;
    };
  }, [currentUserId, isAnonymous]);

  useEffect(() => {
    if (!isDataLoaded || loadedUserIdRef.current !== currentUserId) return;

    const { foldersKey, filesKey } = getWorkspaceStorageKeys(currentUserId);
    void AsyncStorage.setItem(foldersKey, JSON.stringify(folders));
    void AsyncStorage.setItem(filesKey, JSON.stringify(filesByFolder));

    if (!currentUserId || isAnonymous) return;

    const timer = setTimeout(async () => {
      const res = await saveCloudWorkspace(
        currentUserId,
        folders,
        filesByFolder,
        cloudUpdatedAtRef.current
      );
      if (res?.updatedAt) {
        cloudUpdatedAtRef.current = res.updatedAt;
      }
      if (res?.merged) {
        setFolders(res.merged.folders);
        setFilesByFolder(res.merged.filesByFolder);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [folders, filesByFolder, isDataLoaded, currentUserId, isAnonymous]);

  const pickDocument = useCallback(async (activeFolderId: string | null) => {
    if (!activeFolderId) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const validAssets = result.assets.filter((asset) => {
          const fileName = asset.name.toLowerCase();
          return (
            fileName.endsWith('.pdf') ||
            fileName.endsWith('.docx') ||
            fileName.endsWith('.doc') ||
            fileName.endsWith('.pptx') ||
            fileName.endsWith('.ppt') ||
            fileName.endsWith('.txt') ||
            fileName.endsWith('.csv') ||
            fileName.endsWith('.json')
          );
        });

        if (validAssets.length === 0) {
          if (Platform.OS === 'web') {
            window.alert('Invalid file type. Please upload a PDF, DOCX, PPTX, TXT, CSV, or JSON file.');
          } else {
            Alert.alert('Invalid File', 'Please upload a PDF, DOCX, PPTX, TXT, CSV, or JSON file.');
          }
          return;
        }

        setIsUploading(true);
        try {
          const { data: { session: activeSession } } = await supabase.auth.getSession();
          const userId = activeSession?.user?.id;
          if (!userId) throw new Error('Not logged in');

          const uploadedAssets: any[] = [];

          try {
            for (let i = 0; i < validAssets.length; i++) {
              const newFile = validAssets[i];
              if (typeof newFile.size === 'number' && newFile.size > MAX_UPLOAD_BYTES) {
                const sizeMb = (newFile.size / (1024 * 1024)).toFixed(1);
                throw new Error(
                  `File "${newFile.name}" is too large (${sizeMb} MB). Maximum upload size is 300 MB.`
                );
              }

              setUploadProgress({
                visible: true,
                fileName: newFile.name,
                currentIndex: i + 1,
                totalFiles: validAssets.length,
                progress: 5,
                stage: 'Preparing file...',
              });

              const fileResponse = await fetch(newFile.uri);
              const fileBuffer = await fileResponse.arrayBuffer();

              if (fileBuffer.byteLength > MAX_UPLOAD_BYTES) {
                const sizeMb = (fileBuffer.byteLength / (1024 * 1024)).toFixed(1);
                throw new Error(
                  `File "${newFile.name}" is too large (${sizeMb} MB). Maximum upload size is 300 MB.`
                );
              }

              setUploadProgress((prev) => ({
                ...prev,
                progress: 20,
                stage: 'Requesting secure R2 upload URL...',
              }));

              const cleanFileName = newFile.name.replace(/[^a-zA-Z0-9.-]/g, '_');
              const storagePath = `${userId}/${Date.now()}_${cleanFileName}`;

              const { data: signData, error: signError } = await supabase.functions.invoke('r2-storage', {
                body: { action: 'upload', storagePath, fileSize: fileBuffer.byteLength },
              });
              if (signError) {
                throw new Error(await functionErrorMessage(signError, 'Failed to get R2 upload URL.'));
              }
              if (signData?.error) throw new Error(signData.error);
              if (!signData?.signedUrl) throw new Error('No R2 upload URL returned.');

              setUploadProgress((prev) => ({
                ...prev,
                progress: 30,
                stage: 'Uploading to Cloudflare R2...',
              }));

              await uploadFileWithProgress(
                signData.signedUrl,
                fileBuffer,
                newFile.mimeType || 'application/octet-stream',
                (pct) => {
                  const mapped = 30 + Math.round(pct * 0.65);
                  setUploadProgress((prev) => ({ ...prev, progress: mapped }));
                }
              );

              if (Platform.OS !== 'web' && FileSystem.documentDirectory) {
                try {
                  const localDir = `${FileSystem.documentDirectory}cardly_files/`;
                  await FileSystem.makeDirectoryAsync(localDir, { intermediates: true });
                  const localTarget = `${localDir}${Date.now()}_${cleanFileName}`;
                  await FileSystem.copyAsync({ from: newFile.uri, to: localTarget });
                  (newFile as any).uri = localTarget;
                } catch (copyErr) {
                  logger.warn('[useWorkspace] Failed to persist local file copy:', copyErr);
                }
              }

              setUploadProgress((prev) => ({
                ...prev,
                progress: 100,
                stage: 'Saved locally & synced to cloud!',
              }));

              (newFile as any).storagePath = storagePath;
              uploadedAssets.push(newFile);
            }
          } finally {
            if (uploadedAssets.length > 0) {
              setFilesByFolder((prev) => ({
                ...prev,
                [activeFolderId]: [...(prev[activeFolderId] || []), ...uploadedAssets],
              }));
            }
          }
        } catch (uploadErr: any) {
          logger.error('Upload error:', uploadErr);
          const message = uploadErr?.message || 'Unknown upload error.';
          if (Platform.OS === 'web') {
            window.alert(`Upload Failed: ${message}`);
          } else {
            Alert.alert('Upload Failed', message);
          }
        } finally {
          setIsUploading(false);
          setUploadProgress((prev) => ({ ...prev, visible: false }));
        }
      }
    } catch {
      Alert.alert('Error', 'Failed to pick a document');
    }
  }, []);

  const pullCloudFiles = useCallback(async () => {
    const userId = session?.user?.id;
    if (!userId || session?.user?.is_anonymous) {
      Alert.alert('Sign In Required', 'Please sign in to pull your files from another device.');
      return;
    }
    if (isPullingCloud) return;

    setIsPullingCloud(true);
    try {
      const cloud = await fetchCloudWorkspace(userId);
      if (!cloud) {
        Alert.alert('Cloud Library', 'No cloud backup found for this account yet.');
        return;
      }

      cloudUpdatedAtRef.current = cloud.updatedAt;
      const merged = mergeWorkspaces({ folders, filesByFolder }, cloud);
      setFolders(merged.folders);
      setFilesByFolder(merged.filesByFolder);

      const { downloaded, totalMissing } = await syncMissingFilesInBackground(
        merged.filesByFolder,
        (folderId, storagePath, localUri) => {
          setFilesByFolder((prev) => ({
            ...prev,
            [folderId]: (prev[folderId] || []).map((f: any) =>
              f.storagePath === storagePath ? { ...f, uri: localUri } : f
            ),
          }));
        }
      );

      if (totalMissing === 0) {
        Alert.alert('Up to Date', 'All of your cloud files are already stored locally on this device.');
      } else {
        Alert.alert(
          'Cloud Pull Complete',
          `Downloaded ${downloaded} of ${totalMissing} file${totalMissing === 1 ? '' : 's'} to local storage.`
        );
      }
    } catch (err: any) {
      logger.error('[useWorkspace] pullCloudFiles failed:', err);
      Alert.alert('Sync Failed', err?.message || 'Could not pull files from cloud storage.');
    } finally {
      setIsPullingCloud(false);
    }
  }, [session?.user?.id, session?.user?.is_anonymous, isPullingCloud, folders, filesByFolder]);

  return {
    folders,
    setFolders,
    filesByFolder,
    setFilesByFolder,
    isDataLoaded,
    isUploading,
    isPullingCloud,
    uploadProgress,
    pickDocument,
    pullCloudFiles,
  };
}

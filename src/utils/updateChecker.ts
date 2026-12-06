import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { logger } from './logger';

const GITHUB_LATEST_RELEASE_URL = 'https://api.github.com/repos/marki19/Cardly/releases/latest';
export const RELEASES_PAGE_URL = 'https://github.com/marki19/Cardly/releases/latest';
const NOTIFIED_TAG_KEY = 'cardly_notified_release_tag';

export function isNewerVersion(latestTag: string, currentVersion: string): boolean {
  const parse = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);

  const a = parse(latestTag);
  const b = parse(currentVersion);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

export interface UpdateAlertPayload {
  id: string;
  title: string;
  message: string;
  date: string;
  type: 'info' | 'warning' | 'error';
  read: boolean;
}

/**
 * Checks GitHub Releases once per new version tag and fires a local push
 * notification + in-app alert when a newer Cardly APK is published.
 */
export async function checkForAppUpdate(
  onInAppAlert?: (alert: UpdateAlertPayload) => void
): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return;

    const data = await res.json();
    const tag = typeof data?.tag_name === 'string' ? data.tag_name.trim() : '';
    if (!tag) return;

    const currentVersion = Constants.expoConfig?.version ?? '1.0.0';
    if (!isNewerVersion(tag, currentVersion)) return;

    const lastNotified = await AsyncStorage.getItem(NOTIFIED_TAG_KEY);
    if (lastNotified === tag) return;

    const releaseUrl =
      typeof data?.html_url === 'string' ? data.html_url : RELEASES_PAGE_URL;
    const releaseTitle = `Cardly ${tag} Available`;
    const releaseBody = 'A new app update is ready. Tap to download from GitHub Releases.';

    onInAppAlert?.({
      id: `update-${tag}`,
      title: releaseTitle,
      message: `${releaseBody} (${releaseUrl})`,
      date: new Date().toISOString(),
      type: 'info',
      read: false,
    });

    const perms = await Notifications.getPermissionsAsync();
    if (perms.status === 'granted') {
      await Notifications.scheduleNotificationAsync({
        identifier: `cardly-update-${tag}`,
        content: {
          title: releaseTitle,
          body: releaseBody,
          data: { url: releaseUrl },
        },
        trigger: null,
      });
    }

    await AsyncStorage.setItem(NOTIFIED_TAG_KEY, tag);
  } catch (err) {
    logger.warn('[updateChecker] Update check skipped:', err);
  }
}

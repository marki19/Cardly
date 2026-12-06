import React from 'react';
import { Modal, View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { ThemePalette } from '../context/SettingsContext';

export interface UploadProgressState {
  visible: boolean;
  fileName: string;
  currentIndex: number;
  totalFiles: number;
  progress: number; // 0 to 100
  stage: string;
}

interface UploadProgressModalProps {
  theme: ThemePalette;
  state: UploadProgressState;
}

export const UploadProgressModal: React.FC<UploadProgressModalProps> = ({ theme, state }) => {
  if (!state.visible) return null;

  const pct = Math.max(0, Math.min(100, Math.round(state.progress)));
  const isBatch = state.totalFiles > 1;

  return (
    <Modal visible={state.visible} transparent animationType="fade" statusBarTranslucent>
      <View style={styles.overlay}>
        <View style={styles.cardWrap}>
          <View style={[styles.shadow, { backgroundColor: theme.border }]} />
          <View style={[styles.card, { backgroundColor: theme.primary, borderColor: theme.border }]}>
            {/* Header Badge */}
            <View style={styles.headerRow}>
              <View style={[styles.iconBadge, { backgroundColor: theme.accent, borderColor: theme.border }]}>
                <Feather name="upload-cloud" size={22} color={theme.text} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={[styles.title, { color: theme.text }]}>
                  {isBatch ? `Uploading Files (${state.currentIndex}/${state.totalFiles})` : 'Uploading File'}
                </Text>
                <Text style={[styles.stageText, { color: theme.textSecondary }]}>{state.stage}</Text>
              </View>
              <View style={[styles.pctBadge, { borderColor: theme.border, backgroundColor: '#4ECDC4' }]}>
                <Text style={styles.pctText}>{pct}%</Text>
              </View>
            </View>

            {/* File Name Pill */}
            <View style={[styles.filePill, { borderColor: theme.border, backgroundColor: '#FFF' }]}>
              <Feather name="file-text" size={16} color="#000" />
              <Text style={styles.fileName} numberOfLines={1}>
                {state.fileName || 'Preparing...'}
              </Text>
              <ActivityIndicator size="small" color="#000" />
            </View>

            {/* Neo-Brutalist Progress Bar */}
            <View style={[styles.track, { borderColor: theme.border }]}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${pct}%`,
                    backgroundColor: pct >= 100 ? '#4ECDC4' : '#FFD166',
                    borderRightWidth: pct > 0 && pct < 100 ? 3 : 0,
                    borderColor: theme.border,
                  },
                ]}
              />
            </View>

            <Text style={[styles.hint, { color: theme.textSecondary }]}>
              Syncing directly to Cloudflare R2 & your account library...
            </Text>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  cardWrap: {
    width: '100%',
    maxWidth: 400,
    position: 'relative',
  },
  shadow: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: -6,
    bottom: -6,
    borderRadius: 18,
  },
  card: {
    borderWidth: 4,
    borderRadius: 18,
    padding: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  iconBadge: {
    width: 46,
    height: 46,
    borderRadius: 12,
    borderWidth: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
  },
  stageText: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  pctBadge: {
    borderWidth: 2.5,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pctText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000',
  },
  filePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 2.5,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  fileName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    color: '#000',
  },
  track: {
    height: 20,
    backgroundColor: '#E5E7EB',
    borderWidth: 3,
    borderRadius: 10,
    overflow: 'hidden',
    marginBottom: 12,
  },
  fill: {
    height: '100%',
  },
  hint: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});

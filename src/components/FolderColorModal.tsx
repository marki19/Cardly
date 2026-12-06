import React from 'react';
import { View, Text, StyleSheet, Modal, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Collection, FOLDER_COLORS } from '../types';

interface FolderColorModalProps {
  isOpen: boolean;
  onClose: () => void;
  folder: Collection | null;
  onSelectColor: (color: string, tabColor: string) => void;
}

export const FolderColorModal: React.FC<FolderColorModalProps> = ({
  isOpen,
  onClose,
  folder,
  onSelectColor,
}) => {
  if (!folder) return null;

  return (
    <Modal visible={isOpen} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.modalWrap} onPress={(e) => e.stopPropagation()}>
          <View style={styles.modalShadow} />
          <View style={styles.modalContent}>
            <View style={styles.headerRow}>
              <Text style={styles.modalTitle}>Folder Color</Text>
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressedSmall]}
                accessibilityLabel="Close color picker"
              >
                <Feather name="x" size={16} color="#000" />
              </Pressable>
            </View>

            {/* Compact Live Preview */}
            <View style={styles.previewContainer}>
              <View style={styles.previewShadow} />
              <View style={[styles.previewCard, { backgroundColor: folder.color }]}>
                <View style={[styles.previewTopTab, { backgroundColor: folder.tabColor }]} />
                <Feather name={folder.icon as any} size={24} color="#000" style={styles.previewIcon} />
                <Text style={styles.previewTitle} numberOfLines={1}>
                  {folder.title}
                </Text>
              </View>
            </View>

            {/* 10-color Palette Grid */}
            <View style={styles.colorGrid}>
              {FOLDER_COLORS.map((palette, index) => {
                const isSelected = folder.color === palette.color;
                return (
                  <Pressable
                    key={index}
                    style={({ pressed }) => [
                      styles.colorCircleWrapper,
                      pressed && styles.pressedEffect,
                    ]}
                    onPress={() => onSelectColor(palette.color, palette.tabColor)}
                  >
                    <View
                      style={[
                        styles.colorCircle,
                        { backgroundColor: palette.color },
                        isSelected && styles.colorCircleActive,
                      ]}
                    />
                    {isSelected && (
                      <View style={styles.activeCheck}>
                        <Feather name="check" size={11} color="#FFF" />
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalWrap: {
    width: '100%',
    maxWidth: 310,
    position: 'relative',
  },
  modalShadow: {
    position: 'absolute',
    top: 5,
    left: 5,
    right: -5,
    bottom: -5,
    backgroundColor: '#000',
    borderRadius: 18,
  },
  modalContent: {
    backgroundColor: '#FFFDF9',
    borderWidth: 3,
    borderColor: '#000',
    borderRadius: 18,
    padding: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#000',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#000',
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewContainer: {
    width: 102,
    height: 96,
    alignSelf: 'center',
    marginBottom: 16,
    marginTop: 4,
    position: 'relative',
  },
  previewShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: -4,
    bottom: -4,
    backgroundColor: '#000',
    borderTopRightRadius: 14,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  previewCard: {
    flex: 1,
    borderWidth: 3,
    borderColor: '#000',
    borderTopRightRadius: 14,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    padding: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewTopTab: {
    position: 'absolute',
    top: -3,
    left: -3,
    width: '58%',
    height: 18,
    borderWidth: 3,
    borderColor: '#000',
    borderTopLeftRadius: 8,
    borderTopRightRadius: 14,
    zIndex: -1,
  },
  previewIcon: {
    marginBottom: 6,
  },
  previewTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#000',
    textAlign: 'center',
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  colorCircleWrapper: {
    position: 'relative',
  },
  colorCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2.5,
    borderColor: '#000',
  },
  colorCircleActive: {
    borderWidth: 3.5,
  },
  activeCheck: {
    position: 'absolute',
    bottom: -3,
    right: -3,
    backgroundColor: '#000',
    width: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#FFF',
  },
  pressedEffect: {
    transform: [{ scale: 0.94 }],
  },
  pressedSmall: {
    transform: [{ translateX: 1.5 }, { translateY: 1.5 }],
  },
});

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

export const FolderColorModal: React.FC<FolderColorModalProps> = ({ isOpen, onClose, folder, onSelectColor }) => {
  if (!folder) return null;

  return (
    <Modal visible={isOpen} transparent animationType="fade">
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>Choose Folder Color</Text>
          
          {/* Live Preview Card */}
          <View style={styles.previewContainer}>
            <View style={styles.previewShadow} />
            <View style={[styles.previewCard, { backgroundColor: folder.color }]}>
              <View style={[styles.previewTopTab, { backgroundColor: folder.tabColor }]} />
              <Feather name={folder.icon as any} size={32} color="#000" style={styles.previewIcon} />
              <Text style={styles.previewTitle} numberOfLines={1}>{folder.title}</Text>
            </View>
          </View>
          
          <Text style={styles.colorLabel}>Select a Color:</Text>
          <View style={styles.colorGrid}>
            {FOLDER_COLORS.map((palette, index) => (
              <Pressable
                key={index}
                style={({ pressed }) => [
                  styles.colorCircleWrapper,
                  pressed && styles.pressedEffect
                ]}
                onPress={() => onSelectColor(palette.color, palette.tabColor)}
              >
                <View style={[styles.colorCircle, { backgroundColor: palette.color }]} />
                {folder.color === palette.color && (
                  <View style={styles.activeCheck}>
                    <Feather name="check" size={16} color="#FFF" />
                  </View>
                )}
              </Pressable>
            ))}
          </View>

          <Pressable 
            style={({pressed}) => [styles.cancelBtn, pressed && { transform: [{translateX: 2}, {translateY: 2}] }]} 
            onPress={onClose}
          >
            <Text style={styles.cancelBtnText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#FFFDF9',
    borderWidth: 4,
    borderColor: '#000',
    padding: 20,
    boxShadow: '8px 8px 0px #000', // Web
    elevation: 10,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '900',
    marginBottom: 20,
    color: '#000',
    textAlign: 'center',
  },
  previewContainer: {
    width: 150,
    height: 150,
    alignSelf: 'center',
    marginBottom: 30,
    position: 'relative',
  },
  previewShadow: {
    position: 'absolute',
    top: 6, left: 6, right: -6, bottom: -6,
    backgroundColor: '#000',
    borderTopRightRadius: 20,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  previewCard: {
    flex: 1,
    borderWidth: 4,
    borderColor: '#000',
    borderTopRightRadius: 20,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    padding: 15,
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewTopTab: {
    position: 'absolute',
    top: -4, left: -4, width: '60%', height: 25,
    borderWidth: 4,
    borderColor: '#000',
    borderTopLeftRadius: 10,
    borderTopRightRadius: 20,
    borderBottomWidth: 4,
    zIndex: -1,
  },
  previewIcon: {
    marginBottom: 10,
  },
  previewTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#000',
    textAlign: 'center',
  },
  colorLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 15,
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 15,
    marginBottom: 30,
  },
  colorCircleWrapper: {
    position: 'relative',
  },
  colorCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 3,
    borderColor: '#000',
  },
  activeCheck: {
    position: 'absolute',
    bottom: -5, right: -5,
    backgroundColor: '#000',
    width: 24, height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#FFF',
  },
  pressedEffect: {
    transform: [{ scale: 0.9 }],
  },
  cancelBtn: {
    backgroundColor: '#FFF',
    borderWidth: 3,
    borderColor: '#000',
    paddingVertical: 12,
    alignItems: 'center',
    width: '100%',
  },
  cancelBtnText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#000',
  },
});
